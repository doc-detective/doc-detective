// `--changed` / `--related` permutations (ADR 01295), run by affected.spec.json
// in this directory.
//
//   node test/core-artifacts/cli/affected.cjs <case>
//
// Each case builds a small git repository under .tmp/fixture-affected/<case>/,
// outside test/core-artifacts/ so its files never run as fixtures themselves.
// `main` holds the base; the case changes files on a `work` branch, runs the
// real CLI there, and checks exit codes, stderr, and the results JSON. Exits 1
// on any mismatch. No browser or network.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync, execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const CLI = path.join(ROOT, "bin", "doc-detective.js");

const spec = (specId, extra = {}) => JSON.stringify({ specId, tests: [{ ...extra, steps: [{ runShell: "echo ok" }] }] });
const page = (frontmatter = "") =>
  `${frontmatter ? `---\n${frontmatter}\n---\n` : ""}# Page\n\n<!-- test {"testId":"page"} -->\n<!-- step {"runShell":"echo ok"} -->\n<!-- test end -->\n`;

// The base every case starts from, as path → text.
const BASE = {
  "docs/plain.spec.json": spec("plain"),
  "docs/with-before.spec.json": spec("with-before", { before: "../shared/before.spec.json" }),
  "docs/with-env.spec.json": JSON.stringify({
    specId: "with-env",
    tests: [{ steps: [{ loadVariables: "../shared/vars.env" }, { runShell: "echo ok" }] }],
  }),
  "docs/cited.md": page(
    "citations:\n  - source: { file: src/limits.ts, lines: 2, integrity: sha256-1fe6614fe85d543c7d2f45ac8b66035f84fff7ff5b7efe9c91ca5e14983f586c }"
  ),
  "docs/pinned.md": page("citations:\n  - source: { file: src/whole.ts }"),
  "docs/sidecar.md": page(),
  "docs/secret.md": page("citations:\n  - source: { file: '~AQx7Vb2SsLJmbEaV0jRmpPdHWl0K6s3XqYyR8nT2u5vB1wC4zD7eF0gH3iJ6kL9mN2oP5qR8sT1uV4wX7yZ0aB3' }"),
  "shared/before.spec.json": spec("before-steps"),
  "shared/vars.env": "A=1\n",
  "shared/setup.spec.json": spec("setup"),
  "src/limits.ts": "export const a = 1;\nexport const timeout = 30;\nexport const b = 2;\n",
  "src/whole.ts": "export const w = 1;\n",
  "src/sidecar.ts": "export const s = 1;\n",
  "src/pinned.ts": "export const p = 1;\n",
  "manni.config.yaml": `collections:
  - name: site
    paths: ["docs/**/*.md", "docs/**/*.spec.json"]
    externalMetadata:
      - file: ./citations.yaml
        keys: [citations]
`,
  // The spec files cite an untouched source, so they run only when a change
  // reaches them. An uncited spec runs on every change.
  "citations.yaml":
    "docs/sidecar.md:\n  citations:\n    - source: { file: src/sidecar.ts, lines: 1 }\n" +
    ["plain", "with-before", "with-env"].map((id) => `docs/${id}.spec.json:\n  citations:\n    - source: { file: src/pinned.ts }\n`).join(""),
  "README.md": "readme\n",
  "config.json": JSON.stringify({ input: "docs", beforeAll: ["shared/setup.spec.json"], telemetry: { send: false }, autoUpdate: false }),
};
// Every main spec, by ID.
const ALL = ["plain", "with-before", "with-env", "docs/cited.md", "docs/pinned.md", "docs/sidecar.md", "docs/secret.md"];

function write(dir, files) {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
}

// A repository with BASE committed on `main`, checked out on `work`.
function setup(name, { parent = path.join(ROOT, ".tmp", "fixture-affected") } = {}) {
  const dir = path.join(parent, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  write(dir, BASE);
  git("init", "-q", "-b", "main");
  git("config", "user.email", "fixture@example.com");
  git("config", "user.name", "fixture");
  git("config", "commit.gpgsign", "false");
  git("add", ".");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "work");
  return dir;
}

