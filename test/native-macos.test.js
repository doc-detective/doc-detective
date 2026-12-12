// The macOS app-recording helper (ADR 01281): the Node side against a fake
// child process. The real helper needs Accessibility and Input Monitoring
// grants, which CI can't give; the fixtures cover it on a developer Mac.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import fs from "node:fs";

let startMacosCapture, macosFailureMessage, MACOS_HELPER_SOURCE;

function fakeSpawn() {
  const calls = [];
  const written = [];
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stdin.on("data", (d) => written.push(...String(d).split("\n").filter(Boolean).map((l) => JSON.parse(l))));
  child.stdin.on("finish", () => { child.stdinEnded = true; });
  child.killed = false;
  child.kill = () => { child.killed = true; child.exit(null); };
  child.line = (obj) => child.stdout.write((typeof obj === "string" ? obj : JSON.stringify(obj)) + "\n");
  child.exit = (code) => { child.stdout.end(); setImmediate(() => child.emit("close", code)); };
  const spawn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return child; };
  return { spawn, child, calls, written };
}

const tick = () => new Promise((r) => setTimeout(r, 20));
const BINARY = "/cache/recorder/macos-recorder-0123456789ab";
const APP = { app: "com.apple.TextEdit" };
const EL = { role: "XCUIElementTypeButton", name: "Bold", text: null, id: "boldButton", bounds: { x: 398, y: 276, width: 28, height: 24 } };

