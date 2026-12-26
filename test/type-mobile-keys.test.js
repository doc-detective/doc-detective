// Unit tests for the phase A6 mobile key vocabulary in typeKeys: the run
// splitter, Android pressKey/typeFocused, iOS pressButton/text folding, the
// desktop rejection (desktop app surfaces still reject every $KEY$ token, but
// the sentinel regex now includes digits — so digit-bearing tokens like
// $F11$/$NUMPAD_0$ are rejected too, where pre-A6 they slipped through the
// letter-only regex and were typed literally), and the relaxed element-
// criteria rule on mobile app surfaces.
import assert from "node:assert/strict";
import { typeKeys, splitKeyRuns } from "../dist/core/tests/typeKeys.js";
import { createAppSessionState } from "../dist/core/tests/appSurface.js";

const config = { logLevel: "silent" };

function makeMobileSession({ platform, element } = {}) {
  const calls = [];
  const el = element ?? {
    typed: [],
    clicked: 0,
    async waitForExist() {},
    async isExisting() {
      return true;
    },
    async click() {
      el.clicked += 1;
    },
    async addValue(v) {
      el.typed.push(v);
    },
  };
  const driver = {
    calls,
    async execute(command, args) {
      calls.push({ command, args });
      return undefined;
    },
    $: async () => el,
  };
  const appSession = createAppSessionState();
  appSession.surfaces.set("myapp", {
    name: "myapp",
    appId: "com.example.myapp",
    driver,
    launchedByUs: true,
    platform,
  });
  return { appSession, driver, element: el };
}

describe("splitKeyRuns", function () {
  it("splits text and mapped tokens on Android, merging adjacent text", function () {
    assert.deepEqual(splitKeyRuns(["Hi Bob!", "$ENTER$"], "android"), [
      { kind: "text", text: "Hi Bob!" },
      { kind: "token", token: "$ENTER$" },
    ]);
    assert.deepEqual(splitKeyRuns(["a", "b", "$BACK$", "c"], "android"), [
      { kind: "text", text: "ab" },
      { kind: "token", token: "$BACK$" },
      { kind: "text", text: "c" },
    ]);
  });

  it("passes unknown $…$ tokens through verbatim as text", function () {
    assert.deepEqual(splitKeyRuns(["$WEIRD$", "x"], "android"), [
      { kind: "text", text: "$WEIRD$x" },
    ]);
  });

  it("routes digit-bearing sentinels ($F11$, $NUMPAD_0$) through the sentinel path (verbatim fall-through)", function () {
    // Neither has an Android keycode mapping, so they fall through to
    // verbatim text — but via the sentinel path, same as $WEIRD$.
    assert.deepEqual(splitKeyRuns(["$F11$"], "android"), [
      { kind: "text", text: "$F11$" },
    ]);
    assert.deepEqual(splitKeyRuns(["$NUMPAD_0$"], "ios"), [
      { kind: "text", text: "$NUMPAD_0$" },
    ]);
  });

  it("folds iOS text-equivalent keys into adjacent text runs", function () {
    assert.deepEqual(splitKeyRuns(["Hi", "$ENTER$", "there"], "ios"), [
      { kind: "text", text: "Hi\nthere" },
    ]);
  });

  it("keeps iOS physical buttons and unsupported device keys as tokens", function () {
    assert.deepEqual(splitKeyRuns(["$HOME$"], "ios"), [
      { kind: "token", token: "$HOME$" },
    ]);
    assert.deepEqual(splitKeyRuns(["$BACK$"], "ios"), [
      { kind: "token", token: "$BACK$" },
    ]);
  });
});

