// Phase A7 — recording on app surfaces and mobile devices.
// startRecording's app-surface routing (desktop ffmpeg window capture) and
// the internal device engine (Appium startRecordingScreen on android/ios),
// exercised with fake drivers/app sessions — no real ffmpeg or Appium.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { spawn } from "node:child_process";

import { startRecording } from "../dist/core/tests/startRecording.js";
import { stopRecording } from "../dist/core/tests/stopRecording.js";
import { runStep } from "../dist/core/tests.js";
import { getFfmpegPath } from "../dist/core/tests/ffmpegRecorder.js";

// Read a video's frame size by parsing `ffmpeg -i` stderr (the bundled
// package has no ffprobe). Laxer than the recorder's capture parser — test
// videos here are tiny (2-digit dimensions), which real captures never are.
async function probeVideoSize(videoPath) {
  const ffmpegPath = await getFfmpegPath({});
  const stderr = await new Promise((resolve) => {
    const child = spawn(ffmpegPath, ["-i", videoPath]);
    let out = "";
    child.stderr?.on("data", (d) => {
      out += d.toString();
    });
    // `ffmpeg -i` exits non-zero (no output specified) — stderr still has
    // the stream info.
    child.on("close", () => resolve(out));
    child.on("error", () => resolve(out));
  });
  const m = /Stream #\d+:\d+.*?Video:.*?\s(\d{2,5})x(\d{2,5})\b/.exec(stderr);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

function makeAppSession({ surfaces = [], deviceSessions = [], activeApp } = {}) {
  return {
    surfaces: new Map(surfaces.map((s) => [s.name, s])),
    deviceSessions: new Map(deviceSessions.map((d) => [d.name, d])),
    recordingHost: { state: { recordings: [] } },
    activeApp: activeApp ?? surfaces[0]?.name,
  };
}

// A fake ffmpeg process handle that "starts" successfully.
function makeFakeProc() {
  return {
    exitCode: null,
    stderr: { on() {} },
    on() {},
    stdin: { write() {}, end() {} },
    kill() {},
  };
}

describe("startRecording: app surfaces (desktop)", function () {
  this.timeout(15000);
  let tmpDir;
  const config = {};

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apprec-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("FAILs when the named app surface isn't open", async function () {
    const result = await startRecording({
      config,
      context: { platform: "windows" },
      step: {
        stepId: "x",
        record: { path: path.join(tmpDir, "a.mp4"), surface: { app: "ghost" } },
      },
      driver: undefined,
      appSession: makeAppSession(),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't find an open app surface named `ghost`/);
  });

  it("records a selected window's rect (windows, ADR 01036)", async function () {
    const windows = [
      { handle: "0xA", title: "Main", pid: 100, rect: { x: 0, y: 0, width: 800, height: 600 } },
      { handle: "0xB", title: "Dialog", pid: 100, rect: { x: 50, y: 60, width: 300, height: 200 } },
    ];
    const state = { current: "0xA" };
    const appDriver = {
      state,
      async getWindowHandles() {
        return windows.map((w) => w.handle);
      },
      async getWindowHandle() {
        return state.current;
      },
      async switchToWindow(handle) {
        if (!windows.some((w) => w.handle === handle))
          throw new Error("no such window");
        state.current = handle;
      },
      async getTitle() {
        return windows.find((w) => w.handle === state.current)?.title ?? "";
      },
      async $() {
        return {
          getAttribute: async (name) =>
            name === "ProcessId"
              ? String(windows.find((w) => w.handle === state.current)?.pid ?? "")
              : null,
        };
      },
      async getWindowRect() {
        return windows.find((w) => w.handle === state.current)?.rect;
      },
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "notepad",
          appId: "notepad.exe",
          driver: appDriver,
          platform: "windows",
          mainWindowHandle: "0xA",
          appPid: 100,
          knownWindows: ["0xA"],
          foreignWindows: new Set(),
        },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "windows" },
      step: {
        stepId: "x",
        record: {
          path: path.join(tmpDir, "a.mp4"),
          surface: { app: "notepad", window: { title: "Dialog" } },
        },
      },
      driver: undefined,
      appSession,
      deps: {
        spawn: () => makeFakeProc(),
        getFfmpegPath: async () => "ffmpeg",
      },
    });
    assert.equal(result.status, "PASS");
    // The crop is the DIALOG's rect, unscaled + pending-scale as usual.
    assert.deepEqual(result.recording.cropRect, { x: 50, y: 60, w: 300, h: 200 });
    assert.equal(result.recording.cropPendingScale, true);
  });

  it("mac: the default window crop uses the window ELEMENT rect, not the full-screen getWindowRect", async function () {
    // Mac2's getWindowRect() returns the whole main screen (the latent A7
    // bug) — the crop must come from the window element instead.
    const windowEl = {
      elementId: "w1",
      async getAttribute(name) {
        return name === "title" ? "Untitled" : null;
      },
      async isExisting() {
        return true;
      },
    };
    const appDriver = {
      async getWindowRect() {
        return { x: 0, y: 0, width: 3840, height: 2160 };
      },
      async $$() {
        return [windowEl];
      },
      async getElementRect(id) {
        assert.equal(id, "w1");
        return { x: 40, y: 50, width: 800, height: 600 };
      },
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "TextEdit",
          appId: "com.apple.TextEdit",
          driver: appDriver,
          platform: "mac",
        },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "mac" },
      step: {
        stepId: "x",
        record: {
          path: path.join(tmpDir, "mac.mp4"),
          surface: { app: "TextEdit" },
        },
      },
      driver: undefined,
      appSession,
      deps: {
        spawn: () => makeFakeProc(),
        getFfmpegPath: async () => "ffmpeg",
      },
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(result.recording.cropRect, { x: 40, y: 50, w: 800, h: 600 });
    assert.equal(result.recording.cropPendingScale, true);
  });

  it("mobile: a window selector on a record FAILs single-window (was SKIP in A7)", async function () {
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "chat",
          appId: "com.example.chat",
          driver: {},
          platform: "android",
          deviceName: "Pixel_7",
        },
      ],
      deviceSessions: [
        { name: "Pixel_7", driver: {}, foregroundApp: "com.example.chat" },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "android" },
      step: {
        stepId: "x",
        record: {
          path: path.join(tmpDir, "m.mp4"),
          surface: { app: "chat", window: -1 },
        },
      },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /have a single window/);
  });

  it("SKIPs a viewport target on an app surface with guidance", async function () {
    const appSession = makeAppSession({
      surfaces: [
        { name: "notepad", appId: "notepad.exe", driver: {}, platform: "windows" },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "windows" },
      step: {
        stepId: "x",
        record: {
          path: path.join(tmpDir, "a.mp4"),
          surface: { app: "notepad" },
          engine: { name: "ffmpeg", target: "viewport" },
        },
      },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /viewport/);
    assert.match(result.description, /window.*display|display.*window/);
  });

  it("SKIPs an explicit browser engine on an app surface with guidance", async function () {
    const appSession = makeAppSession({
      surfaces: [
        { name: "notepad", appId: "notepad.exe", driver: {}, platform: "windows" },
      ],
    });
    const result = await startRecording({
      config,
      context: {
        platform: "windows",
        browser: { name: "chrome", headless: false },
      },
      step: {
        stepId: "x",
        record: {
          path: path.join(tmpDir, "a.mp4"),
          surface: { app: "notepad" },
          engine: "browser",
        },
      },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /^Skipped: the `browser` engine/);
  });

  it("records an app surface with an unscaled window crop rect (default window target)", async function () {
    let cursorTouched = false;
    const appDriver = {
      getWindowRect: async () => ({ x: 10, y: 20, width: 300, height: 200 }),
      execute: async () => {
        cursorTouched = true;
        return 1;
      },
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "notepad",
          appId: "notepad.exe",
          driver: appDriver,
          platform: "windows",
        },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "windows" },
      step: {
        stepId: "x",
        record: { path: path.join(tmpDir, "a.mp4"), surface: { app: "notepad" } },
      },
      driver: undefined,
      appSession,
      deps: {
        spawn: () => makeFakeProc(),
        getFfmpegPath: async () => "ffmpeg",
      },
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.type, "ffmpeg");
    // Unscaled driver units + a pending-scale marker: the stop-side transcode
    // derives the physical-pixel scale from the capture frame size.
    assert.deepEqual(result.recording.cropRect, { x: 10, y: 20, w: 300, h: 200 });
    assert.equal(result.recording.cropPendingScale, true);
    // No browser session: the synthetic cursor is a browser-page concept.
    assert.equal(cursorTouched, false);
  });

  it("parses the capture frame size eagerly from ffmpeg's stderr", async function () {
    const appDriver = {
      getWindowRect: async () => ({ x: 0, y: 0, width: 100, height: 100 }),
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "notepad",
          appId: "notepad.exe",
          driver: appDriver,
          platform: "windows",
        },
      ],
    });
    let stderrListener;
    const proc = {
      ...makeFakeProc(),
      stderr: {
        on(event, cb) {
          if (event === "data") stderrListener = cb;
        },
      },
    };
    const result = await startRecording({
      config,
      context: { platform: "windows" },
      step: {
        stepId: "x",
        record: { path: path.join(tmpDir, "a.mp4"), surface: { app: "notepad" } },
      },
      driver: undefined,
      appSession,
      deps: { spawn: () => proc, getFfmpegPath: async () => "ffmpeg" },
    });
    assert.equal(result.status, "PASS");
    // Simulate ffmpeg printing its input stream line after startup, split
    // across chunks — the parse must be eager and cumulative, not a tail.
    stderrListener(Buffer.from("Input #0, gdigrab, from 'desktop':\n  Stream #0:0: "));
    stderrListener(Buffer.from("Video: bmp, bgra, 2560x1440, 30 fps\n"));
    assert.deepEqual(result.recording.captureInfo.frameSize, {
      w: 2560,
      h: 1440,
    });
  });

  it("explicit display target on an app surface records without a crop", async function () {
    const appDriver = {
      getWindowRect: async () => ({ x: 10, y: 20, width: 300, height: 200 }),
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "notepad",
          appId: "notepad.exe",
          driver: appDriver,
          platform: "windows",
        },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "windows" },
      step: {
        stepId: "x",
        record: {
          path: path.join(tmpDir, "a.mp4"),
          surface: { app: "notepad" },
          engine: { name: "ffmpeg", target: "display" },
        },
      },
      driver: undefined,
      appSession,
      deps: {
        spawn: () => makeFakeProc(),
        getFfmpegPath: async () => "ffmpeg",
      },
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.type, "ffmpeg");
    assert.equal(result.recording.cropRect, undefined);
    assert.equal(result.recording.cropPendingScale, undefined);
  });
});

