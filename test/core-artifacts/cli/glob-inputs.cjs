// Glob inputs and `ignore` permutations (ADR 01277), run by glob-inputs.spec.json
// in this directory.
//
//   node test/core-artifacts/cli/glob-inputs.cjs <case>
//
// Each case sets up .tmp/fixture-glob/<case>/, outside test/core-artifacts/ so
// its files never run as fixtures themselves, runs the real CLI there, and
// checks the exit code, stderr, and which specs ran. Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const CLI = path.join(ROOT, "bin", "doc-detective.js");
const SPECS = [
  "docs/a.spec.json",
  "docs/b.spec.json",
  "docs/sub/c.spec.json",
  "docs/drafts/d.spec.json",
  "docs/x.draft.spec.json",
  "docs/node_modules/pkg/n.spec.json",
  "setup/s.spec.json",
  "teardown/t.spec.json",
];

function setup(name, config) {
  const dir = path.join(ROOT, ".tmp", "fixture-glob", name);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const file of SPECS) {
    const specId = path.basename(file, ".spec.json");
    fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), JSON.stringify({ specId, tests: [{ steps: [{ runShell: "echo ok" }] }] }));
  }
  const configFile = path.join(dir, "conf", "config.json");
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify({ telemetry: { send: false }, autoUpdate: false, ...config }));
  return dir;
}

// No shell, so patterns reach the CLI unexpanded, as a quoted argument would.
function cli(dir, args) {
  const r = spawnSync(
    process.execPath,
    [CLI, ...args, "-c", path.join("conf", "config.json"), "--output-dir", "out", "-o", "results.json"],
    { cwd: dir, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } }
  );
  let ran = null;
  try {
    ran = JSON.parse(fs.readFileSync(path.join(dir, "results.json"), "utf8")).specs.map((s) => s.specId).sort();
  } catch {
    // No results file: the case's status check reports it.
  }
  return { status: r.status, stderr: r.stderr, ran };
}

const problems = [];
const expectRun = (name, config, args, expected) => {
  const dir = setup(name, config);
  const r = cli(dir, args);
  if (r.status !== 0) problems.push(`exited ${r.status}: ${r.stderr}`);
  if (JSON.stringify(r.ran) !== JSON.stringify([...expected].sort())) {
    problems.push(`ran ${JSON.stringify(r.ran)}, expected ${JSON.stringify([...expected].sort())}`);
  }
  return { dir, ...r };
};

// Config paths resolve against conf/, so config patterns start with `../`.
const cases = {
  // A pattern expands to its matches, leaving out node_modules.
  "glob-input"() {
    expectRun("glob-input", { input: "../docs/**/*.spec.json" }, [], ["a", "b", "c", "d", "x.draft"]);
  },
  // The same pattern as a positional input, resolved against the working directory.
  "glob-positional"() {
    expectRun("glob-positional", {}, ["run", "docs/*.spec.json"], ["a", "b", "x.draft"]);
  },
  // Patterns in beforeAll and afterAll run in their phases.
  "glob-before-after"() {
    expectRun(
      "glob-before-after",
      { beforeAll: "../setup/*.spec.json", input: "../docs/a.spec.json", afterAll: ["../teardown/*"] },
      [],
      ["s", "a", "t"]
    );
  },
  // `ignore` leaves out a listed file, a folder, and a pattern's matches.
  "ignore-config"() {
    expectRun(
      "ignore-config",
      { input: ["../docs", "../docs/b.spec.json"], ignore: ["../docs/b.spec.json", "../docs/drafts/**", "../**/*.draft.spec.json"] },
      [],
      ["a", "c"]
    );
  },
  // `ignore` applies to beforeAll and afterAll.
  "ignore-before-after"() {
    expectRun(
      "ignore-before-after",
      { beforeAll: "../setup", input: "../docs/a.spec.json", afterAll: "../teardown", ignore: ["../setup/**"] },
      [],
      ["a", "t"]
    );
  },
  // `--ignore` replaces config `ignore` and resolves against the working directory.
  "ignore-flag"() {
    expectRun(
      "ignore-flag",
      { input: "../docs", ignore: ["../docs/sub/**"] },
      ["--ignore", "docs/drafts/**,**/*.draft.spec.json"],
      ["a", "b", "c"]
    );
  },
  // With `relativePathBase: "cwd"`, config patterns resolve against the working directory.
  "ignore-cwd-base"() {
    expectRun(
      "ignore-cwd-base",
      { relativePathBase: "cwd", input: "docs/*.spec.json", ignore: ["docs/b.spec.json"] },
      [],
      ["a", "x.draft"]
    );
  },
  // A pattern with no matches warns, and the other inputs still run.
  "no-match"() {
    const r = expectRun("no-match", { input: ["../nope/**/*.md", "../docs/a.spec.json"] }, [], ["a"]);
    const pattern = path.join(r.dir, "nope/**/*.md");
    if (!r.stderr.includes(`Warning: Skipped: no files match \`${pattern}\`.`)) {
      problems.push(`stderr lacks the no-match warning for ${pattern}: ${r.stderr}`);
    }
  },
  // `--ignore` is a list given once.
  "ignore-repeated"() {
    const r = cli(setup("ignore-repeated", {}), ["--ignore", "a", "--ignore", "b"]);
    if (r.status !== 2) problems.push(`repeated --ignore exited ${r.status}`);
    const line = "error: option '--ignore <patterns>' argument 'b' is invalid. Give it once, as a comma-separated list: a,b.";
    if (!r.stderr.includes(line)) problems.push(`repeated --ignore stderr: ${r.stderr}`);
  },
};

const name = process.argv[2];
if (!cases[name]) {
  console.error(`Couldn't find case \`${name}\`. Use one of: ${Object.keys(cases).join(", ")}.`);
  process.exit(1);
}
cases[name]();
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${name}: ok`);