describe("typeKeys mobile app surfaces: Android", function () {
  it("types into a criteria-targeted element then presses mapped keys", async function () {
    const { appSession, driver, element } = makeMobileSession({
      platform: "android",
    });
    const result = await typeKeys({
      config,
      step: {
        type: {
          keys: ["Hi Bob!", "$ENTER$"],
          elementText: "Message",
          surface: { app: "myapp" },
        },
      },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(element.typed, ["Hi Bob!"]);
    const press = driver.calls.find((c) => c.command === "mobile: pressKey");
    assert.ok(press, "expected mobile: pressKey");
    assert.equal(press.args.keycode, 66);
  });

  it("types into the focused element when no criteria are given", async function () {
    const { appSession, driver, element } = makeMobileSession({
      platform: "android",
    });
    const result = await typeKeys({
      config,
      step: {
        type: { keys: ["Hi Bob!", "$ENTER$"], surface: { app: "myapp" } },
      },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS");
    assert.equal(element.clicked, 0, "no element focus without criteria");
    const typeCall = driver.calls.find((c) => c.command === "mobile: type");
    assert.equal(typeCall.args.text, "Hi Bob!");
    const press = driver.calls.find((c) => c.command === "mobile: pressKey");
    assert.equal(press.args.keycode, 66);
  });

  it("presses device keys without any element criteria", async function () {
    const { appSession, driver } = makeMobileSession({ platform: "android" });
    const result = await typeKeys({
      config,
      step: { type: { keys: ["$BACK$"], surface: { app: "myapp" } } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS");
    const press = driver.calls.find((c) => c.command === "mobile: pressKey");
    assert.equal(press.args.keycode, 4);
  });

  it("wraps a pressKey driver error into a FAIL", async function () {
    const { appSession, driver } = makeMobileSession({ platform: "android" });
    driver.execute = async () => {
      throw new Error("pressKey endpoint missing");
    };
    const result = await typeKeys({
      config,
      step: { type: { keys: ["$BACK$"], surface: { app: "myapp" } } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /pressKey endpoint missing/);
  });
});

describe("typeKeys mobile app surfaces: iOS", function () {
  it("folds text-equivalent keys into element typing", async function () {
    const { appSession, element } = makeMobileSession({ platform: "ios" });
    const result = await typeKeys({
      config,
      step: {
        type: {
          keys: ["hi", "$ENTER$"],
          elementText: "Message",
          surface: { app: "myapp" },
        },
      },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(element.typed, ["hi\n"]);
  });

  it("presses physical buttons without criteria", async function () {
    const { appSession, driver } = makeMobileSession({ platform: "ios" });
    const result = await typeKeys({
      config,
      step: { type: { keys: ["$HOME$"], surface: { app: "myapp" } } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS");
    const press = driver.calls.find(
      (c) => c.command === "mobile: pressButton"
    );
    assert.equal(press.args.name, "home");
  });

  it("rejects $BACK$ with actionable guidance", async function () {
    const { appSession } = makeMobileSession({ platform: "ios" });
    const result = await typeKeys({
      config,
      step: { type: { keys: ["$BACK$"], surface: { app: "myapp" } } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /back/i);
  });

  it("still requires element criteria for text (no focused typing on iOS)", async function () {
    const { appSession } = makeMobileSession({ platform: "ios" });
    const result = await typeKeys({
      config,
      step: { type: { keys: ["hello"], surface: { app: "myapp" } } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /element criteria/);
    assert.match(result.description, /iOS/);
  });
});

describe("typeKeys desktop app surfaces (unchanged behavior)", function () {
  function makeDesktopSession() {
    const appSession = createAppSessionState();
    appSession.surfaces.set("charmap", {
      name: "charmap",
      appId: "C:\\Windows\\System32\\charmap.exe",
      driver: { $: async () => ({ async waitForExist() {} }) },
      launchedByUs: true,
    });
    return appSession;
  }

  it("still rejects $KEY$ tokens, naming the mobile-only scope", async function () {
    const result = await typeKeys({
      config,
      step: {
        type: {
          keys: ["$PAGE_UP$"],
          elementText: "x",
          surface: { app: "charmap" },
        },
      },
      driver: undefined,
      appSession: makeDesktopSession(),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /special key tokens/);
    assert.match(result.description, /mobile-only/);
  });

  // The recorder clears a Windows field that held text with these keys (ADR 01272), and
  // NovaWindows presses WebDriver key code points it gets in the typed text.
  it("presses $DELETE$ and $BACKSPACE$ on a Windows app surface, in order with the text", async function () {
    const typed = [];
    const appSession = makeDesktopSession();
    appSession.surfaces.get("charmap").driver = {
      $: async () => ({ async waitForExist() {}, async click() {}, async addValue(v) { typed.push(v); } }),
    };
    const result = await typeKeys({
      config,
      step: { type: { keys: ["$DELETE$", "$BACKSPACE$", "!abc"], elementId: "104", surface: { app: "charmap" } } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS", result.description);
    assert.deepEqual(typed, ["\uE017\uE003!abc"]);
  });

  // ADR 01282: XCTest's typeText, which Mac2's typing uses, presses XCUIKeyboardKeyForwardDelete
  // (U+F728) and XCUIKeyboardKeyDelete (U+007F) when they appear in the text.
  it("presses $DELETE$ and $BACKSPACE$ on a macOS app surface as XCTest key characters", async function () {
    const typed = [];
    const appSession = createAppSessionState();
    appSession.surfaces.set("textedit", {
      name: "textedit",
      appId: "com.apple.TextEdit",
      platform: "mac",
      launchedByUs: true,
      driver: { $: async () => ({ async waitForExist() {}, async click() {}, async addValue(v) { typed.push(v); } }) },
    });
    const result = await typeKeys({
      config,
      step: { type: { keys: ["$DELETE$", "$BACKSPACE$", "Hello"], elementId: "First Text View", surface: { app: "textedit" } } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "PASS", result.description);
    assert.deepEqual(typed, ["\uF728\u007FHello"]);
  });

  // ADR 01285: Enter, Tab, and Escape press the same way, so recordings can keep them.
  for (const [token, windows, mac] of [
    ["$ENTER$", "\uE007", "\r"],
    ["$TAB$", "\uE004", "\t"],
    ["$ESCAPE$", "\uE00C", "\u001B"],
  ]) {
    it(`presses ${token} on a Windows app surface as its WebDriver code point, in order with the text`, async function () {
      const typed = [];
      const appSession = makeDesktopSession();
      appSession.surfaces.get("charmap").driver = {
        $: async () => ({ async waitForExist() {}, async click() {}, async addValue(v) { typed.push(v); } }),
      };
      const result = await typeKeys({
        config,
        step: { type: { keys: ["ab", token, "c"], elementId: "104", surface: { app: "charmap" } } },
        driver: undefined,
        appSession,
      });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual(typed, [`ab${windows}c`]);
    });

    it(`presses ${token} on a macOS app surface as its XCUIKeyboardKey character, in order with the text`, async function () {
      const typed = [];
      const appSession = createAppSessionState();
      appSession.surfaces.set("textedit", {
        name: "textedit",
        appId: "com.apple.TextEdit",
        platform: "mac",
        launchedByUs: true,
        driver: { $: async () => ({ async waitForExist() {}, async click() {}, async addValue(v) { typed.push(v); } }) },
      });
      const result = await typeKeys({
        config,
        step: { type: { keys: ["ab", token, "c"], elementId: "First Text View", surface: { app: "textedit" } } },
        driver: undefined,
        appSession,
      });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual(typed, [`ab${mac}c`]);
    });
  }

  it("still refuses other tokens on a macOS app surface, naming the keys desktops press", async function () {
    const appSession = createAppSessionState();
    appSession.surfaces.set("textedit", {
      name: "textedit",
      appId: "com.apple.TextEdit",
      platform: "mac",
      launchedByUs: true,
      driver: { $: async () => ({ async waitForExist() {} }) },
    });
    const result = await typeKeys({
      config,
      step: { type: { keys: ["$F11$"], elementId: "x", surface: { app: "textedit" } } },
      driver: undefined,
      appSession,
    });
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      "Couldn't type keys, because special key tokens (`$F11$`) aren't supported on Windows or macOS app surfaces yet. Those surfaces accept only `$ENTER$`, `$TAB$`, `$ESCAPE$`, `$DELETE$`, and `$BACKSPACE$`; the rest of the device key vocabulary is mobile-only."
    );
  });

  it("rejects digit-bearing tokens ($F11$) on desktop app surfaces too", async function () {
    const result = await typeKeys({
      config,
      step: {
        type: {
          keys: ["$F11$"],
          elementText: "x",
          surface: { app: "charmap" },
        },
      },
      driver: undefined,
      appSession: makeDesktopSession(),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /special key tokens/);
  });

  it("still requires element criteria for plain text", async function () {
    const result = await typeKeys({
      config,
      step: { type: { keys: ["hi"], surface: { app: "charmap" } } },
      driver: undefined,
      appSession: makeDesktopSession(),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /requires element criteria/);
  });
});
