// runCode cases that need their own config or a precise check (ADR 01259),
// run by process/runCode-custom.spec.json and process/runCode-guards.spec.json.
//
//   node test/core-artifacts/process/runcode-nested.cjs <case>
//
// Each case writes its input to .tmp/runcode/<case>/, outside
// test/core-artifacts/ so it never runs as a fixture itself, runs the real CLI
// there, and checks the results file. Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const spec = (steps) => ({ specId: "case", tests: [{ testId: "case", steps }] });
const steps = (report) =>
  report.specs.flatMap((s) => s.tests.flatMap((t) => t.contexts.flatMap((c) => c.steps ?? [])));

// Code that doesn't compile, per compiled language.
const broken = {
  go: "package main\n\nfunc main() { undefinedName() }\n",
  java: "class Main { public static void main(String[] a) { undefinedName(); } }\n",
  csharp: "undefinedName();\n",
  rust: "fn main() { undefined_name(); }\n",
  kotlin: "fun main() { undefinedName() }\n",
  c: "int main(void) { return undefined_name; }\n",
  cpp: "int main() { return undefined_name; }\n",
};

const cases = {
  "custom-language": {
    config: { codeLanguages: { shout: { file: "main.cjs", run: "node {file}" } } },
    spec: spec([{ runCode: { language: "shout", code: "console.log(process.argv[2].toUpperCase())", args: ["hi"], stdio: "HI" } }]),
    check: (report, check) => check(steps(report)[0]?.result === "PASS", "the codeLanguages language ran"),
  },
  "replaced-built-in": {
    config: { codeLanguages: { javascript: { run: "node {file} replaced" } } },
    spec: spec([{ runCode: { language: "js", code: "console.log(process.argv[2])", stdio: "replaced" } }]),
    check: (report, check) => check(steps(report)[0]?.result === "PASS", "the short name reached the replaced built-in"),
  },
  "custom-compile": {
    config: { codeLanguages: { copied: { file: "a.js", compile: "cp {file} {dir}/b.js", run: "node {dir}/b.js" } } },
    spec: spec([{ runCode: { language: "copied", code: "console.log('ran the copy')", stdio: "ran the copy" } }]),
    check: (report, check) => {
      const [step] = steps(report);
      check(step?.result === "PASS", "the compiled copy ran");
      check(step?.outputs?.compiled === true, "outputs.compiled is true");
      check(step?.assertions?.[0]?.statement === "$$outputs.compiled == true", "the compile assertion comes first");
    },
  },
  "compile-errors": {
    status: 1,
    spec: spec(Object.entries(broken).map(([language, code]) => ({ runCode: { language, code, exitCodes: [1], timeout: 180000 }, onFail: [{ continue: true }] }))),
    check: (report, check) => {
      for (const [i, language] of Object.keys(broken).entries()) {
        const step = steps(report)[i];
        check(step?.result === "FAIL", `${language}: a compile error fails despite exitCodes [1]`);
        check(step?.outputs?.compiled === false, `${language}: outputs.compiled is false`);
        check(
          String(step?.resultDescription).startsWith(`Couldn't compile the \`${language}\` code.`),
          `${language}: the description names the compile (${step?.resultDescription})`
        );
      }
    },
  },
  "unknown-language": {
    status: 1,
    spec: spec([{ runCode: { language: "kotln", code: "x" } }]),
    check: (report, check) => {
      const [step] = steps(report);
      check(step?.result === "FAIL", "an unknown language fails");
      check(/^Couldn't run `kotln` code\. Use a built-in language/.test(step?.resultDescription), `the description lists the languages (${step?.resultDescription})`);
    },
  },
  "detected-unrun": {
    // A Go fence that would fail if it ran, next to a bash fence that runs.
    file: "case.md",
    markdown: "# Samples\n\n```go\nthis is not go\n```\n\n```bash\necho ok\n```\n",
    args: ["--allow-unsafe"],
    check: (report, check) => {
      const languages = steps(report).filter((s) => s.runCode).map((s) => s.runCode.language);
      check(JSON.stringify(languages) === '["bash"]', `only the bash fence ran (${JSON.stringify(languages)})`);
    },
  },
};

const name = process.argv[2];
const c = cases[name];
if (!c) {
  console.error(`Unknown case "${name}". Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(2);
}
const root = path.resolve(__dirname, "../../..");
const dir = path.join(root, ".tmp", "runcode", name);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const input = c.file ?? "case.spec.json";
fs.writeFileSync(path.join(dir, input), c.markdown ?? JSON.stringify(c.spec, null, 2));
const env = {
  ...process.env,
  DOC_DETECTIVE_CONFIG: JSON.stringify({ telemetry: { send: false }, autoUpdate: false, ...c.config }),
  DOC_DETECTIVE_SKIP_AUTO_UPDATE: "1",
};
delete env.DOC_DETECTIVE;
const run = spawnSync(
  process.execPath,
  [path.join(root, "bin", "doc-detective.js"), "-i", input, "-o", "results.json", ...(c.args ?? [])],
  { cwd: dir, env, encoding: "utf8", timeout: 900_000 }
);
const failures = [];
const check = (ok, what) => {
  if (!ok) failures.push(what);
};
if (run.error) failures.push(`the run finished (${run.error.message})`);
check(run.status === (c.status ?? 0), `the run exited ${c.status ?? 0} (got ${run.status})`);
let report;
try {
  report = JSON.parse(fs.readFileSync(path.join(dir, "results.json"), "utf8"));
} catch (error) {
  failures.push(`results.json is readable (${error.message})`);
}
if (report) c.check(report, check);
if (failures.length > 0) {
  console.error(`Case ${name} failed:\n- ${failures.join("\n- ")}`);
  console.error(`stderr: ${String(run.stderr).slice(-3000)}`);
  process.exit(1);
}
console.log(`Case ${name}: passed.`);
