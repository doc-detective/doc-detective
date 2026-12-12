// `doc-detective inspect <url>` through the real CLI (ADR 01288), run by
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
// `inspect --input` (ADR 01284): no URL, so Chrome opens blank and the test's own goTo navigates.
const inspect = (...flags) => {
  const run = spawnSync(process.execPath, [bin, "inspect", ...flags], { input: "\n", encoding: "utf8", timeout: 300000, cwd: dir });
  console.log(run.stdout, run.stderr);
  return run;
};
const HOME = { testId: "home", description: "The test page", steps: [{ goTo: "http://localhost:8092/" }, { find: "Common HTML Elements" }] };
const OTHER = { testId: "other", steps: [{ goTo: "http://localhost:8092/find-click.html" }] };
const writeSpec = (file, text) => (fs.writeFileSync(path.join(dir, file), text), path.join(dir, file));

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
  // --input on JSON with --yes: the test runs to the end, nothing new is recorded, and the
  // whole spec is saved back over the input.
  inputJson() {
    const input = writeSpec("shop.spec.json", JSON.stringify({ specId: "shop", tests: [HOME] }, null, 2));
    const run = inspect("--input", input, "-y");
    check(run.status === 0, `exit code 0 (got ${run.status})`);
    const saved = JSON.parse(fs.readFileSync(input, "utf8"));
    check(saved.specId === "shop" && saved.tests[0].description === "The test page", "spec fields kept");
    check(saved.tests[0].steps.length === 2, "the test's steps kept");
    check(run.stdout.includes(`Saved 2 steps to \`${input}\`, 0 of them new.`), "save line counts new steps");
  },
  // --input on YAML with --test and --output: the input stays as it was, and --json reports `added`.
  inputYaml() {
    const yaml = `# Two tests\ntests:\n  - testId: home\n    steps:\n      - goTo: http://localhost:8092/\n      - find: Common HTML Elements\n  - testId: other\n    steps:\n      - goTo: http://localhost:8092/find-click.html\n`;
    const input = writeSpec("shop.spec.yaml", yaml);
    const out = path.join(dir, "out.spec.json");
    const run = inspect("--input", input, "--test", "home", "-o", out, "-y", "--json");
    check(run.status === 0, `exit code 0 (got ${run.status})`);
    check(fs.readFileSync(input, "utf8") === yaml, "the input is untouched");
    const result = JSON.parse(run.stdout.trim().split("\n").at(-1));
    check(result.output === out && result.steps === 3 && result.added === 0, "--json names the output, its steps, and `added`");
    check(JSON.parse(fs.readFileSync(out, "utf8")).tests[1].testId === "other", "the other test is saved too");
  },
  // Several tests, no --test, and no TTY: a usage error before anything starts.
  inputSeveral() {
    const input = writeSpec("shop.spec.json", JSON.stringify({ tests: [HOME, OTHER] }));
    const run = inspect("--input", input, "-y");
    check(run.status === 2, `exit code 2 (got ${run.status})`);
    check(run.stderr.includes(`Couldn't choose a test: \`${input}\` has 2. Pick one with \`--test\`: \`home\`, \`other\`.`), "says how to pick one");
  },
  // A step that fails ends with exit 1, and nothing is saved.
  inputFail() {
    const text = JSON.stringify({ tests: [{ testId: "home", steps: [HOME.steps[0], { find: { elementText: "Nothing has this text", timeout: 2000 } }] }] });
    const input = writeSpec("shop.spec.json", text);
    const run = inspect("--input", input, "-y");
    check(run.status === 1, `exit code 1 (got ${run.status})`);
    check(/Couldn't run step 2 of `home`\. .* Nothing was saved\./.test(run.stderr), "names the step and the test");
    check(fs.readFileSync(input, "utf8") === text, "the file is untouched");
  },
};

if (!cases[name]) {
  console.error(`Unknown case '${name}'. Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(1);
}
cases[name]();
process.exit(failed ? 1 : 0);
