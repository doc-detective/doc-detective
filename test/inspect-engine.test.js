// The inspector's engine: starts surfaces and runs steps through the runner's
// own runStep, with fakes for Chrome, Appium, and the app driver (ADR 01271).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let createEngine, openSession;

const HOST = { win32: "windows", darwin: "mac", linux: "linux" }[process.platform];

// A fake runStep that does what the real one does to the registries: goTo
// with a surface opens that browser, startSurface with an app registers it.
function fakeCore(overrides = {}) {
  const calls = { runStep: [], getRunner: [], preflight: 0, teardown: 0, killed: [] };
  const runners = [];
  const appDriver = {
    getPageSource: async () => "<Window Name=\"Untitled - Notepad\"/>",
    saveScreenshot: async (file) => (calls.appShot = file),
  };
  const deps = {
    getRunner: async (options) => {
      calls.getRunner.push(options);
      const runner = {
        execute: async (script) => `ran ${script}`,
        getPageSource: async () => "<html></html>",
        saveScreenshot: async (file) => (calls.browserShot = file),
        deleteSession: async () => (calls.deleted = (calls.deleted ?? 0) + 1),
      };
      runners.push(runner);
      return { runner, appium: { pid: 100 + runners.length }, cleanup: async () => {} };
    },
    runStep: async (args) => {
      calls.runStep.push(args);
      const { step, driver, appSession } = args;
      if (step.goTo?.surface) {
        const opened = await openSession(driver.state.sessionRegistry, { engine: step.goTo.surface });
        if (!opened.ok) return { status: "FAIL", description: opened.message };
        return { status: "PASS", description: "Opened." };
      }
      if (step.startSurface?.app) {
        const name = step.startSurface.name ?? "notepad";
        appSession.surfaces.set(name, { name, appId: step.startSurface.app, driver: appDriver });
        appSession.tracker.mru.unshift({ kind: "app", name });
        return { status: "PASS", description: "", outputs: { name, app: step.startSurface.app } };
      }
      if (step.boom) throw new Error("driver went away");
      return { status: "PASS", description: "Ran." };
    },
    appSurfacePreflight: async ({ platform }) => {
      calls.preflight++;
      calls.preflightPlatform = platform;
      return { ok: true, appiumEntry: "appium.js", appiumHome: "/home" };
    },
    teardownAppSession: async () => calls.teardown++,
    killTree: async (pid) => calls.killed.push(pid),
    ...overrides,
  };
  return { deps, calls, runners, appDriver };
}

