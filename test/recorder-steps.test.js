// eventsToSteps: raw recorder events -> v3 steps (ADR 01269).
import assert from "node:assert/strict";

let eventsToSteps;

describe("recorder eventsToSteps", function () {
  before(async function () {
    ({ eventsToSteps } = await import("../dist/recorder/steps.js"));
  });

  const nav = (url) => ({ type: "navigate", url });
  const click = (locator) => ({ type: "click", locator });
  const input = (locator, value, password) => ({ type: "input", locator, value, password });
  const key = (k, locator) => ({ type: "key", key: k, locator });

  it("turns the first navigate into goTo and clicks into click steps", function () {
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), click({ elementText: "Sign in" })]),
      [{ goTo: "http://a/" }, { click: { elementText: "Sign in" } }]
    );
  });

  it("drops a navigate caused by a click or key since the last navigate", function () {
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), click({ elementText: "Next" }), nav("http://a/2")]),
      [{ goTo: "http://a/" }, { click: { elementText: "Next" } }]
    );
  });

  it("keeps a navigate with no interaction since the last navigate", function () {
    assert.deepEqual(eventsToSteps([nav("http://a/"), nav("http://b/")]), [
      { goTo: "http://a/" },
      { goTo: "http://b/" },
    ]);
  });

  it("collapses input into one type step with the final value and folds a special key in", function () {
    const q = { selector: "#q" };
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), input(q, "h"), input(q, "hello"), key("Enter", q)]),
      [{ goTo: "http://a/" }, { type: { keys: ["hello", "$ENTER$"], selector: "#q" } }]
    );
  });

  it("splits typing in different fields and emits a lone special key as its own type step", function () {
    assert.deepEqual(
      eventsToSteps([
        input({ elementId: "a" }, "x"),
        input({ elementId: "b" }, "y"),
        key("Escape", { elementId: "c" }),
      ]),
      [
        { type: { keys: "x", elementId: "a" } },
        { type: { keys: "y", elementId: "b" } },
        { type: { keys: "$ESCAPE$", elementId: "c" } },
      ]
    );
  });

  it("keeps typed dollar signs from forming a key token or a variable", function () {
    assert.deepEqual(eventsToSteps([input({ elementId: "t" }, "$HOME$")]), [
      { type: { keys: ["$", "HOME", "$"], elementId: "t" } },
    ]);
    assert.deepEqual(eventsToSteps([input({ elementId: "t" }, "pay $5 to $PATH"), key("Enter", { elementId: "t" })]), [
      { type: { keys: ["pay ", "$", "5 to ", "$", "PATH", "$ENTER$"], elementId: "t" } },
    ]);
  });

  it("never records a password value", function () {
    assert.deepEqual(eventsToSteps([input({ elementId: "pw" }, "hunter2", true)]), [
      { type: { keys: "$PASSWORD", elementId: "pw" } },
    ]);
  });

  it("skips empty input and unknown events", function () {
    assert.deepEqual(eventsToSteps([input({ elementId: "a" }, ""), { type: "bogus" }]), []);
  });

  it("keeps a navigate the page didn't cause, even after an interaction", function () {
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), click({ elementText: "Next" }), { ...nav("http://b/"), direct: true }]),
      [{ goTo: "http://a/" }, { click: { elementText: "Next" } }, { goTo: "http://b/" }]
    );
  });

  it("keeps a navigate that follows input rather than a click or Enter", function () {
    const q = { elementId: "q" };
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), input(q, "x"), nav("http://a/b"), click({ elementText: "Go" })]),
      [{ goTo: "http://a/" }, { type: { keys: "x", elementId: "q" } }, { goTo: "http://a/b" }, { click: { elementText: "Go" } }]
    );
  });

  it("drops a navigate that follows Enter in a field", function () {
    const q = { elementId: "q" };
    assert.deepEqual(eventsToSteps([nav("http://a/"), input(q, "x"), key("Enter", q), nav("http://a/s")]), [
      { goTo: "http://a/" },
      { type: { keys: ["x", "$ENTER$"], elementId: "q" } },
    ]);
  });

  it("keeps a navigate long after the click before it", function () {
    assert.deepEqual(
      eventsToSteps([
        { ...nav("http://a/"), at: 0 },
        { ...click({ elementText: "Open" }), at: 1000, navigates: true },
        { ...nav("http://a/b"), at: 60000 },
      ]),
      [{ goTo: "http://a/" }, { click: { elementText: "Open" } }, { goTo: "http://a/b" }]
    );
  });

  it("keeps a timer redirect right after a click on a control that doesn't navigate", function () {
    assert.deepEqual(
      eventsToSteps([
        { ...nav("http://a/"), at: 0 },
        { ...click({ elementText: "Preview" }), at: 1000, navigates: false },
        { ...nav("http://a/b"), at: 2000 },
      ]),
      [{ goTo: "http://a/" }, { click: { elementText: "Preview" } }, { goTo: "http://a/b" }]
    );
  });

  it("drops the navigate right after a link click or a form's Enter", function () {
    const q = { elementId: "q" };
    assert.deepEqual(
      eventsToSteps([
        { ...nav("http://a/"), at: 0 },
        { ...click({ elementText: "Next" }), at: 1000, navigates: true },
        { ...nav("http://a/2"), at: 1500 },
        { ...input(q, "x"), at: 2000 },
        { ...key("Enter", q), at: 2100, navigates: true },
        { ...nav("http://a/s"), at: 2600 },
      ]),
      [{ goTo: "http://a/" }, { click: { elementText: "Next" } }, { type: { keys: ["x", "$ENTER$"], elementId: "q" } }]
    );
  });

  it("presses a key outside a text field without locating an element", function () {
    assert.deepEqual(eventsToSteps([{ type: "key", key: "Escape" }]), [{ type: { keys: "$ESCAPE$" } }]);
  });

  const DEL = (n) => [...Array(n).fill("$DELETE$"), ...Array(n).fill("$BACKSPACE$")];

  it("deletes what a field held before typing its new value", function () {
    const q = { elementId: "q" };
    assert.deepEqual(
      eventsToSteps([
        { ...input(q, ""), before: 3 },
        { ...input(q, "n"), before: 0 },
        { ...input(q, "new"), before: 2 },
        key("Enter", q),
      ]),
      [{ type: { keys: [...DEL(3), "new", "$ENTER$"], elementId: "q" } }]
    );
  });

  it("replaces a field's value when a later edit returns to it", function () {
    const a = { elementId: "a" };
    assert.deepEqual(
      eventsToSteps([
        { ...input(a, "x"), before: 0 },
        { ...input({ elementId: "b" }, "y"), before: 0 },
        { ...input(a, "xz"), before: 1 },
      ]),
      [
        { type: { keys: "x", elementId: "a" } },
        { type: { keys: "y", elementId: "b" } },
        { type: { keys: [...DEL(1), "xz"], elementId: "a" } },
      ]
    );
  });

  it("keeps a clear that undoes an earlier value", function () {
    const a = { elementId: "a" };
    assert.deepEqual(
      eventsToSteps([
        { ...input(a, "x"), before: 0 },
        click({ elementText: "Preview" }),
        { ...input(a, ""), before: 1 },
      ]),
      [
        { type: { keys: "x", elementId: "a" } },
        { click: { elementText: "Preview" } },
        { type: { keys: DEL(1), elementId: "a" } },
      ]
    );
  });

  it("is self-contained so the extension build can serialize it", function () {
    const revived = new Function(`return (${eventsToSteps.toString()})`)();
    assert.deepEqual(revived([nav("http://a/")]), [{ goTo: "http://a/" }]);
  });
});
