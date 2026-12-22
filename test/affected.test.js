// Affected-test selection (ADR 01295): `changed` / `related` run only the
// specs a change reaches, through file references and manni citations.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import {
  parseDiff,
  parseLineRange,
  specDependencies,
  resolveBase,
  loadCitations,
  selectAffected,
  findChanges,
  uncitedSpecs,
  configDependencies,
} from "../dist/core/affected.js";
import { deriveStepIds } from "../dist/core/portable/loop.js";
import { schemas } from "../dist/common/src/index.js";
import { freezeAllowanceMs } from "./freeze-allowance.js";

// A CLI child's environment, without this machine's Doc Detective config.
const cliEnv = (dir) => {
  const { DOC_DETECTIVE, DOC_DETECTIVE_CONFIG, DOC_DETECTIVE_API, DOC_DETECTIVE_API_FILE, ...env } = process.env;
  return { ...env, NO_COLOR: "1", XDG_CONFIG_HOME: path.join(dir, ".git", "no-user-config"), DOC_DETECTIVE_SKIP_AUTO_UPDATE: "1" };
};

// Every page and spec file under a folder, as a run would pass them.
const pagesIn = (dir) =>
  fs.readdirSync(dir, { recursive: true }).filter((file) => /\.(md|spec\.json)$/.test(file)).map((file) => path.join(dir, file));

const root = path.resolve("/repo");
const abs = (p) => path.join(root, p);
// Pin spec files to an untouched source in a manni manifest, so they run only
// when a change reaches them. An uncited spec always runs.
const pinSpecs = (dir, ids) => {
  fs.writeFileSync(path.join(dir, "pinned.ts"), "pinned\n");
  fs.writeFileSync(path.join(dir, "manni.config.yaml"), "collections:\n  - name: specs\n    paths: ['**/*.spec.json']\n    externalMetadata:\n      - file: citations.yaml\n        keys: [citations]\n");
  fs.writeFileSync(path.join(dir, "citations.yaml"), ids.map((id) => `${id}.spec.json:\n  citations:\n    - source: { file: pinned.ts }\n`).join(""));
};

describe("affected: parseDiff (ADR 01295)", function () {
  it("reads new-side hunks per file", function () {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -3,2 +3,4 @@ fn",
      "-a",
      "-b",
      "+a",
      "+b",
      "+c",
      "+d",
      "@@ -10 +12 @@",
      "-x",
      "+y",
    ].join("\n");
    assert.deepEqual([...parseDiff(diff, root)], [[abs("src/a.ts"), [[3, 6], [12, 12], [10, 10]]]]);
  });

  it("marks the lines either side of a pure deletion, and the deleted lines", function () {
    const diff = ["--- a/x.md", "+++ b/x.md", "@@ -5,2 +4,0 @@", "-a", "-b"].join("\n");
    assert.deepEqual(parseDiff(diff, root).get(abs("x.md")), [[4, 5], [5, 6]]);
  });

  it("treats a deleted file, a new file's old side, and a binary file as whole files", function () {
    const diff = [
      "diff --git a/gone.ts b/gone.ts",
      "deleted file mode 100644",
      "--- a/gone.ts",
      "+++ /dev/null",
      "@@ -1,3 +0,0 @@",
      "-1",
      "-2",
      "-3",
      "diff --git a/img.png b/img.png",
      "Binary files a/img.png and b/img.png differ",
    ].join("\n");
    const files = parseDiff(diff, root);
    assert.equal(files.get(abs("gone.ts")), null);
    assert.equal(files.get(abs("img.png")), null);
  });

  it("counts both sides of a rename", function () {
    const diff = [
      "diff --git a/old.md b/new.md",
      "similarity index 90%",
      "rename from old.md",
      "rename to new.md",
      "--- a/old.md",
      "+++ b/new.md",
      "@@ -2 +2 @@",
      "-a",
      "+b",
    ].join("\n");
    const files = parseDiff(diff, root);
    assert.equal(files.get(abs("old.md")), null);
    assert.deepEqual(files.get(abs("new.md")), [[2, 2]]);
  });

  it("unquotes paths git quotes", function () {
    const diff = ['--- "a/my doc.md"', '+++ "b/my doc.md"', "@@ -1 +1 @@", "-a", "+b"].join("\n");
    assert.deepEqual(parseDiff(diff, root).get(abs("my doc.md")), [[1, 1]]);
  });
});

describe("affected: parseLineRange (ADR 01295)", function () {
  it("reads a number, a range, and nothing", function () {
    assert.deepEqual(parseLineRange(7), [7, 7]);
    assert.deepEqual(parseLineRange("12-31"), [12, 31]);
    assert.deepEqual(parseLineRange("4"), [4, 4]);
    assert.equal(parseLineRange(undefined), null);
    assert.equal(parseLineRange("x"), null);
  });
});

describe("affected: specDependencies (ADR 01295)", function () {
  it("collects every file a resolved spec reads", function () {
    const spec = {
      _specFile: abs("specs/a.spec.json"),
      contentPath: abs("docs/page.md"),
      openApi: [{ descriptionPath: abs("api.yaml") }],
      tests: [
        {
          before: abs("setup.json"),
          after: abs("cleanup.json"),
          contexts: [
            {
              steps: [
                { loadVariables: abs(".env") },
                { screenshot: abs("shot.png") },
                { screenshot: { path: abs("shot2.png") } },
                { wait: 1, location: { line: 1, file: abs("shared/inc.spec.yaml") } },
                { goTo: "https://example.com" },
              ],
            },
          ],
        },
      ],
    };
    assert.deepEqual(
      specDependencies(spec).sort(),
      [
        "specs/a.spec.json", "docs/page.md", "api.yaml", "setup.json", "cleanup.json",
        ".env", "shot.png", "shot2.png", "shared/inc.spec.yaml",
      ].map(abs).sort()
    );
  });
});

describe("affected: resolveBase (ADR 01295)", function () {
  const git = (known) => (args) => {
    if (args[0] === "rev-parse" && args[1] === "--verify") {
      if (known.includes(args[3].replace(/\^\{commit\}$/, ""))) return "sha";
      throw new Error("unknown");
    }
    if (args[0] === "symbolic-ref") {
      if (known.includes("origin/HEAD")) return "refs/remotes/origin/main";
      throw new Error("none");
    }
    throw new Error(`unexpected ${args.join(" ")}`);
  };

  it("uses an explicit ref, and throws when it isn't there", function () {
    assert.deepEqual(resolveBase({ ref: "v1", env: {}, git: git(["v1"]) }), { base: "v1" });
    assert.throws(
      () => resolveBase({ ref: "nosuchref", env: {}, git: git([]) }),
      /`changed` is `nosuchref`, which isn't a commit, branch, or tag in this repository/
    );
  });

  it("finds a GitHub pull request's base", function () {
    const env = { GITHUB_BASE_REF: "release" };
    assert.deepEqual(resolveBase({ env, git: git(["origin/release"]) }), { base: "origin/release" });
  });

  it("finds a GitLab merge request's base", function () {
    const env = { CI_MERGE_REQUEST_DIFF_BASE_SHA: "abc123" };
    assert.deepEqual(resolveBase({ env, git: git(["abc123"]) }), { base: "abc123" });
  });

  it("falls back to the remote's default branch, then HEAD", function () {
    assert.deepEqual(resolveBase({ env: {}, git: git(["origin/HEAD", "origin/main"]) }), { base: "origin/main" });
    assert.deepEqual(resolveBase({ env: {}, git: git(["HEAD"]) }), { base: "HEAD" });
  });

  it("fails open when a detected base isn't in the clone", function () {
    const env = { GITHUB_BASE_REF: "main" };
    assert.deepEqual(resolveBase({ env, git: git([]) }), { base: "origin/main", missing: true });
  });
});

describe("affected: selectAffected (ADR 01295)", function () {
  const spec = (id, deps = {}, phase) => ({ specId: id, _specFile: abs(`${id}.spec.json`), ...deps, ...(phase && { _phase: phase }), tests: [{}] });
  const run = (specs, changed, extra = {}) =>
    // Every page cites an untouched file, so selection rests on what changed.
    selectAffected(specs, { changed: new Map(changed), configPaths: [], citationsFor: () => [{ file: abs("src/pinned.ts"), range: null }], ...extra });

  it("selects specs whose files changed, and keeps setup when any main spec runs", function () {
    const specs = [spec("a"), spec("b", { contentPath: abs("docs/b.md") }), spec("setup", {}, "beforeAll")];
    const out = run(specs, [[abs("docs/b.md"), [[1, 1]]]]);
    assert.deepEqual(out.specs.map((s) => s.specId), ["b", "setup"]);
    assert.equal(out.mainCount, 1);
    assert.equal(out.runSpecs, 2);
    assert.equal(out.all, null);
  });

  it("runs nothing, not even setup, when no main spec is affected", function () {
    const out = run([spec("a"), spec("setup", {}, "beforeAll")], [[abs("README.md"), null]]);
    assert.deepEqual(out.specs, []);
    assert.equal(out.mainCount, 0);
    assert.equal(out.runSpecs, 1);
  });

  it("runs everything when the config file or a setup spec changed", function () {
    const specs = [spec("a"), spec("b"), spec("setup", {}, "afterAll")];
    const byConfig = run(specs, [[abs("cfg.json"), null]], { configPaths: [abs("cfg.json")] });
    assert.equal(byConfig.all, "config");
    assert.equal(byConfig.allFile, abs("cfg.json"));
    assert.equal(byConfig.specs.length, 3);
    const bySetup = run(specs, [[abs("setup.spec.json"), [[2, 2]]]]);
    assert.equal(bySetup.all, "setup");
    assert.equal(bySetup.specs.length, 3);
  });

  it("selects a page whose citation's source lines changed", function () {
    const page = abs("docs/p.md");
    const specs = [spec("p", { contentPath: page }), spec("q", { contentPath: abs("docs/q.md") })];
    const citationsFor = (file) =>
      file === page ? [{ file: abs("src/a.ts"), range: [10, 12] }] : [{ file: abs("src/a.ts"), range: [40, 41] }];
    const out = run(specs, [[abs("src/a.ts"), [[11, 11]]]], { citationsFor });
    assert.deepEqual(out.specs.map((s) => s.specId), ["p"]);
  });

  it("matches a bare pin, a whole-file change, and an encrypted source", function () {
    const specs = [
      spec("bare", { contentPath: abs("bare.md") }),
      spec("whole", { contentPath: abs("whole.md") }),
      spec("enc", { contentPath: abs("enc.md") }),
      spec("none", { contentPath: abs("none.md") }),
    ];
    const cites = {
      [abs("bare.md")]: [{ file: abs("src/a.ts"), range: null }],
      [abs("whole.md")]: [{ file: abs("src/b.ts"), range: [1, 2] }],
      [abs("enc.md")]: [{ encrypted: true }],
      [abs("none.md")]: [{ file: abs("src/c.ts"), range: [1, 2] }],
    };
    const out = run(specs, [[abs("src/a.ts"), [[90, 90]]], [abs("src/b.ts"), null]], { citationsFor: (f) => cites[f] ?? [] });
    assert.deepEqual(out.specs.map((s) => s.specId), ["bare", "whole", "enc"]);
    assert.equal(out.encryptedPages, 1);
  });
});

