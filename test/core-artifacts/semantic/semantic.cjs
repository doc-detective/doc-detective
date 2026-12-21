// Semantic match on runShell.stdio (ADR 01312) and on httpRequest responses
// (ADR 01313), run by semantic.spec.json in this directory.
//
//   node test/core-artifacts/semantic/semantic.cjs <case>
//
// Each case writes a one-step spec to .tmp/fixture-semantic/<case>/, outside
// test/core-artifacts/ so it never runs as a fixture itself. It runs the real
// CLI there with an `integrations.inference` entry (through
// DOC_DETECTIVE_CONFIG), and checks the step's result, its description, its
// `stdioMatches` or `semanticMatches` check, and its outputs in the results
// file. The decision server is the test server's POST /v1/systemone on 8092,
// whose rule is in test/server/index.js. httpRequest cases call the echo API
// (/api/*), which returns the request body. Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

// DD_SEMANTIC_TEST_SERVER points the cases at another test server, for a
// machine where 8092 is taken.
const SERVER = process.env.DD_SEMANTIC_TEST_SERVER || "http://localhost:8092";
const STATEMENT = "Says hello.";
// The echo API returns the request body as the response.
const ask = (body, semanticMatch) => ({
  httpRequest: { url: `${SERVER}/api/ask`, method: "post", request: { body }, response: { semanticMatch } },
});
// A mocked operation, so the response comes from its example, not the network.
const OPENAPI = {
  openapi: "3.0.0",
  info: { title: "Ask", version: "1.0.0" },
  servers: [{ url: SERVER }],
  paths: {
    "/ask": {
      post: {
        operationId: "ask",
        responses: {
          200: {
            description: "An answer.",
            content: { "application/json": { schema: { type: "object" }, example: { answer: "It says hello." } } },
          },
        },
      },
    },
  },
};

