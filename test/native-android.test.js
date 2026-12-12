// Android emulator capture for `record --app` (ADR 01272): getevent touches
// become clicks on the UiAutomator2 page source, typing comes from the
// focused field after a pause, and password fields are never read.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

let startAndroidCapture, parseInputDevices, parseWmSize, toScreen, parseImeRegion;

// Real `getevent -lp` from an android-36 google_apis x86_64 emulator,
// trimmed to the first four of its thirteen devices.
const LP = `add device 1: /dev/input/event1
  name:     "AT Translated Set 2 keyboard"
  events:
    KEY (0001): KEY_ESC               KEY_1                 KEY_2                 KEY_3
                KEY_TAB               KEY_ENTER             KEY_KPENTER
    MSC (0004): MSC_SCAN
    LED (0011): LED_NUML              LED_CAPSL             LED_SCROLLL
  input props:
    <none>
add device 2: /dev/input/event0
  name:     "Power Button"
  events:
    KEY (0001): KEY_POWER
  input props:
    <none>
add device 3: /dev/input/event2
  name:     "virtio_input_multi_touch_1"
  events:
    KEY (0001): BTN_TOOL_RUBBER       BTN_STYLUS
    ABS (0003): ABS_X                 : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_Y                 : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_MT_SLOT           : value 0, min 0, max 10, fuzz 0, flat 0, resolution 0
                ABS_MT_POSITION_X     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_MT_POSITION_Y     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_MT_TRACKING_ID    : value 0, min 0, max 65535, fuzz 0, flat 0, resolution 0
    SW  (0005): SW_LID
  input props:
    <none>
add device 4: /dev/input/event3
  name:     "virtio_input_multi_touch_2"
  events:
    ABS (0003): ABS_MT_POSITION_X     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_MT_POSITION_Y     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
  input props:
    <none>
`;

// Real `getevent -lp` from an android-34 google_apis x86_64 emulator (the CI
// image), trimmed: it lists the devices newest first, so the extra displays'
// touchscreens come before the main display's.
const LP_34 = `add device 1: /dev/input/event12
  name:     "virtio_input_multi_touch_11"
  events:
    ABS (0003): ABS_MT_POSITION_X     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_MT_POSITION_Y     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
  input props:
    <none>
add device 2: /dev/input/event3
  name:     "virtio_input_multi_touch_2"
  events:
    ABS (0003): ABS_MT_POSITION_X     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_MT_POSITION_Y     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
  input props:
    <none>
add device 3: /dev/input/event2
  name:     "virtio_input_multi_touch_1"
  events:
    ABS (0003): ABS_MT_POSITION_X     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_MT_POSITION_Y     : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
  input props:
    <none>
add device 4: /dev/input/event1
  name:     "AT Translated Set 2 keyboard"
  events:
    KEY (0001): KEY_ESC               KEY_TAB               KEY_ENTER
  input props:
    <none>
`;

// Real `getevent -lt` lines for `adb emu event mouse 428 705 0 1`, then `... 0 0`.
const TAP_428_705 = `[     149.576787] /dev/input/event2: EV_ABS       ABS_MT_TRACKING_ID   00000001
[     149.576787] /dev/input/event2: EV_ABS       ABS_MT_POSITION_X    000032b9
[     149.576787] /dev/input/event2: EV_ABS       ABS_MT_POSITION_Y    00002599
[     149.576787] /dev/input/event2: EV_ABS       ABS_MT_TRACKING_ID   ffffffff
[     149.576787] /dev/input/event2: EV_ABS       ABS_MT_TRACKING_ID   00000001
[     149.576787] /dev/input/event2: EV_ABS       ABS_MT_TRACKING_ID   ffffffff
[     149.576787] /dev/input/event2: EV_ABS       ABS_MT_TRACKING_ID   00000000
[     149.576787] /dev/input/event2: EV_ABS       ABS_MT_PRESSURE      00000400
[     149.576787] /dev/input/event2: EV_SYN       SYN_REPORT           00000000
[     149.600705] /dev/input/event2: EV_ABS       ABS_MT_PRESSURE      00000000
[     149.600705] /dev/input/event2: EV_ABS       ABS_MT_TRACKING_ID   ffffffff
[     149.600705] /dev/input/event2: EV_SYN       SYN_REPORT           00000000
`;

