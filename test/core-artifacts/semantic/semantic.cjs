// Semantic match on runShell.stdio (ADR 01312), run by semantic.spec.json in
// this directory.
//
//   node test/core-artifacts/semantic/semantic.cjs <case>
//
// Each case writes a one-step spec to .tmp/fixture-semantic/<case>/, outside
// test/core-artifacts/ so it never runs as a fixture itself. It runs the real
// CLI there with an `integrations.inference` entry (through
// DOC_DETECTIVE_CONFIG), and checks the step's result, its description, its
// `stdioMatches` check, and its outputs in the results file. The decision
// server is the test server's POST /v1/systemone on 8092, whose rule is in
// test/server/index.js. Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

// DD_SEMANTIC_TEST_SERVER points the cases at another test server, for a
// machine where 8092 is taken.
const SERVER = process.env.DD_SEMANTIC_TEST_SERVER || "http://localhost:8092";
const STATEMENT = "Says hello.";

const cases = {
  "entailment-stdout": {
    baseUrl: SERVER,
    runShell: { command: "echo 'It says hello.'", stdio: { semanticMatch: STATEMENT } },
    result: "PASS",
    check: "PASS",
    description: "Returned exit code 0. stdout entails `semanticMatch` (entailment 0.96).",
    outputs: { stdioMatches: true, verdict: "entailment", stream: "stdout" },
  },
  "entailment-stderr": {
    baseUrl: SERVER,
    runShell: { command: "echo 'Nothing here.'; echo 'It says hello.' >&2", stdio: { semanticMatch: STATEMENT } },
    result: "PASS",
    check: "PASS",
    description: "Returned exit code 0. stderr entails `semanticMatch` (entailment 0.96).",
    outputs: { stdioMatches: true, verdict: "entailment", stream: "stderr" },
  },
  unreachable: {
    baseUrl: "http://localhost:9",
    runShell: { command: "echo 'It says hello.'", stdio: { semanticMatch: STATEMENT } },
    result: "PASS",
    check: "SKIPPED",
    description:
      "Returned exit code 0. Skipped: couldn't run the decision model, because the decision server at `http://localhost:9/` didn't answer.",
    outputs: { stdioMatches: false, skipped: "the decision server at `http://localhost:9/` didn't answer" },
  },
  literal: {
    baseUrl: SERVER,
    runShell: { command: "echo hello-world", stdio: "hello-world" },
    result: "PASS",
    check: "PASS",
    description: "Returned exit code 0. Found expected output (hello-world) in stdio.",
    outputs: { stdioMatches: true },
  },
  regex: {
    baseUrl: SERVER,
    runShell: { command: "echo hello-world", stdio: "/^hello-w.*d$/" },
    result: "PASS",
    check: "PASS",
    description: "Returned exit code 0. Found expected output (/^hello-w.*d$/) in stdio.",
    outputs: { stdioMatches: true },
  },
};

const name = process.argv[2];
const c = cases[name];
if (!c) {
  console.error(`Unknown case "${name}". Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(2);
}
const root = path.resolve(__dirname, "../../..");
const dir = path.join(root, ".tmp", "fixture-semantic", name);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "semantic.spec.json"), JSON.stringify({ tests: [{ steps: [{ runShell: c.runShell }] }] }));

const config = {
  telemetry: { send: false },
  autoScreenshot: false,
  autoRecord: false,
  integrations: {
    inference: [{ name: "test-server", provider: "decision", baseUrl: c.baseUrl, models: { decision: "nemotron-3.5-decision-8b" } }],
  },
};
const env = { ...process.env, DOC_DETECTIVE_CONFIG: JSON.stringify(config), DOC_DETECTIVE_SKIP_AUTO_UPDATE: "1" };
const run = spawnSync(process.execPath, [path.join(root, "bin", "doc-detective.js"), "-i", "semantic.spec.json", "-o", "results.json"], {
  cwd: dir,
  env,
  encoding: "utf8",
  // Under the fixture step's 330000 ms, with room for a cold install of the library.
  timeout: 300_000,
});
const fail = (message) => {
  console.error(`Case ${name}: ${message}`);
  console.error(`stderr: ${run.stderr}`);
  process.exit(1);
};
if (run.error) fail(`didn't finish: ${run.error.message}`);
const report = JSON.parse(fs.readFileSync(path.join(dir, "results.json"), "utf8"));
const step = report.specs?.[0]?.tests?.[0]?.contexts?.[0]?.steps?.[0];
if (!step) fail("the results file has no step.");
const check = (step.assertions || []).find((a) => a.statement === "$$outputs.stdioMatches == true");
const got = {
  result: step.result,
  check: check?.result,
  description: step.resultDescription,
  outputs: {
    stdioMatches: step.outputs?.stdioMatches,
    ...(step.outputs?.semanticMatch?.verdict ? { verdict: step.outputs.semanticMatch.verdict, stream: step.outputs.semanticMatch.stream } : {}),
    ...(step.outputs?.semanticMatch?.skipped ? { skipped: step.outputs.semanticMatch.skipped } : {}),
  },
};
let want = { result: c.result, check: c.check, description: c.description, outputs: c.outputs };
// A runner that can't install the library (offline, or npm failing) skips the
// check, and the step passes on its exit code (ADR 01312).
const INSTALL = "`@hawkeyexl/inference` couldn't be installed";
if (c.runShell.stdio?.semanticMatch && step.outputs?.semanticMatch?.skipped === INSTALL) {
  want = {
    result: "PASS",
    check: "SKIPPED",
    description: `Returned exit code 0. Skipped: couldn't run the decision model, because ${INSTALL}.`,
    outputs: { stdioMatches: false, skipped: INSTALL },
  };
  console.log(`Case ${name}: the library couldn't be installed, so the check was skipped.`);
}
if (JSON.stringify(got) !== JSON.stringify(want)) fail(`got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}.`);
console.log(`Case ${name}: ${step.result}, check ${check.result}.`);
