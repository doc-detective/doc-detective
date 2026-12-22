import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { _resetCacheForTests } from "../dist/runtime/heavyDeps.js";
import {
  probePtyAllocation,
  assertConptyAllocatable,
  ensurePtyBackendOnDisk,
  PTY_PROBE_TIMEOUT_MS,
} from "../dist/core/ptyWatchdog.js";

// A hand-driven fake worker: the test registers handlers via probePtyAllocation,
// then emits events to drive the outcome. `terminated` counts terminate() calls.
function makeFakeWorker() {
  const handlers = { message: [], error: [], exit: [] };
  let terminated = 0;
  return {
    on(event, cb) {
      (handlers[event] ||= []).push(cb);
    },
    terminate() {
      terminated++;
      return Promise.resolve(0);
    },
    emit(event, arg) {
      for (const cb of handlers[event] || []) cb(arg);
    },
    get terminated() {
      return terminated;
    },
  };
}

describe("probePtyAllocation (ConPTY watchdog, issue #501)", function () {
  it("reports healthy when the worker posts { ok: true } and terminates it", async function () {
    const worker = makeFakeWorker();
    const p = probePtyAllocation({
      ptyModulePath: "x",
      timeoutMs: 1000,
      createWorker: () => worker,
    });
    // Handlers are registered synchronously inside probePtyAllocation.
    worker.emit("message", { ok: true });
    const res = await p;
    assert.equal(res.outcome, "healthy");
    assert.equal(worker.terminated, 1);
  });

  it("reports inconclusive (not wedged) when the worker posts { ok: false }", async function () {
    const worker = makeFakeWorker();
    const p = probePtyAllocation({
      ptyModulePath: "x",
      timeoutMs: 1000,
      createWorker: () => worker,
    });
    worker.emit("message", { ok: false, error: "addon can't load in worker" });
    const res = await p;
    assert.equal(res.outcome, "inconclusive");
    assert.match(res.detail, /addon can't load/);
  });

  it("reports inconclusive when the worker emits an error", async function () {
    const worker = makeFakeWorker();
    const p = probePtyAllocation({
      ptyModulePath: "x",
      timeoutMs: 1000,
      createWorker: () => worker,
    });
    worker.emit("error", new Error("boom"));
    const res = await p;
    assert.equal(res.outcome, "inconclusive");
    assert.match(res.detail, /worker-error/);
  });

  it("reports inconclusive when the worker exits without a verdict", async function () {
    const worker = makeFakeWorker();
    const p = probePtyAllocation({
      ptyModulePath: "x",
      timeoutMs: 1000,
      createWorker: () => worker,
    });
    worker.emit("exit", 1);
    const res = await p;
    assert.equal(res.outcome, "inconclusive");
    assert.match(res.detail, /without a result/);
  });

  it("reports WEDGED and terminates the worker when nothing arrives before the budget", async function () {
    const worker = makeFakeWorker();
    const res = await probePtyAllocation({
      ptyModulePath: "x",
      timeoutMs: 20,
      createWorker: () => worker,
    });
    assert.equal(res.outcome, "wedged");
    assert.match(res.detail, /no response in 20ms/);
    assert.equal(worker.terminated, 1);
  });

  it("reports inconclusive (never wedged) when a worker can't even be created", async function () {
    const res = await probePtyAllocation({
      ptyModulePath: "x",
      createWorker: () => {
        throw new Error("workers disabled");
      },
    });
    assert.equal(res.outcome, "inconclusive");
    assert.match(res.detail, /worker-unavailable/);
  });

  it("exposes a sane default budget", function () {
    assert.equal(typeof PTY_PROBE_TIMEOUT_MS, "number");
    assert.ok(PTY_PROBE_TIMEOUT_MS >= 1000);
  });

  it("drives a REAL worker end-to-end and degrades a bad backend path to inconclusive", async function () {
    // Exercises the actual node:worker_threads plumbing + dist/core/ptyProbeWorker.js:
    // a nonexistent backend path makes the worker's dynamic import throw, which it
    // reports as { ok: false } — proving the worker resolves, runs, and messages back
    // without ever spawning a real PTY.
    this.timeout(20000);
    const marker = `dd-no-such-pty-backend-${process.pid}`;
    const res = await probePtyAllocation({
      ptyModulePath: path.join(os.tmpdir(), `${marker}.mjs`),
      timeoutMs: 15000,
    });
    assert.equal(res.outcome, "inconclusive");
    // The detail must carry the (missing) backend path from the worker's own
    // dynamic-import failure — proving main() actually ran inside the worker,
    // not that the worker failed to start (which would also read "inconclusive"
    // but would NOT mention our path). This guards against a regression where
    // the worker silently doesn't execute the probe body.
    assert.match(res.detail, new RegExp(marker));
  });

  it("reports a missing package root as inconclusive, by name", async function () {
    // Make packageRoot() come back undefined: drop its cache and fail every
    // package.json read until the walk gives up.
    _resetCacheForTests();
    const readFileSync = fs.readFileSync;
    fs.readFileSync = (p, ...rest) => {
      if (String(p).endsWith("package.json")) throw new Error("no package.json");
      return readFileSync(p, ...rest);
    };
    let res;
    try {
      res = await probePtyAllocation({ ptyModulePath: "unused" });
    } finally {
      fs.readFileSync = readFileSync;
      _resetCacheForTests();
    }
    assert.equal(res.outcome, "inconclusive");
    assert.match(res.detail, /package root/);
  });
});

// Issue #501's actual mechanism: a mid-run JIT npm install pruned node-pty's
// files from disk while the module stayed loaded (stale resolution + ESM
// caches), and the next pty.spawn froze the process inside a native wait. The
// gate must therefore verify the backend is PHYSICALLY on disk before any
// spawn, and self-heal (force reinstall) when it isn't — never proceed onto a
// stale in-memory module whose support files are gone.
describe("ensurePtyBackendOnDisk (stale-module self-heal, #501)", function () {
  it("returns the resolved path untouched when it exists on disk", async function () {
    let reinstalls = 0;
    const p = await ensurePtyBackendOnDisk({
      resolvePath: () => "C:/cache/pty/lib/index.js",
      exists: () => true,
      reinstall: async () => {
        reinstalls++;
      },
    });
    assert.equal(p, "C:/cache/pty/lib/index.js");
    assert.equal(reinstalls, 0);
  });

  it("heals a stale resolution (path resolves but files are gone) by force-reinstalling", async function () {
    // First resolution returns the stale cached path whose files were pruned;
    // after the reinstall the same path exists again.
    let reinstalls = 0;
    let onDisk = false;
    const p = await ensurePtyBackendOnDisk({
      resolvePath: () => "C:/cache/pty/lib/index.js",
      exists: () => onDisk,
      reinstall: async () => {
        reinstalls++;
        onDisk = true;
      },
    });
    assert.equal(p, "C:/cache/pty/lib/index.js");
    assert.equal(reinstalls, 1);
  });

  it("heals an unresolvable backend when the reinstall makes it resolvable", async function () {
    let resolved = null;
    const p = await ensurePtyBackendOnDisk({
      resolvePath: () => resolved,
      exists: () => resolved !== null,
      reinstall: async () => {
        resolved = "C:/cache/pty/lib/index.js";
      },
    });
    assert.equal(p, "C:/cache/pty/lib/index.js");
  });

  it("throws NODE_PTY_UNAVAILABLE (never proceeds) when the files are gone and the reinstall fails", async function () {
    await assert.rejects(
      ensurePtyBackendOnDisk({
        resolvePath: () => "C:/cache/pty/lib/index.js",
        exists: () => false,
        reinstall: async () => {
          throw new Error("npm offline");
        },
      }),
      (err) => {
        assert.equal(err.code, "NODE_PTY_UNAVAILABLE");
        assert.match(err.message, /#501/);
        assert.match(err.message, /npm offline/);
        return true;
      }
    );
  });

  it("throws NODE_PTY_UNAVAILABLE when the reinstall completes but the backend still doesn't materialize", async function () {
    await assert.rejects(
      ensurePtyBackendOnDisk({
        resolvePath: () => null,
        exists: () => false,
        reinstall: async () => {},
      }),
      (err) => {
        assert.equal(err.code, "NODE_PTY_UNAVAILABLE");
        return true;
      }
    );
  });
});

describe("assertConptyAllocatable (runShell SKIP gate)", function () {
  const wedged = async () => ({ outcome: "wedged", detail: "no response in 15000ms" });
  const healthy = async () => ({ outcome: "healthy" });
  const inconclusive = async () => ({ outcome: "inconclusive", detail: "worker-error" });

  it("throws NODE_PTY_UNAVAILABLE when the probe is wedged on Windows", async function () {
    await assert.rejects(
      assertConptyAllocatable({
        ptyModulePath: "C:/pty",
        platform: "win32",
        probe: wedged,
      }),
      (err) => {
        assert.equal(err.code, "NODE_PTY_UNAVAILABLE");
        assert.match(err.message, /#501/);
        return true;
      }
    );
  });

  it("returns (proceeds to real spawn) when the probe is healthy or inconclusive", async function () {
    await assertConptyAllocatable({
      ptyModulePath: "C:/pty",
      platform: "win32",
      probe: healthy,
    });
    await assertConptyAllocatable({
      ptyModulePath: "C:/pty",
      platform: "win32",
      probe: inconclusive,
    });
  });

  it("never probes on non-Windows platforms", async function () {
    let probed = false;
    await assertConptyAllocatable({
      ptyModulePath: "/pty",
      platform: "linux",
      probe: async () => {
        probed = true;
        return { outcome: "wedged" };
      },
    });
    assert.equal(probed, false);
  });

  it("never probes when no backend path resolved", async function () {
    let probed = false;
    await assertConptyAllocatable({
      ptyModulePath: null,
      platform: "win32",
      probe: async () => {
        probed = true;
        return { outcome: "wedged" };
      },
    });
    assert.equal(probed, false);
  });
});

// Release run 47475760723: on Windows, node-pty's WindowsPtyAgent constructor
// threw at `new net.Socket({ fd: conin })` ("Unsupported fd type: UNKNOWN")
// before assigning `_inSocket`. pty.spawn threw (the step SKIPPED as designed),
// but the half-built agent's conout worker still ran the process, and 1s after
// it exited the agent's deferred `_cleanUpProcess` dereferenced the missing
// `_inSocket` from a timer: an uncaught TypeError that killed the whole run.
describe("guardOrphanedPtyAgentCleanup", function () {
  // Mirrors the deferred-cleanup methods of node-pty 0.15.0's WindowsPtyAgent.
  function makeAgentClass() {
    class Agent {}
    Agent.prototype._cleanUpProcess = function () {
      if (this._useConptyDll) return;
      this._inSocket.readable = false;
      this._outSocket.readable = false;
      this._outSocket.destroy();
    };
    Agent.prototype._failPtyConnection = function () {
      this._inSocket.destroy();
      this._outSocket.destroy();
    };
    // The only place the command starts (conptyNative.connect).
    Agent.prototype._completePtyConnection = function () {
      this.launched = true;
    };
    return Agent;
  }

  // ADR 01263: a spawn that throws is retried, so the orphan from the failed
  // attempt must never run the command too.
  it("keeps an agent whose constructor threw from starting the command", async function () {
    const { guardOrphanedPtyAgentCleanup } = await import("../dist/core/ptyWatchdog.js");
    const Agent = makeAgentClass();
    guardOrphanedPtyAgentCleanup(Agent.prototype);

    const orphan = makeOrphan(Agent);
    orphan._completePtyConnection();
    assert.equal(orphan.launched, undefined, "the orphan didn't start the command");
    assert.equal(orphan._outSocket.destroyed, true, "the orphan was torn down");

    const agent = makeOrphan(Agent);
    agent._inSocket = { destroy() {} };
    agent._completePtyConnection();
    assert.equal(agent.launched, true, "a fully built agent still starts");
  });
  function makeOrphan(Agent) {
    // The constructor threw before `_inSocket` was assigned.
    const orphan = Object.create(Agent.prototype);
    orphan._useConptyDll = false;
    orphan._outSocket = { destroyed: false, destroy() { this.destroyed = true; } };
    return orphan;
  }

  it("lets an agent whose constructor threw run its deferred cleanup without throwing", async function () {
    const { guardOrphanedPtyAgentCleanup } = await import("../dist/core/ptyWatchdog.js");
    const Agent = makeAgentClass();
    assert.throws(() => makeOrphan(Agent)._cleanUpProcess(), TypeError);

    guardOrphanedPtyAgentCleanup(Agent.prototype);
    for (const method of ["_cleanUpProcess", "_failPtyConnection"]) {
      const orphan = makeOrphan(Agent);
      assert.doesNotThrow(() => orphan[method]());
      assert.equal(orphan._outSocket.destroyed, true, `${method} still destroys the output socket`);
    }
  });

  it("leaves a fully built agent's input socket alone and is idempotent", async function () {
    const { guardOrphanedPtyAgentCleanup } = await import("../dist/core/ptyWatchdog.js");
    const Agent = makeAgentClass();
    guardOrphanedPtyAgentCleanup(Agent.prototype);
    guardOrphanedPtyAgentCleanup(Agent.prototype);
    guardOrphanedPtyAgentCleanup(undefined);
    const agent = makeOrphan(Agent);
    const inSocket = { readable: true, destroyed: false, destroy() { this.destroyed = true; } };
    agent._inSocket = inSocket;
    agent._failPtyConnection();
    assert.equal(agent._inSocket, inSocket);
    assert.equal(inSocket.destroyed, true);
  });
});
