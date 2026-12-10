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

  it("never records a password value", function () {
    assert.deepEqual(eventsToSteps([input({ elementId: "pw" }, "hunter2", true)]), [
      { type: { keys: "$PASSWORD", elementId: "pw" } },
    ]);
  });

  it("skips empty input and unknown events", function () {
    assert.deepEqual(eventsToSteps([input({ elementId: "a" }, ""), { type: "bogus" }]), []);
  });

  it("is self-contained so the extension build can serialize it", function () {
    const revived = new Function(`return (${eventsToSteps.toString()})`)();
    assert.deepEqual(revived([nav("http://a/")]), [{ goTo: "http://a/" }]);
  });
});
