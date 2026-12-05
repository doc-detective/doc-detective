// Toolchain cases that need their own config, PATH, or a precise check
// (ADR 01260), run by toolchains.spec.json and requires-toolchains.spec.json.
//
//   node test/core-artifacts/toolchains/toolchains-nested.cjs <case>
//
// Each case writes its spec to .tmp/toolchains/<case>/, outside
// test/core-artifacts/ so it never runs as a fixture itself, runs the real CLI
// there, and checks the results file. Exits 1 on any mismatch.
//
// DD_TOOLCHAINS_CACHE_DIR sets the cacheDir the cases use. CI points it at a
// folder it caches by the pins file's hash.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "../../..");
const pins = require(path.join(root, "src", "runtime", "toolchainPins.json"));
const cacheDir = process.env.DD_TOOLCHAINS_CACHE_DIR
  ? path.resolve(process.env.DD_TOOLCHAINS_CACHE_DIR)
  : path.join(os.homedir(), ".doc-detective");

const spec = (steps, runOn) => ({ specId: "case", tests: [{ testId: "case", ...(runOn ? { runOn } : {}), steps }] });
const contexts = (report) => report.specs.flatMap((s) => s.tests.flatMap((t) => t.contexts));
const steps = (report) => contexts(report).flatMap((c) => c.steps ?? []);
// One context, on this OS.
const here = (extra = {}) => [{ platforms: [{ win32: "windows", darwin: "mac" }[process.platform] ?? "linux"], ...extra }];

// PATH on which `command` can't be found. On Windows, the folders that hold
// it are dropped. Elsewhere such a folder may be /usr/bin, which also holds
// `tar`, so it's replaced by a folder of links to everything else in it.
function pathWithout(command) {
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const win = process.platform === "win32";
  const exts = win ? ["", ".exe", ".cmd", ".bat"] : [""];
  const dirs = (process.env[key] ?? "").split(path.delimiter).flatMap((dir) => {
    if (!exts.some((ext) => fs.existsSync(path.join(dir, command + ext)))) return [dir];
    if (win) return [];
    const shadow = fs.mkdtempSync(path.join(os.tmpdir(), "dd-path-"));
    for (const name of fs.readdirSync(dir)) {
      if (name !== command) fs.symlinkSync(path.join(dir, name), path.join(shadow, name));
    }
    return [shadow];
  });
  return { [key]: dirs.join(path.delimiter) };
}

// One program per built-in language that has a pinned toolchain. Each prints
// `hello <language>`.
const programs = {
  python: 'print("hello python")\n',
  php: '<?php echo "hello php\\n";\n',
  go: 'package main\n\nimport "fmt"\n\nfunc main() { fmt.Println("hello go") }\n',
  java: 'class Main { public static void main(String[] a) { System.out.println("hello java"); } }\n',
  kotlin: 'fun main() { println("hello kotlin") }\n',
  csharp: 'System.Console.WriteLine("hello csharp");\n',
  powershell: 'Write-Output "hello powershell"\n',
  ruby: 'puts "hello ruby"\n',
  rust: 'fn main() { println!("hello rust"); }\n',
  c: '#include <stdio.h>\nint main(void) { puts("hello c"); return 0; }\n',
  cpp: '#include <iostream>\nint main() { std::cout << "hello cpp" << std::endl; return 0; }\n',
};

const ranAndPrinted = (expected) => (report, check) => {
  const [step] = steps(report);
  check(step?.result === "PASS", `the step passed (${step?.resultDescription})`);
  check(String(step?.outputs?.stdio?.stdout).includes(expected), `stdout has "${expected}" (${step?.outputs?.stdio?.stdout})`);
};

