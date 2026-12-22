import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findElement } from "../dist/core/tests/findElement.js";
import { clickElement } from "../dist/core/tests/click.js";
import { rankNearMatches, collectNearMatches } from "../dist/core/tests/findStrategies.js";

const config = { logLevel: "silent" };

// Read the AUTHORED schema, not a generated copy: the `default` keyword is
// what the docs generator prints and what users read, and it's the half of
// this invariant that nothing else covers.
const FIND_V3 = JSON.parse(
  fs.readFileSync(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "..",
      "src",
      "common",
      "src",
      "schemas",
      "src_schemas",
      "find_v3.schema.json"
    ),
    "utf8"
  )
);

// Helper: find the implicit assertion whose statement CONTAINS `needle`. Under
// the unified model `statement` is a runtime `$$` expression, so we match on the
// distinguishing output reference (here, "found").
function findAssertion(assertions, needle) {
  return (assertions || []).find((a) => a.statement.includes(needle));
}

// Build a mock element exposing the methods setElementOutputs probes plus
// click(). `clickImpl` lets a test force the click sub-effect to throw.
function makeElement({ elementId = "el-1", clickImpl } = {}) {
  return {
    elementId,
    getText: async () => "Submit",
    getHTML: async () => "<button>Submit</button>",
    getTagName: async () => "button",
    getValue: async () => "",
    getLocation: async () => ({ x: 0, y: 0 }),
    getSize: async () => ({ width: 10, height: 10 }),
    isClickable: async () => true,
    isEnabled: async () => true,
    isSelected: async () => false,
    isDisplayed: async () => true,
    isExisting: async () => true,
    getAttribute: async () => null,
    getComputedLabel: async () => "Submit",
    waitForExist: async () => true,
    click: clickImpl || (async () => {}),
  };
}

// Mock driver whose $$ (criteria selector path) returns the given candidates.
function makeDriver({ candidates = [], $impl } = {}) {
  return {
    $$: async () => candidates,
    $: $impl || (async () => null),
    pause: async () => {},
  };
}

