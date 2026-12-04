// UI auto screenshots (ADR 01177, DA1b): a shot after every step that drives a
// browser, native app, or device, taken from the surface that step drove.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  autoScreenshotSurface,
  cleanupBlockedByStuckNavigation,
  installAutoScreenshotPackages,
  autoScreenshotsOn,
} from "../dist/core/tests.js";
import { runTests } from "../dist/core/index.js";

const appSession = (...names) => ({
  surfaces: new Map(names.map((n) => [n, { name: n, driver: { app: n } }])),
});
const tracker = (...mru) => ({ mru });

describe("autoScreenshotSurface", function () {
  it("captures the app a step targets, not the browser", function () {
    const step = { find: { elementText: "1", surface: { app: "calc" } } };
    assert.deepEqual(
      autoScreenshotSurface({ step, driver: {}, appSession: appSession("calc") }),
      { kind: "app", surface: { app: "calc" } }
    );
  });

  it("captures the active app in an app-only context", function () {
    for (const step of [{ click: "1" }, { type: { keys: "2" } }, { startSurface: { app: "calc" } }]) {
      assert.deepEqual(
        autoScreenshotSurface({
          step,
          appSession: appSession("calc"),
          surfaceTracker: tracker({ kind: "app", name: "calc" }),
        }),
        { kind: "app", surface: undefined },
        JSON.stringify(step)
      );
    }
  });

  it("captures the browser for a browser step", function () {
    assert.deepEqual(
      autoScreenshotSurface({ step: { goTo: "https://example.com" }, driver: {} }),
      { kind: "browser", surface: undefined }
    );
  });

  it("takes no shot of a browser whose navigation timed out", function () {
    // The capture would queue behind the stuck navigate command (ADR 01252).
    assert.equal(
      autoScreenshotSurface({
        step: { goTo: "https://example.com" },
        driver: { state: { navigationTimedOut: true } },
      }),
      null
    );
  });

  // goTo, runBrowserScript, and the other browser-only actions don't resolve
  // surfaces: they always drive the browser, so that's what they capture,
  // even when the active surface is a process or an app.
  it("captures the browser for a browser-only step whatever surface is active", function () {
    const processRegistry = new Map([["server", {}]]);
    for (const step of [{ goTo: "https://example.com" }, { runBrowserScript: "return 1" }]) {
      assert.deepEqual(
        autoScreenshotSurface({
          step,
          driver: {},
          processRegistry,
          appSession: appSession("calc"),
          surfaceTracker: tracker({ kind: "process", name: "server" }, { kind: "app", name: "calc" }),
        }),
        { kind: "browser", surface: undefined },
        JSON.stringify(step)
      );
    }
    // With no browser, a browser-only step has nothing to capture.
    assert.equal(
      autoScreenshotSurface({ step: { goTo: "https://example.com" }, appSession: appSession("calc") }),
      null
    );
  });

  // Mobile web: the device browser is the context's browser session, driven
  // through Appium, with no app session.
  it("captures the device browser in a mobile web context", function () {
    for (const step of [{ goTo: "https://example.com" }, { click: "Sign in" }, { find: "Welcome" }]) {
      assert.deepEqual(
        autoScreenshotSurface({ step, driver: { capabilities: { platformName: "Android", browserName: "chrome" } } }),
        { kind: "browser", surface: undefined },
        JSON.stringify(step)
      );
    }
  });

  it("takes no shot for a step that drives no UI", function () {
    for (const step of [
      { runShell: "echo hi" },
      { httpRequest: { url: "https://example.com" } },
      { wait: 100 },
      { startSurface: { process: "server", command: "node s.js" } },
    ]) {
      assert.equal(autoScreenshotSurface({ step, driver: {} }), null, JSON.stringify(step));
    }
  });

  it("takes no shot for a background process surface or an unresolved one", function () {
    const processRegistry = new Map([["server", {}]]);
    assert.equal(
      autoScreenshotSurface({ step: { type: { keys: "x", surface: { process: "server" } } }, processRegistry }),
      null
    );
    assert.equal(autoScreenshotSurface({ step: { click: "x" } }), null);
  });

  it("takes no shot for the synthetic autoRecord step or an authored screenshot", function () {
    assert.equal(
      autoScreenshotSurface({ step: { record: { path: "x.mp4" }, __autoRecord: true }, driver: {} }),
      null
    );
    assert.equal(autoScreenshotSurface({ step: { screenshot: true }, driver: {} }), null);
  });
});

