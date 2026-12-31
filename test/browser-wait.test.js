// Page-readiness probes (network idle / DOM stable) must survive the monitor
// global vanishing between injection and poll — on Safari (incl. the phase A5
// XCUITest web context) a navigation or redirect completing mid-wait replaces
// the window, wiping the injected monitor; the poll callback then used to
// throw ("undefined is not an object (evaluating 'monitor.lastRequestTime')")
// and fail the whole goTo. The probes now treat a missing monitor as "page
// changed under us": re-inject and keep polling. Hermetic — the mock driver
// scripts each execute() result instead of running the browser closures.

import assert from "node:assert/strict";
import vm from "node:vm";
import {
  waitForNetworkIdle,
  waitForDOMStable,
} from "../dist/core/tests/browserWait.js";

// driver.execute mock returning scripted values in call order.
function makeDriver(results) {
  let calls = 0;
  return {
    execute: async () => {
      const value = results[Math.min(calls, results.length - 1)];
      calls++;
      return value;
    },
    get calls() {
      return calls;
    },
  };
}

describe("browserWait self-healing monitors", function () {
  this.timeout(10000);

  it("waitForNetworkIdle re-injects when the monitor global vanished and still resolves", async () => {
    const driver = makeDriver([
      undefined, // initial inject
      null, // fast-path check: monitor gone (navigation replaced the window)
      undefined, // re-inject
      { idleFor: 600, requestCount: 0 }, // poll: idle
      undefined, // cleanup
    ]);
    await waitForNetworkIdle(driver, 500, 5000);
    assert.ok(driver.calls >= 4, "expected re-injection + poll after the miss");
  });

  it("waitForNetworkIdle still times out when the monitor never reports idle", async () => {
    const driver = makeDriver([
      undefined, // inject
      { idleFor: 0, requestCount: 1 }, // fast-path: busy
      { idleFor: 0, requestCount: 2 }, // polls: busy forever
    ]);
    await assert.rejects(
      () => waitForNetworkIdle(driver, 500, 700),
      /Couldn't reach network idle within/
    );
  });

  it("a persistently missing monitor keeps the poll backoff (no tight re-inject loop)", async () => {
    // If every check reads the monitor as missing (e.g. a page that reloads
    // in a loop), the re-injection path must still pace itself with the poll
    // backoff — otherwise it hammers the webdriver session with back-to-back
    // inject+check round-trips until the Node timeout.
    const driver = makeDriver([undefined, null]); // inject ok, checks always null
    await assert.rejects(
      () => waitForNetworkIdle(driver, 500, 900),
      /Couldn't reach network idle within/
    );
    // ~900ms budget at >=200ms per inject+check cycle: a handful of calls,
    // not hundreds. Generous bound so timing jitter can't flake it.
    assert.ok(
      driver.calls < 20,
      `expected a paced loop, saw ${driver.calls} driver.execute calls`
    );
  });

  it("waitForDOMStable re-injects when the monitor global vanished and still resolves", async () => {
    const driver = makeDriver([
      undefined, // initial inject
      null, // fast-path check: monitor gone
      undefined, // re-inject
      { idleFor: 1200, elapsedTotal: 1300, mutationCount: 0 }, // poll: stable
      undefined, // cleanup
    ]);
    await waitForDOMStable(driver, 1000, 5000);
    assert.ok(driver.calls >= 4, "expected re-injection + poll after the miss");
  });
});

// ADR 01223: a context `clock` freezes the page's `Date`, so the in-page
// monitors must measure idle time with `performance.now()`, which keeps
// running. Measured with `Date.now()`, goTo's waits never settled.
describe("browserWait under a frozen page clock", function () {
  this.timeout(10000);

  for (const [name, wait, idle] of [
    ["waitForNetworkIdle", waitForNetworkIdle, { idleFor: 600, requestCount: 0 }],
    ["waitForDOMStable", waitForDOMStable, { idleFor: 600, mutationCount: 0 }],
  ]) {
    it(`${name} never reads Date in the page`, async () => {
      const sources = [];
      const driver = {
        execute: async (fn) => {
          sources.push(String(fn));
          return sources.length === 1 ? undefined : idle;
        },
      };
      await wait(driver, 500, 5000);
      assert.ok(sources.length >= 2);
      for (const src of sources) assert.doesNotMatch(src, /\bDate\b/);
    });
  }
});

// Firefox runs driver scripts in a sandbox whose global isn't the page's
// window. A page's bare `fetch()` then reached the native one with the sandbox
// as `this`, and it threw "'fetch' called on an object that does not implement
// interface Window".
describe("browserWait while the page makes requests", function () {
  this.timeout(10000);

  it("calls the page's fetch on its window, whatever the script's global is", async () => {
    const window = {};
    const native = function (url) {
      "use strict";
      if (this !== undefined && this !== window) throw new TypeError("not a Window");
      return `fetched ${url}`;
    };
    window.fetch = native;
    const XMLHttpRequest = function () {};
    XMLHttpRequest.prototype.open = () => {};
    const sandbox = vm.createContext({ window, performance, XMLHttpRequest });
    let fetched;
    let saved;
    const driver = {
      execute: async (fn) => {
        const result = vm.runInContext(`(${fn})()`, sandbox);
        if (fetched === undefined) {
          const { fetch } = window;
          saved = fetch;
          fetched = fetch("/a");
        }
        return result;
      },
    };
    await waitForNetworkIdle(driver, 100, 5000);
    assert.equal(fetched, "fetched /a");
    assert.equal(window.fetch, native);
    // A page that kept the function still calls it after the wait ends.
    assert.equal(saved("/b"), "fetched /b");
  });
});
