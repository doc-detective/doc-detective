// The `frame` field (ADR 01255) against a fake driver: each message, and that
// every way out of a step goes back to the top page. Real browsers run in
// test/core-artifacts/interactions/iframes.spec.json.
import assert from "node:assert/strict";
import { findElement } from "../dist/core/tests/findElement.js";
import { clickElement } from "../dist/core/tests/click.js";
import { typeKeys } from "../dist/core/tests/typeKeys.js";
import { upload } from "../dist/core/tests/upload.js";
import { createSessionRegistry, registerSession } from "../dist/core/tests/browserSessions.js";
import { registerEnvValue, resetMasking } from "../dist/core/masking.js";

// A page is { selector: element }. An element is { tag } plus `page` when it's a
// frame. `switches` records each frame switch, as "top" or the frame's selector.
function fakeDriver(page, { bidi = false } = {}) {
  let current = page;
  const switches = [];
  const typed = [];
  const clicked = [];
  const wrap = (selector, node) => ({
    selector,
    node,
    elementId: selector,
    getTagName: async () => node.tag ?? "button",
    isExisting: async () => true,
    getComputedLabel: async () => "Pay",
    // The outputs that `find` reads.
    ...Object.fromEntries(
      ["getText", "getHTML", "getValue", "getLocation", "getSize", "isClickable", "isEnabled", "isSelected", "isDisplayed"].map(
        (name) => [name, async () => null]
      )
    ),
    moveTo: async () => {},
    click: async () => {
      if (node.throws) throw new Error("nope");
      clicked.push(selector);
    },
  });
  const search = (read) => async (selector) => {
    const node = read()[selector];
    return node ? [wrap(selector, node)] : [];
  };
  const handle = (inner) => ({
    isFrame: true,
    browser: driver,
    $$: search(() => inner),
    execute: async () => {},
    frame: async (element) => handle(element.node.page),
  });
  const driver = {
    switches,
    typed,
    clicked,
    isBidi: bidi,
    // In a BiDi session, the driver keeps searching the top page.
    $$: search(() => (bidi ? page : current)),
    execute: async () => {},
    keys: async (keys) => typed.push(keys),
    switchToFrame: async (element) => {
      switches.push(element === null ? "top" : element.selector);
      current = element === null ? page : element.node.page;
    },
    getElementComputedLabel: async () => "Pay",
    getWindowHandle: async () => "w1",
    browsingContexts: async () => [
      { contextId: "w0" },
      { contextId: "w1", frame: async (element) => handle(element.node.page) },
    ],
  };
  return driver;
}

const inner = { "#confirm": {} };
const child = { "#pay": {}, "#broken": { throws: true }, "#inner": { tag: "iframe", page: inner } };
const page = { h1: { tag: "h1" }, "#top": {}, "#checkout": { tag: "IFRAME", page: child } };