// macOS gives frames to the first of two screen captures only, and the other
// never gets one, even after the first stops (ADR 01253).
describe("startRecording: a second screen capture on macOS", function () {
  this.timeout(15000);
  let tmpDir;

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-secondrec-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function startSecond({ active, platform = "darwin", gotFrames = false, record = {}, sessions }) {
    const killed = [];
    const proc = { ...makeFakeProc(), kill: (signal) => killed.push(signal) };
    const state = { recordings: active };
    if (sessions) state.sessionRegistry = { sessions };
    const result = await startRecording({
      config: {},
      context: { platform: "mac" },
      step: { stepId: "x", record: { path: path.join(tmpDir, "second.mp4"), ...record } },
      driver: { state },
      deps: {
        platform,
        firstFrameTimeoutMs: 50,
        getFfmpegPath: async () => "ffmpeg",
        spawn: (_bin, args) => {
          // ffmpeg creates the file with its first frame.
          if (gotFrames) fs.writeFileSync(args[args.length - 1], "");
          return proc;
        },
      },
    });
    if (result.recording?.tempPath) fs.rmSync(result.recording.tempPath, { force: true });
    return { result, killed };
  }

  it("is SKIPPED with the reason when it gets no frames, and leaves a handle for its stopRecord", async function () {
    const { result, killed } = await startSecond({ active: [{ type: "ffmpeg" }] });
    assert.equal(result.status, "SKIPPED");
    assert.equal(
      result.description,
      "Skipped: macOS gave this recording no frames, because another screen recording is running in this context. Stop that one with `stopRecord` first."
    );
    assert.deepEqual(killed, ["SIGKILL"]);
    assert.equal(result.recording.type, "phantom");
    assert.equal(result.recording.skipReason, "screenInUse");
  });

  it("finds a running capture on another browser session of the context", async function () {
    const other = { driver: { state: { recordings: [{ type: "ffmpeg" }] } } };
    const { result } = await startSecond({ active: [], sessions: new Map([["other", other]]) });
    assert.equal(result.status, "SKIPPED");
  });

  it("records when it does get frames", async function () {
    const { result, killed } = await startSecond({ active: [{ type: "ffmpeg" }], gotFrames: true });
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.type, "ffmpeg");
    assert.deepEqual(killed, []);
  });

  it("doesn't wait for a frame with no other screen capture, or off macOS", async function () {
    for (const options of [
      { active: [] },
      { active: [{ type: "MediaRecorder" }, { type: "phantom" }] },
      { active: [{ type: "ffmpeg" }], platform: "win32" },
      { active: [{ type: "ffmpeg" }], platform: "linux" },
    ]) {
      const { result } = await startSecond(options);
      assert.equal(result.status, "PASS", JSON.stringify(options));
      assert.equal(result.recording.type, "ffmpeg");
    }
  });
});

