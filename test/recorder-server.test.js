// The editor's local server (ADR 01270).
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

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

  it("refuses cross-origin API calls even with the token", async function () {
    const { port } = new URL(editor.url);
    const own = `http://127.0.0.1:${port}`;
    // Raw requests, so the test controls the Host, Origin, and Sec-Fetch-Site headers.
    const call = (headers) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          { host: "127.0.0.1", port, path: "/api/state", headers: { "x-dd-token": editor.token, ...headers } },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          }
        );
        req.on("error", reject);
        req.end();
      });
    for (const headers of [
      { origin: "http://evil.example" },
      { origin: "null" },
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
      { host: "evil.example" },
      { host: `localhost:${port}` },
    ])
      assert.equal(await call(headers), 403, JSON.stringify(headers));
    for (const headers of [{}, { origin: own, "sec-fetch-site": "same-origin" }, { "sec-fetch-site": "none" }])
      assert.equal(await call(headers), 200, JSON.stringify(headers));
  });

  it("sends no referrer from its pages", async function () {
    for (const path of ["/", "/host.js", "/api/state"]) {
      const res = path.startsWith("/api/") ? await api(path) : await fetch(new URL(path, editor.url));
      assert.equal(res.headers.get("referrer-policy"), "no-referrer", path);
    }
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
    // A negative `since` counts from the start, not from the end.
    state = await (await api("/api/state?since=-1")).json();
    assert.equal(state.events.length, 3);
  });

  it("reports recording: false after stop()", async function () {
    editor.stop();
    assert.equal((await (await api("/api/state")).json()).recording, false);
  });

  it("reports each notice once, with a new id (ADR 01289)", async function () {
    assert.equal((await (await api("/api/state")).json()).notice, null);
    editor.notice("Recording in a new tab: Receipt.");
    editor.notice("Recording in the first tab.");
    assert.deepEqual((await (await api("/api/state")).json()).notice, { id: 2, text: "Recording in the first tab." });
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

  it("runs a step through the recording's `run`, and says so in state (ADR 01283)", async function () {
    // Without `run`, as in the extension, there's nothing to run steps with.
    assert.equal((await (await api("/api/state")).json()).run, false);
    assert.equal((await api("/api/run", { body: { step: { find: "Go" } } })).status, 404);
    const ran = [];
    let given;
    const server = await startEditorServer({
      output: "/work/recording.spec.json",
      run: async (step, options) => ((given = options), ran.push(options?.tryIt ? { ...step, tryIt: true } : step), step.find === "Go" ? { ok: true } : { ok: false, message: "Couldn't run the step. Couldn't find element `Nope`." }),
    });
    try {
      const call = (p, body) =>
        fetch(new URL(p, server.url), {
          method: body === undefined ? "GET" : "POST",
          headers: { "x-dd-token": server.token, "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        }).then((r) => r.json());
      assert.equal((await call("/api/state")).run, true);
      assert.deepEqual(await call("/api/run", { step: { find: "Go" } }), { ok: true });
      assert.deepEqual(await call("/api/run", { step: { find: "Nope" } }), { ok: false, message: "Couldn't run the step. Couldn't find element `Nope`." });
      // Try it says so, since its step isn't in the test.
      assert.deepEqual(await call("/api/run", { step: { find: "Go" }, tryIt: true }), { ok: true });
      // And which test the window shows, for the test's own `openApi` (ADR 01297).
      await call("/api/run", { step: { find: "Go" }, test: 1 });
      assert.deepEqual(given, { test: 1 });
      assert.deepEqual(ran, [{ find: "Go" }, { find: "Nope" }, { find: "Go", tryIt: true }, { find: "Go" }]);
    } finally {
      await server.close();
    }
  });

  it("forwards `/api/inspect` requests to the inspect session, with the token", async function () {
    const requests = [];
    const inspect = { handle: async (r) => (requests.push(r), { ok: true, result: { op: r.op } }) };
    const server = await startEditorServer({ output: "/work/inspection.spec.json", inspect });
    try {
      const call = (token) =>
        fetch(new URL("/api/inspect", server.url), {
          method: "POST",
          headers: { "x-dd-token": token, "content-type": "application/json" },
          body: JSON.stringify({ op: "tree" }),
        });
      assert.equal((await call("wrong")).status, 403);
      const res = await call(server.token);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true, result: { op: "tree" } });
      assert.deepEqual(requests, [{ op: "tree" }]);
    } finally {
      await server.close();
    }
    // Without a session, there's no inspect API.
    assert.equal((await api("/api/inspect", { body: { op: "tree" } })).status, 404);
  });

  it("reports record mode without an inspect session", async function () {
    const state = await (await api("/api/state")).json();
    assert.equal(state.mode, "record");
    assert.equal(state.surfaces, undefined);
  });

  describe("with an inspect session", function () {
    let server, requests, shot;
    beforeEach(async () => {
      requests = [];
      shot = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dd-server-shot-")), "s.png");
      fs.writeFileSync(shot, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const inspect = {
        surfaces: () => [{ name: "charmap", kind: "app", platform: "windows" }],
        handle: async (r) => {
          requests.push(r);
          if (r.op === "screenshot") return r.surface === "gone" ? { ok: false, message: "Couldn't find surface `gone`." } : { ok: true, result: { path: shot } };
          if (r.op === "save") return r.spec ? { ok: true, result: { output: "/work/i.spec.json", steps: 1 } } : { ok: false, message: "Couldn't save: the test has no steps." };
          return { ok: true, result: {} };
        },
      };
      server = await startEditorServer({ output: "/work/inspection.spec.json", inspect });
    });
    afterEach(async () => {
      await server.close();
      fs.rmSync(path.dirname(shot), { recursive: true, force: true });
    });
    const call = (p, { token = server.token, body } = {}) =>
      fetch(new URL(p, server.url), {
        method: body === undefined ? "GET" : "POST",
        headers: { "x-dd-token": token, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    it("reports inspect mode and the session's surfaces", async function () {
      const state = await (await call("/api/state")).json();
      assert.equal(state.mode, "inspect");
      assert.deepEqual(state.surfaces, [{ name: "charmap", kind: "app", platform: "windows" }]);
    });

    it("serves a surface's screenshot as a PNG, with the token", async function () {
      assert.equal((await call("/api/screenshot?surface=charmap", { token: "wrong" })).status, 403);
      const res = await call("/api/screenshot?surface=charmap");
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), "image/png");
      assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0x89, 0x50, 0x4e, 0x47]);
      assert.deepEqual(requests.at(-1), { op: "screenshot", surface: "charmap" });
      const bad = await call("/api/screenshot?surface=gone");
      assert.equal(bad.status, 400);
      assert.deepEqual(await bad.json(), { message: "Couldn't find surface `gone`." });
    });

    it("resolves `saved` when the page saves through the session", async function () {
      const spec = { tests: [{ steps: [{ find: { elementText: "Select" } }] }] };
      assert.equal((await (await call("/api/inspect", { body: { op: "save" } })).json()).ok, false);
      const res = await (await call("/api/inspect", { body: { op: "save", spec } })).json();
      assert.equal(res.ok, true);
      assert.deepEqual(await server.saved, spec);
    });
  });

  it("serves the hit test for the page", async function () {
    const recorder = await (await fetch(new URL("/recorder.js", editor.url))).text();
    for (const fn of ["flatten", "hitTest", "passwordVariables", "variablesNotice"]) assert.match(recorder, new RegExp(`var ${fn} =`));
  });

  it("reports an app recording as inspect mode that's recording (ADR 01272)", async function () {
    const inspect = { surfaces: () => [], handle: async () => ({ ok: true, result: {} }) };
    const server = await startEditorServer({ output: "/work/recording.spec.json", inspect, recording: true });
    try {
      const state = await (await fetch(new URL("/api/state", server.url), { headers: { "x-dd-token": server.token } })).json();
      assert.equal(state.mode, "inspect");
      assert.equal(state.recording, true);
    } finally {
      await server.close();
    }
  });

  it("gives the page the session's locator keys", async function () {
    const { LOCATOR_KEYS } = await import("../dist/recorder/inspect/tree.js");
    const recorder = await (await fetch(new URL("/recorder.js", editor.url))).text();
    assert.ok(recorder.includes(`var LOCATOR_KEYS = ${JSON.stringify(LOCATOR_KEYS)};`));
  });

  it("gives the page run control and the opened spec (ADR 01284)", async function () {
    const recorder = await (await fetch(new URL("/recorder.js", editor.url))).text();
    for (const fn of ["createRunControl", "openingSteps", "testChoices"]) assert.match(recorder, new RegExp(`var ${fn} =`));
    // The page's copies run on their own: no module names left unbound.
    const { createRunControl, openingSteps, testChoices } = new Function(`${recorder}; return { createRunControl, openingSteps, testChoices };`)();
    const control = createRunControl({ steps: () => [{ goTo: "a" }, { find: "b" }], runStep: async () => ({ status: "PASS" }) });
    assert.deepEqual(await control.run({ to: openingSteps([{ goTo: "a" }, { find: "b" }]) }), { status: "paused", next: 1, ran: [{ index: 0, status: "PASS" }] });
    await assert.rejects(control.run({ to: 9 }), /Couldn't run `run`: the test has no step 9\./);
    assert.equal(testChoices({ tests: [{ steps: [] }] })[0].label, "Test 1");

    assert.equal((await (await api("/api/state")).json()).opened, undefined);
    const opened = { spec: { tests: [{ testId: "cart", steps: [{ goTo: "http://a/" }] }] }, test: null };
    const server = await startEditorServer({ output: "/work/cart.spec.json", opened });
    try {
      const state = await (await fetch(new URL("/api/state", server.url), { headers: { "x-dd-token": server.token } })).json();
      assert.deepEqual(state.opened, opened);
    } finally {
      await server.close();
    }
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
