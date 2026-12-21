// The Windows app-recording helper (ADR 01272): the Node side against a fake
// child process, then the real PowerShell helper on Character Map (Windows only).
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { spawn as nodeSpawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let startWindowsCapture, WINDOWS_HELPER, NO_DESKTOP;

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
const EL = { role: "Pane", name: "Select", text: "Select", id: "103", bounds: { x: 1, y: 2, width: 3, height: 4 } };

describe("native Windows capture (ADR 01272)", function () {
  before(async function () {
    ({ startWindowsCapture, WINDOWS_HELPER, NO_DESKTOP } = await import("../dist/recorder/native/windows.js"));
  });

  it("writes the exact no-desktop error that record maps to the display message", function () {
    assert.ok(fs.readFileSync(WINDOWS_HELPER, "utf8").includes(`"${NO_DESKTOP}"`));
  });

  it("spawns the shipped helper with PowerShell and sends the window handles first", function () {
    const f = fakeSpawn();
    startWindowsCapture({ handles: [1180342, 66930], onEvent: () => {}, spawn: f.spawn });
    assert.equal(f.calls[0].cmd, "powershell.exe");
    assert.deepEqual(f.calls[0].args, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", WINDOWS_HELPER]);
    assert.ok(fs.existsSync(WINDOWS_HELPER), `${WINDOWS_HELPER} should ship in dist`);
    return tick().then(() => assert.deepEqual(f.written, [{ command: "windows", handles: [1180342, 66930] }]));
  });

  it("forwards each JSON line as an event, resolves ready, and skips other lines", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startWindowsCapture({ handles: [1], onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.line({ event: "ready" });
    await cap.ready;
    f.child.line("not json");
    f.child.line({ notAnEvent: 1 });
    f.child.line({ event: "click", x: 5, y: 6, element: EL });
    f.child.line({ event: "input", password: true, element: { ...EL, text: null } });
    await tick();
    assert.deepEqual(events.map((e) => e.event), ["ready", "click", "input"]);
    assert.equal(events[1].element.id, "103");
    assert.equal("value" in events[2], false);
  });

  it("writes windows, pause, resume, and stop commands", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startWindowsCapture({ handles: [1], onEvent: (e) => events.push(e), spawn: f.spawn });
    cap.setWindows([7, 8]);
    cap.pause();
    cap.resume();
    const stopped = cap.stop();
    await tick();
    assert.deepEqual(f.written, [
      { command: "windows", handles: [1] },
      { command: "windows", handles: [7, 8] },
      { command: "pause" },
      { command: "resume" },
      { command: "stop" },
    ]);
    assert.equal(f.child.stdinEnded, true);
    f.child.exit(0);
    await stopped;
    assert.deepEqual(events, [], "a requested stop isn't an error");
  });

  // A busy runner leaves the helper seconds behind (slow click lookups); the stop command queues
  // after those events, so a helper still writing them is draining, not hung.
  it("lets a helper that is still writing queued events finish before it stops", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startWindowsCapture({ handles: [1], onEvent: (e) => events.push(e), spawn: f.spawn, stopTimeoutMs: 150 });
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
    const cap = startWindowsCapture({ handles: [1], onEvent: () => {}, spawn: f.spawn, stopTimeoutMs: 30 });
    await cap.stop();
    assert.equal(f.child.killed, true);
  });

  it("surfaces an unexpected exit as one terminal error and rejects ready", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startWindowsCapture({ handles: [1], onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.exit(3);
    await assert.rejects(cap.ready);
    await tick();
    assert.equal(events.length, 1);
    assert.equal(events[0].event, "error");
    assert.equal(events[0].message, "Couldn't start the app recorder: it exited with code 3.");
    await cap.stop(); // safe after a crash
  });

  it("passes the helper's own error through once, not twice", async function () {
    const f = fakeSpawn();
    const events = [];
    startWindowsCapture({ handles: [1], onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.line({ event: "error", message: "Couldn't install the mouse hook." });
    f.child.exit(1);
    await tick();
    assert.deepEqual(events, [{ event: "error", message: "Couldn't install the mouse hook." }]);
  });

  it("reports a spawn failure as a terminal error", async function () {
    const f = fakeSpawn();
    const events = [];
    const cap = startWindowsCapture({ handles: [1], onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.emit("error", Object.assign(new Error("spawn powershell.exe ENOENT"), { code: "ENOENT" }));
    await assert.rejects(cap.ready);
    assert.equal(events.length, 1);
    assert.equal(events[0].event, "error");
    await cap.stop();
  });

  // The real helper on a real desktop. Clicks land only on Character Map
  // windows this test started (checked with WindowFromPoint first), and only
  // those processes are closed, by PID.
  it("passes the helper's `before` through, so the step clears a field that held text", async function () {
    const { createEventConverter } = await import("../dist/recorder/native/convert.js");
    const { eventsToSteps } = await import("../dist/recorder/steps.js");
    const f = fakeSpawn();
    const events = [];
    const cap = startWindowsCapture({ handles: [1], onEvent: (e) => events.push(e), spawn: f.spawn });
    f.child.line({ event: "ready" });
    await cap.ready;
    const field = { role: "Edit", name: "Characters to copy :", text: "Hi there", id: "104", bounds: { x: 1, y: 2, width: 3, height: 4 } };
    f.child.line({ event: "input", value: "Hi there", before: 2, element: field });
    await tick();
    const convert = createEventConverter({ find: async () => [{ ...field.bounds, role: "Edit" }] });
    const out = [];
    for (const e of events.filter((e) => e.event === "input")) out.push(await convert(e));
    assert.deepEqual(eventsToSteps(out.filter(Boolean)), [
      { type: { keys: ["$DELETE$", "$DELETE$", "$BACKSPACE$", "$BACKSPACE$", "Hi there"], elementId: "104" } },
    ]);
  });

  describe("on a real desktop", function () {
    const charmap = "C:\\Windows\\System32\\charmap.exe";
    const pids = [];
    before(function () {
      if (process.platform !== "win32" || !fs.existsSync(charmap)) this.skip();
    });
    // Each test's Character Maps stay on top, so they go before the next test starts its own.
    afterEach(function () {
      for (const pid of pids.splice(0)) {
        try { process.kill(pid); } catch {}
      }
    });

    const driver = path.resolve("test", "native-windows-driver.ps1");
    // Async, so the helper's events are read (and timed) while the driver acts.
    const ps = (...args) =>
      new Promise((resolve, reject) => {
        const child = nodeSpawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", driver, ...args]);
        let out = "";
        child.stdout.on("data", (d) => (out += d));
        child.stderr.on("data", (d) => (out += d));
        child.on("close", (code) =>
          code === 0 ? resolve(JSON.parse(out.trim().split("\n").pop())) : reject(new Error(`driver ${args[0]} failed: ${out}`)));
      });

    // Character Map's field ends its value with a CR, which the recorder trims from the value,
    // so `before` doesn't count it either.
    const trimmed = (s) => s.replace(/[\r\n]+$/, "");

    // A click's UI Automation lookup can take seconds on a busy machine (GitHub's Windows
    // runner), and events queue behind it. A copy of the helper that waits 1.5 s in each click
    // stands in for that: the field's focus is handled only after the driver has typed.
    it("records typing that lands while the helper is still looking up earlier clicks", async function () {
      this.timeout(90000);
      const source = fs.readFileSync(WINDOWS_HELPER, "utf8");
      const hook = "static void OnClick(int x, int y) {";
      assert.ok(source.includes(hook), "the helper's click handler moved; update this test");
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-slow-helper-"));
      const slow = path.join(dir, "windows-recorder.ps1");
      fs.writeFileSync(slow, source.replace(hook, `${hook} Thread.Sleep(1500);`));
      const spawnSlow = (cmd, args, opts) => nodeSpawn(cmd, args.map((a) => (a === WINDOWS_HELPER ? slow : a)), opts);
      try {
        const setup = await ps("start", charmap);
        pids.push(setup.pidA, setup.pidB);
        if (!setup.ok) this.skip(); // another window covers the test windows
        const events = [];
        const cap = startWindowsCapture({ handles: [setup.hwndA], onEvent: (e) => events.push(e), spawn: spawnSlow });
        await cap.ready;
        const acts = await ps("act", JSON.stringify(setup));
        // Four queued clicks at 1.5 s each, then the rest.
        await new Promise((r) => setTimeout(r, 8000));
        await cap.stop();
        assert.ok(acts.foreground, "Character Map should be in front before typing");
        const inputs = events.filter((e) => e.event === "input" && e.element && e.element.id === "104");
        assert.ok(inputs.length, `no input in the field: ${JSON.stringify({ acts, events })}`);
        assert.equal(inputs.at(-1).value, acts.value);
        assert.equal(inputs[0].before, trimmed(acts.prefill).length, JSON.stringify(inputs));
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    // GitHub's Windows runner raises focus events for a notification's web content while the
    // keyboard stays in the recorded field. The field keeps being watched, so its typing and the
    // Enter that follows still count. The helper's `focus` test command stands in for that event
    // (a real one can't be raised from outside the foreground). 500 ms after the field's click
    // arrives, it focuses the other Character Map: after the driver raises the field's focus
    // again (400 ms), before it types (700 ms).
    it("keeps the field when another window raises a focus event and the keyboard stays put", async function () {
      this.timeout(90000);
      const setup = await ps("start", charmap);
      pids.push(setup.pidA, setup.pidB);
      if (!setup.ok) this.skip(); // another window covers the test windows
      // The driver types only once the helper has handled the focus: its trace for the command
      // creates `ack`.
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-focus-ack-"));
      const ack = path.join(dir, "ack");
      const events = [];
      let helper;
      let timer;
      const spawnKeep = (cmd, args, opts) =>
        (helper = nodeSpawn(cmd, args, { ...opts, env: { ...process.env, DOC_DETECTIVE_RECORDER_TRACE: "1" } }));
      const onEvent = (e) => {
        if (e.event === "trace") {
          if (e.kind === "cmd" && e.cmd && e.cmd.command === "focus") fs.writeFileSync(ack, "");
          return;
        }
        events.push(e);
        if (e.event === "click" && e.element && e.element.id === "104")
          timer = setTimeout(() => helper.stdin.write(JSON.stringify({ command: "focus", handle: setup.hwndB }) + "\n"), 500);
      };
      const cap = startWindowsCapture({ handles: [setup.hwndA], onEvent, spawn: spawnKeep });
      let acts;
      try {
        await cap.ready;
        acts = await ps("act", JSON.stringify({ ...setup, ack }));
        await new Promise((r) => setTimeout(r, 1500));
      } finally {
        clearTimeout(timer);
        await cap.stop();
        fs.rmSync(dir, { recursive: true, force: true });
      }
      assert.ok(acts.acked, `the helper should handle the focus before typing: ${JSON.stringify(acts)}`);
      assert.ok(acts.foreground, "Character Map should be in front before typing");
      const inputs = events.filter((e) => e.event === "input" && e.element && e.element.id === "104");
      assert.ok(inputs.length, `no input in the field: ${JSON.stringify({ acts, events })}`);
      assert.equal(inputs.at(-1).value, acts.value);
      assert.equal(inputs[0].before, trimmed(acts.prefill).length);
      const key = events.find((e) => e.event === "key");
      assert.equal(key && key.element && key.element.id, "104", JSON.stringify(events));
    });

    it("records a click and typing in Character Map, and nothing from another window", async function () {
      this.timeout(90000);
      const setup = await ps("start", charmap);
      pids.push(setup.pidA, setup.pidB);
      if (!setup.ok) this.skip(); // another window covers the test windows

      const events = [];
      let helper;
      const spawnKeep = (cmd, args, opts) => (helper = nodeSpawn(cmd, args, opts));
      const cap = startWindowsCapture({ handles: [setup.hwndA], onEvent: (e) => events.push({ ...e, at: Date.now() }), spawn: spawnKeep });
      await cap.ready;
      const acts = await ps("act", JSON.stringify({ ...setup, bg: "zzz" }));
      // The other window is in front and the field changed: a focus event there makes the helper
      // look at the field again.
      helper.stdin.write(JSON.stringify({ command: "focus", handle: setup.hwndB }) + "\n");
      await new Promise((r) => setTimeout(r, 1500));
      await cap.stop();

      fs.mkdirSync(".tmp", { recursive: true });
      fs.writeFileSync(path.join(".tmp", "native-windows-real.json"), JSON.stringify({ setup, acts, events }, null, 2));

      assert.ok(acts.foreground, "Character Map should be in front before typing");
      assert.equal(events.filter((e) => e.event === "error").length, 0, JSON.stringify(events));
      const clicks = events.filter((e) => e.event === "click");
      const select = clicks.find((e) => e.element && e.element.id === "103");
      assert.ok(select, `no click on Select: ${JSON.stringify(clicks)}`);
      assert.equal(typeof select.element.role, "string");
      assert.equal(select.element.name, "Select");
      const inputs = events.filter((e) => e.event === "input");
      const last = inputs.filter((e) => e.element && e.element.id === "104").pop();
      assert.ok(last, `no input in the field: ${JSON.stringify({ acts, events })}`);
      assert.equal(last.value, acts.value);
      // The field held Select's character when it took focus; the first input says so.
      const first = inputs.find((e) => e.element && e.element.id === "104");
      assert.ok(acts.prefill, `the field should hold text before typing: ${JSON.stringify(acts)}`);
      assert.equal(first.before, trimmed(acts.prefill).length);
      assert.equal(inputs.filter((e) => "before" in e).length, 1, "only the first input since focus carries before");
      assert.match(last.value, /abc/);
      const key = events.find((e) => e.event === "key");
      assert.equal(key && key.key, "Enter");
      assert.equal(key.element && key.element.id, "104");
      const outside = clicks.filter((e) => e.x === setup.outside.x && e.y === setup.outside.y);
      assert.deepEqual(outside, [], "a click in another window is dropped");
      assert.ok(acts.outsideClicked, "the click outside Character Map was sent");
      // The field changed after the other window came to the front: that isn't typing.
      if (acts.bgForeground)
        assert.deepEqual(inputs.filter((e) => /zzz/.test(e.value || "")), [], JSON.stringify(inputs));
    });
  });
});