describe("affected: loadCitations (ADR 01295)", function () {
  let dir;
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-"));
    fs.mkdirSync(path.join(dir, ".git"));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("reads frontmatter citations, resolved from the root", async function () {
    const page = path.join(dir, "docs", "p.md");
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(
      page,
      "---\ncitations:\n  - id: x\n    source: { file: src/a.ts, lines: 3-4 }\n  - source: { file: '~AQx7Vb2' }\n---\n# P\n"
    );
    const citationsFor = await loadCitations(pagesIn(dir), { cwd: dir });
    assert.deepEqual(citationsFor(page), [
      { file: path.join(dir, "src", "a.ts"), range: [3, 4] },
      { encrypted: true },
    ]);
    assert.deepEqual(citationsFor(path.join(dir, "missing.md")), []);
  });

  it("reads sidecar manifests that own citations, by path and by join field", async function () {
    fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
    fs.writeFileSync(path.join(dir, "docs", "a.md"), "# A\n");
    fs.writeFileSync(path.join(dir, "docs", "b.md"), "---\nid: bee\n---\n# B\n");
    fs.writeFileSync(
      path.join(dir, "manni.config.yaml"),
      [
        "cite:",
        "  root: code",
        "collections:",
        "  - name: site",
        '    paths: ["docs/a.md"]',
        "    externalMetadata:",
        "      - file: ./by-path.yaml",
        "        keys: [citations]",
        "  - name: ids",
        '    paths: ["docs/b.md"]',
        "    externalMetadata:",
        "      - file: ./by-id.yaml",
        "        keys: [citations]",
        "        join: id",
      ].join("\n")
    );
    fs.writeFileSync(path.join(dir, "by-path.yaml"), "docs/a.md:\n  citations:\n    - source: { file: lib/x.ts, lines: 2 }\n");
    fs.writeFileSync(path.join(dir, "by-id.yaml"), "bee:\n  citations:\n    - source: { file: lib/y.ts }\n");
    const citationsFor = await loadCitations(pagesIn(dir), { cwd: dir });
    assert.deepEqual(citationsFor(path.join(dir, "docs", "a.md")), [{ file: path.join(dir, "code", "lib", "x.ts"), range: [2, 2] }]);
    assert.deepEqual(citationsFor(path.join(dir, "docs", "b.md")), [{ file: path.join(dir, "code", "lib", "y.ts"), range: null }]);
  });
});

