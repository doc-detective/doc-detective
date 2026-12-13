import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { runShell } from "../dist/core/tests/runShell.js";

const config = { logLevel: "silent" };

// Helper: find the implicit assertion whose statement CONTAINS `needle`. Under
// the unified model `statement` is a runtime `$$` expression, so we match on the
// distinguishing output reference (e.g. "exitCode", "stdioMatches", "variation").
function findAssertion(assertions, needle) {
  return (assertions || []).find((a) => a.statement.includes(needle));
}

describe("runShell articulated assertions (Phase 4a.1)", function () {
  this.timeout(30000);

  it("emits a PASS exitCode assertion and PASS status when the command exits 0", async () => {
    const result = await runShell({
      config,
      step: { runShell: { command: "echo", args: ["hello-world"] } },
    });
    assert.equal(result.status, "PASS");
    assert.ok(Array.isArray(result.assertions));
    const exit = findAssertion(result.assertions, "exitCode");
    assert.ok(exit, "expected an exitCode assertion");
    assert.equal(exit.source, "implicit");
    assert.equal(exit.result, "PASS");
    // Statement is now a runtime $$ expression evaluated by the shared engine.
    assert.equal(exit.statement, "$$outputs.exitCode oneOf [0]");
    // outputs preserved
    assert.equal(result.outputs.exitCode, 0);
    assert.ok(result.outputs.stdio.stdout.includes("hello-world"));
  });

  it("emits a FAIL exitCode assertion and FAIL status when the exit code is unexpected", async () => {
    const result = await runShell({
      config,
      step: { runShell: { command: "exit 3", exitCodes: [0] } },
    });
    assert.equal(result.status, "FAIL");
    const exit = findAssertion(result.assertions, "exitCode");
    assert.ok(exit);
    assert.equal(exit.result, "FAIL");
    assert.equal(exit.statement, "$$outputs.exitCode oneOf [0]");
    assert.equal(result.outputs.exitCode, 3);
  });

  it("passes when a non-zero exit code is allowed via exitCodes", async () => {
    const result = await runShell({
      config,
      step: { runShell: { command: "exit 3", exitCodes: [3] } },
    });
    assert.equal(result.status, "PASS");
    const exit = findAssertion(result.assertions, "exitCode");
    assert.equal(exit.result, "PASS");
    assert.equal(exit.statement, "$$outputs.exitCode oneOf [3]");
    assert.equal(result.outputs.exitCode, 3);
  });

  it("emits a PASS stdio assertion when stdio substring matches", async () => {
    const result = await runShell({
      config,
      step: {
        runShell: { command: "echo", args: ["needle"], stdio: "needle" },
      },
    });
    assert.equal(result.status, "PASS");
    const stdio = findAssertion(result.assertions, "stdioMatches");
    assert.ok(stdio, "expected a stdio assertion");
    assert.equal(stdio.source, "implicit");
    assert.equal(stdio.result, "PASS");
    assert.equal(stdio.statement, "$$outputs.stdioMatches == true");
    // The computed boolean is exposed as a new output users can reference.
    assert.equal(result.outputs.stdioMatches, true);
    // ADR 01185: renamed with no alias, so the old name is gone.
    assert.equal("stdioMatched" in result.outputs, false);
  });

  it("emits a FAIL stdio assertion when stdio substring does not match", async () => {
    const result = await runShell({
      config,
      step: {
        runShell: { command: "echo", args: ["haystack"], stdio: "needle" },
      },
    });
    assert.equal(result.status, "FAIL");
    const stdio = findAssertion(result.assertions, "stdioMatches");
    assert.ok(stdio);
    assert.equal(stdio.result, "FAIL");
    assert.equal(result.outputs.stdioMatches, false);
  });

  it("short-circuits: a failing exitCode assertion emits a SKIPPED stdio record (applicable but not reached)", async () => {
    const result = await runShell({
      config,
      step: {
        runShell: {
          command: "exit 1",
          exitCodes: [0],
          stdio: "anything",
        },
      },
    });
    assert.equal(result.status, "FAIL");
    const exit = findAssertion(result.assertions, "exitCode");
    assert.equal(exit.result, "FAIL");
    // stdio is APPLICABLE (stdio is set) but not reached due to short-circuit:
    // it must appear as a SKIPPED record, carrying its statement/source/expected.
    const stdio = findAssertion(result.assertions, "stdioMatches");
    assert.ok(stdio, "applicable-but-not-reached stdio assertion must be present");
    assert.equal(stdio.result, "SKIPPED");
    assert.equal(stdio.source, "implicit");
    assert.equal(stdio.statement, "$$outputs.stdioMatches == true");
    // No saved-file variation check is applicable here (path unset) -> omitted.
    const variation = findAssertion(result.assertions, "variation");
    assert.equal(
      variation,
      undefined,
      "not-applicable variation check must be omitted, not SKIPPED"
    );
    // Exactly the two applicable assertions: exitCode FAIL, stdio SKIPPED.
    assert.equal(result.assertions.length, 2);
  });

  it("short-circuits: exit-FAIL with neither stdio nor path emits only the exitCode FAIL record", async () => {
    const result = await runShell({
      config,
      step: {
        runShell: {
          command: "exit 1",
          exitCodes: [0],
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.equal(result.assertions.length, 1, "only the exitCode assertion is applicable");
    assert.equal(result.assertions[0].result, "FAIL");
    assert.ok(result.assertions[0].statement.includes("exitCode"));
  });

  describe("saved-file variation", function () {
    let tmpDir;
    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "runshell-"));
    });
    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it("PASS when saved-file variation is within tolerance", async () => {
      const filePath = path.join(tmpDir, "out.txt");
      fs.writeFileSync(filePath, "hello");
      const result = await runShell({
        config,
        step: {
          runShell: {
            command: "echo",
            args: ["hello"],
            path: filePath,
            maxVariation: 0.1,
            overwrite: "aboveVariation",
          },
        },
      });
      assert.equal(result.status, "PASS");
      const variation = findAssertion(result.assertions, "variation");
      assert.ok(variation, "expected a variation assertion");
      assert.equal(variation.result, "PASS");
      assert.equal(variation.statement, "$$outputs.variation <= 0.1");
      assert.equal(typeof result.outputs.variation, "number");
    });

    it("WARNING when saved-file variation exceeds tolerance", async () => {
      const filePath = path.join(tmpDir, "out.txt");
      fs.writeFileSync(filePath, "initial content");
      const result = await runShell({
        config,
        step: {
          runShell: {
            command: "echo",
            args: ["completely different content"],
            path: filePath,
            maxVariation: 0.1,
            overwrite: "aboveVariation",
          },
        },
      });
      assert.equal(result.status, "WARNING");
      const variation = findAssertion(result.assertions, "variation");
      assert.ok(variation);
      assert.equal(variation.result, "WARNING");
      assert.equal(variation.statement, "$$outputs.variation <= 0.1");
    });

    // SANCTIONED BUG FIX: a FAIL (exitCode) followed by an applicable-but-not-
    // reached variation check must roll up to FAIL. Previously the late
    // maxVariation WARNING `return`ed and clobbered the earlier exitCode FAIL.
    it("exit-FAIL with path set: variation emits SKIPPED, rolls up to FAIL", async () => {
      const filePath = path.join(tmpDir, "out.txt");
      fs.writeFileSync(filePath, "initial content");
      const result = await runShell({
        config,
        step: {
          runShell: {
            // Non-zero exit, but still writes to stdout so the file is compared.
            command: "echo completely different content && exit 1",
            exitCodes: [0],
            path: filePath,
            maxVariation: 0.1,
            overwrite: "aboveVariation",
          },
        },
      });
      assert.equal(result.status, "FAIL", "FAIL + trailing SKIPPED must roll up to FAIL");
      const exit = findAssertion(result.assertions, "exitCode");
      assert.ok(exit);
      assert.equal(exit.result, "FAIL");
      // The fix: previously the late maxVariation WARNING did `status="WARNING";
      // return`, clobbering the exitCode FAIL. Now the FAIL stands and the
      // applicable-but-not-reached variation assertion is reported as SKIPPED —
      // no WARNING leaks into the rolled-up result.
      assert.ok(
        !result.assertions.some((a) => a.result === "WARNING"),
        "no WARNING should leak when a prior assertion FAILed"
      );
      // The variation check is APPLICABLE (path set) but not reached -> SKIPPED.
      const variation = findAssertion(result.assertions, "variation");
      assert.ok(variation, "applicable variation assertion must be present");
      assert.equal(variation.result, "SKIPPED");
      assert.equal(variation.source, "implicit");
      assert.equal(variation.statement, "$$outputs.variation <= 0.1");
      // stdio is NOT applicable here (unset) -> omitted entirely.
      assert.equal(
        findAssertion(result.assertions, "stdioMatches"),
        undefined,
        "not-applicable stdio check must be omitted, not SKIPPED"
      );
      // Records: [exitCode FAIL, saved-file variation SKIPPED].
      assert.equal(result.assertions.length, 2);
      // The file side effect still ran (overwrite=aboveVariation): the file now
      // holds the new content, preserving prior behavior.
      assert.ok(fs.readFileSync(filePath, "utf8").includes("completely different content"));
    });
  });

  it("returns FAIL with no assertions on a command timeout (execution error)", async () => {
    // Portable ~5s sleep: Windows `ping` (no `sleep` on Windows), POSIX `sleep`.
    const sleepCommand =
      os.platform() === "win32"
        ? "ping -n 6 127.0.0.1"
        : "sleep 5";
    const result = await runShell({
      config,
      step: {
        runShell: {
          command: sleepCommand,
          timeout: 200,
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.ok(
      result.assertions === undefined || result.assertions.length === 0,
      "execution errors must not produce assertion records"
    );
  });

  // The descendant (child.js) records its pid in dir/pid at once and writes
  // dir/marker after MARKER_MS, so a survivor shows up as the marker or a live
  // pid. The 1.5 s timeout leaves room for the shell and Node to start before
  // the stop. Paths reach the scripts as arguments, never spliced into code.
  const MARKER_MS = 4000;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Runs fn once per entry in `timeouts`, each in a fresh folder, until the
  // descendant has started. A later, longer timeout covers a runner too slow
  // to start the shell and Node in time; the stop checks always run.
  async function withDescendantScripts(fn, timeouts = [undefined]) {
    for (const [i, timeout] of timeouts.entries()) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-runshell-timeout-"));
      const pidFile = path.join(dir, "pid");
      try {
        const child = path.join(dir, "child.js");
        const parent = path.join(dir, "parent.js");
        fs.writeFileSync(
          child,
          'const fs = require("fs"), path = require("path"), dir = process.argv[2];\n' +
            'fs.writeFileSync(path.join(dir, "pid"), String(process.pid));\n' +
            `setTimeout(() => fs.writeFileSync(path.join(dir, "marker"), "x"), ${MARKER_MS});\n`
        );
        fs.writeFileSync(
          parent,
          'require("child_process").spawn(process.execPath, [process.argv[2], process.argv[3]], { stdio: "inherit" });\n'
        );
        await fn({ dir, child, parent, pidFile }, timeout);
        if (!fs.existsSync(pidFile) && i < timeouts.length - 1) continue;
        assert.ok(fs.existsSync(pidFile), "the descendant never started");
        await sleep(MARKER_MS + 500);
        assert.equal(fs.existsSync(path.join(dir, "marker")), false, "the descendant kept running");
        assert.throws(() => process.kill(Number(fs.readFileSync(pidFile, "utf8")), 0));
        return;
      } finally {
        try {
          process.kill(Number(fs.readFileSync(pidFile, "utf8")), "SIGKILL");
        } catch {
          // Already stopped, or never started.
        }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }

  async function expectDescendantStopped(command) {
    await withDescendantScripts(async ({ dir, child, parent }, timeout) => {
      const result = await runShell({
        config,
        step: { runShell: { command: command(parent, child, dir), timeout } },
      });
      assert.equal(result.status, "FAIL");
    }, [1500, 3000]);
  }

  it("stops a timed-out command and the processes it started", async () => {
    await expectDescendantStopped(
      (parent, child, dir) => `node "${parent}" "${child}" "${dir}"`
    );
  });

  it("stops a timed-out command's descendant after its shell has exited", async function () {
    // Windows has no process groups for this (see the ponytail note in spawnCommand).
    if (process.platform === "win32") this.skip();
    await expectDescendantStopped((parent, child, dir) => `node "${child}" "${dir}" &`);
  });

  it("stops a timed command when the program running it gets SIGINT", async function () {
    // Its own process group doesn't get a terminal's Ctrl-C, so spawnCommand
    // stops it on SIGINT for any caller, then lets SIGINT end the program.
    if (process.platform === "win32") this.skip();
    const utilsUrl = new URL("../dist/core/utils.js", import.meta.url).href;
    await withDescendantScripts(async ({ dir, child, pidFile }) => {
      const host = path.join(dir, "host.mjs");
      fs.writeFileSync(
        host,
        "const [utils, child, dir] = process.argv.slice(2);\n" +
          "const { spawnCommand } = await import(utils);\n" +
          "const q = JSON.stringify;\n" +
          "await spawnCommand(`${q(process.execPath)} ${q(child)} ${q(dir)}`, [], { timeout: 60000 });\n"
      );
      const proc = spawn(process.execPath, [host, utilsUrl, child, dir], { stdio: "ignore" });
      const exited = new Promise((r) => proc.on("exit", (code, signal) => r(signal)));
      for (let i = 0; i < 100 && !fs.existsSync(pidFile); i++) await sleep(100);
      proc.kill("SIGINT");
      assert.equal(await exited, "SIGINT");
    });
  });

  it("returns FAIL with no assertions on an invalid step (input guard)", async () => {
    const result = await runShell({
      config,
      step: { runShell: { args: ["no-command"] } },
    });
    assert.equal(result.status, "FAIL");
    assert.ok(
      result.assertions === undefined || result.assertions.length === 0,
      "input-guard failures must not produce assertion records"
    );
  });
});

describe("runShell env (ADR 01260)", function () {
  this.timeout(30000);

  it("runs the command with the extra variables and PATH entries", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-runshell-env-"));
    const script = path.join(dir, "print.cjs");
    fs.writeFileSync(
      script,
      "const p = (process.env.PATH || process.env.Path).split(require('path').delimiter);\n" +
        // Git for Windows' bash puts its own folders ahead and may rewrite
        // entries as /c/…, so look for the folder name anywhere. Order is
        // covered by mergeSpawnEnv's tests.
        "console.log(process.env.DD_TC + ' ' + p.some((e) => e.endsWith(require('path').basename(process.argv[2]))));\n"
    );
    try {
      const result = await runShell({
        config,
        step: { runShell: { command: "node", args: [script.replace(/\\/g, "/"), path.basename(dir)] } },
        env: { DD_TC: "on", PATH: dir },
      });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.stdio.stdout.trim(), "on true");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