describe("startRecording: device engine (android/ios)", function () {
  this.timeout(15000);
  let tmpDir;
  const config = {};

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-devrec-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("records an android app surface via startRecordingScreen (no ffmpeg spawn)", async function () {
    let recordingOpts = null;
    let spawned = false;
    const appDriver = {
      startRecordingScreen: async (opts) => {
        recordingOpts = opts;
      },
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "chat",
          appId: "com.example.chat",
          driver: appDriver,
          platform: "android",
          deviceName: "Pixel_7",
        },
      ],
      deviceSessions: [
        { name: "Pixel_7", driver: appDriver, foregroundApp: "com.example.chat" },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "android" },
      step: {
        stepId: "x",
        record: { path: path.join(tmpDir, "a.mp4"), surface: { app: "chat" } },
      },
      driver: undefined,
      appSession,
      deps: {
        spawn: () => {
          spawned = true;
          return makeFakeProc();
        },
      },
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.type, "appium");
    assert.equal(result.recording.driver, appDriver);
    assert.equal(result.recording.targetPath, path.join(tmpDir, "a.mp4"));
    assert.equal(recordingOpts.timeLimit, 1800);
    assert.equal(spawned, false);
  });

  it("passes iOS-specific options (videoType h264)", async function () {
    let recordingOpts = null;
    const appDriver = {
      startRecordingScreen: async (opts) => {
        recordingOpts = opts;
      },
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "app",
          appId: "com.example.app",
          driver: appDriver,
          platform: "ios",
          deviceName: "iPhone_15",
        },
      ],
      deviceSessions: [
        { name: "iPhone_15", driver: appDriver, foregroundApp: "com.example.app" },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "ios" },
      step: {
        stepId: "x",
        record: { path: path.join(tmpDir, "a.mp4"), surface: { app: "app" } },
      },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS");
    assert.equal(recordingOpts.videoType, "h264");
    assert.equal(recordingOpts.timeLimit, 1800);
  });

  it("records a mobile-web context through the device browser driver", async function () {
    let recordingOpts = null;
    const deviceBrowserDriver = {
      startRecordingScreen: async (opts) => {
        recordingOpts = opts;
      },
    };
    const result = await startRecording({
      config,
      context: { platform: "android", browser: { name: "chrome" } },
      step: { stepId: "x", record: { path: path.join(tmpDir, "a.mp4") } },
      driver: deviceBrowserDriver,
      appSession: undefined,
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.type, "appium");
    assert.equal(result.recording.driver, deviceBrowserDriver);
    assert.equal(recordingOpts.timeLimit, 1800);
  });

  it("SKIPs an explicit desktop engine on a mobile context with guidance", async function () {
    for (const engine of ["ffmpeg", "browser"]) {
      const result = await startRecording({
        config,
        context: { platform: "android" },
        step: {
          stepId: "x",
          record: { path: path.join(tmpDir, `${engine}.mp4`), engine },
        },
        driver: undefined,
        appSession: makeAppSession(),
      });
      assert.equal(result.status, "SKIPPED", engine);
      assert.match(result.description, /device screen/);
    }
  });

  it("SKIPs a second device recording on the same device (recorder is single-instance)", async function () {
    let startCalls = 0;
    const appDriver = {
      startRecordingScreen: async () => {
        startCalls++;
      },
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "chat",
          appId: "com.example.chat",
          driver: appDriver,
          platform: "android",
          deviceName: "Pixel_7",
        },
      ],
      deviceSessions: [
        { name: "Pixel_7", driver: appDriver, foregroundApp: "com.example.chat" },
      ],
    });
    const first = await startRecording({
      config,
      context: { platform: "android" },
      step: {
        stepId: "x",
        record: { path: path.join(tmpDir, "a.mp4"), surface: { app: "chat" } },
      },
      driver: undefined,
      appSession,
      recordingHost: appSession.recordingHost,
    });
    assert.equal(first.status, "PASS");
    appSession.recordingHost.state.recordings.push(first.recording);
    const second = await startRecording({
      config,
      context: { platform: "android" },
      step: {
        stepId: "y",
        record: { path: path.join(tmpDir, "b.mp4"), surface: { app: "chat" } },
      },
      driver: undefined,
      appSession,
      recordingHost: appSession.recordingHost,
    });
    assert.equal(second.status, "SKIPPED");
    assert.match(second.description, /one.*at a time|already running/i);
    assert.equal(startCalls, 1);
  });

  it("SKIPs with guidance when the driver's host ffmpeg is missing", async function () {
    // The XCUITest driver shells out to a host ffmpeg for encoding; when
    // that's missing the environment can't record — a gated SKIP, not a FAIL
    // (matching the install-impossible convention).
    const appDriver = {
      startRecordingScreen: async () => {
        throw new Error(
          "'ffmpeg' binary is not found in PATH. Install it using 'brew install ffmpeg'."
        );
      },
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "app",
          appId: "com.example.app",
          driver: appDriver,
          platform: "ios",
          deviceName: "iPhone_15",
        },
      ],
      deviceSessions: [
        { name: "iPhone_15", driver: appDriver, foregroundApp: "com.example.app" },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "ios" },
      step: {
        stepId: "x",
        record: { path: path.join(tmpDir, "a.mp4"), surface: { app: "app" } },
      },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /ffmpeg/);
  });

  it("FAILs when the driver can't start the device recording", async function () {
    const appDriver = {
      startRecordingScreen: async () => {
        throw new Error("screenrecord unavailable");
      },
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "chat",
          appId: "com.example.chat",
          driver: appDriver,
          platform: "android",
          deviceName: "Pixel_7",
        },
      ],
      deviceSessions: [
        { name: "Pixel_7", driver: appDriver, foregroundApp: "com.example.chat" },
      ],
    });
    const result = await startRecording({
      config,
      context: { platform: "android" },
      step: {
        stepId: "x",
        record: { path: path.join(tmpDir, "a.mp4"), surface: { app: "chat" } },
      },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /screenrecord unavailable/);
  });

  it("returns a pending handle when no device session exists yet (autoRecord shape)", async function () {
    const result = await startRecording({
      config,
      context: { platform: "android" },
      step: { stepId: "x", record: { path: path.join(tmpDir, "a.mp4") } },
      driver: undefined,
      appSession: makeAppSession(),
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.type, "appium-pending");
    assert.equal(result.recording.targetPath, path.join(tmpDir, "a.mp4"));
  });

  it("records the ACTIVE app surface's device when no surface is targeted (multi-device)", async function () {
    // "Omit surface => act on the active surface": with two devices open, an
    // untargeted record must pick the active surface's session, not whichever
    // device session happens to be first in the map.
    const firstDriver = {
      startRecordingScreen: async () => {
        throw new Error("wrong device");
      },
    };
    let recordingOpts = null;
    const activeDriver = {
      startRecordingScreen: async (opts) => {
        recordingOpts = opts;
      },
    };
    const appSession = makeAppSession({
      surfaces: [
        {
          name: "alice",
          appId: "com.example.chat",
          driver: firstDriver,
          platform: "android",
          deviceName: "Pixel_7",
        },
        {
          name: "bob",
          appId: "com.example.chat",
          driver: activeDriver,
          platform: "android",
          deviceName: "Pixel_7_second",
        },
      ],
      deviceSessions: [
        { name: "Pixel_7", driver: firstDriver },
        { name: "Pixel_7_second", driver: activeDriver },
      ],
      activeApp: "bob",
    });
    const result = await startRecording({
      config,
      context: { platform: "android" },
      step: { stepId: "x", record: { path: path.join(tmpDir, "a.mp4") } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.driver, activeDriver);
    assert.equal(recordingOpts.timeLimit, 1800);
  });

  it("starts immediately on an existing device session when no surface is targeted", async function () {
    let recordingOpts = null;
    const sessionDriver = {
      startRecordingScreen: async (opts) => {
        recordingOpts = opts;
      },
    };
    const appSession = makeAppSession({
      deviceSessions: [{ name: "Pixel_7", driver: sessionDriver }],
    });
    const result = await startRecording({
      config,
      context: { platform: "android" },
      step: { stepId: "x", record: { path: path.join(tmpDir, "a.mp4") } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.type, "appium");
    assert.equal(result.recording.driver, sessionDriver);
    assert.equal(recordingOpts.timeLimit, 1800);
  });
});

// Generate a tiny real mp4 with the bundled ffmpeg (lavfi color source) so
// the transcode path runs against genuine video data without a checked-in
// binary fixture.
async function generateSampleMp4(targetPath) {
  const ffmpegPath = await getFfmpegPath({});
  await new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=red:s=64x64:d=0.5:r=10",
      "-pix_fmt",
      "yuv420p",
      targetPath,
    ]);
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`sample mp4 generation failed (${code})`))
    );
    child.on("error", reject);
  });
}

