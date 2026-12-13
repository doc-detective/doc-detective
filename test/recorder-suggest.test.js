// What the inspector recommends for a picked element (ADR 01270).
import assert from "node:assert/strict";

let suggestUses, actionsFor, validate;

const button = {
  tag: "button",
  text: "Save draft",
  field: false,
  attributes: { "data-testid": "save", class: "btn primary", type: "button" },
  locators: [
    // Deliberately out of order: suggestUses ranks them itself.
    { kind: "css", locator: { selector: "form > button" }, matches: 1 },
    { kind: "text", locator: { elementText: "Save draft" }, matches: 1 },
    { kind: "testId", locator: { elementTestId: "save" }, matches: 1 },
    { kind: "class", locator: { elementClass: ["btn", "primary"] }, matches: 3 },
  ],
};

const field = {
  tag: "input",
  type: "email",
  text: "",
  value: "ada@example.com",
  field: true,
  attributes: { name: "email" },
  locators: [
    { kind: "name", locator: { selector: 'input[name="email"]' }, matches: 1 },
    { kind: "css", locator: { selector: "form > input:nth-of-type(1)" }, matches: 1 },
  ],
};

const link = {
  tag: "a",
  text: "Docs",
  href: "https://example.com/docs",
  field: false,
  attributes: {},
  locators: [
    { kind: "text", locator: { elementText: "Docs" }, matches: 2 },
    { kind: "css", locator: { selector: "nav > a" }, matches: 1 },
  ],
};

