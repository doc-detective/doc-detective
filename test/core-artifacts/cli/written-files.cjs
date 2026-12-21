// `files` in the results (ADR 01307), run by written-files.spec.json in this
// directory.
//
//   node test/core-artifacts/cli/written-files.cjs <case>
//
// Each case runs the real CLI in .tmp/fixture-files/<case>/ and checks that
// `files` names exactly the files the run wrote, as absolute paths that exist.
// Exits 1 on any mismatch.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const CLI = path.join(ROOT, "bin", "doc-detective.js");

const name = process.argv[2];
const dir = path.join(ROOT, ".tmp", "fixture-files", name);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "pass.spec.json"), JSON.stringify({ tests: [{ steps: [{ runShell: "echo ok" }] }] }));

const cli = (args) =>
  spawnSync(process.execPath, [CLI, "-i", "pass.spec.json", ...args], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", DOC_DETECTIVE_CONFIG: JSON.stringify({ telemetry: { send: false }, autoUpdate: false }) },
  });
const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
const at = (...parts) => path.join(dir, ...parts);

const cases = {
  // The default reporters, with --output.
  "run-folder": () => {
    cli(["-o", "r.json"]);
    const { files, runDir } = read("r.json");
    return [files, { runDir, runResults: path.join(runDir, "testResults.json"), runReport: path.join(runDir, "testResults.html"), runSummary: path.join(runDir, "testResults.md"), output: at("r.json") }];
  },
  // Every standalone reporter. --output replaces `json`.
  standalone: () => {
    cli(["-r", "html,junit,markdown,cucumber", "--no-auto-screenshot", "--no-auto-record", "--output-dir", "out", "-o", "r.json"]);
    const { files, runId } = read("r.json");
    return [files, { output: at("r.json"), html: at("out", `testResults-${runId}.html`), junit: at("out", "junit.xml"), markdown: at("out", "doc-detective-summary.md"), cucumber: at("out", "cucumber.json") }];
  },
  // The `json` reporter, without --output: --json stdout carries `files`.
  "json-stdout": () => {
    const r = cli(["-r", "json", "--no-auto-screenshot", "--no-auto-record", "--json", "-l", "silent"]);
    const { files, runId } = JSON.parse(r.stdout);
    return [files, { json: at(`testResults-${runId}.json`) }];
  },
  // The run folder off: only --output.
  "output-only": () => {
    cli(["-r", "terminal", "--no-auto-screenshot", "--no-auto-record", "-o", "r.json"]);
    return [read("r.json").files, { output: at("r.json") }];
  },
};

const [actual, expected] = cases[name]();
assert.deepStrictEqual(actual, expected);
for (const file of Object.values(expected)) assert.ok(fs.existsSync(file), `missing on disk: ${file}`);
console.log(`${name}: files names ${Object.keys(expected).join(", ")}.`);
