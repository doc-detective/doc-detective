/**
 * File-level test detection for Doc Detective Core.
 * Discovers input files, reads them, and parses tests from content.
 * Uses detectTests from common for browser-compatible content parsing.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { validate } from "../common/src/validate.js";
import { contentHash } from "../common/src/textUtils.js";
import { readFile, resolvePaths } from "./files.js";
import {
  log,
  fetchFile,
  makeRunTempDir,
  spawnCommand,
  runConcurrent,
  summarizeSchemaErrors,
  shortJson,
  redactUrlForOutput,
  specFileDigest,
  isGlobPattern,
  toGlob,
  globBase,
  ignoredBy,
  isBuiltInExcluded,
  warnIfV2,
} from "./utils.js";
import { diag } from "../cliOutput.js";
import { loadHerettoContent, createApiClient, createRestApiClient, findScenario, getResourceDependencies, DEFAULT_SCENARIO_NAME } from "./integrations/heretto.js";
import { requireYaml } from "./lazyYaml.js";
import { isArazzo, defaultText, sameDefault } from "./portable/arazzo.js";
import { loadSpec, shadowedInputs } from "./portable/loadSpec.js";
import type { ArazzoInput } from "./portable/arazzo.js";
import { hostWithOrigin } from "./nodeHost.js";
import { expandIncludes, remapLocations, realpath } from "./includes.js";
import { expandIncludeSteps, stepLocations, testKey } from "./includeSteps.js";
import { matrixReferences } from "../common/src/matrix.js";

// common's parseContent pulls in the yaml parser, so it loads on the first file
// that needs it, once per process, instead of at module load.
let parseContentModule: Promise<typeof import("../common/src/detectTests.js").detectTests> | undefined;
function loadParseContent() {
  return (parseContentModule ??= import("../common/src/detectTests.js").then((m) => m.detectTests));
}

// Bounded fan-out for the per-file parse pass. Detection is I/O-bound (reading
// text/markdown files and remote before/after specs); overlapping those reads
// instead of running strictly one file at a time is the win. Bounded so a large
// input set can't open an unbounded number of file handles / remote sockets at
// once. Independent of `config.concurrentRunners` (a test-execution knob) —
// detection order and results are unchanged regardless of this value.
const DETECTION_PARSE_CONCURRENCY = 8;

export { detectTests, startRunDefaults, endRunDefaults, parseTests, generateSpecId, skipInvalidSpec, noteInvalidSpec, substituteFilePath };

/**
 * Replaces `$1` in a runShell fileType's strings with the file's path.
 * Substitutes into the strings, not the JSON text, so backslashes aren't read
 * as JSON escapes. On Windows the path takes forward slashes: the default
 * shell is bash, which strips backslashes from an unquoted path (ADR 01232).
 */
function substituteFilePath(value: any, file: string, platform: string = process.platform): any {
  const filePath = platform === "win32" ? file.replace(/\\/g, "/") : file;
  const substitute = (v: any): any =>
    typeof v === "string"
      ? v.replace(/\$1/g, () => filePath)
      : Array.isArray(v)
        ? v.map(substitute)
        : v && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([key, x]) => [key, substitute(x)]))
          : v;
  return substitute(value);
}

/**
 * Detects tests from files based on config.
 * Assumes config has already been processed by setConfig.
 *
 * @async
 * @param {Object} options
 * @param {Object} options.config - Resolved configuration object
 * @returns {Promise<Array>} Array of test specifications
 */
async function detectTests({ config }: { config: any }) {
  // Defaults a detection outside any run left behind aren't this one's values.
  dropOwners((owner) => !activeRuns.has(owner));
  const files = await qualifyFiles({ config });
  log(config, "debug", `FILES:`);
  log(config, "debug", files);

  const specs = await parseTests({ config, files });
  log(config, "debug", `SPECS:`);
  log(config, "debug", specs); // ADR 01136: debug, like its header

  return specs;
}

/**
 * Generates a unique specId from a file path that is safe for storage/URLs.
 * @param {string} filePath - Absolute or relative file path
 * @returns {string} A safe specId derived from the file path
 */
// What a generated specId derives from: a downloaded spec's URL, or the file.
function specIdSource(config: any, file: string): string {
  return config._remoteUrls?.get(path.resolve(file)) ?? file;
}

