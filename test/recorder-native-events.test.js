// Native recorder events -> RecorderEvents -> steps (ADR 01272).
import assert from "node:assert/strict";

let createEventConverter, eventsToSteps, parsePageSource, flatten;

const ANDROID = `<?xml version="1.0" encoding="UTF-8"?><hierarchy rotation="0">
  <android.widget.FrameLayout class="android.widget.FrameLayout" bounds="[0,0][1080,2400]">
    <android.widget.LinearLayout class="android.widget.LinearLayout" bounds="[0,600][1080,800]">
      <android.widget.TextView class="android.widget.TextView" resource-id="android:id/title" text="Network &amp; internet" bounds="[180,650][700,720]"/>
    </android.widget.LinearLayout>
    <android.widget.LinearLayout class="android.widget.LinearLayout" bounds="[0,800][1080,1000]">
      <android.widget.TextView class="android.widget.TextView" resource-id="android:id/title" text="Connected devices" bounds="[180,850][700,920]"/>
    </android.widget.LinearLayout>
    <android.widget.EditText class="android.widget.EditText" resource-id="com.android.settings:id/search" text="wifi" bounds="[0,100][1080,200]"/>
  </android.widget.FrameLayout>
</hierarchy>`;

describe("native recorder events", function () {
  before(async function () {
    ({ createEventConverter } = await import("../dist/recorder/native/convert.js"));
    ({ eventsToSteps } = await import("../dist/recorder/steps.js"));
    ({ parsePageSource, flatten } = await import("../dist/recorder/inspect/tree.js"));
  });

  const el = (role, name, text, id, bounds = { x: 0, y: 0, width: 10, height: 10 }) => ({ role, name, text, id, bounds });
  // The runner's find, over the elements on a fake screen.
  const finder = (screen) => async (locator) =>
    screen
      .filter((n) =>
        locator.elementId !== undefined ? n.id === locator.elementId
        : locator.elementText !== undefined ? n.text === locator.elementText
        : locator.elementAria !== undefined ? n.name === locator.elementAria
        : false
      )
      .map((n) => ({ ...n.bounds, role: n.role }));
  const run = async (events, { screen = [], ...options } = {}) => {
    const convert = createEventConverter({ find: finder(screen), ...options });
    const out = [];
    for (const e of events) out.push(await convert(e));
    return eventsToSteps(out.filter(Boolean));
  };

  it("turns a Windows click into a click on its AutomationId", async function () {
    assert.deepEqual(await run([{ event: "click", x: 5, y: 5, element: el("Button", "Select", "Select", "103") }]), [
      { click: { elementId: "103" } },
    ]);
  });

  it("names an Android row by its text when its id repeats", async function () {
    const tree = parsePageSource(ANDROID, "android");
    const element = el("android.widget.TextView", null, "Network & internet", "android:id/title", { x: 180, y: 650, width: 520, height: 70 });
    assert.deepEqual(await run([{ event: "click", x: 400, y: 680, element }], { tree: () => tree, screen: flatten(tree) }), [
      { click: { elementText: "Network & internet" } },
    ]);
  });

  it("skips a locator whose one match isn't the element itself", async function () {
    const element = el("Button", "OK", "OK", "1", { x: 0, y: 0, width: 10, height: 10 });
    const elsewhere = el("Button", "Other", "Other", "1", { x: 50, y: 50, width: 10, height: 10 });
    assert.deepEqual(await run([{ event: "click", x: 5, y: 5, element }], { screen: [elsewhere, { ...element, id: null }] }), [
      { click: { elementAria: "OK" } },
    ]);
  });

  it("collapses input to the final value, trims a trailing CR or LF, and folds Enter in", async function () {
    const field = (text) => el("Edit", "Characters to copy :", text, "104");
    assert.deepEqual(
      await run([
        { event: "input", value: "!a", element: field("!a") },
        { event: "input", value: "!abc\r\n", element: field("!abc\r\n") },
        { event: "key", key: "Enter", element: field("!abc") },
      ]),
      [{ type: { keys: ["!abc", "$ENTER$"], elementId: "104" } }]
    );
  });

  it("never finds a field by the text typed into it", async function () {
    const element = el("Edit", null, "hello", null);
    assert.deepEqual(await run([{ event: "input", value: "hello", element }]), []);
  });

  it("types a variable for a password field, which carries no value", async function () {
    const convert = createEventConverter({ find: finder([]) });
    const event = await convert({ event: "input", password: true, element: el("android.widget.EditText", "Device password", null, "com.android.settings:id/password_entry") });
    assert.equal("value" in event && event.value, "");
    assert.equal(event.password, true);
    assert.deepEqual(event.field, { id: "com.android.settings:id/password_entry", name: "Device password" });
    assert.deepEqual(eventsToSteps([event]), [{ type: { keys: "$PASSWORD", elementId: "com.android.settings:id/password_entry" } }]);
  });

  it("clears a field that held text before the user typed", async function () {
    const field = el("android.widget.EditText", null, "wifi", "com.android.settings:id/search");
    assert.deepEqual(await run([{ event: "input", value: "wifi calling", before: 4, element: field }]), [
      {
        type: {
          keys: ["$DELETE$", "$DELETE$", "$DELETE$", "$DELETE$", "$BACKSPACE$", "$BACKSPACE$", "$BACKSPACE$", "$BACKSPACE$", "wifi calling"],
          elementId: "com.android.settings:id/search",
        },
      },
    ]);
  });

  it("clears what an earlier recorded edit left in a field", async function () {
    const field = (text) => el("Edit", "Name", text, "7");
    const steps = await run([
      { event: "input", value: "ab", element: field("ab") },
      { event: "click", x: 1, y: 1, element: el("Button", "OK", "OK", "1") },
      { event: "input", value: "abc", element: field("abc") },
    ]);
    assert.deepEqual(steps[2], { type: { keys: ["$DELETE$", "$DELETE$", "$BACKSPACE$", "$BACKSPACE$", "abc"], elementId: "7" } });
  });

  it("folds Enter into a Windows field's type step, without the line break it typed (ADR 01283)", async function () {
    const field = el("Edit", "Characters to copy :", "!abc", "104");
    assert.deepEqual(await run([{ event: "input", value: "!abc\r", element: field }, { event: "key", key: "Enter", element: field }]), [
      { type: { keys: ["!abc", "$ENTER$"], elementId: "104" } },
    ]);
  });

  it("ignores the line break Return adds to a macOS text view after the key (ADR 01283)", async function () {
    const view = el("XCUIElementTypeTextView", null, "Hello", "First Text View");
    const events = [
      { event: "input", value: "Hello", before: 0, element: view },
      { event: "key", key: "Enter", element: view },
      { event: "input", value: "Hello\n", element: view },
    ];
    assert.deepEqual(await run(events), [{ type: { keys: ["Hello", "$ENTER$"], elementId: "First Text View" } }]);
  });

  it("presses a key with no locator when no field has focus", async function () {
    assert.deepEqual(await run([{ event: "key", key: "Escape", element: null }]), [{ type: { keys: "$ESCAPE$" } }]);
  });

  it("notes a tap checked against the screen before it", async function () {
    assert.deepEqual(await run([{ event: "click", x: 5, y: 5, stale: true, element: el("Button", "OK", "OK", "1") }]), [
      { description: "Checked against the screen before this tap.", click: { elementId: "1" } },
    ]);
  });

  it("names the surface on every element step when asked", async function () {
    const surface = () => ({ app: "charmap" });
    assert.deepEqual(
      await run(
        [
          { event: "click", x: 5, y: 5, element: el("Button", "Select", "Select", "103") },
          { event: "input", value: "x", element: el("Edit", "Characters to copy :", "x", "104") },
        ],
        { surface }
      ),
      [
        { click: { elementId: "103", surface: { app: "charmap" } } },
        { type: { keys: "x", elementId: "104", surface: { app: "charmap" } } },
      ]
    );
  });

  it("turns an Android swipe into a swipe step, naming the surface when asked", async function () {
    const swipe = { event: "swipe", direction: "up", distance: 0.32 };
    assert.deepEqual(await run([swipe]), [{ swipe: { direction: "up", distance: 0.32 } }]);
    assert.deepEqual(await run([swipe], { surface: () => ({ app: "com.android.chrome" }) }), [
      { swipe: { direction: "up", distance: 0.32, surface: { app: "com.android.chrome" } } },
    ]);
  });

  it("ignores events that aren't steps", async function () {
    const convert = createEventConverter({ find: finder([]) });
    for (const event of [{ event: "ready" }, { event: "elevated", window: "Registry Editor" }, { event: "error", message: "x" }])
      assert.equal(await convert(event), null);
  });
});
