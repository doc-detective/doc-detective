// Native recorder events -> RecorderEvents -> steps (ADR 01272).
import assert from "node:assert/strict";

let createEventConverter, eventsToSteps, parsePageSource;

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
    ({ parsePageSource } = await import("../dist/recorder/inspect/tree.js"));
  });

  const el = (role, name, text, id, bounds = { x: 0, y: 0, width: 10, height: 10 }) => ({ role, name, text, id, bounds });
  const run = (events, options = {}) => {
    const convert = createEventConverter({ tree: () => [], ...options });
    return eventsToSteps(events.map(convert).filter(Boolean));
  };

  it("turns a Windows click into a click on its AutomationId", function () {
    assert.deepEqual(run([{ event: "click", x: 5, y: 5, element: el("Button", "Select", "Select", "103") }]), [
      { click: { elementId: "103" } },
    ]);
  });

  it("names an Android row by its text when its id repeats", function () {
    const tree = parsePageSource(ANDROID, "android");
    const element = el("android.widget.TextView", null, "Network & internet", "android:id/title", { x: 180, y: 650, width: 520, height: 70 });
    assert.deepEqual(run([{ event: "click", x: 400, y: 680, element }], { tree: () => tree }), [
      { click: { elementText: "Network & internet" } },
    ]);
  });

  it("collapses input to the final value, trims a trailing CR or LF, and folds Enter in", function () {
    const field = (text) => el("Edit", "Characters to copy :", text, "104");
    assert.deepEqual(
      run([
        { event: "input", value: "!a", element: field("!a") },
        { event: "input", value: "!abc\r\n", element: field("!abc\r\n") },
        { event: "key", key: "Enter", element: field("!abc") },
      ]),
      [{ type: { keys: ["!abc", "$ENTER$"], elementId: "104" } }]
    );
  });

  it("never finds a field by the text typed into it", function () {
    const element = el("Edit", null, "hello", null);
    assert.deepEqual(run([{ event: "input", value: "hello", element }]), []);
  });

  it("types a variable for a password field, which carries no value", function () {
    const convert = createEventConverter({ tree: () => [] });
    const event = convert({ event: "input", password: true, element: el("android.widget.EditText", "Device password", null, "com.android.settings:id/password_entry") });
    assert.equal("value" in event && event.value, "");
    assert.equal(event.password, true);
    assert.deepEqual(event.field, { id: "com.android.settings:id/password_entry", name: "Device password" });
    assert.deepEqual(eventsToSteps([event]), [{ type: { keys: "$PASSWORD", elementId: "com.android.settings:id/password_entry" } }]);
  });

  it("clears a field that held text before the user typed", function () {
    const field = el("android.widget.EditText", null, "wifi", "com.android.settings:id/search");
    assert.deepEqual(run([{ event: "input", value: "wifi calling", before: 4, element: field }]), [
      {
        type: {
          keys: ["$DELETE$", "$DELETE$", "$DELETE$", "$DELETE$", "$BACKSPACE$", "$BACKSPACE$", "$BACKSPACE$", "$BACKSPACE$", "wifi calling"],
          elementId: "com.android.settings:id/search",
        },
      },
    ]);
  });

  it("clears what an earlier recorded edit left in a field", function () {
    const field = (text) => el("Edit", "Name", text, "7");
    const steps = run([
      { event: "input", value: "ab", element: field("ab") },
      { event: "click", x: 1, y: 1, element: el("Button", "OK", "OK", "1") },
      { event: "input", value: "abc", element: field("abc") },
    ]);
    assert.deepEqual(steps[2], { type: { keys: ["$DELETE$", "$DELETE$", "$BACKSPACE$", "$BACKSPACE$", "abc"], elementId: "7" } });
  });

  it("presses a key with no locator when no field has focus", function () {
    assert.deepEqual(run([{ event: "key", key: "Escape", element: null }]), [{ type: { keys: "$ESCAPE$" } }]);
  });

  it("notes a tap checked against the screen before it", function () {
    assert.deepEqual(run([{ event: "click", x: 5, y: 5, stale: true, element: el("Button", "OK", "OK", "1") }]), [
      { description: "Checked against the screen before this tap.", click: { elementId: "1" } },
    ]);
  });

  it("names the surface on every element step when asked", function () {
    const surface = () => ({ app: "charmap" });
    assert.deepEqual(
      run(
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

  it("ignores events that aren't steps", function () {
    const convert = createEventConverter({ tree: () => [] });
    for (const event of [{ event: "ready" }, { event: "elevated", window: "Registry Editor" }, { event: "error", message: "x" }])
      assert.equal(convert(event), null);
  });
});
