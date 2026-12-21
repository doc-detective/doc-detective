// `doc-detective inspect <url>` wiring, with a fake browser (ADR 01288).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let runRecording, buildInspectCommand;

// A runner whose page "records" one click, then reports the given events.
function fakeRunner(batches) {
  const calls = { url: [] };
  return {
    calls,
    url: async (u) => calls.url.push(u),
    execute: async (script) => {
      if (script.startsWith("return window.__ddRecorder ?")) return batches.length ? batches.shift() : [];
      return [];
    },
    getWindowHandles: async () => ["w"],
  };
}

describe("inspect command", function () {
  let dir;
  before(async function () {
    ({ runRecording } = await import("../dist/recorder/record.js"));
    ({ buildInspectCommand } = await import("../dist/recorder/command.js"));
  });
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-record-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const deps = (runner, extra = {}) => {
    const state = { cleaned: false, opts: null };
    return {
      state,
      getRunner: async (opts) => {
        state.opts = opts;
        return { runner, cleanup: async () => (state.cleaned = true) };
      },
      waitForStop: () => new Promise((r) => setTimeout(r, 50)),
      interactive: false,
      log: (m) => (state.out = (state.out || "") + m + "\n"),
      diag: (m) => (state.err = (state.err || "") + m + "\n"),
      pollMs: 5,
      ...extra,
    };
  };

  const EVENTS = [
    { type: "navigate", url: "http://a/" },
    { type: "click", locator: { elementText: "Go" } },
  ];

  it("declares `inspect <url>` with output, yes, and replay options", function () {
    const cmd = buildInspectCommand();
    assert.equal(cmd.name(), "inspect");
    assert.deepEqual(cmd.registeredArguments.map((a) => a.name()), ["url"]);
    const longs = cmd.options.map((o) => o.long);
    for (const flag of ["--output", "--replay", "--yes", "--no-editor", "--no-env-file"]) assert.ok(longs.includes(flag), flag);
    // Like every other command, it takes the global flags.
    for (const flag of ["--quiet", "--json", "--no-input"]) assert.ok(longs.includes(flag), flag);
    assert.equal(cmd.options.find((o) => o.long === "--output").defaultValue, "recording.spec.json");
  });

  it("opens headed Chrome at the URL, records until stopped, writes the spec, and cleans up", async function () {
    const runner = fakeRunner([EVENTS]);
    const d = deps(runner);
    const output = path.join(dir, "out.spec.json");
    const code = await runRecording({ url: "http://a/", output }, d);
    assert.equal(code, 0);
    assert.equal(d.state.opts.headless, false);
    assert.deepEqual(runner.calls.url, ["http://a/"]);
    assert.equal(d.state.cleaned, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [
      { goTo: "http://a/" },
      { click: { elementText: "Go" } },
    ]);
    assert.match(d.state.err, /^Recording\. Click and type in Chrome/);
    assert.equal(
      d.state.out,
      `Saved 2 steps to \`${output}\`. Run them with \`npx doc-detective run ${output}\`.\n`
    );
  });

  it("prints one JSON document with --json", async function () {
    const d = deps(fakeRunner([EVENTS]));
    const output = path.join(dir, "out.spec.json");
    await runRecording({ url: "http://a/", output, json: true }, d);
    assert.deepEqual(JSON.parse(d.state.out), { output, steps: 2, added: 2, variables: [] });
  });

  it("is marked as a preview in its help (ADR 01302)", function () {
    const text = buildInspectCommand().description();
    assert.match(text, /^\(Preview\) /);
    assert.match(text, /can change in any minor release/);
  });

  describe("password variables (ADR 01272)", function () {
    const PW = [
      { type: "navigate", url: "http://a/" },
      { type: "input", locator: { elementId: "pw" }, value: "", password: true, field: { id: "pw" } },
      { type: "input", locator: { elementId: "confirmPassword" }, value: "", password: true, field: { id: "confirmPassword" } },
    ];

    it("names the variables to set on stderr, even with --quiet, and in --json", async function () {
      const d = deps(fakeRunner([PW]));
      const output = path.join(dir, "o.json");
      assert.equal(await runRecording({ url: "http://a/", output, quiet: true, json: true }, d), 0);
      assert.deepEqual(JSON.parse(d.state.out), { output, steps: 3, added: 3, variables: ["PASSWORD", "CONFIRM_PASSWORD"] });
      assert.equal(
        d.state.err,
        "Set `PASSWORD` and `CONFIRM_PASSWORD` before you run the test. The recording kept no passwords, so their steps type those variables. Set them in your shell or in the project's `.env` file.\n"
      );
    });

    it("words the notice for one variable, and joins three", async function () {
      const { variablesNotice } = await import("../dist/recorder/steps.js");
      assert.equal(
        variablesNotice(["PASSWORD"]),
        "Set `PASSWORD` before you run the test. The recording kept no password, so its step types that variable. Set it in your shell or in the project's `.env` file."
      );
      assert.match(variablesNotice(["A", "B", "C"]), /^Set `A`, `B`, and `C` before you run the test\./);
      assert.equal(variablesNotice([]), "");
    });
  });

  describe("recording an app (ADR 01272)", function () {
    const CHARMAP = "C:\\Windows\\System32\\charmap.exe";
    const el = (role, name, text, id) => ({ role, name, text, id, bounds: { x: 0, y: 0, width: 10, height: 10 } });
    const SELECT = { event: "click", x: 5, y: 5, element: el("Button", "Select", "Select", "103") };
    const TYPED = { event: "input", value: "!abc\r", element: el("Edit", "Characters to copy :", "!abc", "104") };

    function fakeEngine({ startFails, target = { platform: "windows", handles: [11] } } = {}) {
      const calls = { start: [], opened: [], ran: [], closed: 0, targets: 0 };
      const surfaces = [];
      const engine = {
        surfaces: () => surfaces,
        start: async (s) => {
          calls.start.push(s);
          if (startFails) return { status: "FAIL", description: startFails };
          const name = { android: "settings", mac: "textedit", ios: "notes" }[target.platform] ?? "charmap";
          surfaces.push({ name, kind: "app", platform: target.platform });
          return { status: "PASS", description: "", name };
        },
        openPage: async (url) => {
          calls.opened.push(url);
          surfaces.push({ name: "chrome", kind: "browser", platform: "browser" });
          return { status: "PASS", description: "", name: "chrome" };
        },
        run: async (step) => (calls.ran.push(step), { status: "PASS", description: "" }),
        pageSource: async () => "<Window/>",
        find: async () => [],
        execute: async () => [],
        screenshot: async () => {},
        appTarget: async () => (calls.targets++, typeof target === "function" ? target(calls.targets) : target),
        close: async () => calls.closed++,
      };
      return { engine, calls };
    }
    // Emits `ready`, then the scripted events, as the helpers do.
    function fakeCapture(events = [SELECT, TYPED], { failBeforeReady, failAfter } = {}) {
      const calls = { targets: [], log: [], windows: [] };
      const startCapture = async (target, { onEvent }) => {
        calls.targets.push(target);
        if (failBeforeReady !== undefined) {
          if (failBeforeReady) onEvent({ event: "error", message: failBeforeReady });
          throw new Error(failBeforeReady || "no hooks");
        }
        onEvent({ event: "ready" });
        for (const e of events) onEvent(e);
        if (failAfter) setTimeout(() => onEvent({ event: "error", message: "Couldn't keep recording: the recorder exited with code 1." }), 5);
        return {
          pause: () => calls.log.push("pause"),
          resume: () => calls.log.push("resume"),
          setWindows: (h) => calls.windows.push(h),
          stop: async () => calls.log.push("stop"),
        };
      };
      return { startCapture, calls };
    }
    const appDeps = (engine, capture, extra = {}) =>
      deps(null, {
        createEngine: async () => engine,
        startCapture: capture.startCapture,
        hostPlatform: "win32",
        windowsPollMs: 5,
        ...extra,
      });

    it("starts the app, records it, and saves startSurface and the recorded steps", async function () {
      const { engine, calls } = fakeEngine();
      const capture = fakeCapture();
      const d = appDeps(engine, capture);
      const output = path.join(dir, "app.spec.json");
      assert.equal(await runRecording({ app: CHARMAP, output }, d), 0);
      assert.deepEqual(calls.start.map(({ timeout, ...s }) => s), [{ app: CHARMAP }]);
      assert.deepEqual(capture.calls.targets, [{ platform: "windows", handles: [11] }]);
      assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")), {
        tests: [
          {
            description: "Recorded from `charmap`",
            steps: [{ startSurface: { app: CHARMAP } }, { click: { elementId: "103" } }, { type: { keys: "!abc", elementId: "104" } }],
          },
        ],
      });
      assert.equal(d.state.err, "Recording. Use the app, then press Enter here or close the app to stop.\n");
      assert.equal(d.state.out, `Saved 3 steps to \`${output}\`. Run them with \`npx doc-detective run ${output}\`.\n`);
      assert.ok(capture.calls.log.includes("stop"));
      assert.equal(calls.closed, 1);
    });

    it("reads a Windows page source as a Windows tree, so a duplicated AutomationId falls back to the element's XPath", async function () {
      // Trimmed from Character Map's real NovaWindows page source (test/inspect-tree.test.js).
      const xml = `<Window AutomationId="" LocalizedControlType="Dialog" Name="Character Map" x="0" y="0" width="735" height="638">
<Edit AutomationId="104" LocalizedControlType="edit" Name="Characters to copy :" x="214" y="496" width="248" height="38" />
<Button AutomationId="103" LocalizedControlType="button" Name="Select" x="470" y="496" width="113" height="33" />
</Window>`;
      const { engine } = fakeEngine();
      engine.pageSource = async () => xml;
      const bounds = { x: 470, y: 496, width: 113, height: 33 };
      // `103` and `Select` match twice; only the XPath, which needs a populated tree, is unique.
      engine.find = async (locator) => (String(locator.selector || "").startsWith("/") ? [bounds] : [bounds, bounds]);
      const capture = fakeCapture([{ event: "click", x: 500, y: 510, element: { role: "Button", name: "Select", text: "Select", id: "103", bounds } }]);
      const start = capture.startCapture;
      capture.startCapture = async (target, options) => (await options.pageSource(), start(target, options));
      const d = appDeps(engine, capture);
      const output = path.join(dir, "tree.spec.json");
      assert.equal(await runRecording({ app: CHARMAP, output, yes: true }, d), 0);
      assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps[1], { click: { selector: "/*/Button[1]" } });
    });

    it("records an Android app on an emulator and gates the test to android", async function () {
      const { engine, calls } = fakeEngine({ target: { platform: "android", serial: "emulator-5554", device: "Pixel_8" } });
      const tap = { event: "click", x: 400, y: 680, element: el("android.widget.TextView", null, "Network & internet", "android:id/title") };
      const capture = fakeCapture([tap]);
      const d = appDeps(engine, capture, { hostPlatform: "linux" });
      const output = path.join(dir, "a.spec.json");
      const code = await runRecording({ app: "com.android.settings", platform: "android", device: "Pixel_8", output, yes: true }, d);
      assert.equal(code, 0);
      const surface = { app: "com.android.settings", device: { platform: "android", name: "Pixel_8" } };
      assert.deepEqual(calls.start.map(({ timeout, ...s }) => s), [surface]);
      assert.equal(capture.calls.targets[0].serial, "emulator-5554");
      assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0], {
        description: "Recorded from `settings`",
        runOn: [{ platforms: "android" }],
        steps: [{ startSurface: surface }, { click: { elementId: "android:id/title" } }],
      });
    });

    it("with a URL too, re-checks the page's locators with Chrome's driver and keeps the session's steps first", async function () {
      const { engine } = fakeEngine();
      const KEY = "element-6066-11e4-a52e-4f735466cecf";
      const batches = [[{ type: "click", locator: { elementText: "Go" }, ref: "p:1", candidates: [{ selector: "#go" }] }]];
      const chrome = {
        // `take(ref)` needs the ref, so the driver gets every argument.
        execute: async (script, ...args) => {
          if (typeof script === "string" && script.startsWith("return window.__ddRecorder ?")) return batches.shift() ?? [];
          if (typeof script === "function" && args[0] === "p:1") return { [KEY]: "e1" };
          return [];
        },
        $$: async () => [{ elementId: "e1" }],
      };
      engine.driver = (surface) => (assert.equal(surface, "chrome"), chrome);
      const d = appDeps(engine, fakeCapture([SELECT]));
      const output = path.join(dir, "both.spec.json");
      assert.equal(await runRecording({ app: CHARMAP, url: "http://a/", output, yes: true }, d), 0);
      const steps = JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps;
      // Without the Recorder window, the session's own steps are its setup, so they come first.
      assert.deepEqual(Object.keys(steps[0]), ["goTo"]);
      assert.deepEqual(Object.keys(steps[1]), ["startSurface"]);
      assert.ok(steps.some((s) => s.click?.selector === "#go" && s.click?.surface === "chrome"), JSON.stringify(steps));
    });

    describe("macOS and iOS simulators (ADR 01282)", function () {
      const TEXTEDIT = { platform: "mac", app: "com.apple.TextEdit" };
      const BOLD = { event: "click", x: 412, y: 288, element: el("XCUIElementTypeButton", "Bold", null, "boldButton") };
      const HELLO = { event: "input", value: "Hello", before: 0, element: el("XCUIElementTypeTextView", null, "Hello", "First Text View") };
      const ENTER = { event: "key", key: "Enter", element: HELLO.element };

      it("records a macOS app: no runOn, Enter folded into its type step (ADR 01285)", async function () {
        const { engine, calls } = fakeEngine({ target: TEXTEDIT });
        const capture = fakeCapture([BOLD, HELLO, ENTER]);
        const d = appDeps(engine, capture, { hostPlatform: "darwin" });
        const output = path.join(dir, "mac.spec.json");
        assert.equal(await runRecording({ app: "com.apple.TextEdit", output, yes: true }, d), 0);
        assert.deepEqual(calls.start.map(({ timeout, ...s }) => s), [{ app: "com.apple.TextEdit" }]);
        assert.deepEqual(capture.calls.targets, [TEXTEDIT]);
        assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0], {
          description: "Recorded from `textedit`",
          steps: [
            { startSurface: { app: "com.apple.TextEdit" } },
            { click: { elementId: "boldButton" } },
            { type: { keys: ["Hello", "$ENTER$"], elementId: "First Text View" } },
          ],
        });
        assert.equal(calls.targets, 1, "macOS apps aren't polled for windows");
      });

      it("stops when the macOS helper reports the app closed", async function () {
        const { engine } = fakeEngine({ target: TEXTEDIT });
        const capture = fakeCapture([BOLD, { event: "closed" }]);
        const d = appDeps(engine, capture, { hostPlatform: "darwin", waitForStop: () => new Promise(() => {}) });
        const output = path.join(dir, "closed.spec.json");
        assert.equal(await runRecording({ app: "com.apple.TextEdit", output, yes: true }, d), 0);
        assert.equal(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps.length, 2);
      });

      it("records an iOS simulator app, folds Enter into its type step, and gates the test to ios", async function () {
        const { engine, calls } = fakeEngine({ target: { platform: "ios", udid: "SIM-1", device: "iPhone 16" } });
        const tap = { event: "click", x: 40, y: 120, element: el("XCUIElementTypeTextField", "Title", "", "titleField") };
        const typed = { event: "input", value: "Groceries", before: 0, element: el("XCUIElementTypeTextField", "Title", "Groceries", "titleField") };
        const capture = fakeCapture([tap, typed, { event: "key", key: "Enter", element: typed.element }]);
        const d = appDeps(engine, capture, { hostPlatform: "darwin" });
        const output = path.join(dir, "ios.spec.json");
        const code = await runRecording({ app: "com.example.notes", platform: "ios", device: "iPhone 16", output, yes: true }, d);
        assert.equal(code, 0, d.state.err);
        const surface = { app: "com.example.notes", device: { platform: "ios", name: "iPhone 16" } };
        assert.deepEqual(calls.start.map(({ timeout, ...s }) => s), [surface]);
        assert.equal(capture.calls.targets[0].udid, "SIM-1");
        assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0], {
          description: "Recorded from `notes`",
          runOn: [{ platforms: "ios" }],
          steps: [
            { startSurface: surface },
            { click: { elementId: "titleField" } },
            { type: { keys: ["Groceries", "$ENTER$"], elementId: "titleField" } },
          ],
        });
      });

      for (const [name, target, error, message] of [
        ["Accessibility", TEXTEDIT, { code: "accessibility" }, "Couldn't record `com.apple.TextEdit`: macOS Accessibility permission isn't granted. Open System Settings → Privacy & Security → Accessibility, enable the app that runs Doc Detective, then restart it and rerun."],
        ["Input Monitoring", TEXTEDIT, { code: "input-monitoring" }, "Couldn't record `com.apple.TextEdit`: macOS Input Monitoring permission isn't granted. Open System Settings → Privacy & Security → Input Monitoring, enable the app that runs Doc Detective, then restart it and rerun."],
        ["no display", TEXTEDIT, { code: "no-display" }, "Couldn't record `com.apple.TextEdit`: recording an app needs a display, and none is available."],
        ["no Simulator window", { platform: "ios", udid: "SIM-1", device: "iPhone 16" }, { code: "no-simulator-window" }, "Couldn't record on `iPhone 16`: its Simulator window isn't open. Open it with `open -a Simulator`, then rerun."],
        ["an uncoded helper error", TEXTEDIT, {}, "Couldn't start the app recorder: Couldn't read the bundle id of `/x.app`."],
      ])
        it(`exits 2 naming the cause when the helper can't start: ${name}`, async function () {
          const { engine, calls } = fakeEngine({ target });
          const startCapture = async (_t, { onEvent }) => {
            onEvent({ event: "error", message: "Couldn't read the bundle id of `/x.app`.", ...error });
            throw new Error("gone");
          };
          const d = appDeps(engine, { startCapture }, { hostPlatform: "darwin" });
          const args = target.platform === "ios" ? { app: "com.example.notes", platform: "ios", device: "iPhone 16" } : { app: "com.apple.TextEdit" };
          assert.equal(await runRecording({ ...args, output: path.join(dir, "o.json") }, d), 2);
          assert.equal(d.state.err, message + "\n");
          assert.equal(calls.closed, 1);
        });

      for (const message of [
        "Couldn't build the macOS app recorder: it needs the Xcode command-line tools. Run `xcode-select --install`, then rerun.",
        "Couldn't record on `Manny's iPhone`: recording works on iOS simulators only.",
      ])
        it(`exits 2 with the capture's own message: ${message.slice(0, 40)}…`, async function () {
          const { engine } = fakeEngine({ target: TEXTEDIT });
          const d = appDeps(engine, { startCapture: async () => { throw new Error(message); } }, { hostPlatform: "darwin" });
          assert.equal(await runRecording({ app: "com.apple.TextEdit", output: path.join(dir, "o.json") }, d), 2);
          assert.equal(d.state.err, message + "\n");
        });
    });

    for (const [name, args, host, message] of [
      ["no URL or app", {}, "win32", "Couldn't start recording: give a URL or `--app`, or use `--stdio`."],
      ["--stdio with --yes", { url: "http://a/", stdio: true, yes: true }, "win32", "Couldn't start recording: `--stdio` can't be used with `--yes`."],
      ["--stdio with --replay", { stdio: true, replay: true }, "win32", "Couldn't start recording: `--stdio` can't be used with `--replay`."],
      ["--stdio with --no-editor", { stdio: true, editor: false }, "win32", "Couldn't start recording: `--stdio` can't be used with `--no-editor`."],
      ["--device without --app", { url: "http://a/", device: "Pixel_8" }, "win32", "Couldn't start recording: `--device` and `--platform` need `--app`."],
      ["--platform without --app", { url: "http://a/", platform: "android" }, "win32", "Couldn't start recording: `--device` and `--platform` need `--app`."],
      ["--app on Linux", { app: "gedit" }, "linux", "Couldn't start recording: recording an app works on Windows, macOS, Android emulators, and iOS simulators."],
      ["--platform ios on Windows", { app: "com.example.notes", platform: "ios", device: "iPhone 16" }, "win32", "Couldn't start recording: recording an app works on Windows, macOS, Android emulators, and iOS simulators."],
      ["--platform ios on Linux", { app: "com.example.notes", platform: "ios" }, "linux", "Couldn't start recording: recording an app works on Windows, macOS, Android emulators, and iOS simulators."],
    ])
      it(`refuses ${name} with exit 2, before starting anything`, async function () {
        let created = false;
        const d = deps(fakeRunner([]), {
          createEngine: async () => (created = true),
          hostPlatform: host,
          runStdio: async () => (created = true),
        });
        assert.equal(await runRecording({ output: path.join(dir, "o.json"), ...args }, d), 2);
        assert.equal(d.state.err, message + "\n");
        assert.equal(created, false);
        assert.equal(d.state.opts, null, "no browser");
      });

    it("exits 2 with startSurface's own message when the app can't start", async function () {
      const { engine, calls } = fakeEngine({ startFails: 'Couldn\'t launch app "nope.exe": not found.' });
      const d = appDeps(engine, fakeCapture());
      assert.equal(await runRecording({ app: "nope.exe", output: path.join(dir, "o.json") }, d), 2);
      assert.equal(d.state.err, 'Couldn\'t launch app "nope.exe": not found.\n');
      assert.equal(calls.closed, 1);
    });

    it("exits 2 with the engine's message when the app's target can't be found", async function () {
      const message = "Couldn't find the emulator for `settings`: its device session isn't registered.";
      const { engine, calls } = fakeEngine({
        target: () => {
          throw new Error(message);
        },
      });
      const capture = fakeCapture();
      const d = appDeps(engine, capture);
      assert.equal(await runRecording({ app: "com.android.settings", platform: "android", output: path.join(dir, "o.json") }, d), 2);
      assert.equal(d.state.err, message + "\n");
      assert.deepEqual(capture.calls.targets, [], "no capture");
      assert.equal(calls.closed, 1);
    });

    it("exits 2 with the Windows recorder's own message when PowerShell doesn't run", async function () {
      const { engine } = fakeEngine();
      const message = "Couldn't start the app recorder: `powershell.exe` didn't run.";
      const d = appDeps(engine, fakeCapture([], { failBeforeReady: message }));
      assert.equal(await runRecording({ app: CHARMAP, output: path.join(dir, "o.json") }, d), 2);
      assert.equal(d.state.err, message + "\n");
    });

    it("exits 2 with the Windows recorder's own error text when it can't start", async function () {
      const { engine } = fakeEngine();
      const d = appDeps(engine, fakeCapture([], { failBeforeReady: "Couldn't install the mouse hook." }));
      assert.equal(await runRecording({ app: CHARMAP, output: path.join(dir, "o.json") }, d), 2);
      assert.equal(d.state.err, "Couldn't start the app recorder: Couldn't install the mouse hook.\n");
    });

    it("exits 2 with the display message only when the Windows recorder finds no interactive desktop", async function () {
      const { engine } = fakeEngine();
      const d = appDeps(engine, fakeCapture([], { failBeforeReady: "Couldn't find an interactive desktop." }));
      assert.equal(await runRecording({ app: CHARMAP, output: path.join(dir, "o.json") }, d), 2);
      assert.equal(d.state.err, `Couldn't record \`${CHARMAP}\`: recording an app needs a display, and none is available.\n`);
    });

    it("exits 2 with the Android capture's message when the touchscreen can't be read", async function () {
      const { engine } = fakeEngine({ target: { platform: "android", serial: "emulator-5554", device: "Pixel_8" } });
      const message = "Couldn't record on `Pixel_8`: Doc Detective couldn't read the emulator's touchscreen.";
      const d = appDeps(engine, fakeCapture([], { failBeforeReady: message }));
      assert.equal(await runRecording({ app: "com.android.settings", platform: "android", output: path.join(dir, "o.json") }, d), 2);
      assert.equal(d.state.err, message + "\n");
    });

    it("keeps the steps when the recorder stops mid-recording", async function () {
      const { engine } = fakeEngine();
      const d = appDeps(engine, fakeCapture([SELECT], { failAfter: true }), { waitForStop: () => new Promise(() => {}) });
      const output = path.join(dir, "o.json");
      assert.equal(await runRecording({ app: CHARMAP, output, quiet: true }, d), 0);
      assert.equal(d.state.err, `Couldn't keep recording \`${CHARMAP}\`: the recorder stopped. The steps so far are kept.\n`);
      assert.equal(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps.length, 2);
    });

    for (const [key, token] of [["Enter", "$ENTER$"], ["Tab", "$TAB$"], ["Escape", "$ESCAPE$"]]) {
      it(`folds ${key} on a Windows app into its type step (ADR 01285)`, async function () {
        const { engine } = fakeEngine();
        const d = appDeps(engine, fakeCapture([SELECT, TYPED, { event: "key", key, element: TYPED.element }]));
        const output = path.join(dir, `${key}.spec.json`);
        assert.equal(await runRecording({ app: CHARMAP, output, quiet: true }, d), 0);
        assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps.at(-1), {
          type: { keys: ["!abc", token], elementId: "104" },
        });
      });
    }

    it("says once when a click lands in an elevated window", async function () {
      const { engine } = fakeEngine();
      const d = appDeps(engine, fakeCapture([{ event: "elevated", window: "Registry Editor" }, SELECT]));
      await runRecording({ app: CHARMAP, output: path.join(dir, "o.json"), quiet: true }, d);
      assert.equal(
        d.state.err,
        "Couldn't record clicks in `Registry Editor`: it runs as administrator and Doc Detective doesn't. Run the terminal as administrator to record it.\n"
      );
    });

    it("stops when the app's windows close, and resends changed windows to the helper", async function () {
      const { engine } = fakeEngine({ target: (n) => ({ platform: "windows", handles: n === 1 ? [11] : n === 2 ? [11, 12] : [] }) });
      const capture = fakeCapture();
      const d = appDeps(engine, capture, { waitForStop: () => new Promise(() => {}) });
      assert.equal(await runRecording({ app: CHARMAP, output: path.join(dir, "o.json") }, d), 0);
      assert.deepEqual(capture.calls.windows, [[11, 12]]);
    });

    it("keeps recording through a failed window check, and stops only when the windows close", async function () {
      const { engine, calls } = fakeEngine({
        target: (n) => {
          if (n === 2 || n === 3) throw new Error("socket hang up");
          return { platform: "windows", handles: n < 5 ? [11] : [] };
        },
      });
      const capture = fakeCapture();
      const d = appDeps(engine, capture, { waitForStop: () => new Promise(() => {}) });
      assert.equal(await runRecording({ app: CHARMAP, output: path.join(dir, "o.json") }, d), 0);
      assert.equal(calls.targets, 5);
      assert.equal(d.state.err, "Recording. Use the app, then press Enter here or close the app to stop.\n");
    });

    it("stops with a message, keeping the steps, when the windows can't be read again and again", async function () {
      const { engine } = fakeEngine({
        target: (n) => {
          if (n > 1) throw new Error("socket hang up");
          return { platform: "windows", handles: [11] };
        },
      });
      const capture = fakeCapture();
      const d = appDeps(engine, capture, { waitForStop: () => new Promise(() => {}) });
      const output = path.join(dir, "o.json");
      assert.equal(await runRecording({ app: CHARMAP, output }, d), 0);
      assert.ok(d.state.err.endsWith(`Couldn't keep recording \`${CHARMAP}\`: its windows couldn't be read. The steps so far are kept.\n`), d.state.err);
      assert.equal(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps.length, 3);
    });

    it("names the variable a password field types", async function () {
      const { engine } = fakeEngine();
      const secret = { event: "input", password: true, element: el("Edit", "Admin key", null, "104") };
      const d = appDeps(engine, fakeCapture([secret]));
      const output = path.join(dir, "o.json");
      await runRecording({ app: CHARMAP, output, json: true, quiet: true }, d);
      assert.deepEqual(JSON.parse(d.state.out).variables, ["PASSWORD"]);
      assert.match(d.state.err, /^Set `PASSWORD` before you run the test\./);
      assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps[1], { type: { keys: "$PASSWORD", elementId: "104" } });
    });

    describe("with --input (ADR 01284)", function () {
      const SPEC = { tests: [{ testId: "charmap", steps: [{ startSurface: { app: CHARMAP } }, { find: "Select" }] }] };

      it("starts the app without adding a startSurface step, runs the test, then records at the end", async function () {
        const { engine, calls } = fakeEngine();
        const capture = fakeCapture([SELECT]);
        const d = appDeps(engine, capture);
        const input = path.join(dir, "charmap.spec.json");
        fs.writeFileSync(input, JSON.stringify(SPEC));
        assert.equal(await runRecording({ app: CHARMAP, input, output: input, yes: true }, d), 0);
        assert.equal(calls.start.length, 1);
        // The test's own startSurface for the app `--app` started counts as already run.
        assert.deepEqual(calls.ran.map((s) => Object.keys(s)[0]), ["find"]);
        assert.deepEqual(capture.calls.log.slice(0, 2), ["pause", "resume"], "the capture doesn't record the test's own steps");
        assert.deepEqual(JSON.parse(fs.readFileSync(input, "utf8")), { tests: [{ ...SPEC.tests[0], steps: [...SPEC.tests[0].steps, { click: { elementId: "103" } }] }] });
        assert.match(d.state.out, /^Saved 3 steps to .*, 1 of them new\./);
      });

      it("ends with exit 1, saving nothing, when a step fails", async function () {
        const { engine } = fakeEngine();
        engine.run = async (step) => (step.find ? { status: "FAIL", description: "Couldn't find element `Select`" } : { status: "PASS", description: "" });
        const d = appDeps(engine, fakeCapture([]));
        const input = path.join(dir, "charmap.spec.json");
        fs.writeFileSync(input, JSON.stringify(SPEC));
        assert.equal(await runRecording({ app: CHARMAP, input, output: input, yes: true }, d), 1);
        assert.equal(d.state.err, "Couldn't run step 2 of `charmap`. Couldn't find element `Select`. Nothing was saved.\n");
        assert.deepEqual(JSON.parse(fs.readFileSync(input, "utf8")), SPEC);
      });

      it("runs an opening startSurface for another app", async function () {
        const { engine, calls } = fakeEngine();
        const d = appDeps(engine, fakeCapture([]));
        const input = path.join(dir, "notes.spec.json");
        const spec = { tests: [{ steps: [{ startSurface: { app: "C:\\Windows\\notepad.exe" } }, { find: "Select" }] }] };
        fs.writeFileSync(input, JSON.stringify(spec));
        assert.equal(await runRecording({ app: CHARMAP, input, output: input, yes: true }, d), 0);
        assert.deepEqual(calls.ran.map((s) => Object.keys(s)[0]), ["startSurface", "find"]);
      });

      it("hands the window the opened spec, and saves what the window saves", async function () {
        const { engine } = fakeEngine();
        const edited = { tests: [{ ...SPEC.tests[0], steps: [...SPEC.tests[0].steps, { find: "Copy" }] }] };
        const editor = { url: "http://127.0.0.1:1/?token=t", addEvents: () => {}, takePickRequest: () => false, stop: () => {}, draft: () => null, saved: Promise.resolve(edited), close: async () => {} };
        let options;
        const d = appDeps(engine, fakeCapture([]), {
          interactive: true,
          waitForStop: () => new Promise(() => {}),
          startEditor: async (o) => ((options = o), editor),
          openWindow: async () => async () => {},
        });
        const input = path.join(dir, "charmap.spec.json");
        fs.writeFileSync(input, JSON.stringify(SPEC));
        assert.equal(await runRecording({ app: CHARMAP, input, output: input }, d), 0);
        assert.deepEqual(options.opened.spec, SPEC);
        // The window's opening run counts these steps as already run.
        assert.deepEqual(options.opened.alreadyOpen, [JSON.stringify(SPEC.tests[0].steps[0])]);
        assert.deepEqual(JSON.parse(fs.readFileSync(input, "utf8")), edited, "no description or runOn added to an opened test");
      });
    });

    it("opens the Recorder window, and pauses the capture while Run and add runs a step", async function () {
      const { engine, calls } = fakeEngine();
      const capture = fakeCapture([]);
      let resolveSaved;
      const saved = new Promise((r) => (resolveSaved = r));
      let editorOptions;
      const editor = { url: "http://127.0.0.1:1/?token=t", events: [], addEvents: (e) => editor.events.push(...e), takePickRequest: () => false, stop: () => (editor.stopped = true), draft: () => null, saved, close: async () => (editor.closed = true) };
      const SAVED = { tests: [{ steps: [{ startSurface: { app: CHARMAP } }, { find: "Select" }] }] };
      const d = appDeps(engine, capture, {
        interactive: true,
        waitForStop: () => new Promise(() => {}),
        startEditor: async (options) => {
          editorOptions = options;
          setTimeout(async () => {
            const response = await options.inspect.handle({ op: "do", step: { find: "Select" } });
            assert.equal(response.ok, true);
            resolveSaved(SAVED);
          }, 10);
          return editor;
        },
        openWindow: async (url) => (calls.window = url, async () => (calls.windowClosed = true)),
      });
      const output = path.join(dir, "o.json");
      assert.equal(await runRecording({ app: CHARMAP, output }, d), 0);
      assert.equal(editorOptions.recording, true);
      assert.equal(editor.stopped, true);
      assert.equal(calls.window, editor.url);
      assert.equal(calls.windowClosed, true);
      assert.deepEqual(calls.ran, [{ find: "Select" }]);
      assert.deepEqual(capture.calls.log.slice(0, 2), ["pause", "resume"]);
      assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, SAVED.tests[0].steps);
      assert.equal(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].description, "Recorded from `charmap`");
      assert.match(d.state.err, /^Recording\. Use the app, and edit the test in the Recorder window\. Save there, or press Enter here, to finish\.\n/);
    });
  });

  it("lets an interactive user deselect steps before saving", async function () {
    const d = deps(fakeRunner([EVENTS]), {
      interactive: true,
      select: async (steps) => steps.filter((s) => !s.click),
    });
    const output = path.join(dir, "out.spec.json");
    await runRecording({ url: "http://a/", output }, d);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [{ goTo: "http://a/" }]);
  });

  it("skips the checklist with --yes", async function () {
    const d = deps(fakeRunner([EVENTS]), {
      interactive: true,
      select: async () => assert.fail("select must not run with --yes"),
    });
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json"), yes: true }, d);
  });

  it("refuses to overwrite an existing file, before opening the browser", async function () {
    const output = path.join(dir, "exists.json");
    fs.writeFileSync(output, "keep");
    const d = deps(fakeRunner([EVENTS]));
    const code = await runRecording({ url: "http://a/", output }, d);
    assert.equal(code, 2);
    assert.equal(d.state.opts, null);
    assert.equal(fs.readFileSync(output, "utf8"), "keep");
    assert.equal(
      d.state.err,
      `Couldn't save the recording: \`${output}\` already exists. Choose another file with \`--output\`.\n`
    );
  });

  it("stops when the browser window is closed", async function () {
    const runner = fakeRunner([EVENTS]);
    runner.execute = async () => {
      throw new Error("no such window");
    };
    runner.getWindowHandles = async () => {
      throw new Error("invalid session id");
    };
    const d = deps(runner, { waitForStop: () => new Promise(() => {}) });
    const code = await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
    assert.equal(code, 1, "nothing recorded, so nothing saved");
    assert.equal(d.state.cleaned, true);
    assert.match(d.state.err, /Couldn't save the recording: no steps were recorded\.\n$/);
  });

  describe("with the Recorder window (ADR 01270)", function () {
    // A Chrome with a page window and room for a second one.
    function windowRunner(batches = [EVENTS]) {
      const runner = fakeRunner(batches);
      const calls = (runner.calls = { ...runner.calls, rects: [], switched: [], picks: 0 });
      let current = "page";
      const open = new Set(["page"]);
      runner.getWindowHandle = async () => current;
      runner.getWindowHandles = async () => [...open];
      runner.createWindow = async () => (open.add("recorder"), { handle: "recorder", type: "window" });
      runner.switchToWindow = async (h) => (calls.switched.push(h), (current = h));
      runner.setWindowRect = async (x, y, w, h) => calls.rects.push([current, x, y, w, h]);
      const base = runner.execute;
      runner.execute = async (script) => {
        if (/availWidth/.test(script)) return [0, 0, 1000, 800];
        if (/__ddRecorder\.pick\(\)/.test(script)) return void calls.picks++;
        return base(script);
      };
      runner.url = async (u) => calls.url.push([current, u]);
      // WebDriver closes the current window; the tests also close one by handle.
      runner.closeWindow = async (h = current) => open.delete(h);
      runner.open = open;
      return runner;
    }
    function fakeEditor({ saved, draft = null, picks = 0 } = {}) {
      const ed = { events: [], closed: false, pickRequests: picks, notices: [] };
      return Object.assign(ed, {
        url: "http://127.0.0.1:1/?token=t",
        addEvents: (e) => ed.events.push(...e),
        notice: (text) => ed.notices.push(text),
        takePickRequest: () => (ed.pickRequests > 0 ? (ed.pickRequests--, true) : false),
        stop: () => (ed.stopped = true),
        draft: () => draft,
        saved: saved || new Promise(() => {}),
        close: async () => (ed.closed = true),
      });
    }
    const SPEC = { tests: [{ steps: [{ goTo: "http://a/" }, { find: "Edited" }] }] };

    it("opens the Recorder window beside the page and saves what the editor saves", async function () {
      const runner = windowRunner();
      const editor = fakeEditor({ saved: Promise.resolve(SPEC) });
      const d = deps(runner, {
        interactive: true,
        waitForStop: () => new Promise(() => {}),
        startEditor: async () => editor,
        select: async () => assert.fail("the checklist must not run with the editor"),
      });
      const output = path.join(dir, "out.spec.json");
      assert.equal(await runRecording({ url: "http://a/", output }, d), 0);
      assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")), SPEC);
      assert.deepEqual(runner.calls.url, [["page", "http://a/"], ["recorder", editor.url]]);
      assert.deepEqual(runner.calls.rects, [["recorder", 600, 0, 400, 800], ["page", 0, 0, 600, 800]]);
      assert.equal(runner.calls.switched.at(-1), "page");
      assert.equal(editor.closed, true);
      assert.equal(editor.stopped, true);
      assert.match(d.state.err, /^Recording\. Click and type in Chrome, and edit the test in the Recorder window\. Save there, or press Enter here, to finish\.\n/);
    });

    it("runs a step for the Recorder window on the page, without recording what it does (ADR 01283)", async function () {
      const runner = windowRunner([[EVENTS[1]]]);
      // The run's own click shows up in the page's buffer, as a real click would.
      let runClick = null;
      const execute = runner.execute;
      runner.execute = async (script) => {
        if (runClick && script.startsWith("return window.__ddRecorder ?")) return [runClick, (runClick = null)][0];
        return execute(script);
      };
      let resolveSaved;
      const editor = fakeEditor({ saved: new Promise((r) => (resolveSaved = r)) });
      const ran = [];
      let results;
      const d = deps(runner, {
        interactive: true,
        waitForStop: () => new Promise(() => {}),
        startEditor: async ({ run }) => {
          setTimeout(async () => {
            results = [await run({ click: "Run" }), await run({ click: "Fails" }), await run({ click: { button: "sideways" } })];
            resolveSaved(SPEC);
          }, 30);
          return editor;
        },
      });
      const getRunner = d.getRunner;
      d.getRunner = async (o) => ({
        ...(await getRunner(o)),
        runStep: async ({ step, driver }) => {
          assert.equal(driver, runner);
          ran.push(step);
          runClick = [{ type: "click", locator: { elementText: "Run" } }];
          return step.click === "Run" ? { status: "PASS" } : { status: "FAIL", description: "Couldn't find element `Fails`" };
        },
      });
      await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
      assert.deepEqual(ran.map((s) => s.click), ["Run", "Fails"]);
      assert.deepEqual(results[0], { ok: true });
      assert.deepEqual(results[1], { ok: false, message: "Couldn't run the step. Couldn't find element `Fails`.", reason: "Couldn't find element `Fails`." });
      assert.equal(results[2].ok, false);
      assert.match(results[2].message, /^Couldn't run the step: it isn't valid\./);
      // The run's own click isn't recorded; the user's click before it is.
      assert.deepEqual(editor.events, [EVENTS[1]]);
    });

    it("doesn't record a run's own click that reaches it after the run ends", async function () {
      const runner = windowRunner([[EVENTS[1]]]);
      // The step's click is stamped during the run, but only comes in on a later drain, as a late BiDi message does.
      let late = null;
      let lateClick = null;
      const execute = runner.execute;
      runner.execute = async (script) => {
        if (late && script.startsWith("return window.__ddRecorder ?")) return [late, (late = null)][0];
        return execute(script);
      };
      let resolveSaved;
      const editor = fakeEditor({ saved: new Promise((r) => (resolveSaved = r)) });
      const d = deps(runner, {
        interactive: true,
        waitForStop: () => new Promise(() => {}),
        startEditor: async ({ run }) => {
          setTimeout(async () => {
            assert.deepEqual(await run({ click: "Run" }), { ok: true });
            late = lateClick;
            setTimeout(() => resolveSaved(SPEC), 150);
          }, 30);
          return editor;
        },
      });
      const getRunner = d.getRunner;
      d.getRunner = async (o) => ({
        ...(await getRunner(o)),
        runStep: async () => {
          lateClick = [{ type: "click", locator: { elementText: "Run" }, at: Date.now() }];
          return { status: "PASS" };
        },
      });
      await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
      assert.equal(late, null, "the late click was drained");
      assert.deepEqual(editor.events, [EVENTS[1]]);
    });

    it("holds a step the window asks for as it loads until the runner is back on the page (ADR 01284)", async function () {
      // `--input` runs the test's opening goTo as soon as the window's page loads, which can be
      // before the runner leaves the Recorder window. Nothing may run or be read there.
      const runner = windowRunner([]);
      const drainedIn = [];
      const ranIn = [];
      const execute = runner.execute;
      runner.execute = async (script) => {
        if (script.startsWith("return window.__ddRecorder ?")) drainedIn.push(await runner.getWindowHandle());
        return execute(script);
      };
      let run;
      let resolveSaved;
      const editor = fakeEditor({ saved: new Promise((r) => (resolveSaved = r)) });
      const url = runner.url;
      runner.url = async (u) => {
        await url(u);
        if (u === editor.url) run({ goTo: "http://a/" }).then(() => resolveSaved(SPEC));
      };
      // Placing the windows takes a while, as it does in Chrome.
      const setWindowRect = runner.setWindowRect;
      runner.setWindowRect = async (...a) => (await new Promise((r) => setTimeout(r, 300)), setWindowRect(...a));
      const d = deps(runner, {
        interactive: true,
        waitForStop: () => new Promise(() => {}),
        startEditor: async (o) => ((run = o.run), editor),
      });
      const getRunner = d.getRunner;
      d.getRunner = async (o) => ({
        ...(await getRunner(o)),
        runStep: async () => (ranIn.push(await runner.getWindowHandle()), { status: "PASS" }),
      });
      await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
      assert.deepEqual(ranIn, ["page"]);
      assert.ok(drainedIn.length > 0 && drainedIn.every((h) => h === "page"), `drained in ${JSON.stringify(drainedIn)}`);
    });

    it("opens an --input spec in the window, on a blank page, and saves it back with the new steps counted (ADR 01284)", async function () {
      const spec = { specId: "shop", tests: [{ testId: "cart", steps: [{ goTo: "http://a/" }, { find: "Cart" }] }, { testId: "pay", steps: [{ find: "Pay" }] }] };
      const input = path.join(dir, "shop.spec.yaml");
      fs.writeFileSync(input, (await import("yaml")).default.stringify(spec));
      const runner = windowRunner([]);
      // The window adds one step, and edits nothing else.
      const edited = structuredClone(spec);
      edited.tests[0].steps.splice(1, 0, { click: "Add" });
      const editor = fakeEditor({ saved: Promise.resolve(edited) });
      let options;
      const d = deps(runner, {
        interactive: true,
        waitForStop: () => new Promise(() => {}),
        startEditor: async (o) => ((options = o), editor),
        selectTest: async () => assert.fail("the window asks, not the terminal"),
      });
      assert.equal(await runRecording({ input, output: input }, d), 0);
      assert.deepEqual(runner.calls.url, [["recorder", editor.url]], "no URL, so the page stays blank");
      assert.deepEqual(options.opened, { spec, format: "yaml", path: input, test: null });
      assert.deepEqual((await import("yaml")).default.parse(fs.readFileSync(input, "utf8")), edited);
      assert.equal(d.state.out, `Saved 4 steps to \`${input}\`, 1 of them new. Run them with \`npx doc-detective run ${input}\`.\n`);
    });

    it("hands recorded events to the editor and forwards its pick requests to the page", async function () {
      const runner = windowRunner();
      const editor = fakeEditor({ draft: SPEC, picks: 1 });
      const d = deps(runner, { interactive: true, startEditor: async () => editor });
      await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
      assert.deepEqual(editor.events, EVENTS);
      assert.equal(runner.calls.picks, 1);
    });

    it("hands events and picks sent over the BiDi channel to the editor", async function () {
      const runner = windowRunner();
      let handler;
      runner.scriptAddPreloadScript = async () => {};
      runner.sessionSubscribe = async () => {};
      runner.on = (_name, fn) => (handler = fn);
      const send = (event) => handler({ channel: "doc-detective-recorder", data: { type: "string", value: JSON.stringify(event) } });
      const pick = { type: "pick", element: { tag: "button", locators: [] } };
      const editor = fakeEditor({ draft: SPEC });
      const d = deps(runner, {
        interactive: true,
        startEditor: async () => editor,
        waitForStop: () =>
          new Promise((r) => {
            send(pick);
            setTimeout(r, 30);
          }),
      });
      await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
      assert.ok(editor.events.some((e) => e.type === "pick"), JSON.stringify(editor.events));
    });

    describe("tabs the page opens (ADR 01289)", function () {
      // A Chrome with BiDi: preloads, calls, and a message channel whose messages name their window.
      function bidiRunner(batches = []) {
        const runner = windowRunner(batches);
        const bidi = { preloads: [], calls: [] };
        const handlers = {};
        runner.scriptAddPreloadScript = async (p) => bidi.preloads.push(p);
        runner.scriptCallFunction = async (p) => bidi.calls.push(p);
        runner.sessionSubscribe = async () => {};
        runner.on = (name, fn) => (handlers[name] = fn);
        runner.getTitle = async () => ({ tab2: "Receipt" })[await runner.getWindowHandle()] ?? "Shop";
        // A closed window can't run scripts.
        const execute = runner.execute;
        runner.execute = async (script) => {
          if (!runner.open.has(await runner.getWindowHandle()) && !/availWidth/.test(script)) throw new Error("no such window");
          return execute(script);
        };
        bidi.send = (context, event) =>
          handlers["script.message"]({ channel: "doc-detective-recorder", source: { context }, data: { type: "string", value: JSON.stringify(event) } });
        // A new tab: `originalOpener` is the window that opened it, or null when the user did.
        bidi.created = (context, originalOpener) =>
          handlers["browsingContext.contextCreated"]?.({ context, parent: null, originalOpener, url: "about:blank" });
        // The browser reports a tab closed, before a poll finds it gone.
        bidi.destroyed = (context) => handlers["browsingContext.contextDestroyed"]?.({ context, parent: null, url: "http://a/" });
        runner.bidi = bidi;
        return runner;
      }
      const tick = () => new Promise((r) => setTimeout(r, 40));
      const clickOn = (text) => ({ type: "click", locator: { elementText: text } });

      it("follows a new tab, never the Recorder window, and says in the window where it records", async function () {
        const runner = bidiRunner();
        const editor = fakeEditor({ draft: SPEC });
        const d = deps(runner, {
          interactive: true,
          startEditor: async () => editor,
          waitForStop: async () => {
            await tick();
            runner.bidi.send("recorder", clickOn("Save"));
            runner.bidi.send("page", clickOn("Open"));
            runner.open.add("tab2");
            await tick();
            runner.bidi.send("tab2", clickOn("Print"));
            await tick();
            runner.bidi.send("page", clickOn("Back"));
            await tick();
          },
        });
        assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d), 0);
        assert.deepEqual(editor.events, [clickOn("Open"), { ...clickOn("Print"), tab: 1 }, clickOn("Back")]);
        assert.deepEqual(runner.bidi.preloads.map((p) => p.contexts), [["page"], ["tab2"]]);
        assert.deepEqual(runner.bidi.calls.map((c) => c.target.context), ["tab2"], "the tab's open page gets the capture too");
        assert.deepEqual(editor.notices, ["Recording in a new tab: Receipt.", "Recording in the first tab."]);
        assert.ok(runner.calls.switched.includes("tab2"), "the session moves to the tab the user acts in");
        assert.equal(runner.state.surfaces.windows.find((w) => w.handle === "recorder")?.internal, true);
      });

      it("after a run, records in the tab the run moved to, and never stays in the Recorder window", async function () {
        const runner = bidiRunner();
        let resolveSaved;
        const editor = fakeEditor({ saved: new Promise((r) => (resolveSaved = r)) });
        const after = [];
        const d = deps(runner, {
          interactive: true,
          waitForStop: () => new Promise(() => {}),
          startEditor: async ({ run }) => {
            setTimeout(async () => {
              assert.deepEqual(await run({ click: "Open" }), { ok: true });
              after.push(await runner.getWindowHandle());
              assert.deepEqual(await run({ click: "Odd" }), { ok: true });
              after.push(await runner.getWindowHandle());
              // A step with its own `surface` leaves the active tab unknown to the recorded steps.
              assert.deepEqual(editor.events, []);
              assert.deepEqual(await run({ click: { elementText: "Back", surface: { browser: "chrome", tab: 0 } } }), { ok: true });
              assert.deepEqual(editor.events, [{ type: "surface" }]);
              resolveSaved(SPEC);
            }, 30);
            return editor;
          },
        });
        const getRunner = d.getRunner;
        d.getRunner = async (o) => ({
          ...(await getRunner(o)),
          runStep: async ({ step }) => {
            if (step.click === "Open") runner.open.add("tab2"), await runner.switchToWindow("tab2");
            else if (step.click === "Odd") await runner.switchToWindow("recorder");
            else await runner.switchToWindow("page");
            return { status: "PASS" };
          },
        });
        await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
        assert.deepEqual(after, ["tab2", "tab2"]);
        assert.ok(runner.bidi.preloads.some((p) => p.contexts?.[0] === "tab2"), "the run's tab is followed");
      });

      it("marks the first page of a tab the user opened, and not of one the page opened", async function () {
        const runner = bidiRunner();
        const editor = fakeEditor({ draft: SPEC });
        const nav = (url) => ({ type: "navigate", url });
        const d = deps(runner, {
          interactive: true,
          startEditor: async () => editor,
          waitForStop: async () => {
            await tick();
            runner.bidi.created("tab2", null);
            runner.open.add("tab2");
            await tick();
            // Its blank page is the user's too: no step opens it on replay.
            runner.bidi.send("tab2", nav("about:blank"));
            runner.bidi.send("tab2", nav("http://b/"));
            runner.bidi.send("tab2", clickOn("Print"));
            runner.bidi.created("tab3", "page");
            runner.open.add("tab3");
            await tick();
            runner.bidi.send("tab3", nav("about:blank"));
            runner.bidi.send("tab3", nav("http://c/"));
            // A later page in the user's tab is no new tab.
            runner.bidi.send("tab2", nav("http://b/2"));
            await tick();
          },
        });
        assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d), 0);
        assert.deepEqual(editor.events, [
          { ...nav("about:blank"), tab: 1, newTab: true },
          { ...nav("http://b/"), tab: 1, newTab: true },
          { ...clickOn("Print"), tab: 1 },
          { ...nav("about:blank"), tab: 2 },
          { ...nav("http://c/"), tab: 2 },
          { ...nav("http://b/2"), tab: 1 },
        ]);
      });

      it("keeps a page-opened tab's blank page, so an address-bar visit there replays as a `goTo`", async function () {
        const runner = bidiRunner();
        const editor = fakeEditor({ draft: SPEC });
        const nav = (url, at, direct) => ({ type: "navigate", url, at, ...(direct ? { direct } : {}) });
        const d = deps(runner, {
          interactive: true,
          startEditor: async () => editor,
          waitForStop: async () => {
            await tick();
            runner.bidi.created("tab2", "page");
            runner.open.add("tab2");
            await tick();
            runner.bidi.send("tab2", nav("about:blank", 1000));
            runner.bidi.send("tab2", nav("http://c/", 5000, true));
            await tick();
          },
        });
        assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d), 0);
        const { eventsToSteps } = await import("../dist/recorder/steps.js");
        assert.deepEqual(eventsToSteps([nav("http://a/"), ...editor.events]), [
          { goTo: "http://a/" },
          { goTo: { url: "http://c/", surface: { browser: "chrome", tab: 1 } } },
        ]);
      });

      it("doesn't switch tabs while the Recorder window runs a step, then records where the user acts", async function () {
        const runner = bidiRunner();
        let resolveSaved;
        let during;
        const editor = fakeEditor({ saved: new Promise((r) => (resolveSaved = r)) });
        const d = deps(runner, {
          interactive: true,
          waitForStop: () => new Promise(() => {}),
          startEditor: async ({ run }) => {
            setTimeout(async () => {
              runner.open.add("tab2");
              await tick();
              assert.deepEqual(await run({ click: "Slow" }), { ok: true });
              runner.bidi.send("tab2", clickOn("Print"));
              await tick();
              resolveSaved(SPEC);
            }, 30);
            return editor;
          },
        });
        const getRunner = d.getRunner;
        d.getRunner = async (o) => ({
          ...(await getRunner(o)),
          runStep: async () => {
            const from = runner.calls.switched.length;
            // An event from another tab waits while the step runs, as the poll loop keeps going.
            runner.bidi.send("tab2", clickOn("During"));
            await tick();
            during = runner.calls.switched.slice(from);
            return { status: "PASS" };
          },
        });
        await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
        assert.deepEqual(during, []);
        assert.deepEqual(editor.events, [{ ...clickOn("Print"), tab: 1 }]);
        assert.equal(runner.calls.switched.at(-1), "tab2");
      });

      it("waits for a collection already under way before running a step", async function () {
        const runner = bidiRunner();
        let resolveSaved;
        const order = [];
        const editor = fakeEditor({ saved: new Promise((r) => (resolveSaved = r)) });
        const switchToWindow = runner.switchToWindow.bind(runner);
        let slow = true;
        runner.switchToWindow = async (handle) => {
          if (handle === "tab2" && slow) {
            slow = false;
            order.push("switch:start");
            await new Promise((r) => setTimeout(r, 80));
            const result = await switchToWindow(handle);
            order.push("switch:end");
            return result;
          }
          return switchToWindow(handle);
        };
        const d = deps(runner, {
          interactive: true,
          waitForStop: () => new Promise(() => {}),
          startEditor: async ({ run }) => {
            setTimeout(async () => {
              runner.open.add("tab2");
              await tick();
              // The poll loop starts checking this event in tab 2, slowly; the run starts meanwhile.
              runner.bidi.send("tab2", clickOn("Print"));
              await new Promise((r) => setTimeout(r, 20));
              assert.deepEqual(await run({ click: "Go" }), { ok: true });
              resolveSaved(SPEC);
            }, 30);
            return editor;
          },
        });
        const getRunner = d.getRunner;
        d.getRunner = async (o) => ({
          ...(await getRunner(o)),
          runStep: async () => {
            order.push("run");
            return { status: "PASS" };
          },
        });
        await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
        assert.deepEqual(order, ["switch:start", "switch:end", "run"]);
      });

      it("goes back to the first tab when the followed tab closes, and stops when the first tab closes", async function () {
        const runner = bidiRunner();
        let current;
        const d = deps(runner, {
          interactive: true,
          startEditor: async () => fakeEditor({ draft: SPEC }),
          waitForStop: () =>
            new Promise(async () => {
              await tick();
              runner.open.add("tab2");
              await tick();
              runner.bidi.send("tab2", clickOn("Print"));
              await tick();
              runner.open.delete("tab2");
              await tick();
              current = await runner.getWindowHandle();
              runner.open.add("tab3");
              runner.open.delete("page");
            }),
        });
        assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d), 0);
        assert.deepEqual(runner.calls.switched.slice(-2), ["tab2", "page"]);
        assert.equal(current, "page");
      });

      it("marks a closed tab, so a later step's `index` counts the tabs still open", async function () {
        const runner = bidiRunner();
        const editor = fakeEditor({ draft: SPEC });
        const nav = (url) => ({ type: "navigate", url });
        let closedAt;
        const d = deps(runner, {
          interactive: true,
          startEditor: async () => editor,
          waitForStop: async () => {
            await tick();
            for (const [i, tab] of ["tab2", "tab3", "tab4"].entries()) {
              runner.open.add(tab);
              await tick();
              runner.bidi.send(tab, nav(`http://a/item?id=${i}`));
              await tick();
            }
            runner.open.delete("tab2");
            closedAt = runner.calls.switched.length;
            await tick();
            runner.bidi.send("tab4", clickOn("Z"));
            await tick();
          },
        });
        assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d), 0);
        const [close, after] = editor.events.slice(-2);
        // The close carries when it was seen, so a close right after a recorded action reads as the page's.
        assert.equal(typeof close.at, "number");
        assert.deepEqual([{ ...close, at: undefined }, after], [{ type: "close", tab: 1, at: undefined }, { ...clickOn("Z"), tab: 3 }]);
        assert.ok(!runner.calls.switched.slice(closedAt).includes("tab2"), "never focuses the closed tab");
        const { eventsToSteps } = await import("../dist/recorder/steps.js");
        assert.deepEqual(eventsToSteps(editor.events).at(-1), {
          click: { elementText: "Z", surface: { browser: "chrome", tab: { url: "http://a/item", index: 2 } } },
        });
      });

      it("stamps a closed tab with when the browser closed it, not when a poll found it gone", async function () {
        const runner = bidiRunner();
        const editor = fakeEditor({ draft: SPEC });
        const d = deps(runner, {
          interactive: true,
          startEditor: async () => editor,
          waitForStop: async () => {
            await tick();
            runner.open.add("tab2");
            await tick();
            runner.bidi.send("tab2", { type: "navigate", url: "http://a/item", at: Date.now() });
            await tick();
            // The page closes its own tab; the poll finds it gone only after a slow collection.
            runner.bidi.send("tab2", { type: "closing", at: Date.now() });
            runner.bidi.destroyed("tab2");
            await new Promise((r) => setTimeout(r, 1500));
            runner.open.delete("tab2");
            await tick();
          },
        });
        assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d), 0);
        const { eventsToSteps } = await import("../dist/recorder/steps.js");
        // The page's own close: no `closeSurface`, which could close another tab with the same URL.
        assert.deepEqual(eventsToSteps([{ type: "navigate", url: "http://a/" }, ...editor.events]).filter((s) => s.closeSurface), []);
      });

      // Run and add keeps its step, whose `window.close()` closes the tab on replay too; Try it doesn't.
      for (const [name, options, closes] of [
        ["Run and add", undefined, []],
        ["Try it", { tryIt: true }, [{ closeSurface: { browser: "chrome", tab: { url: "http://a/item" } } }]],
      ])
        it(`keeps a tab's close, and its page's own close only from a kept step, when ${name} closes it`, async function () {
          const runner = bidiRunner();
          let resolveSaved;
          const editor = fakeEditor({ saved: new Promise((r) => (resolveSaved = r)) });
          const d = deps(runner, {
            interactive: true,
            waitForStop: () => new Promise(() => {}),
            startEditor: async ({ run }) => {
              setTimeout(async () => {
                runner.open.add("tab2");
                await tick();
                runner.bidi.send("tab2", { type: "navigate", url: "http://a/item", at: Date.now() });
                await tick();
                assert.deepEqual(await run({ click: "Close" }, options), { ok: true });
                await tick();
                resolveSaved(SPEC);
              }, 30);
              return editor;
            },
          });
          const getRunner = d.getRunner;
          d.getRunner = async (o) => ({
            ...(await getRunner(o)),
            runStep: async () => {
              // The step's click calls the page's `window.close()`, and the browser closes the tab.
              runner.bidi.send("tab2", { type: "closing", at: Date.now() });
              runner.bidi.destroyed("tab2");
              runner.open.delete("tab2");
              await tick();
              return { status: "PASS" };
            },
          });
          await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
          assert.ok(editor.events.some((e) => e.type === "close" && e.tab === 1), JSON.stringify(editor.events));
          const { eventsToSteps } = await import("../dist/recorder/steps.js");
          const steps = eventsToSteps([{ type: "navigate", url: "http://a/" }, ...editor.events]);
          assert.deepEqual(steps.filter((s) => s.closeSurface), closes);
        });
    });

    it("saves the editor's draft when Enter ends the recording", async function () {
      const d = deps(windowRunner(), { interactive: true, startEditor: async () => fakeEditor({ draft: SPEC }) });
      const output = path.join(dir, "o.json");
      assert.equal(await runRecording({ url: "http://a/", output }, d), 0);
      assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")), SPEC);
    });

    it("stops when the page window closes, but not the Recorder window", async function () {
      const runner = windowRunner();
      let polls = 0;
      const base = runner.execute;
      runner.execute = async (script) => {
        if (++polls === 4) runner.closeWindow("recorder");
        if (polls === 8) runner.closeWindow("page");
        if (polls >= 8 && !/availWidth/.test(script)) throw new Error("no such window");
        return base(script);
      };
      const d = deps(runner, {
        interactive: true,
        waitForStop: () => new Promise(() => {}),
        startEditor: async () => fakeEditor({ draft: SPEC }),
      });
      assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d), 0);
      assert.ok(polls >= 8);
    });

    it("falls back to the checklist when the Recorder window can't open", async function () {
      const runner = windowRunner();
      runner.createWindow = async () => {
        throw new Error("unsupported");
      };
      const editor = fakeEditor();
      let selected = false;
      const d = deps(runner, {
        interactive: true,
        startEditor: async () => editor,
        select: async (steps) => ((selected = true), steps),
      });
      assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d), 0);
      assert.equal(selected, true);
      assert.equal(editor.closed, true);
      assert.match(d.state.err, /Couldn't open the Recorder window, so review the steps here when you stop\.\n/);
    });

    it("closes the Recorder window when it can't be set up", async function () {
      const runner = windowRunner();
      const url = runner.url;
      runner.url = async (u) => {
        if (/127\.0\.0\.1/.test(u)) throw new Error("navigation failed");
        return url(u);
      };
      const d = deps(runner, { interactive: true, startEditor: async () => fakeEditor(), select: async (s) => s });
      assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d), 0);
      assert.deepEqual([...runner.open], ["page"]);
      assert.equal(runner.calls.switched.at(-1), "page");
    });

    for (const [name, args, interactive] of [
      ["--no-editor", { editor: false }, true],
      ["--yes", { yes: true }, true],
      ["no prompt", {}, false],
    ])
      it(`uses the terminal flow with ${name}`, async function () {
        const d = deps(windowRunner(), {
          interactive,
          startEditor: async () => assert.fail("the editor must not start"),
          select: async (s) => s,
        });
        assert.equal(await runRecording({ url: "http://a/", output: path.join(dir, "o.json"), ...args }, d), 0);
      });

    it("declares --no-editor", function () {
      assert.ok(buildInspectCommand().options.find((o) => o.long === "--no-editor"));
    });
  });

  describe("--stdio (ADR 01281)", function () {
    for (const [name, args] of [
      ["with no URL or app", {}],
      ["with a URL", { url: "http://a/" }],
      ["with an app it can't record from", { app: "com.apple.TextEdit" }],
      ["with an iOS app", { app: "com.example.notes", platform: "ios" }],
    ])
      it(`hands the session to the --stdio protocol ${name}`, async function () {
        let handed;
        const d = deps(fakeRunner([]), { hostPlatform: "darwin", runStdio: async (a) => ((handed = a), 0) });
        const argv = { output: path.join(dir, "o.json"), stdio: true, ...args };
        assert.equal(await runRecording(argv, d), 0);
        assert.deepEqual(handed, argv);
        assert.equal(d.state.opts, null, "no headed browser");
        assert.equal(d.state.err, undefined);
      });

    it("declares --stdio, off by default", function () {
      const option = buildInspectCommand().options.find((o) => o.long === "--stdio");
      assert.ok(option);
      assert.equal(option.defaultValue, false);
    });

    it("documents the agent protocol in `inspect --help`, with `inspect --stdio` examples", async function () {
      const { execFileSync } = await import("node:child_process");
      const out = execFileSync(process.execPath, ["bin/doc-detective.js", "inspect", "--help"], { encoding: "utf8" });
      assert.match(out, /Agent protocol \(--stdio\):/);
      assert.match(out, /doc-detective inspect https:\/\/example\.com --stdio -o example\.spec\.json/);
      assert.match(out, /doc-detective inspect --stdio\r?\n/);
      assert.doesNotMatch(out, /record --stdio|doc-detective record/);
      // ADR 01284: every run-control operation, `ready`'s tests, and an --input example.
      for (const op of ["use", "run", "step", "seek", "breakpoints", "edit", "remove"]) assert.match(out, new RegExp(`\\{"op":"${op}"`), op);
      assert.match(out, /\{"op":"run","to":\d+\}/);
      assert.match(out, /"at":\d+/);
      assert.match(out, /\{"event":"ready","tests":\[/);
      // `ready` carries run state when --app's own startSurface counts as run; [url] takes file://.
      assert.match(out, /"next":1,"results":\{"0":"pass"\}/);
      assert.match(out, /url\s+Page to start recording on: an http\(s\) or file:\/\/\s+URL\./);
      assert.match(out, /doc-detective inspect --input checkout\.spec\.json --stdio/);
      assert.match(out, /-i, --input <file>/);
      assert.match(out, /-t, --test <testId>/);
      // ADR 01289: tabs, and frames in `tree` and `query`.
      assert.match(out, /\{"op":"tabs"\}/);
      assert.match(out, /\{"op":"tab","tab":1\}/);
      assert.match(out, /"frame":"#checkout"/);
      assert.match(out, /iframes/);
    });
  });

  describe("--input and --test (ADR 01284)", function () {
    const SPEC = { tests: [{ testId: "login", steps: [{ goTo: "http://a/" }] }, { testId: "cart", steps: [{ wait: 1 }] }] };
    const write = (name, text) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, text);
      return file;
    };

    it("declares -i, --input and -t, --test", function () {
      const options = buildInspectCommand().options;
      assert.equal(options.find((o) => o.long === "--input").short, "-i");
      assert.equal(options.find((o) => o.long === "--test").short, "-t");
    });

    it("leaves --output to the --input file, and keeps an explicit --output", async function () {
      const { buildProgram } = await import("../dist/cliProgram.js");
      const { recordArgv } = await import("../dist/recorder/command.js");
      const parse = async (args) => {
        const program = buildProgram({ runTests: () => {} });
        let argv;
        program.commands.find((c) => c.name() === "inspect").action((url, _o, c) => (argv = recordArgv(url, c)));
        await program.parseAsync(["node", "x", "inspect", ...args]);
        return argv;
      };
      assert.equal((await parse(["--input", "a.spec.yaml", "--stdio"])).output, undefined);
      assert.equal((await parse(["-i", "a.spec.yaml", "-t", "cart", "-o", "b.json", "--stdio"])).output, "b.json");
      assert.equal((await parse(["-i", "a.spec.yaml", "-o", "recording.spec.json", "--stdio"])).output, "recording.spec.json");
      assert.equal((await parse(["--stdio"])).output, "recording.spec.json");
      const argv = await parse(["-i", "a.spec.yaml", "-t", "cart", "--stdio"]);
      assert.equal(argv.input, "a.spec.yaml");
      assert.equal(argv.test, "cart");
    });

    for (const [name, args, message, code] of [
      ["--test without --input", { url: "http://a/", test: "cart" }, "Couldn't start recording: `--test` needs `--input`.", 2],
      ["--test without --input over --stdio", { stdio: true, test: "cart" }, "Couldn't start recording: `--test` needs `--input`.", 2],
      ["an --input that isn't a spec file", { stdio: true, input: "doc.md" }, (d) => `Couldn't open \`${path.join(d, "doc.md")}\`: \`--input\` takes a spec file (.json, .yaml, or .yml).`, 2],
      ["a missing --input", { stdio: true, input: "gone.spec.json" }, (d) => `Couldn't open \`${path.join(d, "gone.spec.json")}\`: the file doesn't exist.`, 1],
      ["an --input that isn't JSON", { stdio: true, input: "bad.spec.json", text: "{nope" }, (d) => `Couldn't open \`${path.join(d, "bad.spec.json")}\`: it isn't valid JSON.`, 1],
      ["a --test the spec doesn't have", { url: "http://a/", input: "docs.spec.json", test: "ship" }, (d) => `Couldn't find test \`ship\` in \`${path.join(d, "docs.spec.json")}\`. Its tests are \`login\`, \`cart\`.`, 2],
      ["several tests with no --test, no TTY, and no window", { input: "docs.spec.json", yes: true }, (d) => `Couldn't choose a test: \`${path.join(d, "docs.spec.json")}\` has 2. Pick one with \`--test\`: \`login\`, \`cart\`.`, 2],
    ])
      it(`refuses ${name}, before starting anything`, async function () {
        let started = false;
        const d = deps(fakeRunner([]), { createEngine: async () => (started = true), runStdio: async () => (started = true) });
        const { text, ...rest } = args;
        if (rest.input) {
          if (text !== undefined) write(rest.input, text);
          else if (rest.input.endsWith(".spec.json") && rest.input !== "gone.spec.json") write(rest.input, JSON.stringify(SPEC));
          rest.input = path.join(dir, rest.input);
        }
        assert.equal(await runRecording({ output: path.join(dir, "o.json"), ...rest }, d), code);
        assert.equal(d.state.err, (typeof message === "function" ? message(dir) : message) + "\n");
        assert.equal(started, false);
        assert.equal(d.state.opts, null, "no browser");
      });

    describe("with an Arazzo document (ADR 01298)", function () {
      const ARAZZO = JSON.stringify({
        arazzo: "1.0.0",
        sourceDescriptions: [{ name: "api", url: "./api.json" }],
        workflows: [{ workflowId: "list", steps: [{ stepId: "all", operationId: "listUsers" }] }],
      });
      let cwd;
      beforeEach(() => {
        cwd = process.cwd();
        dir = fs.realpathSync(dir); // macOS temp folders sit behind a link.
        process.chdir(dir);
      });
      afterEach(() => process.chdir(cwd));
      const hand = async (args) => {
        let handed;
        const d = deps(fakeRunner([]), { runStdio: async (a) => ((handed = a), 0) });
        const code = await runRecording({ stdio: true, ...args }, d);
        return { code, handed, err: d.state.err };
      };

      it("saves to the command's default, or to another file, and refuses the document itself", async function () {
        const input = write("a.arazzo.json", ARAZZO);
        const plain = await hand({ input, test: "list" });
        assert.equal(plain.code, 0, plain.err);
        assert.equal(plain.handed.output, "recording.spec.json");
        assert.equal(plain.handed.opened.test, 0);
        assert.equal(plain.handed.opened.spec.openApi[0].descriptionPath, "api.json");

        const other = await hand({ input, output: path.join("out", "b.spec.json") });
        assert.equal(other.handed.output, path.join("out", "b.spec.json"));
        assert.equal(other.handed.opened.spec.openApi[0].descriptionPath, "../api.json");

        for (const stdio of [true, false]) {
          const same = await hand({ input, output: "a.arazzo.json", stdio });
          assert.equal(same.code, 2);
          assert.equal(same.err, `Couldn't save to \`${input}\`: it's the Arazzo document \`--input\` opened. Choose another file with \`--output\`.\n`);
          assert.equal(same.handed, undefined);
        }
        assert.equal(fs.readFileSync(input, "utf8"), ARAZZO);
      });

      it("never overwrites a file that exists, in the window or the terminal", async function () {
        const input = write("a.arazzo.json", ARAZZO);
        const taken = write("recording.spec.json", "keep");
        const d = deps(fakeRunner([]));
        assert.equal(await runRecording({ input, yes: true }, d), 2);
        assert.equal(d.state.err, `Couldn't save the recording: \`${taken}\` already exists. Choose another file with \`--output\`.\n`);
        assert.equal(d.state.opts, null, "no browser");
        assert.equal(fs.readFileSync(taken, "utf8"), "keep");
      });
    });

    it("hands --stdio the opened spec and the chosen test, with --input allowed", async function () {
      const input = write("docs.spec.yaml", "tests:\n  - testId: login\n    steps:\n      - goTo: http://a/\n  - testId: cart\n    steps:\n      - wait: 1\n");
      for (const [test, index] of [["cart", 1], [undefined, null]]) {
        let handed;
        const d = deps(fakeRunner([]), { runStdio: async (a) => ((handed = a), 0) });
        assert.equal(await runRecording({ output: input, stdio: true, input, ...(test ? { test } : {}) }, d), 0);
        assert.deepEqual(handed.opened, { spec: SPEC, format: "yaml", path: input, test: index });
      }
    });

    describe("in the terminal", function () {
      // A spec with fields of its own, and a second test that must be saved as read.
      const CHECKOUT = {
        specId: "shop",
        description: "Shop flows",
        tests: [
          { testId: "cart", description: "Add to cart", steps: [{ goTo: "http://a/" }, { click: "Add" }, { find: "Cart (1)" }] },
          { testId: "pay", steps: [{ find: "Pay" }] },
        ],
      };
      // A page that records `batch` only once every test step has run, as a person acting after the
      // run would: past the drain that follows the last step, which is muted.
      function afterRuns(batch, count) {
        const ran = [];
        const runner = fakeRunner([]);
        const execute = runner.execute;
        let armed = false;
        runner.execute = async (script) => {
          if (script.startsWith("return window.__ddRecorder ?") && ran.length >= count && batch) {
            if (!armed) return (armed = true), [];
            return [batch, (batch = null)][0];
          }
          return execute(script);
        };
        return { runner, ran };
      }
      const terminal = (runner, ran, extra = {}) => {
        const d = deps(runner, extra);
        const getRunner = d.getRunner;
        d.getRunner = async (o) => ({
          ...(await getRunner(o)),
          runStep: async ({ step }) =>
            (ran.push(step), step.find === "Pay" ? { status: "FAIL", description: "Couldn't find element `Pay`" } : { status: "PASS" }),
        });
        return d;
      };

      it("runs an opened spec's `openApi` step with the spec's definitions (ADR 01298)", async function () {
        write("api.json", JSON.stringify({ openapi: "3.0.3", info: { title: "api" }, paths: {} }));
        const step = { httpRequest: { openApi: { name: "api", operationId: "getUser" } } };
        const input = write("api.spec.json", JSON.stringify({ openApi: [{ name: "api", descriptionPath: "./api.json" }], tests: [{ steps: [step] }] }));
        const { runner, ran } = afterRuns([EVENTS[1]], 1);
        const d = terminal(runner, ran);
        const { getRunner } = d;
        let given;
        d.getRunner = async (o) => {
          const made = await getRunner(o);
          return { ...made, runStep: async (args) => ((given = args.options.openApiDefinitions), made.runStep(args)) };
        };
        assert.equal(await runRecording({ input, yes: true }, d), 0, d.state.err);
        assert.deepEqual(given.map((g) => [g.name, g.definition.info.title]), [["api", "api"]]);
        assert.equal(JSON.parse(fs.readFileSync(input, "utf8")).openApi[0].descriptionPath, "./api.json", "with no --output, it saves over the spec, as written");
      });

      it("opens Chrome on a blank page, runs the test to the end, then records new steps at the end", async function () {
        const input = write("checkout.spec.json", JSON.stringify(CHECKOUT));
        const { runner, ran } = afterRuns([EVENTS[1]], 3);
        const d = terminal(runner, ran);
        assert.equal(await runRecording({ input, output: input, test: "cart", yes: true }, d), 0);
        assert.equal(d.state.opts.headless, false);
        assert.deepEqual(runner.calls.url, [], "no URL, so Chrome stays on its blank page");
        assert.deepEqual(ran.map((s) => Object.keys(s)[0]), ["goTo", "click", "find"]);
        const saved = JSON.parse(fs.readFileSync(input, "utf8"));
        assert.deepEqual(saved, {
          ...CHECKOUT,
          tests: [{ ...CHECKOUT.tests[0], steps: [...CHECKOUT.tests[0].steps, { click: { elementText: "Go" } }] }, CHECKOUT.tests[1]],
        });
        assert.equal(d.state.out, `Saved 5 steps to \`${input}\`, 1 of them new. Run them with \`npx doc-detective run ${input}\`.\n`);
        assert.match(d.state.err, /^Recording\. Click and type in Chrome/);
      });

      it("records no goTo for Chrome's blank page", async function () {
        const input = write("checkout.spec.json", JSON.stringify({ tests: [CHECKOUT.tests[0]] }));
        const { runner, ran } = afterRuns([{ type: "navigate", url: "about:blank" }, EVENTS[1]], 3);
        assert.equal(await runRecording({ input, output: input, yes: true }, terminal(runner, ran)), 0);
        assert.deepEqual(JSON.parse(fs.readFileSync(input, "utf8")).tests[0].steps.slice(3), [{ click: { elementText: "Go" } }]);
      });

      it("navigates to a URL given with --input first, without adding a goTo step, and reports `added` in --json", async function () {
        const input = write("checkout.spec.json", JSON.stringify({ tests: [CHECKOUT.tests[0]] }));
        const { runner, ran } = afterRuns(EVENTS, 3);
        const d = terminal(runner, ran);
        assert.equal(await runRecording({ url: "http://a/", input, output: input, yes: true, json: true }, d), 0);
        assert.deepEqual(runner.calls.url, ["http://a/"]);
        assert.deepEqual(JSON.parse(fs.readFileSync(input, "utf8")).tests[0].steps.slice(3), [{ click: { elementText: "Go" } }]);
        assert.deepEqual(JSON.parse(d.state.out), { output: input, steps: 4, added: 1, variables: [] });
      });

      it("saves YAML back over a YAML --input, and JSON to a new --output", async function () {
        const yaml = "tests:\n  - testId: cart\n    steps:\n      - goTo: http://a/\n";
        const input = write("cart.spec.yaml", yaml);
        let { runner, ran } = afterRuns([EVENTS[1]], 1);
        assert.equal(await runRecording({ input, output: input, yes: true }, terminal(runner, ran)), 0);
        const YAML = (await import("yaml")).default;
        assert.deepEqual(YAML.parse(fs.readFileSync(input, "utf8")), { tests: [{ testId: "cart", steps: [{ goTo: "http://a/" }, { click: { elementText: "Go" } }] }] });
        const other = path.join(dir, "cart-v2.spec.json");
        ({ runner, ran } = afterRuns([], 2));
        const d = terminal(runner, ran);
        assert.equal(await runRecording({ input, output: other, yes: true }, d), 0);
        assert.deepEqual(JSON.parse(fs.readFileSync(other, "utf8")).tests[0].steps.length, 2);
        assert.equal(d.state.out, `Saved 2 steps to \`${other}\`, 0 of them new. Run them with \`npx doc-detective run ${other}\`.\n`);
      });

      it("ends with exit 1, saving nothing, when a step fails", async function () {
        const input = write("checkout.spec.json", JSON.stringify(CHECKOUT));
        const { runner, ran } = afterRuns([EVENTS[1]], 99);
        const d = terminal(runner, ran);
        assert.equal(await runRecording({ input, output: input, test: "pay", yes: true }, d), 1);
        assert.equal(d.state.err, "Couldn't run step 1 of `pay`. Couldn't find element `Pay`. Nothing was saved.\n");
        assert.equal(d.state.cleaned, true);
        assert.deepEqual(JSON.parse(fs.readFileSync(input, "utf8")), CHECKOUT);
      });

      it("asks which test in a TTY, listing each test", async function () {
        const input = write("checkout.spec.json", JSON.stringify({ ...CHECKOUT, tests: [CHECKOUT.tests[0], { steps: [{ goTo: "http://b/" }] }] }));
        const { runner, ran } = afterRuns([EVENTS[1]], 1);
        let offered;
        const d = terminal(runner, ran, { interactive: true, selectTest: async (choices) => ((offered = choices), 1) });
        assert.equal(await runRecording({ input, output: input, yes: true }, d), 0);
        assert.deepEqual(offered, [
          { index: 0, testId: "cart", label: "cart", description: "Add to cart", steps: 3 },
          { index: 1, label: "Test 2", steps: 1 },
        ]);
        assert.deepEqual(ran.map((s) => s.goTo.url), ["http://b/"]);
        assert.equal(JSON.parse(fs.readFileSync(input, "utf8")).tests[1].steps.length, 2);
      });

      it("lists only the new steps in the checklist, and keeps the file's steps", async function () {
        const input = write("checkout.spec.json", JSON.stringify(CHECKOUT));
        const { runner, ran } = afterRuns([EVENTS[1]], 3);
        let listed;
        const d = terminal(runner, ran, { interactive: true, select: async (steps) => ((listed = steps), []) });
        assert.equal(await runRecording({ input, output: input, test: "cart", editor: false }, d), 0);
        assert.deepEqual(listed, [{ click: { elementText: "Go" } }]);
        assert.deepEqual(JSON.parse(fs.readFileSync(input, "utf8")), CHECKOUT);
        assert.match(d.state.out, /^Saved 4 steps to .*, 0 of them new\./);
      });
    });
  });

  it("is registered on the CLI", async function () {
    const { execFileSync } = await import("node:child_process");
    const out = execFileSync(process.execPath, ["bin/doc-detective.js", "inspect", "--help"], { encoding: "utf8" });
    assert.match(out, /doc-detective inspect \[options\] \[url\]/);
    assert.match(out, /--replay/);
    assert.match(out, /--app <app>/);
    assert.match(out, /--device <name>/);
    assert.match(out, /--platform <platform>/);
    const { spawnSync } = await import("node:child_process");
    const bad = spawnSync(process.execPath, ["bin/doc-detective.js", "inspect", "--app", "x", "--platform", "web"], { encoding: "utf8" });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /error: option '--platform <platform>' argument 'web' is invalid\. Allowed choices are android, ios\./);
  });

  it("replays the saved spec with --replay and returns its exit code", async function () {
    let replayed;
    const d = deps(fakeRunner([EVENTS]), { replay: async (file, opts) => ((replayed = [file, opts]), 3) });
    const output = path.join(dir, "o.json");
    assert.equal(await runRecording({ url: "http://a/", output, replay: true }, d), 3);
    assert.deepEqual(replayed, [output, { json: false }]);
  });

  it("keeps the replay's output off stdout with --json", async function () {
    let opts;
    const d = deps(fakeRunner([EVENTS]), { replay: async (_file, o) => ((opts = o), 0) });
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json"), replay: true, json: true }, d);
    assert.deepEqual(opts, { json: true });
  });

  it("takes global flags written before `inspect`", async function () {
    const { buildProgram } = await import("../dist/cliProgram.js");
    const { recordArgv } = await import("../dist/recorder/command.js");
    const program = buildProgram({ runTests: () => {} });
    let argv;
    program.commands.find((c) => c.name() === "inspect").action((url, _o, c) => (argv = recordArgv(url, c)));
    await program.parseAsync(["node", "x", "--json", "--quiet", "inspect", "http://a/", "-y", "--stdio"]);
    assert.equal(argv.url, "http://a/");
    assert.equal(argv.json, true);
    assert.equal(argv.quiet, true);
    assert.equal(argv.yes, true);
    assert.equal(argv.stdio, true);
    assert.equal(argv.output, "recording.spec.json");
  });

  it("warns when a variable hides an Arazzo input's default, except with --quiet", async function () {
    // Only Windows reads `dd_hidden_input` from `DD_HIDDEN_INPUT`.
    if (process.platform !== "win32") this.skip();
    const input = path.join(dir, "w.arazzo.json");
    const inputs = { type: "object", properties: { dd_hidden_input: { type: "string", default: "demo" } } };
    fs.writeFileSync(input, JSON.stringify({ arazzo: "1.0.0", sourceDescriptions: [{ name: "a", url: "a.json" }], workflows: [{ workflowId: "w", inputs, steps: [{ stepId: "s", operationId: "x" }] }] }));
    process.env.DD_HIDDEN_INPUT = "someone";
    const stderr = async (quiet) => {
      const lines = [];
      // `--test` names no workflow, so nothing opens once the file is read.
      await runRecording({ input, test: "none", quiet }, { ...deps(fakeRunner([])), diag: (line) => lines.push(line) });
      return lines.join("\n");
    };
    try {
      assert.match(await stderr(false), /^Warning: The input `dd_hidden_input` uses the value of the environment variable `DD_HIDDEN_INPUT`/);
      assert.doesNotMatch(await stderr(true), /Warning/);
    } finally {
      delete process.env.DD_HIDDEN_INPUT;
    }
  });

  it("leaves out the Recording line with --quiet", async function () {
    const d = deps(fakeRunner([EVENTS]));
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json"), quiet: true }, d);
    assert.equal(d.state.err, undefined);
  });

  it("lets the process exit after Enter while a piped stdin stays open", async function () {
    this.timeout(20000);
    const { spawn } = await import("node:child_process");
    const url = new URL("../dist/recorder/record.js", import.meta.url).href;
    const child = spawn(process.execPath, ["--input-type=module", "-e", `const { waitForStop } = await import(${JSON.stringify(url)}); await waitForStop(new AbortController().signal);`], {
      stdio: ["pipe", "ignore", "ignore"],
    });
    setTimeout(() => child.stdin.write("\n"), 300);
    const exited = await new Promise((resolve) => {
      const timer = setTimeout(() => (child.kill(), resolve(false)), 8000);
      child.on("exit", () => (clearTimeout(timer), resolve(true)));
    });
    assert.equal(exited, true);
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    it(`stops recording on ${signal}, so cleanup runs`, async function () {
      const { waitForStop } = await import("../dist/recorder/record.js");
      const count = () => process.listenerCount("SIGINT") + process.listenerCount("SIGTERM");
      const before = count();
      const stopped = waitForStop(new AbortController().signal);
      process.emit(signal);
      await stopped;
      assert.equal(count(), before);
    });
  }

  it("won't overwrite a file created while recording", async function () {
    const output = path.join(dir, "late.json");
    const d = deps(fakeRunner([EVENTS]), {
      waitForStop: () => new Promise((r) => setTimeout(() => (fs.writeFileSync(output, "keep"), r()), 50)),
    });
    const code = await runRecording({ url: "http://a/", output }, d);
    assert.equal(code, 2);
    assert.equal(fs.readFileSync(output, "utf8"), "keep");
    assert.match(
      d.state.err,
      new RegExp(`Couldn't save the recording: \`${output.replace(/[\\.]/g, "\\$&")}\` already exists\\. Choose another file with \`--output\`\\.\\n$`)
    );
  });

  it("installs the capture in every new document before opening the URL", async function () {
    const runner = fakeRunner([EVENTS]);
    const order = [];
    runner.scriptAddPreloadScript = async ({ functionDeclaration }) => order.push(["preload", functionDeclaration]);
    const url = runner.url;
    runner.url = async (u) => (order.push(["url"]), url(u));
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, deps(runner));
    assert.deepEqual(order.map((o) => o[0]), ["preload", "url"]);
    assert.match(order[0][1], /window\.top/);
    assert.match(order[0][1], /__ddRecorder/);
  });

  // Issue: clicks in the Recorder window (same Chrome session) were recorded as steps.
  it("installs the capture only in the recorded page's window", async function () {
    const runner = fakeRunner([EVENTS]);
    runner.getWindowHandle = async () => "page-ctx";
    let params;
    runner.scriptAddPreloadScript = async (p) => (params = p);
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, deps(runner));
    assert.deepEqual(params.contexts, ["page-ctx"]);
  });

  it("skips a channel message that isn't JSON and keeps recording", async function () {
    const runner = fakeRunner([]);
    runner.getWindowHandle = async () => "page-ctx";
    let handler;
    runner.scriptAddPreloadScript = async () => {};
    runner.sessionSubscribe = async () => {};
    runner.on = (_name, fn) => (handler = fn);
    const send = (value) =>
      handler({ channel: "doc-detective-recorder", source: { context: "page-ctx" }, data: { type: "string", value } });
    const output = path.join(dir, "bad-json.json");
    const d = deps(runner, {
      waitForStop: () =>
        new Promise((r) => {
          // A page script can post on the recorder's channel; bad JSON mustn't stop the recording.
          send("{not json");
          send(JSON.stringify(EVENTS[1]));
          setTimeout(r, 30);
        }),
    });
    assert.equal(await runRecording({ url: "http://a/", output }, d), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [{ click: { elementText: "Go" } }]);
  });

  it("ignores channel events from any window but the recorded page's", async function () {
    const runner = fakeRunner([]);
    runner.getWindowHandle = async () => "page-ctx";
    let handler;
    runner.scriptAddPreloadScript = async () => {};
    runner.sessionSubscribe = async () => {};
    runner.on = (_name, fn) => (handler = fn);
    const send = (context, event) =>
      handler({ channel: "doc-detective-recorder", source: { context }, data: { type: "string", value: JSON.stringify(event) } });
    const output = path.join(dir, "o.json");
    const d = deps(runner, {
      waitForStop: () =>
        new Promise((r) => {
          send("page-ctx", EVENTS[0]);
          send("recorder-window", { type: "click", locator: { elementText: "Remove step" } });
          send("page-ctx", EVENTS[1]);
          setTimeout(r, 30);
        }),
    });
    assert.equal(await runRecording({ url: "http://a/", output }, d), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [
      { goTo: "http://a/" },
      { click: { elementText: "Go" } },
    ]);
  });

  it("records events the page sends over the BiDi channel", async function () {
    const runner = fakeRunner([]);
    let handler;
    runner.scriptAddPreloadScript = async () => {};
    runner.sessionSubscribe = async () => {};
    runner.on = (_name, fn) => (handler = fn);
    const send = (event) => handler({ channel: "doc-detective-recorder", data: { type: "string", value: JSON.stringify(event) } });
    const output = path.join(dir, "o.json");
    const d = deps(runner, {
      waitForStop: () =>
        new Promise((r) => {
          send(EVENTS[0]);
          send(EVENTS[1]);
          setTimeout(r, 30);
        }),
    });
    assert.equal(await runRecording({ url: "http://a/", output }, d), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [
      { goTo: "http://a/" },
      { click: { elementText: "Go" } },
    ]);
  });

  it("retries the last collection, then saves and says steps may be missing", async function () {
    const runner = fakeRunner([EVENTS]);
    let stopped = false;
    let tries = 0;
    const execute = runner.execute;
    runner.execute = async (script) => {
      if (stopped) {
        tries++;
        throw new Error("page is navigating");
      }
      return execute(script);
    };
    const output = path.join(dir, "o.json");
    const d = deps(runner, { waitForStop: () => new Promise((r) => setTimeout(() => ((stopped = true), r()), 50)) });
    assert.equal(await runRecording({ url: "http://a/", output, quiet: true }, d), 0);
    assert.ok(tries > 1, `tries: ${tries}`);
    assert.equal(
      d.state.err,
      "Couldn't collect the last steps: the page didn't answer. The saved test may be missing them.\n"
    );
    assert.ok(fs.existsSync(output));
  });

  // A runner whose page sends events over the channel; `send` delivers one.
  function channelRunner() {
    const runner = fakeRunner([]);
    let handler;
    runner.scriptAddPreloadScript = async () => {};
    runner.sessionSubscribe = async () => {};
    runner.on = (_name, fn) => (handler = fn);
    runner.send = (event) =>
      handler({ channel: "doc-detective-recorder", data: { type: "string", value: JSON.stringify(event) } });
    return runner;
  }

  it("keeps sent events when the page's drain fails, with no warning after a later success", async function () {
    const runner = channelRunner();
    let stopped = false;
    let failures = 0;
    const execute = runner.execute;
    // The first drain after Stop fails; the retry succeeds.
    runner.execute = async (script) => {
      if (stopped && failures++ === 0) throw new Error("page is navigating");
      return execute(script);
    };
    const output = path.join(dir, "o.json");
    const d = deps(runner, {
      waitForStop: () =>
        new Promise((r) =>
          setTimeout(() => {
            runner.send(EVENTS[0]);
            runner.send(EVENTS[1]);
            stopped = true;
            r();
          }, 30)
        ),
    });
    assert.equal(await runRecording({ url: "http://a/", output, quiet: true }, d), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [
      { goTo: "http://a/" },
      { click: { elementText: "Go" } },
    ]);
    assert.equal(d.state.err, undefined);
  });

  const NO_CHANNEL =
    "Couldn't open the event channel to Chrome, so a form that submits to another site may lose its last click.";

  it("warns once when the event channel can't be opened", async function () {
    const d = deps(fakeRunner([EVENTS]));
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
    assert.equal(d.state.err.split(NO_CHANNEL).length - 1, 1, d.state.err);
  });

  it("doesn't warn about the channel when it opens", async function () {
    const runner = channelRunner();
    runner.url = async () => runner.send(EVENTS[0]);
    const d = deps(runner);
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
    assert.ok(!d.state.err.includes(NO_CHANNEL), d.state.err);
  });

  it("checks the locators of events that arrive during the last collection", async function () {
    const runner = channelRunner();
    let stopped = false;
    const taken = [];
    runner.execute = async (script, arg) => {
      if (typeof script === "function") return taken.push(arg), null; // take(ref)
      // An event arrives while the last drain runs.
      if (stopped && script.startsWith("return window.__ddRecorder ?"))
        runner.send({ type: "click", locator: { elementText: "Late" }, ref: "p:9", candidates: [{ elementText: "Late" }] });
      return [];
    };
    runner.url = async () => runner.send(EVENTS[0]);
    const d = deps(runner, { waitForStop: () => new Promise((r) => setTimeout(() => ((stopped = true), r()), 30)) });
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json"), quiet: true }, d);
    assert.deepEqual(taken, ["p:9"]);
  });

  it("keeps an event that arrives while the last events' locators are checked", async function () {
    const runner = channelRunner();
    let stopped = false;
    runner.execute = async (script, arg) => {
      if (typeof script === "function") {
        // take(ref) for the late event: another event arrives meanwhile.
        if (arg === "p:9") runner.send({ type: "click", locator: { elementText: "Later" } });
        return null;
      }
      if (stopped && script.startsWith("return window.__ddRecorder ?"))
        runner.send({ type: "click", locator: { elementText: "Late" }, ref: "p:9", candidates: [{ elementText: "Late" }] });
      return [];
    };
    runner.url = async () => runner.send(EVENTS[0]);
    const output = path.join(dir, "o.json");
    const d = deps(runner, { waitForStop: () => new Promise((r) => setTimeout(() => ((stopped = true), r()), 30)) });
    await runRecording({ url: "http://a/", output, quiet: true }, d);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps.slice(-2), [
      { click: { elementText: "Late" } },
      { click: { elementText: "Later" } },
    ]);
  });

  it("saves events still arriving after five rounds of checks, and says they're unchecked", async function () {
    const runner = channelRunner();
    let stopped = false;
    let n = 0;
    const event = () => ({ type: "click", locator: { elementText: `E${n}` }, ref: `p:${n++}`, candidates: [] });
    runner.execute = async (script) => {
      // Every locator check sees one more event arrive.
      if (typeof script === "function") return runner.send(event()), null;
      if (stopped && script.startsWith("return window.__ddRecorder ?")) runner.send(event());
      return [];
    };
    runner.url = async () => runner.send(EVENTS[0]);
    const output = path.join(dir, "o.json");
    const d = deps(runner, { waitForStop: () => new Promise((r) => setTimeout(() => ((stopped = true), r()), 30)) });
    await runRecording({ url: "http://a/", output }, d);
    const steps = JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps;
    assert.deepEqual(steps.at(-1), { click: { elementText: `E${n - 1}` } });
    assert.match(
      d.state.err,
      /Couldn't check the locators of the last 1 step: the page kept sending events\. Check it before you run the test\.\n/
    );
  });

  it("warns that the last steps may be missing when Chrome closes", async function () {
    const runner = fakeRunner([EVENTS]);
    let closed = false;
    const execute = runner.execute;
    runner.execute = async (script) => {
      if (closed) throw new Error("no such window");
      const result = await execute(script);
      closed = true; // Chrome closes after the first poll.
      return result;
    };
    runner.getWindowHandles = async () => (closed ? [] : ["w"]);
    const output = path.join(dir, "o.json");
    const d = deps(runner, { waitForStop: () => new Promise(() => {}) });
    assert.equal(await runRecording({ url: "http://a/", output, quiet: true }, d), 0);
    assert.equal(
      d.state.err,
      "Couldn't collect the last steps: the page didn't answer. The saved test may be missing them.\n"
    );
    assert.ok(fs.existsSync(output));
  });

  it("still records where the session can't preload scripts", async function () {
    const runner = fakeRunner([EVENTS]);
    runner.scriptAddPreloadScript = async () => {
      throw new Error("unknown command");
    };
    const output = path.join(dir, "o.json");
    assert.equal(await runRecording({ url: "http://a/", output }, deps(runner)), 0);
  });
});