// When sharp can't install, automatic screenshots are off for the run, with
// one warning (ADR 01177). The flag has to land on the config the runner
// reads, not the caller's copy.
describe("cleanupBlockedByStuckNavigation", function () {
  // After a goTo navigation outlives `timeout` (ADR 01252), a cleanup step that
  // drives the stuck browser session is skipped. Cleanup on a process, an
  // app, or a healthy browser session still runs.
  function sessions() {
    const registry = { sessions: new Map(), activeName: "stuck" };
    const stuck = { state: { navigationTimedOut: true, sessionRegistry: registry } };
    const healthy = { state: { sessionRegistry: registry } };
    registry.sessions.set("stuck", { name: "stuck", engine: "chrome", driver: stuck });
    registry.sessions.set("healthy", { name: "healthy", engine: "chrome", driver: healthy });
    return { registry, stuck, healthy };
  }
  const blocked = (step, { activeName = "stuck", processRegistry } = {}) => {
    const { registry, stuck } = sessions();
    registry.activeName = activeName;
    return cleanupBlockedByStuckNavigation({ step, registry, driver: stuck, processRegistry });
  };

  it("blocks browser steps, authored screenshots included, on the stuck session", function () {
    for (const step of [{ runBrowserScript: "return 1" }, { screenshot: true }, { find: "x" }]) {
      assert.equal(blocked(step), true, JSON.stringify(step));
    }
  });

  it("lets non-browser and process-targeted steps run", function () {
    const processRegistry = new Map([["p", {}]]);
    assert.equal(blocked({ runShell: "node -e 0" }), false);
    assert.equal(blocked({ type: { keys: "x", surface: { process: "p" } } }, { processRegistry }), false);
  });

  it("follows the session a step names", function () {
    assert.equal(blocked({ find: { selector: "x", surface: "healthy" } }), false);
    assert.equal(blocked({ find: { selector: "x", surface: "stuck" } }, { activeName: "healthy" }), true);
    assert.equal(blocked({ runBrowserScript: "return 1" }, { activeName: "healthy" }), false);
  });

  it("matches a named session the way the browser path does", function () {
    // `{ browser, name }` targets the session called `name`, not one called `browser`.
    const step = { find: { selector: "x", surface: { browser: "chrome", name: "stuck" } } };
    assert.equal(blocked(step, { activeName: "healthy" }), true);
    const healthyStep = { find: { selector: "x", surface: { browser: "chrome", name: "healthy" } } };
    assert.equal(blocked(healthyStep), false);
  });

  it("matches an engine-only reference to the unique session of that engine", function () {
    const registry = { sessions: new Map(), activeName: "a" };
    const stuck = { state: { navigationTimedOut: true, sessionRegistry: registry } };
    const healthy = { state: { sessionRegistry: registry } };
    registry.sessions.set("a", { name: "a", engine: "chrome", driver: stuck });
    registry.sessions.set("b", { name: "b", engine: "firefox", driver: healthy });
    const step = (engine) => ({ find: { selector: "x", surface: { browser: engine } } });
    // The active session is stuck, but the step targets the healthy firefox one.
    assert.equal(cleanupBlockedByStuckNavigation({ step: step("firefox"), registry, driver: stuck }), false);
    // The active session is healthy, but the step targets the stuck chrome one.
    registry.activeName = "b";
    assert.equal(cleanupBlockedByStuckNavigation({ step: step("chrome"), registry, driver: healthy }), true);
  });
});