// A touch's lines at raw units: down, optional moves, up.
const touch = (points) => {
  const hex = (n) => n.toString(16).padStart(8, "0");
  const line = (code, value) => `[ 1.0] /dev/input/event2: EV_ABS       ${code} ${value}\n`;
  const syn = "[ 1.0] /dev/input/event2: EV_SYN       SYN_REPORT           00000000\n";
  let out = line("ABS_MT_TRACKING_ID", hex(5));
  for (const [x, y] of points) out += line("ABS_MT_POSITION_X", hex(x)) + line("ABS_MT_POSITION_Y", hex(y)) + syn;
  return out + line("ABS_MT_TRACKING_ID", "ffffffff") + syn;
};
const key = (name) =>
  `[ 2.0] /dev/input/event1: EV_KEY       ${name}            DOWN\n[ 2.0] /dev/input/event1: EV_KEY       ${name}            UP\n`;

// Settings' home page source, trimmed to the nodes under (428, 705) plus the search bar.
const HOME = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy index="0" class="hierarchy" rotation="0" width="1080" height="2400">
  <android.widget.FrameLayout class="android.widget.FrameLayout" text="" focused="false" password="false" bounds="[0,0][1080,2400]" showing-hint="false">
    <android.widget.LinearLayout class="android.widget.LinearLayout" text="" resource-id="com.android.settings:id/search_action_bar" focusable="true" focused="false" password="false" bounds="[42,149][1038,338]" showing-hint="false">
      <android.widget.TextView class="android.widget.TextView" text="Search Settings" resource-id="com.android.settings:id/search_bar_title" focused="false" password="false" bounds="[189,208][578,279]" showing-hint="false" />
    </android.widget.LinearLayout>
    <androidx.recyclerview.widget.RecyclerView class="androidx.recyclerview.widget.RecyclerView" text="" resource-id="com.android.settings:id/recycler_view" focusable="true" focused="false" password="false" bounds="[0,380][1080,2337]" showing-hint="false">
      <android.widget.LinearLayout class="android.widget.LinearLayout" text="" focusable="true" focused="false" password="false" bounds="[0,628][1080,834]" showing-hint="false">
        <android.widget.RelativeLayout class="android.widget.RelativeLayout" text="" resource-id="com.android.settings:id/text_frame" focused="false" password="false" bounds="[168,628][1038,834]" showing-hint="false">
          <android.widget.TextView class="android.widget.TextView" text="Network &amp; internet" resource-id="android:id/title" focused="false" password="false" bounds="[210,670][646,741]" showing-hint="false" />
          <android.widget.TextView class="android.widget.TextView" text="Mobile, Wi‑Fi, hotspot" resource-id="android:id/summary" focused="false" password="false" bounds="[210,741][600,792]" showing-hint="false" />
        </android.widget.RelativeLayout>
      </android.widget.LinearLayout>
    </androidx.recyclerview.widget.RecyclerView>
  </android.widget.FrameLayout>
</hierarchy>`;

// Settings search, focused, with `text` as given (the hint when empty).
const search = (text) => `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy index="0" class="hierarchy" rotation="0" width="1080" height="2400">
  <android.widget.FrameLayout class="android.widget.FrameLayout" text="" focused="false" password="false" bounds="[0,0][1080,2400]" showing-hint="false">
    <android.widget.EditText class="android.widget.EditText" text="${text || "Search settings"}" resource-id="com.google.android.settings.intelligence:id/open_search_view_edit_text" focusable="true" focused="true" password="false" bounds="[126,128][1080,317]" showing-hint="${text ? "false" : "true"}" hint="Search settings" input-type="1048577" />
  </android.widget.FrameLayout>
</hierarchy>`;

// The screen-lock password field, as the page source showed it after typing
// "hunter22": the newest character is still visible.
const PASSWORD = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy index="0" class="hierarchy" rotation="0" width="1080" height="2400">
  <android.widget.FrameLayout class="android.widget.FrameLayout" text="" focused="false" password="false" bounds="[0,0][1080,2400]" showing-hint="false">
    <android.widget.EditText class="android.widget.EditText" text="BULLETS" content-desc="Device password" resource-id="com.android.settings:id/password_entry" focusable="true" focused="true" password="true" bounds="[63,575][1017,689]" showing-hint="false" input-type="129" />
  </android.widget.FrameLayout>
</hierarchy>`;
const password = (typed) => PASSWORD.replace("BULLETS", typed ? "•".repeat(typed.length - 1) + typed.slice(-1) : "");