// Every child's environment, without the caller's Doc Detective config or pull
// request base. `env` adds a case's own values.
function isolated(env = {}) {
  const { DOC_DETECTIVE, DOC_DETECTIVE_CONFIG, DOC_DETECTIVE_API, DOC_DETECTIVE_API_FILE, ...rest } = process.env;
  const userConfig = path.join(ROOT, ".tmp", "fixture-affected", "no-user-config");
  return { ...rest, NO_COLOR: "1", GITHUB_BASE_REF: "", CI_MERGE_REQUEST_DIFF_BASE_SHA: "", XDG_CONFIG_HOME: userConfig, ...env };
}

function cli(dir, args, env = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args, "-c", "config.json", "-o", "results.json"], {
    cwd: dir,
    encoding: "utf8",
    env: isolated(env),
  });
  const file = path.join(dir, "results.json");
  const results = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  return { status: r.status, out: `${r.stdout}${r.stderr}`, results };
}

const problems = [];
const check = (ok, message) => {
  if (!ok) problems.push(message);
};
const ids = (results) => (results?.specs ?? []).map((s) => s.specId).filter((id) => id !== "setup").sort();
const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify([...expected].sort());

// Change `files` on `work`, run `--changed main`, and expect `selected`.
function expectSelected(name, files, selected) {
  const dir = setup(name);
  write(dir, files);
  const r = cli(dir, ["--changed", "main"]);
  check(r.status === 0, `${name}: exited ${r.status}: ${r.out}`);
  check(same(ids(r.results), selected), `${name}: ran ${ids(r.results)}, expected ${selected}`);
  check(r.results?.affected?.specs === selected.length, `${name}: affected.specs is ${r.results?.affected?.specs}`);
  check(r.results?.affected?.base === "main", `${name}: affected.base is ${r.results?.affected?.base}`);
  // The secret page's encrypted source always runs it, and says so once.
  check(/1 page cites encrypted sources, so its specs always run\./.test(r.out), `${name}: no encrypted-source warning: ${r.out}`);
  return r;
}

