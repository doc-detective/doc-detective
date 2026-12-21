import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { freezeAllowanceMs } from "./freeze-allowance.js";

describe("safeSpawn", function () {
  let safeSpawn;
  before(async function () {
    ({ safeSpawn } = await import("../dist/agents/spawn-helper.js"));
  });

  // process.execPath (the running Node binary) is the one command guaranteed
  // present and stable cross-platform — using it (rather than a real agent
  // CLI) keeps these tests hermetic and offline while still exercising a
  // real child_process.spawn through safeSpawn's actual code path.

  it("resolves stdout/stderr/exitCode for a successful command", async function () {
    const result = await safeSpawn(process.execPath, [
      "-e",
      "process.stdout.write('hello'); process.stderr.write('warn'); process.exit(0);",
    ]);
    assert.equal(result.stdout, "hello");
    assert.equal(result.stderr, "warn");
    assert.equal(result.exitCode, 0);
  });

  it("captures a non-zero exit code", async function () {
    const result = await safeSpawn(process.execPath, ["-e", "process.exit(7);"]);
    assert.equal(result.exitCode, 7);
  });

  it("strips exactly one trailing newline (CRLF-safe) from stdout/stderr", async function () {
    // The trailing-newline strip must remove only the final \r?\n, not every
    // newline — verifies the regex is anchored ($) rather than global.
    const result = await safeSpawn(process.execPath, [
      "-e",
      "process.stdout.write('line1\\nline2\\n'); process.exit(0);",
    ]);
    assert.equal(result.stdout, "line1\nline2");
  });

  it("never resolves successfully for a binary that does not exist", async function () {
    // OS-dependent shape: POSIX spawn (shell:false) rejects with ENOENT.
    // Windows uses shell:true (see spawn-helper.ts's winCommandLine comment),
    // so cmd.exe resolves the failure as a non-zero exit with a "not
    // recognized" stderr message instead of a rejected promise. Assert only
    // the OS-independent contract: a nonexistent binary never reports
    // success (exitCode 0).
    try {
      const result = await safeSpawn("dd-definitely-not-a-real-binary-xyz-safe-spawn", [
        "--version",
      ]);
      assert.notEqual(result.exitCode, 0, "a nonexistent binary must not report success");
    } catch (err) {
      assert.ok(err instanceof Error, "expected an Error on spawn failure");
    }
  });

  it("defaults args to an empty array when omitted", async function () {
    // The `args: string[] = []` default parameter — call with no second arg.
    const result = await safeSpawn(process.execPath);
    // Node with no script/eval prints its REPL banner-less usage or waits on
    // stdin; force a fast, deterministic exit via --version-style behavior by
    // asserting only on the shape (a real spawn happened; no argv-length
    // assumption). Using -e "" style commands elsewhere; this call just
    // proves the default parameter itself is reachable and doesn't throw a
    // TypeError over undefined args.
    assert.equal(typeof result.exitCode, "number");
  });

  describe("timeoutMs (#1255)", function () {
    const isAlive = (pid) => {
      try { process.kill(pid, 0); return true; } catch { return false; }
    };

    it("rejects a child that doesn't exit in time, and kills it", async function () {
      this.timeout(20000);
      // The child records its own pid, then hangs. On Windows it runs under
      // cmd.exe, so this also proves the kill reaches the grandchild.
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-spawn-timeout-"));
      const pidFile = path.join(dir, "pid");
      const started = Date.now();
      try {
      await assert.rejects(
        safeSpawn(
          process.execPath,
          ["-e", "require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000);", pidFile],
          // Long enough for a cold Windows runner to start cmd.exe and node.
          { timeoutMs: 5000 }
        ),
        (err) => {
          assert.match(err.message, /^Couldn't finish `.+`: it didn't exit within 5 seconds\.$/);
          assert.equal(err.code, "ETIMEDOUT");
          return true;
        }
      );
      assert.ok(Date.now() - started < 15000 + freezeAllowanceMs(process.platform, process.env), "safeSpawn should settle soon after the timeout");
      const pid = Number(fs.readFileSync(pidFile, "utf8"));
      assert.ok(Number.isInteger(pid) && pid > 0, "expected the child to record its pid");
      const deadline = Date.now() + 5000;
      while (isAlive(pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
      assert.equal(isAlive(pid), false, `child ${pid} is still running`);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it("resolves normally when the child exits before the timeout", async function () {
      const result = await safeSpawn(process.execPath, ["-e", "process.stdout.write('ok')"], { timeoutMs: 10000 });
      assert.equal(result.stdout, "ok");
    });

    it("defaults to a timeout so a hung child can't block forever", async function () {
      const { DEFAULT_SPAWN_TIMEOUT_MS, PROBE_TIMEOUT_MS } = await import("../dist/agents/spawn-helper.js");
      assert.ok(Number.isFinite(DEFAULT_SPAWN_TIMEOUT_MS) && DEFAULT_SPAWN_TIMEOUT_MS > 0);
      assert.ok(PROBE_TIMEOUT_MS > 0 && PROBE_TIMEOUT_MS < DEFAULT_SPAWN_TIMEOUT_MS);
    });
  });

  describe("adapter probes use the short probe timeout (#1255)", function () {
    const cases = [
      ["claude-code", "ClaudeCodeAdapter", "defaultClaudeCodeDeps"],
      ["codex", "CodexAdapter", "defaultCodexDeps"],
      ["copilot-cli", "CopilotCliAdapter", "defaultCopilotCliDeps"],
      ["gemini-cli", "GeminiCliAdapter", "defaultGeminiCliDeps"],
      ["opencode", "OpenCodeAdapter", "defaultOpenCodeDeps"],
      ["qwen-code", "QwenCodeAdapter", "defaultQwenCodeDeps"],
    ];
    for (const [file, cls, defaults] of cases) {
      it(`${file}: detect() and getInstallState() pass PROBE_TIMEOUT_MS to every spawn`, async function () {
        const { PROBE_TIMEOUT_MS } = await import("../dist/agents/spawn-helper.js");
        const mod = await import(`../dist/agents/adapters/${file}.js`);
        const calls = [];
        const adapter = new mod[cls]({
          ...mod[defaults](),
          run: async (cmd, args, opts) => {
            calls.push({ cmd: [cmd, ...args].join(" "), opts });
            return { stdout: "", stderr: "", exitCode: 1 };
          },
          existsSync: () => false,
          fetchLatestVersion: async () => undefined,
        });
        await adapter.detect();
        for (const scope of adapter.supportsScopes()) await adapter.getInstallState(scope);
        assert.ok(calls.length > 0, "expected at least one probe spawn");
        for (const call of calls) {
          assert.equal(call.opts?.timeoutMs, PROBE_TIMEOUT_MS, `\`${call.cmd}\` had no probe timeout`);
        }
      });
    }
  });

  it("rejects with an Error when child_process.spawn throws synchronously", async function () {
    // node:child_process.spawn throws a synchronous TypeError for a
    // non-string `file` argument (before ever reaching the async 'error'
    // event) — exercises the outer try/catch around the spawn() call
    // itself, distinct from the async ENOENT path covered above. JS callers
    // (unlike the TS source) can pass a value TypeScript's `cmd: string`
    // signature wouldn't allow.
    await assert.rejects(safeSpawn(/** @type {any} */ (null), []), (err) => {
      assert.ok(err instanceof Error, "expected an Error");
      return true;
    });
  });
});

describe("winCommandLine (CommandLineToArgvW escaping)", function () {
  let winCommandLine;
  before(async function () {
    ({ winCommandLine } = await import("../dist/agents/spawn-helper.js"));
  });

  it("wraps simple tokens in double quotes", function () {
    assert.equal(winCommandLine("qwen", ["--version"]), '"qwen" "--version"');
  });

  it("preserves URL args without quote/backslash handling", function () {
    const line = winCommandLine("qwen", [
      "extensions",
      "install",
      "https://github.com/doc-detective/agent-tools:doc-detective",
    ]);
    assert.equal(
      line,
      '"qwen" "extensions" "install" "https://github.com/doc-detective/agent-tools:doc-detective"'
    );
  });

  it("escapes embedded double quotes as \\\"", function () {
    assert.equal(winCommandLine("x", ['a"b']), '"x" "a\\"b"');
  });

  it("doubles backslashes that precede a quote", function () {
    // `a\"b` — the backslash must be doubled so cmd.exe doesn't treat our
    // escape as part of the input's literal backslash run.
    assert.equal(winCommandLine("x", ['a\\"b']), '"x" "a\\\\\\"b"');
    // `a\\"b` — two backslashes then a quote → four backslashes + \"
    assert.equal(winCommandLine("x", ['a\\\\"b']), '"x" "a\\\\\\\\\\"b"');
  });

  it("doubles trailing backslashes so the closing quote isn't escaped", function () {
    // `a\` → must become `"a\\"` or the closing `"` would be eaten.
    assert.equal(winCommandLine("x", ["a\\"]), '"x" "a\\\\"');
    assert.equal(winCommandLine("x", ["a\\\\"]), '"x" "a\\\\\\\\"');
  });

  it("leaves interior backslashes alone", function () {
    // Not followed by `"` or end-of-string → no doubling.
    assert.equal(winCommandLine("x", ["a\\b\\c"]), '"x" "a\\b\\c"');
  });

  it("handles empty-arg edge case", function () {
    assert.equal(winCommandLine("x", [""]), '"x" ""');
  });
});
