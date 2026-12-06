// Hermetic tests for the mise wrapper (ADR 01260). The pinned mise binary is
// "installed" through injected deps; mise's own runs are faked.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { miseEnv } from "../dist/runtime/mise.js";

const pathOf = (env) => env[Object.keys(env).find((k) => k.toUpperCase() === "PATH")] ?? "";
const url = "https://x/mise.tar.gz";
const PINS = {
  mise: { version: "2026.12.3", platforms: { "linux-x64": [{ url, sha256: crypto.createHash("sha256").update(url).digest("hex"), size: 1 }] } },
};

function makeDeps(onMise) {
  const calls = [];
  return {
    calls,
    deps: {
      pins: PINS,
      download: async (u, dest) => fs.writeFileSync(dest, u),
      extract: async (archive, dest) => {
        fs.mkdirSync(path.join(dest, "mise", "bin"), { recursive: true });
        fs.writeFileSync(path.join(dest, "mise", "bin", "mise"), "");
      },
      run: async (cmd, args, env, timeoutMs) => {
        if (args[0] === "--version") return { code: 0, stdout: "2026.12.3", stderr: "" };
        calls.push({ args, env, timeoutMs });
        return onMise(args, env);
      },
    },
  };
}

describe("runtime/mise", function () {
  let cacheDir;
  beforeEach(function () {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-mise-"));
  });
  afterEach(function () {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });

  const opts = (deps) => ({ cacheDir, platform: "linux", arch: "x64", deps });
  // A folder mise installed into, under the data folder Doc Detective gives it.
  const inst = (rel) => path.join(cacheDir, "tools", "mise-data", "data", "installs", ...rel.split("/"));

  it("installs the tools, then returns the PATH entries and variables mise adds", async function () {
    const { deps, calls } = makeDeps((args, env) => {
      if (args[0] === "install") return { code: 0, stdout: "", stderr: "" };
      const PATH = [inst("lua/5.4/bin"), inst("x/1/bin"), pathOf(env)].join(path.delimiter);
      return { code: 0, stdout: JSON.stringify({ PATH, LUA_INIT: "x" }), stderr: "" };
    });
    const result = await miseEnv(["lua@5.4", "x@1"], opts(deps));
    assert.deepEqual(result, { binDirs: [inst("lua/5.4/bin"), inst("x/1/bin")], env: { LUA_INIT: "x" } });
    assert.deepEqual(calls.map((c) => c.args), [
      ["install", "lua@5.4", "x@1"],
      ["env", "--json", "lua@5.4", "x@1"],
    ]);
    const data = path.join(cacheDir, "tools", "mise-data");
    const env = calls[0].env;
    assert.equal(env.MISE_DATA_DIR, path.join(data, "data"));
    assert.equal(env.MISE_CACHE_DIR, path.join(data, "cache"));
    assert.equal(env.MISE_CONFIG_DIR, path.join(data, "config"));
    assert.equal(env.MISE_STATE_DIR, path.join(data, "state"));
    assert.equal(env.MISE_NO_CONFIG, "1");
    assert.equal(env.MISE_YES, "1");
    assert.equal(env.MISE_ALL_COMPILE, "false");
    assert.equal(env.CARGO_HOME, path.join(data, "data", "cargo"));
    assert.equal(env.RUSTUP_HOME, path.join(data, "data", "rustup"));
  });

  it("skips mise install and stays offline when every tool is already installed", async function () {
    fs.mkdirSync(inst("ruby/4.0"), { recursive: true });
    const { deps, calls } = makeDeps((args, env) => ({ code: 0, stdout: JSON.stringify({ PATH: [inst("ruby/4.0/bin"), pathOf(env)].join(path.delimiter) }), stderr: "" }));
    const result = await miseEnv(["ruby@4.0"], opts(deps));
    assert.deepEqual(calls.map((c) => c.args), [["env", "--json", "ruby@4.0"]]);
    assert.equal(calls[0].env.MISE_OFFLINE, "1");
    assert.deepEqual(result.binDirs, [inst("ruby/4.0/bin")]);
  });

  it("counts a tool as installed from its full version folder alone", async function () {
    fs.mkdirSync(inst("java/temurin-21.0.6+7"), { recursive: true });
    fs.mkdirSync(inst("go/1.270.1"), { recursive: true });
    const { deps, calls } = makeDeps((args, env) =>
      args[0] === "install" ? { code: 0, stdout: "", stderr: "" } : { code: 0, stdout: JSON.stringify({ PATH: pathOf(env) }), stderr: "" }
    );
    await miseEnv(["java@temurin-21"], opts(deps));
    assert.deepEqual(calls.map((c) => c.args[0]), ["env"]);
    // A longer version that only shares the prefix isn't a match.
    await miseEnv(["go@1.27"], opts(deps));
    assert.deepEqual(calls.map((c) => c.args[0]), ["env", "install", "env"]);
  });

  it("gives mise install more time than a version check", async function () {
    const { deps, calls } = makeDeps((args, env) =>
      args[0] === "install" ? { code: 0, stdout: "", stderr: "" } : { code: 0, stdout: JSON.stringify({ PATH: pathOf(env) }), stderr: "" }
    );
    await miseEnv(["lua@5.4"], opts(deps));
    assert.ok(calls[0].timeoutMs >= 30 * 60_000);
  });

  it("installs online when the offline environment fails, as after an interrupted install", async function () {
    fs.mkdirSync(inst("lua/5.4.7"), { recursive: true });
    const { deps, calls } = makeDeps((args, env) => {
      if (args[0] === "env" && env.MISE_OFFLINE) return { code: 1, stdout: "", stderr: "mise ERROR lua@5.4 is not installed" };
      if (args[0] === "install") return { code: 0, stdout: "", stderr: "" };
      return { code: 0, stdout: JSON.stringify({ PATH: [inst("lua/5.4.7/bin"), pathOf(env)].join(path.delimiter) }), stderr: "" };
    });
    const result = await miseEnv(["lua@5.4"], opts(deps));
    assert.deepEqual(calls.map((c) => c.args[0]), ["env", "install", "env"]);
    assert.deepEqual(result.binDirs, [inst("lua/5.4.7/bin")]);
  });

  it("remembers the environment for the same tool list", async function () {
    const { deps, calls } = makeDeps((args, env) =>
      args[0] === "install" ? { code: 0, stdout: "", stderr: "" } : { code: 0, stdout: JSON.stringify({ PATH: pathOf(env) }), stderr: "" }
    );
    await miseEnv(["lua@5.4"], opts(deps));
    await miseEnv(["lua@5.4"], opts(deps));
    assert.equal(calls.length, 2);
  });

  it("keeps a mise folder first even when the inherited PATH already holds it", async function () {
    const prior = process.env.PATH;
    process.env.PATH = ["/sys/bin", inst("go/1/bin")].join(path.delimiter);
    try {
      const { deps } = makeDeps((args, env) =>
        args[0] === "install"
          ? { code: 0, stdout: "", stderr: "" }
          : { code: 0, stdout: JSON.stringify({ PATH: [inst("go/1/bin"), "/sys/bin"].join(path.delimiter) }), stderr: "" }
      );
      const result = await miseEnv(["go@1"], opts(deps));
      assert.deepEqual(result.binDirs, [inst("go/1/bin")]);
    } finally {
      process.env.PATH = prior;
    }
  });

  it("keeps every mise folder when the inherited PATH starts with one of them", async function () {
    const prior = process.env.PATH;
    process.env.PATH = [inst("go/1/bin"), "/sys/bin"].join(path.delimiter);
    try {
      const { deps } = makeDeps((args) =>
        args[0] === "install"
          ? { code: 0, stdout: "", stderr: "" }
          : { code: 0, stdout: JSON.stringify({ PATH: [inst("go/1/bin"), inst("lua/5.4/bin"), "/sys/bin"].join(path.delimiter) }), stderr: "" }
      );
      const result = await miseEnv(["go@1", "lua@5.4"], opts(deps));
      assert.deepEqual(result.binDirs, [inst("go/1/bin"), inst("lua/5.4/bin")]);
    } finally {
      process.env.PATH = prior;
    }
  });

  it("passes --force to mise install, and doesn't reuse a remembered environment", async function () {
    const { deps, calls } = makeDeps((args, env) =>
      args[0] === "install" ? { code: 0, stdout: "", stderr: "" } : { code: 0, stdout: JSON.stringify({ PATH: pathOf(env) }), stderr: "" }
    );
    await miseEnv(["lua@5.3"], opts(deps));
    await miseEnv(["lua@5.3"], { ...opts(deps), force: true });
    assert.deepEqual(calls.map((c) => c.args)[2], ["install", "--force", "lua@5.3"]);
  });

  it("names mise's error line when an install fails", async function () {
    const stderr = [
      "mise ✗ nosuchtool@1  0ms · failed: nosuchtool not found in mise tool registry",
      "mise ERROR Failed to install nosuchtool@1: nosuchtool not found in mise tool registry",
      "mise ERROR Version: 2026.12.3 linux-x64 (2026-12-04)",
      "mise ERROR Run with --verbose or MISE_VERBOSE=1 for more information",
    ].join("\n");
    const { deps } = makeDeps(() => ({ code: 1, stdout: "", stderr }));
    await assert.rejects(miseEnv(["nosuchtool@1"], opts(deps)), (error) => {
      assert.equal(error.code, "MISE");
      assert.equal(error.message, "Couldn't install `nosuchtool@1` with mise: nosuchtool not found in mise tool registry.");
      return true;
    });
  });

  it("falls back to the exit code when mise prints no error line", async function () {
    const { deps } = makeDeps(() => ({ code: 3, stdout: "", stderr: "" }));
    await assert.rejects(miseEnv(["lua@5.4"], opts(deps)), {
      message: "Couldn't install `lua@5.4` with mise: mise exited with code 3.",
    });
  });
});
