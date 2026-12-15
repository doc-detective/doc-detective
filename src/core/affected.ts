// Affected-test selection (ADR 01295). `changed` and `related` narrow a run to
// the specs a change reaches: through the files a spec reads, and through the
// manni citations on the pages it tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { contentHash } from "../common/src/textUtils.js";
import { requireYaml } from "./lazyYaml.js";
import { sanitizeFilesystemName } from "./utils.js";

// An inclusive line range, 1-based. N.5 is the gap between lines N and N+1.
export type Range = [number, number];
// A changed file's new-side line ranges, or null for the whole file.
export type Changes = Map<string, Range[] | null>;
// `integrity` is manni's hash of the cited lines.
export type Citation = { file: string; range: Range | null; integrity?: string } | { encrypted: true };
export type Git = (args: string[]) => string;

// Windows paths compare case-insensitively.
const norm = (file: string) => {
  const resolved = path.resolve(file);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};

// A diff path: unquoted, without its `a/` or `b/` prefix. null for /dev/null.
function diffPath(raw: string): string | null {
  // Git ends a name holding a space with a tab. Any other whitespace is the name's.
  let value = raw.replace(/	$/, "");
  if (value.startsWith('"')) {
    try {
      value = JSON.parse(value);
    } catch {
      value = value.slice(1, -1);
    }
  }
  if (value === "/dev/null") return null;
  return value.replace(/^[ab]\//, "");
}

// `git diff -U0` → each file's new-side changed lines. Pure deletions mark the
// lines either side of the gap. A deleted file, a rename's old side, a binary
// file, and a file with no hunks (such as a mode change) count whole.
export function parseDiff(text: string, root: string): Changes {
  const files: Changes = new Map();
  let oldPath: string | null = null;
  let current: string | null = null;
  const whole = (p: string | null) => {
    if (p) files.set(path.join(root, p), null);
  };
  // Lines left in the current hunk, old side and new side. Until they're
  // read, a line is hunk content, even one that reads `+++ something`.
  let oldLeft = 0;
  let newLeft = 0;
  for (const line of text.split(/\r?\n/)) {
    let match: RegExpExecArray | null;
    if (oldLeft > 0 || newLeft > 0) {
      if (line.startsWith("-")) oldLeft--;
      else if (line.startsWith("+")) newLeft--;
      else if (line.startsWith(" ")) {
        oldLeft--;
        newLeft--;
      }
      continue;
    }
    if (line.startsWith("diff --git ")) {
      oldPath = current = null;
    } else if (line.startsWith("rename from ")) {
      whole(line.slice("rename from ".length));
    } else if (line.startsWith("--- ")) {
      oldPath = diffPath(line.slice(4));
    } else if (line.startsWith("+++ ")) {
      current = diffPath(line.slice(4));
      if (current === null) whole(oldPath);
      else if (!files.has(path.join(root, current))) files.set(path.join(root, current), []);
    } else if ((match = /^Binary files (.+) and (.+) differ$/.exec(line))) {
      whole(diffPath(match[2]) ?? diffPath(match[1]));
    } else if ((match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line))) {
      oldLeft = match[2] === undefined ? 1 : Number(match[2]);
      newLeft = match[4] === undefined ? 1 : Number(match[4]);
      const ranges = current ? files.get(path.join(root, current)) : undefined;
      if (!ranges) continue;
      const start = Number(match[3]);
      const count = newLeft;
      ranges.push(count === 0 ? [Math.max(1, start), start + 1] : [start, start + count - 1]);
      // A hunk that removes lines also keeps its old lines, so a citation
      // still pinned to them matches, even after an earlier insertion moved
      // them. More may run; none is missed.
      const old: Range = [Number(match[1]), Number(match[1]) + oldLeft - 1];
      const last = ranges[ranges.length - 1];
      if (oldLeft > 0 && !(old[0] >= last[0] && old[1] <= last[1])) ranges.push(old);
      // An insertion sits between two old lines, so it keeps the gap: N.5
      // falls only in a citation that holds both lines N and N+1.
      if (oldLeft === 0 && old[0] + 1 !== start) ranges.push([old[0] + 0.5, old[0] + 0.5]);
    }
  }
  for (const [file, ranges] of files) if (ranges?.length === 0) files.set(file, null);
  return files;
}

