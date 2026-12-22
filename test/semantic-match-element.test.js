import assert from "node:assert/strict";
import sinon from "sinon";
import { findElementByCriteria } from "../dist/core/tests/findStrategies.js";
import { getHost, setHost } from "../dist/core/portable/host.js";

// elementText.semanticMatch (ADR 01314), through the locator with a fake
// driver and a fake host: the driver's `$$(selector)` returns elements with the
// given texts, and the host judges each text with `judge(text)`.

const verdict = (v, p) => ({
  verdict: v,
  stream: "elementText",
  probabilities: { entailment: 0, neutral: 0, contradiction: 0, [v === "unsure" ? "entailment" : v]: p },
  provider: "decision",
  model: "m",
  durationMs: 1,
});
// Entails when the text says "embeddings".
const byWord = (text) => (/embeddings/i.test(text) ? verdict("entailment", 0.96) : verdict("neutral", 0.91));

const element = (text, i) => ({ elementId: `e${i}`, getText: async () => text, isExisting: async () => true });
// Deadline tests run on a fake clock, so a runner freeze can't move the
// deadline under them (test/AGENTS.md). Returns the result and the elapsed time.
const onFakeClock = async (run, ms = 5000) => {
  const clock = sinon.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  try {
    const started = Date.now();
    const pending = run().then((r) => ({ r, elapsed: Date.now() - started }));
    await clock.tickAsync(ms);
    return await pending;
  } finally {
    clock.restore();
  }
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const fakeDriver = (texts) => {
  const driver = { polls: 0, $$: async () => (driver.polls++, (typeof texts === "function" ? texts(driver.polls) : texts).map(element)) };
  return driver;
};

describe("elementText.semanticMatch: the locator (ADR 01314)", function () {
  let previous;
  let asked;
  const useHost = (judge = byWord) => {
    asked = [];
    setHost({
      ...previous,
      semanticMatch: async ({ statement, streams }) => {
        asked.push({ statement, streams });
        return judge(streams[0].text);
      },
    });
  };
  before(function () {
    previous = getHost();
  });
  afterEach(function () {
    setHost(previous);
  });
  const STATEMENT = "Explains embeddings.";
  const find = (texts, extra = {}) =>
    findElementByCriteria({ selector: ".reply", elementText: { semanticMatch: STATEMENT }, driver: fakeDriver(texts), timeout: 0, ...extra });

  it("needs another locator to narrow the elements", async function () {
    useHost();
    const r = await findElementByCriteria({ elementText: { semanticMatch: STATEMENT }, driver: fakeDriver(["x"]), timeout: 0 });
    assert.equal(r.element, null);
    assert.equal(r.error, "Couldn't find an element: `elementText.semanticMatch` needs `selector` or another finding field to narrow the elements.");
    assert.equal(asked.length, 0);
  });

  it("matches the candidate whose text entails the statement, with its verdict", async function () {
    useHost();
    const r = await find(["Hello there.", "  A vector database stores   embeddings.  "]);
    assert.equal(r.element.elementId, "e1");
    assert.deepEqual(r.foundBy, ["selector", "elementText"]);
    assert.equal(r.semanticMatch.verdict, "entailment");
    assert.equal(r.semanticMatch.stream, "elementText");
    // Whitespace normalized, as literal text is, and one stream per text.
    assert.deepEqual(asked.map((a) => a.streams), [
      [{ name: "elementText", text: "Hello there." }],
      [{ name: "elementText", text: "A vector database stores embeddings." }],
    ]);
    assert.equal(asked[0].statement, STATEMENT);
  });

  it("caches verdicts by text for the step, so a poll asks only about new text", async function () {
    useHost();
    const texts = (poll) => (poll < 3 ? ["Thinking…", "Thinking…"] : ["Thinking…", "It stores embeddings."]);
    const r = await find(texts, { timeout: 2000 });
    assert.equal(r.element.elementId, "e1");
    assert.deepEqual(asked.map((a) => a.streams[0].text), ["Thinking…", "It stores embeddings."]);
  });

  it("never asks about empty text", async function () {
    useHost();
    const r = await find(["", "   ", "It stores embeddings."]);
    assert.equal(r.element.elementId, "e2");
    assert.deepEqual(asked.map((a) => a.streams[0].text), ["It stores embeddings."]);
  });

  it("returns every match with `all`, first in order as `element`", async function () {
    useHost();
    const r = await find(["embeddings one", "no", "embeddings two"], { all: true });
    assert.deepEqual(r.elements.map((e) => e.elementId), ["e0", "e2"]);
    assert.equal(r.element.elementId, "e0");
  });

  it("refuses elementImage beside it, at once and without asking", async function () {
    useHost();
    const { r, elapsed } = await onFakeClock(() => find(["It stores embeddings."], { elementImage: "button.png", timeout: 5000 }), 0);
    assert.equal(r.error, "Couldn't find an element: `elementText.semanticMatch` can't be combined with `elementImage`.");
    assert.equal(elapsed, 0, "didn't wait out the timeout");
    assert.equal(asked.length, 0);
  });

  it("stops judging once the timeout passes, even partway through a poll", async function () {
    useHost();
    const slow = async ({ streams }) => {
      asked.push({ streams });
      await sleep(200);
      return verdict("neutral", 0.91);
    };
    setHost({ ...previous, semanticMatch: slow });
    // Two 200 ms judgments pass the 300 ms deadline; the other four aren't asked.
    const { r, elapsed } = await onFakeClock(() => find(["one", "two", "three", "four", "five", "six"], { timeout: 300 }));
    assert.equal(asked.length, 2);
    assert.equal(elapsed, 400);
    assert.match(r.error, /^Couldn't find an element whose text entails `semanticMatch` after 300 ms\. Checked 2 texts\./);
  });

  it("with `all`, fails rather than return a partial set when the timeout cuts the judging short", async function () {
    useHost();
    const slow = async ({ streams }) => {
      asked.push({ streams });
      await sleep(200);
      return byWord(streams[0].text);
    };
    setHost({ ...previous, semanticMatch: slow });
    const { r } = await onFakeClock(() => find(["embeddings one", "two", "three", "embeddings four", "five", "six"], { timeout: 300, all: true }));
    assert.equal(r.element, null);
    assert.deepEqual(r.elements, []);
    assert.equal(asked.length, 2);
    assert.equal(r.error, "Couldn't find every element: `elementText.semanticMatch` ran out of time with 4 texts left to judge. Raise `timeout`.");
  });

  it("skips a match that's gone once the judge answers", async function () {
    useHost();
    const driver = { $$: async () => ["It stores embeddings."].map((text, i) => ({ ...element(text, i), isExisting: async () => asked.length === 0 })) };
    const r = await findElementByCriteria({ selector: ".reply", elementText: { semanticMatch: STATEMENT }, driver, timeout: 0 });
    assert.equal(r.element, null);
    assert.equal(asked.length, 1);
  });

  // Past the deadline, an unjudged text is passed over, not the end of the
  // poll: a later candidate whose text has a cached verdict still matches.
  it("past the deadline, still matches a later candidate from the cache", async function () {
    useHost();
    let polls = 0;
    const driver = {
      $$: async () => {
        polls++;
        // Poll 1: the matching reply re-renders, gone once judged. Poll 2: new
        // text that's slow to read, then the reply again, with the same text.
        if (polls === 1) return [{ ...element("It stores embeddings.", 0), isExisting: async () => false }];
        return [{ ...element("Thinking…", 1), getText: async () => (await sleep(400), "Thinking…") }, element("It stores embeddings.", 2)];
      },
    };
    const { r } = await onFakeClock(() => findElementByCriteria({ selector: ".reply", elementText: { semanticMatch: STATEMENT }, driver, timeout: 300 }));
    assert.equal(r.error, null);
    assert.equal(r.element.elementId, "e2");
    assert.deepEqual(asked.map((a) => a.streams[0].text), ["It stores embeddings."]);
  });

  // A streaming reply can change while the judge is out; the old verdict
  // doesn't describe the new text, so the candidate waits for a later poll.
  it("skips a match whose text changed while it was judged", async function () {
    useHost();
    let reads = 0;
    const driver = { $$: async () => [{ ...element("", 0), getText: async () => (reads++ === 0 ? "It stores embeddings." : "It stores nothing.") }] };
    const r = await findElementByCriteria({ selector: ".reply", elementText: { semanticMatch: STATEMENT }, driver, timeout: 0 });
    assert.equal(r.element, null);
    assert.deepEqual(asked.map((a) => a.streams[0].text), ["It stores embeddings."]);
  });

  it("fails past 50 candidates, without asking", async function () {
    useHost();
    const r = await find(Array.from({ length: 51 }, (_, i) => `reply ${i}`));
    assert.equal(r.element, null);
    assert.equal(r.error, "Couldn't find an element: `selector` matched 51 elements, more than the 50 `elementText.semanticMatch` judges. Narrow `selector`.");
    assert.equal(asked.length, 0);
  });

  it("names the narrowing field in the cap message", async function () {
    useHost();
    const driver = fakeDriver(Array.from({ length: 60 }, (_, i) => `reply ${i}`));
    driver.$$ = async () => Array.from({ length: 60 }, (_, i) => ({ ...element(`reply ${i}`, i), getAttribute: async () => "chat" }));
    const r = await findElementByCriteria({ elementTestId: "chat", elementText: { semanticMatch: STATEMENT }, driver, timeout: 0 });
    assert.equal(r.error, "Couldn't find an element: `elementTestId` matched 60 elements, more than the 50 `elementText.semanticMatch` judges. Narrow `elementTestId`.");
  });

  it("describes a miss with the texts checked and the closest verdict", async function () {
    useHost((text) => (text === "close" ? verdict("unsure", 0.62) : verdict("neutral", 0.91)));
    const r = await find(["far", "close"]);
    assert.equal(r.element, null);
    assert.equal(r.error, "Couldn't find an element whose text entails `semanticMatch` after 0 ms. Checked 2 texts. Closest: unsure 0.62.");
  });

  it("a miss with no text to check says so", async function () {
    useHost();
    const r = await find([]);
    assert.equal(r.error, "Couldn't find an element whose text entails `semanticMatch` after 0 ms. Checked 0 texts.");
  });

  it("a model or config error fails the find, naming the cause", async function () {
    useHost(() => ({ failed: "the model isn't a decision model" }));
    const r = await find(["It stores embeddings."], { timeout: 2000 });
    assert.equal(r.error, "Couldn't find an element: the model isn't a decision model.");
  });

  it("a model that can't run fails the find, naming the cause", async function () {
    useHost(() => ({ skipped: "the model couldn't be downloaded" }));
    const r = await find(["It stores embeddings."]);
    assert.equal(r.error, "Couldn't find an element: couldn't run the decision model, because the model couldn't be downloaded.");
  });

  it("a host without the capability fails the find", async function () {
    asked = [];
    setHost({ ...previous, semanticMatch: undefined });
    const r = await find(["It stores embeddings."]);
    assert.equal(r.error, "Couldn't find an element: couldn't run the decision model, because this host can't run one.");
  });

  it("leaves literal and regex elementText as they were", async function () {
    useHost();
    const literal = await findElementByCriteria({ selector: ".reply", elementText: "It stores embeddings.", driver: fakeDriver(["Nope", "It stores embeddings."]), timeout: 0 });
    assert.equal(literal.element.elementId, "e1");
    const regex = await findElementByCriteria({ selector: ".reply", elementText: "/stores emb/", driver: fakeDriver(["Nope", "It stores embeddings."]), timeout: 0 });
    assert.equal(regex.element.elementId, "e1");
    assert.equal(asked.length, 0);
  });
});
