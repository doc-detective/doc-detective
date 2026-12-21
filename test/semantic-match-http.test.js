import assert from "node:assert/strict";
import { httpRequest } from "../dist/core/portable/actions/httpRequest.js";

// response.semanticMatch on httpRequest (ADR 01313), through the portable
// action and a fake host: the host answers the request with `body` and judges
// each entry with `judge(text, statement, name)`.

const verdict = (v, p, stream) => ({
  verdict: v,
  stream,
  probabilities: { entailment: 0, neutral: 0, contradiction: 0, [v === "unsure" ? "entailment" : v]: p },
  provider: "decision",
  model: "m",
  durationMs: 1,
});
// Entails when the text contains the statement's first word, lowercased.
const byWord = (text, statement, name) =>
  text.toLowerCase().includes(statement.split(" ")[0].toLowerCase()) ? verdict("entailment", 0.96, name) : verdict("neutral", 0.91, name);

const fakeHost = (body, judge = byWord, extra = {}) => {
  const asked = [];
  return {
    asked,
    name: "fake",
    env: {},
    http: async () => ({ status: 200, statusText: "OK", headers: {}, data: body }),
    semanticMatch: async ({ statement, streams, config }) => {
      asked.push({ statement, streams });
      return judge(streams[0].text, statement, streams[0].name);
    },
    ...extra,
  };
};

const run = (semanticMatch, host, response = {}) =>
  httpRequest({
    config: { logLevel: "silent" },
    step: { httpRequest: { url: "http://fake.test/ask", response: { ...response, semanticMatch } } },
    host,
  });
const check = (result) => result.assertions.find((a) => a.statement === "$$outputs.semanticMatches == true");