// A citation's `lines`: a number or `"a-b"`.
export function parseLineRange(lines: unknown): Range | null {
  const match = /^(\d+)(?:-(\d+))?$/.exec(String(lines ?? "").trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2] ?? match[1])];
}

// Keys whose string value is a file a resolved spec reads. Resolution makes
// them absolute; a URL or a relative value isn't tracked.
const PATH_KEYS = new Set(["_specFile", "contentPath", "before", "after", "loadVariables", "descriptionPath", "bodyPath", "harPath", "elementImage", "includeSteps", "checkFile"]);
// Steps whose `path` is one file they read, or a list of them. The commands
// and requests compare their output with the copy saved there.
const PATH_STEPS = new Set(["includeSteps", "elementImage", "checkFile", "upload", "runShell", "runCode", "httpRequest", "runBrowserScript"]);

// The ID each of a context's steps runs under. An authored one stays. Any other
// comes from the test ID and a hash of the authored step, so the same step keeps
// its ID, and its capture's default filename, across runs. Sanitized because
// it's a filename too. Identical steps in one test get an ordinal suffix.
export function deriveStepIds(steps: any[], testId: unknown): string[] {
  const used = new Set(steps.map((step) => step.stepId).filter(Boolean));
  return steps.map((step) => {
    if (step.stepId) return step.stepId;
    const base = sanitizeFilesystemName(`${testId}~s${contentHash(step)}`, `step-${randomUUID()}`);
    let id = base;
    for (let suffix = 2; used.has(id); suffix++) id = `${base}-${suffix}`;
    used.add(id);
    return id;
  });
}

// The local files an OpenAPI description's `$ref`s reach, through every file
// they lead to. A file that's gone still counts, since its deletion is a change.
export function referencedFiles(description: string): string[] {
  const seen = new Set([description]);
  for (const file of seen) {
    const visited = new Set();
    const walk = (node: any) => {
      // YAML aliases can repeat a node, or hold a cycle.
      if (!node || typeof node !== "object" || visited.has(node)) return;
      visited.add(node);
      const ref = typeof node.$ref === "string" ? node.$ref.split("#")[0] : "";
      // A URL, but not a Windows drive, isn't a local file.
      if (ref && !/^[a-z][a-z\d+.-]+:/i.test(ref)) {
        let name = ref;
        try {
          name = decodeURIComponent(ref);
        } catch {
          // A literal `%`.
        }
        seen.add(path.resolve(path.dirname(file), name));
      }
      Object.values(node).forEach(walk);
    };
    walk(readYaml(file));
  }
  return [...seen];
}

