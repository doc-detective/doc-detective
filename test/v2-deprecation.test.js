// ADR 01320, through the real bin: a v2 spec, config, or inline step still
// runs, and warns once per run on stderr, naming the v3 form.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "chai";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "bin", "doc-detective.js");

const SPEC_WARNING =
  'Warning: The v2 spec format is deprecated. Use the v3 format: `specId` and `testId` instead of `id`, and the action name as each step\'s key, such as `{"goTo": …}`.';
const CONFIG_WARNING =
  "Warning: The v2 config format is deprecated. Use the v3 format: top-level `input` instead of `runTests.input`, and `loadVariables` instead of `envVariables`.";
const STEP_WARNING =
  'Warning: The v2 step form `{"action": "runShell"}` is deprecated. Use the v3 form, with the action name as the key: `{"runShell": …}`.';

describe("v2 deprecation warnings through the CLI", function () {
  this.timeout(60000);
  let cwd;

  function run(args) {
    const env = { ...process.env };
    for (const key of ["CI", "DEBUG", "DOC_DETECTIVE_DEBUG", "DOC_DETECTIVE_CONFIG"]) delete env[key];
    return spawnSync(process.execPath, [CLI, ...args], {
      cwd,
      encoding: "utf8",
      input: "",
      env: { ...env, DOC_DETECTIVE_SKIP_AUTO_UPDATE: "1" },
    });
  }

  const write = (name, content) =>
    fs.writeFileSync(path.join(cwd, name), typeof content === "string" ? content : JSON.stringify(content));
  const lines = (stderr, text) => stderr.split(/\r?\n/).filter((line) => line.includes(text));
  const v2Spec = (id) => ({ id, tests: [{ id: `${id}-test`, steps: [{ action: "runShell", command: "echo hi" }] }] });
  const passed = (stdout) => JSON.parse(stdout).summary.specs;

  beforeEach(function () {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dd-v2-deprecation-"));
    write("v3.json", { telemetry: { send: false }, autoUpdate: false });
  });

  afterEach(function () {
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it("warns once for two v2 specs, and still runs them", function () {
    write("a.spec.json", v2Spec("a"));
    write("b.spec.json", v2Spec("b"));
    const r = run(["-c", "v3.json", "-i", "a.spec.json,b.spec.json", "--json"]);
    expect(r.status, r.stderr).to.equal(0);
    expect(passed(r.stdout).pass).to.equal(2);
    expect(lines(r.stderr, "The v2 spec format is deprecated")).to.deep.equal([SPEC_WARNING]);
  });

  it("warns once for a v2 config, and still applies it", function () {
    write("main.spec.json", { specId: "main", tests: [{ steps: [{ runShell: "echo hi" }] }] });
    write("v2.json", { runTests: { input: "main.spec.json" }, telemetry: { send: false } });
    const r = run(["-c", "v2.json", "--json"]);
    expect(r.status, r.stderr).to.equal(0);
    expect(passed(r.stdout).pass).to.equal(1);
    expect(lines(r.stderr, "The v2 config format is deprecated")).to.deep.equal([CONFIG_WARNING]);
  });

  it("warns once for v2 inline steps, and still runs them", function () {
    const step = '<!-- step {"action": "runShell", "command": "echo hi"} -->';
    write("doc.md", `# Doc\n\n${step}\n\n${step}\n`);
    const r = run(["-c", "v3.json", "-i", "doc.md", "--json"]);
    expect(r.status, r.stderr).to.equal(0);
    expect(passed(r.stdout).pass).to.equal(1);
    expect(lines(r.stderr, "is deprecated")).to.deep.equal([STEP_WARNING]);
  });

  it("doesn't warn for v3 input", function () {
    write("main.spec.json", { specId: "main", tests: [{ steps: [{ runShell: "echo hi" }] }] });
    write("doc.md", '# Doc\n\n<!-- step {"runShell": "echo hi"} -->\n');
    const r = run(["-c", "v3.json", "-i", "main.spec.json,doc.md", "--json"]);
    expect(r.status, r.stderr).to.equal(0);
    expect(lines(r.stderr, "is deprecated")).to.deep.equal([]);
  });

  it("warns for a v2 test pulled in through includeSteps", function () {
    write("v2-helper.spec.json", v2Spec("helper"));
    write("main.spec.json", { specId: "main", tests: [{ steps: [{ includeSteps: "v2-helper.spec.json" }] }] });
    const r = run(["-c", "v3.json", "-i", "main.spec.json", "--json"]);
    expect(r.status, r.stderr).to.equal(0);
    expect(passed(r.stdout).pass).to.equal(1);
    expect(lines(r.stderr, "is deprecated")).to.deep.equal([SPEC_WARNING]);
  });

  it("hides the warning at --log-level error", function () {
    write("a.spec.json", v2Spec("a"));
    const r = run(["-c", "v3.json", "-i", "a.spec.json", "--json", "--log-level", "error"]);
    expect(r.status, r.stderr).to.equal(0);
    expect(lines(r.stderr, "is deprecated")).to.deep.equal([]);
  });
});

describe("v2 deprecation warnings through the JS API", function () {
  this.timeout(60000);
  it("warns at the current run's log level, not the previous run's", async function () {
    const { setConfig } = await import("../dist/core/config.js");
    const { resetEnvFlagWarnings } = await import("../dist/envFlag.js");
    resetEnvFlagWarnings();
    const printed = [];
    const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
    for (const k of Object.keys(orig)) console[k] = (...a) => printed.push(a.join(" "));
    try {
      await setConfig({ config: { logLevel: "info", telemetry: { send: false } }, detectApps: false });
      await setConfig({ config: { runTests: { input: "x.spec.json" }, logLevel: "silent", telemetry: { send: false } }, detectApps: false });
    } finally {
      Object.assign(console, orig);
      resetEnvFlagWarnings();
    }
    expect(printed.filter((l) => l.includes("is deprecated"))).to.deep.equal([]);
  });

  it("warns on a v2 config at info after an earlier silent call", async function () {
    const { setConfig } = await import("../dist/core/config.js");
    const { resetEnvFlagWarnings } = await import("../dist/envFlag.js");
    resetEnvFlagWarnings();
    const printed = [];
    const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
    for (const k of Object.keys(orig)) console[k] = (...a) => printed.push(a.join(" "));
    try {
      await setConfig({ config: { logLevel: "silent", telemetry: { send: false } }, detectApps: false });
      await setConfig({ config: { runTests: { input: "x.spec.json" }, logLevel: "info", telemetry: { send: false } }, detectApps: false });
    } finally {
      Object.assign(console, orig);
      resetEnvFlagWarnings();
    }
    expect(printed.filter((l) => l.includes("v2 config format is deprecated"))).to.have.lengthOf(1);
  });
});