describe("httpRequest response.semanticMatch: shapes (ADR 01313)", function () {
  it("a string judges a string body as is", async function () {
    const host = fakeHost("Paris is the capital.");
    const r = await run("Paris is a capital.", host);
    assert.deepEqual(host.asked[0].streams, [{ name: "body", text: "Paris is the capital." }]);
    assert.equal(r.status, "PASS", r.description);
    assert.equal(r.description, "Returned 200. The response body entails `semanticMatch` (entailment 0.96).");
    assert.equal(r.outputs.semanticMatches, true);
    assert.equal(r.outputs.semanticMatch.verdict, "entailment");
    assert.equal(r.outputs.semanticMatch.stream, "body");
    assert.equal(check(r).result, "PASS");
  });

  it("a string judges a JSON body as indented JSON", async function () {
    const body = { answer: "Paris", n: 1 };
    const host = fakeHost(body);
    await run("Paris is a capital.", host);
    assert.equal(host.asked[0].streams[0].text, JSON.stringify(body, null, 2));
  });

  it("an object judges a string field as is, and an object or array field as indented JSON", async function () {
    const body = { answer: "Paris.", meta: { city: "Paris" }, tags: ["paris", "france"] };
    const host = fakeHost(body);
    const r = await run({ answer: "Paris is it.", meta: "Paris again.", tags: "Paris tagged." }, host);
    assert.deepEqual(
      host.asked.map((a) => a.streams[0]),
      [
        { name: "answer", text: "Paris." },
        { name: "meta", text: JSON.stringify(body.meta, null, 2) },
        { name: "tags", text: JSON.stringify(body.tags, null, 2) },
      ]
    );
    assert.equal(r.status, "PASS", r.description);
    assert.equal(
      r.description,
      "Returned 200. `answer` entails `semanticMatch` (entailment 0.96). `meta` entails `semanticMatch` (entailment 0.96). `tags` entails `semanticMatch` (entailment 0.96)."
    );
    assert.deepEqual(Object.keys(r.outputs.semanticMatch), ["answer", "meta", "tags"]);
    assert.equal(r.outputs.semanticMatch.meta.stream, "meta");
  });

  it("resolves nested and indexed paths as `required` does", async function () {
    const host = fakeHost({ sources: [{ title: "Vector search" }], data: { a: { b: "deep text" } } });
    const r = await run({ "sources[0].title": "Vector pages.", "data.a.b": "Deep down." }, host);
    assert.deepEqual(host.asked.map((a) => a.streams[0].text), ["Vector search", "deep text"]);
    assert.equal(r.status, "PASS", r.description);
  });

  it("a missing path fails its entry, without asking the model", async function () {
    const host = fakeHost({ answer: "Paris." });
    const r = await run({ answer: "Paris.", "sources[0].title": "Names a page." }, host);
    assert.equal(host.asked.length, 1);
    assert.equal(r.status, "FAIL");
    assert.equal(
      r.description,
      "Returned 200. `answer` entails `semanticMatch` (entailment 0.96). Couldn't match `semanticMatch` for `sources[0].title`: the response has no `sources[0].title`."
    );
    assert.deepEqual(r.outputs.semanticMatch["sources[0].title"], { failed: "the response has no `sources[0].title`" });
    assert.equal(r.outputs.semanticMatches, false);
  });

  it("names the field in each verdict's message", async function () {
    const judge = (text, _s, name) =>
      ({ c: verdict("contradiction", 0.94, name), n: verdict("neutral", 0.91, name), u: verdict("unsure", 0.62, name) })[text];
    const r = await run({ a: "Says a.", b: "Says b.", c: "Says c." }, fakeHost({ a: "c", b: "n", c: "u" }, judge));
    assert.equal(
      r.description,
      "Returned 200. Couldn't match `semanticMatch` for `a`: it says the opposite (contradiction 0.94). Couldn't match `semanticMatch` for `b`: it doesn't say it (neutral 0.91). Couldn't tell whether `c` entails `semanticMatch`: no verdict reached 0.8 (entailment 0.62)."
    );
  });

  it("names the response body in the string form's messages", async function () {
    for (const [v, p, message] of [
      ["contradiction", 0.94, "Couldn't match `semanticMatch`: the response body says the opposite (contradiction 0.94)."],
      ["neutral", 0.91, "Couldn't match `semanticMatch`: the response body doesn't say it (neutral 0.91)."],
      ["unsure", 0.62, "Couldn't tell whether the response body entails `semanticMatch`: no verdict reached 0.8 (entailment 0.62)."],
    ]) {
      const r = await run("Says it.", fakeHost("text", (_t, _s, name) => verdict(v, p, name)));
      assert.equal(r.description, `Returned 200. ${message}`);
    }
  });

  it("a failed entry's cause is named", async function () {
    const r = await run("Says it.", fakeHost("text", () => ({ failed: "the model isn't a decision model" })));
    assert.equal(r.status, "FAIL");
    assert.equal(r.description, "Returned 200. Couldn't match `semanticMatch`: the model isn't a decision model.");
    assert.deepEqual(r.outputs.semanticMatch, { failed: "the model isn't a decision model" });
  });

  it("judges a mocked response's body", async function () {
    const host = fakeHost("unused");
    host.http = async () => assert.fail("a mock sends nothing");
    host.openApi = {
      loadDescription: async () => ({}),
      getOperation: () => ({
        method: "post",
        path: "/ask",
        example: { url: "http://fake.test/ask", request: {}, response: {} },
        definition: { responses: { 200: {} } },
        schemas: {},
      }),
    };
    const r = await httpRequest({
      config: { logLevel: "silent" },
      step: {
        httpRequest: {
          url: "http://fake.test/ask",
          openApi: { descriptionPath: "ask.yaml", operationId: "ask", mockResponse: true },
          response: { body: { answer: "Paris is the capital." }, semanticMatch: { answer: "Paris is a capital." } },
        },
      },
      host,
    });
    assert.equal(r.status, "PASS", r.description);
    assert.deepEqual(host.asked[0].streams, [{ name: "answer", text: "Paris is the capital." }]);
  });
});

