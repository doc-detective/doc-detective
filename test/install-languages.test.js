import { expect } from "chai";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { installLanguages, unknownLanguageMessage } from "../dist/runtime/languageInstaller.js";
import { ToolchainError } from "../dist/runtime/toolchains.js";

function fakes() {
  const calls = { install: [], mise: [] };
  return {
    calls,
    deps: {
      installToolchain: async (tool, options) => {
        calls.install.push({ tool, force: options.force });
        return { tool, version: "1.0.0", binDirs: [], env: {}, commands: {} };
      },
      miseEnv: async (tools, options) => {
        calls.mise.push(...tools);
        calls.miseForce = options?.force;
        return { binDirs: [], env: {} };
      },
    },
  };
}

describe("installLanguages", function () {
  let cacheDir;
  beforeEach(() => (cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-langs-"))));
  afterEach(() => fs.rmSync(cacheDir, { recursive: true, force: true }));

  it("installs every built-in language's toolchain once by default, and none for bash, javascript, or typescript", async function () {
    const { calls, deps } = fakes();
    const { reports, unknown } = await installLanguages({ cacheDir, deps });
    expect(unknown).to.deep.equal([]);
    const tools = calls.install.map((c) => c.tool).sort();
    expect(tools).to.deep.equal(["dotnet", "go", "java", "kotlin", "php", "powershell", "python", "ruby", "rust", "zig"]);
    expect(reports.every((r) => r.kind === "tool" && r.installedVersion === "1.0.0")).to.equal(true);
  });

  it("takes short names and dedupes shared toolchains", async function () {
    const { calls, deps } = fakes();
    await installLanguages({ names: ["kt", "java", "c", "cpp"], cacheDir, deps });
    expect(calls.install.map((c) => c.tool)).to.deep.equal(["kotlin", "java", "zig"]);
  });

  it("installs a codeLanguages key's `tools` with mise", async function () {
    const { calls, deps } = fakes();
    const codeLanguages = { elixir: { file: "main.exs", run: "elixir {file}", tools: ["erlang@27", "elixir@1.18"] } };
    const { reports } = await installLanguages({ names: ["elixir"], codeLanguages, cacheDir, deps });
    expect(calls.mise).to.deep.equal(["erlang@27", "elixir@1.18"]);
    expect(reports.map((r) => [r.assetId, r.action])).to.deep.equal([["erlang@27", "installed"], ["elixir@1.18", "installed"]]);
  });

  it("returns unknown names, including a codeLanguages key without `tools`, and installs nothing", async function () {
    const { calls, deps } = fakes();
    const codeLanguages = { lua: { file: "main.lua", run: "lua {file}" } };
    const { reports, unknown } = await installLanguages({ names: ["go", "kotln", "lua"], codeLanguages, cacheDir, deps });
    expect(unknown).to.deep.equal(["kotln", "lua"]);
    expect(reports).to.deep.equal([]);
    expect(calls.install).to.deep.equal([]);
  });

  it("reports a dry run without installing", async function () {
    const { calls, deps } = fakes();
    const { reports } = await installLanguages({ names: ["go"], dryRun: true, cacheDir, deps });
    expect(reports).to.deep.equal([{ kind: "tool", assetId: "go", action: "dry-run" }]);
    expect(calls.install).to.deep.equal([]);
  });

  it("passes --force through", async function () {
    const { calls, deps } = fakes();
    await installLanguages({ names: ["go"], force: true, cacheDir, deps });
    expect(calls.install).to.deep.equal([{ tool: "go", force: true }]);
  });

  it("passes --force through to mise tools", async function () {
    const { calls, deps } = fakes();
    const { reports } = await installLanguages({
      names: ["lua"],
      force: true,
      cacheDir,
      codeLanguages: { lua: { file: "main.lua", run: "lua {file}", tools: ["lua@5.4"] } },
      deps,
    });
    expect(calls.miseForce).to.equal(true);
    expect(reports).to.deep.equal([{ kind: "tool", assetId: "lua@5.4", action: "forced" }]);
  });

  it("falls back to mise where there's no pin, and reports other failures", async function () {
    const { calls, deps } = fakes();
    deps.installToolchain = async (tool) => {
      if (tool === "ruby") throw new ToolchainError("NO_PIN", "Couldn't find a pinned Ruby.");
      throw new ToolchainError("DOWNLOAD", "Couldn't download PHP 8.4.", "couldn't download PHP 8.4: offline");
    };
    const { reports } = await installLanguages({ names: ["ruby", "php"], cacheDir, deps });
    expect(calls.mise).to.deep.equal(["ruby@4.0"]);
    expect(reports).to.deep.equal([
      { kind: "tool", assetId: "ruby@4.0", action: "installed" },
      { kind: "tool", assetId: "php", action: "failed", notes: ["couldn't download PHP 8.4: offline"] },
    ]);
  });

  it("counts the PowerShell Windows ships, which has no pin there, as installed", async function () {
    const { deps } = fakes();
    deps.platform = "win32";
    deps.installToolchain = async () => {
      throw new ToolchainError("NO_PIN", "Doc Detective has no PowerShell build for win32-x64.");
    };
    const { reports } = await installLanguages({ names: ["powershell"], cacheDir, deps });
    expect(reports).to.deep.equal([
      { kind: "tool", assetId: "powershell", action: "already-up-to-date", notes: ["Windows ships PowerShell."] },
    ]);
  });

  it("reports a mise tool already in the cache as up to date", async function () {
    const { deps } = fakes();
    const installs = path.join(cacheDir, "tools", "mise-data", "data", "installs", "lua");
    deps.miseEnv = async () => {
      fs.mkdirSync(path.join(installs, "5.4.7"), { recursive: true });
      return { binDirs: [], env: {} };
    };
    const codeLanguages = { lua: { file: "main.lua", run: "lua {file}", tools: ["lua@5.4"] } };
    const first = await installLanguages({ names: ["lua"], codeLanguages, cacheDir, deps });
    const second = await installLanguages({ names: ["lua"], codeLanguages, cacheDir, deps });
    expect([first, second].map((r) => r.reports[0].action)).to.deep.equal(["installed", "already-up-to-date"]);
  });

  it("reports a pinned toolchain as installed when its install record couldn't be written", async function () {
    const { deps } = fakes();
    const { reports } = await installLanguages({ names: ["go"], cacheDir, deps });
    expect(reports[0].action).to.equal("installed");
  });

  it("names every built-in in the unknown-language message", function () {
    expect(unknownLanguageMessage("kotln")).to.match(
      /^Couldn't install `kotln`\. Use a built-in language \(`bash`, `c`, .*`typescript`\) or a `codeLanguages` key that sets `tools`\.$/
    );
  });
});

describe("CLI install languages", function () {
  this.timeout(20000);
  const run = (args) =>
    spawnSync(process.execPath, [path.resolve("bin/doc-detective.js"), ...args], {
      env: { ...process.env, DOC_DETECTIVE_SKIP_AUTO_UPDATE: "1" },
      encoding: "utf8",
    });

  it("`install languages go --dry-run` reports a dry run", function () {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-cli-langs-"));
    try {
      const r = run(["install", "languages", "go", "--dry-run", "--cache-dir", tmp]);
      expect(r.status, r.stderr).to.equal(0);
      expect(r.stdout).to.include("[tool] go — dry-run");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("`install languages kotln` is a usage error naming the built-ins", function () {
    const r = run(["install", "languages", "kotln", "--dry-run"]);
    expect(r.status).to.equal(2);
    expect(r.stderr).to.include("Couldn't install `kotln`. Use a built-in language (`bash`, `c`,");
  });

  it("`install languages --dry-run --json` prints the reports as JSON", function () {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-cli-langs-"));
    try {
      const r = run(["install", "languages", "py", "--dry-run", "--json", "--cache-dir", tmp]);
      expect(r.status, r.stderr).to.equal(0);
      expect(JSON.parse(r.stdout)).to.deep.equal([{ kind: "tool", assetId: "python", action: "dry-run" }]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
