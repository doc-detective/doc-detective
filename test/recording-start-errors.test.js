// ADR 01262: a recording whose engine throws while starting fails its step
// instead of crashing the context, and the browser engine cleans up its tab.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startRecording } from "../dist/core/tests/startRecording.js";

const TIMEOUT = "script timeout: the script did not finish within 30000ms";

// A Chrome session whose recorder start (the async execute) times out.
function chromeDriver() {
  const calls = [];
  return {
    calls,
    state: {},
    async getTitle() {
      return "Page";
    },
    async getWindowHandle() {
      return "page-tab";
    },
    async execute(fn, ...args) {
      calls.push(["execute", ...args]);
      if (fn.constructor.name === "AsyncFunction") throw new Error(TIMEOUT);
      return { width: 800, height: 600, dpr: 1 };
    },
    async createWindow() {
      return { handle: "recorder-tab" };
    },
    async switchToWindow(handle) {
      calls.push(["switchToWindow", handle]);
    },
    async url() {},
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

  it("returns FAIL when the browser recorder throws", async function () {
    const result = await start(chromeDriver());
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, `Couldn't start the recording. The recorder returned an error: ${TIMEOUT}.`);
    assert.equal(result.recording, undefined);
  });

  it("closes the recorder tab and switches back to the page", async function () {
    const driver = chromeDriver();
    await start(driver);
    const tail = driver.calls.slice(-3);
    assert.deepEqual(tail.slice(0, 2), [["closeWindow"], ["switchToWindow", "page-tab"]]);
    assert.deepEqual(tail[2], ["execute", "Page"]);
  });

  it("skips a defaulted automatic recording instead", async function () {
    const result = await start(chromeDriver(), { __autoRecord: true, __autoRecordDefaulted: true });
    assert.equal(result.status, "SKIPPED");
    assert.equal(
      result.description,
      `Skipped: couldn't start the automatic recording: The recorder returned an error: ${TIMEOUT}. Set \`autoRecord: false\` to turn it off.`
    );
  });
});
