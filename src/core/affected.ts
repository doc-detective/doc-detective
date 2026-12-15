// Affected-test selection (ADR 01295). `changed` and `related` narrow a run to
// the specs a change reaches: through the files a spec reads, and through the
// manni citations on the pages it tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { contentHash } from "../common/src/textUtils.js";
import { requireYaml } from "./lazyYaml.js";
import { sanitizeFilesystemName } from "./utils.js";

// An inclusive line range, 1-based. N.5 is the gap between lines N and N+1.
export type Range = [number, number];
// A changed file's new-side line ranges, or null for the whole file.
export type Changes = Map<string, Range[] | null>;
// `integrity` is manni's hash of the cited lines. A source that's encrypted, or
// in another repository, can't be matched to a change.
export type Citation = { file: string; range: Range | null; integrity?: string } | { encrypted: true } | { repo: string };
export type Git = (args: string[]) => string;

// Windows paths compare case-insensitively.
const norm = (file: string) => {
  const resolved = path.resolve(file);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};

// Git's C-style quoting: the bytes of a UTF-8 name, some as escapes.
const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 };
function unquote(quoted: string): string {
  const parts = quoted.slice(1, -1).match(/\\[0-7]{3}|\\.|[^\\]+/gs) ?? [];
  return Buffer.concat(
    parts.map((part) => {
      if (part[0] !== "\\") return Buffer.from(part);
      const escape = part.slice(1);
      return escape.length === 3 ? Buffer.from([parseInt(escape, 8)]) : escape in ESCAPES ? Buffer.from([ESCAPES[escape]]) : Buffer.from(escape);
    })
  ).toString("utf8");
}