function generateSpecId(filePath: string) {
  // A URL is the same on every machine. Only its origin and path go into the
  // ID: credentials, query, and fragment can hold secrets, and the ID shows up
  // in reports and shard keys.
  if (/^https?:\/\//i.test(filePath)) {
    let source: string;
    // The URL without credentials, query and fragment kept.
    let full: string;
    let tail: boolean;
    try {
      const url = new URL(filePath);
      source = `${url.protocol}//${url.host}${url.pathname}`;
      tail = Boolean(url.search || url.hash);
      url.username = "";
      url.password = "";
      full = url.href;
    } catch {
      full = filePath.replace(/^(https?:\/\/)[^/@]*@/i, "$1");
      const cut = full.search(/[?#]/);
      tail = cut !== -1;
      source = tail ? full.slice(0, cut) : full;
    }
    const id = source.replace(/[^a-zA-Z0-9._\-\/]/g, "_");
    // Two URLs that differ only in their query or fragment are different specs,
    // so they get `~` and 12 hex characters of the SHA-256 of `full`. The query
    // can hold a token, so it never appears as text. A truncated hash of it
    // can't be reversed in practice, and credentials never reach the hash.
    if (!tail) return id;
    return `${id}~${crypto.createHash("sha256").update(full).digest("hex").slice(0, 12)}`;
  }
  const absolutePath = path.resolve(filePath);
  const cwd = process.cwd();

  // Relativize only when the path is genuinely inside cwd. A bare
  // startsWith(cwd) check would misclassify siblings that share a prefix
  // (/repo vs /repo-other), producing unstable `../`-laden IDs.
  const candidate = path.relative(cwd, absolutePath);
  const isInsideCwd =
    candidate.length > 0 &&
    !candidate.startsWith("..") &&
    !path.isAbsolute(candidate);
  const relativePath = isInsideCwd ? candidate : absolutePath;

  const normalizedPath = relativePath
    .split(path.sep)
    .join("/")
    .replace(/^\.\//, "")
    .replace(/[^a-zA-Z0-9._\-\/]/g, "_");

  return normalizedPath;
}

/**
 * Check if a source file is valid based on fileType definitions.
 * @param {Object} options
 * @param {Object} options.config - Configuration object
 * @param {Array} options.files - Already qualified files
 * @param {string} options.source - File path to check
 * @returns {Promise<boolean>}
 */
// Build the set of allowed source-file extensions from config.fileTypes.
// Computed ONCE per run by the caller (detectTests) and threaded into every
// isValidSourceFile call, rather than rebuilt on each call. Mirrors the
// original concat-based construction (same inputs, same assumptions), just
// into a Set for O(1) membership.
function buildAllowedExtensions(config: any): Set<string> {
  // A notebook is always a spec input, like JSON (ADR 01313).
  const allowed = new Set<string>(["json", "yaml", "yml", "ipynb"]);
  // `|| []` because this now runs ONCE up front, before any source is known to
  // be a real file — a config with no fileTypes (e.g. inputs that are all URLs
  // or ditamaps) must not throw. The original built this lazily inside
  // isValidSourceFile, so it was only reached once a file needed validating.
  (config.fileTypes || []).forEach((fileType: any) => {
    fileType.extensions.forEach((ext: string) => allowed.add(ext));
  });
  return allowed;
}

function isSpecFileName(source: string): boolean {
  return /\.spec\.(json|ya?ml)$/i.test(source);
}

// Non-enumerable, so it stays out of serialized payloads (like _qualifiedFiles).
function noteInvalidSpec(config: any, source: string, reason = "It isn't valid JSON or YAML.") {
  if (!config._invalidSpecs) {
    Object.defineProperty(config, "_invalidSpecs", { value: [], enumerable: false });
  }
  config._invalidSpecs.push({ path: source, reason });
}

// Skip a spec that failed its schema check, and say why once: a strict run's
// error carries the formatted lines, so only a non-strict run's warning does.
// The raw errors stay at debug.
function skipInvalidSpec(config: any, file: string, message: string, validation: any, object: any, schemaKey = "spec_v3") {
  const summary = summarizeSchemaErrors(validation.errorObjects, object, schemaKey);
  noteInvalidSpec(config, file, summary);
  log(config, "debug", validation);
  if (!config._strictSpecs) log(config, "warning", `${message}\n${summary}`);
}

// Arazzo input defaults this process put in process.env, by variable, with who
// needs each one: the runs in progress, or a config that only detected tests.
// ponytail: process.env is process-wide, as it is for step exports, so runs that
// overlap still read each other's defaults. Give each run its own env to end that.
const appliedDefaults = new Map<string, { name: string; text: string; value: any; source: string; owners: Set<object> }>();
const activeRuns = new Set<object>();
// Windows reads environment variables in any case.
const envKey = (name: string) => (process.platform === "win32" ? name.toUpperCase() : name);

// Takes away the owners `gone` picks, then clears each default nobody needs,
// unless something has set the variable since.
function dropOwners(gone: (owner: object) => boolean) {
  for (const [key, { name, text, owners }] of appliedDefaults) {
    for (const owner of owners) if (gone(owner)) owners.delete(owner);
    if (owners.size) continue;
    if (process.env[name] === text) delete process.env[name];
    appliedDefaults.delete(key);
  }
}

/** Marks a run as in progress. One with pre-resolved tests keeps the defaults already set, since detecting those tests set them. */
function startRunDefaults(run: object, preResolved: boolean) {
  activeRuns.add(run);
  if (preResolved) for (const { owners } of appliedDefaults.values()) owners.add(run);
}

/** Clears the defaults only this run needed. Call it when the run settles, either way. */
function endRunDefaults(run: object) {
  activeRuns.delete(run);
  dropOwners((owner) => owner === run);
}

// Sets each input's default, unless the variable has a value. A file's default
// can't stand in for another file's, so two that differ throw, before any is set.
function applyRunDefaults(inputs: ArazzoInput[], source: string, owner: object) {
  const withDefault = inputs.filter((input) => input.default !== undefined);
  for (const { name, default: value } of withDefault) {
    const applied = appliedDefaults.get(envKey(name));
    if (applied && !sameDefault(applied.value, value)) {
      throw new Error(`Couldn't set the default for the input \`${name}\`: \`${applied.source}\` gives it a different default. Set the \`${name}\` variable to choose the value for both.`);
    }
  }
  for (const { name, default: value } of withDefault) {
    appliedDefaults.get(envKey(name))?.owners.add(owner);
    if (process.env[name] !== undefined) continue;
    const text = defaultText(value);
    process.env[name] = text;
    appliedDefaults.set(envKey(name), { name, text, value, source, owners: new Set([owner]) });
  }
}

// An Arazzo document (top-level `arazzo` key) runs as the spec it translates
// to (ADR 01298). Returns null, noted as an invalid spec, when it can't
// translate.
async function arazzoFileToSpec(config: any, source: string, doc: any): Promise<any> {
  try {
    // A downloaded document's relative URLs resolve against where it came from,
    // and a local one's as a spec's paths do (resolvePaths), so translation reads
    // the description the run reads.
    const remote = config._remoteUrls?.get(path.resolve(source));
    const locate = (url: string) =>
      /^https?:\/\//i.test(url) ? url : remote ? new URL(url, remote).href : path.resolve(config.relativePathBase === "cwd" ? "." : path.dirname(source), url);
    const { spec, inputs } = await loadSpec(doc, { host: hostWithOrigin(config.origin), locate });
    for (const entry of spec.openApi ?? []) entry.descriptionPath = locate(entry.descriptionPath);
    // Defaults apply only once the translated spec is valid, so a rejected
    // file can't set variables for the files after it.
    const validation = validate({ schemaKey: "spec_v3", object: spec, addDefaults: false, structuredErrors: true });
    if (!validation.valid) throw new Error(summarizeSchemaErrors(validation.errorObjects, spec));
    for (const warning of shadowedInputs(inputs, process.env)) log(config, "warning", warning);
    applyRunDefaults(inputs, remote ? redactUrlForOutput(String(remote)) : path.resolve(source), config._run ?? config);
    return spec;
  } catch (error: any) {
    noteInvalidSpec(config, source, error.message);
    if (!config._strictSpecs) log(config, "warning", `Skipped: \`${path.resolve(source)}\` is an Arazzo document that can't run.\n${error.message}`);
    return null;
  }
}

// A Jupyter notebook runs as the spec it translates to (ADR 01313). Returns
// null, noted as an invalid spec, when it can't translate.
// What runs a notebook's cells: `ipython`, else `python3`, else `python`, the
// first that answers `--version`. Probed once per process, on the first
// notebook. No IPython install is attempted.
let notebookInterpreter: Promise<"ipython" | "python3" | "python" | null> | undefined;
function findNotebookInterpreter() {
  return (notebookInterpreter ??= (async () => {
    for (const command of ["ipython", "python3", "python"] as const) {
      if ((await spawnCommand(command, ["--version"])).exitCode === 0) return command;
    }
    return null;
  })());
}

async function notebookFileToSpec(config: any, source: string, rawContent: string): Promise<any> {
  try {
    const { notebookToSpec } = await import("./portable/notebook.js");
    const interpreter = await findNotebookInterpreter();
    if (interpreter === "python3" || interpreter === "python") {
      log(config, "info", `${source}: IPython isn't on \`PATH\`, so the cells run in \`${interpreter}\`, where cells with \`%\` magics or \`!\` commands fail.`);
    }
    const { spec, notes } = notebookToSpec(rawContent, { filePath: source, interpreter });
    for (const note of notes) log(config, "info", `${source}: ${note}`);
    return spec;
  } catch (error: any) {
    noteInvalidSpec(config, source, error.message);
    if (!config._strictSpecs) log(config, "warning", `Skipped: ${source} is a notebook that can't run.\n${error.message}`);
    return null;
  }
}

async function isValidSourceFile({ config, files, source, allowedExtensions }: { config: any; files: Set<string>; source: string; allowedExtensions: Set<string> }) {
  log(config, "debug", `validation: ${source}`);
  const allowed = allowedExtensions;
  // Already qualified (Set mirror of qualifyFiles' `files` array: O(1) lookup)
  if (files.has(source)) return false;
  // Is JSON or YAML but isn't a valid spec-formatted object
  if (
    path.extname(source) === ".json" ||
    path.extname(source) === ".yaml" ||
    path.extname(source) === ".yml" ||
    path.extname(source) === ".ipynb"
  ) {
    // Read the file's raw text ONCE here (qualification) and parse it, rather
    // than parsing via readFile now and re-reading in parseTests. The raw text +
    // parsed object are cached below on success so parseTests reuses them.
    const ext = path.extname(source).slice(1).toLowerCase();
    let rawContent: string;
    try {
      rawContent = await fs.promises.readFile(source, "utf8");
    } catch {
      /* c8 ignore next 3 - unreachable: caller stat'd the file as readable */
      log(config, "debug", `${source} couldn't be read. Skipping.`);
      return false;
    }
    let content: any;
    try {
      content =
        ext === "ipynb"
          ? await notebookFileToSpec(config, source, rawContent)
          : ext === "json"
            ? JSON.parse(rawContent)
            : requireYaml().parse(rawContent);
      if (content === null && ext === "ipynb") return false;
    } catch {
      // Parse failure => not a spec. Mirrors readFile's raw-string fallback,
      // which the object guard below then rejects.
      content = rawContent;
    }
    // Null is what an empty 4.x run left behind as its results file.
    if (typeof content !== "object" || content === null) {
      if (isSpecFileName(source)) noteInvalidSpec(config, source);
      log(
        config,
        "debug",
        `Skipped: \`${path.resolve(source)}\` isn't a valid test specification.`
      );
      return false;
    }
    if (isArazzo(content)) {
      content = await arazzoFileToSpec(config, source, content);
      if (!content) return false;
    }
    const validation = validate({
      schemaKey: "spec_v3",
      object: content,
      addDefaults: false,
      structuredErrors: true,
    });
    if (!validation.valid) {
      // A JSON or YAML file with no `tests` key and a plain name is just another
      // data file, such as package.json, so it isn't reported as a broken spec.
      const looksLikeSpec = Array.isArray(content) ? false : "tests" in content || isSpecFileName(source);
      const summary = summarizeSchemaErrors(validation.errorObjects, content);
      if (looksLikeSpec) noteInvalidSpec(config, source, summary);
      log(config, "debug", validation);
      // In a strict run, the error that stops the run carries this instead.
      if (!config._strictSpecs) {
        log(
          config,
          looksLikeSpec ? "warning" : "debug",
          `Skipped: \`${path.resolve(source)}\` isn't a valid test specification.\n${summary}`
        );
      }
      return false;
    }
    warnIfV2(validation);
    for (const test of content.tests) {
      // Inline `before`/`after` steps (ADR 01261) have no file to check.
      if (typeof test.before === "string") {
        let beforePath = "";
        if (config.relativePathBase === "file") {
          beforePath = path.resolve(path.dirname(source), test.before);
        } else {
          beforePath = path.resolve(test.before);
        }
        if (!fs.existsSync(beforePath)) {
          log(
            config,
            "warning",
            `Skipped: \`${path.resolve(source)}\`, because its \`before\` file \`${beforePath}\` doesn't exist.`
          );
          noteInvalidSpec(config, source, `Couldn't find the \`before\` file \`${beforePath}\`.`);
          return false;
        }
      }
      if (typeof test.after === "string") {
        let afterPath = "";
        if (config.relativePathBase === "file") {
          afterPath = path.resolve(path.dirname(source), test.after);
        } else {
          afterPath = path.resolve(test.after);
        }
        if (!fs.existsSync(afterPath)) {
          log(
            config,
            "warning",
            `Skipped: \`${path.resolve(source)}\`, because its \`after\` file \`${afterPath}\` doesn't exist.`
          );
          noteInvalidSpec(config, source, `Couldn't find the \`after\` file \`${afterPath}\`.`);
          return false;
        }
      }
    }
    // Qualified: stash the raw text + parsed object so parseTests reuses them
    // instead of reading + parsing this file again (keyed by the resolved path
    // that qualifyFiles pushes into `files`).
    config._parsedFileCache?.set(source, { rawContent, content });
  }
  // Extension not in allowed list
  const extension = path.extname(source).substring(1);
  if (!allowed.has(extension)) {
    log(
      config,
      "debug",
      `${source} extension isn't specified in a \`config.fileTypes\` object. Skipping.`
    );
    return false;
  }

  return true;
}

/**
 * Process a DITA map into a set of files using the dita CLI tool.
 * @param {Object} options
 * @param {Object} options.config - Configuration object
 * @param {string} options.source - Path to the ditamap file
 * @returns {Promise<string|null>} Path to output directory or null on failure
 */
async function processDitaMap({ config, source }: { config: any; source: string }) {
  const hash = crypto.createHash("sha256").update(source).digest("hex");
  const tmpBase = path.join(os.tmpdir(), "doc-detective");
  const outputDir = path.join(tmpBase, `ditamap_${hash}`);
  if (!fs.existsSync(tmpBase)) {
    log(config, "debug", `Creating temp directory: ${tmpBase}`);
    fs.mkdirSync(tmpBase, { recursive: true });
  }
  const ditaVersion = await spawnCommand("dita", ["--version"]);
  if (ditaVersion.exitCode !== 0) {
    log(
      config,
      "error",
      `Couldn't run the \`dita\` command, so Doc Detective can't process \`${source}\`. Install DITA-OT and put \`dita\` on your \`PATH\`, or set \`processDitaMaps\` to \`false\`.${ditaVersion.stderr ? ` Output: ${String(ditaVersion.stderr).trim()}` : ""}`
    );
    return null;
  }

  // Past the version guard: the `dita` CLI (Apache DITA-OT) is present and is
  // invoked to transform the map. This success path shells out to a real
  // external tool that isn't installed in the hermetic test env (the version
  // guard above returns first there), so it can't be exercised offline — its
  // outcome branches are covered only in an environment with DITA-OT (ADR 01017).
  /* c8 ignore start */
  log(config, "info", `Processing DITA map: ${source}`);
  const ditaOutputDir = await spawnCommand("dita", [
    "-i",
    source,
    "-f",
    "dita",
    "-o",
    outputDir,
  ]);
  if (ditaOutputDir.exitCode !== 0) {
    log(config, "error", `Couldn't process the DITA map \`${path.resolve(source)}\`: ${ditaOutputDir.stderr}`);
    return null;
  }
  return outputDir;
  /* c8 ignore stop */
}

/**
 * Inspect and qualify files as valid inputs based on config.
 * @param {Object} options
 * @param {Object} options.config - Configuration object
 * @returns {Promise<Array<string>>} Array of qualified file paths
 */
async function qualifyFiles({ config }: { config: any }) {
  let dirs: string[] = [];
  let files: string[] = [];
  // Same members as `files`, for the dedup check in isValidSourceFile.
  const seen = new Set<string>();
  // Each sequence entry carries its phase so config-level beforeAll / afterAll
  // can be gated as execution barriers later (see runSpecs Phase 2). ditamap /
  // heretto splices inherit the triggering entry's phase. The per-file phase is
  // recorded in phaseByFile (keyed by resolved path, first-write-wins to match
  // the isValidSourceFile dedup) and stamped onto each spec as `_phase` in
  // parseTests.
  //
  // Call-order invariant: the map is published on `config._phaseByFile` (same
  // side-channel pattern as `config._herettoPathMapping`). parseTests reads it
  // from there, so qualifyFiles MUST run first; a parseTests call that bypasses
  // qualifyFiles safely defaults every spec to phase "main".
  let sequence: Array<{ source: string; phase: string }> = [];
  const phaseByFile: Map<string, string> = new Map();
  config._phaseByFile = phaseByFile;

  // Read-once thread (item 3.1): isValidSourceFile already reads + parses each
  // JSON/YAML spec to qualify it. It stashes the raw text + parsed object here
  // (keyed by the resolved path it pushes into `files`) so parseTests can reuse
  // them instead of reading + parsing the same file a second time. A programmatic
  // parseTests call that bypasses qualifyFiles simply finds no cache entry and
  // reads the file itself (same side-channel pattern as `_phaseByFile`).
  const parsedFileCache: Map<string, { rawContent: string; content: any }> =
    new Map();
  config._parsedFileCache = parsedFileCache;
  // Specs downloaded from a URL, for parseTests (ADR 01173). Non-enumerable,
  // like `_qualifiedFiles`, so local paths stay out of serialized config.
  // Maps each run-owned copy to its download path, whose file name sharding
  // uses (the copy's folder is random).
  const remoteFiles = new Map<string, string>();
  // Maps each run-owned copy to its URL, which generated IDs use. The download
  // path holds the temp root, which differs between machines (ADR 01275).
  const remoteUrls = new Map<string, string>();
  // One run-owned copy per download, so an input listed twice still dedupes.
  const remoteCopies = new Map<string, string>();
  Object.defineProperty(config, "_remoteFiles", { value: remoteFiles, configurable: true, writable: true });
  Object.defineProperty(config, "_remoteUrls", { value: remoteUrls, configurable: true, writable: true });

  const toEntries = (value: any, phase: string) =>
    (value == null ? [] : [].concat(value)).map((source: string) => ({
      source,
      phase,
    }));

  sequence = sequence.concat(toEntries(config.beforeAll, "beforeAll"));
  sequence = sequence.concat(toEntries(config.input, "main"));
  sequence = sequence.concat(toEntries(config.afterAll, "afterAll"));

  if (sequence.length === 0) {
    log(config, "warning", "Couldn't find any input sources. Set `input` in your config, or pass `--input`.");
    Object.defineProperty(config, "_qualifiedFiles", { value: [], configurable: true, writable: true });
    return [];
  }

  const ignoredDitaMaps: string[] = [];

  // Set of allowed source-file extensions, computed ONCE per run rather than
  // rebuilt (concat over every fileType) on every isValidSourceFile call. A
  // Set gives O(1) membership at the check site.
  const allowedExtensions = buildAllowedExtensions(config);

  // Track Heretto output paths for sourceIntegration metadata
  if (!config._herettoPathMapping) {
    config._herettoPathMapping = {};
  }

  for (let i = 0; i < sequence.length; i++) {
    let source: any = sequence[i].source;
    const phase = sequence[i].phase;
    log(config, "debug", `source: ${source}`);

    // Check if source is a heretto:<name> reference
    if (source.startsWith("heretto:")) {
      const herettoName = source.substring(8);
      const herettoConfig = config?.integrations?.heretto?.find(
        (h: any) => h.name === herettoName
      );

      if (!herettoConfig) {
        log(config, "warning", `Skipped: \`${source}\`, because no \`integrations.heretto\` entry has the \`name\` \`${herettoName}\`.`);
        continue;
      }

      // First-load branch: fetch+export the Heretto scenario over the network
      // (loadHerettoContent hits the Heretto API). Not reproducible offline;
      // the hermetic tests cover the no-integration and outputPath-reuse paths
      // instead (ADR 01017).
      /* c8 ignore start */
      if (!herettoConfig.outputPath) {
        try {
          const outputPath = await loadHerettoContent(herettoConfig, log, config);
          if (outputPath) {
            herettoConfig.outputPath = outputPath;
            config._herettoPathMapping[outputPath] = herettoName;
            sequence.splice(i + 1, 0, { source: outputPath, phase });
            ignoredDitaMaps.push(outputPath);
          } else {
            log(config, "warning", `Skipped: \`${source}\`, because Doc Detective couldn't load its Heretto content.`);
          }
        } catch (error: any) {
          log(config, "warning", `Couldn't load Heretto content for \`${source}\`: ${error.message}`);
        }
        /* c8 ignore stop */
      } else {
        config._herettoPathMapping[herettoConfig.outputPath] = herettoName;
        if (!ignoredDitaMaps.includes(herettoConfig.outputPath)) {
          ignoredDitaMaps.push(herettoConfig.outputPath);
        }
        if (!sequence.some((e) => e.source === herettoConfig.outputPath)) {
          sequence.splice(i + 1, 0, {
            source: herettoConfig.outputPath,
            phase,
          });
        }
        // Hydrate resourceDependencies for uploadOnChange on reuse runs. This
        // fans out to the Heretto API (createApiClient/findScenario/
        // getResourceDependencies) — a network path not reproducible offline
        // (ADR 01017).
        /* c8 ignore start */
        if (herettoConfig.uploadOnChange && !herettoConfig.resourceDependencies) {
          try {
            const client = createApiClient(herettoConfig);
            const scenarioName = herettoConfig.scenarioName || DEFAULT_SCENARIO_NAME;
            const scenario = await findScenario(client, log, config, scenarioName);
            if (scenario) {
              const restClient = createRestApiClient(herettoConfig);
              herettoConfig.resourceDependencies = await getResourceDependencies(restClient, scenario.fileId, log, config);
            }
          } catch (error: any) {
            log(config, "warning", `Couldn't fetch resource dependencies for \`${source}\`: ${error.message}`);
          }
        }
        /* c8 ignore stop */
      }
      continue;
    }

    // Check if source is a URL
    let isURL = source.startsWith("http://") || source.startsWith("https://");
    if (isURL) {
      const fetch = await fetchFile(source);
      if (fetch.result === "error") {
        log(config, "warning", fetch.message);
        continue;
      }
      // Success means a remote file was downloaded. parseTests resolves its
      // relative paths against outputDir, not the temporary download's folder.
      // parseTests reads it after more awaits, so it goes in a folder only
      // this run owns: a concurrent run's cleanTemp() sweeps fetch.path.
      let copy = remoteCopies.get(fetch.path!);
      if (!copy) {
        copy = path.resolve(makeRunTempDir(), path.basename(fetch.path!));
        fs.writeFileSync(copy, fetch.data!);
        remoteCopies.set(fetch.path!, copy);
        remoteFiles.set(copy, fetch.path!);
        remoteUrls.set(copy, source);
      }
      source = copy;
    }
    // Check if source is a file or directory. One statSync, reused for both
    // predicates (the value is the same for a given path — no reason to pay two
    // syscalls).
    let isFile = false;
    let isDir = false;
    try {
      const stat = fs.statSync(source);
      isFile = stat.isFile();
      isDir = stat.isDirectory();
    } catch {
      // Not a path, so maybe a pattern (ADR 01278). Its sorted matches take its
      // place in the sequence, in its phase. The search skips what `ignore`
      // names and the built-in folders.
      if (!isURL && isGlobPattern(source)) {
        const pattern = path.isAbsolute(source) ? source : path.resolve(source);
        const base = globBase(pattern);
        const matches = fs
          .globSync(toGlob(pattern), {
            exclude: (match: string) => isBuiltInExcluded(base, match) || !!ignoredBy(match, config.ignore, true),
          })
          .map((match) => path.resolve(match))
          .sort();
        if (matches.length === 0) log(config, "warning", `Skipped: no files match \`${pattern}\`.`);
        // concat, not a spread into splice: a spread passes each match as an
        // argument, and V8 caps arguments at about 65k.
        const entries = matches.map((match) => ({ source: match, phase }));
        sequence = sequence.slice(0, i + 1).concat(entries, sequence.slice(i + 1));
        continue;
      }
      log(config, "warning", `Skipped: couldn't access \`${path.resolve(source)}\`.`);
      continue;
    }
    // A local path that `ignore` names is left out, even when listed directly.
    if (!isURL) {
      const pattern = ignoredBy(path.resolve(source), config.ignore, isDir);
      if (pattern) {
        log(config, "debug", `Skipped: \`${path.resolve(source)}\` matches \`ignore\` pattern \`${pattern}\`.`);
        continue;
      }
    }

    // If ditamap, process with `dita` to build files
    if (
      isFile &&
      path.extname(source) === ".ditamap" &&
      !ignoredDitaMaps.some((ignored) => source.includes(ignored)) &&
      config.processDitaMaps
    ) {
      const ditaOutput = await processDitaMap({ config, source });
      // processDitaMap only returns a path when the `dita` CLI is installed and
      // succeeds; in the hermetic env it returns null (handled by falling
      // through to `continue`), so the splice branch needs real DITA-OT (ADR 01017).
      /* c8 ignore next 5 */
      if (ditaOutput) {
        const currentIndex = sequence.findIndex((e) => e.source === source);
        sequence.splice(currentIndex + 1, 0, { source: ditaOutput, phase });
        ignoredDitaMaps.push(ditaOutput);
      }
      continue;
    }

    // Parse input. Resolve before the validity/dedup check so isValidSourceFile
    // de-dups against the resolved paths already in `files` (the directory
    // branch below also passes resolved paths) and so `_phaseByFile` is keyed by
    // the same resolved path the job list will carry — otherwise a file
    // referenced once relative and once absolute could slip through twice with a
    // mismatched phase.
    const resolved = path.resolve(source);
    if (isFile && (await isValidSourceFile({ config, files: seen, allowedExtensions, source: resolved }))) {
      files.push(resolved);
      seen.add(resolved);
      if (!phaseByFile.has(resolved)) phaseByFile.set(resolved, phase);
    } else if (isDir) {
      dirs = [];
      dirs[0] = source;
      for (const dir of dirs) {
        const objects = fs.readdirSync(dir);
        for (const object of objects) {
          const content = path.resolve(dir + "/" + object);
          // node_modules and Doc Detective's own artifacts (run folders,
          // summaries) aren't docs to test.
          if (isBuiltInExcluded(source, content)) continue;
          // One statSync, reused for both predicates (same value per path).
          // statSync (not the Dirent from readdirSync withFileTypes) is kept
          // deliberately so symlink following is unchanged from before.
          //
          // Guarded because readdir listing an entry does NOT guarantee it can
          // be stat'd: a dangling symlink, a permissions hole, a file removed
          // mid-scan, or — the case that motivated this (ADR 01096) — a name
          // whose raw bytes aren't valid UTF-8, which readdir decodes lossily
          // into U+FFFD so the re-resolved path no longer exists on disk. An
          // unguarded throw here aborts the ENTIRE run before a single spec is
          // parsed; one unreadable neighbor must only cost that entry.
          let isFile = false;
          let isDir = false;
          try {
            const stat = fs.statSync(content);
            isFile = stat.isFile();
            isDir = stat.isDirectory();
          } catch (err: any) {
            log(
              config,
              "debug",
              `Skipping unreadable directory entry ${content}: ${err?.message ?? err}`
            );
            continue;
          }
          const ignorePattern = ignoredBy(content, config.ignore, isDir);
          if (ignorePattern) {
            log(config, "debug", `Skipped: \`${content}\` matches \`ignore\` pattern \`${ignorePattern}\`.`);
            continue;
          }
          if (
            isFile &&
            (await isValidSourceFile({ config, files: seen, allowedExtensions, source: content }))
          ) {
            const resolved = path.resolve(content);
            files.push(resolved);
            seen.add(resolved);
            if (!phaseByFile.has(resolved)) phaseByFile.set(resolved, phase);
          } else if (isDir && config.recursive) {
            dirs.push(content);
          }
        }
      }
    }
  }
  // Side-channel the full qualified file set (same pattern as `_phaseByFile`)
  // so the verification write-back can scan prose-only files that name a
  // Doc Detective check but contribute no spec to the report. Non-enumerable:
  // unlike the Map side-channels, an array of local paths would otherwise be
  // serialized into `--dry-run` output and API requests.
  Object.defineProperty(config, "_qualifiedFiles", { value: files, configurable: true, writable: true });
  return files;
}

/**
 * Parse files for tests. Reads each file and extracts test specifications.
 * Uses detectTests from common for text content parsing.
 *
 * @param {Object} options
 * @param {Object} options.config - Configuration object
 * @param {Array<string>} options.files - Array of file paths to parse
 * @returns {Promise<Array>} Array of test specifications
 */
// Expands the includes in every local documentation source (ADR 01212). A
// remote file has no folder of its own to resolve includes against.
function expandAll(config: any, files: string[]) {
  const expansions = new Map<string, ReturnType<typeof expandIncludes>>();
  if (config.resolveIncludes === false) return expansions;
  for (const file of files) {
    const fileType = config.fileTypes?.find((ft: any) => ft.extensions?.includes(path.extname(file).slice(1)));
    if (!fileType || fileType.runShell || config._remoteFiles?.has(path.resolve(file))) continue;
    let content: string;
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue; // parseOneFile reports the unreadable file.
    }
    expansions.set(file, expandIncludes({ content, filePath: file, fileType, config }));
  }
  return expansions;
}

// Setup steps need no marker past detection; cleanup steps keep theirs. The
// spec-file branch reads `_fromBefore` for step locations first, so this runs
// after that, not inside mergeBeforeAfter.
function dropBeforeMarkers(content: any): void {
  for (const test of content?.tests ?? []) {
    if (!Array.isArray(test?.steps)) continue;
    for (const step of test.steps) {
      if (step && typeof step === "object") delete step._fromBefore;
    }
  }
}

// Merge a test's `before` and `after` steps (a file's, or inline) into its steps, tracking which
// steps came from which, then validate each step. JSON/YAML specs and inline
// test statements both route through here. It edits `content` in place.
async function mergeBeforeAfter(config: any, file: string, content: any): Promise<void> {
  for (let t = 0; t < content.tests.length; t++) {
    const test = content.tests[t];
    // Scrub the internal routing markers from authored steps: they're set
    // only by the before/after merge below. Without this, a spec could
    // forge `_fromAfter: true` (the validation clone strips it, so it would
    // survive to runtime) and bypass skip-on-failure / the cascade guard
    // outside the `after` mechanism.
    if (Array.isArray(test.steps)) {
      for (const step of test.steps) {
        if (step && typeof step === "object") {
          delete step._fromBefore;
          delete step._fromAfter;
        }
      }
    }
    // `before` and `after` are a spec path or inline steps (ADR 01261). Inline
    // steps merge exactly like a file's, then leave the test so each step
    // appears once. Clone them, so a YAML alias that reuses the same objects
    // as another test's steps can't have its markers scrubbed there.
    const stepsFrom = async (value: any) => {
      if (Array.isArray(value)) return structuredClone(value);
      const source: any = await readFile({ fileURLOrPath: value });
      return source?.tests?.[0]?.steps;
    };
    const setupSteps = test.before ? await stepsFrom(test.before) : undefined;
    const cleanupSteps = test.after ? await stepsFrom(test.after) : undefined;
    if (Array.isArray(test.before)) delete test.before;
    if (Array.isArray(test.after)) delete test.after;
    if (setupSteps) {
      // Tag before-steps with a non-enumerable marker, which spec_v3
      // doesn't see. Scrub any forged _fromAfter from these authored
      // steps first.
      for (const step of setupSteps) {
        if (step && typeof step === "object") delete step._fromAfter;
        Object.defineProperty(step, "_fromBefore", {
          value: true,
          enumerable: false,
          writable: true,
          configurable: true,
        });
      }
      test.steps = setupSteps.concat(test.steps);
    }
    if (cleanupSteps) {
      // Tag cleanup steps so the runner hard-routes them: they execute
      // after the test even when an earlier step failed, and a failing
      // cleanup step doesn't cascade-skip later cleanup steps. Unlike
      // _fromBefore (deleted at detection time), _fromAfter must reach
      // runtime. Defined non-enumerable so it's invisible to contentHash
      // (stepId stays identical to the unmarked step), object spreads, and
      // JSON — it never affects hashing or the report.
      for (const step of cleanupSteps) {
        if (step && typeof step === "object") delete step._fromBefore;
        Object.defineProperty(step, "_fromAfter", {
          value: true,
          enumerable: false,
          writable: true,
          configurable: true,
        });
      }
      test.steps = test.steps.concat(cleanupSteps);
    }
  }
  // Validate each step
  for (const test of content.tests) {
    if (!Array.isArray(test.steps)) continue;
    test.steps = test.steps.flatMap((step: any) => {
      // The spread leaves out the non-enumerable routing markers.
      const stepForValidation = { ...step };
      const validation = validate({
        schemaKey: `step_v3`,
        object: stepForValidation,
        addDefaults: false,
        structuredErrors: true,
      });
      if (!validation.valid) {
        log(
          config,
          "warning",
          `Skipped: step \`${shortJson(step)}\` isn't a valid step.`
        );
        noteInvalidSpec(
          config,
          file,
          `Step ${shortJson(stepForValidation)}: ${summarizeSchemaErrors(validation.errorObjects, stepForValidation, "step_v3")}`
        );
        return [];
      }
      warnIfV2(validation);
      // A v2 step from a before or after file has to be upgraded, or spec_v3
      // rejects the merged test. The test's own steps stay as written, so a
      // whole v2 spec still upgrades as one through validate() below.
      const marker = ["_fromBefore", "_fromAfter"].find((name) => step[name]);
      if (!marker) return [step];
      const validStep = validation.object;
      Object.defineProperty(validStep, marker, {
        value: true,
        enumerable: false,
        writable: true,
        configurable: true,
      });
      return [validStep];
    });
  }
}

// The spec's own file and its content digest, for sharding's keys and run
// identity (ADR 01275). `contentPath` can name a page instead, so it can't
// stand in for the file. Internal: reports and plans drop `_` keys.
function stampSpecFile(spec: any, file: string, config: any, text?: string): void {
  spec._specFile = path.resolve(file);
  spec._specDigest = specFileDigest(file, config, text);
}

async function parseTests({ config, files }: { config: any; files: string[] }) {
  // Which tests this run's includeSteps steps name (ADR 01267).
  config._includedTests?.clear();
  const expansions = expandAll(config, files);
  // A file another input includes runs inside that input, not on its own.
  // Inputs are checked in order, so one file of an include cycle still runs.
  const kept = new Set(expansions.keys());
  for (const [file] of expansions) {
    const real = realpath(file);
    // Only an includer in the same phase absorbs the file, so a beforeAll or
    // afterAll file still runs as a barrier.
    const phase = (f: string) => config._phaseByFile?.get(path.resolve(f)) ?? "main";
    const includer = [...kept].find(
      // The set lookup goes first, so realpath runs only for actual includers.
      (other) => expansions.get(other)!.included.has(real) && phase(other) === phase(file) && realpath(other) !== real
    );
    if (includer) {
      kept.delete(file);
      log(config, "debug", `Skipped: ${path.resolve(file)} runs inside the files that include it.`);
    }
  }
  files = files.filter((file) => !expansions.has(file) || kept.has(file));

  // Per-file parsing extracted so it can run concurrently. Returns the parsed
  // spec, or null when the file yields no valid spec (the old `continue` cases).
  const parseOneFile = async (file: string): Promise<any | null> => {
    log(config, "debug", `file: ${file}`);
    // Last step for every spec, after before/after merging and locations
    // (ADR 01267). A spec whose includes fail is invalid.
    const includeSteps = async (spec: any): Promise<boolean> => {
      const problems = await expandIncludeSteps(config, spec, file);
      if (!problems.length) return true;
      const reason = problems.join("\n");
      noteInvalidSpec(config, file, reason);
      if (!config._strictSpecs) log(config, "warning", `Skipped: \`${path.resolve(file)}\` has tests that aren't valid.\n${reason}`);
      return false;
    };
    const extension = path.extname(file).slice(1);
    // A spec loaded from a URL has no folder of its own: its download is
    // temporary. So its relative paths resolve against outputDir (ADR 01173).
    // The trailing separator tells resolvePaths it's a folder, even one that
    // doesn't exist yet and has a dot in its name.
    const pathBase = config._remoteFiles?.has(path.resolve(file))
      ? path.resolve(config.outputDir ?? ".") + path.sep
      : file;
    let content: any = "";
    let rawContent: string | undefined;

    // For JSON/YAML specs, reuse the raw text + parsed object captured during
    // qualification (isValidSourceFile) when available — the file is then read
    // and parsed exactly once per run. A programmatic parseTests call that
    // skipped qualifyFiles finds no cache entry and reads it here instead.
    if (extension === "json" || extension === "yaml" || extension === "yml" || extension === "ipynb") {
      const cached = config._parsedFileCache?.get(file);
      if (cached) {
        rawContent = cached.rawContent;
        content = cached.content;
      } else if (extension === "ipynb") {
        rawContent = await fs.promises.readFile(file, "utf8");
        content = await notebookFileToSpec(config, file, rawContent);
        if (!content) return null;
      } else {
        try {
          rawContent = await fs.promises.readFile(file, "utf8");
          if (extension === "json") {
            content = JSON.parse(rawContent);
          } else {
            content = requireYaml().parse(rawContent);
          }
        } catch (err: any) {
          diag(`Couldn't parse \`${path.resolve(file)}\`, so Doc Detective reads it again as plain text: ${err.message}`);
          content = await readFile({ fileURLOrPath: file });
        }
        if (isArazzo(content)) {
          content = await arazzoFileToSpec(config, file, content);
          if (!content) return null;
        }
      }
    } else {
      content = await readFile({ fileURLOrPath: file });
    }
    // The text this parse used, for the spec's content digest.
    const parsedText: string | undefined = rawContent ?? (typeof content === "string" ? content : undefined);

    // A file that reads as null is not a spec: `readFile` returns null on a read
    // failure, and a JSON file containing the literal `null` parses to null.
    // Since `typeof null === "object"`, without this guard it would fall into
    // the spec branch below and crash on the first property access. qualifyFiles
    // already rejects these via spec validation; this also protects programmatic
    // parseTests callers that bypass qualification.
    if (content === null) return null;

    if (typeof content === "object") {
      // Stable IDs for JSON/YAML specs, assigned before any path resolution
      // or before/after-spec merging so the IDs hash the spec as authored:
      // - specId derives from the file path (mirroring the text-content
      //   branch below) instead of getting a fresh UUID at resolution.
      // - testId fallbacks are `<specId>~<contentHash>` so the same test
      //   keeps the same ID across runs and machines.
      // A v2 spec's authored `id` is its specId: the v2 upgrade keeps a specId
      // set here over `id`, so set it from `id` first.
      if (!content.specId)
        content.specId = typeof content.id === "string" && content.id ? content.id : generateSpecId(specIdSource(config, file));
      if (!content.contentPath) content.contentPath = file;
      // Internal phase marker (beforeAll / main / afterAll) so runSpecs can gate
      // execution as barriers. Stripped before reporting; never in public schema.
      // Captured here and stamped after the validate / resolvePaths transforms
      // below, because spec_v3 rejects unknown keys.
      const specPhase = config._phaseByFile?.get(path.resolve(file)) ?? "main";
      if (Array.isArray(content.tests)) {
        const authoredTestIds = content.tests
          .map((test: any) => test?.testId)
          .filter((id: any) => id);
        const usedTestIds = new Set(authoredTestIds);
        const duplicateTestId = authoredTestIds.find(
          (id: any, index: number) => authoredTestIds.indexOf(id) !== index
        );
        if (duplicateTestId) {
          const reason = `Couldn't add test \`${duplicateTestId}\`: another test already has that \`testId\`.`;
          log(config, "warning", `Skipped: \`${path.resolve(file)}\`, because more than one test has the \`testId\` \`${duplicateTestId}\`.`);
          noteInvalidSpec(config, file, reason);
          return null;
        }
        for (const test of content.tests) {
          if (!test || typeof test !== "object" || test.testId) continue;
          // v2-shaped tests (`id`, `setup`/`cleanup`, action-keyed steps) are
          // validated against the strict test_v2 schema before the v2→v3
          // transform runs — injecting an unknown `testId` property would
          // fail that validation. Leave them to resolveTest's fallback.
          if (
            typeof test.id !== "undefined" ||
            test.file ||
            test.setup ||
            test.cleanup ||
            (Array.isArray(test.steps) &&
              test.steps.some(
                (step: any) =>
                  step && typeof step === "object" && "action" in step
              ))
          ) {
            continue;
          }
          const baseId = `${content.specId}~${contentHash(test)}`;
          let id = baseId;
          let suffix = 2;
          while (usedTestIds.has(id)) {
            id = `${baseId}-${suffix++}`;
          }
          usedTestIds.add(id);
          test.testId = id;
        }
      }

      // Collect step location data from YAML AST before validation/transformation.
      // Location must be applied AFTER resolvePaths (which may transform v2→v3 steps).
      const locations = rawContent && content.tests ? stepLocations(rawContent, content.tests) : new Map();

      // JSON/YAML spec file - resolve paths and validate (transforms v2→v3)
      content = await resolvePaths({
        config: config,
        object: content,
        filePath: pathBase,
        // Detection only ever resolves specs; passing the known objectType skips
        // resolvePaths' config_v3-then-spec_v3 discovery probe (item 3.1).
        objectType: "spec",
      });

      await mergeBeforeAfter(config, file, content);
      const validation = validate({
        schemaKey: "spec_v3",
        object: content,
        addDefaults: false,
        structuredErrors: true,
      });
      if (!validation.valid) {
        skipInvalidSpec(
          config,
          file,
          `Skipped: \`${path.resolve(file)}\` isn't a valid test specification once its \`before\` and \`after\` steps are added.`,
          validation,
          content
        );
        return null;
      }
      warnIfV2(validation);
      content = validation.object;
      content = await resolvePaths({
        config: config,
        object: content,
        filePath: pathBase,
        // Detection only ever resolves specs; passing the known objectType skips
        // resolvePaths' config_v3-then-spec_v3 discovery probe (item 3.1).
        objectType: "spec",
      });
      // Re-stamp the phase: neither `content = validation.object` nor
      // resolvePaths is guaranteed to preserve unknown keys.
      content._phase = specPhase;
      stampSpecFile(content, file, config, parsedText);

      // Apply step locations after all validation/transformation (v2→v3 safe).
      // Compute offset from surviving before-steps (tagged with _fromBefore).
      for (const [testIdx, testMap] of locations) {
        const test = content.tests[testIdx];
        if (!test?.steps) continue;
        let offset = 0;
        for (const step of test.steps) {
          if (step._fromBefore) {
            offset++;
          } else {
            break;
          }
        }
        for (const [stepIdx, loc] of testMap) {
          const pos = offset + stepIdx;
          if (pos < test.steps.length) {
            test.steps[pos].location = loc;
          }
        }
      }

      // Clean up _fromBefore markers from all tests/steps, even if
      // stepLocations is empty (e.g., AST parse failed).
      dropBeforeMarkers(content);

      return (await includeSteps(content)) ? content : null;
    } else {
      // Text content - use common's detectTests for parsing
      let id = generateSpecId(specIdSource(config, file));
      let spec: any = {
        specId: id,
        contentPath: file,
        tests: [],
      };
      const fileType = config.fileTypes.find((fileType: any) =>
        fileType.extensions.includes(extension)
      );

      // Process executables
      if (fileType?.runShell) {
        const runShell = substituteFilePath(fileType.runShell, file);

        const test = {
          steps: [
            {
              runShell,
            },
          ],
        };

        const validation = validate({
          schemaKey: "test_v3",
          object: test,
          addDefaults: false,
          structuredErrors: true,
        });
        if (!validation.valid) {
          skipInvalidSpec(config, file, `Couldn't convert ${file} to a runShell step. Skipping.`, validation, test, "test_v3");
          return null;
        }

        spec.tests.push(test);

        // Finalize the spec the same way the non-runShell path does below:
        // validate spec_v3, then on success resolve paths, re-stamp the phase,
        // and push. Previously this branch `continue`d straight past the
        // shared finalization, so a runShell-typed file built a valid test but
        // never emitted a spec (#435). Skip parseContent — runShell files carry
        // no inline statements to parse.
        const specValidation = validate({
          schemaKey: "spec_v3",
          object: spec,
          addDefaults: false,
          structuredErrors: true,
        });
        if (!specValidation.valid) {
          skipInvalidSpec(config, file, `Tests from ${file} don't create a valid test specification. Skipping.`, specValidation, spec);
        } else {
          spec = await resolvePaths({
            config: config,
            object: spec,
            filePath: pathBase,
            // Detection only resolves specs — skip the discovery probe (3.1).
            objectType: "spec",
          });
          // Re-stamp the phase: resolvePaths isn't guaranteed to preserve
          // unknown keys. Mirrors the JSON/YAML and text branches.
          spec._phase = config._phaseByFile?.get(path.resolve(file)) ?? "main";
          stampSpecFile(spec, file, config, parsedText);
          return spec;
        }
        // runShell file whose spec didn't validate — no spec emitted.
        return null;
      }

      // Parse content using common's detectTests. testIdBase keys generated
      // testIds to the spec's stable path-derived ID instead of the absolute
      // file path.
      const expansion = expansions.get(file);
      const tests = await (await loadParseContent())({
        config: config,
        content: expansion?.content ?? content,
        fileType: fileType,
        filePath: file,
        testIdBase: id,
        onUpgrade: (upgradedFrom: string) => warnIfV2({ upgradedFrom }),
        onInvalid: (reason: string, details?: { schemaKey: string; object: any; errorObjects?: any[] }) => {
          const summary = details && summarizeSchemaErrors(details.errorObjects, details.object, details.schemaKey);
          // `reason` stands in when there's nothing to summarize: a drop with no
          // schema behind it (a duplicate test ID), or a caller that passes no
          // errorObjects. It's AJV's raw text, so the object isn't prepended.
          // shortJson: a step can be long, and the summary is what helps.
          noteInvalidSpec(config, file, summary ? `${shortJson(details?.object)}: ${summary}` : reason);
        },
      });
      if (expansion?.included.size) remapLocations(tests, expansion, file);
      spec.tests.push(...tests);

      // Remove tests with no steps
      spec.tests = spec.tests.filter(
        (test: any) => test.steps && test.steps.length > 0
      );

      // Validate spec
      const validation = validate({
        schemaKey: "spec_v3",
        object: spec,
        addDefaults: false,
        structuredErrors: true,
      });
      if (!validation.valid) {
        const message = `Skipped: the tests in \`${path.resolve(file)}\` don't form a valid test specification.`;
        // A document with no tests in it is just a document: no reason to give.
        if (spec.tests.length === 0) log(config, "debug", message);
        else skipInvalidSpec(config, file, message, validation, spec);
      } else {
        warnIfV2(validation);
        spec = await resolvePaths({
          config: config,
          object: spec,
          filePath: pathBase,
          // Detection only resolves specs — skip the discovery probe (3.1).
          objectType: "spec",
        });
        // An inline test statement can name `before` and `after` files too.
        // resolvePaths above made their paths absolute.
        if (spec.tests.some((test: any) => test.before || test.after)) {
          await mergeBeforeAfter(config, file, spec);
          const merged = validate({
            schemaKey: "spec_v3",
            object: spec,
            addDefaults: false,
            structuredErrors: true,
          });
          if (!merged.valid) {
            skipInvalidSpec(
              config,
              file,
              `Skipped: \`${path.resolve(file)}\` isn't a valid test specification once its \`before\` and \`after\` steps are added.`,
              merged,
              spec
            );
            return null;
          }
          spec = await resolvePaths({ config, object: merged.object, filePath: pathBase, objectType: "spec" });
          dropBeforeMarkers(spec);
        }
        // Re-stamp the phase: resolvePaths isn't guaranteed to preserve unknown
        // keys, so a text/markdown file referenced by beforeAll/afterAll would
        // otherwise silently fall back to "main". Mirrors the JSON/YAML branch.
        spec._phase = config._phaseByFile?.get(path.resolve(file)) ?? "main";
        stampSpecFile(spec, file, config, parsedText);
        return (await includeSteps(spec)) ? spec : null;
      }
    }
    // Reached only when a file yields no valid spec (e.g. text/markdown whose
    // assembled spec didn't validate) — nothing to emit.
    return null;
  };

  // Fan out the per-file parse with bounded concurrency, writing each result
  // into its file's slot so the emitted spec order is identical to serial
  // processing (and to `files`). runConcurrent with a limit of 1 degenerates to
  // sequential, so the only observable difference from the old loop is that the
  // I/O of independent files now overlaps.
  const slots: Array<any | null> = new Array(files.length).fill(null);
  await runConcurrent(
    files.map((_, i) => i),
    DETECTION_PARSE_CONCURRENCY,
    async (i) => {
      slots[i] = await parseOneFile(files[i]);
    }
  );
  // A test that uses `$$with` runs only where it's included (ADR 01267). One
  // that nothing includes stays, and resolveTests rejects it.
  const included: Set<string> | undefined = config._includedTests;
  for (const [i, spec] of slots.entries()) {
    if (!included?.size || !spec || !Array.isArray(spec.tests)) continue;
    // The spec file itself, not `contentPath`, which a spec can point at a page.
    const source = path.resolve(files[i]);
    const kept = spec.tests.filter((test: any, index: number) => {
      if (!included.has(testKey(source, index)) || matrixReferences(test.steps, "with").size === 0) return true;
      log(config, "info", `Skipped: test \`${test.testId}\` in \`${source}\` uses \`$$with\`, so it runs only where it's included.`);
      return false;
    });
    if (kept.length === spec.tests.length) continue;
    spec.tests = kept;
    if (kept.length === 0) slots[i] = null;
  }
  return slots.filter((spec) => spec != null);
}
