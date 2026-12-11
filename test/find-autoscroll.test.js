// Unit tests for find auto-scroll on mobile app surfaces (phase A6):
// findAppElement scrolls toward content below when the initial wait misses,
// bounded by MAX_FIND_SCROLLS and the step timeout. Desktop platforms don't
// scroll — UIA/AX expose off-screen elements without it.
import assert from "node:assert/strict";
import {
  findAppElement,
  MAX_FIND_SCROLLS,
} from "../dist/core/tests/appSurface.js";

function makeScrollingDriver({
  platform = "android",
  existsAfterScrolls = Infinity,
  canScrollMore = true,
  // Wall-clock ms after which the element exists, however many scrolls ran.
  existsAfterMs = Infinity,
} = {}) {
  const calls = [];
  let scrolls = 0;
  const born = Date.now();
  const exists = () => scrolls >= existsAfterScrolls || Date.now() - born >= existsAfterMs;
  const element = {
    async waitForExist({ timeout = 0 } = {}) {
      // Without a time-based arrival, a miss is immediate, as before.
      if (existsAfterMs === Infinity && !exists()) throw new Error("not found");
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        if (exists()) return true;
        await new Promise((r) => setTimeout(r, 20));
      }
      if (exists()) return true;
      throw new Error("not found");
    },
    async isExisting() {
      return exists();
    },
  };
  const driver = {
    calls,
    element,
    scrollCount: () => scrolls,
    async getWindowRect() {
      return { x: 0, y: 0, width: 400, height: 800 };
    },
    async execute(command, args) {
      calls.push({ command, args });
      if (
        command === "mobile: scrollGesture" ||
        command === "mobile: dragFromToForDuration"
      ) {
        scrolls += 1;
        if (command === "mobile: scrollGesture") return canScrollMore;
      }
      return undefined;
    },
    $: async () => element,
    // A source with no matching text: only the exact locator finds it.
    getPageSource: async () => "<hierarchy />",
  };
  return driver;
}

const criteria = { elementText: "Bottom entry" };

describe("findAppElement auto-scroll (mobile)", function () {
  it("scrolls until the element appears on Android", async function () {
    const driver = makeScrollingDriver({ existsAfterScrolls: 2 });
    const found = await findAppElement({
      driver,
      criteria,
      timeout: 4000,
      platform: "android",
    });
    assert.ok(found.element, found.error);
    assert.equal(driver.scrollCount(), 2);
  });

  it("stops early when the surface can't scroll further", async function () {
    const driver = makeScrollingDriver({ canScrollMore: false });
    const found = await findAppElement({
      driver,
      criteria,
      timeout: 4000,
      platform: "android",
    });
    assert.ok(found.error);
    assert.equal(driver.scrollCount(), 1);
    assert.match(found.error, /scrolled 1 time/);
  });

  // Chrome's URL bar can appear after scrolling has stopped: the find still
  // has its timeout to wait out.
  it("keeps waiting out the timeout after scrolling stops", async function () {
    this.timeout(6000);
    // Past the 1500 ms initial wait, so it arrives only after the scroll.
    const driver = makeScrollingDriver({ canScrollMore: false, existsAfterMs: 1800 });
    const found = await findAppElement({
      driver,
      criteria: { elementId: "com.android.chrome:id/url_bar" },
      timeout: 3500,
      platform: "android",
    });
    assert.ok(found.element, found.error);
    assert.equal(driver.scrollCount(), 1);
  });

  it("gives up after MAX_FIND_SCROLLS attempts", async function () {
    const driver = makeScrollingDriver({});
    // An id waits through the mock's instant waitForExist; text polls its
    // initial wait out in real time, which would leave 250 ms no scrolls.
    const found = await findAppElement({
      driver,
      criteria: { elementId: "bottom_entry" },
      timeout: 250,
      platform: "android",
    });
    assert.ok(found.error);
    assert.equal(driver.scrollCount(), MAX_FIND_SCROLLS);
    assert.match(found.error, new RegExp(`scrolled ${MAX_FIND_SCROLLS} time`));
  });

  it("scrolls via dragFromToForDuration on iOS", async function () {
    const driver = makeScrollingDriver({
      platform: "ios",
      existsAfterScrolls: 1,
    });
    const found = await findAppElement({
      driver,
      criteria,
      timeout: 4000,
      platform: "ios",
    });
    assert.ok(found.element, found.error);
    const call = driver.calls.find(
      (c) => c.command === "mobile: dragFromToForDuration"
    );
    assert.ok(call, "expected an iOS scroll drag");
    assert.ok(call.args.fromY > call.args.toY, "finger moves up");
  });

  it("keeps timeout: 0 an immediate check with zero scrolls", async function () {
    const driver = makeScrollingDriver({ existsAfterScrolls: 1 });
    const found = await findAppElement({
      driver,
      criteria,
      timeout: 0,
      platform: "android",
    });
    assert.ok(found.error);
    assert.equal(driver.scrollCount(), 0);
    assert.doesNotMatch(found.error, /scrolled/);
  });

  it("never scrolls desktop app surfaces", async function () {
    const driver = makeScrollingDriver({});
    const found = await findAppElement({
      driver,
      criteria,
      timeout: 200,
      platform: "windows",
    });
    assert.ok(found.error);
    assert.equal(driver.scrollCount(), 0);
    assert.doesNotMatch(found.error, /scrolled/);
  });
});

describe("findAppElement selector strategies", function () {
  // Android's lone resource-id compiles to the `id` strategy. A bare value
  // would reach the driver as a CSS selector, which UiAutomator2 rejects.
  it("finds an Android element by resource-id through the id strategy", async function () {
    const seen = [];
    const driver = { $: async (selector) => (seen.push(selector), { waitForExist: async () => true }) };
    const found = await findAppElement({ driver, criteria: { elementId: "com.android.settings:id/title" }, platform: "android" });
    assert.ok(found.element, found.error);
    assert.deepEqual(seen, ["id=com.android.settings:id/title"]);
  });
});