describe("automatic screenshots when the image packages can't install", function () {
  this.timeout(180000);
  let tmpDir;
  let written;
  let realWrite;
  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-no-sharp-"));
    written = "";
    realWrite = process.stderr.write;
    process.stderr.write = function (chunk, ...rest) {
      written += String(chunk);
      return realWrite.call(process.stderr, chunk, ...rest);
    };
  });
  afterEach(function () {
    process.stderr.write = realWrite;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("installAutoScreenshotPackages turns them off on the config it's given, once", async function () {
    const config = {};
    await installAutoScreenshotPackages({
      config,
      packages: ["sharp", "pngjs", "pixelmatch"],
      install: async () => {
        throw new Error("no network");
      },
    });
    assert.equal(config._autoScreenshotsUnavailable, true);
    assert.equal(autoScreenshotsOn({ config, spec: {}, test: { autoScreenshot: true } }), false);
    assert.equal(written.split("Not taking automatic screenshots").length - 1, 1);
    assert.ok(
      written.includes(
        "couldn't install sharp (no network). Run `doc-detective install runtime sharp pngjs pixelmatch`, or set `autoScreenshot: false`."
      ),
      written
    );

    const fine = {};
    let installed = 0;
    await installAutoScreenshotPackages({ config: fine, packages: ["sharp"], install: async () => installed++ });
    await installAutoScreenshotPackages({ config: fine, packages: [], install: async () => installed++ });
    assert.equal(installed, 1);
    assert.equal(fine._autoScreenshotsUnavailable, undefined);
    assert.equal(autoScreenshotsOn({ config: fine, spec: {}, test: {} }), true);
  });

  it("a run whose sharp install fails takes no automatic screenshots", async function () {
    const specPath = path.join(tmpDir, "shots.spec.json");
    fs.writeFileSync(
      specPath,
      JSON.stringify({
        tests: [
          {
            runOn: [{ platforms: ["windows", "mac", "linux"], browsers: { name: "chrome", headless: true } }],
            steps: [{ goTo: "http://localhost:8092" }, { find: { selector: "body", timeout: 5000 } }],
          },
        ],
      })
    );
    const result = await runTests(
      { input: specPath, logLevel: "warning", autoRecord: false, outputDir: tmpDir },
      {
        installRuntime: async (packages) => {
          if (packages.includes("sharp")) throw new Error("no network");
        },
      }
    );
    const ran = result.specs[0].tests[0].contexts.filter((c) => c.result !== "SKIPPED");
    assert.equal(ran.length, 1);
    assert.equal(ran[0].result, "PASS");
    assert.ok(ran[0].steps.every((s) => !s.autoScreenshotPath && !s.autoScreenshot), "no step has an automatic screenshot");
    assert.equal(written.split("Not taking automatic screenshots").length - 1, 1);
  });

  // ADR 01184: the step's path field is `autoScreenshotPath`, and the old
  // `autoScreenshot` name is gone from step results.
  it("reports each automatic screenshot as the step's autoScreenshotPath", async function () {
    this.timeout(120000);
    const specPath = path.join(tmpDir, "shots.spec.json");
    fs.writeFileSync(
      specPath,
      JSON.stringify({
        tests: [
          {
            runOn: [{ platforms: ["windows", "mac", "linux"], browsers: { name: "chrome", headless: true } }],
            steps: [{ goTo: "http://localhost:8092" }],
          },
        ],
      })
    );
    const result = await runTests(
      { input: specPath, logLevel: "silent", autoRecord: false, outputDir: tmpDir },
      { installRuntime: async () => {} }
    );
    const ran = result.specs[0].tests[0].contexts.filter((c) => c.result !== "SKIPPED");
    if (ran.length === 0) this.skip();
    const [step] = ran[0].steps;
    assert.equal(typeof step.autoScreenshotPath, "string", JSON.stringify(step));
    assert.ok(fs.existsSync(path.join(result.runDir, step.autoScreenshotPath)));
    assert.ok(!("autoScreenshot" in step));
  });
});