// Every file or folder a resolved spec reads (ADR 01295, behavior 4). `refs`
// keeps each OpenAPI description's files across the specs of one selection.
export function specDependencies(spec: any, { outputDir, refs = new Map() }: { outputDir?: string; refs?: Map<string, string[]> } = {}): string[] {
  const out = new Set<string>();
  const stepIds = new Map<any, string>();
  for (const test of spec?.tests ?? []) {
    for (const context of test?.contexts ?? []) {
      const steps = context?.steps ?? [];
      deriveStepIds(steps, test.testId).forEach((id, i) => stepIds.set(steps[i], id));
    }
  }
  const add = (value: unknown) => {
    if (typeof value === "string" && path.isAbsolute(value)) out.add(path.resolve(value));
  };
  // A relative path still here resolves at run time: a state file or a capture
  // under its `directory`, else `outputDir`.
  const underOutput = (file: unknown, directory?: unknown) =>
    typeof file === "string" && !/^https?:\/\//i.test(file)
      ? path.resolve(outputDir ?? ".", typeof directory === "string" ? directory : "", file)
      : undefined;
  // Where a screenshot or recording goes. With no `path`, it's named for its step.
  const capture = (value: any, stepId: unknown, extension: string) => {
    if (!value) return undefined;
    const file = typeof value === "string" ? value : (value.path ?? (stepId ? `${stepId}${extension}` : undefined));
    return underOutput(file, value.directory);
  };
  const walk = (node: any) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const stepId = node.stepId ?? stepIds.get(node);
    for (const [key, value] of Object.entries<any>(node)) {
      if (PATH_KEYS.has(key)) add(value);
      if (key === "descriptionPath" && typeof value === "string" && path.isAbsolute(value)) {
        if (!refs.has(value)) refs.set(value, referencedFiles(value));
        refs.get(value)!.forEach(add);
      }
      if (PATH_STEPS.has(key)) [value?.path].flat().forEach(add);
      if (key === "screenshot") add(capture(value, stepId, ".png"));
      // A recording compares its checkpoints with a folder of baselines, as
      // resolveCheckpointsConfig finds it.
      if (key === "record" && (value?.checkpoints || value?.overwrite === "aboveVariation")) {
        const target = capture(value, stepId, ".mp4");
        const directory = value.checkpoints?.directory;
        if (target) add(directory ? path.resolve(path.dirname(target), directory) : `${target}.checkpoints`);
      }
      if (key === "loadState") add(underOutput(value?.path ?? value, value?.directory));
      // A string that isn't a `.txt` path names an environment variable.
      if (key === "loadCookie") add(underOutput(value?.path ?? (String(value).endsWith(".txt") ? value : undefined), value?.directory));
      // The run resolves these from the working directory. An app ID resolves
      // to a path that no change names.
      if (key === "startSurface") for (const surface of [value].flat()) for (const file of [surface?.app, surface?.install]) if (typeof file === "string") add(path.resolve(file));
      if (key === "requires" && Array.isArray(value?.files)) for (const file of value.files) if (typeof file === "string") add(path.resolve(file));
      if (key === "goTo") {
        const url = value?.url ?? value;
        if (typeof url === "string" && /^file:/i.test(url)) {
          try {
            add(fileURLToPath(url));
          } catch {
            // Not a local file's URL.
          }
        }
      }
      if (key === "location") add(value?.file);
      // A matrix `{ file }` source is a file the spec reads (ADR 01241).
      if (key === "matrix" && value && typeof value === "object") for (const source of Object.values<any>(value)) add(source?.file);
      // Every file an includeSteps chain read, stamped at detection.
      if (key === "_includedFiles" && Array.isArray(value)) value.forEach(add);
      if (value && typeof value === "object") walk(value);
    }
  };
  walk(spec);
  return [...out];
}