describe("httpRequest response.semanticMatch: the aggregate (ADR 01313)", function () {
  const mixed = (map) => (text, _s, name) => map[text](name);
  const pass = (n) => verdict("entailment", 0.96, n);
  const unsure = (n) => verdict("unsure", 0.62, n);
  const skip = () => ({ skipped: "the model couldn't be downloaded" });
  const fail = () => ({ failed: "the model isn't a decision model" });
  const body = { p: "p", u: "u", s: "s", f: "f" };
  const cases = [
    [["p", "u", "f", "s"], "FAIL", "FAIL"],
    [["p", "u", "s"], "WARNING", "WARNING"],
    [["p", "s"], "SKIPPED", "PASS"],
    [["p"], "PASS", "PASS"],
  ];
  for (const [keys, record, step] of cases) {
    it(`${keys.join(" + ")}: the check is ${record}, the step ${step}`, async function () {
      const statements = Object.fromEntries(keys.map((k) => [k, `Says ${k}.`]));
      const r = await run(statements, fakeHost(body, mixed({ p: pass, u: unsure, s: skip, f: fail })));
      assert.equal(check(r).result, record);
      assert.equal(r.status, step);
      assert.equal(r.outputs.semanticMatches, record === "PASS");
    });
  }

  it("says a skip once, however many entries skipped", async function () {
    const r = await run({ a: "Says a.", b: "Says b." }, fakeHost({ a: "x", b: "y" }, skip));
    assert.equal(r.description, "Returned 200. Skipped: couldn't run the decision model, because the model couldn't be downloaded.");
    assert.deepEqual(r.outputs.semanticMatch, { a: skip(), b: skip() });
  });

  // A skip's cause is the machine's (a failed install, a dead server), so the
  // rest of the entries reuse it instead of paying for it again.
  it("asks the host once after a skip, and reuses the skip for the rest", async function () {
    const host = fakeHost({ a: "x", b: "y", c: "z" }, skip);
    const r = await run({ a: "Says a.", b: "Says b.", c: "Says c." }, host);
    assert.equal(host.asked.length, 1);
    assert.deepEqual(r.outputs.semanticMatch, { a: skip(), b: skip(), c: skip() });
    assert.equal(check(r).result, "SKIPPED");
  });

  // The host answers empty text `neutral` without a model (ADR 01312), so an
  // earlier skip must not hide that failure, whatever the key order.
  for (const keys of [["name", "bio"], ["bio", "name"]]) {
    it(`an empty field fails beside a skipped one: ${keys.join(", ")}`, async function () {
      const host = fakeHost({ name: "Ada", bio: "" }, (text, _s, name) => (text === "" ? verdict("neutral", 1, name) : skip()));
      const r = await run(Object.fromEntries(keys.map((k) => [k, "Describes her work."])), host);
      assert.equal(check(r).result, "FAIL");
      assert.equal(r.status, "FAIL");
      assert.equal(r.outputs.semanticMatch.bio.verdict, "neutral");
      assert.deepEqual(r.outputs.semanticMatch.name, skip());
    });
  }

  it("isn't asked when the status code already failed", async function () {
    const host = fakeHost("text");
    host.http = async () => ({ status: 500, statusText: "Error", headers: {}, data: "text" });
    const r = await run("Says it.", host);
    assert.equal(host.asked.length, 0);
    assert.equal(r.status, "FAIL");
    assert.equal(check(r).result, "SKIPPED");
  });

  it("isn't asked when `required` already failed", async function () {
    const host = fakeHost({ answer: "Paris." });
    const r = await run({ answer: "Names Paris." }, host, { required: ["missing"] });
    assert.equal(host.asked.length, 0);
    assert.equal(r.status, "FAIL");
    assert.equal(check(r).result, "SKIPPED");
  });

  it("judges a `__proto__` path as a field, never as the map's prototype", async function () {
    const host = fakeHost({ answer: "Paris." });
    const r = await run(JSON.parse('{"__proto__": "Names Paris."}'), host);
    assert.equal(r.status, "FAIL", r.description);
    assert.ok(Object.keys(r.outputs.semanticMatch).includes("__proto__"));
  });
});

describe("httpRequest response.semanticMatch: hosts (ADR 01313)", function () {
  it("a host without the capability records the check SKIPPED, and the step passes on its status", async function () {
    const host = fakeHost("text");
    delete host.semanticMatch;
    const r = await run("Says it.", host);
    assert.equal(r.status, "PASS", r.description);
    assert.equal(check(r).result, "SKIPPED");
    assert.equal(r.description, "Returned 200. Skipped: couldn't run the decision model, because this host can't run one.");
    assert.deepEqual(r.outputs.semanticMatch, { skipped: "this host can't run one" });
  });

  it("a host that throws fails the entry, naming no raw error", async function () {
    const host = fakeHost("text", () => {
      throw new TypeError("boom");
    });
    const r = await run("Says it.", host);
    assert.equal(r.status, "FAIL");
    assert.equal(r.description, "Returned 200. Couldn't match `semanticMatch`: an unexpected error stopped the check.");
  });
});
