// The inspector's engine: starts surfaces and runs steps through the runner's
// own runStep, with fakes for Chrome, Appium, and the app driver (ADR 01271).
import assert from "node:assert/strict";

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
    await engine.screenshot("a.png");
    await engine.screenshot("b.png", "chrome");
    assert.match(calls.appShot, /a\.png$/);
    assert.match(calls.browserShot, /b\.png$/);
    await assert.rejects(engine.pageSource("nope"), { message: "Couldn't find surface `nope`." });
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
});
