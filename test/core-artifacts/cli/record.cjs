// `doc-detective inspect <url>` through the real CLI (ADR 01278), run by
// cli/record.spec.json.
//
//   node test/core-artifacts/cli/record.cjs <case>
//
// Writes under .tmp/rec/<case>/, outside test/core-artifacts/ so the saved
// spec never runs as a fixture itself. Exits 1 on any mismatch. The record
// cases browse the 8092 test server; Enter on stdin stops each recording right
// after the page opens, so the recording holds the page's goTo.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "../../..");
const bin = path.join(root, "bin", "doc-detective.js");
const name = process.argv[2];
const dir = path.join(root, ".tmp", "rec", name || "none");
const output = path.join(dir, "recording.spec.json");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

let failed = false;
const check = (ok, what) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
  if (!ok) failed = true;
};
const record = (...flags) => {
  const run = spawnSync(process.execPath, [bin, "inspect", "http://localhost:8092/", "-o", output, ...flags], {
    input: "\n",
    encoding: "utf8",
    timeout: 300000,
    cwd: dir,
  });
  console.log(run.stdout, run.stderr);
  return run;
};
const steps = () => JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps;

const cases = {
  // --yes saves without the checklist: the spec holds the page's goTo.
  save() {
    const run = record("-y");
    check(run.status === 0, `exit code 0 (got ${run.status})`);
    check(fs.existsSync(output), "spec saved");
    check(steps()[0]?.goTo === "http://localhost:8092/", "first step opens the page");
  },
  // --replay runs the saved spec through the runner and returns its exit code.
  replay() {
    const run = record("-y", "--replay");
    check(run.status === 0, `exit code 0 (got ${run.status})`);
    check(/Specs:\s+1 total, 1 passed, 0 failed/.test(run.stdout), "the saved spec replays and passes");
  },
  // --no-editor keeps the terminal flow: no Recorder window, the plain prompt.
  // (Without a TTY the editor stays off anyway; the flag must still parse.)
  noEditor() {
    const run = record("--no-editor");
    check(run.status === 0, `exit code 0 (got ${run.status})`);
    check(steps()[0]?.goTo === "http://localhost:8092/", "first step opens the page");
    check(/Recording\. Click and type in Chrome, then press Enter here/.test(run.stderr), "terminal prompt");
    check(!/Recorder window/.test(run.stderr), "no Recorder window");
  },
  // An existing file is never overwritten, and no browser starts.
  exists() {
    fs.writeFileSync(output, "keep");
    const run = record("-y");
    check(run.status === 2, `exit code 2 (got ${run.status})`);
    check(fs.readFileSync(output, "utf8") === "keep", "existing file untouched");
    check(/^Couldn.t save the recording: .* already exists./.test(run.stderr), "says why on stderr");
  },
};

if (!cases[name]) {
  console.error(`Unknown case '${name}'. Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(1);
}
cases[name]();
process.exit(failed ? 1 : 0);