describe("stopRecording: device (appium) handles", function () {
  this.timeout(60000);
  let tmpDir;
  const config = {};

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-devstop-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // A recordingHost the way app-only contexts hold recordings.
  function hostWith(recordings) {
    return { state: { recordings } };
  }

  it("writes the device payload to an .mp4 target without transcoding", async function () {
    const payload = Buffer.from("fake-device-video");
    const target = path.join(tmpDir, "out.mp4");
    const handle = {
      type: "appium",
      driver: {
        stopRecordingScreen: async () => payload.toString("base64"),
      },
      targetPath: target,
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(fs.readFileSync(target), payload);
    assert.equal(host.state.recordings.length, 0);
  });

  it("reads the target's extension in any case (.MP4)", async function () {
    const payload = Buffer.from("fake-device-video");
    const target = path.join(tmpDir, "Demo.MP4");
    const handle = {
      type: "appium",
      driver: { stopRecordingScreen: async () => payload.toString("base64") },
      targetPath: target,
    };
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: hostWith([handle]),
    });
    assert.equal(result.status, "PASS", result.description);
    assert.deepEqual(fs.readFileSync(target), payload);
    assert.equal(result.outputs.format, "mp4");
  });

  it("reports probe-derived metadata outputs for a real mp4 target", async function () {
    const samplePath = path.join(tmpDir, "sample.mp4");
    await generateSampleMp4(samplePath);
    const b64 = fs.readFileSync(samplePath).toString("base64");
    const target = path.join(tmpDir, "out.mp4");
    const handle = {
      type: "appium",
      driver: { stopRecordingScreen: async () => b64 },
      targetPath: target,
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.outputs.recordingPath, target);
    assert.equal(result.outputs.format, "mp4");
    assert.ok(result.outputs.duration > 0, "duration > 0");
    assert.equal(result.outputs.width, 64);
    assert.equal(result.outputs.height, 64);
    assert.ok(result.outputs.fps > 0, "fps > 0");
  });

  it("keeps PASS and path/format outputs when the file can't be probed", async function () {
    // A payload that is not real video: the write succeeds, the metadata
    // probe fails, and the step must stay PASS with only the probe-derived
    // fields omitted.
    const payload = Buffer.from("fake-device-video");
    const target = path.join(tmpDir, "out.mp4");
    const handle = {
      type: "appium",
      driver: { stopRecordingScreen: async () => payload.toString("base64") },
      targetPath: target,
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.outputs.recordingPath, target);
    assert.equal(result.outputs.format, "mp4");
    assert.equal(result.outputs.duration, undefined);
    assert.equal(result.outputs.width, undefined);
  });

  it("transcodes the device payload for non-mp4 targets (.gif)", async function () {
    const samplePath = path.join(tmpDir, "sample.mp4");
    await generateSampleMp4(samplePath);
    const b64 = fs.readFileSync(samplePath).toString("base64");
    const target = path.join(tmpDir, "out.gif");
    const handle = {
      type: "appium",
      driver: { stopRecordingScreen: async () => b64 },
      targetPath: target,
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "PASS");
    assert.ok(fs.existsSync(target), "gif target exists");
    assert.ok(fs.statSync(target).size > 0, "gif target is non-empty");
    assert.equal(host.state.recordings.length, 0);
  });

  it("FAILs (and drops the handle) when the device returns no data", async function () {
    const target = path.join(tmpDir, "out.mp4");
    const handle = {
      type: "appium",
      driver: { stopRecordingScreen: async () => "" },
      targetPath: target,
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /no data/);
    assert.equal(host.state.recordings.length, 0);
  });

  it("FAILs when the payload decodes to an empty buffer (invalid base64)", async function () {
    // Buffer.from(..., "base64") is permissive: characters outside the
    // alphabet are dropped, so a garbage payload decodes to zero bytes
    // without throwing.
    const target = path.join(tmpDir, "out-empty.mp4");
    const handle = {
      type: "appium",
      driver: { stopRecordingScreen: async () => "!!!!" },
      targetPath: target,
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /no data|empty/i);
    assert.equal(fs.existsSync(target), false);
    assert.equal(host.state.recordings.length, 0);
  });

  it("SKIPs (and drops) a pending device recording that never started", async function () {
    const handle = {
      type: "appium-pending",
      targetPath: path.join(tmpDir, "out.mp4"),
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /^Skipped: the device recording never started/);
    assert.equal(host.state.recordings.length, 0);
  });

  it("SKIPs (and drops) a pending device recording whose late start hit a missing host ffmpeg", async function () {
    const handle = {
      type: "appium-pending",
      startError:
        "Couldn't start the pending device recording: 'ffmpeg' binary is not found in PATH.",
      startSkip: "Skipped: couldn't start the pending device recording: 'ffmpeg' binary is not found in PATH.",
      targetPath: path.join(tmpDir, "out.mp4"),
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "SKIPPED");
    // The skip reason is worded where the start failed, and passes through as is.
    assert.equal(result.description, handle.startSkip);
    assert.equal(host.state.recordings.length, 0);
  });

  it("FAILs (and drops) a pending device recording whose late start errored", async function () {
    // A late-start failure (startAppSurface) must surface the real driver
    // error at stopRecord, not the misleading "never started" skip.
    const handle = {
      type: "appium-pending",
      startError:
        "Couldn't start the pending device recording: screenrecord unavailable",
      targetPath: path.join(tmpDir, "out.mp4"),
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /screenrecord unavailable/);
    assert.equal(host.state.recordings.length, 0);
  });

  it("applies a pending-scale window crop at stop time, scaled by the derived factor", async function () {
    // A desktop app recording on a "Retina" display: the capture frame is 2x
    // the display's point size, so the unscaled 16x16 window rect must crop
    // 32x32 physical pixels. The display probe is injected; the frame size
    // comes from the handle's captured stderr parse.
    const samplePath = path.join(tmpDir, "source.mp4"); // 64x64 sample
    await generateSampleMp4(samplePath);
    const target = path.join(tmpDir, "cropped.mp4");
    const handle = {
      type: "ffmpeg",
      process: { stdin: { write() {}, end() {} }, exitCode: 0 },
      tempPath: samplePath,
      targetPath: target,
      crop: null,
      cropRect: { x: 0, y: 0, w: 16, h: 16 },
      cropPendingScale: true,
      captureInfo: { frameSize: { w: 128, h: 128 } },
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
      deps: {
        platform: "darwin",
        detectDisplayPointSize: async () => ({ w: 64, h: 64 }),
      },
    });
    assert.equal(result.status, "PASS");
    assert.ok(fs.existsSync(target));
    const size = await probeVideoSize(target);
    assert.deepEqual(size, { w: 32, h: 32 });
    assert.equal(host.state.recordings.length, 0);
  });

  it("falls back to an unscaled crop when no frame size was captured", async function () {
    const samplePath = path.join(tmpDir, "source-noscale.mp4"); // 64x64 sample
    await generateSampleMp4(samplePath);
    const target = path.join(tmpDir, "cropped-noscale.mp4");
    const handle = {
      type: "ffmpeg",
      process: { stdin: { write() {}, end() {} }, exitCode: 0 },
      tempPath: samplePath,
      targetPath: target,
      crop: null,
      cropRect: { x: 0, y: 0, w: 16, h: 16 },
      cropPendingScale: true,
    };
    const host = hostWith([handle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
      deps: {
        platform: "darwin",
        detectDisplayPointSize: async () => ({ w: 64, h: 64 }),
      },
    });
    assert.equal(result.status, "PASS");
    const size = await probeVideoSize(target);
    assert.deepEqual(size, { w: 16, h: 16 });
  });

  // macOS can give a screen capture no frames while another one runs. ffmpeg
  // then never creates the file, and the transcode's "No such file" dump hid why.
  it("names the cause when the screen capture produced no file", async function () {
    const captureWithNoFile = (extra) => ({
      type: "ffmpeg",
      process: { stdin: { write() {}, end() {} }, exitCode: 0 },
      tempPath: path.join(tmpDir, "never-created.mkv"),
      targetPath: path.join(tmpDir, "no-capture.mp4"),
      ...extra,
    });
    const stop = (handle) =>
      stopRecording({
        config,
        step: { stepId: "x", stopRecord: true },
        driver: hostWith([handle]),
      });

    const explicit = await stop(captureWithNoFile());
    assert.equal(explicit.status, "FAIL");
    assert.equal(
      explicit.description,
      "Couldn't save the recording: the screen capture produced no video, which can happen when another screen capture is running."
    );

    const automatic = await stop(captureWithNoFile({ defaulted: true }));
    assert.equal(automatic.status, "SKIPPED");
    assert.equal(
      automatic.description,
      "Skipped: couldn't save the automatic recording: the screen capture produced no video, which can happen when another screen capture is running. Set `autoRecord: false` to turn it off."
    );
  });

  it("a stop for a recording that got no frames says it never started, and drops only that one", async function () {
    const outer = { type: "ffmpeg", name: "outer" };
    const starved = {
      type: "phantom",
      skipReason: "screenInUse",
      targetPath: path.join(tmpDir, "inner.mp4"),
      checkpoints: null,
    };
    const host = hostWith([outer, starved]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: true },
      driver: host,
    });
    assert.equal(result.status, "SKIPPED");
    assert.equal(
      result.description,
      "Skipped: the recording never started, because another screen recording was running."
    );
    assert.deepEqual(host.state.recordings, [outer]);
  });

  it("a named stop picks the appium handle among overlapping recordings", async function () {
    const payload = Buffer.from("named-device-video");
    const target = path.join(tmpDir, "named.mp4");
    const ffmpegHandle = {
      type: "ffmpeg",
      name: "desktop",
      process: { stdin: { write() {}, end() {} }, exitCode: 0 },
      tempPath: path.join(tmpDir, "never-read.mkv"),
      targetPath: path.join(tmpDir, "never-written.mp4"),
    };
    const appiumHandle = {
      type: "appium",
      name: "device",
      driver: { stopRecordingScreen: async () => payload.toString("base64") },
      targetPath: target,
    };
    const host = hostWith([ffmpegHandle, appiumHandle]);
    const result = await stopRecording({
      config,
      step: { stepId: "x", stopRecord: "device" },
      driver: host,
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(fs.readFileSync(target), payload);
    // Only the named appium handle was stopped; the ffmpeg one is untouched.
    assert.deepEqual(host.state.recordings, [ffmpegHandle]);
  });
});