const cases = {
  "entailment-stdout": {
    baseUrl: SERVER,
    step: { runShell: { command: "echo 'It says hello.'", stdio: { semanticMatch: STATEMENT } } },
    result: "PASS",
    check: "PASS",
    description: "Returned exit code 0. stdout entails `semanticMatch` (entailment 0.96).",
    outputs: { stdioMatches: true, verdict: "entailment", stream: "stdout" },
  },
  "entailment-stderr": {
    baseUrl: SERVER,
    step: { runShell: { command: "echo 'Nothing here.'; echo 'It says hello.' >&2", stdio: { semanticMatch: STATEMENT } } },
    result: "PASS",
    check: "PASS",
    description: "Returned exit code 0. stderr entails `semanticMatch` (entailment 0.96).",
    outputs: { stdioMatches: true, verdict: "entailment", stream: "stderr" },
  },
  unreachable: {
    baseUrl: "http://localhost:9",
    step: { runShell: { command: "echo 'It says hello.'", stdio: { semanticMatch: STATEMENT } } },
    result: "PASS",
    check: "SKIPPED",
    description:
      "Returned exit code 0. Skipped: couldn't run the decision model, because the decision server at `http://localhost:9/` didn't answer.",
    outputs: { stdioMatches: false, skipped: "the decision server at `http://localhost:9/` didn't answer" },
  },
  literal: {
    baseUrl: SERVER,
    step: { runShell: { command: "echo hello-world", stdio: "hello-world" } },
    result: "PASS",
    check: "PASS",
    description: "Returned exit code 0. Found expected output (hello-world) in stdio.",
    outputs: { stdioMatches: true },
  },
  regex: {
    baseUrl: SERVER,
    step: { runShell: { command: "echo hello-world", stdio: "/^hello-w.*d$/" } },
    result: "PASS",
    check: "PASS",
    description: "Returned exit code 0. Found expected output (/^hello-w.*d$/) in stdio.",
    outputs: { stdioMatches: true },
  },
  "http-body": {
    baseUrl: SERVER,
    step: ask({ answer: "It says hello." }, STATEMENT),
    result: "PASS",
    check: "PASS",
    description: "Returned 200. The response body entails `semanticMatch` (entailment 0.96).",
    outputs: { semanticMatches: true, verdict: "entailment", stream: "body" },
  },
  "http-field": {
    baseUrl: SERVER,
    step: ask({ answer: "It says hello.", status: "ok" }, { answer: STATEMENT }),
    result: "PASS",
    check: "PASS",
    description: "Returned 200. `answer` entails `semanticMatch` (entailment 0.96).",
    outputs: { semanticMatches: true, fields: { answer: "entailment" } },
  },
  "http-nested": {
    baseUrl: SERVER,
    step: ask({ sources: [{ title: "It says hello." }] }, { "sources[0].title": STATEMENT }),
    result: "PASS",
    check: "PASS",
    description: "Returned 200. `sources[0].title` entails `semanticMatch` (entailment 0.96).",
    outputs: { semanticMatches: true, fields: { "sources[0].title": "entailment" } },
  },
  "http-unreachable": {
    baseUrl: "http://localhost:9",
    step: ask({ answer: "It says hello." }, { answer: STATEMENT }),
    result: "PASS",
    check: "SKIPPED",
    description:
      "Returned 200. Skipped: couldn't run the decision model, because the decision server at `http://localhost:9/` didn't answer.",
    outputs: { semanticMatches: false, fields: { answer: "the decision server at `http://localhost:9/` didn't answer" } },
  },
  "http-mock": {
    baseUrl: SERVER,
    files: { "ask.openapi.json": OPENAPI },
    step: {
      httpRequest: {
        openApi: { descriptionPath: "./ask.openapi.json", operationId: "ask", mockResponse: true },
        response: { semanticMatch: { answer: STATEMENT } },
      },
    },
    result: "PASS",
    check: "PASS",
    description: "Returned 200. `answer` entails `semanticMatch` (entailment 0.96). Response data matched the OpenAPI schema.",
    // The schema check still runs when the semantic check is skipped.
    installSkipTail: " Response data matched the OpenAPI schema.",
    outputs: { semanticMatches: true, fields: { answer: "entailment" } },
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
fs.writeFileSync(path.join(dir, "semantic.spec.json"), JSON.stringify({ tests: [{ steps: [c.step] }] }));
for (const [file, content] of Object.entries(c.files ?? {})) fs.writeFileSync(path.join(dir, file), JSON.stringify(content));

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
const isHttp = Boolean(c.step.httpRequest);
const matchKey = isHttp ? "semanticMatches" : "stdioMatches";
const check = (step.assertions || []).find((a) => a.statement === `$$outputs.${matchKey} == true`);
const semantic = step.outputs?.semanticMatch;
// The string form's result, or the object form's map, summarized.
const fieldForm = isHttp && semantic && !("verdict" in semantic) && !("skipped" in semantic) && !("failed" in semantic);
const summary = (r) => (r?.verdict ? { verdict: r.verdict, stream: r.stream } : r?.skipped ? { skipped: r.skipped } : {});
const got = {
  result: step.result,
  check: check?.result,
  description: step.resultDescription,
  outputs: {
    [matchKey]: step.outputs?.[matchKey],
    ...(fieldForm
      ? { fields: Object.fromEntries(Object.entries(semantic).map(([k, r]) => [k, r.verdict ?? r.skipped ?? r.failed])) }
      : summary(semantic)),
  },
};
let want = { result: c.result, check: c.check, description: c.description, outputs: c.outputs };
// A runner that can't install the library (offline, or npm failing) skips the
// check, and the step passes on its exit or status code (ADR 01312).
const INSTALL = "`@hawkeyexl/inference` couldn't be installed";
const results = fieldForm ? Object.values(semantic) : [semantic];
if (semantic && results.every((r) => r?.skipped === INSTALL)) {
  want = {
    result: "PASS",
    check: "SKIPPED",
    description: `${isHttp ? "Returned 200." : "Returned exit code 0."} Skipped: couldn't run the decision model, because ${INSTALL}.${c.installSkipTail ?? ""}`,
    outputs: {
      [matchKey]: false,
      ...(fieldForm ? { fields: Object.fromEntries(Object.keys(semantic).map((k) => [k, INSTALL])) } : { skipped: INSTALL }),
    },
  };
  console.log(`Case ${name}: the library couldn't be installed, so the check was skipped.`);
}
if (JSON.stringify(got) !== JSON.stringify(want)) fail(`got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}.`);
console.log(`Case ${name}: ${step.result}, check ${check.result}.`);