describe("native macOS capture (ADR 01281)", function () {
  before(async function () {
    ({ startMacosCapture, macosFailureMessage } = await import("../dist/recorder/native/macos.js"));
    ({ MACOS_HELPER_SOURCE } = await import("../dist/recorder/native/macosBuild.js"));
  });

  it("writes each error code the recorder maps to a message", function () {
    const source = fs.readFileSync(MACOS_HELPER_SOURCE, "utf8");
    for (const code of ["accessibility", "input-monitoring", "no-display", "no-simulator-window"])
      assert.ok(source.includes(`code: "${code}"`), `the helper should write code ${code}`);
  });

  it("spawns the built helper directly and sends an app target first", async function () {
    const f = fakeSpawn();
    startMacosCapture({ binary: BINARY, target: APP, onEvent: () => {}, spawn: f.spawn });
    assert.equal(f.calls[0].cmd, BINARY);
    assert.deepEqual(f.calls[0].args, []);
    assert.deepEqual(f.calls[0].opts.stdio, ["pipe", "pipe", "ignore"]);
    await tick();
    assert.deepEqual(f.written, [{ command: "target", app: "com.apple.TextEdit" }]);
  });

  it("sends a simulator target with the device size", async function () {
    const f = fakeSpawn();
    startMacosCapture({
      binary: BINARY,
      target: { simulator: "iPhone 16", deviceSize: { width: 393, height: 852 } },
      onEvent: () => {},
      spawn: f.spawn,
    });
    await tick();
    assert.deepEqual(f.written, [{ command: "target", simulator: "iPhone 16", deviceSize: { width: 393, height: 852 } }]);
  });

  it("forwards each JSON line as an event, resolves ready, and skips other lines", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startMacosCapture({ binary: BINARY, target: APP, onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.line({ event: "ready" });
    await cap.ready;
    f.child.line("not json");
    f.child.line({ notAnEvent: 1 });
    f.child.line({ event: "click", x: 412, y: 288, element: EL });
    f.child.line({ event: "input", password: true, element: { ...EL, role: "XCUIElementTypeSecureTextField" } });
    f.child.line({ event: "simulator-click", x: 1120, y: 640, screen: { x: 980, y: 120, width: 393, height: 852 } });
    await tick();
    assert.deepEqual(events.map((e) => e.event), ["ready", "click", "input", "simulator-click"]);
    assert.equal(events[1].element.id, "boldButton");
    assert.deepEqual(events[3].screen, { x: 980, y: 120, width: 393, height: 852 });
  });

  it("writes pause, resume, and stop commands, and a requested stop isn't an error", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startMacosCapture({ binary: BINARY, target: APP, onEvent: (e) => events.push(e), spawn: f.spawn });
    cap.pause();
    cap.resume();
    const stopped = cap.stop();
    await tick();
    assert.deepEqual(f.written, [
      { command: "target", app: "com.apple.TextEdit" },
      { command: "pause" },
      { command: "resume" },
      { command: "stop" },
    ]);
    assert.equal(f.child.stdinEnded, true);
    f.child.exit(0);
    await stopped;
    assert.deepEqual(events, []);
  });

  it("passes `closed` through, and the exit after it isn't an error", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startMacosCapture({ binary: BINARY, target: APP, onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.line({ event: "ready" });
    await cap.ready;
    f.child.line({ event: "closed" });
    f.child.exit(0);
    await tick();
    assert.deepEqual(events, [{ event: "ready" }, { event: "closed" }]);
    await cap.stop(); // safe after the helper is gone
  });

  it("lets a helper that is still writing queued events finish before it stops", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startMacosCapture({ binary: BINARY, target: APP, onEvent: (e) => events.push(e), spawn: f.spawn, stopTimeoutMs: 150 });
    const stopped = cap.stop();
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 40));
      f.child.line({ event: "click", x: i, y: 0, element: EL });
    }
    f.child.exit(0);
    await stopped;
    assert.equal(f.child.killed, false);
    assert.equal(events.length, 6);
  });

  it("kills a helper that ignores stop", async function () {
    const f = fakeSpawn();
    const cap = startMacosCapture({ binary: BINARY, target: APP, onEvent: () => {}, spawn: f.spawn, stopTimeoutMs: 30 });
    await cap.stop();
    assert.equal(f.child.killed, true);
  });

  it("surfaces an exit before ready as one terminal error and rejects ready", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startMacosCapture({ binary: BINARY, target: APP, onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.exit(3);
    await assert.rejects(cap.ready, { message: "Couldn't start the app recorder: it exited with code 3." });
    await tick();
    assert.deepEqual(events, [{ event: "error", message: "Couldn't start the app recorder: it exited with code 3." }]);
    await cap.stop();
  });

  it("surfaces an exit after ready as one terminal error", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startMacosCapture({ binary: BINARY, target: APP, onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.line({ event: "ready" });
    await cap.ready;
    f.child.exit(null);
    await tick();
    assert.deepEqual(events.slice(1), [{ event: "error", message: "Couldn't keep recording: the recorder exited with code null." }]);
  });

  it("passes the helper's error and its code through once, not twice", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startMacosCapture({ binary: BINARY, target: APP, onEvent: (e) => events.push(e), spawn: f.spawn });
    const message = "Couldn't record: macOS Accessibility permission isn't granted.";
    f.child.line({ event: "error", message, code: "accessibility" });
    f.child.exit(1);
    await assert.rejects(cap.ready, { message });
    await tick();
    assert.deepEqual(events, [{ event: "error", message, code: "accessibility" }]);
  });

  it("drops an unknown error code", async function () {
    const f = fakeSpawn();
    const events = [];
    startMacosCapture({ binary: BINARY, target: APP, onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.line({ event: "error", message: "Couldn't read the bundle id of `/x.app`.", code: "other" });
    f.child.exit(1);
    await tick();
    assert.deepEqual(events, [{ event: "error", message: "Couldn't read the bundle id of `/x.app`." }]);
  });

  it("reports a spawn failure as a terminal error", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startMacosCapture({ binary: BINARY, target: APP, onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.emit("error", Object.assign(new Error(`spawn ${BINARY} EACCES`), { code: "EACCES" }));
    await assert.rejects(cap.ready);
    assert.deepEqual(events, [{ event: "error", message: "Couldn't start the app recorder: the macOS helper didn't run." }]);
    await cap.stop();
  });

  describe("macosFailureMessage", function () {
    const who = { app: "com.apple.TextEdit", device: "iPhone 16" };
    it("names Accessibility", function () {
      assert.equal(
        macosFailureMessage("accessibility", who),
        "Couldn't record `com.apple.TextEdit`: macOS Accessibility permission isn't granted. Open System Settings → Privacy & Security → Accessibility, enable the app that runs Doc Detective, then restart it and rerun."
      );
    });
    it("names Input Monitoring", function () {
      assert.equal(
        macosFailureMessage("input-monitoring", who),
        "Couldn't record `com.apple.TextEdit`: macOS Input Monitoring permission isn't granted. Open System Settings → Privacy & Security → Input Monitoring, enable the app that runs Doc Detective, then restart it and rerun."
      );
    });
    it("names the missing display", function () {
      assert.equal(
        macosFailureMessage("no-display", who),
        "Couldn't record `com.apple.TextEdit`: recording an app needs a display, and none is available."
      );
    });
    it("names the Simulator window", function () {
      assert.equal(
        macosFailureMessage("no-simulator-window", who),
        "Couldn't record on `iPhone 16`: its Simulator window isn't open. Open it with `open -a Simulator`, then rerun."
      );
    });
  });
});
