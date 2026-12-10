// The inspector's element tree for app surfaces (ADR 01271).
import assert from "node:assert/strict";

let parsePageSource, hitTest, findRef, flatten, appLocators;

// appium-novawindows-driver: the tag is the ControlType, bounds are x/y/width/height.
const WINDOWS = `<?xml version="1.0" encoding="utf-8"?>
<Window AutomationId="" ClassName="Notepad" LocalizedControlType="window" Name="Untitled - Notepad" x="0" y="0" width="800" height="600">
  <Edit AutomationId="15" ClassName="Edit" LocalizedControlType="edit" Name="Text Editor" x="0" y="50" width="800" height="500" />
  <Button AutomationId="saveButton" ClassName="Button" Name="Save" x="640" y="412" width="96" height="32" />
  <Button AutomationId="" ClassName="Button" Name="Save" x="10" y="560" width="96" height="32" />
</Window>`;

// appium-mac2-driver: elementType is a number, so the tag carries the role.
const MAC = `<?xml version="1.0" encoding="UTF-8"?>
<XCUIElementTypeApplication elementType="2" identifier="" title="TextEdit" label="" value="" x="0" y="0" width="1440" height="900">
  <XCUIElementTypeWindow elementType="4" identifier="TextEdit.window" title="Untitled" label="" value="" x="100" y="100" width="600" height="400">
    <XCUIElementTypeTextView elementType="49" identifier="First Text View" title="" label="" value="Hello" x="100" y="150" width="600" height="350" />
  </XCUIElementTypeWindow>
</XCUIElementTypeApplication>`;

const ANDROID = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy index="0" class="hierarchy" rotation="0" width="1080" height="2400">
  <android.widget.FrameLayout index="0" class="android.widget.FrameLayout" text="" resource-id="" content-desc="" bounds="[0,0][1080,2400]">
    <android.widget.Button index="0" class="android.widget.Button" text="Sign in" resource-id="com.example:id/signin" content-desc="Sign in button" bounds="[40,1000][1040,1120]" />
  </android.widget.FrameLayout>
</hierarchy>`;

const IOS = `<?xml version="1.0" encoding="UTF-8"?>
<AppiumAUT>
  <XCUIElementTypeApplication type="XCUIElementTypeApplication" name="Notes" label="Notes" enabled="true" visible="true" x="0" y="0" width="390" height="844">
    <XCUIElementTypeTextField type="XCUIElementTypeTextField" name="titleField" label="Title" value="Groceries" enabled="true" visible="true" x="16" y="100" width="358" height="44" />
  </XCUIElementTypeApplication>
</AppiumAUT>`;

describe("inspector element tree", function () {
  before(async function () {
    ({ parsePageSource, hitTest, findRef, flatten, appLocators } = await import("../dist/recorder/inspect/tree.js"));
  });

  it("maps Windows UIA page source, refs in document order", function () {
    const nodes = parsePageSource(WINDOWS, "windows");
    // The document root (the app's window) holds the top-level nodes.
    assert.deepEqual(nodes.map((n) => n.ref), ["e1", "e2", "e3"]);
    assert.deepEqual(nodes[1], {
      ref: "e2",
      role: "Button",
      name: "Save",
      text: "Save",
      id: "saveButton",
      testId: null,
      bounds: { x: 640, y: 412, width: 96, height: 32 },
      children: [],
    });
    assert.equal(nodes[2].id, null);
  });

  it("reads Windows BoundingRectangle and Value.Value when present", function () {
    const [n] = parsePageSource(
      `<Window><Edit Name="Search" Value.Value="cats" AutomationId="q" BoundingRectangle="1,2,30,40" /></Window>`,
      "windows"
    );
    assert.equal(n.name, "Search");
    assert.equal(n.text, "cats");
    assert.deepEqual(n.bounds, { x: 1, y: 2, width: 30, height: 40 });
  });

  it("maps macOS Mac2 page source", function () {
    const [win] = parsePageSource(MAC, "mac");
    assert.equal(win.role, "XCUIElementTypeWindow");
    assert.equal(win.name, "Untitled");
    assert.equal(win.id, "TextEdit.window");
    const [view] = win.children;
    assert.equal(view.ref, "e2");
    assert.equal(view.text, "Hello");
    assert.equal(view.name, null);
    assert.deepEqual(view.bounds, { x: 100, y: 150, width: 600, height: 350 });
  });

  it("maps Android UiAutomator2 page source", function () {
    const [frame] = parsePageSource(ANDROID, "android");
    const button = frame.children[0];
    assert.deepEqual(
      { role: button.role, name: button.name, text: button.text, id: button.id, bounds: button.bounds },
      {
        role: "android.widget.Button",
        name: "Sign in button",
        text: "Sign in",
        id: "com.example:id/signin",
        bounds: { x: 40, y: 1000, width: 1000, height: 120 },
      }
    );
    assert.equal(frame.name, null);
    assert.equal(frame.text, null);
  });

  it("maps iOS XCUITest page source", function () {
    const [app] = parsePageSource(IOS, "ios");
    const field = app.children[0];
    assert.deepEqual(
      { role: field.role, name: field.name, text: field.text, id: field.id },
      { role: "XCUIElementTypeTextField", name: "Title", text: "Groceries", id: "titleField" }
    );
  });

  it("flattens, finds refs, and hit-tests the smallest containing node", function () {
    const nodes = parsePageSource(ANDROID, "android");
    assert.deepEqual(flatten(nodes).map((n) => n.ref), ["e1", "e2"]);
    assert.equal(findRef(nodes, "e2").role, "android.widget.Button");
    assert.equal(findRef(nodes, "e9"), null);
    assert.equal(hitTest(nodes, 50, 1050).ref, "e2");
    assert.equal(hitTest(nodes, 5, 5).ref, "e1");
    assert.equal(hitTest(nodes, 5000, 5), null);
  });

  it("lists app locators with match counts and an XPath", function () {
    const nodes = parsePageSource(WINDOWS, "windows");
    const save = findRef(nodes, "e2");
    assert.deepEqual(appLocators(save, nodes), [
      { kind: "elementId", locator: { elementId: "saveButton" }, matches: 1 },
      { kind: "elementAria", locator: { elementAria: "Save" }, matches: 2 },
      { kind: "elementText", locator: { elementText: "Save" }, matches: 2 },
      { kind: "accessibilityId", locator: { selector: "~saveButton" }, matches: 1 },
      { kind: "xpath", locator: { selector: "/*/Button[1]" }, matches: 1 },
    ]);
    const other = findRef(nodes, "e3");
    assert.deepEqual(
      appLocators(other, nodes).map((l) => l.kind),
      ["elementAria", "elementText", "xpath"]
    );
    assert.equal(appLocators(other, nodes).at(-1).locator.selector, "/*/Button[2]");
  });

  it("uses content-desc for the Android accessibility id", function () {
    const nodes = parsePageSource(ANDROID, "android");
    const button = findRef(nodes, "e2");
    const byKind = Object.fromEntries(appLocators(button, nodes).map((l) => [l.kind, l.locator]));
    assert.deepEqual(byKind.accessibilityId, { selector: "~Sign in button" });
    assert.deepEqual(byKind.xpath, { selector: "/*/android.widget.FrameLayout[1]/android.widget.Button[1]" });
  });
});
