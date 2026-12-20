// Jupyter notebook permutations (ADR 01313), run by jupyter.spec.json.
//
//   node test/core-artifacts/jupyter/run-notebook.cjs <case>
//
// Each case copies one notebook to .tmp/fixture-jupyter/<case>/ (the `.json`
// copies keep their notebooks out of the group's own run), runs the real CLI on
// it, and checks the test's result and each step's. Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const allPassed = (json, cells) => {
  const notPassed = steps(json).filter((s) => s.result !== "PASS");
  if (notPassed.length) return `steps didn't pass: ${JSON.stringify(notPassed.map((s) => s.resultDescription))}`;
  if (steps(json).filter((s) => s.runCode).length !== cells) return `expected ${cells} code cells to run.`;
};
const steps = (json) => json.specs.flatMap((s) => s.tests.flatMap((t) => t.contexts.flatMap((c) => c.steps)));

const cases = {
  // Code needs `allowUnsafeSteps`. Without it, every IPython step is SKIPPED,
  // and the safe steps from statements still run.
  "unsafe-off": {
    file: "tour.ipynb",
    results: { tour: "PASS" },
    check: (json) => {
      const ran = steps(json).filter((s) => s.result === "PASS").map((s) => Object.keys(s).find((k) => ["runShell", "wait", "closeSurface"].includes(k)));
      if (JSON.stringify(ran) !== JSON.stringify(["runShell", "runShell", "wait", "closeSurface"])) return `the steps that ran: ${JSON.stringify(ran)}`;
      if (steps(json).some((s) => s.runCode && s.result !== "SKIPPED")) return "a runCode step ran without allowUnsafeSteps.";
    },
  },
  // Every cell runs in one process, IPython if it's installed, else Python:
  // state carries over, saved outputs check, the saved error expects exit
  // code 1, and skipped cells never run.
  pass: {
    file: "tour.ipynb",
    config: { allowUnsafeSteps: true },
    results: { tour: "PASS" },
    stderr: ["has a `text/html` output that runs but isn't checked."],
    check: (json) => allPassed(json, 7),
  },
  // The same notebook on plain Python, with IPython hidden from PATH.
  "pass-plain": {
    file: "tour.ipynb",
    plain: true,
    config: { allowUnsafeSteps: true },
    results: { tour: "PASS" },
    stderr: ["IPython isn't on `PATH`, so the cells run in"],
    check: (json) => allPassed(json, 7),
  },
  // Magics and `!` commands run in IPython.
  "magics-ipython": {
    file: "magics.ipynb",
    config: { allowUnsafeSteps: true },
    results: { magics: "PASS" },
    check: (json) => allPassed(json, 4),
  },
  // On plain Python, the first magic fails its cell and says IPython is needed.
  "magics-plain": {
    file: "magics.ipynb",
    plain: true,
    config: { allowUnsafeSteps: true },
    results: { magics: "FAIL" },
    status: 1,
    check: (json) => {
      const failed = steps(json).filter((s) => s.result === "FAIL");
      if (failed.length !== 1 || failed[0].description !== "Run cell 2 (`cell-2`)." || !/uses IPython syntax/.test(failed[0].resultDescription)) {
        return `failed steps: ${JSON.stringify(failed.map((s) => [s.description, s.resultDescription]))}`;
      }
    },
  },
  // One stale saved output fails at its cell, and the run still closes IPython.
  stale: {
    file: "stale.ipynb",
    config: { allowUnsafeSteps: true },
    results: { stale: "FAIL" },
    status: 1,
    check: (json) => {
      const failed = steps(json).filter((s) => s.result === "FAIL");
      if (failed.length !== 1 || failed[0].description !== "Run cell 3 (`cell-3`).") return `failed steps: ${JSON.stringify(failed.map((s) => s.description))}`;
    },
  },
  // A cell that calls input() stops translation, so the notebook is skipped
  // with the reason, and nothing runs.
  "asks-input": {
    file: "asks-input.ipynb",
    results: {},
    // A run with only invalid specs stops before it starts.
    status: 2,
    stderr: ["Couldn't translate the notebook:", "Cell 1 (`cell-1`) reads input with `input()`"],
  },
};

const name = process.argv[2];
const c = cases[name];
if (!c) {
  console.error(`Unknown case "${name}". Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(2);
}
const root = path.resolve(__dirname, "../../..");
const dir = path.join(root, ".tmp", "fixture-jupyter", name);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const source = fs.existsSync(path.join(__dirname, c.file)) ? c.file : `${c.file}.json`;
fs.copyFileSync(path.join(__dirname, source), path.join(dir, c.file));
const cfg = `${dir}.config.json`;
fs.writeFileSync(cfg, JSON.stringify({ telemetry: { send: false }, logLevel: "info", outputDir: dir, ...c.config }));

// A `plain` case hides every PATH folder that holds an `ipython`.
const key = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH");
const hasIPython = (d) => ["ipython", "ipython.exe"].some((f) => fs.existsSync(path.join(d, f)));
const env = c.plain ? { ...process.env, [key]: process.env[key].split(path.delimiter).filter((d) => !hasIPython(d)).join(path.delimiter) } : process.env;
const results = path.join(dir, "results.json");
const run = spawnSync(
  process.execPath,
  [path.join(root, "bin", "doc-detective.js"), "run", path.join(dir, c.file), "--config", cfg, "--output", results, "--no-env-file"],
  { cwd: dir, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 300_000 }
);
const fail = (message) => {
  console.error(`Case ${name}: ${message}`);
  console.error(`stdout: ${run.stdout}\nstderr: ${run.stderr}`);
  process.exit(1);
};
if (run.error) fail(`didn't finish: ${run.error.message}`);
if (run.status !== (c.status ?? 0)) fail(`exited ${run.status}, expected ${c.status ?? 0}.`);
const json = fs.existsSync(results) ? JSON.parse(fs.readFileSync(results, "utf8")) : { specs: [] };
const actual = Object.fromEntries(json.specs.flatMap((s) => s.tests.map((t) => [t.testId, t.result])));
if (JSON.stringify(actual) !== JSON.stringify(c.results)) {
  fail(`results differ.\nexpected: ${JSON.stringify(c.results)}\nactual:   ${JSON.stringify(actual)}`);
}
const output = run.stdout + run.stderr;
for (const line of c.stderr ?? []) if (!output.includes(line)) fail(`output doesn't include ${JSON.stringify(line)}.`);
const problem = c.check?.(json);
if (problem) fail(problem);
console.log(`Case ${name}: passed.`);