describe("recorder inspector suggestions", function () {
  before(async function () {
    ({ suggestUses, actionsFor } = await import("../dist/recorder/suggest.js"));
    ({ validate } = await import("../dist/common/src/validate.js"));
  });

  it("ranks locators best first, with ratings and notes", function () {
    const s = suggestUses(button);
    assert.deepEqual(
      s.locators.map((l) => [l.kind, l.rating]),
      [
        ["testId", "Recommended"],
        ["text", "Readable"],
        ["class", "Fragile"],
        ["css", "Fragile"],
      ]
    );
    assert.equal(s.locators[0].note, "Test IDs exist for testing and rarely change.");
    assert.equal(
      s.locators[2].note,
      "Styling classes change often. Matches 3 elements, so Doc Detective uses the first."
    );
  });

  it("recommends the first locator that matches exactly one element", function () {
    assert.deepEqual(suggestUses(button).locator, { elementTestId: "save" });
    assert.deepEqual(suggestUses(link).locator, { selector: "nav > a" });
    assert.deepEqual(suggestUses(field).locator, { selector: 'input[name="email"]' });
    assert.equal(suggestUses(field).locators[0].rating, "Good");
  });

  const ids = (groups) => groups.map((g) => [g.name, g.actions.map((a) => a.id)]);
  const byId = (groups) => Object.fromEntries(groups.flatMap((g) => g.actions).map((a) => [a.id, a]));

  it("lists every action in five groups, element actions first", function () {
    assert.deepEqual(ids(actionsFor(button, { elementTestId: "save" })), [
      ["Check", ["find", "findText", "findAttribute", "findWait"]],
      ["Act on it", ["click", "rightClick", "hold", "dragAndDrop", "scrollTo", "swipe", "type", "upload"]],
      ["Capture for the docs", ["screenshot", "screenshotPage", "outline", "arrow", "badge", "callout", "text", "blur", "record", "stopRecord"]],
      ["Page and session", ["goTo", "checkLink", "saveState", "loadState", "saveCookie", "loadCookie", "mockRequest", "runBrowserScript"]],
      ["Beyond the browser", ["runShell", "runCode", "httpRequest", "checkFile", "loadVariables", "includeSteps", "startSurface", "closeSurface", "wait"]],
    ]);
  });

  it("offers every annotation type for the element (ADR 01283)", function () {
    const a = byId(actionsFor(button, { elementTestId: "save" }));
    const L = { elementTestId: "save" };
    assert.deepEqual(a.outline.step, { annotate: { add: [{ outline: L }] } });
    assert.deepEqual(a.arrow.step, { annotate: { add: [{ arrow: L }] } });
    assert.deepEqual(a.badge.step, { annotate: { add: [{ badge: L, label: "1" }] } });
    assert.deepEqual(a.callout.step, { annotate: { add: [{ callout: L, label: "Save draft" }] } });
    assert.deepEqual(a.text.step, { annotate: { add: [{ text: L, label: "Save draft" }] } });
    assert.deepEqual(a.blur.step, { annotate: { add: [{ blur: L }] } });
  });

  it("builds element steps around the chosen locator", function () {
    const a = byId(actionsFor(button, { elementText: "Save draft" }, { url: "https://app.test/drafts" }));
    assert.deepEqual(a.find.step, { find: { elementText: "Save draft" } });
    assert.deepEqual(a.click.step, { click: { elementText: "Save draft" } });
    assert.deepEqual(a.rightClick.step, { click: { elementText: "Save draft", button: "right" } });
    assert.deepEqual(a.findAttribute.step, { find: { elementText: "Save draft", elementAttribute: { type: "button" } } });
    assert.deepEqual(a.screenshot.step, { screenshot: { path: "save-draft.png", crop: { elementText: "Save draft" } } });
    assert.deepEqual(a.goTo.step, { goTo: "https://app.test/drafts" });
  });

  it("recommends find and click for a control, find and type for a field", function () {
    const rec = (el, loc) => actionsFor(el, loc).flatMap((g) => g.actions).filter((a) => a.recommended).map((a) => a.id);
    assert.deepEqual(rec(button, { elementTestId: "save" }), ["find", "click", "screenshot"]);
    assert.deepEqual(rec(field, { selector: 'input[name="email"]' }), ["find", "type", "screenshot"]);
    assert.deepEqual(byId(actionsFor(field, { selector: 'input[name="email"]' })).type.step, {
      type: { keys: "ada@example.com", selector: 'input[name="email"]' },
    });
  });

  it("keeps actions that don't fit visible, with the reason", function () {
    const a = byId(actionsFor(button, { elementTestId: "save" }));
    assert.equal(a.type.unavailable, "Text fields only.");
    assert.equal(a.upload.unavailable, "File inputs only.");
    assert.equal(a.checkLink.unavailable, "Links only.");
    assert.equal(a.type.step, null);
    assert.equal(byId(actionsFor(link, { selector: "nav > a" })).checkLink.step.checkLink, "https://example.com/docs");
    const none = byId(actionsFor(null, null));
    for (const id of ["find", "click", "dragAndDrop", "screenshot"]) assert.equal(none[id].unavailable, "Pick an element first.");
    for (const id of ["screenshotPage", "saveState", "runShell", "wait"]) assert.equal(none[id].unavailable, undefined, id);
  });

  it("builds drag and drop once a drop target is picked", function () {
    const loc = { elementTestId: "save" };
    assert.equal(byId(actionsFor(button, loc)).dragAndDrop.needs, "target");
    assert.equal(byId(actionsFor(button, loc)).dragAndDrop.step, null);
    assert.deepEqual(byId(actionsFor(button, loc, { target: { elementId: "trash" } })).dragAndDrop.step, {
      dragAndDrop: { source: { elementTestId: "save" }, target: { elementId: "trash" } },
    });
  });

  it("titles and explains every action", function () {
    for (const el of [button, field, link, null]) {
      for (const a of actionsFor(el, el && suggestUses(el).locator).flatMap((g) => g.actions)) {
        assert.match(a.title, /^[A-Z].*[^.]$/, a.id);
        assert.match(a.why, /^[A-Z].*\.$/, a.id);
        assert.equal(typeof a.action, "string", a.id);
      }
    }
    for (const el of [button, field, link, appButton]) assert.ok(suggestUses(el).locators.every((l) => /\.$/.test(l.note)));
  });

  const appButton = {
    role: "Button",
    text: "Save",
    locators: [
      { kind: "xpath", locator: { selector: "/*/Button[1]" }, matches: 1 },
      { kind: "accessibilityId", locator: { selector: "~saveButton" }, matches: 1 },
      { kind: "elementText", locator: { elementText: "Save" }, matches: 2 },
      { kind: "elementAria", locator: { elementAria: "Save" }, matches: 2 },
      { kind: "elementId", locator: { elementId: "saveButton" }, matches: 1 },
    ],
  };

  it("rates app locators", function () {
    const s = suggestUses(appButton);
    assert.deepEqual(
      s.locators.map((l) => [l.kind, l.rating]),
      [
        ["elementId", "Recommended"],
        ["elementAria", "Good"],
        ["elementText", "Readable"],
        ["accessibilityId", "Good"],
        ["xpath", "Fragile"],
      ]
    );
    assert.equal(s.locators[0].note, "Automation IDs exist for testing and rarely change.");
    assert.equal(s.locators[4].note, "Breaks when the window's layout changes.");
    assert.deepEqual(s.locator, { elementId: "saveButton" });
  });

  it("disables browser-only actions on app surfaces", function () {
    const a = byId(actionsFor(appButton, { elementId: "saveButton" }, { surface: "app", url: "https://a/" }));
    for (const id of ["goTo", "checkLink", "runBrowserScript", "saveCookie", "loadCookie", "mockRequest", "saveState", "loadState", "upload", "dragAndDrop"]) {
      assert.equal(a[id].unavailable, "Browser pages only.", id);
      assert.equal(a[id].step, null, id);
    }
    assert.deepEqual(a.click.step, { click: { elementId: "saveButton" } });
    assert.equal(byId(actionsFor(appButton, { elementId: "saveButton" }, { surface: "browser", url: "https://a/" })).goTo.unavailable, undefined);
  });

  it("treats app text fields as fields", function () {
    const rec = (el) => actionsFor(el, { elementId: "q" }, { surface: "app" }).flatMap((g) => g.actions).filter((a) => a.recommended).map((a) => a.id);
    for (const role of ["Edit", "XCUIElementTypeTextField", "android.widget.EditText", "textbox"]) {
      assert.deepEqual(rec({ role, text: "cats", locators: [] }), ["find", "type", "screenshot"], role);
    }
    assert.deepEqual(rec({ role: "Button", locators: [] }), ["find", "click", "screenshot"]);
  });

  // ADR 01289: a pick inside a frame builds steps that enter it.
  it("puts a picked element's `frame` on the steps that take one", function () {
    const inFrame = { ...button, frame: ["#outer", "#checkout"] };
    const actions = actionsFor(inFrame, { elementTestId: "save" }).flatMap((g) => g.actions);
    const step = (id) => actions.find((a) => a.id === id).step;
    assert.deepEqual(step("click"), { click: { elementTestId: "save", frame: ["#outer", "#checkout"] } });
    assert.deepEqual(step("findText"), { find: { elementTestId: "save", elementText: "Save draft", frame: ["#outer", "#checkout"] } });
    // Actions with no `frame` field can't reach it.
    for (const id of ["screenshot", "outline", "dragAndDrop"])
      assert.equal(actions.find((a) => a.id === id).unavailable, "Elements in a frame take `find`, `click`, `type`, or `upload` only.");
    const steps = actions.filter((a) => a.step).map((a) => a.step);
    const result = validate({ schemaKey: "spec_v3", object: { tests: [{ steps }] } });
    assert.equal(result.valid, true, result.errors);
  });

  it("suggests only steps that validate", function () {
    for (const el of [button, field, link, appButton, null]) {
      const loc = el && suggestUses(el).locator;
      const steps = actionsFor(el, loc, { url: "https://app.test/", target: { elementId: "trash" } })
        .flatMap((g) => g.actions)
        .filter((a) => a.step)
        .map((a) => a.step);
      if (el) steps.push(...suggestUses(el).locators.map((l) => ({ find: l.locator })));
      const result = validate({ schemaKey: "spec_v3", object: { tests: [{ steps }] } });
      assert.equal(result.valid, true, result.errors);
    }
  });
});