for (const bidi of [false, true]) {
  describe(`frame (${bidi ? "BiDi" : "classic"})`, function () {
    const step = (run, key, extra = {}) => (driver, fields, more) =>
      run({ config: { logLevel: "silent" }, step: { [key]: { timeout: 0, ...extra, ...fields } }, driver, ...more });
    const find = step(findElement, "find");
    const actions = {
      find,
      click: step(clickElement, "click"),
      type: step(typeKeys, "type", { keys: "4242" }),
      upload: step(upload, "upload", { path: "package.json" }),
    };

    it("searches inside the frame, then goes back to the top page", async function () {
      const driver = fakeDriver(page, { bidi });
      const result = await find(driver, { selector: "#pay", frame: "#checkout" });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual(driver.switches, ["#checkout", "top"]);
      assert.equal((await find(driver, { selector: "#pay" })).status, "FAIL");
      assert.equal((await find(driver, { selector: "#top" })).status, "PASS");
    });

    it("goes through nested frames in order", async function () {
      const driver = fakeDriver(page, { bidi });
      const result = await actions.click(driver, { selector: "#confirm", frame: ["#checkout", "#inner"] });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual(driver.clicked, ["#confirm"]);
      assert.deepEqual(driver.switches, ["#checkout", "#inner", "top"]);
    });

    it("types into an element in the frame", async function () {
      const driver = fakeDriver(page, { bidi });
      const result = await actions.type(driver, { selector: "#pay", frame: "#checkout" });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual(driver.typed, [["4242"]]);
      assert.deepEqual(driver.switches, ["#checkout", "top"]);
    });

    it("finds by accessible name", async function () {
      const driver = fakeDriver(page, { bidi });
      const result = await find(driver, { selector: "#pay", elementAria: "Pay", frame: "#checkout" });
      assert.equal(result.status, "PASS", result.description);
    });

    it("goes back to the top page when the step fails", async function () {
      const driver = fakeDriver(page, { bidi });
      const result = await actions.click(driver, { selector: "#broken", frame: "#checkout" });
      assert.equal(result.status, "FAIL");
      assert.equal(driver.switches.at(-1), "top");
    });

    it("waits for a frame that loads late, within the step's timeout", async function () {
      const late = { ...page };
      const { "#checkout": frame } = late;
      delete late["#checkout"];
      const driver = fakeDriver(late, { bidi });
      setTimeout(() => (late["#checkout"] = frame), 150);
      const result = await find(driver, { selector: "#pay", frame: "#checkout", timeout: 3000 });
      assert.equal(result.status, "PASS", result.description);
    });

    it("prints the last error once when the browser won't enter the frame", async function () {
      const driver = fakeDriver(page, { bidi });
      const { switchToFrame } = driver;
      driver.switchToFrame = async (element) => {
        if (element) throw new Error("connection lost");
        await switchToFrame(element);
      };
      const printed = [];
      const { error } = console;
      console.error = (line) => printed.push(line);
      let result;
      try {
        result = await find(driver, { selector: "#pay", frame: "#checkout", timeout: 250 });
      } finally {
        console.error = error;
      }
      assert.equal(result.description, "Couldn't find frame `#checkout`.");
      assert.deepEqual(printed, ["Error entering frame `#checkout`: connection lost"]);
    });

    for (const [name, run] of Object.entries(actions)) {
      for (const [problem, frame, message] of [
        ["a missing frame", "#nope", "Couldn't find frame `#nope`."],
        ["a missing nested frame", ["#checkout", "#nope"], "Couldn't find frame `#nope` inside `#checkout`."],
        ["an element that isn't a frame", "h1", "Couldn't use `h1` as a frame: it isn't an iframe."],
      ]) {
        it(`${name} fails for ${problem}, and goes back to the top page`, async function () {
          const driver = fakeDriver(page, { bidi });
          const result = await run(driver, { selector: "#pay", frame });
          assert.equal(result.status, "FAIL");
          assert.equal(result.description, message);
          assert.equal(result.outputs.found, false);
          assert.equal(driver.switches.at(-1), "top");
          assert.deepEqual([driver.clicked, driver.typed], [[], []]);
        });
      }
    }

    for (const name of ["find", "click", "type"]) {
      it(`${name} rejects \`frame\` with \`elementImage\``, async function () {
        const result = await actions[name](fakeDriver(page, { bidi }), { elementImage: "a.png", frame: "#checkout" });
        assert.equal(result.status, "FAIL");
        assert.equal(result.description, "Couldn't use `frame` with `elementImage`. Remove one of them.");
      });

      it(`${name} rejects \`frame\` on an app surface`, async function () {
        const result = await actions[name](
          fakeDriver(page, { bidi }),
          { selector: "#pay", frame: "#checkout", surface: { app: "notepad" } },
          { appSession: { surfaces: new Map([["notepad", { name: "notepad" }]]) } }
        );
        assert.equal(result.status, "FAIL");
        assert.equal(result.description, "Couldn't use `frame`: it works only in a browser.");
      });
    }

    it("leaves the frame when an alert makes the first try fail", async function () {
      const driver = fakeDriver(page, { bidi });
      const { switchToFrame } = driver;
      let alert = true;
      driver.switchToFrame = async (element) => {
        if (element === null && alert) {
          alert = false;
          throw new Error("unexpected alert open");
        }
        await switchToFrame(element);
      };
      const result = await find(driver, { selector: "#pay", frame: "#checkout" });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual(driver.switches, ["#checkout", "top"]);
    });

    it("type needs an element field", async function () {
      const result = await actions.type(fakeDriver(page, { bidi }), { frame: "#checkout" });
      assert.equal(result.status, "FAIL");
      assert.equal(result.description, "Couldn't use `frame`: set `selector`, `elementText`, or another finding field.");
    });
  });
}

describe("a `type` inside a `find`", function () {
  afterEach(() => resetMasking());

  for (const [where, surface, hiddenIn, typedIn] of [
    ["the page `find` searched", { browser: "chrome", tab: 0 }, "found page", "chrome"],
    ["another tab", { browser: "chrome", tab: 1 }, "chrome", "chrome"],
    // Its window handle is the same as Chrome's, so the handle alone can't tell.
    ["another browser", "firefox", "firefox", "firefox"],
  ]) {
    it(`hides a typed secret in ${where}`, async function () {
      resetMasking();
      registerEnvValue("PASSWORD", "hunter-2222");
      const hidden = [];
      const typed = [];
      const registry = createSessionRegistry();
      for (const engine of ["firefox", "chrome"]) {
        let current = "t0";
        const driver = {
          state: { engine, sessionRegistry: registry },
          getWindowHandles: async () => ["t0", "t1"],
          getWindowHandle: async () => current,
          switchToWindow: async (handle) => (current = handle),
          getTitle: async () => "",
          getUrl: async () => "",
          execute: async () => hidden.push(engine),
          keys: async () => typed.push(engine),
        };
        registerSession(registry, { name: engine, engine, driver });
      }
      const result = await typeKeys({
        config: { logLevel: "silent" },
        step: { type: { keys: "hunter-2222", surface } },
        driver: registry.sessions.get("chrome").driver,
        scope: { execute: async () => hidden.push("found page") },
      });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual([...new Set(hidden)], [hiddenIn]);
      assert.deepEqual([...new Set(typed)], [typedIn]);
    });
  }
});
