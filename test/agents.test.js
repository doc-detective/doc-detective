import assert from "node:assert/strict";
import { Command } from "commander";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { spawn as childSpawn } from "node:child_process";

describe("agents registry", function () {
  let registry;

  before(async function () {
    registry = await import("../dist/agents/registry.js");
  });

  it("exposes listAdapters() returning at least one adapter", function () {
    const adapters = registry.listAdapters();
    assert.ok(Array.isArray(adapters));
    assert.ok(adapters.length >= 1);
  });

  it("exposes getAdapter('claude') returning the Claude Code adapter", function () {
    const adapter = registry.getAdapter("claude");
    assert.equal(adapter.id, "claude");
    assert.equal(adapter.displayName, "Claude Code");
    assert.equal(typeof adapter.detect, "function");
    assert.equal(typeof adapter.getInstallState, "function");
    assert.equal(typeof adapter.install, "function");
    assert.equal(typeof adapter.supportsScopes, "function");
  });

  it("getAdapter() throws for unknown ids", function () {
    assert.throws(() => registry.getAdapter("does-not-exist"), /Couldn't find the agent adapter/);
  });

  it("claude adapter supports global and project scopes", function () {
    const adapter = registry.getAdapter("claude");
    const scopes = adapter.supportsScopes();
    assert.deepEqual(scopes.sort(), ["global", "project"]);
  });

  it("registers copilot, gemini, codex, qwen, and opencode adapters", function () {
    for (const id of ["copilot", "gemini", "codex", "qwen", "opencode"]) {
      const adapter = registry.getAdapter(id);
      assert.equal(adapter.id, id);
      assert.ok(typeof adapter.detect === "function");
      assert.ok(typeof adapter.install === "function");
    }
  });

  it("listAdapters returns all six v1 adapters", function () {
    const ids = registry.listAdapters().map((a) => a.id).sort();
    assert.deepEqual(ids, [
      "claude",
      "codex",
      "copilot",
      "gemini",
      "opencode",
      "qwen",
    ]);
  });
});

describe("install-agents subcommand arg parsing", function () {
  let buildInstallAgentsCommand;
  let capturedArgv;
  let handlerCalled;

  before(async function () {
    ({ buildInstallAgentsCommand } = await import("../dist/agents/command.js"));
  });

  beforeEach(function () {
    capturedArgv = null;
    handlerCalled = false;
  });

  function parse(args) {
    // Replace handler with a capturing spy so we never actually run install logic.
    const silent = { writeErr: () => {}, writeOut: () => {} };
    const spyCommand = buildInstallAgentsCommand((argv) => {
      handlerCalled = true;
      capturedArgv = argv;
    })
      .exitOverride()
      .configureOutput(silent);
    const program = new Command().exitOverride().configureOutput(silent);
    program.addCommand(spyCommand);
    return program.parseAsync(args, { from: "user" });
  }

  it("parses --agent, --scope, --yes correctly", async function () {
    await parse(["agents", "--agent", "claude", "--scope", "project", "--yes"]);
    assert.equal(handlerCalled, true);
    assert.deepEqual(capturedArgv.agent, ["claude"]);
    assert.equal(capturedArgv.scope, "project");
    assert.equal(capturedArgv.yes, true);
  });

  it("takes --agent as one comma-separated list", async function () {
    await parse(["agents", "--agent", "claude, opencode", "--scope", "global", "--yes"]);
    assert.deepEqual(capturedArgv.agent, ["claude", "opencode"]);
    assert.equal(capturedArgv.scope, "global");
  });

  it("rejects a repeated --agent, and names the comma form", async function () {
    await assert.rejects(
      async () => parse(["agents", "--agent", "claude", "--agent", "opencode", "--scope", "global", "--yes"]),
      /Give it once, as a comma-separated list: claude,opencode\./
    );
  });

  it("accepts --force and --dry-run as booleans", async function () {
    await parse(["agents", "--force", "--dry-run"]);
    assert.equal(capturedArgv.force, true);
    assert.equal(capturedArgv["dry-run"], true);
  });

  it("rejects invalid --scope values", async function () {
    await assert.rejects(
      async () => parse(["agents", "--scope", "bogus", "--yes", "--agent", "claude"]),
      /scope/i
    );
  });

  it("rejects unknown subcommand under strict mode", async function () {
    await assert.rejects(
      async () => parse(["install-frobnicators"]),
      /unknown|command|frobnicators/i
    );
  });
});

describe("ClaudeCodeAdapter.detect()", function () {
  let ClaudeCodeAdapter;

  before(async function () {
    ({ ClaudeCodeAdapter } = await import("../dist/agents/adapters/claude-code.js"));
  });

  function makeAdapter(overrides) {
    const defaults = {
      run: async () => ({ stdout: "", stderr: "", exitCode: 0 }),
      existsSync: () => false,
      homedir: () => "/home/test",
      cwd: () => "/work/proj",
    };
    return new ClaudeCodeAdapter({ ...defaults, ...overrides });
  }

  it("reports onPath=true and captures version when `claude --version` succeeds", async function () {
    const adapter = makeAdapter({
      run: async (cmd, args) => {
        assert.equal(cmd, "claude");
        assert.deepEqual(args, ["--version"]);
        return { stdout: "1.2.3 (Claude Code)", stderr: "", exitCode: 0 };
      },
    });
    const result = await adapter.detect();
    assert.equal(result.onPath, true);
    assert.equal(result.version, "1.2.3 (Claude Code)");
    assert.equal(result.present, true);
  });

  it("reports present=true via ~/.claude even when binary is absent", async function () {
    const globalClaudePath = path.join("/home/test", ".claude");
    const adapter = makeAdapter({
      run: async () => { throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); },
      existsSync: (p) => p === globalClaudePath,
    });
    const result = await adapter.detect();
    assert.equal(result.onPath, false);
    assert.equal(result.present, true);
    assert.equal(result.configPaths.global, globalClaudePath);
    assert.equal(result.configPaths.project, undefined);
    // Note about fallback mode should be recorded
    assert.ok(
      (result.notes || []).some((n) => /fallback|path/i.test(n)),
      `expected a note about fallback/path; got: ${JSON.stringify(result.notes)}`
    );
  });

  it("detects project .claude directory independently", async function () {
    const projectClaudePath = path.join("/work/proj", ".claude");
    const adapter = makeAdapter({
      run: async () => { throw new Error("no claude"); },
      existsSync: (p) => p === projectClaudePath,
    });
    const result = await adapter.detect();
    assert.equal(result.configPaths.project, projectClaudePath);
    // A project-only .claude/ directory is enough to treat the adapter as
    // present — the user clearly wants it configured here, and install()
    // can write to ./.claude/settings.json via the fallback path.
    assert.equal(result.present, true);
  });

  it("reports present=false when nothing is detectable", async function () {
    const adapter = makeAdapter({
      run: async () => { throw new Error("spawn failure"); },
      existsSync: () => false,
    });
    const result = await adapter.detect();
    assert.equal(result.present, false);
    assert.equal(result.onPath, false);
    assert.equal(result.version, undefined);
    assert.deepEqual(result.configPaths, {});
  });

  it("treats non-zero exit code as binary-not-functional (no version, no onPath)", async function () {
    const adapter = makeAdapter({
      run: async () => ({ stdout: "", stderr: "error", exitCode: 1 }),
      existsSync: () => false,
    });
    const result = await adapter.detect();
    assert.equal(result.onPath, false);
    assert.equal(result.version, undefined);
  });
});

