// Unit tests for appiumIsReady (src/core/tests.ts, compiled dist/core/tests.js).
//
// Phase 1.2: the readiness loop must probe /status IMMEDIATELY and then poll on
// a short 250ms interval, instead of sleeping a fixed ~1s BEFORE its first
// probe. Hermetic: the network probe and the sleep are injected, so no real
// Appium server or timer delay is involved.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  appiumIsReady,
  APPIUM_READY_POLL_MS,
  awaitAppiumServer,
  startAppiumServer,
  killTree,
} from "../dist/core/tests.js";
import {
  appiumLockPath,
  clearAbandonedAppiumLock,
  trackAppiumStartup,
} from "../dist/core/appium.js";
import { getRuntimeDir } from "../dist/runtime/cacheDir.js";
import { resolveHeavyDepPath } from "../dist/runtime/loader.js";

describe("appiumIsReady (immediate probe + 250ms poll)", function () {
  it("probes immediately and returns without ever sleeping when already up", async function () {
    const sleeps = [];
    let probes = 0;
    const ready = await appiumIsReady(4723, 120000, {
      probe: async () => {
        probes += 1;
        return true; // up on the very first probe
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    assert.equal(ready, true);
    assert.equal(probes, 1, "should probe exactly once when immediately ready");
    assert.deepEqual(sleeps, [], "must NOT sleep before the first successful probe");
  });

  it("polls on a 250ms interval until ready", async function () {
    const sleeps = [];
    let probes = 0;
    const ready = await appiumIsReady(4723, 120000, {
      probe: async () => {
        probes += 1;
        return probes >= 3; // fails twice, then succeeds
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    assert.equal(ready, true);
    assert.equal(probes, 3);
    // Two failed probes → two 250ms sleeps between them; none after success.
    assert.deepEqual(sleeps, [250, 250]);
  });

  it("polls on the caller's pollMs interval when given (ADR 01124)", async function () {
    const sleeps = [];
    let probes = 0;
    const ready = await appiumIsReady(4723, 120000, {
      pollMs: 50,
      probe: async () => {
        probes += 1;
        return probes >= 3;
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    assert.equal(ready, true);
    assert.deepEqual(sleeps, [50, 50]);
  });

  it("the runner's call sites poll at APPIUM_READY_POLL_MS (50ms)", function () {
    assert.equal(APPIUM_READY_POLL_MS, 50);
  });

  it("throws after the overall timeout, having probed at least once", async function () {
    let probes = 0;
    await assert.rejects(
      appiumIsReady(4723, -1, {
        // timeoutMs = -1 → the elapsed check trips after the first failed probe,
        // proving the probe runs BEFORE the timeout is enforced.
        probe: async () => {
          probes += 1;
          return false;
        },
        sleep: async () => {},
      }),
      /^Error: Couldn't start Appium: the server on port 4723 wasn't ready within -0\.001 seconds\.$/
    );
    assert.equal(probes, 1, "must probe before giving up on timeout");
  });
});

// ADR 01305: an Appium that exits is noticed, retried once, and explained.
describe("Appium startup recovery (ADR 01305)", function () {
  this.timeout(20000);
  const config = { logLevel: "silent" };
  const never = async () => false;
  // A stand-in server: a Node process that runs `script`.
  const fake = (script, port) =>
    trackAppiumStartup({ port, process: spawn(process.execPath, ["-e", script]) });
  const CRASH = "console.error('EPERM: the lock'); process.exit(1)";

  it("starts once more on a new port when the process exits", async function () {
    const server = fake(CRASH, 1001);
    const ports = [];
    await awaitAppiumServer(server, async () => fake("setInterval(() => {}, 1000)", 1002), {
      config,
      onRestart: (port) => ports.push(port),
      probe: async (port) => port === 1002,
    });
    try {
      assert.equal(server.port, 1002, "the caller's server now names the new process");
      assert.deepEqual(ports, [1002]);
    } finally {
      await killTree(server.process.pid);
    }
  });

  it("fails with Appium's output when the second process exits too", async function () {
    let restarts = 0;
    await assert.rejects(
      awaitAppiumServer(
        fake(CRASH, 1001),
        async () => {
          restarts += 1;
          return fake(CRASH, 1002);
        },
        { config, probe: never }
      ),
      {
        message:
          "Couldn't start Appium: the process exited with code 1 before it was ready. Appium's last output: EPERM: the lock",
      }
    );
    assert.equal(restarts, 1);
  });

  it("doesn't retry a server that reaches the time limit", async function () {
    const server = fake("console.log('booting'); setInterval(() => {}, 1000)", 1001);
    try {
      await assert.rejects(
        awaitAppiumServer(server, async () => assert.fail("must not restart"), {
          config,
          // Only once it has printed, so a slow runner can't reach the limit first.
          probe: async () => {
            while (!server.startup.output) await new Promise((r) => setTimeout(r, 20));
            return false;
          },
          timeoutMs: 0,
        }),
        /wasn't ready within 0 seconds\. Appium's last output: booting$/
      );
    } finally {
      await killTree(server.process.pid);
    }
  });

  it("doesn't restart a server that the run's own teardown ended", async function () {
    let stopping = false;
    const server = fake("setInterval(() => {}, 1000)", 1001);
    const wait = awaitAppiumServer(server, async () => assert.fail("must not restart"), {
      config,
      probe: never,
      cancelled: () => stopping,
    });
    // Attached before the kill: the wait can reject while killTree still polls.
    const rejected = assert.rejects(wait, /^Error: Couldn't start Appium: the process /);
    stopping = true;
    await killTree(server.process.pid);
    await rejected;
  });

  it("ends a restarted server when teardown began during the restart", async function () {
    let stopping = false;
    let second;
    await assert.rejects(
      awaitAppiumServer(
        fake(CRASH, 1001),
        async () => {
          stopping = true;
          second = fake("setInterval(() => {}, 1000)", 1002);
          return second;
        },
        { config, probe: never, cancelled: () => stopping }
      ),
      /^Error: Couldn't start Appium: /
    );
    assert.throws(() => process.kill(second.process.pid, 0), { code: "ESRCH" });
  });

  it("removes a lock only when it's over 60 seconds old", async function () {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "dd-appium-home-"));
    const lock = await appiumLockPath(home);
    try {
      assert.equal(await clearAbandonedAppiumLock(home), undefined, "no lock");
      fs.mkdirSync(path.dirname(lock), { recursive: true });
      fs.writeFileSync(lock, "");
      assert.equal(await clearAbandonedAppiumLock(home), undefined, "a fresh lock is in use");
      assert.ok(fs.existsSync(lock));
      const old = new Date(Date.now() - 61000);
      fs.utimesSync(lock, old, old);
      assert.equal(await clearAbandonedAppiumLock(home), lock);
      assert.ok(!fs.existsSync(lock));
    } finally {
      fs.rmSync(lock, { force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("computes the lock path Appium itself uses", async function () {
    const entry = resolveHeavyDepPath("appium", {});
    if (!entry) this.skip();
    const { resolveManifestLockfilePath } = await import(
      pathToFileURL(path.join(path.dirname(entry), "utils", "env.js")).href
    );
    const home = getRuntimeDir({});
    assert.equal(await appiumLockPath(home), await resolveManifestLockfilePath(home));
  });

  it("keeps a server's APPIUM_HOME when it restarts", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-appium-entry-"));
    const seen = path.join(dir, "homes.txt");
    const entry = path.join(dir, "entry.cjs");
    fs.writeFileSync(
      entry,
      `require("fs").appendFileSync(${JSON.stringify(seen)}, process.env.APPIUM_HOME + "\\n"); process.exit(1);`
    );
    const previousHome = process.env.APPIUM_HOME;
    process.env.APPIUM_HOME = path.join(dir, "a");
    try {
      const start = startAppiumServer(entry, config);
      const rejected = assert.rejects(start, /^Error: Couldn't start Appium: /);
      // Another runner in this process selects a different cache folder.
      while (!fs.existsSync(seen)) await new Promise((r) => setTimeout(r, 5));
      process.env.APPIUM_HOME = path.join(dir, "b");
      await rejected;
      const a = path.join(dir, "a");
      assert.deepEqual(fs.readFileSync(seen, "utf8").trim().split("\n"), [a, a]);
    } finally {
      if (previousHome === undefined) delete process.env.APPIUM_HOME;
      else process.env.APPIUM_HOME = previousHome;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("starts a real server past an abandoned lock", async function () {
    this.timeout(90000);
    const entry = resolveHeavyDepPath("appium", {});
    if (!entry) this.skip();
    const previousHome = process.env.APPIUM_HOME;
    process.env.APPIUM_HOME = getRuntimeDir({});
    const lock = await appiumLockPath(process.env.APPIUM_HOME);
    let server;
    try {
      fs.mkdirSync(path.dirname(lock), { recursive: true });
      fs.writeFileSync(lock, "");
      // Not yet abandoned at spawn, so the server waits and the poll clears it.
      const almost = new Date(Date.now() - 55000);
      fs.utimesSync(lock, almost, almost);
      server = await startAppiumServer(entry, config);
      assert.ok(!fs.existsSync(lock));
    } finally {
      if (server) await killTree(server.process.pid);
      fs.rmSync(lock, { force: true });
      if (previousHome === undefined) delete process.env.APPIUM_HOME;
      else process.env.APPIUM_HOME = previousHome;
    }
  });
});