describe("inspect engine", function () {
  before(async function () {
    ({ createEngine } = await import("../dist/recorder/inspect/engine.js"));
    ({ openSession } = await import("../dist/core/tests/browserSessions.js"));
  });

  it("opens a page as a goTo on the `chrome` surface, launching headless Chrome through getRunner", async function () {
    const { deps, calls } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    const result = await engine.openPage("http://localhost:8092/");
    assert.deepEqual(result, { status: "PASS", description: "Opened.", name: "chrome" });
    assert.deepEqual(calls.runStep[0].step, { goTo: { url: "http://localhost:8092/", surface: "chrome" } });
    assert.equal(calls.getRunner[0].headless, true);
    assert.deepEqual(engine.surfaces(), [{ name: "chrome", kind: "browser", platform: "browser" }]);
  });

  it("starts an app as a real startSurface step, after one app preflight on the host platform", async function () {
    const { deps, calls } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    const first = await engine.start({ app: "notepad.exe" });
    await engine.start({ app: "calc.exe", name: "calc" });
    assert.equal(first.status, "PASS");
    assert.equal(first.name, "notepad");
    assert.equal(calls.preflight, 1);
    assert.equal(calls.preflightPlatform, HOST);
    const { appSession, surfaceTracker, context } = calls.runStep[0];
    assert.equal(appSession.appiumEntry, "appium.js");
    assert.equal(appSession.tracker, surfaceTracker);
    assert.equal(context.platform, HOST);
    assert.deepEqual(
      engine.surfaces().map((s) => s.name),
      ["notepad", "calc"]
    );
    assert.deepEqual(engine.surfaces()[0], { name: "notepad", kind: "app", platform: HOST });
  });

  it("fails a start when the app preflight fails, without running the step", async function () {
    const { deps, calls } = fakeCore({
      appSurfacePreflight: async () => ({ ok: false, reason: "Skipped: native app surfaces don't run on `linux`." }),
    });
    const engine = await createEngine({ headless: true }, deps);
    const result = await engine.start({ app: "gedit" });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, "Couldn't start the app: native app surfaces don't run on `linux`.");
    assert.equal(calls.runStep.length, 0);
  });

  it("refuses process surfaces", async function () {
    const { deps, calls } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    const result = await engine.start({ process: "npm", args: ["start"] });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /^Couldn't start the surface: /);
    assert.equal(calls.runStep.length, 0);
  });

  it("refuses a browser other than Chrome inside the registry's own `Couldn't open` sentence", async function () {
    const { deps } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    const result = await engine.run({ goTo: { url: "http://a/", surface: "firefox" } });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, `Couldn't open browser surface "firefox" (firefox). The inspector opens Chrome only.`);
  });

  // ADR 01289: `tabs` and `tab` use the runner's tab registry and selectors.
  it("lists a browser's tabs without internal ones, and focuses one by the runner's selectors", async function () {
    const { deps, runners } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://a/");
    const pages = { A: ["Shop", "http://a/"], R: ["Recorder", "http://127.0.0.1:9/"], B: ["Receipt", "http://a/receipt"] };
    let focus = "A";
    const runner = Object.assign(runners[0], {
      getWindowHandles: async () => ["A", "R", "B"],
      getWindowHandle: async () => focus,
      switchToWindow: async (h) => (focus = h),
      getTitle: async () => pages[focus][0],
      getUrl: async () => pages[focus][1],
    });
    const { seedWindowLead, registerOpenedHandle } = await import("../dist/core/tests/browserSurface.js");
    seedWindowLead(runner, "A");
    registerOpenedHandle(runner, { handle: "R", internal: true });
    assert.deepEqual(await engine.tabs("chrome"), [
      { tab: 0, title: "Shop", url: "http://a/", active: true },
      { tab: 1, title: "Receipt", url: "http://a/receipt", active: false },
    ]);
    assert.equal(focus, "A");
    assert.deepEqual(await engine.tab(-1, "chrome"), { tab: 1, title: "Receipt", url: "http://a/receipt" });
    assert.equal(focus, "B");
    // The focused tab's index, without switching windows.
    runner.switchToWindow = async () => assert.fail("currentTab switched windows");
    assert.equal(await engine.currentTab("chrome"), 1);
    runner.switchToWindow = async (h) => (focus = h);
    assert.deepEqual(await engine.tab({ title: "Shop" }, "chrome"), { tab: 0, title: "Shop", url: "http://a/" });
    assert.equal(await engine.tab(5, "chrome"), null);
    assert.equal(await engine.tab({ url: "http://127.0.0.1:9/" }, "chrome"), null);
    assert.equal(focus, "A");
  });

  it("runs a read in the tab a `surface.tab` selector picks, then puts focus back", async function () {
    const { deps, runners } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://a/");
    const pages = { A: ["Shop", "http://a/"], B: ["Receipt", "http://a/receipt"], C: ["Pay", "http://a/pay"] };
    let focus = "A";
    const runner = Object.assign(runners[0], {
      getWindowHandles: async () => ["A", "B", "C"],
      getWindowHandle: async () => focus,
      switchToWindow: async (h) => (focus = h),
      getTitle: async () => pages[focus][0],
      getUrl: async () => pages[focus][1],
    });
    const { seedWindowLead, registerOpenedHandle } = await import("../dist/core/tests/browserSurface.js");
    seedWindowLead(runner, "A");
    registerOpenedHandle(runner, { handle: "B", parentWindow: "A" });
    registerOpenedHandle(runner, { handle: "C", isWindowLead: true, windowName: "checkout" });
    assert.equal(await engine.inTab({ tab: 1 }, "chrome", () => runner.getTitle()), "Receipt");
    assert.equal(focus, "A");
    // The title matcher switches windows to read each title, as the runner's does: focus still returns to Shop.
    assert.equal(await engine.inTab({ tab: { title: "Receipt" } }, "chrome", () => runner.getTitle()), "Receipt");
    assert.equal(focus, "A");
    // With `window`, the tab is counted within that window, as the runner counts it.
    assert.equal(await engine.inTab({ window: "checkout", tab: 0 }, "chrome", () => runner.getTitle()), "Pay");
    assert.equal(await engine.inTab({ tab: 0 }, "chrome", () => runner.getTitle()), "Shop");
    assert.equal(focus, "A");
    await assert.rejects(engine.inTab({ tab: { title: "Nope" } }, "chrome", async () => assert.fail("ran without a tab")), /^Error: Couldn't find tab/);
    // A read that fails still puts focus back.
    await assert.rejects(engine.inTab({ tab: 1 }, "chrome", async () => { throw new Error("read failed"); }), /read failed/);
    assert.equal(focus, "A");
  });

  it("waits for a `surface.tab` that hasn't opened yet, as the runner does", async function () {
    const { deps, runners } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://a/");
    const pages = { A: ["Shop", "http://a/"], B: ["Receipt", "http://a/receipt"] };
    let focus = "A";
    let listed = 0;
    const runner = Object.assign(runners[0], {
      // The tab opens after the first lookup.
      getWindowHandles: async () => (listed++ ? ["A", "B"] : ["A"]),
      getWindowHandle: async () => focus,
      switchToWindow: async (h) => (focus = h),
      getTitle: async () => pages[focus][0],
      getUrl: async () => pages[focus][1],
    });
    const { seedWindowLead } = await import("../dist/core/tests/browserSurface.js");
    seedWindowLead(runner, "A");
    assert.equal(await engine.inTab({ tab: 1 }, "chrome", () => runner.getTitle()), "Receipt");
    assert.equal(focus, "A");
  });

  it("still lists tabs, and lands on a known tab, when the focused one closes while listing", async function () {
    const { deps, runners } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://a/");
    const pages = { A: ["Shop", "http://a/"], B: ["Receipt", "http://a/receipt"] };
    let focus = "B";
    let closed = false;
    const runner = Object.assign(runners[0], {
      getWindowHandles: async () => (closed ? ["A"] : ["A", "B"]),
      getWindowHandle: async () => focus,
      switchToWindow: async (h) => {
        if (closed && h === "B") throw new Error("no such window");
        focus = h;
        if (h === "B") closed = true; // B closes once it has been read.
      },
      getTitle: async () => pages[focus][0],
      getUrl: async () => pages[focus][1],
    });
    const { seedWindowLead } = await import("../dist/core/tests/browserSurface.js");
    seedWindowLead(runner, "A");
    const listed = await engine.tabs("chrome");
    // The list matches where focus ended: the closed tab is gone, and the tab focus landed on is active.
    assert.deepEqual(listed, [{ tab: 0, title: "Shop", url: "http://a/", active: true }]);
    assert.equal(focus, "A");
  });

  it("lands on a tab still open, and marks the one focus is on, when the first tab closes too", async function () {
    const { deps, runners } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://a/");
    const pages = { A: ["Shop", "http://a/"], B: ["Receipt", "http://a/receipt"], C: ["Help", "http://a/help"] };
    let focus = "B";
    let handles = ["A", "B", "C"];
    const runner = Object.assign(runners[0], {
      getWindowHandles: async () => handles,
      getWindowHandle: async () => focus,
      switchToWindow: async (h) => {
        if (!handles.includes(h)) throw new Error("no such window");
        focus = h;
        if (h === "C") handles = ["C"]; // A and B close once C has focus.
      },
      getTitle: async () => pages[focus][0],
      getUrl: async () => pages[focus][1],
    });
    const { seedWindowLead } = await import("../dist/core/tests/browserSurface.js");
    seedWindowLead(runner, "A");
    assert.deepEqual(await engine.tabs("chrome"), [{ tab: 0, title: "Help", url: "http://a/help", active: true }]);
    assert.equal(focus, "C");
  });

  it("skips a tab that closes between focusing it and reading it, and rethrows other read errors", async function () {
    const { deps, runners } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://a/");
    const pages = { A: ["Shop", "http://a/"], C: ["Help", "http://a/help"] };
    let focus = "A";
    let handles = ["A", "B", "C"];
    const runner = Object.assign(runners[0], {
      getWindowHandles: async () => handles,
      getWindowHandle: async () => focus,
      switchToWindow: async (h) => (focus = h),
      getTitle: async () => {
        // B closes right after focus reaches it.
        if (focus === "B") { handles = ["A", "C"]; throw new Error("no such window"); }
        return pages[focus][0];
      },
      getUrl: async () => pages[focus][1],
    });
    const { seedWindowLead } = await import("../dist/core/tests/browserSurface.js");
    seedWindowLead(runner, "A");
    assert.deepEqual(await engine.tabs("chrome"), [
      { tab: 0, title: "Shop", url: "http://a/", active: true },
      { tab: 1, title: "Help", url: "http://a/help", active: false },
    ]);
    assert.equal(focus, "A");
    // A read error on a tab that's still open isn't swallowed.
    runner.getUrl = async () => { throw new Error("driver went away"); };
    await assert.rejects(engine.tabs("chrome"), /driver went away/);
  });

  it("gives an `openApi` step the definitions from the config, the spec, and its test, as `run` does (ADR 01298)", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-engine-openapi-"));
    const previous = process.env.DOC_DETECTIVE_CONFIG;
    const api = (name) => {
      fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ openapi: "3.0.3", info: { title: name }, paths: {} }));
      return { name, descriptionPath: `./${name}.json` };
    };
    try {
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({ integrations: { openApi: [{ ...api("config"), descriptionPath: path.join(dir, "config.json") }] } });
      const step = { httpRequest: { openApi: { operationId: "getUser" } } };
      const spec = { openApi: [api("spec")], tests: [{ steps: [step] }, { openApi: [api("test")], steps: [step] }] };
      const { deps, calls } = fakeCore();
      const engine = await createEngine({ headless: true, opened: { spec, format: "json", path: path.join(dir, "a.spec.json") } }, deps);
      const names = () => calls.runStep.at(-1).options.openApiDefinitions.map((d) => d.definition.info.title);
      assert.equal((await engine.run(step, 0)).status, "PASS");
      assert.deepEqual([...new Set(names())].sort(), ["config", "spec"]);
      await engine.run(step, 1);
      assert.deepEqual([...new Set(names())].sort(), ["config", "spec", "test"]);
      // A step's own relative path resolves from the spec's folder too.
      await engine.run({ httpRequest: { openApi: { operationId: "getUser", descriptionPath: "./spec.json" } } }, 0);
      assert.equal(calls.runStep.at(-1).step.httpRequest.openApi.descriptionPath, path.join(dir, "spec.json"));
      // A variable can hold an absolute path, so it's read before the path resolves.
      process.env.ENGINE_OPENAPI_PATH = path.join(dir, "test.json");
      await engine.run({ httpRequest: { openApi: { operationId: "getUser", descriptionPath: "$ENGINE_OPENAPI_PATH" } } }, 0);
      assert.equal(calls.runStep.at(-1).step.httpRequest.openApi.descriptionPath, path.join(dir, "test.json"));
      assert.equal(spec.openApi[0].descriptionPath, "./spec.json", "the opened spec is unchanged");
      // With no opened spec, the config's definitions still resolve.
      const blank = await createEngine({ headless: true }, deps);
      await blank.run(step, 0);
      assert.deepEqual([...new Set(names())], ["config"]);
    } finally {
      delete process.env.ENGINE_OPENAPI_PATH;
      if (previous === undefined) delete process.env.DOC_DETECTIVE_CONFIG;
      else process.env.DOC_DETECTIVE_CONFIG = previous;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("gives a step the config's `origin`, with its variables filled in, and reads a config again after it failed", async function () {
    const previous = process.env.DOC_DETECTIVE_CONFIG;
    try {
      const { deps, calls } = fakeCore();
      const engine = await createEngine({ headless: true }, deps);
      const step = { httpRequest: { openApi: { operationId: "getUser" } } };
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({ logLevel: "loud" });
      assert.equal((await engine.run(step)).status, "FAIL");
      // A step that doesn't need the config still runs while it's broken.
      assert.equal((await engine.run({ wait: 1 })).status, "PASS");
      process.env.ENGINE_ORIGIN = "https://staging.test";
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({ origin: "$ENGINE_ORIGIN", originParams: { a: "1" } });
      for (const next of [step, { httpRequest: { url: "/orders" } }]) {
        assert.equal((await engine.run(next)).status, "PASS");
        const { config } = calls.runStep.at(-1);
        assert.deepEqual([config.origin, config.originParams, !!config.environment], ["https://staging.test", { a: "1" }, true]);
      }
      delete process.env.ENGINE_ORIGIN;
    } finally {
      if (previous === undefined) delete process.env.DOC_DETECTIVE_CONFIG;
      else process.env.DOC_DETECTIVE_CONFIG = previous;
    }
  });

  it("runs a step and turns a thrown error into a FAIL", async function () {
    const { deps } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    assert.equal((await engine.run({ find: "Hi" })).status, "PASS");
    const failed = await engine.run({ boom: true });
    assert.equal(failed.status, "FAIL");
    assert.equal(failed.description, "Couldn't run the step: driver went away.");
  });

  it("reads the active surface, or a named one", async function () {
    const { deps, calls } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://localhost:8092/");
    await engine.start({ app: "notepad.exe" });
    // The app started last, so it's active.
    assert.match(await engine.pageSource(), /Notepad/);
    assert.equal(await engine.pageSource("chrome"), "<html></html>");
    assert.equal(await engine.execute("return 1", "chrome"), "ran return 1");
    assert.equal(await engine.driver("chrome").execute("return 2"), "ran return 2");
    await engine.screenshot("a.png");
    await engine.screenshot("b.png", "chrome");
    assert.match(calls.appShot, /a\.png$/);
    assert.match(calls.browserShot, /b\.png$/);
    await assert.rejects(engine.pageSource("nope"), { message: "Couldn't find surface `nope`." });
  });

  it("reads inside a frame without scrolling the page, whose bounds `tree` already read", async function () {
    const { deps, runners } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://localhost:8092/");
    const [runner] = runners;
    const scripts = [];
    const switched = [];
    const iframe = { getTagName: async () => "iframe" };
    runner.$$ = async () => [iframe];
    runner.switchToFrame = async (to) => switched.push(to);
    runner.execute = async (script) => (scripts.push(script), "ran");
    assert.equal(await engine.execute("return 1", "chrome", "#checkout"), "ran");
    assert.deepEqual(scripts, ["return 1"]);
    assert.deepEqual(switched, [iframe, null]);
  });

  it("says when there's no surface to read", async function () {
    const { deps } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await assert.rejects(engine.pageSource(), {
      message: "Couldn't find a surface: start one first.",
    });
  });

  it("closes every surface once", async function () {
    const { deps, calls } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://localhost:8092/");
    await engine.start({ app: "notepad.exe" });
    await engine.close();
    await engine.close();
    assert.equal(calls.deleted, 1);
    assert.equal(calls.teardown, 1);
    assert.deepEqual(calls.killed, [101]);
    assert.deepEqual(engine.surfaces(), []);
  });

  it("skips the app teardown when no app surface started", async function () {
    const { deps, calls } = fakeCore();
    const engine = await createEngine({ headless: true }, deps);
    await engine.openPage("http://localhost:8092/");
    await engine.close();
    assert.equal(calls.teardown, 0);
  });

  it("never closes an app whose process was already running when it started", async function () {
    // On Windows the app driver can attach to an app the user already had
    // open (Notepad hands off to its Store app's one process). Ending that
    // driver session closes the user's window, so close() leaves it alone.
    const pids = new Set([4242]);
    const { deps, calls } = fakeCore({
      listPids: async () => pids,
      teardownAppSession: async (appSession) => {
        calls.teardown++;
        calls.tornDown = [...appSession.surfaces.keys()];
        calls.leftOpen = appSession.sessionLeftOpen;
      },
    });
    const runStep = deps.runStep;
    deps.runStep = async (args) => {
      const result = await runStep(args);
      const name = args.step.startSurface?.name;
      if (name) args.appSession.surfaces.get(name).appPid = name === "theirs" ? 4242 : 5151;
      return result;
    };
    const engine = await createEngine({ headless: true }, deps);
    await engine.start({ app: "notepad.exe", name: "theirs" });
    await engine.start({ app: "charmap.exe", name: "ours" });
    await engine.close();
    assert.deepEqual(calls.tornDown, ["ours"]);
    assert.equal(calls.leftOpen, true);
  });

  describe("Android emulators (ADR 01272)", function () {
    // runStep registers the app on the device the runner acquired, as startAppSurface does.
    const android = (overrides = {}) => {
      const core = fakeCore(overrides);
      core.calls.androidPreflight = [];
      core.calls.devicesTornDown = [];
      core.deps.androidPreflight = async ({ context }) => {
        core.calls.androidPreflight.push(context);
        return { ok: true, appiumEntry: "appium.js", appiumHome: "/home", sdkRoot: "/sdk", deviceDeps: { kind: "deps" }, warnings: [] };
      };
      core.deps.teardownDevices = async (registry) => core.calls.devicesTornDown.push(registry);
      const runStep = core.deps.runStep;
      core.deps.runStep = async (args) => {
        const { step, appSession, context } = args;
        if (step.startSurface?.device?.platform === "android") {
          core.calls.runStep.push(args);
          const name = "settings";
          appSession.deviceSessions = new Map([["dd-phone", { udid: "emulator-5554" }]]);
          appSession.surfaces.set(name, { name, platform: context.platform, deviceName: "dd-phone", driver: core.appDriver });
          appSession.tracker.mru.unshift({ kind: "app", name });
          return { status: "PASS", description: "", outputs: { name } };
        }
        return runStep(args);
      };
      return core;
    };
    const SETTINGS = { app: "com.android.settings", device: { platform: "android" } };

    it("starts an Android app after the runner's Android preflight, in an android context", async function () {
      const { deps, calls } = android();
      const engine = await createEngine({ headless: true }, deps);
      const result = await engine.start(SETTINGS);
      assert.equal(result.status, "PASS");
      assert.equal(calls.preflight, 0, "no desktop preflight");
      assert.equal(calls.androidPreflight[0].platform, "android");
      assert.deepEqual(calls.androidPreflight[0].steps, [{ startSurface: SETTINGS }]);
      const { appSession, context } = calls.runStep[0];
      assert.equal(context.platform, "android");
      assert.equal(appSession.androidSdkRoot, "/sdk");
      assert.deepEqual(appSession.androidDeviceDeps, { kind: "deps" });
      assert.ok(appSession.androidDeviceRegistry instanceof Map);
      assert.deepEqual(engine.surfaces(), [{ name: "settings", kind: "app", platform: "android" }]);
      assert.deepEqual(await engine.appTarget("settings"), { platform: "android", serial: "emulator-5554", device: "dd-phone" });
    });

    it("refuses an Android target whose device session isn't registered, naming the cause", async function () {
      const { deps, calls } = android();
      const engine = await createEngine({ headless: true }, deps);
      await engine.start(SETTINGS);
      calls.runStep[0].appSession.deviceSessions.clear();
      await assert.rejects(engine.appTarget("settings"), {
        message: "Couldn't find the emulator for `settings`: its device session isn't registered.",
      });
    });

    it("fails the start with the preflight's reason", async function () {
      const { deps, calls } = android();
      deps.androidPreflight = async () => ({ ok: false, reason: "Skipped: no hardware acceleration for the Android emulator." });
      const engine = await createEngine({ headless: true }, deps);
      const result = await engine.start(SETTINGS);
      assert.deepEqual(result, { status: "FAIL", description: "Couldn't start the app: no hardware acceleration for the Android emulator." });
      assert.equal(calls.runStep.length, 0);
    });

    it("shuts down the emulators it booted on close", async function () {
      const { deps, calls } = android();
      const engine = await createEngine({ headless: true }, deps);
      await engine.start(SETTINGS);
      await engine.close();
      assert.equal(calls.teardown, 1);
      assert.equal(calls.devicesTornDown.length, 1);
      assert.equal(calls.devicesTornDown[0], calls.runStep[0].appSession.androidDeviceRegistry);
    });
  });

  describe("iOS simulators (ADR 01282)", function () {
    // runStep registers the app on the simulator the runner acquired, as startAppSurface does.
    const ios = (overrides = {}) => {
      const core = fakeCore(overrides);
      core.calls.iosPreflight = [];
      core.calls.simulatorsTornDown = [];
      core.deps.iosPreflight = async ({ context }) => {
        core.calls.iosPreflight.push(context);
        return { ok: true, appiumEntry: "appium.js", appiumHome: "/home", simulatorDeps: { kind: "sim" }, warnings: [] };
      };
      core.deps.teardownSimulators = async (registry) => core.calls.simulatorsTornDown.push(registry);
      const runStep = core.deps.runStep;
      core.deps.runStep = async (args) => {
        const { step, appSession, context } = args;
        if (step.startSurface?.device?.platform === "ios") {
          core.calls.runStep.push(args);
          const name = "notes";
          appSession.deviceSessions = new Map([["iPhone 16", { udid: "SIM-UDID-1" }]]);
          appSession.surfaces.set(name, { name, platform: context.platform, deviceName: "iPhone 16", driver: core.appDriver });
          appSession.tracker.mru.unshift({ kind: "app", name });
          return { status: "PASS", description: "", outputs: { name } };
        }
        return runStep(args);
      };
      return core;
    };
    const NOTES = { app: "com.example.notes", device: { platform: "ios" } };

    it("starts an iOS app after the runner's iOS preflight, in an ios context", async function () {
      const { deps, calls } = ios();
      const engine = await createEngine({ headless: true }, deps);
      const result = await engine.start(NOTES);
      assert.equal(result.status, "PASS");
      assert.equal(calls.preflight, 0, "no desktop preflight");
      assert.equal(calls.iosPreflight[0].platform, "ios");
      assert.deepEqual(calls.iosPreflight[0].steps, [{ startSurface: NOTES }]);
      const { appSession, context } = calls.runStep[0];
      assert.equal(context.platform, "ios");
      assert.deepEqual(appSession.iosSimulatorDeps, { kind: "sim" });
      assert.ok(appSession.iosSimulatorRegistry instanceof Map);
      assert.deepEqual(engine.surfaces(), [{ name: "notes", kind: "app", platform: "ios" }]);
      assert.deepEqual(await engine.appTarget("notes"), { platform: "ios", udid: "SIM-UDID-1", device: "iPhone 16" });
    });

    it("refuses an iOS target whose device session isn't registered, naming the cause", async function () {
      const { deps, calls } = ios();
      const engine = await createEngine({ headless: true }, deps);
      await engine.start(NOTES);
      calls.runStep[0].appSession.deviceSessions.clear();
      await assert.rejects(engine.appTarget("notes"), {
        message: "Couldn't find the simulator for `notes`: its device session isn't registered.",
      });
    });

    it("fails the start with the preflight's reason", async function () {
      const { deps, calls } = ios();
      deps.iosPreflight = async () => ({ ok: false, reason: "Skipped: Xcode isn't installed." });
      const engine = await createEngine({ headless: true }, deps);
      const result = await engine.start(NOTES);
      assert.deepEqual(result, { status: "FAIL", description: "Couldn't start the app: Xcode isn't installed." });
      assert.equal(calls.runStep.length, 0);
    });

    it("refuses an iOS app in a session that already runs other apps", async function () {
      const { deps } = ios();
      const engine = await createEngine({ headless: true }, deps);
      await engine.start({ app: "charmap.exe", name: "charmap" });
      const result = await engine.start(NOTES);
      assert.deepEqual(result, { status: "FAIL", description: "Couldn't start the app: a test runs apps on one platform: the desktop, Android, or iOS." });
    });

    it("shuts down the simulators it booted on close", async function () {
      const { deps, calls } = ios();
      const engine = await createEngine({ headless: true }, deps);
      await engine.start(NOTES);
      await engine.close();
      assert.equal(calls.simulatorsTornDown.length, 1);
      assert.equal(calls.simulatorsTornDown[0], calls.runStep[0].appSession.iosSimulatorRegistry);
    });
  });

  it("gives a macOS app's bundle id or path as its target", async function () {
    const { deps } = fakeCore();
    const runStep = deps.runStep;
    deps.runStep = async (args) => {
      const result = await runStep(args);
      for (const entry of args.appSession?.surfaces.values() ?? []) entry.platform = "mac";
      return result;
    };
    const engine = await createEngine({ headless: true }, deps);
    await engine.start({ app: "com.apple.TextEdit", name: "textedit" });
    assert.deepEqual(await engine.appTarget("textedit"), { platform: "mac", app: "com.apple.TextEdit" });
  });

  it("gives a Windows app's top-level window handles as numbers", async function () {
    const { deps } = fakeCore({ appWindows: async () => ["0x1A2B", "0x10"] });
    const runStep = deps.runStep;
    deps.runStep = async (args) => {
      const result = await runStep(args);
      for (const entry of args.appSession?.surfaces.values() ?? []) entry.platform = "windows";
      return result;
    };
    const engine = await createEngine({ headless: true }, deps);
    await engine.start({ app: "charmap.exe", name: "charmap" });
    assert.deepEqual(await engine.appTarget("charmap"), { platform: "windows", handles: [0x1a2b, 0x10] });
    await assert.rejects(engine.appTarget("nope"), { message: "Couldn't find surface `nope`." });
  });
});
