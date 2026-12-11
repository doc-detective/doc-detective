// The editor's local server (ADR 01270).
import assert from "node:assert/strict";

let startEditorServer;

describe("recorder editor server", function () {
  let editor;
  before(async function () {
    ({ startEditorServer } = await import("../dist/recorder/server.js"));
  });
  beforeEach(async () => (editor = await startEditorServer({ output: "/work/recording.spec.json" })));
  afterEach(() => editor.close());

  const api = (path, { token = editor.token, body } = {}) =>
    fetch(new URL(path, editor.url), {
      method: body === undefined ? "GET" : "POST",
      headers: { "x-dd-token": token, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it("listens on 127.0.0.1 and puts the token in the editor URL", function () {
    const url = new URL(editor.url);
    assert.equal(url.hostname, "127.0.0.1");
    assert.equal(url.searchParams.get("token"), editor.token);
    assert.ok(editor.token.length >= 32);
  });

  it("refuses API calls without the token", async function () {
    for (const token of ["", "wrong"]) assert.equal((await api("/api/state", { token })).status, 403);
    assert.equal((await api("/api/save", { token: "wrong", body: { tests: [] } })).status, 403);
  });

  it("refuses a token of the right length in characters but not in bytes", async function () {
    // 48 two-byte characters: same .length as the hex token, twice its bytes.
    const res = await api("/api/state", { token: "\u00f1".repeat(editor.token.length) });
    assert.equal(res.status, 403);
    assert.equal((await api("/api/state")).status, 200);
  });

  it("refuses a body over 1 MB with 413", async function () {
    const res = await api("/api/draft", { body: { big: "x".repeat(1_100_000) } });
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { message: "Couldn't read the request: it's larger than 1 MB." });
    assert.equal(editor.draft(), null);
  });

  it("serves the recorder page and its scripts, and nothing else", async function () {
    for (const [path, type] of [
      ["/", "text/html"],
      ["/editor.js", "text/javascript"],
      ["/host.js", "text/javascript"],
      ["/recorder.js", "text/javascript"],
    ]) {
      const res = await fetch(new URL(path, editor.url));
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("content-type"), new RegExp(type), path);
    }
    const recorder = await (await fetch(new URL("/recorder.js", editor.url))).text();
    for (const fn of ["eventsToSteps", "suggestUses", "actionsFor"]) assert.match(recorder, new RegExp(`var ${fn} =`));
    assert.match(await (await fetch(new URL("/editor.js", editor.url))).text(), /dd-test-editor/);
    assert.equal((await fetch(new URL("/../package.json", editor.url))).status, 404);
  });

  it("reports state, and separates picks from recorded events", async function () {
    editor.addEvents([
      { type: "navigate", url: "http://a/" },
      { type: "pick", element: { tag: "button", locators: [] } },
    ]);
    const state = await (await api("/api/state")).json();
    assert.deepEqual(state.events, [{ type: "navigate", url: "http://a/" }]);
    assert.deepEqual(state.pick, { id: 1, element: { tag: "button", locators: [] } });
    assert.equal(state.output, "/work/recording.spec.json");
    assert.equal(state.recording, true);
  });

  it("returns only the events after `since`, with the total", async function () {
    editor.addEvents([{ type: "navigate", url: "http://a/" }, { type: "click", n: 1 }]);
    let state = await (await api("/api/state?since=0")).json();
    assert.equal(state.events.length, 2);
    assert.equal(state.total, 2);
    editor.addEvents([{ type: "click", n: 2 }]);
    state = await (await api("/api/state?since=2")).json();
    assert.deepEqual(state.events, [{ type: "click", n: 2 }]);
    assert.equal(state.total, 3);
    state = await (await api("/api/state?since=3")).json();
    assert.deepEqual(state.events, []);
  });

  it("reports recording: false after stop()", async function () {
    editor.stop();
    assert.equal((await (await api("/api/state")).json()).recording, false);
  });

  it("queues a pick request until taken", async function () {
    assert.equal(editor.takePickRequest(), false);
    assert.equal((await api("/api/pick", { body: {} })).status, 200);
    assert.equal(editor.takePickRequest(), true);
    assert.equal(editor.takePickRequest(), false);
  });

  it("keeps the latest draft", async function () {
    const spec = { tests: [{ steps: [{ goTo: "http://a/" }] }] };
    await api("/api/draft", { body: spec });
    assert.deepEqual(editor.draft(), spec);
  });

  it("saves a valid spec and resolves `saved`", async function () {
    const spec = { tests: [{ steps: [{ goTo: "http://a/" }] }] };
    const res = await api("/api/save", { body: spec });
    assert.equal(res.status, 200);
    assert.deepEqual(await editor.saved, spec);
  });

  it("answers bad JSON with 400 and an unknown API with 404", async function () {
    let res = await fetch(new URL("/api/draft", editor.url), {
      method: "POST",
      headers: { "x-dd-token": editor.token },
      body: "{nope",
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { message: "Couldn't read the request: it isn't JSON." });
    res = await api("/api/nothing");
    assert.equal(res.status, 404);
  });

  it("refuses an empty or invalid spec with a message", async function () {
    let res = await api("/api/save", { body: { tests: [{ steps: [] }] } });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { message: "Couldn't save: the test has no steps." });
    res = await api("/api/save", { body: { tests: [{ steps: [{ goTo: 5 }] }] } });
    assert.equal(res.status, 400);
    assert.match((await res.json()).message, /^Couldn't save: the test isn't valid\. .+\.$/);
  });
});