// Issue #1007: on a mobile-web context the device browser driver is both the
// recorder (`handle.driver`) and the host that tracks the handle
// (`driver.state.recordings`), so the two point at each other. The step loop
// logs every step result as JSON at debug level, and the result becomes the
// step's report. The handle must leave the result once the host has it.
describe("runStep: a started recording's handle", function () {
  this.timeout(15000);
  let tmpDir;

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-recstep-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("stays on its host and off the step result, so the result serializes", async function () {
    const driver = { state: {}, startRecordingScreen: async () => {} };
    const result = await runStep({
      config: { logLevel: "silent" },
      context: { platform: "android", browser: { name: "chrome" } },
      step: { stepId: "x", record: { path: path.join(tmpDir, "a.mp4") } },
      driver,
    });
    assert.equal(result.status, "PASS");
    // The host owns the handle, and the handle points back at the host.
    assert.equal(driver.state.recordings.length, 1);
    assert.equal(driver.state.recordings[0].type, "appium");
    assert.equal(driver.state.recordings[0].driver, driver);
    assert.equal(typeof driver.state.recordings[0].id, "string");
    // What the debug log and the report serialize.
    assert.doesNotThrow(() => JSON.stringify(result, null, 2));
    assert.equal("recording" in result, false);
  });
});
