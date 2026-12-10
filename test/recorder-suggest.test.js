// What the inspector recommends for a picked element (ADR 01270).
import assert from "node:assert/strict";

let suggestUses, describeStep, validate;

const button = {
  tag: "button",
  text: "Save draft",
  field: false,
  attributes: { "data-testid": "save", class: "btn primary" },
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
    ({ suggestUses, describeStep } = await import("../dist/recorder/suggest.js"));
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

  it("recommends find then click for a control, and find then type for a field", function () {
    assert.deepEqual(
      suggestUses(button).recommended.map((r) => r.step),
      [{ find: { elementTestId: "save" } }, { click: { elementTestId: "save" } }]
    );
    assert.deepEqual(
      suggestUses(field).recommended.map((r) => r.step),
      [
        { find: { selector: 'input[name="email"]' } },
        { type: { keys: "ada@example.com", selector: 'input[name="email"]' } },
      ]
    );
  });

  it("offers text checks, waits, scroll-and-click, screenshots, and link checks", function () {
    const more = suggestUses(link).more.map((r) => r.step);
    assert.deepEqual(more, [
      { find: { selector: "nav > a", elementText: "Docs" } },
      { find: { selector: "nav > a", timeout: 10000 } },
      { find: { selector: "nav > a", moveTo: true, click: true } },
      { screenshot: { path: "docs.png", crop: { selector: "nav > a" } } },
      { checkLink: "https://example.com/docs" },
    ]);
    // A text locator already checks the text, and only links get checkLink.
    const buttonMore = suggestUses({ ...button, locators: button.locators.slice(1, 2) }).more;
    assert.ok(!buttonMore.some((r) => r.title === "Check its text too"));
    assert.ok(!buttonMore.some((r) => r.step.checkLink));
  });

  it("titles and explains every suggestion", function () {
    for (const el of [button, field, link]) {
      const s = suggestUses(el);
      for (const r of [...s.recommended, ...s.more]) {
        assert.match(r.title, /^[A-Z].*[^.]$/, JSON.stringify(r));
        assert.match(r.why, /^[A-Z].*\.$/, JSON.stringify(r));
      }
      assert.ok(s.locators.every((l) => /\.$/.test(l.note)));
    }
  });

  it("suggests only steps that validate as a spec", function () {
    for (const el of [button, field, link]) {
      const s = suggestUses(el);
      const steps = [...s.recommended, ...s.more, ...s.locators.map((l) => ({ step: { find: l.locator } }))].map(
        (r) => r.step
      );
      const result = validate({ schemaKey: "spec_v3", object: { tests: [{ steps }] } });
      assert.equal(result.valid, true, result.errors);
    }
  });

  it("summarizes steps in plain language", function () {
    const cases = [
      [{ goTo: "https://example.com" }, "Go to https://example.com"],
      [{ click: { elementText: "Save" } }, "Click “Save”"],
      [{ click: { elementTestId: "save" } }, "Click test ID `save`"],
      [{ type: { keys: ["hello", "$ENTER$"], selector: "#q" } }, "Type “hello”, then Enter, into `#q`"],
      [{ type: { keys: "$PASSWORD", elementId: "pw" } }, "Type the `PASSWORD` variable into ID `pw`"],
      [{ find: { elementAria: "Menu", click: true } }, "Find label “Menu” and click it"],
      [{ find: "Welcome" }, "Find “Welcome”"],
      [{ screenshot: { path: "a.png" } }, "Take a screenshot"],
      [{ checkLink: "https://x.test" }, "Check the link https://x.test"],
      [{ wait: 500 }, "wait step"],
    ];
    for (const [step, summary] of cases) assert.equal(describeStep(step), summary);
  });
});
