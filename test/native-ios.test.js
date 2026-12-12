// iOS simulator capture for `record --app --platform ios` (ADR 01282): the
// macOS helper reports clicks on the Simulator window, Node maps them to
// device points and hit-tests the XCUITest page source; typing comes from the
// tapped field's value after a pause, and secure fields are never read.
import assert from "node:assert/strict";

let startIosCapture, toDevicePoint, deviceSizeOf, isSimulator;

const UDID = "5A1B2C3D-0000-4000-8000-00000000ABCD";
const SIMCTL_BOOTED = JSON.stringify({
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-18-2": [
      { udid: UDID, name: "iPhone 16", state: "Booted", isAvailable: true },
    ],
  },
});

// A sign-in screen of an app on a 393x852-point device. `user` and `pass` are
// what's typed so far: empty fields show their placeholder as their value.
const page = ({ user = "", pass = "", keyboard = false } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<AppiumAUT>
  <XCUIElementTypeApplication type="XCUIElementTypeApplication" name="Kitten Shop" label="Kitten Shop" enabled="true" visible="true" accessible="false" x="0" y="0" width="393" height="852" index="0">
    <XCUIElementTypeWindow type="XCUIElementTypeWindow" enabled="true" visible="true" accessible="false" x="0" y="0" width="393" height="852" index="0">
      <XCUIElementTypeButton type="XCUIElementTypeButton" name="signInButton" label="Sign in" enabled="true" visible="true" accessible="true" x="16" y="200" width="361" height="44" index="0">
        <XCUIElementTypeStaticText type="XCUIElementTypeStaticText" name="Sign in" label="Sign in" value="Sign in" enabled="true" visible="true" accessible="false" x="160" y="210" width="73" height="24" index="0"/>
      </XCUIElementTypeButton>
      <XCUIElementTypeTextField type="XCUIElementTypeTextField" name="username" label="Username" value="${user || "Email"}" placeholderValue="Email" enabled="true" visible="true" accessible="true" x="16" y="300" width="361" height="44" index="1"/>
      <XCUIElementTypeSecureTextField type="XCUIElementTypeSecureTextField" name="password" label="Password" value="${pass ? "•".repeat(pass.length) : "Password"}" placeholderValue="Password" enabled="true" visible="true" accessible="true" x="16" y="360" width="361" height="44" index="2"/>
      <XCUIElementTypeTextField type="XCUIElementTypeTextField" name="promo" label="Promo code" value="CATS10" enabled="true" visible="true" accessible="true" x="16" y="420" width="361" height="44" index="3"/>
    </XCUIElementTypeWindow>${
      keyboard
        ? `
    <XCUIElementTypeKeyboard type="XCUIElementTypeKeyboard" enabled="true" visible="true" accessible="false" x="0" y="560" width="393" height="292" index="1">
      <XCUIElementTypeOther type="XCUIElementTypeOther" enabled="true" visible="true" accessible="false" x="0" y="560" width="393" height="292" index="0">
        <XCUIElementTypeKey type="XCUIElementTypeKey" name="q" label="q" enabled="true" visible="true" accessible="true" x="3" y="570" width="36" height="44" index="0"/>
      </XCUIElementTypeOther>
    </XCUIElementTypeKeyboard>`
        : ""
    }
  </XCUIElementTypeApplication>
</AppiumAUT>`;

// The device screen's frame in the Simulator window, in global points: at 1:1, and at half size.
const FULL = { x: 1000, y: 100, width: 393, height: 852 };
const HALF = { x: 500, y: 50, width: 196.5, height: 426 };
// A raw click at a device point, through a frame.
const tap = (x, y, screen = FULL) => ({
  event: "simulator-click",
  x: screen.x + (x * screen.width) / 393,
  y: screen.y + (y * screen.height) / 852,
  screen,
});

const until = async (pred, ms = 2000) => {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A fake simulator: the page source is `fake.source`; the helper is a stub the
// test pushes raw events through.
function fakeSimulator({ source = page(), booted = SIMCTL_BOOTED } = {}) {
  const fake = { source, sources: 0, simctlCalls: [], helper: null };
  fake.simctl = async (args) => {
    fake.simctlCalls.push(args);
    return booted;
  };
  fake.pageSource = async () => {
    fake.sources++;
    return fake.source;
  };
  fake.startHelper = (target, onRaw) => {
    const helper = { target, onRaw, paused: 0, resumed: 0, stopped: false };
    fake.helper = helper;
    setImmediate(() => onRaw({ event: "ready" }));
    return {
      ready: new Promise((r) => setImmediate(r)),
      pause: () => helper.paused++,
      resume: () => helper.resumed++,
      stop: async () => {
        helper.stopped = true;
      },
    };
  };
  fake.push = (event) => fake.helper.onRaw(event);
  return fake;
}

async function start(fake, extra = {}) {
  const events = [];
  const capture = await startIosCapture({
    udid: UDID,
    device: "iPhone 16",
    pageSource: () => fake.pageSource(),
    startHelper: fake.startHelper,
    simctl: fake.simctl,
    onEvent: (e) => events.push(e),
    pollMs: 5,
    typingPauseMs: 30,
    ...extra,
  });
  return { capture, events };
}

describe("iOS simulator capture", function () {
  before(async function () {
    ({ startIosCapture, toDevicePoint, deviceSizeOf, isSimulator } = await import("../dist/recorder/native/ios.js"));
  });

  describe("helpers", function () {
    it("maps a window point to device points across frame sizes, and drops points outside the frame", function () {
      const size = { width: 393, height: 852 };
      assert.deepEqual(toDevicePoint({ x: 1100, y: 320 }, FULL, size), { x: 100, y: 220 });
      assert.deepEqual(toDevicePoint({ x: 550, y: 160 }, HALF, size), { x: 100, y: 220 });
      assert.deepEqual(toDevicePoint({ x: 1000, y: 100 }, FULL, size), { x: 0, y: 0 });
      // A frame moved elsewhere on screen, at a third scale.
      assert.deepEqual(toDevicePoint({ x: 30 + 131 / 2, y: 40 + 284 / 2 }, { x: 30, y: 40, width: 131, height: 284 }, size), {
        x: 197,
        y: 426,
      });
      assert.equal(toDevicePoint({ x: 999, y: 320 }, FULL, size), null, "left of the frame: the bezel");
      assert.equal(toDevicePoint({ x: 1100, y: 99 }, FULL, size), null, "above the frame: the toolbar");
      assert.equal(toDevicePoint({ x: 1393, y: 320 }, FULL, size), null, "at the right edge");
      assert.equal(toDevicePoint({ x: 1100, y: 952 }, FULL, size), null, "at the bottom edge");
    });

    it("reads the device size from the root application element", function () {
      assert.deepEqual(deviceSizeOf(page()), { width: 393, height: 852 });
      assert.equal(deviceSizeOf("<AppiumAUT></AppiumAUT>"), null);
      assert.equal(deviceSizeOf("not xml <"), null);
    });

    it("finds a booted simulator by udid in simctl's JSON", async function () {
      const calls = [];
      const simctl = async (args) => {
        calls.push(args);
        return SIMCTL_BOOTED;
      };
      assert.equal(await isSimulator(UDID, simctl), true);
      assert.equal(await isSimulator("00008110-001A2B3C4D5E801E", simctl), false);
      assert.deepEqual(calls[0], ["list", "devices", "booted", "-j"]);
      assert.equal(await isSimulator(UDID, async () => "not json"), false);
      assert.equal(await isSimulator(UDID, async () => Promise.reject(new Error("no xcrun"))), false);
    });
  });

  describe("startIosCapture", function () {
    it("refuses a real device before the page source or helper is touched", async function () {
      const fake = fakeSimulator({ booted: JSON.stringify({ devices: {} }) });
      await assert.rejects(start(fake, { udid: "00008110-001A2B3C4D5E801E", device: "Manny's iPhone" }), {
        message: "Couldn't record on `Manny's iPhone`: recording works on iOS simulators only.",
      });
      assert.equal(fake.helper, null);
      assert.equal(fake.sources, 0);
      await assert.rejects(start(fake, { udid: "00008110-001A2B3C4D5E801E", device: undefined }), {
        message: "Couldn't record on `00008110-001A2B3C4D5E801E`: recording works on iOS simulators only.",
      });
    });

    it("starts the helper on the simulator's window with the page source's device size, and passes ready through", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake);
      assert.deepEqual(fake.helper.target, { simulator: "iPhone 16", deviceSize: { width: 393, height: 852 } });
      assert.deepEqual(events, [{ event: "ready" }]);
      await capture.stop();
      assert.equal(fake.helper.stopped, true);
    });

    it("turns a click into a click on the smallest element under it, in device points, at any window size", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake);
      fake.push(tap(180, 220));
      fake.push(tap(30, 205, HALF));
      await until(() => events.length === 3);
      assert.deepEqual(events[1], {
        event: "click",
        x: 180,
        y: 220,
        element: {
          role: "XCUIElementTypeStaticText",
          name: "Sign in",
          text: "Sign in",
          id: "Sign in",
          bounds: { x: 160, y: 210, width: 73, height: 24 },
        },
      });
      assert.equal(events[2].element.id, "signInButton");
      assert.deepEqual([events[2].x, events[2].y], [30, 205]);
      await capture.stop();
    });

    it("drops a click outside the device screen", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake);
      fake.push({ event: "simulator-click", x: 990, y: 320, screen: FULL });
      fake.push(tap(180, 220));
      await until(() => events.length === 2);
      assert.equal(events[1].element.id, "Sign in");
      await sleep(20);
      assert.equal(events.length, 2);
      await capture.stop();
    });

    it("drops taps on the on-screen keyboard", async function () {
      const fake = fakeSimulator({ source: page({ keyboard: true }) });
      const { capture, events } = await start(fake);
      fake.push(tap(20, 590)); // the `q` key
      fake.push(tap(200, 700)); // the keyboard's background
      fake.push(tap(180, 220));
      await until(() => events.length === 2);
      assert.equal(events[1].element.id, "Sign in");
      await sleep(20);
      assert.equal(events.length, 2);
      await capture.stop();
    });

    it("reports typing in a tapped field once its value holds still, counting the placeholder as empty", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake);
      fake.push(tap(100, 320));
      await until(() => events.length === 2);
      fake.source = page({ user: "kit" });
      await sleep(15);
      fake.source = page({ user: "kittens" });
      await until(() => events.length === 3);
      assert.deepEqual(events[2], {
        event: "input",
        value: "kittens",
        before: 0,
        element: {
          role: "XCUIElementTypeTextField",
          name: "Username",
          text: "kittens",
          id: "username",
          bounds: { x: 16, y: 300, width: 361, height: 44 },
        },
      });
      await sleep(40);
      assert.equal(events.length, 3, "one input for one edit");
      await capture.stop();
    });

    it("gives a prefilled field's length as before, and ignores it until it changes", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake);
      fake.push(tap(100, 440));
      await until(() => events.length === 2);
      await sleep(50);
      assert.equal(events.length, 2);
      fake.source = fake.source.replace('value="CATS10"', 'value="DOGS20"');
      await until(() => events.length === 3);
      assert.equal(events[2].value, "DOGS20");
      assert.equal(events[2].before, 6);
      await capture.stop();
    });

    it("never reads a secure field: the click and input carry no text, and typing gives a password input", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake);
      fake.push(tap(100, 380));
      await until(() => events.length === 2);
      assert.equal(events[1].element.text, null);
      assert.equal(events[1].element.role, "XCUIElementTypeSecureTextField");
      fake.source = page({ pass: "hunter22" });
      await until(() => events.length === 3);
      assert.deepEqual(events[2], {
        event: "input",
        password: true,
        before: 0,
        element: {
          role: "XCUIElementTypeSecureTextField",
          name: "Password",
          text: null,
          id: "password",
          bounds: { x: 16, y: 360, width: 361, height: 44 },
        },
      });
      assert.ok(!JSON.stringify(events).includes("•"), "no bullets anywhere");
      await capture.stop();
    });

    it("stops watching a field after a tap elsewhere, flushing its pending typing first", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake, { typingPauseMs: 10_000 });
      fake.push(tap(100, 320));
      await until(() => events.length === 2);
      fake.source = page({ user: "kittens" });
      await sleep(20);
      fake.push(tap(180, 220));
      await until(() => events.length === 4);
      assert.deepEqual(
        events.slice(2).map((e) => [e.event, e.value]),
        [
          ["input", "kittens"],
          ["click", undefined],
        ]
      );
      fake.source = page({ user: "kittens2" });
      await sleep(30);
      assert.equal(events.length, 4, "the field isn't watched any more");
      await capture.stop();
    });

    it("folds Enter, Tab, and Escape onto the watched field, after its pending typing", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake, { typingPauseMs: 10_000 });
      fake.push({ event: "key", key: "Escape", element: null });
      await until(() => events.length === 2);
      assert.deepEqual(events[1], { event: "key", key: "Escape", element: null });
      fake.push(tap(100, 320));
      await until(() => events.length === 3);
      fake.source = page({ user: "kittens" });
      await sleep(20);
      fake.push({ event: "key", key: "Enter", element: null });
      await until(() => events.length === 5);
      assert.deepEqual(
        events.slice(3).map((e) => [e.event, e.value ?? e.key, e.element.id]),
        [
          ["input", "kittens", "username"],
          ["key", "Enter", "username"],
        ]
      );
      await capture.stop();
    });

    it("flags a click hit-tested against a page source fetched before the previous tap", async function () {
      const fake = fakeSimulator();
      let release;
      const { capture, events } = await start(fake, { pollMs: 10_000 });
      fake.pageSource = () => new Promise((r) => (release = r));
      fake.push(tap(180, 220));
      await until(() => events.length === 2);
      assert.equal(events[1].stale, undefined);
      fake.push(tap(100, 320));
      await until(() => events.length === 3);
      assert.equal(events[2].element.id, "username");
      assert.equal(events[2].stale, true);
      release(page());
      await capture.stop();
    });

    it("records nothing while paused, pauses the helper, and takes fields as they are on resume", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake);
      fake.push(tap(100, 320));
      await until(() => events.length === 2);
      capture.pause();
      assert.equal(fake.helper.paused, 1);
      fake.source = page({ user: "driver typed" });
      fake.push(tap(180, 220));
      fake.push({ event: "key", key: "Enter", element: null });
      await sleep(60);
      assert.equal(events.length, 2);
      const sources = fake.sources;
      await sleep(30);
      assert.equal(fake.sources, sources, "no refresh while paused");
      capture.resume();
      assert.equal(fake.helper.resumed, 1);
      await sleep(60);
      assert.equal(events.length, 2, "the driver's typing isn't the user's");
      fake.source = page({ user: "driver typed!" });
      await until(() => events.length === 3);
      assert.equal(events[2].value, "driver typed!");
      assert.equal(events[2].before, "driver typed".length);
      await capture.stop();
    });

    it("flushes pending typing on stop", async function () {
      const fake = fakeSimulator();
      const { capture, events } = await start(fake, { typingPauseMs: 10_000 });
      fake.push(tap(100, 320));
      await until(() => events.length === 2);
      fake.source = page({ user: "kittens" });
      await sleep(20);
      await capture.stop();
      assert.equal(events.at(-1).value, "kittens");
      await capture.done;
    });

    it("passes error and closed through, and ends capture", async function () {
      const fake = fakeSimulator();
      const first = await start(fake);
      fake.push({ event: "error", message: "Couldn't record on `iPhone 16`: its Simulator window isn't open.", code: "no-simulator-window" });
      await first.capture.done;
      assert.deepEqual(first.events.at(-1), {
        event: "error",
        message: "Couldn't record on `iPhone 16`: its Simulator window isn't open.",
        code: "no-simulator-window",
      });
      const fake2 = fakeSimulator();
      const second = await start(fake2);
      fake2.push({ event: "closed" });
      await second.capture.done;
      assert.deepEqual(second.events.at(-1), { event: "closed" });
    });
  });
});