const cases = {
  ...Object.fromEntries(
    Object.entries(programs).map(([language, code]) => [
      `managed-${language}`,
      {
        config: { codeToolchains: "managed" },
        spec: spec([{ runCode: { language, code, stdio: `hello ${language}`, timeout: 600000 } }]),
        check: ranAndPrinted(`hello ${language}`),
      },
    ])
  ),
  "mise-tools": {
    // A language no pin covers, from a `codeLanguages` entry's mise `tools`.
    config: { codeLanguages: { deno: { file: "main.ts", run: "deno run {file}", tools: ["deno@2"] } } },
    spec: spec([{ runCode: { language: "deno", code: 'const who: string = "deno";\nconsole.log(`hello ${who}`);\n', stdio: "hello deno", timeout: 600000 } }]),
    check: ranAndPrinted("hello deno"),
  },
  "installed-missing": {
    status: 1,
    config: { codeToolchains: "installed" },
    env: pathWithout("go"),
    spec: spec([{ runCode: { language: "go", code: programs.go } }]),
    check: (report, check) => {
      const [step] = steps(report);
      check(step?.result === "FAIL", "a missing tool fails under `installed`");
      check(
        step?.resultDescription ===
          "Couldn't find `go`, which `go` code needs. Install Go and add it to your PATH, or set `codeToolchains` to `auto` to let Doc Detective download it.",
        `the description names the fix (${step?.resultDescription})`
      );
    },
  },
  "path-unchanged": {
    // A later step without `requires` sees the PATH the run started with.
    config: { codeToolchains: "managed" },
    spec: spec([
      { runCode: { language: "go", code: programs.go, stdio: "hello go", timeout: 600000 } },
      { runShell: { command: "node -e \"console.log(process.env.PATH || process.env.Path)\"" } },
    ]),
    check: (report, check) => {
      const [code, shell] = steps(report);
      check(code?.result === "PASS", `the go step passed (${code?.resultDescription})`);
      const seen = String(shell?.outputs?.stdio?.stdout).toLowerCase().replace(/\\/g, "/");
      const tools = path.join(cacheDir, "tools").toLowerCase().replace(/\\/g, "/");
      check(shell?.result === "PASS" && seen.length > 0, "the shell step printed PATH");
      check(!seen.includes(tools), `PATH holds no toolchain folder (${tools})`);
    },
  },
  ...Object.fromEntries(
    ["managed", "auto"].map((mode) => [
      `requires-go-${mode}`,
      {
        config: { codeToolchains: mode },
        env: pathWithout("go"),
        spec: spec([{ runShell: { command: "go version", timeout: 600000 } }], here({ requires: ["go"] })),
        check: (report, check) => {
          const [context] = contexts(report);
          check(context?.result === "PASS", `the context ran (${context?.result}: ${context?.resultDescription ?? ""})`);
          const stdout = String(steps(report)[0]?.outputs?.stdio?.stdout);
          check(stdout.includes(`go${pins.go.version}`), `the pinned Go ${pins.go.version} ran (${stdout})`);
        },
      },
    ])
  ),
  "requires-unknown": {
    // Every spec skipped, so the run exits 2 (ADR 01146).
    status: 2,
    config: { codeToolchains: "managed" },
    spec: spec([{ runShell: { command: "echo never" } }], here({ requires: ["dd-no-such-command"] })),
    check: (report, check) => {
      const [context] = contexts(report);
      check(context?.result === "SKIPPED", `a command no pin ships still skips (${context?.result})`);
      check(steps(report).length === 0, "no step ran");
    },
  },
  "requires-installed": {
    // `installed` never downloads for `requires`.
    status: 2,
    config: { codeToolchains: "installed" },
    env: pathWithout("go"),
    spec: spec([{ runShell: { command: "go version" } }], here({ requires: ["go"] })),
    check: (report, check) => {
      const [context] = contexts(report);
      check(context?.result === "SKIPPED", `the context skipped (${context?.result})`);
    },
  },
};

const name = process.argv[2];
const c = cases[name];
if (!c) {
  console.error(`Unknown case "${name}". Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(2);
}
const dir = path.join(root, ".tmp", "toolchains", name);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "case.spec.json"), JSON.stringify(c.spec, null, 2));
const env = {
  ...process.env,
  ...c.env,
  DOC_DETECTIVE_CONFIG: JSON.stringify({ telemetry: { send: false }, autoUpdate: false, cacheDir, ...c.config }),
  DOC_DETECTIVE_SKIP_AUTO_UPDATE: "1",
};
delete env.DOC_DETECTIVE;
delete env.DOC_DETECTIVE_CACHE_DIR;
const run = spawnSync(
  process.execPath,
  [path.join(root, "bin", "doc-detective.js"), "-i", "case.spec.json", "-o", "results.json"],
  { cwd: dir, env, encoding: "utf8", timeout: 1_800_000 }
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
