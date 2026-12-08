// ADR 01262: a recording whose engine throws while starting retries once,
// then fails its step instead of crashing the context. The browser
// engine cleans up its tab after each failed attempt.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startRecording } from "../dist/core/tests/startRecording.js";

const TIMEOUT = "script timeout: the script did not finish within 30000ms";

// A Chrome session whose recorder start (the async execute) times out the
// first `failures` times, then starts. `urlFailures` makes the recorder tab's
// navigation throw instead, before the start.
function chromeDriver(failures = Infinity, { urlFailures = 0, recorderGone = false } = {}) {
  const calls = [];
  let urls = 0;
  let current = "page-tab";
  return {
    calls,
    starts: 0,
    state: {},
    async getTitle() {
      return "Page";
    },
    async getWindowHandle() {
      return current;
    },
    async execute(fn, ...args) {
      calls.push(["execute", ...args]);
      if (fn.constructor.name === "AsyncFunction") {
        this.starts++;
        if (this.starts <= failures) throw new Error(TIMEOUT);
        return true;
      }
      return { width: 800, height: 600, dpr: 1 };
    },
    async createWindow() {
      return { handle: "recorder-tab" };
    },
    async switchToWindow(handle) {
      calls.push(["switchToWindow", handle]);
      if (recorderGone && handle === "recorder-tab") throw new Error("no such window");
      current = handle;
    },
    async url() {
      urls++;
      if (urls <= urlFailures) throw new Error("no such window");
    },
    async closeWindow() {
      calls.push(["closeWindow"]);
    },
  };
}

describe("startRecording errors (ADR 01262)", function () {
  let tmp;
  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-record-start-"));
  });
  afterEach(function () {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const start = (driver, extra = {}) =>
    startRecording({
      config: {},
      context: { contextId: "c1", platform: process.platform === "win32" ? "windows" : "linux", browser: { name: "chrome", headless: true } },
      step: { stepId: "demo", record: { path: path.join(tmp, "demo.mp4"), engine: "browser" }, ...extra },
      driver,
      recordingHost: driver,
    });

  it("starts on the retry when the first attempt throws", async function () {
    const driver = chromeDriver(1);
    const result = await start(driver);
    assert.equal(driver.starts, 2);
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.tab, "recorder-tab");
  });

  it("returns FAIL when both attempts throw", async function () {
    const driver = chromeDriver();
    const result = await start(driver);
    assert.equal(driver.starts, 2);
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      `Couldn't start the recording. The recorder returned an error on both attempts: ${TIMEOUT}.`
    );
    assert.equal(result.recording, undefined);
  });

  it("closes the recorder tab and switches back to the page after each attempt", async function () {
    const driver = chromeDriver();
    await start(driver);
    assert.equal(driver.calls.filter(([name]) => name === "closeWindow").length, 2);
    assert.deepEqual(driver.calls.slice(-4), [
      ["switchToWindow", "recorder-tab"],
      ["closeWindow"],
      ["switchToWindow", "page-tab"],
      ["execute", "Page"],
    ]);
  });

  it("cleans up an attempt that throws before the recorder starts", async function () {
    const driver = chromeDriver(0, { urlFailures: 1 });
    const result = await start(driver);
    assert.equal(result.status, "PASS");
    assert.equal(driver.starts, 1);
    assert.equal(driver.calls.filter(([name]) => name === "closeWindow").length, 1);
    // The retry reads the page's tab, not the abandoned recorder tab, and ends there.
    const switches = driver.calls.filter(([name]) => name === "switchToWindow");
    assert.deepEqual(switches.at(-1), ["switchToWindow", "page-tab"]);
  });

  it("doesn't close the page when the recorder tab is gone", async function () {
    const driver = chromeDriver(Infinity, { recorderGone: true });
    const result = await start(driver);
    assert.equal(result.status, "FAIL");
    // WebDriver closes the current tab, which is still the page's.
    assert.equal(driver.calls.filter(([name]) => name === "closeWindow").length, 0);
  });

  it("skips a defaulted automatic recording instead", async function () {
    const result = await start(chromeDriver(), { __autoRecord: true, __autoRecordDefaulted: true });
    assert.equal(result.status, "SKIPPED");
    assert.equal(
      result.description,
      `Skipped: couldn't start the automatic recording: The recorder returned an error on both attempts: ${TIMEOUT}. Set \`autoRecord: false\` to turn it off.`
    );
  });
});