// A diff path: unquoted, without its `a/` or `b/` prefix. null for /dev/null.
function diffPath(raw: string): string | null {
  // Git ends a name holding a space with a tab. Any other whitespace is the name's.
  let value = raw.replace(/	$/, "");
  if (value.startsWith('"')) value = unquote(value);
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
      if (/^file:/i.test(ref)) {
        try {
          seen.add(fileURLToPath(ref));
        } catch {
          // Not a local file's URL.
        }
        // Any other URL, but not a Windows drive, isn't a local file.
      } else if (ref && !/^[a-z][a-z\d+.-]+:/i.test(ref)) {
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
  // A loaded OpenAPI definition can refer to itself.
  const walked = new Set<any>();
  const walk = (node: any) => {
    if (!node || typeof node !== "object" || walked.has(node)) return;
    walked.add(node);
    if (Array.isArray(node)) return node.forEach(walk);
    const stepId = node.stepId ?? stepIds.get(node);
    for (const [key, value] of Object.entries<any>(node)) {
      if (PATH_KEYS.has(key)) add(value);
      // A config's description path can be relative to the working directory.
      if (key === "descriptionPath" && typeof value === "string" && !/^https?:/i.test(value)) {
        const file = path.resolve(value);
        if (!refs.has(file)) refs.set(file, referencedFiles(file));
        refs.get(file)!.forEach(add);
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

// Whether a file (normalized) is inside a changed path. Git lists a submodule
// as one path, and `related` can name a folder.
function inChangedFolder(file: string, changed: { has(file: string): boolean }): boolean {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    if (changed.has(dir)) return true;
    if (path.dirname(dir) === dir) return false;
  }
}

// Whether a changed set (normalized paths) holds a dependency: the file
// itself, a file inside it when it's a folder, or, for a glob such as a
// `checkFile` pattern, a file it matches.
function touched(dep: string, changed: Set<string>): boolean {
  const file = norm(dep);
  if (changed.has(file) || inChangedFolder(file, changed)) return true;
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
export function pagesOf(spec: any): string[] {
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

// A file's text at the merge-base: undefined when it isn't there, null when git
// couldn't return it.
export type BaseText = (file: string) => string | undefined | null;

// An explicit `changed` ref that doesn't exist is a usage error, even for a run
// that finds no specs to select from. Without git, the run fails open later.
export function checkChangedRef(config: { changed?: unknown }, cwd: string = process.cwd()): void {
  if (typeof config?.changed !== "string") return;
  const git: Git = (args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try {
    git(["rev-parse", "--show-toplevel"]);
  } catch {
    return;
  }
  resolveBase({ ref: config.changed, env: {}, git });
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
  baseText?: BaseText;
};

// `git rev-parse --show-toplevel`'s path. Only the newline is git's: a folder's
// name can end in a space or, outside Windows, a carriage return.
const rootPath = (output: string) => path.resolve(output.replace(process.platform === "win32" ? /\r?\n$/ : /\n$/, ""));

// Why a git command failed, for a message.
const gitFailure = (error: any) => (error?.code === "ENOBUFS" ? "git's output is too large" : "git failed");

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
        const texts = new Map<string, string | undefined | null>();
        out.baseText = (file) => {
          const name = slash(path.relative(root!, file));
          if (!texts.has(name)) {
            try {
              texts.set(name, run(["show", "--no-textconv", `${mergeBase}:${name}`]));
            } catch (error: any) {
              // Git's own exit means it has no such file. Anything else, such
              // as too much output, leaves the text unknown.
              texts.set(name, typeof error?.status === "number" && !error.code ? undefined : null);
            }
          }
          return texts.get(name);
        };
        const diffArgs = ["diff", "--no-color", "--no-ext-diff", "--no-relative", "--ignore-submodules=none", "-M"];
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
          out.error = gitFailure(error);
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
          for (const [file, ranges] of parseDiff(patch, root)) if (ranges && files.has(file)) files.set(file, ranges);
        } catch (error: any) {
          // Too large to read: every changed file matches whole, and the run says so.
          out.wholeFiles = gitFailure(error);
        }
        // A run's own output lands in `.doc-detective/` folders, untracked. A
        // tracked file there is an input, such as a `loadState` step's.
        for (const file of untracked) {
          if (file && !file.split("/").includes(".doc-detective")) files.set(path.join(root, file), null);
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

function readYaml(file: string): any {
  try {
    return requireYaml().parse(fs.readFileSync(file, "utf8")) ?? {};
  } catch {
    return {};
  }
}

type FileCitation = Extract<Citation, { file: string }>;

export type CitationsFor = ((page: string) => Citation[]) & {
  // The files outside a page that its citations can come from. `entry` is the
  // page's key in a manifest.
  inputs?: (page: string) => { file: string; entry?: string }[];
  // Where a pin's lines are in the revisions a diff compares (behavior 5), or
  // null when they're in neither, so any change to the file counts.
  locate?: (citation: FileCitation & { range: Range }, baseText: BaseText) => Range[] | null;
};

// The manni functions citations are read with. Its package is large, so it
// installs and loads only for a project that has citations (ADR 01295).
const MANNI = "@hawkeyexl/manni";
const CITE_FUNCTIONS = ["resolveCiteRun", "sidecarsFor", "pickExtractor", "citationInputs", "splitLines", "pinOfLines", "findWindows"];

async function loadCite(cacheDir?: string): Promise<any> {
  const { loadHeavyDep } = await import("../runtime/loader.js");
  const { cite } = await loadHeavyDep<any>(MANNI, { ctx: { cacheDir } });
  const missing = CITE_FUNCTIONS.filter((name) => typeof cite?.[name] !== "function");
  if (missing.length > 0) throw new Error(`the installed \`${MANNI}\` has no \`cite.${missing[0]}\`. Update it`);
  return cite;
}

// Where a manni config could govern `cwd`: in it, or in a folder above, up to
// the first that has one or the repository's root. manni finds and reads the
// config itself. This says whether to load manni, and names a config that the
// change deleted.
function manniConfigs(cwd: string): { exists: boolean; paths: string[] } {
  const paths: string[] = [];
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    const here = ["yaml", "yml"].map((extension) => path.join(dir, `manni.config.${extension}`));
    paths.push(...here);
    if (here.some((file) => fs.existsSync(file))) return { exists: true, paths };
    if (path.dirname(dir) === dir || fs.existsSync(path.join(dir, ".git"))) return { exists: false, paths };
  }
}

// Each page's citations (ADR 01295, behavior 5), read by manni: its config,
// collections, manifests, page formats, and source root. Throws when manni
// can't load, or refuses the project's config or manifests.
export async function loadCitations(
  pages: string[],
  { cwd = process.cwd(), cacheDir, load = loadCite }: { cwd?: string; cacheDir?: string; load?: (cacheDir?: string) => Promise<any> } = {}
): Promise<CitationsFor> {
  const texts = new Map<string, { page: string; text: string }>();
  for (const page of pages) {
    try {
      if (!texts.has(norm(page))) texts.set(norm(page), { page: path.resolve(page), text: fs.readFileSync(page, "utf8") });
    } catch {
      // Gone or unreadable: it cites nothing.
    }
  }
  const configs = manniConfigs(cwd);
  const configInputs = configs.paths.map((file) => ({ file }));
  if (!configs.exists && ![...texts.values()].some(({ text }) => text.includes("citations"))) {
    return Object.assign(() => [], { inputs: () => configInputs });
  }

  const cite = await load(cacheDir);
  // `-` keeps manni from selecting a collection's pages: these are the pages.
  const run = await cite.resolveCiteRun({ cwd, inputs: ["-"] });
  const sidecars = await cite.sidecarsFor(run, { base: cwd, pages: [...texts.values()].map(({ page }) => page) });
  const toCitation = (entry: any): Citation | null => {
    const { file, lines, integrity, repo } = entry?.source ?? {};
    if (typeof file !== "string" || !file) return null;
    if (file.startsWith("~")) return { encrypted: true };
    if (repo !== undefined) return { repo: String(repo) };
    return { file: path.resolve(run.root, file), range: parseLineRange(lines), ...(typeof integrity === "string" && { integrity }) };
  };
  const found = new Map<string, { citations: Citation[]; manifest?: { file: string; entry?: string } }>();
  for (const [key, { page, text }] of texts) {
    const label = slash(path.relative(cwd, page));
    // manni has no format for a spec file, which has no metadata of its own.
    // Read as Markdown, it takes its citations from its manifest.
    let format: string | undefined;
    let extracted: any;
    try {
      cite.pickExtractor(label);
    } catch {
      format = "markdown";
    }
    try {
      extracted = cite.pickExtractor(label, format).extract(text, label);
    } catch {
      continue; // Malformed metadata cites nothing, so the page's specs run.
    }
    const sidecar = await sidecars?.forPage(label, text, format);
    const entries: any[] = cite.citationInputs(label, extracted, sidecar?.citations).map(({ entry }: any) => entry);
    found.set(key, {
      citations: entries.map(toCitation).filter((c): c is Citation => c !== null),
      ...(sidecar?.owner && { manifest: { file: sidecar.owner.path, entry: sidecar.entry } }),
    });
  }

  const locate: CitationsFor["locate"] = ({ file, range: [start, end], integrity }, baseText) => {
    // Without a hash, nothing says whether the line numbers still hold.
    if (!integrity) return null;
    const base = baseText(file);
    if (base === null) return null;
    const lines: string[] = base === undefined ? [] : cite.splitLines(base);
    const length = end - start + 1;
    // Every place the lines appear: a copy at the pin's own line numbers
    // doesn't prove that they never moved. manni caps the search.
    const { starts, truncated } = cite.findWindows(lines, length, integrity, undefined, { around: start });
    if (truncated) return null;
    if (starts.length > 0) return [[start, end], ...starts.map((from: number): Range => [from, from + length - 1])];
    // A pin added with the code it cites holds in the working tree.
    try {
      if (cite.pinOfLines(cite.splitLines(fs.readFileSync(file, "utf8")), { start, end }) === integrity) return [[start, end]];
    } catch {
      // Not readable: nothing to place the pin by.
    }
    return null;
  };
  return Object.assign((page: string) => found.get(norm(page))?.citations ?? [], {
    inputs: (page: string) => [...configInputs, ...[found.get(norm(page))?.manifest ?? []].flat()],
    locate,
  });
}

// "beforeAny" is the pre-ADR 01169 name for "beforeAll", still in older plans.
const isSetup = (spec: any) => ["beforeAll", "beforeAny", "afterAll"].includes(spec?._phase);

export type Selection = {
  specs: any[];
  mainCount: number;
  runSpecs: number;
  all: null | "config" | "setup";
  allFile?: string;
  // Everything runs because `allFile`, a setup page, cites a source that can't
  // be matched, not because it changed.
  unmatchedSetup?: "encrypted" | "repo";
  encryptedPages: number;
  // Pages that cite a source in another repository.
  repoPages: number;
};

// Which specs a changed set reaches (ADR 01295, behaviors 4–8).
export function selectAffected(
  specs: any[],
  {
    changed, configPaths, setupPaths = [], citationsFor, outputDir, baseText,
  }: {
    changed: Changes;
    configPaths: string[];
    // The configured beforeAll and afterAll paths: a deleted one has no spec.
    setupPaths?: string[];
    citationsFor: CitationsFor;
    outputDir?: string;
    baseText?: BaseText;
  }
): Selection {
  const changes = new Map([...changed].map(([file, ranges]) => [norm(file), ranges]));
  const hit = (file: string) => changes.has(norm(file));
  const keys = new Set(changes.keys());
  const refs = new Map<string, string[]>();
  const reads = (spec: any) => specDependencies(spec, { outputDir, refs }).find((dep) => touched(dep, keys));
  const main = specs.filter((spec) => !isSetup(spec));
  // Finding a pin searches its file, and several specs can share a page.
  const placed = new Map<Citation, Range[] | null>();
  const place = (citation: FileCitation & { range: Range }) => {
    if (!baseText || !citationsFor.locate) return [citation.range];
    if (!placed.has(citation)) placed.set(citation, citationsFor.locate(citation, baseText));
    return placed.get(citation)!;
  };
  const cited = (citation: Citation) => {
    if (!("file" in citation)) return true;
    if (!hit(citation.file)) return inChangedFolder(norm(citation.file), changes);
    const ranges = changes.get(norm(citation.file));
    if (!ranges || !citation.range) return true;
    const pins = place(citation as FileCitation & { range: Range });
    return pins === null || pins.some(([start, end]) => ranges.some(([a, b]) => a <= end && start <= b));
  };
  // A changed manifest or manni config that a page's citations can come from.
  // A page with no citations now may have lost them to the change. A manifest
  // whose base never named the page can't have held any for it.
  const repinned = (page: string) =>
    citationsFor.inputs?.(page).find(({ file, entry }) => {
      // This repository has no base text for a file in a submodule.
      if (!hit(file)) return inChangedFolder(norm(file), changes);
      if (citationsFor(page).length > 0 || entry === undefined || !baseText) return true;
      const base = baseText(file);
      return base === null || base?.includes(entry);
    })?.file;
  const pagesWith = (kind: "encrypted" | "repo") =>
    new Set(main.flatMap(pagesOf).filter((page) => citationsFor(page).some((c) => kind in c)).map(norm)).size;
  const counts = { encryptedPages: pagesWith("encrypted"), repoPages: pagesWith("repo") };

  const runAll = (all: "config" | "setup", allFile: string, unmatchedSetup?: "encrypted" | "repo"): Selection => ({
    specs, mainCount: main.length, runSpecs: main.length, all, allFile, ...(unmatchedSetup && { unmatchedSetup }), ...counts,
  });
  const configFile = configPaths.find((file) => hit(file) || inChangedFolder(norm(file), changes));
  if (configFile) return runAll("config", configFile);
  const setupPath = setupPaths.find((file) => touched(file, keys));
  if (setupPath) return runAll("setup", setupPath);
  for (const spec of specs.filter(isSetup)) {
    const file = reads(spec);
    if (file) return runAll("setup", file);
    // A setup page's citations count too. An encrypted one can't be matched,
    // so it counts as changed, as it does on a main page.
    for (const page of pagesOf(spec)) {
      // The real change is the better reason, so an unmatched source comes last.
      const citations = citationsFor(page);
      const changedFile = citations.find((c): c is FileCitation => "file" in c && cited(c))?.file ?? repinned(page);
      if (changedFile) return runAll("setup", changedFile);
      const unmatched = citations.find((c) => !("file" in c));
      if (unmatched) return runAll("setup", page, "repo" in unmatched ? "repo" : "encrypted");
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
    ...counts,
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

// Where the fix is explained, for messages that point there.
export const CITATIONS_DOCS = "https://docs.doc-detective.com/docs/ci/citations";
export const CITE_COMMAND = "manni cite add <page>:<line> <file>:<lines>";