describe("affected: findChanges against a real git repository (ADR 01295)", function () {
  let dir;
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  before(function () {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-git-")));
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    git("config", "commit.gpgsign", "false");
    fs.writeFileSync(path.join(dir, "a.txt"), "1\n2\n3\n");
    fs.writeFileSync(path.join(dir, "b.txt"), "x\n");
    git("add", ".");
    git("commit", "-q", "-m", "base");
    git("checkout", "-q", "-b", "work");
    fs.writeFileSync(path.join(dir, "a.txt"), "1\nTWO\n3\n");
    git("commit", "-q", "-am", "change");
    fs.writeFileSync(path.join(dir, "b.txt"), "y\n");
    fs.writeFileSync(path.join(dir, "new.txt"), "n\n");
    fs.mkdirSync(path.join(dir, ".doc-detective", "runs"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".doc-detective", "runs", "testResults.json"), "{}");
  });
  after(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("finds every change from a subdirectory, as paths from the root", function () {
    fs.mkdirSync(path.join(dir, "sub"), { recursive: true });
    fs.writeFileSync(path.join(dir, "sub", "page.md"), "p\n");
    try {
      const out = findChanges({ changed: "main" }, { cwd: path.join(dir, "sub"), env: {} });
      assert.deepEqual(out.changedFiles, ["a.txt", "b.txt", "new.txt", "sub/page.md"]);
      assert.equal(out.files.get(path.join(dir, "sub", "page.md")), null);
    } finally {
      fs.rmSync(path.join(dir, "sub"), { recursive: true, force: true });
    }
  });

  it("leaves out Doc Detective's own run output", function () {
    const out = findChanges({ changed: "main" }, { cwd: dir, env: {} });
    assert.deepEqual(out.changedFiles, ["a.txt", "b.txt", "new.txt"]);
  });

  it("diffs committed, unstaged, and untracked changes against the base", function () {
    const out = findChanges({ changed: "main" }, { cwd: dir, env: {} });
    assert.equal(out.base, "main");
    assert.equal(out.mergeBase, git("rev-parse", "main").trim());
    assert.deepEqual(out.files.get(path.join(dir, "a.txt")), [[2, 2]]);
    assert.deepEqual(out.files.get(path.join(dir, "b.txt")), [[1, 1]]);
    assert.equal(out.files.get(path.join(dir, "new.txt")), null);
  });

  it("adds related files as whole files, and treats related: true as changed: true", function () {
    const out = findChanges({ related: ["c.txt"] }, { cwd: dir, env: {} });
    assert.equal(out.base, null);
    assert.deepEqual([...out.files], [[path.join(dir, "c.txt"), null]]);
    const auto = findChanges({ related: true }, { cwd: dir, env: { GITHUB_BASE_REF: "nope" } });
    assert.equal(auto.fallback, "no-base");
  });

  it("fails open outside a git repository", function () {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-nogit-"));
    try {
      const out = findChanges({ changed: true }, { cwd: outside, env: {} });
      assert.equal(out.fallback, "no-git");
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe("affected: runTests end to end (ADR 01295)", function () {
  this.timeout(60000);
  let dir;
  let cwd;
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const waitSpec = (id) => JSON.stringify({ specId: id, tests: [{ testId: `${id}-t`, steps: [{ wait: 1 }] }] });
  const run = async (config) => {
    const { runTests } = await import("../dist/core/index.js");
    process.chdir(dir);
    try {
      return await runTests({ input: dir, logLevel: "silent", telemetry: { send: false }, ...config });
    } finally {
      process.chdir(cwd);
    }
  };

  before(function () {
    cwd = process.cwd();
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-run-")));
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    git("config", "commit.gpgsign", "false");
    write("a.spec.json", waitSpec("a"));
    write("b.spec.json", waitSpec("b"));
    write("src/x.ts", "one\ntwo\nthree\n");
    write(
      "cited.md",
      "---\ncitations:\n  - source: { file: src/x.ts, lines: 2, integrity: sha256-3fc4ccfe745870e2c0d99f71f30ff0656c8dedd41cc1d7d3d376b0dbe685e2f3 }\n---\n# Cited\n\n<!-- test {\"testId\":\"cited-t\"} -->\n<!-- step {\"wait\":1} -->\n<!-- test end -->\n"
    );
    write("README.txt", "readme\n");
    pinSpecs(dir, ["a", "b"]);
    git("add", ".");
    git("commit", "-q", "-m", "base");
    git("checkout", "-q", "-b", "work");
  });
  after(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  afterEach(function () {
    git("checkout", "-q", "--", ".");
  });

  it("runs only the specs a change reaches, by file and by citation", async function () {
    write("b.spec.json", waitSpec("b").replace("\"wait\":1", "\"wait\":2"));
    write("src/x.ts", "one\nTWO\nthree\n");
    const results = await run({ changed: "main" });
    assert.deepEqual(results.specs.map((s) => s.specId).sort(), ["b", "cited.md"]);
    assert.equal(results.affected.base, "main");
    assert.deepEqual(results.affected.changedFiles, ["b.spec.json", "src/x.ts"]);
    assert.equal(results.affected.specs, 2);
    assert.equal(results.affected.runSpecs, 3);
    assert.equal(results.affected.all, null);
  });

  it("doesn't select a page whose cited lines didn't change", async function () {
    write("src/x.ts", "ONE\ntwo\nthree\n");
    const results = await run({ changed: "main" });
    assert.deepEqual(results.specs, []);
    assert.equal(results.affected.specs, 0);
    const { runExitCode } = await import("../dist/core/utils.js");
    assert.equal(runExitCode(results, {}), 0);
  });

  it("selects related files without git, and plans the selection on a dry run", async function () {
    const results = await run({ related: ["a.spec.json"] });
    assert.deepEqual(results.specs.map((s) => s.specId), ["a"]);
    assert.deepEqual(results.affected.relatedFiles, ["a.spec.json"]);
    assert.equal(results.affected.base, null);
    const plan = await run({ related: ["a.spec.json"], dryRun: true });
    assert.deepEqual(plan.specs.map((s) => s.specId), ["a"]);
    assert.equal(plan.affected.specs, 1);
  });

  it("CLI: says nothing was affected, exits 0, and doesn't blame the inputs", function () {
    write("README.txt", "changed\n");
    const cli = path.join(cwd, "bin", "doc-detective.js");
    const out = spawnSync(process.execPath, [cli, "--changed", "main"], { cwd: dir, encoding: "utf8", env: cliEnv(dir) });
    const text = out.stdout + out.stderr;
    assert.equal(out.status, 0, text);
    assert.match(text, /Skipped: no specs are affected by 1 changed file since `main`\./);
    assert.doesNotMatch(text, /No tests found here/);
    assert.doesNotMatch(text, /Check that the input paths contain testable content/);
    assert.match(text, /the change affected none of the specs/);
  });

  it("CLI: runs everything when the config file changed", function () {
    write(".doc-detective.json", JSON.stringify({ logLevel: "info" }));
    const cli = path.join(cwd, "bin", "doc-detective.js");
    const out = spawnSync(process.execPath, [cli, "--changed", "main"], { cwd: dir, encoding: "utf8", env: cliEnv(dir) });
    fs.rmSync(path.join(dir, ".doc-detective.json"));
    const text = out.stdout + out.stderr;
    assert.equal(out.status, 0, text);
    assert.match(text, /Affected: running all 3 specs, because `\.doc-detective\.json` changed\./);
  });

  it("rejects an explicit ref that isn't there", async function () {
    await assert.rejects(run({ changed: "nosuchref" }), /`changed` is `nosuchref`, which isn't a commit, branch, or tag/);
  });
});

describe("affected: edge cases from review (ADR 01295)", function () {
  this.timeout(60000);
  const tmp = (prefix) => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  const repo = () => {
    const dir = tmp("dd-affected-edge-");
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    git("config", "commit.gpgsign", "false");
    return { dir, git };
  };

  it("parseDiff doesn't read an added `++` line as a file header", function () {
    const diff = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1,0 +2,1 @@", "+++ looks like a header", "@@ -9 +10 @@", "-old", "+new"].join("\n");
    const files = parseDiff(diff, root);
    assert.deepEqual(files.get(abs("src/a.ts")), [[2, 2], [10, 10], [9, 9]]);
    assert.equal(files.size, 1);
  });

  it("specDependencies includes every file in a nested includeSteps chain", function () {
    const spec = { _includedFiles: [abs("outer.spec.json"), abs("inner.spec.json")], tests: [] };
    assert.deepEqual(specDependencies(spec).sort(), [abs("inner.spec.json"), abs("outer.spec.json")].sort());
  });

  it("findChanges counts a pure rename's new path and a staged empty file", function () {
    const { dir, git } = repo();
    try {
      fs.writeFileSync(path.join(dir, "original.md"), "same\n");
      git("add", ".");
      git("commit", "-q", "-m", "base");
      git("mv", "original.md", "renamed.md");
      fs.writeFileSync(path.join(dir, "empty.md"), "");
      git("add", "empty.md");
      const out = findChanges({ changed: "HEAD" }, { cwd: dir, env: {} });
      assert.equal(out.files.get(path.join(dir, "renamed.md")), null);
      assert.equal(out.files.get(path.join(dir, "original.md")), null);
      assert.equal(out.files.get(path.join(dir, "empty.md")), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("findChanges falls back to whole files when git can't return the patch", function () {
    const git = (args) => {
      if (args[0] === "rev-parse" && args[1] === "--show-toplevel") return root;
      if (args[0] === "rev-parse") return "sha";
      if (args[0] === "merge-base") return "base-sha";
      if (args.includes("--name-status")) return "M\0src/a.ts\0";
      if (args.includes("-U0")) throw Object.assign(new Error("spawnSync git ENOBUFS"), { code: "ENOBUFS" });
      if (args[0] === "ls-files") return "";
      throw new Error(`unexpected ${args.join(" ")}`);
    };
    const out = findChanges({ changed: "main" }, { cwd: root, env: {}, git });
    assert.equal(out.files.get(abs("src/a.ts")), null);
    assert.deepEqual(out.changedFiles, ["src/a.ts"]);
  });

  it("findChanges lets a related path match the whole file, and finds the root without git changes", function () {
    const { dir, git } = repo();
    try {
      fs.writeFileSync(path.join(dir, "a.txt"), "1\n2\n");
      git("add", ".");
      git("commit", "-q", "-m", "base");
      fs.writeFileSync(path.join(dir, "a.txt"), "ONE\n2\n");
      const both = findChanges({ changed: "HEAD", related: ["a.txt"] }, { cwd: dir, env: {} });
      assert.equal(both.files.get(path.join(dir, "a.txt")), null);
      fs.mkdirSync(path.join(dir, "docs"));
      const related = findChanges({ related: ["../a.txt"] }, { cwd: path.join(dir, "docs"), env: {} });
      assert.equal(related.root, dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("loadCitations reads a `{page}` manifest beside each page", async function () {
    const dir = tmp("dd-affected-page-");
    try {
      fs.mkdirSync(path.join(dir, "docs"));
      fs.writeFileSync(path.join(dir, "docs", "p.md"), "# P\n");
      fs.writeFileSync(
        path.join(dir, "manni.config.yaml"),
        'collections:\n  - name: s\n    paths: ["docs/**/*.md"]\n    externalMetadata:\n      - file: "{page}.citations.yaml"\n        keys: [citations]\n'
      );
      fs.writeFileSync(path.join(dir, "docs", "p.citations.yaml"), "docs/p.md:\n  citations:\n    - source: { file: src/x.ts, lines: 3 }\n");
      const citationsFor = await loadCitations(pagesIn(dir), { cwd: dir });
      assert.deepEqual(citationsFor(path.join(dir, "docs", "p.md")), [{ file: path.join(dir, "src", "x.ts"), range: [3, 3] }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("selectAffected runs everything when a setup page's citation changed", function () {
    const setupPage = abs("setup.md");
    const specs = [
      { specId: "a", _specFile: abs("a.spec.json"), tests: [{}] },
      { specId: "setup", contentPath: setupPage, _phase: "beforeAll", tests: [{}] },
    ];
    const out = selectAffected(specs, {
      changed: new Map([[abs("src/x.ts"), [[3, 3]]]]),
      configPaths: [],
      citationsFor: (page) => (page === setupPage ? [{ file: abs("src/x.ts"), range: [3, 3] }] : []),
    });
    assert.equal(out.all, "setup");
    assert.equal(out.specs.length, 2);
  });

  describe("through runTests", function () {
    let dir;
    let git;
    let cwd;
    const run = async (config, options) => {
      const { runTests } = await import("../dist/core/index.js");
      process.chdir(dir);
      try {
        // Copy descriptors, so a non-enumerable `_configFile` comes along.
        const full = Object.defineProperties({ input: dir, logLevel: "silent", telemetry: { send: false } }, Object.getOwnPropertyDescriptors(config));
        return await runTests(full, options);
      } finally {
        process.chdir(cwd);
      }
    };
    const spec = (id, steps = [{ wait: 1 }]) => JSON.stringify({ specId: id, tests: [{ steps }] });
    before(function () {
      cwd = process.cwd();
      ({ dir, git } = repo());
      fs.mkdirSync(path.join(dir, "shared"));
      fs.writeFileSync(path.join(dir, "main.spec.json"), spec("main", [{ includeSteps: "shared/outer.spec.json" }]));
      fs.writeFileSync(path.join(dir, "other.spec.json"), spec("other"));
      fs.writeFileSync(path.join(dir, "shared", "outer.spec.json"), spec("outer", [{ includeSteps: "inner.spec.json" }]));
      fs.writeFileSync(path.join(dir, "shared", "inner.spec.json"), spec("inner"));
      fs.writeFileSync(path.join(dir, "vars.env"), "A=1\n");
      pinSpecs(dir, ["main", "other"]);
      git("add", ".");
      git("commit", "-q", "-m", "base");
    });
    after(function () {
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it("selects a spec when only the outer file of a nested include changed", async function () {
      const results = await run({ related: ["shared/outer.spec.json"], input: [path.join(dir, "main.spec.json"), path.join(dir, "other.spec.json")] });
      assert.deepEqual(results.specs.map((s) => s.specId), ["main"]);
    });

    it("runs everything when the config's loadVariables file changed", async function () {
      const results = await run({ related: ["vars.env"], loadVariables: path.join(dir, "vars.env"), dryRun: true });
      assert.equal(results.affected.all, "config");
    });

    it("keeps the config file's provenance for a pre-resolved run", async function () {
      const plan = await run({ dryRun: true });
      const config = { related: ["cfg.json"], dryRun: true, logLevel: "silent" };
      Object.defineProperty(config, "_configFile", { value: path.join(dir, "cfg.json") });
      const results = await run(config, { resolvedTests: plan });
      assert.equal(results.affected.all, "config");
    });
  });
});

describe("affected: uncitedSpecs (ADR 01295)", function () {
  const spec = (id, steps, extra = {}) => ({ specId: id, contentPath: abs(`docs/${id}.md`), tests: [{ steps }], ...extra });
  const none = () => [];

  it("lists specs that run commands or reach your app from a page with no citation", function () {
    const specs = [
      spec("shell", [{ runShell: "npm test" }]),
      spec("local", [{ goTo: "http://localhost:3000/signup" }]),
      spec("relative", [{ httpRequest: { url: "/api/users" } }]),
      spec("variable", [{ goTo: "$BASE_URL/signup" }]),
      spec("origin", [{ checkLink: "https://app.example.com/pricing" }]),
      spec("external", [{ checkLink: "https://www.wikipedia.org" }, { goTo: { url: "https://example.org" } }]),
      spec("waits", [{ wait: 1 }]),
      spec("setup", [{ runShell: "seed" }], { _phase: "beforeAll" }),
    ];
    const out = uncitedSpecs(specs, { citationsFor: none, origin: "https://app.example.com" });
    assert.deepEqual(
      out.map((u) => [u.specId, u.reaches]),
      [["shell", ["runShell"]], ["local", ["goTo"]], ["relative", ["httpRequest"]], ["variable", ["goTo"]], ["origin", ["checkLink"]]]
    );
    assert.equal(out[0].page, abs("docs/shell.md"));
  });

  it("leaves out a page with any citation, encrypted included, and reads resolved contexts", function () {
    const specs = [
      spec("cited", [{ runShell: "x" }]),
      spec("secret", [{ runShell: "x" }]),
      { specId: "resolved", contentPath: abs("docs/resolved.md"), tests: [{ contexts: [{ steps: [{ runCode: { language: "js", code: "1" } }] }] }] },
    ];
    const cites = { [abs("docs/cited.md")]: [{ file: abs("src/a.ts"), range: null }], [abs("docs/secret.md")]: [{ encrypted: true }] };
    const out = uncitedSpecs(specs, { citationsFor: (p) => cites[p] ?? [] });
    assert.deepEqual(out.map((u) => u.specId), ["resolved"]);
  });

  it("marks the specs a change touched", function () {
    const specs = [spec("old", [{ runShell: "x" }]), spec("new", [{ runShell: "x" }])];
    const changed = new Map([[abs("docs/new.md"), null]]);
    const out = uncitedSpecs(specs, { citationsFor: none, changed });
    assert.deepEqual(out.map((u) => [u.specId, u.changed]), [["old", false], ["new", true]]);
  });
});

describe("affected: uncited specs in a run (ADR 01295)", function () {
  this.timeout(60000);
  let dir;
  let cwd;
  before(function () {
    cwd = process.cwd();
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-uncited-")));
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    git("config", "commit.gpgsign", "false");
    fs.writeFileSync(path.join(dir, "old.spec.json"), JSON.stringify({ specId: "old", tests: [{ steps: [{ runShell: "echo old" }] }] }));
    git("add", ".");
    git("commit", "-q", "-m", "base");
    fs.writeFileSync(path.join(dir, "new.spec.json"), JSON.stringify({ specId: "new", tests: [{ steps: [{ runShell: "echo new" }] }] }));
  });
  after(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("reports uncited specs in `affected.uncited` and warns with the fix", function () {
    const cli = path.join(cwd, "bin", "doc-detective.js");
    const out = spawnSync(process.execPath, [cli, "--changed", "main", "-o", "r.json"], { cwd: dir, encoding: "utf8", env: cliEnv(dir) });
    const text = out.stdout + out.stderr;
    assert.equal(out.status, 0, text);
    const results = JSON.parse(fs.readFileSync(path.join(dir, "r.json"), "utf8"));
    assert.deepEqual(
      results.affected.uncited.map((u) => [u.specId, u.page, u.reaches, u.changed]).sort(),
      [["new", "new.spec.json", ["runShell"], true], ["old", "old.spec.json", ["runShell"], false]]
    );
    assert.match(text, /2 specs run commands or reach your app from pages that cite no source code, so `changed` runs them on every change: new\.spec\.json, old\.spec\.json\. Cite the code each one exercises, for example with `manni cite add <page>:<line> <file>:<lines>`, so `changed` can skip it when that code didn't change\./);
    assert.match(text, /https:\/\/docs\.doc-detective\.com\/docs\/ci\/citations/);
  });
});

describe("affected: follow-ups from review (ADR 01295)", function () {
  it("findChanges says when it fell back to whole files", function () {
    const git = (args) => {
      if (args[0] === "rev-parse" && args[1] === "--show-toplevel") return root;
      if (args[0] === "rev-parse") return "sha";
      if (args[0] === "merge-base") return "base-sha";
      if (args.includes("--name-status")) return "M\0src/a.ts\0";
      if (args.includes("-U0")) throw Object.assign(new Error("spawnSync git ENOBUFS"), { code: "ENOBUFS" });
      if (args[0] === "ls-files") return "";
      throw new Error(`unexpected ${args.join(" ")}`);
    };
    assert.equal(findChanges({ changed: "main" }, { cwd: root, env: {}, git }).wholeFiles, "git's output is too large");
  });

  for (const phase of ["beforeAll", "afterAll"]) {
    it(`runs everything when a ${phase} page cites an encrypted source`, function () {
      const setupPage = abs("setup.md");
      const specs = [
        { specId: "a", _specFile: abs("a.spec.json"), tests: [{}] },
        { specId: "setup", contentPath: setupPage, _phase: phase, tests: [{}] },
      ];
      const out = selectAffected(specs, {
        changed: new Map([[abs("README.md"), null]]),
        configPaths: [],
        citationsFor: (page) => (page === setupPage ? [{ encrypted: true }] : []),
      });
      assert.equal(out.all, "setup");
      assert.equal(out.allFile, setupPage);
      assert.equal(out.specs.length, 2);
    });
  }
});

describe("affected: textconv and OpenAPI requests (ADR 01295)", function () {
  this.timeout(60000);

  it("reads real source lines even when a textconv driver is configured", function () {
    const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-textconv-")));
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    try {
      git("init", "-q", "-b", "main");
      git("config", "user.email", "t@example.com");
      git("config", "user.name", "t");
      git("config", "commit.gpgsign", "false");
      // A driver that joins every line into one, so its diff says line 1.
      fs.writeFileSync(path.join(dir, "join.cjs"), "process.stdout.write(require('fs').readFileSync(process.argv[2],'utf8').split('\\n').join(' '))");
      git("config", "diff.joined.textconv", `node "${path.join(dir, "join.cjs").split(path.sep).join("/")}"`);
      fs.writeFileSync(path.join(dir, ".gitattributes"), "*.ts diff=joined\n");
      fs.writeFileSync(path.join(dir, "a.ts"), "1\n2\n3\n4\n5\n");
      git("add", ".");
      git("commit", "-q", "-m", "base");
      fs.writeFileSync(path.join(dir, "a.ts"), "1\n2\n3\n4\nFIVE\n");
      const out = findChanges({ changed: "HEAD" }, { cwd: dir, env: {} });
      assert.deepEqual(out.files.get(path.join(dir, "a.ts")), [[5, 5]]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("counts an OpenAPI request with no url as reaching your app", function () {
    const spec = { specId: "api", contentPath: abs("docs/api.md"), tests: [{ steps: [{ httpRequest: { openApi: { operationId: "getUser" } } }] }] };
    assert.deepEqual(uncitedSpecs([spec], { citationsFor: () => [] }).map((u) => u.reaches), [["httpRequest"]]);
  });
});

describe("affected: citations come from manni (ADR 01295)", function () {
  this.timeout(60000);
  let dir;
  const write = (file, text) => fs.writeFileSync(path.join(dir, file), text);
  beforeEach(function () {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-manni-")));
    // Stops the config search here, not in a folder above.
    fs.mkdirSync(path.join(dir, ".git"));
    write("p.md", "# P\n");
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const load = async () => {
    throw new Error("no network");
  };

  it("doesn't load manni when nothing can cite, and passes on why it couldn't load", async function () {
    const page = path.join(dir, "p.md");
    assert.deepEqual((await loadCitations([page], { cwd: dir, load }))(page), []);
    write("p.md", "---\ncitations: []\n---\n");
    await assert.rejects(loadCitations([page], { cwd: dir, load }), /no network/);
    write("p.md", "# P\n");
    write("manni.config.yaml", "collections: []\n");
    await assert.rejects(loadCitations([page], { cwd: dir, load }), /no network/);
  });

  it("always runs a page that cites another repository, and gives that reason for a setup page", async function () {
    const page = path.join(dir, "p.md");
    write("p.md", "---\ncitations:\n  - source: { repo: api, file: src/a.ts }\n---\n");
    const citationsFor = await loadCitations([page], { cwd: dir });
    assert.deepEqual(citationsFor(page), [{ repo: "api" }]);
    const select = (extra) => selectAffected([{ specId: "p", contentPath: page, tests: [{}], ...extra }], { changed: new Map([[path.join(dir, "x"), null]]), configPaths: [], citationsFor });
    assert.deepEqual([select().mainCount, select().repoPages, select().encryptedPages], [1, 1, 0]);
    assert.deepEqual([select({ _phase: "beforeAll" }).all, select({ _phase: "beforeAll" }).unmatchedSetup], ["setup", "repo"]);
  });

  it("runs everything, and says why, when manni refuses the project's config", function () {
    pinSpecs(dir, ["a", "b"]);
    for (const id of ["a", "b"]) write(`${id}.spec.json`, JSON.stringify({ specId: id, tests: [{ steps: [{ wait: 1 }] }] }));
    write("manni.config.yaml", "collections: nope\n");
    const cli = path.resolve("bin", "doc-detective.js");
    const out = spawnSync(process.execPath, [cli, "--related", "x.ts", "-o", "r.json"], { cwd: dir, encoding: "utf8", env: cliEnv(dir) });
    const text = out.stdout + out.stderr;
    assert.equal(out.status, 0, text);
    assert.match(text, /Couldn't read citations with manni: .*collections.*\. Running all specs\./);
    const results = JSON.parse(fs.readFileSync(path.join(dir, "r.json"), "utf8"));
    assert.deepEqual([results.affected.all, results.specs.length], ["no-citations", 2]);
    const audit = spawnSync(process.execPath, [cli, "audit", "--json"], { cwd: dir, encoding: "utf8", env: cliEnv(dir) });
    assert.match(audit.stderr, /Couldn't read citations with manni: .*\. The report leaves them out\./);
    assert.equal(audit.status, 0, audit.stderr);
    const report = JSON.parse(audit.stdout);
    assert.ok(report.summary && !("citations" in report));
  });
});

describe("affected: second review round (ADR 01295)", function () {
  it("parseDiff keeps a filename's trailing space, dropping only git's tab", function () {
    const diff = ["--- a/trail.ts \t", "+++ b/trail.ts \t", "@@ -1 +1 @@", "-a", "+b"].join("\n");
    const files = parseDiff(diff, root);
    assert.deepEqual([...files.keys()], [abs("trail.ts ")]);
  });

  it("parseDiff keeps a shrinking hunk's deleted lines, so citations to them match", function () {
    const diff = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -40,31 +39,0 @@", ...Array(31).fill("-x")].join("\n");
    const ranges = parseDiff(diff, root).get(abs("src/a.ts"));
    assert.ok(ranges.some(([a, b]) => a <= 50 && b >= 60), JSON.stringify(ranges));
  });

  it("specDependencies includes the files a mockRequest reads", function () {
    const spec = {
      tests: [
        {
          steps: [
            { mockRequest: { response: { bodyPath: abs("fx/a.json") } } },
            { mockRequest: { responses: [{ bodyPath: abs("fx/b.json") }] } },
            { mockRequest: { harPath: abs("fx/c.har") } },
          ],
        },
      ],
    };
    assert.deepEqual(specDependencies(spec).sort(), [abs("fx/a.json"), abs("fx/b.json"), abs("fx/c.har")].sort());
  });

  it("resolveBase fails open when origin/HEAD points at a missing branch", function () {
    const git = (args) => {
      if (args[0] === "symbolic-ref") return "refs/remotes/origin/main";
      if (args[0] === "rev-parse" && args[3] === "HEAD^{commit}") return "sha";
      throw new Error("unknown");
    };
    assert.deepEqual(resolveBase({ env: {}, git }), { base: "origin/main", missing: true });
  });

  it("selects related files outside any git repository", async function () {
    const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-nogit-")));
    const cwd = process.cwd();
    try {
      const spec = (id) => JSON.stringify({ specId: id, tests: [{ steps: [{ wait: 1 }] }] });
      fs.writeFileSync(path.join(dir, "a.spec.json"), spec("a"));
      fs.writeFileSync(path.join(dir, "b.spec.json"), spec("b"));
      pinSpecs(dir, ["a", "b"]);
      const { runTests } = await import("../dist/core/index.js");
      process.chdir(dir);
      const plan = await runTests({ input: dir, related: ["a.spec.json"], dryRun: true, logLevel: "silent", telemetry: { send: false } });
      assert.deepEqual(plan.specs.map((s) => s.specId), ["a"]);
      assert.equal(plan.affected.base, null);
    } finally {
      process.chdir(cwd);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs everything when the project .env the CLI loaded changed", async function () {
    const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-env-")));
    const cwd = process.cwd();
    try {
      fs.writeFileSync(path.join(dir, "a.spec.json"), JSON.stringify({ specId: "a", tests: [{ steps: [{ wait: 1 }] }] }));
      fs.writeFileSync(path.join(dir, ".env"), "A=1\n");
      process.chdir(dir);
      const { setConfig } = await import("../dist/utils.js");
      const { setArgs } = await import("../dist/cliOptions.js");
      const config = await setConfig({ configPath: null, args: setArgs(["node", "x", "--related", ".env", "--dry-run", "-l", "silent"]) });
      assert.equal(config._envFile, path.join(dir, ".env"));
      const off = await setConfig({ configPath: null, args: setArgs(["node", "x", "--no-env-file"]) });
      assert.equal(off._envFile, undefined);
      const { runTests } = await import("../dist/core/index.js");
      const plan = await runTests(Object.defineProperties({ input: dir, telemetry: { send: false } }, Object.getOwnPropertyDescriptors(config)));
      assert.equal(plan.affected.all, "config");
    } finally {
      process.chdir(cwd);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("affected: third review round (ADR 01295)", function () {
  it("specDependencies includes elementImage files, in either form, but not base64", function () {
    const spec = {
      tests: [
        {
          steps: [
            { find: { elementImage: abs("img/a.png") } },
            { click: { elementImage: { path: abs("img/b.png") } } },
            { find: { elementImage: { base64: "iVBORw0KGgo=" } } },
          ],
        },
      ],
    };
    assert.deepEqual(specDependencies(spec).sort(), [abs("img/a.png"), abs("img/b.png")].sort());
  });

  it("setConfig records the project .env path even when it's gone, unless --no-env-file", async function () {
    const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-noenv-")));
    const cwd = process.cwd();
    try {
      process.chdir(dir);
      const { setConfig } = await import("../dist/utils.js");
      const { setArgs } = await import("../dist/cliOptions.js");
      assert.equal((await setConfig({ configPath: null, args: setArgs(["node", "x"]) }))._envFile, path.join(dir, ".env"));
      assert.equal((await setConfig({ configPath: null, args: setArgs(["node", "x", "--no-env-file"]) }))._envFile, undefined);
    } finally {
      process.chdir(cwd);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("affected: fourth review round (ADR 01295)", function () {
  it("parseDiff keeps a replacement's old lines when an earlier insertion moved it", function () {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -0,0 +1,10 @@",
      ...Array(10).fill("+x"),
      "@@ -50 +60 @@",
      "-old",
      "+new",
    ].join("\n");
    assert.deepEqual(parseDiff(diff, root).get(abs("src/a.ts")), [[1, 10], [60, 60], [50, 50]]);
  });

  it("uncitedSpecs counts a localhost subdomain with a port as your app", function () {
    const specs = [{ specId: "s", contentPath: abs("p.md"), tests: [{ steps: [{ goTo: "http://app.localhost:3000/signup" }] }] }];
    assert.deepEqual(uncitedSpecs(specs, { citationsFor: () => [] }).map((u) => u.reaches), [["goTo"]]);
  });
});

describe("affected: uncited specs always run (ADR 01295, behavior 5)", function () {
  const citationsFor = (page) => (page === abs("cited.md") ? [{ file: abs("src/a.ts"), range: [1, 5] }] : []);
  const specs = [
    { specId: "cited", contentPath: abs("cited.md"), tests: [{ steps: [] }] },
    { specId: "uncited", contentPath: abs("uncited.md"), tests: [{ steps: [] }] },
  ];
  const ids = (out) => out.specs.map((s) => s.specId);

  it("runs an uncited spec even when the change reaches nothing it reads", function () {
    const out = selectAffected(specs, { changed: new Map([[abs("src/other.ts"), null]]), configPaths: [], citationsFor });
    assert.deepEqual(ids(out), ["uncited"]);
    assert.equal(out.mainCount, 1);
  });

  it("reads a spec file's own citations, so a spec with no page can skip", function () {
    const specs = [{ specId: "file", _specFile: abs("file.spec.json"), tests: [{ steps: [] }] }];
    const pinned = (page) => (page === abs("file.spec.json") ? [{ file: abs("src/a.ts"), range: null }] : []);
    const out = selectAffected(specs, { changed: new Map([[abs("src/other.ts"), null]]), configPaths: [], citationsFor: pinned });
    assert.deepEqual(ids(out), []);
    assert.deepEqual(uncitedSpecs([{ ...specs[0], tests: [{ steps: [{ runShell: "x" }] }] }], { citationsFor: pinned }), []);
  });

  it("skips a cited spec only when neither its citations nor its files changed", function () {
    const out = selectAffected(specs, { changed: new Map([[abs("src/a.ts"), [[3, 3]]]]), configPaths: [], citationsFor });
    assert.deepEqual(ids(out), ["cited", "uncited"]);
  });
});

describe("affected: fifth review round (ADR 01295)", function () {
  const pinned = () => [{ file: abs("src/pinned.ts"), range: null }];
  const select = (spec, changedFile, citationsFor = pinned) =>
    selectAffected([spec], { changed: new Map([[changedFile, null]]), configPaths: [], citationsFor }).specs.map((s) => s.specId);

  it("specDependencies includes matrix sources, loadState and loadCookie files, and checkFile paths", function () {
    const spec = {
      tests: [
        {
          runOn: [{ matrix: { users: { file: abs("data/users.json") } } }],
          steps: [
            { loadState: { path: abs("fixtures/auth.json") } },
            { loadCookie: { path: abs("fixtures/cookies.txt") } },
            { loadCookie: { variable: "COOKIE" } },
            { checkFile: abs("out/a.txt") },
            { checkFile: { path: abs("out/b.txt") } },
          ],
        },
      ],
    };
    assert.deepEqual(
      specDependencies(spec).sort(),
      ["data/users.json", "fixtures/auth.json", "fixtures/cookies.txt", "out/a.txt", "out/b.txt"].map(abs).sort()
    );
  });

  it("selects a cited spec when a file its checkFile glob matches changed", function () {
    const spec = { specId: "glob", _specFile: abs("g.spec.json"), tests: [{ steps: [{ checkFile: { path: abs("out/*.txt") } }] }] };
    assert.deepEqual(select(spec, abs("out/report.txt")), ["glob"]);
    assert.deepEqual(select(spec, abs("other/report.txt")), []);
  });

  it("uses a spec file's citation only when the spec has no page", function () {
    const spec = { specId: "paged", _specFile: abs("t/a.spec.json"), contentPath: abs("docs/a.md"), tests: [{ steps: [{ runShell: "x" }] }] };
    const fileOnly = (page) => (page === abs("t/a.spec.json") ? pinned() : []);
    assert.deepEqual(select(spec, abs("src/unrelated.ts"), fileOnly), ["paged"]);
    assert.deepEqual(uncitedSpecs([spec], { citationsFor: fileOnly }).map((u) => u.specId), ["paged"]);
  });
});

describe("affected: sixth review round (ADR 01295)", function () {
  const pinned = () => [{ file: abs("src/pinned.ts"), range: null }];
  const select = (spec, changedFile, extra = {}) =>
    selectAffected([spec], { changed: new Map([[changedFile, null]]), configPaths: [], citationsFor: pinned, ...extra }).specs.map((s) => s.specId);

  it("matches a checkFile extglob", function () {
    const spec = { specId: "ext", _specFile: abs("e.spec.json"), tests: [{ steps: [{ checkFile: { path: abs("out/@(a|b).txt") } }] }] };
    assert.deepEqual(select(spec, abs("out/a.txt")), ["ext"]);
    assert.deepEqual(select(spec, abs("out/c.txt")), []);
  });

  it("resolves a relative loadState or loadCookie path against outputDir, as the run does", function () {
    const spec = (step) => ({ specId: "s", _specFile: abs("s.spec.json"), tests: [{ steps: [step] }] });
    assert.deepEqual(select(spec({ loadState: { path: "state.json" } }), abs("out/state.json"), { outputDir: abs("out") }), ["s"]);
    assert.deepEqual(select(spec({ loadCookie: { path: "c.txt" } }), path.resolve("c.txt")), ["s"]);
    assert.deepEqual(specDependencies(spec({ loadState: { path: "state.json" } }), { outputDir: abs("out") }).filter((f) => f.endsWith("state.json")), [abs("out/state.json")]);
  });
});

describe("affected: a matrix source file selects its spec end to end (ADR 01295)", function () {
  this.timeout(60000);
  it("selects a cited spec when only its matrix file's values change", async function () {
    const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-matrix-")));
    const cwd = process.cwd();
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    try {
      const spec = {
        specId: "m",
        tests: [{ runOn: [{ platforms: ["windows", "mac", "linux"], matrix: { page: { file: "data/pages.json" } } }], steps: [{ runShell: "echo $$matrix.page" }] }],
      };
      fs.mkdirSync(path.join(dir, "data"));
      fs.writeFileSync(path.join(dir, "m.spec.json"), JSON.stringify(spec));
      fs.writeFileSync(path.join(dir, "data", "pages.json"), JSON.stringify(["a.html", "b.html"]));
      fs.writeFileSync(path.join(dir, "README.md"), "readme\n");
      pinSpecs(dir, ["m"]);
      git("init", "-q", "-b", "main");
      git("config", "user.email", "t@example.com");
      git("config", "user.name", "t");
      git("config", "commit.gpgsign", "false");
      git("add", ".");
      git("commit", "-q", "-m", "base");
      const { runTests } = await import("../dist/core/index.js");
      process.chdir(dir);
      const plan = () => runTests({ input: dir, changed: "HEAD", dryRun: true, logLevel: "silent", telemetry: { send: false } });
      fs.writeFileSync(path.join(dir, "README.md"), "edited\n");
      assert.deepEqual((await plan()).specs.map((s) => s.specId), []);
      git("checkout", "-q", "--", ".");
      fs.writeFileSync(path.join(dir, "data", "pages.json"), JSON.stringify(["a.html", "c.html"]));
      assert.deepEqual((await plan()).specs.map((s) => s.specId), ["m"]);
    } finally {
      process.chdir(cwd);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("affected: every file a spec reads (ADR 01295, behavior 4)", function () {
  const outputDir = abs("out");
  const pinned = () => [{ file: abs("src/pinned.ts"), range: null }];
  const selects = (step, changedFile) =>
    selectAffected([{ specId: "s", _specFile: abs("s.spec.json"), tests: [{ steps: [{ stepId: "step1", ...step }] }] }], {
      changed: new Map([[changedFile, null]]), configPaths: [], citationsFor: pinned, outputDir,
    }).specs.length === 1;

  it("tracks the files an upload sends, one or several", function () {
    assert.ok(selects({ upload: { selector: "#f", path: abs("a.csv") } }, abs("a.csv")));
    assert.ok(selects({ upload: { selector: "#f", path: [abs("a.csv"), abs("b.csv")] } }, abs("b.csv")));
    assert.ok(!selects({ upload: { selector: "#f", path: abs("a.csv") } }, abs("c.csv")));
  });

  it("tracks the saved output a step compares against", function () {
    for (const key of ["runShell", "runCode", "httpRequest", "runBrowserScript"]) {
      assert.ok(selects({ [key]: { path: abs("saved.txt") } }, abs("saved.txt")), key);
      assert.ok(!selects({ [key]: { path: abs("saved.txt") } }, abs("other.txt")), key);
    }
  });

  it("tracks a recording's checkpoint baselines, where the run reads them", function () {
    const baseline = (dir) => path.join(dir, "01-goTo-x.png");
    assert.ok(selects({ record: { path: abs("v.mp4"), checkpoints: true } }, baseline(abs("v.mp4.checkpoints"))));
    assert.ok(selects({ record: { path: abs("v.mp4"), checkpoints: { directory: abs("cp") } } }, baseline(abs("cp"))));
    assert.ok(selects({ record: { path: abs("rec/v.mp4"), checkpoints: { directory: "cp" } } }, baseline(abs("rec/cp"))));
    // `aboveVariation` turns checkpoints on, even over `false`.
    assert.ok(selects({ record: { path: abs("v.mp4"), overwrite: "aboveVariation", checkpoints: false } }, baseline(abs("v.mp4.checkpoints"))));
    // With no `path`, the run names the recording for its step, under outputDir.
    assert.ok(selects({ record: { checkpoints: true } }, baseline(abs("out/step1.mp4.checkpoints"))));
    for (const record of [true, false, abs("v.mp4"), { path: abs("v.mp4") }, { path: abs("v.mp4"), checkpoints: false }]) {
      assert.ok(!selects({ record }, baseline(abs("v.mp4.checkpoints"))), JSON.stringify(record));
    }
    assert.ok(!selects({ record: { path: abs("v.mp4"), checkpoints: true } }, abs("v.mp4.checkpoints-old/a.png")));
  });

  it("tracks the reference image of a screenshot with no path", function () {
    assert.ok(selects({ screenshot: true }, abs("out/step1.png")));
    assert.ok(selects({ screenshot: { directory: abs("shots") } }, abs("shots/step1.png")));
    assert.ok(!selects({ screenshot: false }, abs("out/step1.png")));
    assert.ok(!selects({ screenshot: "https://example.com/a.png" }, path.resolve("https:/example.com/a.png")));
  });

  it("tracks the app a startSurface opens or installs, resolved from the working directory", function () {
    assert.ok(selects({ startSurface: { app: "./build/my.exe" } }, path.resolve("build/my.exe")));
    assert.ok(selects({ startSurface: [{ app: "com.x.y", install: "my.apk" }] }, path.resolve("my.apk")));
    // A `.app` bundle is a folder.
    assert.ok(selects({ startSurface: { app: abs("My.app") } }, abs("My.app/Contents/Info.plist")));
    assert.ok(!selects({ startSurface: { app: "com.x.y" } }, abs("My.app")));
  });

  it("tracks a state or cookie file named by a plain string", function () {
    assert.ok(selects({ loadState: "auth.json" }, abs("out/auth.json")));
    assert.ok(selects({ loadCookie: "jar/session.txt" }, abs("out/jar/session.txt")));
    // Without `.txt`, the string names an environment variable.
    assert.ok(!selects({ loadCookie: "SESSION" }, abs("out/SESSION")));
  });

  it("tracks a file:// page, and the files a context requires", function () {
    const url = pathToFileURL(abs("my page.html")).href;
    assert.ok(selects({ goTo: url }, abs("my page.html")));
    assert.ok(selects({ goTo: { url: `${url}?q=1#top` } }, abs("my page.html")));
    assert.ok(!selects({ goTo: "file://%%%" }, abs("my page.html")));
    assert.deepEqual(specDependencies({ tests: [{ contexts: [{ requires: { files: ["data/seed.db"] } }] }] }), [path.resolve("data/seed.db")]);
  });
});

// Fails when a schema gains a field that names a file, until someone decides
// whether a change to that file can change a spec's result.
describe("affected: every file field in the schemas is tracked or exempt (ADR 01295, behavior 4)", function () {
  // Fields, as `<owner>.<field>`, that name no file a change can reach.
  const because = (reason, ...fields) => fields.map((field) => [field, reason]);
  const EXEMPT = Object.fromEntries([
    ...because("a folder: the file fields resolve against it", "httpRequest.directory", "runShell.directory", "runCode.directory", "runBrowserScript.directory", "screenshot.directory", "record.directory", "loadCookie.directory", "loadState.directory"),
    ...because("written, and never compared", "autoScreenshotPath", "badge", "record.path", "saveCookie.path", "saveCookie.directory", "saveState.path", "saveState.directory"),
    ...because("a command can read any file there, so a citation covers it", "runShell.workingDirectory", "runCode.workingDirectory", "startSurface.workingDirectory", "startSurface.args"),
    ...because("a file the run itself downloads", "checkFile.download"),
    ...because("a name on PATH", "requires.commands", "runOn.requires"),
    ...because("the spec's own file, tracked as _specFile", "specPath"),
    ...because("a file in the CMS", "sourceIntegration.filePath", "sourceIntegration.fileId", "sourceIntegration.integrationName", "screenshot.sourceIntegration"),
    ...because("the name of an open surface", "surface.app", "closeSurface.app", "runShell.surface", "runCode.surface"),
    ...because("a URL", "checkLink.url", "httpRequest.url", "mockRequest.url", "openApi.server"),
    ...because("an object, or a string that names no file", "loadCookie", "saveCookie", "saveState", "mockRequest", "startSurface", "upload", "location", "record.checkpoints", "record.verify"),
    ...because("a setting whose description mentions a file",
      "checkFile.content", "detectSteps", "elementImage.color", "includeSteps.testId", "loadCookie.domain", "location.line", "location.startIndex", "location.endIndex", "response.required",
      "httpRequest.maxVariation", "httpRequest.overwrite", "runShell.maxVariation", "runShell.overwrite", "runShell.background", "runCode.maxVariation", "runCode.overwrite", "runCode.background",
      "runBrowserScript.maxVariation", "runBrowserScript.overwrite", "record.overwrite", "record.captions", "saveCookie.overwrite", "saveState.overwrite",
      "screenshot.mask", "screenshot.maxDiffPixels", "screenshot.maxVariation", "screenshot.overwrite", "screenshot.threshold",
      "upload.elementId", "upload.elementTestId", "upload.elementText", "upload.selector",
      "response.semanticMatch"),
  ]);
  const named = /path|file|director|folder|^(app|install)$/i;
  const described = /\b(files?|folders?|director(y|ies)|paths?)\b/i;

  // Every property whose name or description mentions a file, as a key path.
  function fileFields(schema, skip = []) {
    const out = new Set();
    const walk = (node, keys, seen) => {
      if (!node || typeof node !== "object" || seen.has(node)) return;
      const inner = new Set(seen).add(node);
      for (const key of ["anyOf", "oneOf", "allOf"]) for (const sub of node[key] ?? []) walk(sub, keys, inner);
      for (const sub of [node.items].flat()) walk(sub, keys, inner);
      if (typeof node.additionalProperties === "object") walk(node.additionalProperties, [...keys, "*"], inner);
      for (const [key, sub] of Object.entries(node.properties ?? {})) {
        if (keys.length === 0 && skip.includes(key)) continue;
        if (named.test(key) || described.test(sub?.description ?? "")) out.add([...keys, key].join("."));
        walk(sub, [...keys, key], inner);
      }
    };
    walk(schema, [], new Set());
    return [...out];
  }

  const owner = (field) => field.split(".").slice(-2).join(".");
  const file = abs("input/file.bin");
  const build = (field) => field.split(".").reduceRight((value, key) => ({ [key]: value }), field.endsWith("goTo.url") ? pathToFileURL(file).href : field.endsWith(".files") ? [file] : file);
  const cases = [
    ...fileFields(schemas.step_v3).map((field) => [field, { tests: [{ steps: [{ stepId: "s", ...build(field) }] }] }]),
    ...fileFields(schemas.test_v3, ["steps", "contexts"]).filter((f) => !/^(before|after)\./.test(f)).map((field) => [field, { tests: [build(field)] }]),
    ...fileFields(schemas.spec_v3, ["tests", "contexts"]).map((field) => [field, build(field)]),
  ];

  it("finds the fields", function () {
    const fields = cases.map(([field]) => field);
    for (const known of ["upload.path", "runShell.path", "record.checkpoints.directory", "startSurface.install", "before", "runOn.matrix.*.file"]) assert.ok(fields.includes(known), known);
  });

  it("tracks each one that isn't exempt", function () {
    const missed = cases.filter(([field, spec]) => !(owner(field) in EXEMPT) && !specDependencies(spec).includes(file)).map(([field]) => field);
    assert.deepEqual([...new Set(missed.map(owner))].sort(), [], "Track each field in specDependencies (src/core/affected.ts), or add it to EXEMPT with the reason a change to it can't change a result.");
  });

  it("exempts only fields that exist and aren't tracked", function () {
    const untracked = new Set(cases.filter(([, spec]) => !specDependencies(spec).includes(file)).map(([field]) => owner(field)));
    assert.deepEqual(Object.keys(EXEMPT).filter((key) => !untracked.has(key)), []);
  });
});

describe("affected: an insertion inside a cited range, below an earlier edit (ADR 01295)", function () {
  // Five lines added at the top, then one between old lines 10 and 11.
  const diff = ["diff --git a/a.ts b/a.ts", "--- a/a.ts", "+++ b/a.ts", "@@ -0,0 +1,5 @@", "+1", "+2", "+3", "+4", "+5", "@@ -10,0 +16 @@", "+x"].join("\n");
  const spec = { specId: "s", contentPath: abs("p.md"), tests: [] };
  const runs = (range) => selectAffected([spec], { changed: parseDiff(diff, root), configPaths: [], citationsFor: () => [{ file: abs("a.ts"), range }] }).specs.length === 1;

  it("selects the citation that holds both lines around it, by their old numbers", function () {
    assert.ok(runs([8, 12]));
    assert.ok(runs([10, 11]));
  });

  it("doesn't select a citation that ends or starts at the insertion", function () {
    assert.ok(!runs([8, 10]));
    assert.ok(!runs([11, 12]));
  });
});

describe("affected: seventh review round (ADR 01295)", function () {
  const pinned = () => [{ file: abs("src/pinned.ts"), range: null }];
  const ids = (specs, changedFile, citationsFor = pinned) =>
    selectAffected(specs, { changed: new Map([[changedFile, null]]), configPaths: [], citationsFor, outputDir: abs("out") }).specs.map((s) => s.specId);

  it("runs a spec when any page it tests is uncited, and reports that page", function () {
    const citationsFor = (page) => (page === abs("cited.md") ? pinned() : []);
    const spec = {
      specId: "mixed",
      tests: [
        { contentPath: abs("cited.md"), steps: [{ runShell: "x" }] },
        { contentPath: abs("bare.md"), steps: [{ goTo: "http://localhost:1" }] },
      ],
    };
    assert.deepEqual(ids([spec], abs("README.md"), citationsFor), ["mixed"]);
    assert.deepEqual(uncitedSpecs([spec], { citationsFor }), [{ specId: "mixed", page: abs("bare.md"), reaches: ["goTo"] }]);
  });

  it("tracks a capture's default file when the step has no stepId, named as the run names it", function () {
    const steps = [{ screenshot: true }, { screenshot: true }, { record: { checkpoints: true } }];
    const names = deriveStepIds(steps, "t");
    assert.equal(new Set(names).size, 3);
    assert.equal(names[1], `${names[0]}-2`);
    const spec = { specId: "s", _specFile: abs("s.spec.json"), tests: [{ testId: "t", contexts: [{ steps }] }] };
    assert.deepEqual(ids([spec], abs(`out/${names[1]}.png`)), ["s"]);
    assert.deepEqual(ids([spec], abs(`out/${names[2]}.mp4.checkpoints/01.png`)), ["s"]);
    assert.deepEqual(ids([spec], abs("out/other.png")), []);
    assert.ok(steps.every((step) => !("stepId" in step)), "selection left the steps as authored");
  });

  it("tracks the files an OpenAPI description refers to, through a chain and a cycle", function () {
    const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-refs-")));
    try {
      const at = (p) => path.join(dir, p);
      fs.mkdirSync(at("sub"));
      fs.writeFileSync(at("api.json"), JSON.stringify({ a: { $ref: "./sub/my%20models.yaml#/A" }, b: { $ref: "#/a" }, c: { $ref: "https://example.com/x.yaml" } }));
      fs.writeFileSync(at("sub/my models.yaml"), 'A:\n  $ref: "deep.yaml#/B"\n');
      fs.writeFileSync(at("sub/deep.yaml"), 'B:\n  - $ref: "my models.yaml#/A"\n  - $ref: gone.yaml\n');
      const step = { httpRequest: { openApi: { descriptionPath: at("api.json"), operationId: "x" } } };
      const spec = { specId: "api", _specFile: at("a.spec.json"), tests: [{ steps: [step] }] };
      for (const file of ["api.json", "sub/my models.yaml", "sub/deep.yaml", "sub/gone.yaml"]) assert.deepEqual(ids([spec], at(file)), ["api"], file);
      assert.deepEqual(ids([spec], at("sub/other.yaml")), []);
      // The run resolves every ref from the folder of the file that holds it.
      assert.ok(!specDependencies(spec).includes(path.resolve("sub/my models.yaml")));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("affected: eleventh review round (ADR 01295)", function () {
  this.timeout(60000);
  let dir;
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const at = (file) => path.join(dir, file);
  const commit = () => {
    git("add", "-A");
    git("commit", "-q", "-m", "c");
  };
  const init = () => {
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "t@example.com"], ["user.name", "t"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]]) git("config", key, value);
  };
  const sha = (text) => `sha256-${createHash("sha256").update(text).digest("hex")}`;
  const cites = (source) => `---\ncitations:\n  - source: ${JSON.stringify(source)}\n---\n# P\n`;
  const spec = (page, extra = {}) => ({ specId: page, contentPath: at(page), tests: [{ steps: [] }], ...extra });
  // `hide` leaves a changed file out, so only the rest can select a spec.
  const select = async (specs, hide) => {
    const found = findChanges({ changed: "HEAD" }, { cwd: dir, env: {} });
    if (hide) found.files.delete(at(hide));
    return selectAffected(specs, { changed: found.files, configPaths: [], citationsFor: await loadCitations(specs.map((s) => s.contentPath), { cwd: dir }), baseText: found.baseText });
  };
  beforeEach(function () {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-r11-")));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("finds a pin's lines in the base when an earlier commit moved them", async function () {
    init();
    write("src/a.ts", "pinned\nb\nc\nd\n");
    write("p.md", cites({ file: "src/a.ts", lines: 1, integrity: sha("pinned") }));
    commit();
    write("src/a.ts", "x\ny\nz\npinned\nb\nc\nd\n");
    commit();
    assert.equal((await select([spec("p.md")])).mainCount, 0);
    write("src/a.ts", "x\ny\nz\nEDITED\nb\nc\nd\n");
    assert.equal((await select([spec("p.md")])).mainCount, 1);
    // Lines that are neither pinned nor where the pin says: still precise.
    write("src/a.ts", "x\ny\nz\npinned\nb\nc\nD\n");
    assert.equal((await select([spec("p.md")])).mainCount, 0);
  });

  it("matches the whole file when a pin has no hash to find its lines by", async function () {
    init();
    write("src/a.ts", "pinned\nb\n");
    write("p.md", cites({ file: "src/a.ts", lines: 1 }));
    commit();
    write("src/a.ts", "x\npinned\nb\n");
    commit();
    write("src/a.ts", "x\nEDITED\nb\n");
    assert.equal((await select([spec("p.md")])).mainCount, 1);
  });

  it("matches the whole file when a pin's lines aren't in the base or the working tree", async function () {
    init();
    write("src/a.ts", "a\nb\nc\nd\n");
    write("p.md", cites({ file: "src/a.ts", lines: 1, integrity: sha("long gone") }));
    commit();
    write("src/a.ts", "a\nb\nc\nD\n");
    assert.equal((await select([spec("p.md")])).mainCount, 1);
  });

  it("stays precise for a pin added with the code it cites", async function () {
    init();
    write("src/a.ts", "a\nb\nc\nd\n");
    write("p.md", "# P\n");
    write("q.md", cites({ file: "src/a.ts", lines: 4, integrity: sha("d") }));
    commit();
    write("src/a.ts", "a\nNEW\nc\nd\n");
    write("p.md", cites({ file: "src/a.ts", lines: 2, integrity: sha("NEW") }));
    assert.deepEqual((await select([spec("p.md"), spec("q.md")], "p.md")).specs.map((s) => s.specId), ["p.md"]);
    // Placed by the working tree, not by the whole-file fallback.
    const { baseText } = findChanges({ changed: "HEAD" }, { cwd: dir, env: {} });
    const citationsFor = await loadCitations([at("p.md")], { cwd: dir });
    assert.deepEqual(citationsFor.locate(citationsFor(at("p.md"))[0], baseText), [[2, 2]]);
  });

  it("applies a joined manifest only to its collection's members", async function () {
    write("guides/a.md", "---\nid: intro\n---\n");
    write("guides/old/a.md", "---\nid: intro\n---\n");
    write("blog/a.md", "---\nid: intro\n---\n");
    write("c.yaml", "intro:\n  citations:\n    - source: { file: src/a.ts }\n");
    write("manni.config.yaml", "collections:\n  - name: g\n    paths: [guides]\n    exclude: ['guides/old/**']\n    externalMetadata:\n      - { file: c.yaml, keys: [citations], join: id }\n");
    const citationsFor = await loadCitations(pagesIn(dir), { cwd: dir });
    assert.deepEqual(["guides/a.md", "guides/old/a.md", "blog/a.md"].map((p) => citationsFor(at(p)).length), [1, 0, 0]);
  });

  for (const phase of [undefined, "beforeAll"]) {
    it(`counts a changed citation manifest as a change to its ${phase ?? "main"} page`, async function () {
      init();
      write("docs/p.md", "# P\n");
      write("docs/q.md", cites({ file: "src/a.ts" }));
      write("src/a.ts", "a\n");
      write("manni.config.yaml", "collections:\n  - name: g\n    paths: [docs]\n    externalMetadata:\n      - { file: '{page}.citations.yaml', keys: [citations] }\n");
      commit();
      write("docs/p.citations.yaml", "docs/p.md:\n  citations:\n    - source: { file: src/a.ts }\n");
      const out = await select([spec("docs/p.md", phase && { _phase: phase }), spec("docs/q.md")]);
      if (phase) assert.deepEqual([out.all, out.allFile], ["setup", at("docs/p.citations.yaml")]);
      else assert.deepEqual(out.specs.map((s) => s.specId), ["docs/p.md"]);
      commit();
      write("manni.config.yaml", `${fs.readFileSync(at("manni.config.yaml"), "utf8")}# edited\n`);
      assert.equal((await select([spec("docs/p.md"), spec("docs/q.md")])).mainCount, 2);
    });
  }

  it("keeps a tracked file under .doc-detective, and leaves out untracked output", function () {
    init();
    write(".doc-detective/state.json", "{}");
    commit();
    write(".doc-detective/state.json", "{ }");
    write(".doc-detective/runs/r.json", "{}");
    assert.deepEqual(findChanges({ changed: "HEAD" }, { cwd: dir, env: {} }).changedFiles, [".doc-detective/state.json"]);
  });

  for (const failing of ["--name-status", "ls-files"]) {
    it(`fails open when git ${failing} can't list the changed files`, function () {
      const git = (args) => {
        if (args.includes(failing)) throw Object.assign(new Error("spawnSync git EACCES"), { code: "EACCES" });
        if (args.includes("--show-toplevel")) return dir;
        return args.includes("--name-status") ? "M\0a.ts\0" : "";
      };
      const out = findChanges({ changed: "main" }, { cwd: dir, env: {}, git: (args) => (args[0] === "merge-base" ? "base" : git(args)) });
      assert.deepEqual([out.fallback, out.error], ["no-diff", "git failed"]);
    });
  }

  it("removes only git's newline from the repository's path", function () {
    const root = path.join(dir, "repo ");
    const git = (args) => (args.includes("--show-toplevel") ? `${root}\n` : "");
    assert.equal(findChanges({ related: ["a"] }, { cwd: dir, env: {}, git }).root, path.resolve(root));
  });

  it("adds thousands of related files without rescanning, and replaces git's lines", function () {
    init();
    write("a.ts", "a\nb\n");
    commit();
    write("a.ts", "a\nB\n");
    const related = ["a.ts", ...Array.from({ length: 20000 }, (_, i) => `f${i}.ts`)];
    const started = Date.now();
    const out = findChanges({ changed: "HEAD", related }, { cwd: dir, env: {} });
    const took = Date.now() - started;
    assert.equal(out.files.get(at("a.ts")), null);
    assert.equal(out.files.size, related.length);
    assert.ok(took < 15000 + freezeAllowanceMs(process.platform, process.env), `took ${took} ms`);
  });

  it("says an encrypted setup citation is why everything runs", function () {
    const page = abs("setup.md");
    const out = selectAffected([{ specId: "s", contentPath: page, _phase: "beforeAll", tests: [{}] }], {
      changed: new Map([[abs("README.md"), null]]), configPaths: [], citationsFor: () => [{ encrypted: true }],
    });
    assert.deepEqual([out.all, out.allFile, out.unmatchedSetup], ["setup", page, "encrypted"]);
  });

  for (const level of ["config", "spec"]) {
    for (const gone of ["api.json", "models.json"]) {
      it(`runs everything when a ${level}-level OpenAPI description can't load because ${gone} was deleted`, async function () {
        init();
        const openApi = [{ name: "api", descriptionPath: "api.json" }];
        write("a.spec.json", JSON.stringify({ specId: "a", ...(level === "spec" && { openApi }), tests: [{ steps: [{ wait: 1 }] }] }));
        write("api.json", JSON.stringify({ openapi: "3.0.0", info: { title: "t", version: "1" }, servers: [{ url: "http://localhost" }], paths: {}, components: { $ref: "./models.json" } }));
        write("models.json", "{}");
        pinSpecs(dir, ["a"]);
        commit();
        fs.rmSync(at(gone));
        const { runTests } = await import("../dist/core/index.js");
        const cwd = process.cwd();
        process.chdir(dir);
        try {
          const config = { input: at("a.spec.json"), changed: "HEAD", dryRun: true, logLevel: "silent", telemetry: { send: false } };
          if (level === "config") config.integrations = { openApi: [{ name: "api", descriptionPath: at("api.json") }] };
          const plan = await runTests(config);
          assert.equal(plan.affected.specs, 1);
          assert.equal(plan.affected.all, "config");
        } finally {
          process.chdir(cwd);
        }
      });
    }
  }
});

describe("affected: twelfth review round (ADR 01295)", function () {
  this.timeout(60000);
  let dir;
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  const at = (file) => path.join(dir, file);
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), text);
  };
  const commit = () => {
    git("add", "-A");
    git("commit", "-q", "-m", "c");
  };
  const spec = (page, extra = {}) => ({ specId: page, contentPath: at(page), tests: [{ steps: [] }], ...extra });
  const select = async (specs) => {
    const found = findChanges({ changed: "HEAD" }, { cwd: dir, env: {} });
    const citationsFor = await loadCitations(specs.map((s) => s.contentPath), { cwd: dir });
    return selectAffected(specs, { changed: found.files, configPaths: [], citationsFor, baseText: found.baseText });
  };
  beforeEach(function () {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-r12-")));
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "t@example.com"], ["user.name", "t"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]]) git("config", key, value);
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("matches every place a pin's lines appear, since any could be the moved one", async function () {
    const integrity = `sha256-${createHash("sha256").update("same").digest("hex")}`;
    write("src/a.ts", "same\nb\nc\nsame\ne\n");
    write("p.md", `---\ncitations:\n  - source: { file: src/a.ts, lines: 1, integrity: ${integrity} }\n---\n`);
    commit();
    write("src/a.ts", "same\nb\nc\nEDITED\ne\n");
    assert.equal((await select([spec("p.md")])).mainCount, 1);
    write("src/a.ts", "same\nb\nC\nsame\ne\n");
    assert.equal((await select([spec("p.md")])).mainCount, 0);
  });

  it("counts a deleted manni config as a change to a cited page", async function () {
    write("p.md", "---\ncitations:\n  - source: { file: a.ts }\n---\n");
    write("manni.config.yaml", "cite:\n  root: code\n");
    commit();
    fs.rmSync(at("manni.config.yaml"));
    assert.equal((await select([spec("p.md")])).mainCount, 1);
  });

  it("runs everything when a setup page loses its last citation, but not for another page's", async function () {
    write("setup.md", "# S\n");
    write("p.md", "---\ncitations:\n  - source: { file: a.ts }\n---\n");
    write("q.md", "# Q\n");
    const specs = [spec("setup.md", { _phase: "beforeAll" }), spec("p.md")];
    const entry = (page) => `${page}:\n  citations:\n    - source: { file: a.ts }\n`;
    write("manni.config.yaml", "collections:\n  - name: s\n    paths: ['*.md']\n    externalMetadata:\n      - { file: '{page}.citations.yaml', keys: [citations] }\n");
    write("setup.citations.yaml", entry("setup.md"));
    commit();
    fs.rmSync(at("setup.citations.yaml"));
    assert.equal((await select(specs)).all, "setup");
    // A shared manifest that never held the setup page's entry.
    write("manni.config.yaml", "collections:\n  - name: s\n    paths: ['setup.md', 'q.md']\n    externalMetadata:\n      - { file: c.yaml, keys: [citations] }\n");
    write("c.yaml", entry("q.md"));
    commit();
    write("c.yaml", `${entry("q.md")}# edited\n`);
    assert.equal((await select(specs)).all, null);
  });

  it("walks a dereferenced description that refers to itself", function () {
    const node = { type: "object" };
    node.properties = { child: node };
    assert.deepEqual(specDependencies({ openApi: [{ descriptionPath: at("api.json"), definition: { node } }] }), [at("api.json")]);
  });

  it("tracks a relative description, and a sibling named by a file: URL, but not a remote one", function () {
    write("api.json", JSON.stringify({ a: { $ref: `${pathToFileURL(at("sib ling.json")).href}#/A` }, b: { $ref: "https://example.com/x.json" } }));
    const relative = path.relative(process.cwd(), at("api.json"));
    assert.deepEqual(specDependencies({ openApi: [{ descriptionPath: relative }, { descriptionPath: "https://example.com/api.json" }] }).sort(), [at("api.json"), at("sib ling.json")].sort());
  });

  it("keeps an untracked file whose name is a space, and a carriage return in a POSIX root", function () {
    const root = path.join(dir, "repo\r");
    const git = (args) => {
      if (args.includes("--show-toplevel")) return `${root}\n`;
      if (args[0] === "merge-base") return "base";
      return args[0] === "ls-files" ? " \0" : "";
    };
    const found = findChanges({ changed: "main" }, { cwd: dir, env: {}, git });
    if (process.platform === "win32") assert.equal(found.root, path.resolve(path.join(dir, "repo")));
    else assert.equal(found.root, root);
    assert.equal(found.files.size, 1);
  });
});

describe("affected: thirteenth review round (ADR 01295)", function () {
  this.timeout(60000);
  let dir;
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  const at = (file) => path.join(dir, file);
  const cited = (file) => () => [{ file, range: null }];
  beforeEach(function () {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-r13-")));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const init = () => {
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "t@example.com"], ["user.name", "t"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]]) git("config", key, value);
  };
  const commit = () => {
    git("add", "-A");
    git("commit", "-q", "-m", "c", "--allow-empty");
  };

  it("parseDiff decodes git's C-style quoting, octal escapes included", function () {
    const diff = ['--- "a/a\\ab.txt"', '+++ "b/a\\ab.txt"', "@@ -1 +1 @@", "-a", "+b", '--- "a/\\303\\274 \\"q\\".txt"', '+++ "b/\\303\\274 \\"q\\".txt"', "@@ -2 +2 @@", "-a", "+b"].join("\n");
    assert.deepEqual([...parseDiff(diff, root)], [[abs("a\x07b.txt"), [[1, 1]]], [abs('ü "q".txt'), [[2, 2]]]]);
  });

  it("takes changed lines only for files git listed", function () {
    const fake = (args) => {
      if (args.includes("--show-toplevel")) return dir;
      if (args[0] === "merge-base") return "base";
      if (args.includes("--name-status")) return "M\0a.ts\0";
      if (args.includes("-U0")) return ["--- a/a.ts", "+++ b/a.ts", "@@ -1 +1 @@", "-a", "+b", "--- a/ghost.ts", "+++ b/ghost.ts", "@@ -1 +1 @@", "-a", "+b"].join("\n");
      return "";
    };
    assert.deepEqual([...findChanges({ changed: "main" }, { cwd: dir, env: {}, git: fake }).files], [[at("a.ts"), [[1, 1]]]]);
  });

  it("counts a moved submodule, whatever git is set to ignore, as a change to each file in it", function () {
    init();
    commit();
    const first = git("rev-parse", "HEAD").trim();
    git("update-index", "--add", "--cacheinfo", `160000,${first},sub`);
    git("commit", "-q", "-m", "sub");
    const second = git("rev-parse", "HEAD").trim();
    // A submodule that isn't checked out is an empty folder.
    fs.mkdirSync(at("sub"));
    git("update-index", "--cacheinfo", `160000,${second},sub`);
    git("commit", "-q", "-m", "move");
    git("config", "diff.ignoreSubmodules", "all");
    const { files } = findChanges({ changed: "HEAD~1" }, { cwd: dir, env: {} });
    assert.ok(files.has(at("sub")));
    const select = (citedFile, step) =>
      selectAffected([{ specId: "s", contentPath: at("p.md"), tests: [{ steps: step ? [step] : [] }] }], { changed: files, configPaths: [], citationsFor: cited(citedFile) }).mainCount;
    assert.deepEqual([select(at("sub/a.ts")), select(at("subway.ts")), select(at("x.ts"), { loadVariables: at("sub/.env") })], [1, 0, 1]);
  });

  it("counts a manifest or config inside a changed submodule, but not beside it", function () {
    const citationsFor = (manifest, pins) => Object.assign((page) => (page === abs("p.md") || pins ? [{ file: abs("a.ts"), range: null }] : []), { inputs: () => [{ file: abs(manifest), entry: "setup.md" }] });
    const run = ({ manifest = "x.yaml", config = "x.json", pins = true }) => {
      const specs = [{ specId: "setup", contentPath: abs("setup.md"), _phase: "beforeAll", tests: [{}] }, { specId: "p", contentPath: abs("p.md"), tests: [{}] }];
      return selectAffected(pins ? specs.slice(1) : specs, { changed: new Map([[abs("sub"), [[1, 1]]]]), configPaths: [abs(config)], citationsFor: citationsFor(manifest, pins), baseText: () => undefined });
    };
    assert.equal(run({ manifest: "sub/c.yaml" }).mainCount, 1);
    assert.equal(run({ manifest: "sub/c.yaml", pins: false }).all, "setup");
    assert.equal(run({ config: "sub/config.json" }).all, "config");
    assert.equal(run({ manifest: "subway/c.yaml", config: "subway/config.json" }).mainCount, 0);
  });

  it("runs everything when a manifest's base can't be read, so a lost setup citation can't hide", function () {
    const citationsFor = Object.assign((page) => (page === abs("p.md") ? [{ file: abs("a.ts"), range: null }] : []), { inputs: () => [{ file: abs("c.yaml"), entry: "setup.md" }] });
    const specs = [{ specId: "setup", contentPath: abs("setup.md"), _phase: "beforeAll", tests: [{}] }, { specId: "p", contentPath: abs("p.md"), tests: [{}] }];
    const all = (base) => selectAffected(specs, { changed: new Map([[abs("c.yaml"), null]]), configPaths: [], citationsFor, baseText: () => base }).all;
    assert.deepEqual([all(null), all("setup.md: {}"), all("other.md: {}"), all(undefined)], ["setup", "setup", null, null]);
    const unreadable = (args) => {
      if (args.includes("--show-toplevel")) return dir;
      if (args[0] === "merge-base") return "base";
      if (args[0] === "show") throw args[2].endsWith("gone") ? Object.assign(new Error("x"), { status: 128 }) : Object.assign(new Error("x"), { code: "ENOBUFS" });
      return "";
    };
    const { baseText } = findChanges({ changed: "main" }, { cwd: dir, env: {}, git: unreadable });
    assert.deepEqual([baseText(at("big")), baseText(at("gone"))], [null, undefined]);
  });

  it("CLI: rejects a ref that isn't there even when there are no specs", function () {
    init();
    commit();
    const cli = path.resolve("bin", "doc-detective.js");
    const run = (ref) => spawnSync(process.execPath, [cli, "--changed", ref, "--dry-run", "--no-exit-on-fail"], { cwd: dir, encoding: "utf8", env: cliEnv(dir) });
    const bad = run("nosuchref");
    assert.equal(bad.status, 2, bad.stdout + bad.stderr);
    assert.match(bad.stderr, /`changed` is `nosuchref`/);
    assert.equal(run("main").status, 0);
  });

  it("leaves a caller's resolved plan as it was, so the next run doesn't inherit this one's options", async function () {
    const { runTests } = await import("../dist/core/index.js");
    for (const id of ["a", "b"]) fs.writeFileSync(at(`${id}.spec.json`), JSON.stringify({ specId: id, tests: [{ steps: [{ wait: 1 }] }] }));
    pinSpecs(dir, ["a", "b"]);
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      const base = { dryRun: true, logLevel: "silent", telemetry: { send: false } };
      const { detectAndResolveTests } = await import("../dist/core/index.js");
      const resolvedTests = detectAndResolveTests ? await detectAndResolveTests({ config: { input: dir, ...base } }) : await runTests({ input: dir, ...base });
      const before = resolvedTests.config;
      const first = await runTests({ ...base, related: ["a.spec.json"] }, { resolvedTests });
      assert.equal(first.specs.length, 1);
      assert.equal(resolvedTests.config, before);
      assert.equal((await runTests(base, { resolvedTests })).specs.length, 2);
    } finally {
      process.chdir(cwd);
    }
  });
});

// ADR 01311: a recording's pronunciation file is a dependency of its spec.
describe("affected: record voiceover pronunciations", function () {
  it("tracks a relative pronunciation file against the spec's own file", function () {
    const dir = path.resolve("docs-src");
    const spec = {
      contentPath: path.join(dir, "guide.md"),
      tests: [{ steps: [{ record: { path: "a.mp4", voiceover: { pronunciations: "say.json" } } }] }],
    };
    assert.ok(specDependencies(spec).includes(path.join(dir, "say.json")));
  });

  it("ignores inline pronunciations", function () {
    const spec = { tests: [{ steps: [{ record: { path: "a.mp4", voiceover: { pronunciations: { k: "cube" } } } }] }] };
    assert.ok(!specDependencies(spec).some((dep) => dep.endsWith("cube")));
  });

  it("tracks the config's pronunciation file against the config file's folder", function () {
    const dir = path.resolve("project");
    const config = { configPath: path.join(dir, ".doc-detective.json"), voiceover: { pronunciations: "say.json" } };
    assert.deepEqual(configDependencies(config), [path.join(dir, "say.json")]);
  });

  it("tracks nothing for a voice name or inline config pronunciations", function () {
    assert.deepEqual(configDependencies({ voiceover: "michael" }), []);
    assert.deepEqual(configDependencies({ voiceover: { pronunciations: { k: "cube" } } }), []);
    assert.deepEqual(configDependencies({}), []);
  });
});