describe("findElement unified assertion model", function () {
  this.timeout(15000);

  it("found via selector → found==true, assertion PASS, status PASS, element.* populated", async () => {
    const element = makeElement();
    const driver = makeDriver({ candidates: [element] });
    const result = await findElement({
      config,
      step: { find: { selector: "button" } },
      driver,
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.outputs.found, true);
    const found = findAssertion(result.assertions, "found");
    assert.ok(found, "expected a found assertion");
    assert.equal(found.source, "implicit");
    assert.equal(found.result, "PASS");
    assert.equal(found.statement, "$$outputs.found == true");
    // element.* / rawElement preserved
    assert.equal(result.outputs.element.tag, "button");
    assert.equal(result.outputs.element.text, "Submit");
    assert.equal(result.outputs.rawElement, element);
  });

  it("found via shorthand string → found==true, assertion PASS, element.* populated", async () => {
    const element = makeElement();
    // Shorthand exact-match path resolves the text promise (driver.$).
    const driver = makeDriver({ $impl: async () => element });
    const result = await findElement({
      config,
      step: { find: "Submit" },
      driver,
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.outputs.found, true);
    assert.equal(findAssertion(result.assertions, "found").result, "PASS");
    assert.equal(result.outputs.element.tag, "button");
    assert.equal(result.outputs.rawElement, element);
  });

  it("not found (criteria) → found==false, assertion FAIL, status FAIL, no element.*", async () => {
    // No candidates ever match → criteria path times out quickly.
    const driver = makeDriver({ candidates: [] });
    const result = await findElement({
      config,
      step: { find: { selector: "button", timeout: 50 } },
      driver,
    });
    assert.equal(result.status, "FAIL");
    assert.equal(result.outputs.found, false);
    const found = findAssertion(result.assertions, "found");
    assert.ok(found);
    assert.equal(found.result, "FAIL");
    assert.equal(found.statement, "$$outputs.found == true");
    assert.equal(result.outputs.element, undefined);
    assert.equal(result.outputs.rawElement, undefined);
    assert.equal(result.description, "Couldn't find an element within `timeout` (50 ms).");
  });

  it("not found (shorthand) → found==false, assertion FAIL, status FAIL", async () => {
    const driver = makeDriver({ $impl: async () => null });
    const result = await findElement({
      config,
      step: { find: "Nonexistent" },
      driver,
    });
    assert.equal(result.status, "FAIL");
    assert.equal(result.outputs.found, false);
    assert.equal(findAssertion(result.assertions, "found").result, "FAIL");
    assert.equal(result.description, "Couldn't find element `Nonexistent`.");
  });

  it("shorthand string + caller click request → click sub-effect runs", async () => {
    let clicks = 0;
    const element = makeElement({
      clickImpl: async () => {
        clicks++;
      },
    });
    const driver = makeDriver({ $impl: async () => element });
    const result = await findElement({
      config,
      step: { find: "Submit" },
      driver,
      click: true,
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.outputs.found, true);
    assert.equal(clicks, 1, "caller-requested click must fire on the shorthand path");
    assert.ok(/Clicked element/.test(result.description));
  });

  it("shorthand string + click request, click throws → FAIL, found assertion still PASS", async () => {
    const element = makeElement({
      clickImpl: async () => {
        throw new Error("not interactable");
      },
    });
    const driver = makeDriver({ $impl: async () => element });
    const result = await findElement({
      config,
      step: { find: "Submit" },
      driver,
      click: true,
    });
    assert.equal(result.status, "FAIL");
    assert.equal(result.outputs.found, true);
    assert.equal(result.assertions.length, 1);
    assert.equal(findAssertion(result.assertions, "found").result, "PASS");
    assert.ok(/Couldn't click/.test(result.description));
  });

  it("left-button clicks use the argument-less classic click (mobile-web compatible)", async () => {
    // With options, WebdriverIO implements click via W3C pointer actions,
    // which XCUITest rejects in a web context ("only supports W3C actions
    // execution in the native context") — so a default/left click must call
    // element.click() bare, which maps to the classic element-click endpoint
    // and works on desktop AND device browsers (phase A5).
    const calls = [];
    const element = makeElement({
      clickImpl: async (...args) => {
        calls.push(args);
      },
    });
    // Shorthand path.
    const driver = makeDriver({ $impl: async () => element });
    await findElement({ config, step: { find: "Submit" }, driver, click: true });
    // Criteria path with an explicit left button.
    const driver2 = makeDriver({ candidates: [element] });
    await findElement({
      config,
      step: { find: { selector: "button", click: { button: "left" } } },
      driver: driver2,
    });
    assert.equal(calls.length, 2);
    for (const args of calls) {
      assert.deepEqual(args, [], "left click must not pass options");
    }
  });

  it("non-left buttons still pass the button option (needs pointer actions)", async () => {
    const calls = [];
    const element = makeElement({
      clickImpl: async (...args) => {
        calls.push(args);
      },
    });
    const driver = makeDriver({ candidates: [element] });
    await findElement({
      config,
      step: { find: { selector: "button", click: { button: "right" } } },
      driver,
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], [{ button: "right" }]);
  });

  // find.click is the button in the effective step (ADR 01175), and false
  // clicks nothing. Coercion used to turn false into the string "false",
  // which is truthy, so the find clicked anyway (ADR 01161).
  for (const [click, expected] of [
    [false, []],
    [true, [[]]],
    ["middle", [[{ button: "middle" }]]],
  ]) {
    it(`find.click: ${JSON.stringify(click)} clicks ${JSON.stringify(expected)}`, async () => {
      const calls = [];
      const element = makeElement({ clickImpl: async (...args) => calls.push(args) });
      const driver = makeDriver({ candidates: [element] });
      const result = await findElement({ config, step: { find: { selector: "button", click } }, driver });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual(calls, expected);
    });
  }

  // The schema's defaults are what runs: since ADR 01167, validate() fills
  // them in the effective step, which findElement acts on. Before, find_v3's
  // `moveTo` default advertised `true` while every run behaved as `false`.
  // These pin them together so the next divergence fails here instead of
  // shipping.
  it("moveTo's declared default is false", function () {
    assert.equal(FIND_V3.components.schemas.object.properties.moveTo.default, false);
  });

  it("a bare find performs no moveTo, matching the declared default", async () => {
    const element = makeElement();
    const driver = makeDriver({ candidates: [element] });
    const result = await findElement({
      config,
      step: { find: { selector: "button" } },
      driver,
    });

    // findElement appends this only when it takes the moveTo branch, and it
    // appends unconditionally once inside — so it reports whether the branch
    // ran, independent of whether the move itself succeeded.
    const movedAtRuntime = /Moved to element\./.test(result.description);
    assert.equal(
      movedAtRuntime,
      false,
      `a bare find moved to the element: ${result.description}`
    );
    assert.equal(
      movedAtRuntime,
      FIND_V3.components.schemas.object.properties.moveTo.default,
      "find_v3's declared moveTo default no longer matches what a bare find does"
    );
  });

  it("found but click sub-effect fails → status FAIL with NO extra assertion record", async () => {
    const element = makeElement({
      clickImpl: async () => {
        throw new Error("not interactable");
      },
    });
    const driver = makeDriver({ candidates: [element] });
    const result = await findElement({
      config,
      step: { find: { selector: "button", click: true } },
      driver,
    });
    // Sub-effect failure is EXECUTION → FAIL.
    assert.equal(result.status, "FAIL");
    // The element WAS found, so found==true and the existence assertion PASSed;
    // the click failure adds NO extra record.
    assert.equal(result.outputs.found, true);
    assert.equal(result.assertions.length, 1);
    const found = findAssertion(result.assertions, "found");
    assert.equal(found.result, "PASS");
    assert.ok(/Couldn't click/.test(result.description));
  });

  // A refused pointer move used to be swallowed: the step still said "Moved to
  // element." Like a failed click, it's an EXECUTION failure.
  it("found but the moveTo sub-effect fails → status FAIL, no 'Moved to element.'", async () => {
    const element = makeElement();
    const driver = makeDriver({ candidates: [element] });
    driver.state = {};
    driver.execute = async () => ({ x: 0, y: 0, width: 10, height: 10 });
    driver.action = () => {
      const chain = {
        move: () => chain,
        perform: async () => {
          throw new Error("move target out of bounds");
        },
      };
      return chain;
    };
    const result = await findElement({
      config,
      step: { find: { selector: "button", moveTo: true } },
      driver,
    });
    assert.equal(result.status, "FAIL");
    assert.equal(result.outputs.found, true);
    assert.equal(result.assertions.length, 1);
    assert.match(result.description, /Couldn't move the pointer to the element/);
    assert.doesNotMatch(result.description, /Moved to element\./);
  });

  // ADR 01161: coercion used to turn `click: false` into the string "false",
  // which is truthy, so the find clicked anyway.
  it("find.click: false finds the element without clicking it", async () => {
    let clicks = 0;
    const element = makeElement({ clickImpl: async () => clicks++ });
    const driver = makeDriver({ candidates: [element] });
    const result = await findElement({
      config,
      step: { find: { selector: "button", click: false } },
      driver,
    });
    assert.equal(result.status, "PASS");
    assert.equal(clicks, 0, result.description);
  });
});

// ADR 01175: a boolean `click` names no element, so it's invalid. Coercion used
// to turn it into the text "true" or "false" and click whatever matched. 4.x
// (ADR 01161) failed it at run time; 5.0 fails it at validation.
describe("click with a boolean value", function () {
  for (const value of [true, false]) {
    it(`click: ${value} fails with a hint to quote it, and clicks nothing`, async () => {
      let clicks = 0;
      const element = makeElement({ clickImpl: async () => clicks++ });
      const driver = makeDriver({ candidates: [element], $impl: async () => element });
      const result = await clickElement({ config, step: { click: value }, driver });
      assert.equal(result.status, "FAIL");
      assert.ok(
        result.description.includes(
          `must be string or object (got ${value}). To click an element whose text is "${value}", quote it: "click": "${value}"`
        ),
        result.description
      );
      assert.equal(clicks, 0);
    });
  }

  it('click: "true" still clicks the element whose text is "true"', async () => {
    let clicks = 0;
    const element = makeElement({ clickImpl: async () => clicks++ });
    const driver = makeDriver({ $impl: async () => element });
    const result = await clickElement({ config, step: { click: "true" }, driver });
    assert.equal(result.status, "PASS", result.description);
    assert.equal(clicks, 1);
  });
});

// ADR 01194: a failed browser find lists the closest elements on the page.
describe("near matches", function () {
  const page = [
    { text: "Cancel", tag: "button" },
    { text: "Saved", tag: "span" },
    { text: "Save  changes", tag: "button", id: "save", testId: "save-btn" },
    { text: "", tag: "button", ariaLabel: "Close dialog" },
  ];

  it("ranks whole-word matches first, then close spellings, and drops the rest", () => {
    assert.deepEqual(rankNearMatches("Save", page), [
      { text: "Save changes", tag: "button", id: "save", testId: "save-btn" },
      { text: "Saved", tag: "span" },
    ]);
  });

  it("matches an id, test ID, or accessible name, not only text", () => {
    assert.deepEqual(rankNearMatches("save-btm", page), [
      { text: "Save changes", tag: "button", id: "save", testId: "save-btn" },
    ]);
    assert.deepEqual(rankNearMatches("Close dialg", page), [
      { tag: "button", ariaLabel: "Close dialog" },
    ]);
  });

  it("returns at most three", () => {
    const many = ["Save 1", "Save 2", "Save 3", "Save 4"].map((text) => ({ text, tag: "a" }));
    assert.equal(rankNearMatches("Save", many).length, 3);
  });

  it("ignores short words that differ, and a regex target", () => {
    assert.deepEqual(rankNearMatches("Go", [{ text: "No", tag: "p" }]), []);
    assert.deepEqual(rankNearMatches("/Sav.*/", page), []);
  });

  it("collects from the page, and returns none when the driver can't run a script", async () => {
    const driver = { execute: async () => page };
    assert.equal((await collectNearMatches({ driver, find: "Save" })).length, 2);
    assert.equal((await collectNearMatches({ driver, find: { elementText: "Save" } })).length, 2);
    assert.equal((await collectNearMatches({ driver, find: { selector: "#sav" } }))[0].id, "save");
    assert.deepEqual(await collectNearMatches({ driver: {}, find: "Save" }), []);
    const throwing = { execute: async () => { throw new Error("no such window"); } };
    assert.deepEqual(await collectNearMatches({ driver: throwing, find: "Save" }), []);
  });

  it("a failed criteria find exposes outputs.nearMatches", async () => {
    const driver = { ...makeDriver({ candidates: [] }), execute: async () => page };
    const result = await findElement({
      config,
      step: { find: { elementText: "Save", timeout: 0 } },
      driver,
    });
    assert.equal(result.status, "FAIL");
    assert.deepEqual(result.outputs.nearMatches.map((m) => m.text), ["Save changes", "Saved"]);
  });

  it("a failed shorthand find exposes outputs.nearMatches, empty when nothing is close", async function () {
    this.timeout(15000);
    const driver = { ...makeDriver({ $impl: async () => ({}) }), execute: async () => page };
    const result = await findElement({ config, step: { find: "Nothing like it" }, driver });
    assert.equal(result.status, "FAIL");
    assert.deepEqual(result.outputs.nearMatches, []);
  });
});
