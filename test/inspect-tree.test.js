// The inspector's element tree for app surfaces (ADR 01271).
import assert from "node:assert/strict";

let parsePageSource, hitTest, findRef, flatten, appLocators, appSelectors;

// appium-novawindows-driver, trimmed from Character Map's real page source:
// the tag is the ControlType, bounds are flat x/y/width/height, no value.
// The last Button (no AutomationId) is added to cover a second same-role sibling.
const WINDOWS = `<Window AcceleratorKey="" AccessKey="" AutomationId="" ClassName="#32770" FrameworkId="Win32" HasKeyboardfocus="False" HelpText="" IsContentelement="True" IsControlelement="True" IsEnabled="True" IsKeyboardfocusable="True" IsOffscreen="False" IsPassword="False" IsRequiredforform="False" ItemStatus="" ItemType="" LocalizedControlType="Dialog" Name="Character Map" Orientation="None" ProcessId="33768" RuntimeId="42.5442374" x="0" y="0" width="735" height="638" CanMaximize="False" CanMinimize="True" IsModal="False" WindowVisualState="Normal" WindowInteractionState="ReadyForUserInteraction" IsTopmost="False" CanRotate="False" CanResize="False" CanMove="True">
<Pane AcceleratorKey="" AccessKey="" AutomationId="108" ClassName="CharGridWClass" FrameworkId="Win32" HasKeyboardfocus="False" HelpText="" IsContentelement="True" IsControlelement="True" IsEnabled="True" IsKeyboardfocusable="False" IsOffscreen="False" IsPassword="False" IsRequiredforform="False" ItemStatus="" ItemType="" LocalizedControlType="pane" Name="Character Grid" Orientation="None" ProcessId="33768" RuntimeId="42.27396840" x="45" y="116" width="643" height="363" />
<Text AcceleratorKey="" AccessKey="Alt+a" AutomationId="107" ClassName="Static" FrameworkId="Win32" HasKeyboardfocus="False" HelpText="" IsContentelement="False" IsControlelement="True" IsEnabled="True" IsKeyboardfocusable="False" IsOffscreen="False" IsPassword="False" IsRequiredforform="False" ItemStatus="" ItemType="" LocalizedControlType="text" Name="Characters to copy :" Orientation="None" ProcessId="33768" RuntimeId="42.16450972" x="27" y="496" width="180" height="57" />
<Edit AcceleratorKey="" AccessKey="Alt+a" AutomationId="104" ClassName="RICHEDIT50W" FrameworkId="Win32" HasKeyboardfocus="False" HelpText="" IsContentelement="True" IsControlelement="True" IsEnabled="True" IsKeyboardfocusable="True" IsOffscreen="False" IsPassword="False" IsRequiredforform="False" ItemStatus="" ItemType="" LocalizedControlType="edit" Name="Characters to copy :" Orientation="None" ProcessId="33768" RuntimeId="42.11537276" x="214" y="496" width="248" height="38" />
<Button AcceleratorKey="" AccessKey="Alt+S" AutomationId="103" ClassName="Button" FrameworkId="Win32" HasKeyboardfocus="False" HelpText="" IsContentelement="True" IsControlelement="True" IsEnabled="True" IsKeyboardfocusable="True" IsOffscreen="False" IsPassword="False" IsRequiredforform="False" ItemStatus="" ItemType="" LocalizedControlType="button" Name="Select" Orientation="None" ProcessId="33768" RuntimeId="42.6620446" x="470" y="496" width="113" height="33" />
<Button AcceleratorKey="" AccessKey="" AutomationId="" ClassName="Button" FrameworkId="Win32" HasKeyboardfocus="False" HelpText="" IsContentelement="True" IsControlelement="True" IsEnabled="True" IsKeyboardfocusable="True" IsOffscreen="False" IsPassword="False" IsRequiredforform="False" ItemStatus="" ItemType="" LocalizedControlType="button" Name="Help" Orientation="None" ProcessId="33768" RuntimeId="42.6620447" x="600" y="20" width="80" height="33" />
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
    ({ parsePageSource, hitTest, findRef, flatten, appLocators, appSelectors } = await import("../dist/recorder/inspect/tree.js"));
  });

  it("maps Windows UIA page source, refs in document order", function () {
    const nodes = parsePageSource(WINDOWS, "windows");
    // The document root (the app's window) holds the top-level nodes.
    assert.deepEqual(nodes.map((n) => [n.ref, n.role]), [
      ["e1", "Pane"],
      ["e2", "Text"],
      ["e3", "Edit"],
      ["e4", "Button"],
      ["e5", "Button"],
    ]);
    assert.deepEqual(nodes[3], {
      ref: "e4",
      role: "Button",
      name: "Select",
      text: "Select",
      id: "103",
      testId: null,
      bounds: { x: 470, y: 496, width: 113, height: 33 },
      children: [],
    });
    assert.equal(nodes[4].id, null);
  });

  it("reads Windows BoundingRectangle and a value when present", function () {
    const [a, b] = parsePageSource(
      `<Window><Edit Name="Search" Value.Value="cats" AutomationId="q" BoundingRectangle="1,2,30,40" /><Edit Name="Find" Value="dogs" /></Window>`,
      "windows"
    );
    // Offscreen nodes report an empty rect.
    assert.equal(findRef(parsePageSource(`<Window><Pane x="Infinity" y="Infinity" width="-Infinity" height="-Infinity" /></Window>`, "windows"), "e1").bounds, null);
    assert.equal(a.name, "Search");
    assert.equal(a.text, "cats");
    assert.deepEqual(a.bounds, { x: 1, y: 2, width: 30, height: 40 });
    assert.equal(b.text, "dogs");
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
    const edit = findRef(nodes, "e3");
    assert.deepEqual(appLocators(edit, nodes), [
      { kind: "elementId", locator: { elementId: "104" }, matches: 1 },
      { kind: "elementAria", locator: { elementAria: "Characters to copy :" }, matches: 2 },
      { kind: "elementText", locator: { elementText: "Characters to copy :" }, matches: 2 },
      { kind: "accessibilityId", locator: { selector: "~104" }, matches: 1 },
      { kind: "xpath", locator: { selector: "/*/Edit[1]" }, matches: 1 },
    ]);
    const help = findRef(nodes, "e5");
    assert.deepEqual(
      appLocators(help, nodes).map((l) => l.kind),
      ["elementAria", "elementText", "xpath"]
    );
    assert.equal(appLocators(help, nodes).at(-1).locator.selector, "/*/Button[2]");
  });

  it("maps every app node to the selectors its locators give, in one walk", function () {
    for (const [source, platform] of [[WINDOWS, "windows"], [ANDROID, "android"]]) {
      const nodes = parsePageSource(source, platform);
      const selectors = appSelectors(nodes);
      for (const node of flatten(nodes))
        assert.deepEqual(
          selectors.get(node) || [],
          appLocators(node, nodes).filter((l) => l.locator.selector).map((l) => l.locator.selector),
          node.ref
        );
    }
  });

  it("uses content-desc for the Android accessibility id", function () {
    const nodes = parsePageSource(ANDROID, "android");
    const button = findRef(nodes, "e2");
    const byKind = Object.fromEntries(appLocators(button, nodes).map((l) => [l.kind, l.locator]));
    assert.deepEqual(byKind.accessibilityId, { selector: "~Sign in button" });
    assert.deepEqual(byKind.xpath, { selector: "/*/android.widget.FrameLayout[1]/android.widget.Button[1]" });
  });
});
