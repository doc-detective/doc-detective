// goTo's `timeout` bounds the navigation itself (ADR 01252). Chrome can lose a
// paused navigation under a BiDi intercept (ADR 01233), and the navigate
// command then hangs for the 180-second BiDi timeout.
import assert from "node:assert/strict";
import { goTo } from "../dist/core/tests/goTo.js";
import { freezeAllowanceMs } from "./freeze-allowance.js";

// goTo's wait conditions run browser code through `execute`, so the stub
// driver needs the browser globals the sibling goTo suites install.
function installBrowserStub() {
  global.document = { readyState: "complete", body: {} };
  global.window = { fetch: async () => ({}) };
  global.XMLHttpRequest = { prototype: { open: function () {} } };
  global.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
}
function uninstallBrowserStub() {
  delete global.document;
  delete global.window;
  delete global.XMLHttpRequest;
  delete global.MutationObserver;
}

function makeDriver(url) {
  return {
    capabilities: { browserName: "chrome" },
    state: {},
    url,
    getUrl: async () => "http://localhost:8092/",
    execute: async (fn, ...args) => fn(...args),
    waitUntil: async (condition) => {
      for (let n = 0; n < 500; n++) {
        if (await condition()) return true;
        await new Promise((r) => setTimeout(r, 1));
      }
      throw new Error("waitUntil exhausted");
    },
    pause: async () => {},
  };
}

const step = (timeout) => ({
  goTo: {
    url: "http://localhost:8092/",
    timeout,
    waitUntil: { networkIdleTime: null, domIdleTime: null },
  },
});

describe("goTo: `timeout` bounds the navigation", function () {
  this.timeout(10000);
  beforeEach(installBrowserStub);
  afterEach(uninstallBrowserStub);

  it("FAILs within `timeout` when the navigation never returns, and marks the session", async function () {
    const driver = makeDriver(() => new Promise(() => {}));
    const started = Date.now();
    const result = await goTo({ config: {}, step: step(200), driver });
    // A Windows CI runner freeze (ADR 01105) can stretch the wall clock.
    const bound = 2000 + freezeAllowanceMs(process.platform, process.env);
    assert.ok(Date.now() - started < bound, "returned near `timeout`");
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      "Couldn't open URL: the page didn't load within `timeout` (200 ms). Raise `timeout` if the page is slow."
    );
    assert.equal(driver.state.navigationTimedOut, true);
  });

  it("leaves the session unmarked when the navigation returns in time", async function () {
    const driver = makeDriver(async (u) => u);
    const result = await goTo({ config: {}, step: step(4000), driver });
    assert.equal(result.status, "PASS");
    assert.equal(driver.state.navigationTimedOut, undefined);
  });

  it("still reports a navigation error as before", async function () {
    const driver = makeDriver(async () => {
      throw new Error("net::ERR_NAME_NOT_RESOLVED");
    });
    const result = await goTo({ config: {}, step: step(200), driver });
    assert.equal(result.description, "Couldn't open URL: net::ERR_NAME_NOT_RESOLVED");
    assert.equal(driver.state.navigationTimedOut, undefined);
  });
});