describe("ClaudeCodeAdapter.getInstallState()", function () {
  let ClaudeCodeAdapter;

  before(async function () {
    ({ ClaudeCodeAdapter } = await import("../dist/agents/adapters/claude-code.js"));
  });

  function makeAdapter(overrides) {
    const defaults = {
      run: async () => ({ stdout: "[]", stderr: "", exitCode: 0 }),
      existsSync: () => false,
      readFileSync: () => { throw new Error("not stubbed"); },
      readdirSync: () => [],
      homedir: () => "/home/test",
      cwd: () => "/work/proj",
    };
    return new ClaudeCodeAdapter({ ...defaults, ...overrides });
  }

  describe("when `claude` is on PATH", function () {
    it("reports not-installed when `claude plugin list --json` returns empty", async function () {
      const adapter = makeAdapter({
        run: async (cmd, args) => {
          assert.deepEqual([cmd, ...args], ["claude", "plugin", "list", "--json"]);
          return { stdout: JSON.stringify([]), stderr: "", exitCode: 0 };
        },
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.installed, false);
      assert.equal(state.installedVersion, undefined);
    });

    it("reports not-installed when the plugin exists but at a different scope", async function () {
      // Plugin installed at project scope; we're asking about global (user).
      const adapter = makeAdapter({
        run: async () => ({
          stdout: JSON.stringify([
            { id: "doc-detective@doc-detective", version: "1.2.3", scope: "project", enabled: true },
          ]),
          stderr: "",
          exitCode: 0,
        }),
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.installed, false);
    });

    it("reports installed + version when the plugin is in the list at the requested scope", async function () {
      const adapter = makeAdapter({
        run: async () => ({
          stdout: JSON.stringify([
            { id: "doc-detective@doc-detective", version: "1.2.3", scope: "user", enabled: true },
          ]),
          stderr: "",
          exitCode: 0,
        }),
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.installed, true);
      assert.equal(state.installedVersion, "1.2.3");
    });

    it("falls back to reading plugin.json from the cache when the plugin list entry lacks a version", async function () {
      const cacheDir = path.join("/home/test", ".claude", "plugins", "cache", "doc-detective", "doc-detective");
      const versionDir = path.join(cacheDir, "1.4.0");
      const pluginJson = path.join(versionDir, ".claude-plugin", "plugin.json");
      const adapter = makeAdapter({
        run: async () => ({
          // Plugin listed as installed, but no explicit version field.
          stdout: JSON.stringify([
            { id: "doc-detective@doc-detective", scope: "user", enabled: true },
          ]),
          stderr: "",
          exitCode: 0,
        }),
        existsSync: (p) => p === cacheDir || p === pluginJson,
        readdirSync: (p) => (p === cacheDir ? ["1.4.0"] : []),
        readFileSync: (p) => {
          if (p === pluginJson) return JSON.stringify({ version: "1.4.0" });
          throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
        },
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.installed, true);
      assert.equal(state.installedVersion, "1.4.0");
    });
  });

  describe("when `claude` is NOT on PATH (settings-file fallback)", function () {
    it("reads ~/.claude/settings.json for global scope", async function () {
      const settingsPath = path.join("/home/test", ".claude", "settings.json");
      const adapter = makeAdapter({
        run: async () => { throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); },
        existsSync: (p) => p === settingsPath,
        readFileSync: (p) => {
          if (p === settingsPath) {
            return JSON.stringify({
              enabledPlugins: { "doc-detective@doc-detective": true },
              extraKnownMarketplaces: {
                "doc-detective": { source: { source: "github", repo: "doc-detective/agent-tools" } },
              },
            });
          }
          throw new Error("unexpected read");
        },
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.installed, true);
      // Version unknown when we can only see the settings entries.
      assert.equal(state.installedVersion, undefined);
    });

    it("reads ./.claude/settings.json for project scope", async function () {
      const settingsPath = path.join("/work/proj", ".claude", "settings.json");
      const adapter = makeAdapter({
        run: async () => { throw new Error("no claude"); },
        existsSync: (p) => p === settingsPath,
        readFileSync: (p) => p === settingsPath
          ? JSON.stringify({ enabledPlugins: { "doc-detective@doc-detective": true } })
          : (() => { throw new Error("unexpected"); })(),
      });
      const state = await adapter.getInstallState("project");
      assert.equal(state.installed, true);
    });

    it("reports not-installed when settings.json is missing", async function () {
      const adapter = makeAdapter({
        run: async () => { throw new Error("no claude"); },
        existsSync: () => false,
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.installed, false);
    });
  });

  describe("latest-version probe", function () {
    it("marks upToDate=true when installed version equals remote version", async function () {
      const adapter = makeAdapter({
        run: async () => ({
          stdout: JSON.stringify([
            { id: "doc-detective@doc-detective", version: "2.0.0", scope: "user", enabled: true },
          ]),
          stderr: "",
          exitCode: 0,
        }),
        fetchLatestVersion: async () => "2.0.0",
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.installed, true);
      assert.equal(state.installedVersion, "2.0.0");
      assert.equal(state.latestVersion, "2.0.0");
      assert.equal(state.upToDate, true);
    });

    it("marks upToDate=false when versions differ", async function () {
      const adapter = makeAdapter({
        run: async () => ({
          stdout: JSON.stringify([
            { id: "doc-detective@doc-detective", version: "1.0.0", scope: "user", enabled: true },
          ]),
          stderr: "",
          exitCode: 0,
        }),
        fetchLatestVersion: async () => "1.1.0",
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.latestVersion, "1.1.0");
      assert.equal(state.upToDate, false);
    });

    it("leaves upToDate unset when the probe fails (offline)", async function () {
      const adapter = makeAdapter({
        run: async () => ({
          stdout: JSON.stringify([
            { id: "doc-detective@doc-detective", version: "1.0.0", scope: "user", enabled: true },
          ]),
          stderr: "",
          exitCode: 0,
        }),
        fetchLatestVersion: async () => { throw new Error("ENOTFOUND"); },
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.installed, true);
      assert.equal(state.installedVersion, "1.0.0");
      assert.equal(state.latestVersion, undefined);
      assert.equal(state.upToDate, undefined);
    });

    it("skips the probe entirely when nothing is installed", async function () {
      let probeCalled = false;
      const adapter = makeAdapter({
        run: async () => ({ stdout: "[]", stderr: "", exitCode: 0 }),
        fetchLatestVersion: async () => {
          probeCalled = true;
          return "9.9.9";
        },
      });
      const state = await adapter.getInstallState("global");
      assert.equal(state.installed, false);
      assert.equal(probeCalled, false, "should not call probe when not installed");
    });
  });
});

describe("ClaudeCodeAdapter.install() — Path A (claude on PATH)", function () {
  let ClaudeCodeAdapter;
  let AGENT_TOOLS_REF;

  before(async function () {
    ({ ClaudeCodeAdapter } = await import("../dist/agents/adapters/claude-code.js"));
    ({ AGENT_TOOLS_REF } = await import("../dist/agents/fetcher.js"));
  });

  /**
   * Build an adapter instance with a scriptable `run` stub that records every
   * invocation and returns canned responses for `marketplace list`.
   */
  function makeSpyAdapter({ marketplaceList = "[]", fetchLatestVersion = async () => undefined } = {}) {
    const calls = [];
    const deps = {
      run: async (cmd, args) => {
        calls.push([cmd, ...args]);
        // `plugin list --json` — the new install-state probe shape
        if (args[0] === "plugin" && args[1] === "list") {
          return { stdout: marketplaceList, stderr: "", exitCode: 0 };
        }
        return { stdout: "", stderr: "", exitCode: 0 };
      },
      existsSync: () => false,
      readFileSync: () => { throw new Error("not stubbed"); },
      readdirSync: () => [],
      homedir: () => "/home/test",
      cwd: () => "/work/proj",
      fetchLatestVersion,
    };
    return { adapter: new ClaudeCodeAdapter(deps), calls };
  }

  const baseOpts = (over = {}) => ({
    scope: "project",
    force: false,
    dryRun: false,
    cwd: "/work/proj",
    logger: () => {},
    ...over,
  });

  function commandsAfter(calls, predicate) {
    return calls.filter(predicate).map((c) => c.join(" "));
  }

  const MUTATING = (c) =>
    c[0] === "claude" &&
    c[1] === "plugin" &&
    ((c[2] === "marketplace" && c[3] !== "list") ||
      c[2] === "install" ||
      c[2] === "update");

  it("runs `marketplace add` at the pinned ref then `plugin install` with mapped scope for a fresh install", async function () {
    const { adapter, calls } = makeSpyAdapter({ marketplaceList: "[]" });
    const report = await adapter.install(baseOpts({ scope: "project" }));
    const installs = commandsAfter(calls, MUTATING);
    assert.deepEqual(installs, [
      `claude plugin marketplace add doc-detective/agent-tools#${AGENT_TOOLS_REF} --scope project`,
      "claude plugin install doc-detective@doc-detective --scope project",
    ]);
    assert.equal(report.action, "installed");
    assert.equal(report.scope, "project");
    assert.equal(report.adapterId, "claude");
  });

  it("maps scope 'global' to claude's --scope user", async function () {
    const { adapter, calls } = makeSpyAdapter({ marketplaceList: "[]" });
    await adapter.install(baseOpts({ scope: "global" }));
    const installs = commandsAfter(calls, MUTATING);
    assert.deepEqual(installs, [
      `claude plugin marketplace add doc-detective/agent-tools#${AGENT_TOOLS_REF} --scope user`,
      "claude plugin install doc-detective@doc-detective --scope user",
    ]);
  });

  it("re-adds the marketplace at the pinned ref, then runs `marketplace update` + `plugin update`, when an update is available", async function () {
    // An install made before the ref pin (marketplace added bare) is found by
    // `plugin list` and updated in place: no second `plugin install`.
    const installedList = JSON.stringify([
      { id: "doc-detective@doc-detective", version: "1.0.0", scope: "project", enabled: true },
    ]);
    const { adapter, calls } = makeSpyAdapter({
      marketplaceList: installedList,
      fetchLatestVersion: async () => "1.1.0",
    });
    const report = await adapter.install(baseOpts({ scope: "project" }));
    assert.deepEqual(commandsAfter(calls, MUTATING), [
      `claude plugin marketplace add doc-detective/agent-tools#${AGENT_TOOLS_REF} --scope project`,
      "claude plugin marketplace update doc-detective",
      "claude plugin update doc-detective@doc-detective --scope project",
    ]);
    assert.equal(report.action, "updated");
    assert.equal(report.installedVersion, "1.1.0");
  });

  it("still updates when re-adding the marketplace at the pinned ref fails", async function () {
    const installedList = JSON.stringify([
      { id: "doc-detective@doc-detective", version: "1.0.0", scope: "user", enabled: true },
    ]);
    const calls = [];
    const logged = [];
    const adapter = new ClaudeCodeAdapter({
      run: async (cmd, args) => {
        calls.push([cmd, ...args]);
        if (args[0] === "plugin" && args[1] === "list") {
          return { stdout: installedList, stderr: "", exitCode: 0 };
        }
        if (args[1] === "marketplace" && args[2] === "add") {
          return { stdout: "", stderr: "marketplace already exists", exitCode: 1 };
        }
        return { stdout: "", stderr: "", exitCode: 0 };
      },
      existsSync: () => false,
      readFileSync: () => { throw new Error("not stubbed"); },
      readdirSync: () => [],
      homedir: () => "/home/test",
      cwd: () => "/work/proj",
      fetchLatestVersion: async () => "1.1.0",
    });
    const report = await adapter.install(baseOpts({ scope: "global", logger: (m) => logged.push(m) }));
    assert.deepEqual(commandsAfter(calls, MUTATING), [
      `claude plugin marketplace add doc-detective/agent-tools#${AGENT_TOOLS_REF} --scope user`,
      "claude plugin marketplace update doc-detective",
      "claude plugin update doc-detective@doc-detective --scope user",
    ]);
    assert.equal(report.action, "updated");
    assert.ok(logged.some((m) => /marketplace already exists/.test(m)), "should log the re-add failure");
  });

  describe("update path: only the marketplace re-add is best effort", function () {
    const installedList = JSON.stringify([
      { id: "doc-detective@doc-detective", version: "1.0.0", scope: "user", enabled: true },
    ]);
    // `fail` maps a command (e.g. "marketplace add") to the stdout/stderr it fails with.
    function makeFailingAdapter(fail) {
      const logged = [];
      const adapter = new ClaudeCodeAdapter({
        run: async (cmd, args) => {
          if (args[0] === "plugin" && args[1] === "list") {
            return { stdout: installedList, stderr: "", exitCode: 0 };
          }
          const key = args[1] === "marketplace" ? `marketplace ${args[2]}` : args[1];
          if (fail[key]?.throws) throw fail[key].throws;
          return fail[key] ? { stdout: "", stderr: "", ...fail[key], exitCode: 1 } : { stdout: "", stderr: "", exitCode: 0 };
        },
        existsSync: () => false,
        readFileSync: () => { throw new Error("not stubbed"); },
        readdirSync: () => [],
        homedir: () => "/home/test",
        cwd: () => "/work/proj",
        fetchLatestVersion: async () => "1.1.0",
      });
      return { adapter, logged, opts: baseOpts({ scope: "global", logger: (m) => logged.push(m) }) };
    }

    it("includes the re-add's stdout in the warning", async function () {
      const { adapter, logged, opts } = makeFailingAdapter({ "marketplace add": { stdout: "source mismatch on stdout" } });
      await adapter.install(opts);
      assert.ok(
        logged.some((m) => /Couldn't re-add/.test(m) && /source mismatch on stdout/.test(m)),
        `expected the stdout in the warning; got ${JSON.stringify(logged)}`
      );
    });

    it("names the exit code in a full-sentence warning when the re-add prints nothing", async function () {
      const { adapter, logged, opts } = makeFailingAdapter({ "marketplace add": {} });
      await adapter.install(opts);
      const warning = logged.find((m) => /Couldn't re-add/.test(m));
      assert.ok(warning, `expected a re-add warning; got ${JSON.stringify(logged)}`);
      assert.equal(
        warning,
        `Couldn't re-add the \`doc-detective\` marketplace at \`${AGENT_TOOLS_REF}\` (exit code 1). Updating it as is.`
      );
    });

    it("warns and continues when the re-add's spawn throws", async function () {
      const enoent = Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" });
      const { adapter, logged, opts } = makeFailingAdapter({ "marketplace add": { throws: enoent } });
      const report = await adapter.install(opts);
      assert.equal(report.action, "updated");
      assert.ok(
        logged.some((m) => /Couldn't re-add/.test(m) && /spawn claude ENOENT/.test(m)),
        `expected the spawn error in the warning; got ${JSON.stringify(logged)}`
      );
    });

    it("still throws when a later step's spawn throws", async function () {
      const boom = new Error("spawn failed for plugin update");
      const { adapter, opts } = makeFailingAdapter({ "marketplace add": { stderr: "x" }, update: { throws: boom } });
      await assert.rejects(adapter.install(opts), /spawn failed for plugin update/);
    });

    for (const [label, fail, failing] of [
      ["after a successful re-add", { "marketplace update": { stderr: "update broke" } }, /marketplace update/],
      ["after a failed re-add", { "marketplace add": { stderr: "x" }, update: { stderr: "update broke" } }, /plugin update/],
    ]) {
      it(`still throws when a later step fails ${label}`, async function () {
        const { adapter, opts } = makeFailingAdapter(fail);
        await assert.rejects(adapter.install(opts), failing);
      });
    }
  });

  it("returns already-up-to-date with no install commands when installed and current", async function () {
    const installedList = JSON.stringify([
      { id: "doc-detective@doc-detective", version: "2.0.0", scope: "user", enabled: true },
    ]);
    const { adapter, calls } = makeSpyAdapter({
      marketplaceList: installedList,
      fetchLatestVersion: async () => "2.0.0",
    });
    const report = await adapter.install(baseOpts({ scope: "global" }));
    const mutating = commandsAfter(calls, MUTATING);
    assert.deepEqual(mutating, [], "no mutating commands should have been run");
    assert.equal(report.action, "already-up-to-date");
    assert.equal(report.installedVersion, "2.0.0");
  });

  it("--force triggers update flow even when already up to date", async function () {
    const installedList = JSON.stringify([
      { id: "doc-detective@doc-detective", version: "2.0.0", scope: "user", enabled: true },
    ]);
    const { adapter, calls } = makeSpyAdapter({
      marketplaceList: installedList,
      fetchLatestVersion: async () => "2.0.0",
    });
    const report = await adapter.install(baseOpts({ scope: "global", force: true }));
    const mutating = commandsAfter(calls, MUTATING);
    assert.ok(mutating.length > 0, "expected at least one mutating command under --force");
    assert.equal(report.action, "forced");
  });

  it("--dry-run does not spawn install/update commands and reports action=dry-run", async function () {
    const { adapter, calls } = makeSpyAdapter({ marketplaceList: "[]" });
    const logged = [];
    const report = await adapter.install(baseOpts({ scope: "project", dryRun: true, logger: (m) => logged.push(m) }));
    const mutating = commandsAfter(calls, MUTATING);
    assert.deepEqual(mutating, [], "no mutating commands should have been spawned");
    assert.equal(report.action, "dry-run");
    assert.ok(
      logged.some((l) => /plugin install doc-detective/.test(l)),
      "should have logged the planned install command"
    );
  });
});

describe("ClaudeCodeAdapter.install() — Path B (settings.json fallback)", function () {
  let ClaudeCodeAdapter;
  let AGENT_TOOLS_REF;
  let tmpdir;

  before(async function () {
    ({ ClaudeCodeAdapter } = await import("../dist/agents/adapters/claude-code.js"));
    ({ AGENT_TOOLS_REF } = await import("../dist/agents/fetcher.js"));
  });

  beforeEach(function () {
    tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-agents-test-"));
  });

  afterEach(function () {
    try {
      fs.rmSync(tmpdir, { recursive: true, force: true });
    } catch {}
  });

  function makeAdapter({ homedir = tmpdir, cwd = tmpdir } = {}) {
    // Binary absent: every run() call throws, so install() falls into Path B.
    return new ClaudeCodeAdapter({
      run: async () => { throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); },
      existsSync: fs.existsSync,
      readFileSync: (p, enc = "utf8") => fs.readFileSync(p, enc),
      readdirSync: (p) => fs.readdirSync(p),
      homedir: () => homedir,
      cwd: () => cwd,
      fetchLatestVersion: async () => undefined,
    });
  }

  const baseOpts = (over = {}) => ({
    scope: "global",
    force: false,
    dryRun: false,
    cwd: tmpdir,
    logger: () => {},
    ...over,
  });

  it("creates settings.json with merged extraKnownMarketplaces + enabledPlugins when file is absent", async function () {
    const adapter = makeAdapter();
    const report = await adapter.install(baseOpts({ scope: "global" }));
    const settingsPath = path.join(tmpdir, ".claude", "settings.json");
    assert.equal(fs.existsSync(settingsPath), true, "settings.json should exist");
    const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    assert.equal(parsed.enabledPlugins["doc-detective@doc-detective"], true);
    assert.deepEqual(parsed.extraKnownMarketplaces["doc-detective"], {
      source: { source: "github", repo: "doc-detective/agent-tools", ref: AGENT_TOOLS_REF },
    });
    assert.equal(report.action, "fallback");
    assert.equal(report.scope, "global");
  });

  it("repoints a marketplace entry written before the ref pin, without duplicating it", async function () {
    const settingsDir = path.join(tmpdir, ".claude");
    fs.mkdirSync(settingsDir, { recursive: true });
    fs.writeFileSync(path.join(settingsDir, "settings.json"), JSON.stringify({
      enabledPlugins: { "doc-detective@doc-detective": true },
      extraKnownMarketplaces: {
        "doc-detective": { source: { source: "github", repo: "doc-detective/agent-tools" } },
      },
    }));

    const adapter = makeAdapter();
    // Found as installed (enabledPlugins), not treated as a fresh install.
    assert.equal((await adapter.getInstallState("global")).installed, true);
    const report = await adapter.install(baseOpts({ scope: "global" }));

    const parsed = JSON.parse(fs.readFileSync(path.join(settingsDir, "settings.json"), "utf8"));
    assert.deepEqual(parsed.extraKnownMarketplaces, {
      "doc-detective": {
        source: { source: "github", repo: "doc-detective/agent-tools", ref: AGENT_TOOLS_REF },
      },
    });
    assert.deepEqual(parsed.enabledPlugins, { "doc-detective@doc-detective": true });
    assert.equal(report.action, "fallback");
  });

  it("preserves existing unrelated settings when merging", async function () {
    const settingsDir = path.join(tmpdir, ".claude");
    fs.mkdirSync(settingsDir, { recursive: true });
    const existing = {
      theme: "dark",
      enabledPlugins: { "other-plugin@other-marketplace": true },
      extraKnownMarketplaces: { other: { source: { source: "github", repo: "x/y" } } },
    };
    fs.writeFileSync(path.join(settingsDir, "settings.json"), JSON.stringify(existing));

    const adapter = makeAdapter();
    await adapter.install(baseOpts({ scope: "global" }));

    const parsed = JSON.parse(fs.readFileSync(path.join(settingsDir, "settings.json"), "utf8"));
    // Original keys preserved:
    assert.equal(parsed.theme, "dark");
    assert.equal(parsed.enabledPlugins["other-plugin@other-marketplace"], true);
    assert.deepEqual(parsed.extraKnownMarketplaces.other, {
      source: { source: "github", repo: "x/y" },
    });
    // New keys added:
    assert.equal(parsed.enabledPlugins["doc-detective@doc-detective"], true);
    assert.ok(parsed.extraKnownMarketplaces["doc-detective"]);
  });

  it("writes to ./.claude/settings.json when scope is project", async function () {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-proj-"));
    try {
      const adapter = makeAdapter({ homedir: tmpdir, cwd: projectDir });
      await adapter.install(baseOpts({ scope: "project", cwd: projectDir }));
      const settingsPath = path.join(projectDir, ".claude", "settings.json");
      assert.equal(fs.existsSync(settingsPath), true);
      // And global settings.json should NOT be touched.
      assert.equal(fs.existsSync(path.join(tmpdir, ".claude", "settings.json")), false);
    } finally {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("--dry-run does not write anything", async function () {
    const adapter = makeAdapter();
    const logged = [];
    const report = await adapter.install(baseOpts({ dryRun: true, logger: (m) => logged.push(m) }));
    assert.equal(fs.existsSync(path.join(tmpdir, ".claude", "settings.json")), false);
    assert.equal(report.action, "dry-run");
    assert.ok(
      logged.some((l) => /settings\.json/i.test(l)),
      "should have logged settings.json as the write target"
    );
  });

  it("is idempotent — running twice does not double-write entries", async function () {
    const adapter = makeAdapter();
    await adapter.install(baseOpts());
    const settingsPath = path.join(tmpdir, ".claude", "settings.json");
    const firstContent = fs.readFileSync(settingsPath, "utf8");
    const firstMtime = fs.statSync(settingsPath).mtimeMs;

    // Small pause so mtime would change if we rewrote
    await new Promise((r) => setTimeout(r, 25));
    const report = await adapter.install(baseOpts());
    const secondContent = fs.readFileSync(settingsPath, "utf8");
    const secondMtime = fs.statSync(settingsPath).mtimeMs;
    // Semantic equality: parsed objects match regardless of formatting.
    assert.deepEqual(JSON.parse(secondContent), JSON.parse(firstContent));
    // mtime unchanged proves the second call did not rewrite the file.
    assert.equal(secondMtime, firstMtime);
    assert.equal(report.action, "already-up-to-date");
  });
});

describe("runInstallAgents() orchestration", function () {
  let runInstallAgents;

  before(async function () {
    ({ runInstallAgents } = await import("../dist/agents/runner.js"));
  });

  function makeStubAdapter(id, overrides = {}) {
    return {
      id,
      displayName: id.replace(/-/g, " "),
      calls: { detect: 0, getInstallState: 0, install: 0 },
      supportsScopes: () => ["global", "project"],
      async detect() {
        this.calls.detect++;
        return overrides.detection ?? { present: true, onPath: true, configPaths: {} };
      },
      async getInstallState() {
        this.calls.getInstallState++;
        return overrides.state ?? { installed: false };
      },
      async install(opts) {
        this.calls.install++;
        this.lastInstallOpts = opts;
        return overrides.report ?? {
          adapterId: id,
          scope: opts.scope,
          action: "installed",
        };
      },
    };
  }

  it("happy path: --yes with --agent and --scope installs the chosen agent", async function () {
    const cc = makeStubAdapter("claude");
    const reports = await runInstallAgents(
      { agent: ["claude"], scope: "project", force: false, yes: true, "dry-run": false },
      { adapters: [cc], isTTY: () => false }
    );
    assert.equal(cc.calls.install, 1);
    assert.equal(cc.lastInstallOpts.scope, "project");
    assert.equal(reports.length, 1);
    assert.equal(reports[0].action, "installed");
  });

  it("--yes without --agent throws a helpful error", async function () {
    const cc = makeStubAdapter("claude");
    await assert.rejects(
      runInstallAgents(
        { scope: "project", force: false, yes: true, "dry-run": false },
        { adapters: [cc], isTTY: () => false }
      ),
      /--agent/i
    );
  });

  it("--yes without --scope throws a helpful error", async function () {
    const cc = makeStubAdapter("claude");
    await assert.rejects(
      runInstallAgents(
        { agent: ["claude"], force: false, yes: true, "dry-run": false },
        { adapters: [cc], isTTY: () => false }
      ),
      /--scope/i
    );
  });

  it("unknown --agent id throws", async function () {
    const cc = makeStubAdapter("claude");
    await assert.rejects(
      runInstallAgents(
        { agent: ["flurb"], scope: "project", force: false, yes: true, "dry-run": false },
        { adapters: [cc], isTTY: () => false }
      ),
      /flurb|unknown|agent/i
    );
  });

  it("non-TTY without --agent errors with hint", async function () {
    const cc = makeStubAdapter("claude");
    await assert.rejects(
      runInstallAgents(
        { scope: "project", force: false, yes: false, "dry-run": false },
        { adapters: [cc], isTTY: () => false }
      ),
      {
        message:
          "Couldn't prompt for agents: this terminal isn't interactive. Pass `--agent` with a comma-separated list, such as `--agent claude,copilot`.",
      }
    );
  });

  it("TTY path: prompts for agents and scope when not specified", async function () {
    const cc = makeStubAdapter("claude");
    let agentPromptCalled = 0;
    let scopePromptCalled = 0;
    const reports = await runInstallAgents(
      { force: false, yes: false, "dry-run": false },
      {
        adapters: [cc],
        isTTY: () => true,
        prompts: {
          pickAgents: async (avail) => {
            agentPromptCalled++;
            assert.deepEqual(
              avail.map((a) => a.id),
              ["claude"]
            );
            return ["claude"];
          },
          pickScope: async () => {
            scopePromptCalled++;
            return "global";
          },
        },
      }
    );
    assert.equal(agentPromptCalled, 1);
    assert.equal(scopePromptCalled, 1);
    assert.equal(cc.lastInstallOpts.scope, "global");
    assert.equal(reports[0].action, "installed");
  });

  it("filters out undetected adapters from the interactive picker", async function () {
    const cc = makeStubAdapter("claude", {
      detection: { present: true, onPath: true, configPaths: {} },
    });
    const other = makeStubAdapter("other", {
      detection: { present: false, onPath: false, configPaths: {} },
    });
    let offered;
    await runInstallAgents(
      { force: false, yes: false, "dry-run": false },
      {
        adapters: [cc, other],
        isTTY: () => true,
        prompts: {
          pickAgents: async (avail) => {
            offered = avail.map((a) => a.id);
            return ["claude"];
          },
          pickScope: async () => "project",
        },
      }
    );
    assert.deepEqual(offered, ["claude"]);
    assert.equal(cc.calls.install, 1);
    assert.equal(other.calls.install, 0);
  });

  it("'dry-run' summary surfaces in reports", async function () {
    const cc = makeStubAdapter("claude", {
      report: { adapterId: "claude", scope: "project", action: "dry-run" },
    });
    const reports = await runInstallAgents(
      { agent: ["claude"], scope: "project", force: false, yes: true, "dry-run": true },
      { adapters: [cc], isTTY: () => false }
    );
    assert.equal(reports[0].action, "dry-run");
    assert.equal(cc.lastInstallOpts.dryRun, true);
  });

  it("degrades --scope project to global for adapters that don't support project scope", async function () {
    const globalOnlyAgent = {
      id: "global-only",
      displayName: "Global Only",
      calls: { install: 0 },
      supportsScopes: () => ["global"],
      async detect() { return { present: true, onPath: true, configPaths: {} }; },
      async getInstallState() { return { installed: false }; },
      async install(opts) {
        this.calls.install++;
        this.lastInstallOpts = opts;
        return { adapterId: "global-only", scope: opts.scope, action: "installed" };
      },
    };
    const logs = [];
    const reports = await runInstallAgents(
      { agent: ["global-only"], scope: "project", force: false, yes: true, "dry-run": false },
      { adapters: [globalOnlyAgent], isTTY: () => false, logger: (m) => logs.push(m) }
    );
    // Install was called with scope=global even though user asked for project
    assert.equal(globalOnlyAgent.lastInstallOpts.scope, "global");
    // Warning was logged
    assert.ok(
      logs.some((l) => /project|degrad|global/i.test(l) && /global.only|global only/i.test(l)),
      `expected a scope-degradation warning; got: ${JSON.stringify(logs)}`
    );
    // Report carries a note explaining the degradation
    const report = reports[0];
    assert.ok(
      (report.notes || []).some((n) => /project|global/i.test(n)),
      `expected notes to explain degradation; got: ${JSON.stringify(report.notes)}`
    );
  });

  it("does not degrade when the adapter supports the requested scope", async function () {
    const bothScopesAgent = {
      id: "both",
      displayName: "Both Scopes",
      supportsScopes: () => ["global", "project"],
      async detect() { return { present: true, onPath: true, configPaths: {} }; },
      async getInstallState() { return { installed: false }; },
      async install(opts) {
        this.lastInstallOpts = opts;
        return { adapterId: "both", scope: opts.scope, action: "installed" };
      },
    };
    await runInstallAgents(
      { agent: ["both"], scope: "project", force: false, yes: true, "dry-run": false },
      { adapters: [bothScopesAgent], isTTY: () => false }
    );
    assert.equal(bothScopesAgent.lastInstallOpts.scope, "project");
  });

  it("mixed adapters with --scope project: each gets its effective scope", async function () {
    const globalOnly = {
      id: "global-only", displayName: "Global Only",
      supportsScopes: () => ["global"],
      async detect() { return { present: true, onPath: true, configPaths: {} }; },
      async getInstallState() { return { installed: false }; },
      async install(opts) { this.lastScope = opts.scope; return { adapterId: "global-only", scope: opts.scope, action: "installed" }; },
    };
    const both = {
      id: "both", displayName: "Both",
      supportsScopes: () => ["global", "project"],
      async detect() { return { present: true, onPath: true, configPaths: {} }; },
      async getInstallState() { return { installed: false }; },
      async install(opts) { this.lastScope = opts.scope; return { adapterId: "both", scope: opts.scope, action: "installed" }; },
    };
    await runInstallAgents(
      { agent: ["global-only", "both"], scope: "project", force: false, yes: true, "dry-run": false },
      { adapters: [globalOnly, both], isTTY: () => false }
    );
    assert.equal(globalOnly.lastScope, "global");   // degraded
    assert.equal(both.lastScope, "project");        // respected
  });

  it("one adapter's install failure does not block the remaining adapters", async function () {
    const failing = makeStubAdapter("failing");
    failing.install = async function () {
      this.calls.install++;
      throw new Error("simulated install failure");
    };
    const ok1 = makeStubAdapter("ok-one");
    const ok2 = makeStubAdapter("ok-two");
    const logs = [];
    await assert.rejects(
      runInstallAgents(
        {
          agent: ["failing", "ok-one", "ok-two"],
          scope: "project",
          force: false,
          yes: true,
          "dry-run": false,
        },
        { adapters: [failing, ok1, ok2], isTTY: () => false, logger: (m) => logs.push(m) }
      ),
      /failing/i
    );
    // Every adapter got its turn — the first one's throw did not abort the loop.
    assert.equal(failing.calls.install, 1);
    assert.equal(ok1.calls.install, 1);
    assert.equal(ok2.calls.install, 1);
    assert.ok(
      logs.some((l) => /Couldn't install for failing:.*simulated install failure/.test(l)),
      `expected a "Couldn't install for ..." log entry; got: ${JSON.stringify(logs)}`
    );
  });

  it("reports 'no detected agents' cleanly (no throw, empty reports)", async function () {
    const cc = makeStubAdapter("claude", {
      detection: { present: false, onPath: false, configPaths: {} },
    });
    const logged = [];
    const reports = await runInstallAgents(
      { force: false, yes: false, "dry-run": false },
      {
        adapters: [cc],
        isTTY: () => true,
        logger: (m) => logged.push(m),
        prompts: {
          pickAgents: async () => { throw new Error("should not prompt"); },
          pickScope: async () => { throw new Error("should not prompt"); },
        },
      }
    );
    assert.deepEqual(reports, []);
    assert.ok(
      logged.some((l) => /Couldn't find a supported coding agent/.test(l)),
      `expected a no-agents log; got: ${JSON.stringify(logged)}`
    );
  });

  it("TTY without a prompts implementation throws when resolving agents interactively", async function () {
    // isTTY:true but no `prompts` passed in deps — resolveTargetAgents must
    // throw its own actionable error rather than crash on `ctx.prompts.pickAgents`.
    const cc = makeStubAdapter("claude");
    await assert.rejects(
      runInstallAgents(
        { force: false, yes: false, "dry-run": false },
        { adapters: [cc], isTTY: () => true }
      ),
      /prompts|--agent/i
    );
  });

  it("non-TTY throws when the scope intersection has more than one common scope", async function () {
    // Two adapters that BOTH support {global, project} give an intersection
    // of length 2 — resolveScope must fall through past the length===0 and
    // length===1 short-circuits into the interactive-picker path, where
    // isTTY:false makes it throw its own actionable error instead of
    // crashing on `ctx.prompts.pickScope`. No --scope and no --yes so
    // runInstallAgents doesn't short-circuit before reaching resolveScope.
    const cc = makeStubAdapter("claude");
    const other = makeStubAdapter("other");
    await assert.rejects(
      runInstallAgents(
        { agent: ["claude", "other"], force: false, yes: false, "dry-run": false },
        { adapters: [cc, other], isTTY: () => false }
      ),
      /tty|--scope/i
    );
  });

  it("TTY without a prompts implementation throws when resolving scope interactively", async function () {
    // Same multi-scope intersection as above, but isTTY:true with no
    // `prompts` supplied — resolveScope must throw its own actionable error
    // instead of crashing on `ctx.prompts.pickScope`.
    const cc = makeStubAdapter("claude");
    const other = makeStubAdapter("other");
    await assert.rejects(
      runInstallAgents(
        { agent: ["claude", "other"], force: false, yes: false, "dry-run": false },
        { adapters: [cc, other], isTTY: () => true }
      ),
      /prompts|--scope/i
    );
  });

  it("prompts for scope when the chosen adapters' supported scopes only partially overlap", async function () {
    // Three-plus adapters whose scope intersection has to actually run through
    // the reduce() with more than one adapter narrowing it down to exactly
    // one common scope — exercises the multi-adapter intersection branch
    // (as opposed to the two-adapter cases covered elsewhere).
    const bothA = makeStubAdapter("both-a");
    const bothB = makeStubAdapter("both-b");
    const globalOnly = makeStubAdapter("global-only", {});
    globalOnly.supportsScopes = () => ["global"];
    const reports = await runInstallAgents(
      {
        agent: ["both-a", "both-b", "global-only"],
        force: false,
        yes: false,
        "dry-run": false,
      },
      { adapters: [bothA, bothB, globalOnly], isTTY: () => false }
    );
    // Intersection of {global,project} ∩ {global,project} ∩ {global} = {global}
    // → resolveScope returns "global" without needing to prompt.
    assert.equal(bothA.lastInstallOpts.scope, "global");
    assert.equal(bothB.lastInstallOpts.scope, "global");
    assert.equal(globalOnly.lastInstallOpts.scope, "global");
    assert.equal(reports.length, 3);
  });

  it("summarizeReport renders every InstallReport action variant in the logged summary line", async function () {
    // Each `install()` call below returns a different `action` value so the
    // logger captures summarizeReport()'s full switch — including the
    // 'updated' / 'already-up-to-date' / 'forced' / 'fallback' / unknown
    // (default) cases that the other orchestration tests don't happen to hit.
    const actions = ["updated", "already-up-to-date", "forced", "fallback", "some-future-action"];
    const adapters = actions.map((action, i) =>
      makeStubAdapter(`agent-${i}`, {
        report: { adapterId: `agent-${i}`, scope: "project", action, installedVersion: "1.2.3" },
      })
    );
    const logs = [];
    await runInstallAgents(
      {
        agent: adapters.map((a) => a.id),
        scope: "project",
        force: false,
        yes: true,
        "dry-run": false,
      },
      { adapters, isTTY: () => false, logger: (m) => logs.push(m) }
    );
    const summaryLines = logs.filter((l) => typeof l === "string" && l.startsWith("  "));
    assert.ok(summaryLines.some((l) => /updated.*1\.2\.3/.test(l)), `missing 'updated'; got: ${JSON.stringify(summaryLines)}`);
    assert.ok(summaryLines.some((l) => /already up to date.*1\.2\.3/.test(l)), `missing 'already-up-to-date'; got: ${JSON.stringify(summaryLines)}`);
    assert.ok(summaryLines.some((l) => /forced reinstall.*1\.2\.3/.test(l)), `missing 'forced'; got: ${JSON.stringify(summaryLines)}`);
    assert.ok(summaryLines.some((l) => /wrote settings\.json fallback.*1\.2\.3/.test(l)), `missing 'fallback'; got: ${JSON.stringify(summaryLines)}`);
    assert.ok(summaryLines.some((l) => /some-future-action.*1\.2\.3/.test(l)), `missing default-case fallthrough; got: ${JSON.stringify(summaryLines)}`);
  });

  it("uses the built-in default logger (console.log/console.error) when none is injected", async function () {
    // No `logger` in deps -> defaultLogger's `level === "error"` branch (an
    // install failure) and its `else` branch (a normal info log) both run.
    // Stub console.log/console.error to keep the test's own output quiet
    // rather than asserting on real stdout.
    const originalLog = console.log;
    const originalError = console.error;
    const logged = [];
    const errored = [];
    console.log = (...args) => logged.push(args.join(" "));
    console.error = (...args) => errored.push(args.join(" "));
    try {
      const ok = makeStubAdapter("ok");
      const failing = makeStubAdapter("failing");
      failing.install = async function () {
        throw new Error("simulated failure via default logger");
      };
      await assert.rejects(
        runInstallAgents(
          { agent: ["ok", "failing"], scope: "project", force: false, yes: true, "dry-run": false },
          { adapters: [ok, failing], isTTY: () => false }
        ),
        /failing/i
      );
      assert.ok(logged.length > 0, "expected the default logger to write to console.log");
      assert.ok(
        errored.some((l) => /Couldn't install for failing:.*simulated failure via default logger/.test(l)),
        `expected the default logger to write the failure to console.error; got: ${JSON.stringify(errored)}`
      );
    } finally {
      console.log = originalLog;
      console.error = originalError;
    }
  });

  it("stringifies a non-Error thrown value in the install-failure log", async function () {
    // `err instanceof Error ? err.message : String(err)` — the else branch,
    // for an adapter that throws a plain string instead of an Error.
    const failing = makeStubAdapter("failing");
    failing.install = async function () {
      throw "a plain string rejection";
    };
    const logs = [];
    await assert.rejects(
      runInstallAgents(
        { agent: ["failing"], scope: "project", force: false, yes: true, "dry-run": false },
        { adapters: [failing], isTTY: () => false, logger: (m) => logs.push(m) }
      ),
      /failing/i
    );
    assert.ok(
      logs.some((l) => /Couldn't install for failing:.*a plain string rejection/.test(l)),
      `expected the stringified non-Error value in the log; got: ${JSON.stringify(logs)}`
    );
  });

  it("drops a duplicate --agent id instead of installing it twice", async function () {
    const cc = makeStubAdapter("claude");
    const reports = await runInstallAgents(
      { agent: ["claude", "claude"], scope: "project", force: false, yes: true, "dry-run": false },
      { adapters: [cc], isTTY: () => false }
    );
    assert.equal(cc.calls.install, 1, "expected a duplicated --agent id to install only once");
    assert.equal(reports.length, 1);
  });

  it("resolveScope returns 'global' when the chosen adapters share no common scope at all", async function () {
    // Fully disjoint supportsScopes() (no --scope, no --yes) — the
    // intersection is empty, so resolveScope must return "global" directly
    // rather than falling through to the interactive picker.
    const globalOnly = makeStubAdapter("global-only", {});
    globalOnly.supportsScopes = () => ["global"];
    const projectOnly = makeStubAdapter("project-only", {});
    projectOnly.supportsScopes = () => ["project"];
    const reports = await runInstallAgents(
      { agent: ["global-only", "project-only"], force: false, yes: false, "dry-run": false },
      { adapters: [globalOnly, projectOnly], isTTY: () => false }
    );
    // Both degrade to their own effective scope from the "global" pick.
    assert.equal(globalOnly.lastInstallOpts.scope, "global");
    assert.equal(projectOnly.lastInstallOpts.scope, "project"); // degraded from global
    assert.equal(reports.length, 2);
  });
});

describe("install-agents end-to-end (compiled CLI, settings-file fallback)", function () {
  const cliPath = path.resolve("bin/doc-detective.js");
  let workDir;
  let emptyBinDir;

  beforeEach(function () {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-e2e-"));
    emptyBinDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-empty-path-"));
  });

  afterEach(function () {
    for (const d of [workDir, emptyBinDir]) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
    }
  });

  function runCli(extraArgs) {
    return new Promise((resolve, reject) => {
      // Minimal whitelist PATH: just the Node runtime dir and a scratch dir
      // we control. Directory-name filtering would miss globally-installed
      // `claude` binaries in /usr/local/bin or ~/.npm-global/bin, which are
      // the common install layout. With this PATH the adapter always falls
      // into Path B (settings-file fallback) — the branch this test asserts.
      const sanitizedPath = [emptyBinDir, path.dirname(process.execPath)].join(path.delimiter);

      const env = {
        ...process.env,
        PATH: sanitizedPath,
        // Redirect HOME so a missing claude binary writes into our temp dir
        // instead of the developer's real ~/.claude.
        HOME: workDir,
        USERPROFILE: workDir,
      };

      const child = childSpawn(process.execPath, [cliPath, "install", "agents", ...extraArgs], {
        cwd: workDir,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (c) => (stdout += c.toString()));
      child.stderr.on("data", (c) => (stderr += c.toString()));
      child.on("close", (code) => resolve({ code, stdout, stderr }));
      child.on("error", reject);
    });
  }

  it("writes ./.claude/settings.json under --scope project --yes", async function () {
    this.timeout(15000);
    const { code, stdout, stderr } = await runCli([
      "--agent", "claude",
      "--scope", "project",
      "--yes",
    ]);
    assert.equal(code, 0, `CLI exited with ${code}. stdout=${stdout}\nstderr=${stderr}`);
    const settingsPath = path.join(workDir, ".claude", "settings.json");
    assert.equal(fs.existsSync(settingsPath), true, `expected ${settingsPath} to exist`);
    const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    assert.equal(parsed.enabledPlugins["doc-detective@doc-detective"], true);
    assert.ok(parsed.extraKnownMarketplaces["doc-detective"]);
  });

  it("--dry-run does not create settings.json", async function () {
    this.timeout(15000);
    const { code } = await runCli([
      "--agent", "claude",
      "--scope", "project",
      "--yes",
      "--dry-run",
    ]);
    assert.equal(code, 0);
    assert.equal(fs.existsSync(path.join(workDir, ".claude", "settings.json")), false);
  });

  // Gemini isn't on the sanitized PATH, so its install fails while Claude's
  // settings-file fallback succeeds: a deterministic partial failure.
  it("--json still prints the reports that succeeded when another adapter fails (#1254)", async function () {
    this.timeout(15000);
    const { code, stdout, stderr } = await runCli([
      "--agent", "claude,gemini",
      "--scope", "project",
      "--yes",
      "--json",
    ]);
    assert.notEqual(code, 0, `expected a nonzero exit. stderr=${stderr}`);
    const reports = JSON.parse(stdout);
    assert.deepEqual(reports.map((r) => r.adapterId), ["claude"]);
    assert.match(stderr, /Couldn't install for these agents: Gemini CLI/);
  });

  it("--quiet prints nothing to stdout (#1260)", async function () {
    this.timeout(15000);
    const { code, stdout, stderr } = await runCli([
      "--agent", "claude",
      "--scope", "project",
      "--yes",
      "--quiet",
    ]);
    assert.equal(code, 0, `stderr=${stderr}`);
    assert.equal(stdout, "");
  });

  it("hides debug lines unless --debug is set (#1260)", async function () {
    this.timeout(15000);
    const args = ["--agent", "gemini", "--scope", "global", "--yes"];
    const plain = await runCli(args);
    assert.doesNotMatch(plain.stdout + plain.stderr, /Running: gemini/);
    const debug = await runCli([...args, "--debug"]);
    assert.match(debug.stdout + debug.stderr, /Running: gemini/);
  });

  it("--json renders the scope prompt to stderr, so stdout stays JSON (#1261)", async function () {
    this.timeout(15000);
    const env = {
      ...process.env,
      PATH: [emptyBinDir, path.dirname(process.execPath)].join(path.delimiter),
      HOME: workDir,
      USERPROFILE: workDir,
    };
    delete env.DOC_DETECTIVE_NO_INPUT;
    // Pretend stdin is a terminal so the runner prompts; inquirer reads the
    // Enter keypress from the pipe.
    const fakeTty =
      "data:text/javascript,process.stdin.isTTY=true;process.stdin.setRawMode=()=>process.stdin;";
    const { code, stdout, stderr } = await new Promise((resolve, reject) => {
      const child = childSpawn(
        process.execPath,
        ["--import", fakeTty, cliPath, "install", "agents", "--agent", "claude,codex", "--json", "--dry-run"],
        { cwd: workDir, env, stdio: ["pipe", "pipe", "pipe"] }
      );
      let out = "";
      let err = "";
      let answered = false;
      const answer = () => {
        if (!answered && /Install scope\?/.test(out + err)) {
          answered = true;
          child.stdin.write("\r");
        }
      };
      child.stdout.on("data", (c) => { out += c.toString(); answer(); });
      child.stderr.on("data", (c) => { err += c.toString(); answer(); });
      child.on("close", (c) => resolve({ code: c, stdout: out, stderr: err }));
      child.on("error", reject);
    });
    assert.equal(code, 0, `stderr=${stderr}`);
    assert.match(stderr, /Install scope\?/);
    const reports = JSON.parse(stdout);
    assert.deepEqual(reports.map((r) => r.adapterId), ["claude", "codex"]);
  });
});

describe("prompts module", function () {
  let prompts;

  before(async function () {
    prompts = await import("../dist/agents/prompts.js");
  });

  it("exports pickAgents, pickScope, confirmForce, createPrompts", function () {
    assert.equal(typeof prompts.pickAgents, "function");
    assert.equal(typeof prompts.pickScope, "function");
    assert.equal(typeof prompts.confirmForce, "function");
    assert.equal(typeof prompts.createPrompts, "function");
  });

  it("createPrompts() returns an object with pickAgents/pickScope methods", function () {
    const p = prompts.createPrompts();
    assert.equal(typeof p.pickAgents, "function");
    assert.equal(typeof p.pickScope, "function");
  });
});