const IME_SHOWN = `  Window #0 Window{7c91a73 u0 InputMethod}:
    mViewVisibility=0x0 mHaveFrame=true mObscured=false
    mGivenContentInsets=[0,2272][0,0] mGivenVisibleInsets=[0,2272][0,0]
    touchable region=SkRegion((21,896,169,1586)(0,1500,1080,2400))
    mHasSurface=true isReadyForDisplay()=true mWindowRemovalAllowed=false
    isVisible=true
`;

const until = async (pred, ms = 2000) => {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A fake emulator: adb answers from a table, the getevent stream is a PassThrough.
// getevent prints each device as it opens it; the touchscreen's line means it's streaming.
function fakeEmulator({ lp = LP, wm = "Physical size: 1080x2400\n", ime = "", input = "", source = HOME, opens = true } = {}) {
  const fake = { calls: [], streams: [], source, ime, input, sources: 0 };
  fake.adb = async (args) => {
    fake.calls.push(args);
    const cmd = args.slice(2).join(" ");
    if (cmd === "shell getevent -lp") return lp;
    if (cmd === "shell wm size") return wm;
    if (cmd === "shell dumpsys window InputMethod") return fake.ime;
    if (cmd === "shell dumpsys input") return fake.input;
    throw new Error(`unexpected adb ${cmd}`);
  };
  fake.spawn = (args) => {
    fake.calls.push(args);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.kill = () => {
      child.killed = true;
      child.emit("exit", null);
    };
    fake.streams.push(child);
    if (opens) setImmediate(() => child.stdout.write("add device 1: /dev/input/event1\nadd device 3: /dev/input/event2\n"));
    return child;
  };
  fake.pageSource = async () => {
    fake.sources++;
    return fake.source;
  };
  fake.write = (text) => fake.streams[0].stdout.write(text);
  return fake;
}

async function start(fake, extra = {}) {
  const events = [];
  const capture = await startAndroidCapture({
    serial: "emulator-5554",
    adb: fake.adb,
    spawn: fake.spawn,
    pageSource: () => fake.pageSource(),
    onEvent: (e) => events.push(e),
    pollMs: 5,
    typingPauseMs: 30,
    ...extra,
  });
  return { capture, events };
}

describe("Android emulator capture", function () {
  before(async function () {
    ({ startAndroidCapture, parseInputDevices, parseWmSize, toScreen, parseImeRegion } = await import(
      "../dist/recorder/native/android.js"
    ));
  });

  describe("parsing", function () {
    it("finds the touchscreen and its axis ranges in getevent -lp", function () {
      const devices = parseInputDevices(LP);
      assert.equal(devices.length, 4);
      assert.deepEqual(devices[2], {
        path: "/dev/input/event2",
        name: "virtio_input_multi_touch_1",
        x: { min: 0, max: 32767 },
        y: { min: 0, max: 32767 },
      });
      assert.equal(devices[0].x, undefined);
    });

    it("reads wm size, honoring an override", function () {
      assert.deepEqual(parseWmSize("Physical size: 1080x2400\n"), { width: 1080, height: 2400 });
      assert.deepEqual(parseWmSize("Physical size: 1080x2400\nOverride size: 720x1600\n"), { width: 720, height: 1600 });
    });

    it("scales touch units to pixels, swapping axes for rotation", function () {
      const axes = { x: { min: 0, max: 32767 }, y: { min: 0, max: 32767 } };
      const size = { width: 1080, height: 2400 };
      assert.deepEqual(toScreen({ x: 12985, y: 9625 }, axes, size, 0), { x: 428, y: 705 });
      assert.deepEqual(toScreen({ x: 0x3fff, y: 0x6aa9 }, axes, size, 0), { x: 540, y: 2000 });
      // Natural (428, 705) on a 1080x2400 panel, with the display turned.
      assert.deepEqual(toScreen({ x: 12985, y: 9625 }, axes, size, 1), { x: 705, y: 652 });
      assert.deepEqual(toScreen({ x: 12985, y: 9625 }, axes, size, 2), { x: 652, y: 1695 });
      assert.deepEqual(toScreen({ x: 12985, y: 9625 }, axes, size, 3), { x: 1695, y: 428 });
      // A non-zero minimum.
      assert.deepEqual(toScreen({ x: 100, y: 100 }, { x: { min: 100, max: 1099 }, y: { min: 100, max: 1099 } }, size, 0), { x: 0, y: 0 });
    });

    it("reads the keyboard's touchable region only while it shows", function () {
      assert.deepEqual(parseImeRegion(IME_SHOWN), [
        { x: 21, y: 896, width: 148, height: 690 },
        { x: 0, y: 1500, width: 1080, height: 900 },
      ]);
      assert.deepEqual(parseImeRegion(IME_SHOWN.replace("isVisible=true", "isVisible=false")), []);
      assert.deepEqual(parseImeRegion(""), []);
    });
  });

  describe("startAndroidCapture", function () {
    it("refuses a serial that isn't an emulator, before any adb call", async function () {
      const fake = fakeEmulator();
      await assert.rejects(
        start(fake, { serial: "R58M123ABC" }),
        { message: "Couldn't start recording: recording an app works on Windows, macOS, Android emulators, and iOS simulators." }
      );
      assert.deepEqual(fake.calls, []);
    });

    it("reports a missing touchscreen as an error event, and streams nothing", async function () {
      const fake = fakeEmulator({ lp: LP.split("add device 3")[0] });
      const { capture, events } = await start(fake, { device: "Pixel_8" });
      assert.deepEqual(events, [
        { event: "error", message: "Couldn't record on `Pixel_8`: Doc Detective couldn't read the emulator's touchscreen." },
      ]);
      assert.equal(fake.streams.length, 0);
      await capture.done;
    });

    it("refuses a touchscreen path that isn't a plain input device, and streams nothing", async function () {
      const fake = fakeEmulator({ lp: LP.replace("/dev/input/event2", "/dev/input/event2;reboot") });
      const { capture, events } = await start(fake);
      assert.deepEqual(events, [
        { event: "error", message: "Couldn't record on `emulator-5554`: Doc Detective couldn't read the emulator's touchscreen." },
      ]);
      assert.equal(fake.streams.length, 0);
      await capture.done;
    });

    it("names the serial when no device name is given", async function () {
      const fake = fakeEmulator({ lp: "" });
      const { events } = await start(fake);
      assert.equal(events[0].message, "Couldn't record on `emulator-5554`: Doc Detective couldn't read the emulator's touchscreen.");
    });

    it("streams the touchscreen and filters keys on the emulator, naming the serial on every call", async function () {
      const fake = fakeEmulator();
      const { capture, events } = await start(fake);
      assert.deepEqual(events, [{ event: "ready" }]);
      assert.deepEqual(fake.calls.at(-1), [
        "-s",
        "emulator-5554",
        "shell",
        "getevent -lt | grep -E '^add device|/dev/input/event2: |EV_KEY +KEY_(ENTER|KPENTER|TAB|ESC) '",
      ]);
      fake.write(TAP_428_705);
      await until(() => events.length === 2);
      await capture.stop();
      for (const call of fake.calls) assert.deepEqual(call.slice(0, 2), ["-s", "emulator-5554"]);
      assert.ok(fake.streams[0].killed);
    });

    it("streams the main display's touchscreen when getevent lists the extra displays' first", async function () {
      const fake = fakeEmulator({ lp: LP_34 });
      const { capture, events } = await start(fake);
      assert.match(fake.calls.at(-1)[3], /\|\/dev\/input\/event2: \|/);
      fake.write(TAP_428_705);
      await until(() => events.length === 2);
      assert.equal(events[1].element.text, "Network & internet");
      await capture.stop();
    });

    it("survives a tap whose handling throws, without an unhandled rejection", async function () {
      const fake = fakeEmulator();
      const rejections = [];
      const onRejection = (reason) => rejections.push(reason);
      process.on("unhandledRejection", onRejection);
      let clicks = 0;
      try {
        const { capture } = await start(fake, {
          onEvent: (e) => {
            if (e.event === "click" && ++clicks === 1) throw new Error("boom");
          },
        });
        fake.write(TAP_428_705);
        await until(() => clicks === 1);
        await new Promise((r) => setTimeout(r, 50));
        await capture.stop();
      } finally {
        process.off("unhandledRejection", onRejection);
      }
      assert.deepEqual(rejections, []);
    });

    it("turns a tap into a click on the smallest element under it", async function () {
      const fake = fakeEmulator();
      const { capture, events } = await start(fake);
      fake.write(TAP_428_705);
      await until(() => events.length === 2);
      assert.deepEqual(events[1], {
        event: "click",
        x: 428,
        y: 705,
        element: {
          role: "android.widget.TextView",
          name: null,
          text: "Network & internet",
          id: "android:id/title",
          bounds: { x: 210, y: 670, width: 436, height: 71 },
        },
      });
      await capture.stop();
    });

    it("hit-tests the screen as it was at touch-down, and flags a tree older than the last tap", async function () {
      const fake = fakeEmulator();
      let release;
      const { capture, events } = await start(fake, { pollMs: 10_000 });
      // The next refresh, after the first tap, hangs: the screen has moved on.
      fake.pageSource = () => new Promise((r) => (release = r));
      fake.write(TAP_428_705);
      await until(() => events.length === 2);
      assert.equal(events[1].stale, undefined);
      fake.write(touch([[0x1fff, 0x0e00]])); // (270, 263): the search bar title, in the old tree
      await until(() => events.length === 3);
      assert.equal(events[2].element.id, "com.android.settings:id/search_bar_title");
      assert.equal(events[2].stale, true);
      release(HOME);
      await capture.stop();
    });

    it("turns a drag into a swipe in the finger's direction, as a fraction of the screen", async function () {
      const fake = fakeEmulator();
      const { capture, events } = await start(fake);
      // (428, 1465) up to (428, 705): 760 of 2400 pixels.
      fake.write(touch([[12985, 20000], [12985, 15000], [12985, 9625]]));
      // (659, 705) left to (165, 705): 494 of 1080 pixels.
      fake.write(touch([[20000, 9625], [5000, 9625]]));
      fake.write(TAP_428_705);
      await until(() => events.length === 4);
      assert.deepEqual(events.slice(1, 3), [
        { event: "swipe", direction: "up", distance: 0.32 },
        { event: "swipe", direction: "left", distance: 0.46 },
      ]);
      assert.equal(events[3].event, "click");
      await capture.stop();
    });

    it("ignores a swipe that starts on the on-screen keyboard", async function () {
      const fake = fakeEmulator({ ime: IME_SHOWN });
      const { capture, events } = await start(fake);
      fake.write(touch([[16383, 27305], [5000, 27305]])); // from (540, 2000), on the keyboard
      fake.write(TAP_428_705);
      await until(() => events.length === 2);
      assert.equal(events[1].event, "click");
      await sleep(20);
      assert.equal(events.length, 2);
      await capture.stop();
    });

    it("reports typing that lands before the tapped field's first refresh", async function () {
      // A login page: the field is empty when tapped, and already holds the
      // typing by the time the page source after the tap comes back.
      const login = (text, focused) => `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy index="0" class="hierarchy" rotation="0" width="1080" height="2400">
  <android.widget.FrameLayout class="android.widget.FrameLayout" text="" focused="false" password="false" bounds="[0,0][1080,2400]" showing-hint="false">
    <android.widget.EditText class="android.widget.EditText" text="${text}" resource-id="username-input" focusable="true" focused="${focused}" password="false" bounds="[100,500][980,600]" showing-hint="false" input-type="1" />
  </android.widget.FrameLayout>
</hierarchy>`;
      const fake = fakeEmulator({ source: login("", false) });
      const { capture, events } = await start(fake, { pollMs: 10_000 });
      fake.source = login("kittens", true);
      fake.write(touch([[16384, 7510]])); // (540, 550): the field
      await until(() => events.length === 2);
      await sleep(20); // the refresh after the tap
      await capture.stop();
      assert.deepEqual(
        events.slice(1).map((e) => [e.event, e.element.id, e.value, e.before]),
        [
          ["click", "username-input", undefined, undefined],
          ["input", "username-input", "kittens", 0],
        ]
      );
    });

    describe("a field a tap moved focus to (ADR 01277)", function () {
      // Chrome's new tab page: a tap on the search box opens the URL bar, a
      // field the touch-down page source doesn't have.
      const page = (field) => `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy index="0" class="hierarchy" rotation="0" width="1080" height="2400">
  <android.widget.FrameLayout class="android.widget.FrameLayout" text="" focused="false" password="false" bounds="[0,0][1080,2400]" showing-hint="false">
    ${field}
  </android.widget.FrameLayout>
</hierarchy>`;
      const searchBox = page(`<android.widget.TextView class="android.widget.TextView" text="Search or type URL" resource-id="com.android.chrome:id/search_box_text" focusable="true" focused="false" password="false" bounds="[100,500][980,600]" showing-hint="false" />`);
      const urlBar = (text) =>
        page(`<android.widget.EditText class="android.widget.EditText" text="${text}" resource-id="com.android.chrome:id/url_bar" focusable="true" focused="true" password="false" bounds="[100,150][980,250]" showing-hint="false" input-type="17" />`);
      // The page source after the tap is slow, and comes back with typing in it.
      const record = async ({ keyboardTap }) => {
        const fake = fakeEmulator({ source: searchBox, ime: IME_SHOWN });
        const { capture, events } = await start(fake, { pollMs: 20 });
        await sleep(30);
        const quick = fake.pageSource;
        fake.pageSource = async () => (await sleep(80), quick());
        fake.source = urlBar("10.0.2.2:8092");
        fake.write(touch([[16384, 7510]])); // (540, 550): the search box
        await until(() => events.length === 2);
        if (keyboardTap) fake.write(touch([[16383, 27305]])); // (540, 2000): a key on the keyboard
        await sleep(250);
        fake.source = urlBar("10.0.2.2:8092/x");
        fake.pageSource = quick;
        await sleep(60);
        await capture.stop();
        return events.filter((e) => e.event === "input");
      };

      it("counts its text as typed when the keyboard was tapped before the page source showed it", async function () {
        const inputs = await record({ keyboardTap: true });
        assert.ok(inputs.length, "expected an input event");
        assert.equal(inputs[0].before, 0, "no delete keys: the URL bar was empty before the typing");
        assert.equal(inputs.at(-1).value, "10.0.2.2:8092/x");
      });

      it("keeps its first page source's text as the starting text without keyboard taps", async function () {
        const [input] = await record({ keyboardTap: false });
        assert.equal(input.before, "10.0.2.2:8092".length, "a field that opened with text keeps it");
      });
    });

    it("ignores taps on the on-screen keyboard", async function () {
      const fake = fakeEmulator({ ime: IME_SHOWN });
      const { capture, events } = await start(fake);
      fake.write(touch([[16383, 27305]])); // (540, 2000): on the keyboard
      fake.write(TAP_428_705);
      await until(() => events.length === 2);
      assert.equal(events[1].y, 705);
      assert.equal(events.length, 2);
      await capture.stop();
    });

    it("drops a tap with nothing under it", async function () {
      const fake = fakeEmulator({ source: HOME.replace(/<android\.widget\.FrameLayout[\s\S]*<\/android\.widget\.FrameLayout>/, "") });
      const { capture, events } = await start(fake);
      fake.write(TAP_428_705);
      await sleep(50);
      assert.deepEqual(events, [{ event: "ready" }]);
      await capture.stop();
    });

    it("reports typing once the field's text stops changing", async function () {
      const fake = fakeEmulator({ source: search("") });
      const { capture, events } = await start(fake);
      await sleep(20);
      fake.source = search("ne");
      await sleep(10);
      fake.source = search("net");
      await until(() => events.length === 2);
      await sleep(60);
      assert.equal(events.length, 2, "one input per pause");
      assert.deepEqual(events[1], {
        event: "input",
        value: "net",
        before: 0,
        element: {
          role: "android.widget.EditText",
          name: null,
          text: "net",
          id: "com.google.android.settings.intelligence:id/open_search_view_edit_text",
          bounds: { x: 126, y: 128, width: 954, height: 189 },
        },
      });
      await capture.stop();
    });

    it("doesn't report a field's text from before the recording, or a hint", async function () {
      const fake = fakeEmulator({ source: search("wifi") });
      const { capture, events } = await start(fake);
      await sleep(80);
      fake.source = search("");
      await until(() => events.length === 2);
      assert.equal(events[1].value, "", "cleared");
      assert.equal(events[1].element.text, "");
      // The field held `wifi` when it took focus, so replay clears four characters.
      assert.equal(events[1].before, 4);
      await capture.stop();
    });

    it("never reads a password field: no value, null text", async function () {
      const fake = fakeEmulator({ source: password("") });
      const { capture, events } = await start(fake);
      await sleep(20);
      fake.source = password("hunter22");
      await until(() => events.length === 2);
      assert.deepEqual(events[1], {
        event: "input",
        password: true,
        before: 0,
        element: {
          role: "android.widget.EditText",
          name: "Device password",
          text: null,
          id: "com.android.settings:id/password_entry",
          bounds: { x: 63, y: 575, width: 954, height: 114 },
        },
      });
      const json = JSON.stringify(events);
      assert.ok(!/2|•|hunter/.test(json.replace(/"(x|y|width|height)":\d+/g, "")), json);
      await capture.stop();
    });

    it("turns Enter, Tab, and Escape into key events on the focused element, after the pending input", async function () {
      const fake = fakeEmulator({ source: search("") });
      const { capture, events } = await start(fake, { typingPauseMs: 10_000 });
      await sleep(20);
      fake.source = search("display");
      await sleep(30);
      fake.write(key("KEY_ENTER") + key("KEY_TAB") + key("KEY_ESC") + key("KEY_KPENTER"));
      await until(() => events.length === 6);
      assert.deepEqual(
        events.slice(1).map((e) => [e.event, e.key || e.value, e.element && e.element.id]),
        [
          ["input", "display", "com.google.android.settings.intelligence:id/open_search_view_edit_text"],
          ["key", "Enter", "com.google.android.settings.intelligence:id/open_search_view_edit_text"],
          ["key", "Tab", "com.google.android.settings.intelligence:id/open_search_view_edit_text"],
          ["key", "Escape", "com.google.android.settings.intelligence:id/open_search_view_edit_text"],
          ["key", "Enter", "com.google.android.settings.intelligence:id/open_search_view_edit_text"],
        ]
      );
      await capture.stop();
    });

    it("gives a key no element when nothing has focus", async function () {
      const fake = fakeEmulator();
      const { capture, events } = await start(fake);
      fake.write(key("KEY_ESC"));
      await until(() => events.length === 2);
      assert.deepEqual(events[1], { event: "key", key: "Escape", element: null });
      await capture.stop();
    });

    it("flushes pending typing before a tap, and on stop", async function () {
      const fake = fakeEmulator({ source: search("") });
      const { capture, events } = await start(fake, { typingPauseMs: 10_000 });
      await sleep(20);
      fake.source = search("bat");
      await sleep(30);
      await capture.stop();
      assert.deepEqual(events.slice(1).map((e) => [e.event, e.value]), [["input", "bat"]]);
    });

    it("records nothing while paused, and doesn't replay the driver's typing on resume", async function () {
      const fake = fakeEmulator({ source: search("") });
      const { capture, events } = await start(fake);
      capture.pause();
      fake.write(TAP_428_705 + key("KEY_ENTER"));
      fake.source = search("typed by the driver");
      await sleep(80);
      capture.resume();
      await sleep(80);
      assert.deepEqual(events, [{ event: "ready" }]);
      fake.source = search("typed by the user");
      await until(() => events.length === 2);
      assert.equal(events[1].value, "typed by the user");
      await capture.stop();
    });

    it("resolves and reports ready only once getevent has opened the touchscreen", async function () {
      const fake = fakeEmulator({ opens: false });
      const events = [];
      let started = false;
      const starting = startAndroidCapture({
        serial: "emulator-5554",
        adb: fake.adb,
        spawn: fake.spawn,
        pageSource: () => fake.pageSource(),
        onEvent: (e) => events.push(e),
      }).then((c) => ((started = true), c));
      await until(() => fake.streams.length === 1);
      fake.write("add device 1: /dev/input/event1\n");
      await sleep(30);
      assert.equal(started, false);
      assert.deepEqual(events, []);
      fake.write("add device 3: /dev/input/event2\n");
      const capture = await starting;
      assert.deepEqual(events, [{ event: "ready" }]);
      await capture.stop();
    });

    it("reports a stream that ends before the touchscreen opens as an error", async function () {
      const fake = fakeEmulator({ opens: false });
      const events = [];
      const starting = startAndroidCapture({
        serial: "emulator-5554",
        adb: fake.adb,
        spawn: fake.spawn,
        pageSource: () => fake.pageSource(),
        onEvent: (e) => events.push(e),
      });
      await until(() => fake.streams.length === 1);
      fake.streams[0].emit("exit", 1);
      const capture = await starting;
      await capture.done;
      assert.deepEqual(events, [
        { event: "error", message: "Couldn't record on `emulator-5554`: Doc Detective couldn't read the emulator's touchscreen." },
      ]);
    });

    it("drops a tap whose position getevent hasn't reported yet, and keeps positions it has", async function () {
      // The kernel drops unchanged axis values, so a tap where the last touch
      // ended has no position lines at all, and `getevent -lp` reports 0.
      const fake = fakeEmulator();
      const { capture, events } = await start(fake);
      const samePlace = TAP_428_705.split("\n").filter((l) => !/POSITION/.test(l)).join("\n");
      fake.write(samePlace);
      await sleep(40);
      assert.deepEqual(events, [{ event: "ready" }]);
      fake.write(TAP_428_705 + samePlace);
      await until(() => events.length === 3);
      assert.deepEqual(events.slice(1).map((e) => [e.x, e.y]), [[428, 705], [428, 705]]);
      await capture.stop();
    });

    it("takes a first tap's unreported position from Android's input queue, matched by its timestamp", async function () {
      // `dumpsys input` on an API 34 emulator, after `emu event mouse` tapped
      // where the last touch ended: getevent showed no position lines.
      const fake = fakeEmulator({
        input: `  RecentQueue: length=3
    MotionEvent(deviceId=12, eventTime=149500000000, source=TOUCHSCREEN | STYLUS, displayId=0, action=DOWN, actionButton=0x00000000, flags=0x00000080, metaState=0x00000000, buttonState=0x00000000, classification=NONE, edgeFlags=0x00000000, xPrecision=30.3, yPrecision=17.1, xCursorPosition=nan, yCursorPosition=nan, pointers=[0: (270.0, 263.0)]), policyFlags=0x62000000, age=900ms
    MotionEvent(deviceId=12, eventTime=149576787000, source=TOUCHSCREEN | STYLUS, displayId=0, action=DOWN, actionButton=0x00000000, flags=0x00000080, metaState=0x00000000, buttonState=0x00000000, classification=NONE, edgeFlags=0x00000000, xPrecision=30.3, yPrecision=17.1, xCursorPosition=nan, yCursorPosition=nan, pointers=[0: (430.4, 705.9)]), policyFlags=0x62000000, age=30ms
    MotionEvent(deviceId=12, eventTime=149600705000, source=TOUCHSCREEN | STYLUS, displayId=0, action=UP, actionButton=0x00000000, flags=0x00000080, metaState=0x00000000, buttonState=0x00000000, classification=NONE, edgeFlags=0x00000000, xPrecision=30.3, yPrecision=17.1, xCursorPosition=nan, yCursorPosition=nan, pointers=[0: (430.4, 705.9)]), policyFlags=0x62000000, age=6ms
`,
      });
      const { capture, events } = await start(fake);
      fake.write(TAP_428_705.split("\n").filter((l) => !/POSITION/.test(l)).join("\n"));
      await until(() => events.length === 2);
      assert.deepEqual([events[1].x, events[1].y, events[1].element.text], [430, 706, "Network & internet"]);
      await capture.stop();
    });

    it("treats movement from an unreported start as a swipe", async function () {
      const fake = fakeEmulator({ input: "MotionEvent(deviceId=12, eventTime=1000000000, action=DOWN, pointers=[0: (428.0, 705.0)])\n" });
      const { capture, events } = await start(fake);
      // Touch-down with no position, then one movement report, then up.
      fake.write(touch([[12985, 9625]]).replace(/^(.*TRACKING_ID.*\n)/, "$1[ 1.0] /dev/input/event2: EV_SYN       SYN_REPORT           00000000\n"));
      await sleep(40);
      assert.deepEqual(events, [{ event: "ready" }]);
      await capture.stop();
    });

    it("reports the stream ending unexpectedly as an error", async function () {
      const fake = fakeEmulator();
      const { capture, events } = await start(fake);
      fake.streams[0].emit("exit", 1);
      await capture.done;
      assert.deepEqual(events.at(-1), {
        event: "error",
        message: "Couldn't record on `emulator-5554`: Doc Detective couldn't read the emulator's touchscreen.",
      });
    });
  });
});
