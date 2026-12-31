// .docx permutations (ADR 01312), run by docx.spec.json.
//
//   node test/core-artifacts/docx/run-docx.cjs <case>
//
// The fixture job's config turns step detection off, so each case copies this
// folder's .docx files to .tmp/fixture-docx/<case>/, writes a config, runs the
// real CLI there, and checks each test's result and its steps. Exits 1 on any
// mismatch.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const actionOf = (step) => ["goTo", "checkLink", "click", "find", "runCode", "runShell"].find((k) => k in step);
const steps = (json) => json.specs.flatMap((s) => s.tests.flatMap((t) => t.contexts[0]?.steps ?? []));

const cases = {
  // Hyperlinks, the UI Control style, dd: content controls, and a code style
  // named for its language. A plain "Code" paragraph adds no step.
  markup: {
    file: "markup.docx",
    config: { allowUnsafeSteps: true },
    results: { "docx-markup": "PASS" },
    check: (json) => {
      const actual = steps(json).map((s) => `${actionOf(s)}@${s.location?.source?.paragraph}:${s.result}`);
      const expected = ["goTo@2:PASS", "checkLink@2:PASS", "click@3:PASS", "find@3:PASS", "find@4:PASS", "click@5:PASS", "find@6:PASS", "runCode@7:PASS"];
      return JSON.stringify(actual) === JSON.stringify(expected) ? undefined : `steps differ.\nexpected: ${JSON.stringify(expected)}\nactual:   ${JSON.stringify(actual)}`;
    },
  },
  // Without allowUnsafeSteps the code step is skipped, and the test still passes.
  "markup-safe": {
    file: "markup.docx",
    config: {},
    results: { "docx-markup": "PASS" },
    check: (json) => (steps(json).find((s) => actionOf(s) === "runCode")?.result === "SKIPPED" ? undefined : "the runCode step wasn't skipped."),
  },
  // Comment statements with curly quotes, the hidden inline style, and an ignore block.
  statements: {
    file: "statements.docx",
    config: {},
    results: { "docx-statements": "PASS" },
    check: (json) => {
      const actual = steps(json).map((s) => `${s.runShell?.command ?? s.runShell}@${s.location?.source?.paragraph}`);
      const expected = ["node -v@2", "node --version@3"];
      return JSON.stringify(actual) === JSON.stringify(expected) ? undefined : `steps differ.\nexpected: ${JSON.stringify(expected)}\nactual:   ${JSON.stringify(actual)}`;
    },
  },
  // A fileTypes list without docx doesn't read Word files, so there's nothing to run.
  "not-listed": {
    file: "statements.docx",
    config: { fileTypes: ["markdown"] },
    status: 2,
    stderr: "No tests detected.",
    results: {},
  },
};

const name = process.argv[2];
const c = cases[name];
if (!c) {
  console.error(`Unknown case "${name}". Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(2);
}
const root = path.resolve(__dirname, "../../..");
const dir = path.join(root, ".tmp", "fixture-docx", name);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
for (const file of fs.readdirSync(__dirname)) {
  if (file.endsWith(".docx")) fs.copyFileSync(path.join(__dirname, file), path.join(dir, file));
}
const cfg = `${dir}.config.json`;
fs.writeFileSync(
  cfg,
  JSON.stringify({
    telemetry: { send: false },
    detectSteps: true,
    autoRecord: false,
    autoScreenshot: false,
    logLevel: "warning",
    outputDir: dir,
    runOn: [{ platforms: ["windows", "mac", "linux"], browsers: [{ name: "firefox", headless: true }] }],
    ...c.config,
  })
);

const results = path.join(dir, "results.json");
const run = spawnSync(
  process.execPath,
  [path.join(root, "bin", "doc-detective.js"), "run", path.join(dir, c.file), "--config", cfg, "--output", results, "--no-env-file"],
  { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 300_000 }
);
const fail = (message) => {
  console.error(`Case ${name}: ${message}`);
  console.error(`stderr: ${run.stderr}`);
  process.exit(1);
};
if (run.error) fail(`didn't finish: ${run.error.message}`);
if (run.status !== (c.status ?? 0)) fail(`exited ${run.status}, expected ${c.status ?? 0}.`);
if (c.stderr && !run.stderr.includes(c.stderr)) fail(`stderr doesn't include ${JSON.stringify(c.stderr)}.`);
const json = fs.existsSync(results) ? JSON.parse(fs.readFileSync(results, "utf8")) : { specs: [] };
const actual = Object.fromEntries((json?.specs ?? []).flatMap((s) => s.tests.map((t) => [t.testId, t.result])));
if (JSON.stringify(actual) !== JSON.stringify(c.results)) {
  fail(`results differ.\nexpected: ${JSON.stringify(c.results)}\nactual:   ${JSON.stringify(actual)}`);
}
const problem = c.check?.(json);
if (problem) fail(problem);
console.log(`Case ${name}: passed.`);