const cases = {
  // A spec file changed: that spec runs, with setup, and the encrypted page.
  "spec-file"() {
    const r = expectSelected("spec-file", { "docs/plain.spec.json": spec("plain", { description: "edited" }) }, ["plain", "docs/secret.md"]);
    check(/Affected: running 2 of 7 specs, for 1 changed file since `main`\./.test(r.out), `spec-file: no Affected line: ${r.out}`);
    check((r.results?.specs ?? []).some((s) => s.specId === "setup"), "spec-file: setup didn't run");
  },
  // A tested page changed.
  page() {
    expectSelected("page", { "docs/cited.md": `${BASE["docs/cited.md"]}\nMore prose.\n` }, ["docs/cited.md", "docs/secret.md"]);
  },
  // A test's `before` file changed.
  before() {
    expectSelected("before", { "shared/before.spec.json": spec("before-steps", { description: "edited" }) }, ["with-before", "docs/secret.md"]);
  },
  // A `loadVariables` file changed.
  env() {
    expectSelected("env", { "shared/vars.env": "A=2\n" }, ["with-env", "docs/secret.md"]);
  },
  // A cited source line changed; a line next to it didn't select anything.
  "cited-lines"() {
    expectSelected("cited-lines", { "src/limits.ts": "export const a = 1;\nexport const timeout = 60;\nexport const b = 2;\n" }, ["docs/cited.md", "docs/secret.md"]);
    expectSelected("cited-lines-miss", { "src/limits.ts": "export const a = 9;\nexport const timeout = 30;\nexport const b = 2;\n" }, ["docs/secret.md"]);
  },
  // A bare pin (no lines) matches any change to its file.
  "bare-pin"() {
    expectSelected("bare-pin", { "src/whole.ts": "export const w = 2;\n" }, ["docs/pinned.md", "docs/secret.md"]);
  },
  // A citation kept in a manni sidecar manifest.
  sidecar() {
    expectSelected("sidecar", { "src/sidecar.ts": "export const s = 2;\n" }, ["docs/sidecar.md", "docs/secret.md"]);
  },
  // The config file changed: every spec runs.
  config() {
    const dir = setup("config");
    write(dir, { "config.json": JSON.stringify({ ...JSON.parse(BASE["config.json"]), logLevel: "info" }) });
    const r = cli(dir, ["--changed", "main"]);
    check(r.status === 0, `config: exited ${r.status}: ${r.out}`);
    check(same(ids(r.results), ALL), `config: ran ${ids(r.results)}`);
    check(r.results?.affected?.all === "config", `config: affected.all is ${r.results?.affected?.all}`);
    check(/Affected: running all 7 specs, because `config\.json` changed\./.test(r.out), `config: no run-all line: ${r.out}`);
  },
  // A beforeAll spec changed: every spec runs.
  setup() {
    const dir = setup("setup");
    write(dir, { "shared/setup.spec.json": spec("setup", { description: "edited" }) });
    const r = cli(dir, ["--changed", "main"]);
    check(r.status === 0, `setup: exited ${r.status}: ${r.out}`);
    check(same(ids(r.results), ALL), `setup: ran ${ids(r.results)}`);
    check(r.results?.affected?.all === "setup", `setup: affected.all is ${r.results?.affected?.all}`);
  },
  // A beforeAll page with an encrypted source: every spec runs, and the line
  // gives that reason, not a change.
  "encrypted-setup"() {
    const dir = setup("encrypted-setup");
    write(dir, {
      "shared/setup.md": BASE["docs/secret.md"],
      "config.json": JSON.stringify({ ...JSON.parse(BASE["config.json"]), beforeAll: ["shared/setup.md"] }),
    });
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "-q", "-m", "encrypted setup"], { cwd: dir });
    execFileSync("git", ["branch", "-q", "-f", "main"], { cwd: dir });
    write(dir, { "README.md": "edited\n" });
    const r = cli(dir, ["--changed", "main"]);
    check(r.status === 0, `encrypted-setup: exited ${r.status}: ${r.out}`);
    check(r.results?.affected?.all === "setup", `encrypted-setup: affected.all is ${r.results?.affected?.all}`);
    check(/Affected: running all 7 specs, because `shared\/setup\.md` cites an encrypted source\./.test(r.out), `encrypted-setup: no reason: ${r.out}`);
  },
  // A citation manifest changed: every page with a citation runs, since a pin
  // may have come or gone.
  manifest() {
    expectSelected("manifest", { "citations.yaml": `${BASE["citations.yaml"]}# edited\n` }, ALL);
  },
  // A manni config that manni refuses: no citation can be read, so every spec
  // runs, with a warning that gives manni's reason.
  "bad-citations"() {
    const dir = setup("bad-citations");
    write(dir, { "manni.config.yaml": "collections: nope\n" });
    const r = cli(dir, ["--changed", "main"]);
    check(r.status === 0, `bad-citations: exited ${r.status}: ${r.out}`);
    check(same(ids(r.results), ALL), `bad-citations: ran ${ids(r.results)}`);
    check(r.results?.affected?.all === "no-citations", `bad-citations: affected.all is ${r.results?.affected?.all}`);
    check(/Couldn't read citations with manni: .*\. Running all specs\./.test(r.out), `bad-citations: no warning: ${r.out}`);
  },
  // Nothing a spec reads changed: nothing runs, not even setup, and it exits 0.
  // The encrypted page is removed so nothing always runs.
  nothing() {
    const dir = setup("nothing");
    fs.rmSync(path.join(dir, "docs", "secret.md"));
    execFileSync("git", ["commit", "-q", "-am", "drop secret"], { cwd: dir });
    execFileSync("git", ["branch", "-q", "-f", "main"], { cwd: dir });
    write(dir, { "README.md": "edited\n" });
    const r = cli(dir, ["--changed", "main"]);
    check(r.status === 0, `nothing: exited ${r.status}: ${r.out}`);
    check(Array.isArray(r.results?.specs) && r.results.specs.length === 0, `nothing: no empty report: ${JSON.stringify(r.results?.specs)}`);
    check(r.results?.affected?.specs === 0 && r.results.affected.runSpecs === 6, `nothing: affected is ${JSON.stringify(r.results?.affected)}`);
    check(/Skipped: no specs are affected by 1 changed file since `main`\./.test(r.out), `nothing: no skip line: ${r.out}`);
    check(!/No tests found here/.test(r.out), `nothing: blamed the inputs: ${r.out}`);
  },
  // `--related` with files: those files, outside any git repository.
  "related-files"() {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "dd-fixture-affected-"));
    try {
      const dir = path.join(parent, "plain");
      fs.mkdirSync(dir);
      write(dir, BASE);
      const r = cli(dir, ["--related", "docs/plain.spec.json,shared/vars.env"]);
      check(r.status === 0, `related-files: exited ${r.status}: ${r.out}`);
      check(same(ids(r.results), ["plain", "with-env", "docs/secret.md"]), `related-files: ran ${ids(r.results)}`);
      check(r.results?.affected?.base === null, `related-files: base is ${r.results?.affected?.base}`);
      check(/for 2 related files\./.test(r.out), `related-files: no related line: ${r.out}`);
    } finally {
      fs.rmSync(parent, { recursive: true, force: true });
    }
  },
  // A changed reference image selects the spec whose screenshot compares to it.
  // A dry run plans the selection, so no browser is needed.
  "reference-image"() {
    const dir = setup("reference-image");
    const shot = JSON.stringify({ specId: "shot", tests: [{ steps: [{ goTo: "http://localhost:8092" }, { screenshot: { path: "../shared/ref.png" } }] }] });
    // Pinned, so only the image change selects it.
    const pin = "docs/shot.spec.json:\n  citations:\n    - source: { file: src/pinned.ts }\n";
    write(dir, { "docs/shot.spec.json": shot, "shared/ref.png": "old", "citations.yaml": BASE["citations.yaml"] + pin });
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "-q", "-m", "add shot"], { cwd: dir });
    execFileSync("git", ["branch", "-q", "-f", "main"], { cwd: dir });
    write(dir, { "shared/ref.png": "new" });
    const r = spawnSync(process.execPath, [CLI, "--changed", "main", "--dry-run", "-c", "config.json"], {
      cwd: dir,
      encoding: "utf8",
      env: isolated(),
    });
    check(r.status === 0, `reference-image: exited ${r.status}: ${r.stderr}`);
    let plan = null;
    try {
      plan = JSON.parse(r.stdout);
    } catch {
      check(false, `reference-image: stdout isn't JSON: ${r.stdout}`);
    }
    check(same(ids(plan), ["shot", "docs/secret.md"]), `reference-image: planned ${ids(plan)}`);
  },
  // A changed file that a pinned spec's `checkFile` glob matches selects it;
  // a file the glob doesn't match doesn't. Dry runs, so no step runs.
  "checkfile-glob"() {
    const dir = setup("checkfile-glob");
    const globSpec = JSON.stringify({ specId: "glob", tests: [{ steps: [{ checkFile: { path: "../out/*.txt" } }] }] });
    const pin = "docs/glob.spec.json:\n  citations:\n    - source: { file: src/pinned.ts }\n";
    write(dir, { "docs/glob.spec.json": globSpec, "out/report.txt": "ready", "out/notes.md": "a", "citations.yaml": BASE["citations.yaml"] + pin });
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "-q", "-m", "add glob"], { cwd: dir });
    execFileSync("git", ["branch", "-q", "-f", "main"], { cwd: dir });
    const plan = (files) => {
      write(dir, files);
      const r = spawnSync(process.execPath, [CLI, "--changed", "main", "--dry-run", "-c", "config.json"], {
        cwd: dir,
        encoding: "utf8",
        env: isolated(),
      });
      execFileSync("git", ["checkout", "-q", "--", "."], { cwd: dir });
      try {
        return JSON.parse(r.stdout);
      } catch {
        return null;
      }
    };
    const matched = plan({ "out/report.txt": "broken" });
    check(same(ids(matched), ["glob", "docs/secret.md"]), `checkfile-glob: planned ${ids(matched)} for a matching file`);
    const missed = plan({ "out/notes.md": "b" });
    check(same(ids(missed), ["docs/secret.md"]), `checkfile-glob: planned ${ids(missed)} for a file the glob doesn't match`);
  },
  // Each other file a step reads selects its pinned spec, and only that one:
  // an upload, saved output, recording baselines, an unnamed screenshot's
  // reference, an app to install, a required file, and state and cookie files
  // named by a plain string. Dry runs, so no step runs.
  "step-files"() {
    const dir = setup("step-files");
    // Spec ID → the step or context that reads the file, and the file.
    const reads = {
      upload: [{ upload: { selector: "#f", path: ["../in/a.csv", "../in/b.csv"] } }, "in/b.csv"],
      "shell-output": [{ runShell: { command: "echo ok", path: "../saved/shell.txt" } }, "saved/shell.txt"],
      "code-output": [{ runCode: { language: "javascript", code: "1", path: "code.txt", directory: "../saved" } }, "saved/code.txt"],
      "http-output": [{ httpRequest: { url: "http://localhost:8092", path: "../saved/http.json" } }, "saved/http.json"],
      "script-output": [{ runBrowserScript: { script: "return 1", path: "../saved/script.json" } }, "saved/script.json"],
      baselines: [{ record: { path: "../video/demo.mp4", checkpoints: true } }, "video/demo.mp4.checkpoints/01-goTo-a.png"],
      "unnamed-shot": [{ stepId: "home", screenshot: true }, "home.png"],
      install: [{ startSurface: { app: "com.example.app", install: "apps/my.apk" } }, "apps/my.apk"],
      // The change is to a file the description refers to, not to the description.
      "openapi-ref": [{ httpRequest: { openApi: { descriptionPath: "../api/api.json", operationId: "x" } } }, "api/models.yaml"],
      state: [{ loadState: "auth.json" }, "auth.json"],
      cookie: [{ loadCookie: "session.txt" }, "session.txt"],
      requires: [null, "seed/data.db"],
    };
    const files = { "api/api.json": JSON.stringify({ openapi: "3.0.0", paths: {}, components: { $ref: "./models.yaml" } }) };
    let pins = BASE["citations.yaml"];
    for (const [id, [step, file]] of Object.entries(reads)) {
      const runOn = [{ platforms: ["windows", "mac", "linux"], requires: { files: [file] } }];
      files[`docs/${id}.spec.json`] = JSON.stringify({ specId: id, tests: [{ ...(step ? {} : { runOn }), steps: [step ?? { runShell: "echo ok" }] }] });
      files[file] = "old";
      pins += `docs/${id}.spec.json:\n  citations:\n    - source: { file: src/pinned.ts }\n`;
    }
    write(dir, { ...files, "citations.yaml": pins });
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "-q", "-m", "add step files"], { cwd: dir });
    execFileSync("git", ["branch", "-q", "-f", "main"], { cwd: dir });
    for (const [id, [, file]] of Object.entries(reads)) {
      write(dir, { [file]: "new" });
      const r = spawnSync(process.execPath, [CLI, "--changed", "main", "--dry-run", "-c", "config.json"], {
        cwd: dir,
        encoding: "utf8",
        env: isolated(),
      });
      execFileSync("git", ["checkout", "-q", "--", "."], { cwd: dir });
      let plan = null;
      try {
        plan = JSON.parse(r.stdout);
      } catch {
        check(false, `step-files: ${id}: stdout isn't JSON: ${r.stdout}${r.stderr}`);
      }
      check(same(ids(plan), [id, "docs/secret.md"]), `step-files: planned ${ids(plan)} when ${file} changed`);
    }
  },
  // Bare `--related` finds the changes as bare `--changed` does: here, with no
  // pull request and no remote, uncommitted changes against HEAD.
  "related-bare"() {
    const dir = setup("related-bare");
    write(dir, { "docs/plain.spec.json": spec("plain", { description: "edited" }) });
    const r = cli(dir, ["--related"]);
    check(r.status === 0, `related-bare: exited ${r.status}: ${r.out}`);
    check(same(ids(r.results), ["plain", "docs/secret.md"]), `related-bare: ran ${ids(r.results)}`);
    check(r.results?.affected?.base === "HEAD", `related-bare: base is ${r.results?.affected?.base}`);
  },
  // A pull request whose base isn't in the clone: warn and run everything.
  "no-base"() {
    const dir = setup("no-base");
    const r = cli(dir, ["--changed"], { GITHUB_BASE_REF: "release" });
    check(r.status === 0, `no-base: exited ${r.status}: ${r.out}`);
    check(same(ids(r.results), ALL), `no-base: ran ${ids(r.results)}`);
    check(r.results?.affected?.all === "no-base", `no-base: affected.all is ${r.results?.affected?.all}`);
    check(/Couldn't find `origin\/release` to compare against\./.test(r.out), `no-base: no warning: ${r.out}`);
  },
  // Outside any git repository: warn and run everything.
  "no-git"() {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "dd-fixture-affected-"));
    try {
      const dir = path.join(parent, "repo");
      fs.mkdirSync(dir);
      write(dir, BASE);
      const r = cli(dir, ["--changed"]);
      check(r.status === 0, `no-git: exited ${r.status}: ${r.out}`);
      check(same(ids(r.results), ALL), `no-git: ran ${ids(r.results)}`);
      check(/`changed` needs a git repository, and this isn't one\./.test(r.out), `no-git: no warning: ${r.out}`);
    } finally {
      fs.rmSync(parent, { recursive: true, force: true });
    }
  },
  // A named ref that doesn't exist is a usage error.
  "bad-ref"() {
    const dir = setup("bad-ref");
    const r = cli(dir, ["--changed", "nosuchref"]);
    check(r.status === 2, `bad-ref: exited ${r.status}`);
    check(/`changed` is `nosuchref`, which isn't a commit, branch, or tag in this repository\./.test(r.out), `bad-ref: no error: ${r.out}`);
  },
  // Selection happens before sharding: two shards split the affected specs.
  shard() {
    const dir = setup("shard");
    write(dir, { "docs/plain.spec.json": spec("plain", { description: "edited" }) });
    const seen = [];
    for (const index of [1, 2]) {
      const r = cli(dir, ["--changed", "main", "--shard", `${index}/2`]);
      check(r.status === 0, `shard ${index}/2: exited ${r.status}: ${r.out}`);
      check(r.results?.shard?.runSpecs === 2, `shard ${index}/2: runSpecs is ${r.results?.shard?.runSpecs}`);
      seen.push(...ids(r.results));
    }
    check(same(seen.sort(), ["plain", "docs/secret.md"]), `shard: shards ran ${seen}`);
  },
  // Every shard of an unaffected run skips and exits 0, and so does their merge.
  "merge-nothing"() {
    const dir = setup("merge-nothing");
    fs.rmSync(path.join(dir, "docs", "secret.md"));
    execFileSync("git", ["commit", "-q", "-am", "drop secret"], { cwd: dir });
    execFileSync("git", ["branch", "-q", "-f", "main"], { cwd: dir });
    write(dir, { "README.md": "edited\n" });
    for (const index of [1, 2]) {
      const r = cli(dir, ["--changed", "main", "--shard", `${index}/2`]);
      check(r.status === 0, `merge-nothing: shard ${index}/2 exited ${r.status}: ${r.out}`);
      fs.mkdirSync(path.join(dir, ".git", "shards"), { recursive: true });
      fs.copyFileSync(path.join(dir, "results.json"), path.join(dir, ".git", "shards", `${index}.json`));
    }
    const merged = spawnSync(process.execPath, [CLI, "merge", ".git/shards", "-o", "merged.json"], { cwd: dir, encoding: "utf8", env: isolated() });
    check(merged.status === 0, `merge-nothing: merge exited ${merged.status}: ${merged.stdout}${merged.stderr}`);
    const affected = JSON.parse(fs.readFileSync(path.join(dir, "merged.json"), "utf8")).affected;
    check(affected?.specs === 0 && affected?.runSpecs === 6, `merge-nothing: affected is ${JSON.stringify(affected)}`);
  },
  // The configured beforeAll file was deleted: every spec runs without it.
  "deleted-setup"() {
    const dir = setup("deleted-setup");
    fs.rmSync(path.join(dir, "shared", "setup.spec.json"));
    const r = cli(dir, ["--changed", "main"]);
    check(r.status === 0, `deleted-setup: exited ${r.status}: ${r.out}`);
    check(same(ids(r.results), ALL), `deleted-setup: ran ${ids(r.results)}`);
    check(r.results?.affected?.all === "setup", `deleted-setup: affected.all is ${r.results?.affected?.all}`);
  },
  // A dry run plans the selection and reports `affected`.
  "dry-run"() {
    const dir = setup("dry-run");
    write(dir, { "docs/plain.spec.json": spec("plain", { description: "edited" }) });
    const r = spawnSync(process.execPath, [CLI, "--changed", "main", "--dry-run", "-c", "config.json"], {
      cwd: dir,
      encoding: "utf8",
      env: isolated(),
    });
    check(r.status === 0, `dry-run: exited ${r.status}: ${r.stderr}`);
    let plan = null;
    try {
      plan = JSON.parse(r.stdout);
    } catch {
      check(false, `dry-run: stdout isn't JSON: ${r.stdout}`);
    }
    check(same(ids(plan), ["plain", "docs/secret.md"]), `dry-run: planned ${ids(plan)}`);
    check(plan?.affected?.specs === 2 && plan?.affected?.runSpecs === 7, `dry-run: affected is ${JSON.stringify(plan?.affected)}`);
  },
  // A spec whose page cites nothing runs on every change, even one that
  // doesn't touch it. It's listed, marked by whether this change touched it,
  // and named in a warning with the fix.
  uncited() {
    const dir = setup("uncited");
    write(dir, { "docs/loose.spec.json": spec("loose") });
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "-q", "-m", "add loose"], { cwd: dir });
    execFileSync("git", ["branch", "-q", "-f", "main"], { cwd: dir });
    write(dir, { "README.md": "edited\n" });
    const r = cli(dir, ["--changed", "main"]);
    check(r.status === 0, `uncited: exited ${r.status}: ${r.out}`);
    check(same(ids(r.results), ["loose", "docs/secret.md"]), `uncited: ran ${ids(r.results)}`);
    const uncited = (r.results?.affected?.uncited ?? []).map((u) => [u.specId, u.page, u.changed]);
    check(JSON.stringify(uncited) === JSON.stringify([["loose", "docs/loose.spec.json", false]]), `uncited: listed ${JSON.stringify(uncited)}`);
    check(
      /1 spec runs commands or reaches your app from a page that cites no source code, so `changed` runs it on every change: docs\/loose\.spec\.json\. Cite the code each one exercises, for example with `manni cite add <page>:<line> <file>:<lines>`, so `changed` can skip it when that code didn't change\./.test(r.out),
      `uncited: no warning: ${r.out}`
    );
  },
};

const name = process.argv[2];
if (!cases[name]) {
  console.error(`Unknown case ${name}. Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(1);
}
cases[name]();
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${name}: ok`);