// Every glob, extglobs included, holds one of these.
const GLOB = /[*?[{(]/;

// Whether a changed set (normalized paths) holds a dependency: the file
// itself, a file inside it when it's a folder, or, for a glob such as a
// `checkFile` pattern, a file it matches.
function touched(dep: string, changed: Set<string>): boolean {
  const file = norm(dep);
  if (changed.has(file)) return true;
  const pattern = GLOB.test(file) ? slash(file) : undefined;
  for (const other of changed) {
    if (other.startsWith(file + path.sep)) return true;
    if (pattern && path.matchesGlob(slash(other), pattern)) return true;
  }
  return false;
}

// The pages whose citations pin a spec: the pages it tests, or, for a spec
// file with no page, the spec file itself, cited in a manni manifest keyed by
// its path.
function pagesOf(spec: any): string[] {
  const pages = [...new Set([spec?.contentPath, ...(spec?.tests ?? []).map((t: any) => t?.contentPath)].filter((p) => typeof p === "string"))];
  return pages.length > 0 ? pages : typeof spec?._specFile === "string" ? [spec._specFile] : [];
}

// The base `changed` compares against (ADR 01295, behavior 3). An explicit
// ref must exist. A detected one that the clone lacks comes back `missing`.
export function resolveBase({ ref, env, git }: { ref?: string; env: NodeJS.ProcessEnv; git: Git }): { base: string; missing?: true } {
  const has = (candidate: string) => {
    try {
      git(["rev-parse", "--verify", "--quiet", `${candidate}^{commit}`]);
      return true;
    } catch {
      return false;
    }
  };
  if (ref !== undefined) {
    if (has(ref)) return { base: ref };
    throw new Error(`Couldn't start the run: \`changed\` is \`${ref}\`, which isn't a commit, branch, or tag in this repository.`);
  }
  let candidate: string | undefined;
  if (env.GITHUB_BASE_REF) candidate = `origin/${env.GITHUB_BASE_REF}`;
  else if (env.CI_MERGE_REQUEST_DIFF_BASE_SHA) candidate = env.CI_MERGE_REQUEST_DIFF_BASE_SHA;
  else {
    try {
      candidate = git(["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"]).trim().replace(/^refs\/remotes\//, "");
    } catch {
      candidate = undefined;
    }
    // A default branch that was found but isn't fetched fails open, below.
    if (!candidate) candidate = "HEAD";
  }
  return has(candidate) ? { base: candidate } : { base: candidate, missing: true };
}

export type FoundChanges = {
  files: Changes;
  base: string | null;
  mergeBase: string | null;
  changedFiles: string[];
  relatedFiles: string[];
  root: string | null;
  fallback?: "no-git" | "no-base" | "no-diff";
  // Why git couldn't list the changed files, when the fallback is "no-diff".
  error?: string;
  // Why git couldn't return the patch, when every changed file matches whole.
  wholeFiles?: string;
  // A file's text at the merge-base, or undefined when it isn't there.
  baseText?: (file: string) => string | undefined;
};

// `git rev-parse --show-toplevel`'s path. Only the newline is git's: a folder's
// name can end in a space.
const rootPath = (output: string) => path.resolve(output.replace(/\r?\n$/, ""));

const slash = (p: string) => p.split(path.sep).join("/");

// The changed set (ADR 01295, behavior 2): git's changes since the base's
// merge-base, working tree and untracked files included, plus `related` files.
export function findChanges(
  config: { changed?: unknown; related?: unknown },
  { cwd = process.cwd(), env = process.env, git }: { cwd?: string; env?: NodeJS.ProcessEnv; git?: Git } = {}
): FoundChanges {
  const files: Changes = new Map();
  const out: FoundChanges = { files, base: null, mergeBase: null, changedFiles: [], relatedFiles: [], root: null };
  const wantsGit = config.changed === true || typeof config.changed === "string" || config.related === true;
  // Patches can be large: past this, matching falls back to whole files.
  const run: Git =
    git ??
    ((args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 }));
  // The root anchors citation sources in either mode, so it's looked up even
  // for a `related` list. Without git, a list still works.
  let root: string | undefined;
  try {
    root = rootPath(run(["rev-parse", "--show-toplevel"]));
    out.root = root;
  } catch {
    if (wantsGit) out.fallback = "no-git";
  }
  if (wantsGit) {
    if (root) {
      const resolved = resolveBase({ ref: typeof config.changed === "string" ? config.changed : undefined, env, git: run });
      out.base = resolved.base;
      try {
        if (resolved.missing) throw new Error("missing");
        out.mergeBase = run(["merge-base", resolved.base, "HEAD"]).trim();
      } catch {
        out.fallback = "no-base";
      }
      if (out.mergeBase) {
        const { mergeBase } = out;
        const texts = new Map<string, string | undefined>();
        out.baseText = (file) => {
          const name = slash(path.relative(root!, file));
          if (!texts.has(name)) {
            try {
              texts.set(name, run(["show", "--no-textconv", `${mergeBase}:${name}`]));
            } catch {
              texts.set(name, undefined);
            }
          }
          return texts.get(name);
        };
        const diffArgs = ["diff", "--no-color", "--no-ext-diff", "--no-relative", "-M"];
        // Every changed path, both sides of a rename included, even one with
        // no hunks: a pure rename, a mode change, an empty file.
        // `-z` entries are a status, then one path, or two for a rename or copy.
        let names: string[];
        let untracked: string[];
        try {
          names = run([...diffArgs, "--name-status", "-z", out.mergeBase]).split("\0");
          untracked = run(["ls-files", "--others", "--exclude-standard", "--full-name", "-z", ":/"]).split("\0");
        } catch (error: any) {
          // Without the full list, a skip could be wrong: every spec runs.
          out.fallback = "no-diff";
          out.error = String(error?.message ?? error);
          return out;
        }
        for (let i = 0; i < names.length - 1; ) {
          const count = /^[RC]/.test(names[i]) ? 2 : 1;
          for (const name of names.slice(i + 1, i + 1 + count)) if (name) files.set(path.join(root, name), null);
          i += 1 + count;
        }
        // Then the changed lines, where git can give them.
        try {
          // `--no-textconv`: a conversion driver's lines aren't the source's.
          const patch = run(["-c", "core.quotePath=false", ...diffArgs, "-U0", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", out.mergeBase]);
          for (const [file, ranges] of parseDiff(patch, root)) if (ranges) files.set(file, ranges);
        } catch (error: any) {
          // Too large to read: every changed file matches whole, and the run says so.
          out.wholeFiles = String(error?.message ?? error);
        }
        // A run's own output lands in `.doc-detective/` folders, untracked. A
        // tracked file there is an input, such as a `loadState` step's.
        for (const file of untracked) {
          if (file.trim() && !file.split("/").includes(".doc-detective")) files.set(path.join(root, file), null);
        }
        out.changedFiles = [...files.keys()].map((file) => slash(path.relative(root!, file))).sort();
      }
    }
  }
  if (Array.isArray(config.related)) {
    const known = new Map([...files.keys()].map((file) => [norm(file), file]));
    for (const entry of config.related) {
      if (typeof entry !== "string" || !entry.trim()) continue;
      const file = path.resolve(cwd, entry.trim());
      // A listed file matches whole, even if git also changed some of its lines.
      files.delete(known.get(norm(file)) ?? file);
      known.set(norm(file), file);
      files.set(file, null);
      out.relatedFiles.push(slash(path.relative(cwd, file)));
    }
    out.relatedFiles.sort();
  }
  return out;
}

// A page's frontmatter as an object, or {}.
function frontmatter(text: string): any {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return {};
  try {
    const data = requireYaml().parse(match[1]);
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function readYaml(file: string): any {
  try {
    return requireYaml().parse(fs.readFileSync(file, "utf8")) ?? {};
  } catch {
    return {};
  }
}

// The nearest manni.config.yaml from `cwd` up to the git root.
function findManniConfig(cwd: string, gitRoot?: string): string | undefined {
  let dir = path.resolve(cwd);
  const stop = gitRoot ? norm(gitRoot) : undefined;
  for (;;) {
    for (const name of ["manni.config.yaml", "manni.config.yml"]) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate)) return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir || norm(dir) === stop) return undefined;
    dir = parent;
  }
}

// A page → its citations (ADR 01295, behavior 5), read where manni reads them:
// frontmatter `citations`, and manifests that own `citations`, joined by path
// or by a frontmatter field. Sources resolve from `cite.root`, else the git root.
export function loadCitations({ cwd = process.cwd(), gitRoot }: { cwd?: string; gitRoot?: string } = {}) {
  const configFile = findManniConfig(cwd, gitRoot);
  const config = configFile ? readYaml(configFile) : {};
  const configDir = configFile ? path.dirname(configFile) : cwd;
  const sourceRoot = typeof config?.cite?.root === "string" ? path.resolve(configDir, config.cite.root) : (gitRoot ?? cwd);

  // A page's path as the config spells one.
  const label = (page: string) => slash(path.relative(configDir, page));
  // Whether a collection's `paths`, less its `exclude` globs, hold a page, as
  // manni decides it: an entry is a glob, a file, or a folder.
  const isMember = (collection: any, page: string): boolean => {
    const name = label(page);
    const list = (value: unknown) => [value ?? []].flat().map((entry) => String(entry).replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, ""));
    const holds = (entry: string) => (GLOB.test(entry) ? path.matchesGlob(name, entry) : name === entry || name.startsWith(`${entry}/`));
    return (collection?.paths === undefined || list(collection.paths).some(holds)) && !list(collection?.exclude).some((glob) => path.matchesGlob(name, glob));
  };
  const sidecars = [
    ...(Array.isArray(config?.collections)
      ? config.collections.flatMap((c: any) => (Array.isArray(c?.externalMetadata) ? c.externalMetadata.map((s: any) => ({ ...s, member: (page: string) => isMember(c, page) })) : []))
      : []),
    ...(Array.isArray(config?.meta?.sidecars) ? config.meta.sidecars : []),
  ].filter((s: any) => typeof s?.file === "string" && Array.isArray(s.keys) && s.keys.includes("citations"));
  type Manifests = { byPath: Map<string, any[]>; byField: { field: string; entries: Map<string, any[]>; member?: (page: string) => boolean }[] };
  const addManifest = (into: Manifests, file: string, { join, member }: { join?: unknown; member?: (page: string) => boolean }) => {
    const manifest = readYaml(file);
    const entries = Object.entries(manifest && typeof manifest === "object" ? manifest : {});
    if (typeof join === "string" && join !== "path") {
      into.byField.push({ field: join, entries: new Map(entries.map(([key, value]: [string, any]) => [key, value?.citations ?? []])), member });
    } else {
      for (const [key, value] of entries as [string, any][]) {
        if (Array.isArray(value?.citations)) into.byPath.set(norm(path.resolve(configDir, key)), value.citations);
      }
    }
  };
  // Fixed manifests load once and serve every page.
  const shared: Manifests = { byPath: new Map(), byField: [] };
  for (const sidecar of sidecars) if (!sidecar.file.includes("{page}")) addManifest(shared, path.resolve(configDir, sidecar.file), sidecar);
  // A `{page}` manifest belongs to one page, so it's read for that page's
  // lookup only (manni proposal 0058). `{page}` is the page's path from the
  // config's folder, with `/` separators and no extension.
  const perPage = sidecars.filter((s: any) => s.file.includes("{page}"));
  const manifestFor = (sidecar: any, page: string) => path.resolve(configDir, sidecar.file.replace("{page}", label(page).replace(/\.[^./]*$/, "")));
  const readPerPage = (page: string): Manifests => {
    const own: Manifests = { byPath: new Map(), byField: [] };
    for (const sidecar of perPage) addManifest(own, manifestFor(sidecar, page), sidecar);
    return own;
  };

  const toCitation = (entry: any): Citation | null => {
    const file = entry?.source?.file;
    if (typeof file !== "string" || !file) return null;
    if (file.startsWith("~")) return { encrypted: true };
    const { integrity } = entry.source;
    return { file: path.resolve(sourceRoot, file), range: parseLineRange(entry.source.lines), ...(typeof integrity === "string" && { integrity }) };
  };

  const cache = new Map<string, Citation[]>();
  const citationsFor = (page: string): Citation[] => {
    const key = norm(page);
    const cached = cache.get(key);
    if (cached) return cached;
    let text = "";
    try {
      text = fs.readFileSync(page, "utf8");
    } catch {
      cache.set(key, []);
      return [];
    }
    const fm = frontmatter(text);
    const entries = [...(Array.isArray(fm.citations) ? fm.citations : [])];
    for (const { byPath, byField } of [shared, readPerPage(page)]) {
      entries.push(...(byPath.get(key) ?? []));
      for (const { field, entries: map, member } of byField) {
        // A path join names its page. A shared field value doesn't, so only
        // the manifest's own collection joins by one.
        if (member && !member(page)) continue;
        const value = fm[field];
        const found = value === undefined ? undefined : map.get(String(value));
        if (Array.isArray(found)) entries.push(...found);
      }
    }
    const citations = entries.map(toCitation).filter((c): c is Citation => c !== null);
    cache.set(key, citations);
    return citations;
  };
  // The files outside a page that its citations can come from. A change to one
  // can add or remove a pin, so it counts as a change to a cited page. Which
  // entries changed isn't compared, so a shared manifest reaches every cited page.
  const inputs = (page: string): string[] =>
    configFile ? [configFile, ...sidecars.map((sidecar: any) => manifestFor(sidecar, page))] : [];
  return Object.assign(citationsFor, { inputs });
}

// manni's hash of cited lines: no BOM, LF endings, and no final newline.
const hashLines = (lines: string[]) => `sha256-${createHash("sha256").update(lines.join("\n")).digest("hex")}`;
const splitLines = (text: string) => text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");

// Where a pin's lines are in the revisions a diff compares (behavior 5). A pin
// keeps the line numbers it was written with, which an earlier commit can have
// made stale, so its hash finds the lines. null means they're in neither the
// base nor the working tree, so any change to the file counts.
function locatePin(citation: { file: string; range: Range; integrity?: string }, baseText: (file: string) => string | undefined): Range[] | null {
  const { file, range, integrity } = citation;
  // Without a hash, the line numbers are all there is.
  if (!integrity?.startsWith("sha256-")) return [range];
  const [start, end] = range;
  const length = end - start + 1;
  const base = baseText(file);
  const holds = (lines: string[], from: number) => from + length - 1 <= lines.length && hashLines(lines.slice(from - 1, from - 1 + length)) === integrity;
  const lines = base === undefined ? [] : splitLines(base);
  if (holds(lines, start)) return [range];
  const found: Range[] = [];
  for (let from = 1; from + length - 1 <= lines.length; from++) if (holds(lines, from)) found.push([from, from + length - 1]);
  if (found.length > 0) return [range, ...found];
  // A pin added with the code it cites holds in the working tree.
  try {
    if (holds(splitLines(fs.readFileSync(file, "utf8")), start)) return [range];
  } catch {
    // Not readable: nothing to place the pin by.
  }
  return null;
}

// "beforeAny" is the pre-ADR 01169 name for "beforeAll", still in older plans.
const isSetup = (spec: any) => ["beforeAll", "beforeAny", "afterAll"].includes(spec?._phase);

export type Selection = {
  specs: any[];
  mainCount: number;
  runSpecs: number;
  all: null | "config" | "setup";
  allFile?: string;
  // Everything runs because `allFile`, a setup page, cites an encrypted source.
  encryptedSetup?: true;
  encryptedPages: number;
};

// Which specs a changed set reaches (ADR 01295, behaviors 4–8).
export function selectAffected(
  specs: any[],
  {
    changed, configPaths, citationsFor, outputDir, baseText,
  }: {
    changed: Changes;
    configPaths: string[];
    citationsFor: ((page: string) => Citation[]) & { inputs?: (page: string) => string[] };
    outputDir?: string;
    baseText?: (file: string) => string | undefined;
  }
): Selection {
  const changes = new Map([...changed].map(([file, ranges]) => [norm(file), ranges]));
  const hit = (file: string) => changes.has(norm(file));
  const keys = new Set(changes.keys());
  const refs = new Map<string, string[]>();
  const reads = (spec: any) => specDependencies(spec, { outputDir, refs }).find((dep) => touched(dep, keys));
  const main = specs.filter((spec) => !isSetup(spec));
  const cited = (citation: Citation) => {
    if ("encrypted" in citation) return true;
    if (!hit(citation.file)) return false;
    const ranges = changes.get(norm(citation.file));
    if (!ranges || !citation.range) return true;
    const pins = baseText ? locatePin({ ...citation, range: citation.range }, baseText) : [citation.range];
    return pins === null || pins.some(([start, end]) => ranges.some(([a, b]) => a <= end && start <= b));
  };
  // A changed manifest or manni config that a page's citations can come from.
  const repinned = (page: string) => citationsFor.inputs?.(page).find(hit);
  const encrypted = new Set<string>();
  for (const spec of main) for (const page of pagesOf(spec)) if (citationsFor(page).some((c) => "encrypted" in c)) encrypted.add(norm(page));

  const runAll = (all: "config" | "setup", allFile: string, encryptedSetup?: true): Selection => ({
    specs, mainCount: main.length, runSpecs: main.length, all, allFile, ...(encryptedSetup && { encryptedSetup }), encryptedPages: encrypted.size,
  });
  const configFile = configPaths.find(hit);
  if (configFile) return runAll("config", configFile);
  for (const spec of specs.filter(isSetup)) {
    const file = reads(spec);
    if (file) return runAll("setup", file);
    // A setup page's citations count too. An encrypted one can't be matched,
    // so it counts as changed, as it does on a main page.
    for (const page of pagesOf(spec)) {
      // The real change is the better reason, so an encrypted source comes last.
      const citations = citationsFor(page);
      const changedFile = citations.find((c): c is Extract<Citation, { file: string }> => "file" in c && cited(c))?.file ?? (citations.length > 0 ? repinned(page) : undefined);
      if (changedFile) return runAll("setup", changedFile);
      if (citations.some((c) => "encrypted" in c)) return runAll("setup", page, true);
    }
  }

  // A citation selects every spec on its page. Mapping claim lines to test
  // spans would narrow this for long pages.
  // A page that cites nothing can't be pinned to the code its tests exercise,
  // so its spec always runs: only citations on every page earn a skip.
  const selected = new Set(
    main.filter((spec) => {
      const pages = pagesOf(spec);
      return pages.length === 0 || pages.some((page) => citationsFor(page).length === 0 || citationsFor(page).some(cited) || repinned(page)) || reads(spec) !== undefined;
    })
  );
  return {
    specs: selected.size === 0 ? [] : specs.filter((spec) => isSetup(spec) || selected.has(spec)),
    mainCount: selected.size,
    runSpecs: main.length,
    all: null,
    encryptedPages: encrypted.size,
  };
}

// Steps that reach code outside the repo's files. A URL counts only when it
// points at your app: relative, localhost, the config's origin, or built from
// a `$VAR`. An outside site isn't your code to cite.
const COMMAND_STEPS = ["runShell", "runCode", "startSurface"];
const URL_STEPS = ["goTo", "httpRequest", "checkLink"];

function reachesYourApp(value: unknown, origin?: string): boolean {
  const url = typeof value === "string" ? value : (value as any)?.url;
  // An OpenAPI request takes its URL from the description's servers, which
  // this check doesn't load, so it counts: at worst, one citation to add.
  if (typeof url !== "string") return Boolean((value as any)?.openApi);
  if (url.includes("$")) return true;
  let host: string;
  let hostname: string;
  try {
    ({ host, hostname } = new URL(url));
  } catch {
    return true; // Relative: resolved against your origin.
  }
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname) || hostname.endsWith(".localhost")) return true;
  try {
    return origin !== undefined && new URL(origin).host === host;
  } catch {
    return false;
  }
}

export type Uncited = { specId: string; page: string; reaches: string[]; changed?: boolean };

// Main specs that reach code a citation should name, from a page that carries
// no citation. Each is listed with the first such page. `--changed` can't see
// when that code changes (ADR 01295).
export function uncitedSpecs(
  specs: any[],
  { citationsFor, origin, changed, outputDir }: { citationsFor: (page: string) => Citation[]; origin?: string; changed?: Changes; outputDir?: string }
): Uncited[] {
  const changes = changed ? new Set([...changed.keys()].map(norm)) : undefined;
  const refs = new Map<string, string[]>();
  const out: Uncited[] = [];
  for (const spec of specs) {
    if (isSetup(spec)) continue;
    const [fallback = ""] = pagesOf(spec);
    const reaches = new Set<string>();
    let uncitedPage: string | undefined;
    for (const test of spec?.tests ?? []) {
      const page = typeof test?.contentPath === "string" ? test.contentPath : fallback;
      if (page && citationsFor(page).length > 0) continue;
      const before = reaches.size;
      for (const step of [...(test?.steps ?? []), ...(test?.contexts ?? []).flatMap((context: any) => context?.steps ?? [])]) {
        for (const key of COMMAND_STEPS) if (step && key in step) reaches.add(key);
        for (const key of URL_STEPS) if (step && key in step && reachesYourApp(step[key], origin)) reaches.add(key);
      }
      if (reaches.size > before) uncitedPage ??= page;
    }
    if (uncitedPage === undefined) continue;
    const entry: Uncited = { specId: String(spec?.specId ?? ""), page: uncitedPage, reaches: [...reaches] };
    if (changes) entry.changed = specDependencies(spec, { outputDir, refs }).some((dep) => touched(dep, changes));
    out.push(entry);
  }
  return out;
}

// The git root above `cwd`, or undefined without git.
export function gitRoot(cwd: string = process.cwd()): string | undefined {
  try {
    return rootPath(execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    return undefined;
  }
}

// Where the fix is explained, for messages that point there.
export const CITATIONS_DOCS = "https://docs.doc-detective.com/docs/ci/citations";
export const CITE_COMMAND = "manni cite add <page>:<line> <file>:<lines>";
