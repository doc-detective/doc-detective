// The browser extension runs the same recorder code as the CLI (ADR 01269).
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

describe("recorder extension build", function () {
  const out = "extension/generated/recorder.js";

  before(function () {
    execFileSync(process.execPath, ["extension/build.mjs"]);
  });

  it("generates the shared recorder from the compiled CLI modules", async function () {
    const { installRecorder } = await import("../dist/recorder/capture.js");
    const { eventsToSteps } = await import("../dist/recorder/steps.js");
    const code = fs.readFileSync(out, "utf8");
    assert.ok(code.includes(installRecorder.toString()));
    assert.ok(code.includes(eventsToSteps.toString()));
  });

  it("evaluates as a classic script exposing both functions", function () {
    const ctx = vm.createContext({});
    vm.runInContext(fs.readFileSync(out, "utf8"), ctx);
    assert.equal(typeof ctx.installRecorder, "function");
    assert.deepEqual(
      JSON.parse(JSON.stringify(ctx.eventsToSteps([{ type: "navigate", url: "http://a/" }]))),
      [{ goTo: "http://a/" }]
    );
  });

  it("keeps recording after a storage write fails", async function () {
    let store = { tabId: 7, events: [] };
    let failNext = true;
    let listener;
    const chrome = {
      storage: {
        session: {
          get: async (defaults) => ({ ...defaults, ...store }),
          set: async (value) => {
            if (failNext) {
              failNext = false;
              throw new Error("quota");
            }
            store = { ...store, ...value };
          },
        },
      },
      runtime: { onMessage: { addListener: (fn) => (listener = fn) } },
      tabs: { sendMessage: async () => {} },
    };
    const ctx = vm.createContext({ chrome, console: { error() {} } });
    vm.runInContext(fs.readFileSync("extension/background.js", "utf8"), ctx);
    const send = (message) =>
      new Promise((resolve) => listener(message, { tab: { id: 7 } }, resolve));
    await send({ type: "dd-event", event: { type: "click", n: 1 } });
    await send({ type: "dd-event", event: { type: "click", n: 2 } });
    const state = await send({ type: "dd-get" });
    assert.deepEqual(JSON.parse(JSON.stringify(state.events.map((e) => e.n))), [2]);
  });

  // background.js in a VM with fake chrome APIs. `tabMessage` answers
  // chrome.tabs.sendMessage.
  // `failWrites`: how many of the next storage writes reject.
  // `writeGate`: a promise every storage write waits on.
  function loadBackground({ store = { tabId: null, events: [] }, tabMessage = async () => ({ ok: true }), get, failWrites = 0, writeGate, failWriteAt } = {}) {
    let listener;
    const chrome = {
      storage: {
        session: {
          get: async (defaults) => (get ? get(defaults, store) : { ...defaults, ...store }),
          set: async (value) => {
            await writeGate;
            if (failWrites-- > 0 || --failWriteAt === 0) throw new Error("quota");
            store = { ...store, ...value };
          },
        },
      },
      runtime: { onMessage: { addListener: (fn) => (listener = fn) } },
      tabs: { sendMessage: tabMessage },
    };
    vm.runInContext(fs.readFileSync("extension/background.js", "utf8"), vm.createContext({ chrome, console: { error() {} } }));
    const send = (message, tabId = 7) =>
      new Promise((resolve) => listener(message, { tab: { id: tabId } }, (r) => resolve(JSON.parse(JSON.stringify(r ?? null)))));
    return { send, store: () => store };
  }

  it("doesn't start recording a tab whose page has no recorder, and says to reload it", async function () {
    const bg = loadBackground({
      tabMessage: async () => {
        throw new Error("Could not establish connection. Receiving end does not exist.");
      },
    });
    const reply = await bg.send({ type: "dd-start", tabId: 7 });
    assert.equal(reply.error, "Couldn't start recording on this page. Reload the page, then click Start recording again.");
    assert.equal(bg.store().tabId, null);
  });

  const STORAGE_ERROR = "Couldn't read or save the recording.";

  it("answers a failed start write with an error, and Stop and dd-get still work", async function () {
    const bg = loadBackground({ failWrites: 1 });
    assert.deepEqual(await bg.send({ type: "dd-start", tabId: 7 }), { error: STORAGE_ERROR });
    assert.deepEqual(await bg.send({ type: "dd-stop" }), null);
    assert.equal((await bg.send({ type: "dd-get" })).tabId, null);
  });

  it("answers a dropped event and a failed stop write with an error", async function () {
    const bg = loadBackground({ store: { tabId: 7, events: [] }, failWrites: 2 });
    assert.deepEqual(await bg.send({ type: "dd-event", event: { type: "click" } }), { error: STORAGE_ERROR });
    assert.deepEqual(await bg.send({ type: "dd-stop" }), { error: STORAGE_ERROR });
    assert.deepEqual(await bg.send({ type: "dd-stop" }), null);
    assert.deepEqual(await bg.send({ type: "dd-get" }), { tabId: null, events: [], draft: null });
  });

  it("keeps an edited test until the next Start", async function () {
    const bg = loadBackground();
    await bg.send({ type: "dd-draft", draft: "edited" });
    assert.equal((await bg.send({ type: "dd-get" })).draft, "edited");
    await bg.send({ type: "dd-start", tabId: 7 });
    assert.equal((await bg.send({ type: "dd-get" })).draft, null);
  });

  it("popup saves edits and shows them when reopened", async function () {
    const sent = [];
    const open = async (state) => {
      const els = {};
      const document = { getElementById: (id) => (els[id] ??= { id, textContent: "", value: "" }) };
      const chrome = { runtime: { sendMessage: async (m) => (sent.push(m), m.type === "dd-get" ? state : {}) } };
      vm.runInContext(
        fs.readFileSync("extension/popup.js", "utf8"),
        vm.createContext({ chrome, document, window: {}, eventsToSteps: () => [], JSON })
      );
      await new Promise((r) => setTimeout(r, 10));
      return els;
    };
    const els = await open({ tabId: null, events: [], draft: null });
    els.spec.value = "edited";
    await els.spec.oninput();
    assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), { type: "dd-draft", draft: "edited" });
    assert.equal((await open({ tabId: null, events: [], draft: "edited" })).spec.value, "edited");
  });

  it("keeps the saved draft when Start fails", async function () {
    const bg = loadBackground({
      store: { tabId: null, events: [], draft: "edited" },
      tabMessage: async () => {
        throw new Error("Receiving end does not exist.");
      },
    });
    assert.ok((await bg.send({ type: "dd-start", tabId: 7 })).error);
    assert.equal((await bg.send({ type: "dd-get" })).draft, "edited");
  });

  it("answers dd-status after pending writes, so a page loading during Stop doesn't restart capture", async function () {
    let release;
    const gate = new Promise((r) => (release = r));
    // Stop's clear is held until dd-status has been asked.
    const bg = loadBackground({ store: { tabId: 7, events: [] }, writeGate: gate });
    const stop = bg.send({ type: "dd-stop" }, 7);
    await new Promise((r) => setTimeout(r, 5));
    const status = bg.send({ type: "dd-status" }, 7);
    setTimeout(release, 20);
    await stop;
    assert.deepEqual(await status, { recordingThisTab: false });
  });

  it("popup says when an edit couldn't be saved, and clears it on the next save", async function () {
    const els = {};
    const document = { getElementById: (id) => (els[id] ??= { id, textContent: "", value: "" }) };
    let draftReply = { error: STORAGE_ERROR };
    const chrome = {
      runtime: { sendMessage: async (m) => (m.type === "dd-get" ? { tabId: null, events: [], draft: null } : draftReply) },
    };
    vm.runInContext(
      fs.readFileSync("extension/popup.js", "utf8"),
      vm.createContext({ chrome, document, window: {}, eventsToSteps: () => [], JSON })
    );
    await new Promise((r) => setTimeout(r, 10));
    await els.spec.oninput();
    assert.equal(els.status.textContent, "Couldn't save your edit. Copy or download the test before closing.");
    draftReply = {};
    await els.spec.oninput();
    assert.equal(els.status.textContent, "Not recording.");
  });

  it("undoes Start, capture included, when clearing the draft fails", async function () {
    const toTab = [];
    // The first write (start) succeeds; the second (clearing the draft) fails.
    const bg = loadBackground({
      store: { tabId: null, events: [{ type: "click", n: 1 }], draft: "edited" },
      failWriteAt: 2,
      tabMessage: async (_tab, m) => (toTab.push(m.type), { ok: true }),
    });
    assert.deepEqual(await bg.send({ type: "dd-start", tabId: 7 }), { error: STORAGE_ERROR });
    assert.deepEqual(toTab, ["dd-start", "dd-stop"]);
    assert.deepEqual(JSON.parse(JSON.stringify(bg.store())), {
      tabId: null,
      events: [{ type: "click", n: 1 }],
      draft: "edited",
    });
  });

  it("keeps the draft when Start fails and its rollback write fails too", async function () {
    const bg = loadBackground({
      store: { tabId: null, events: [], draft: "edited" },
      failWriteAt: 2,
      tabMessage: async () => {
        throw new Error("Receiving end does not exist.");
      },
    });
    assert.ok((await bg.send({ type: "dd-start", tabId: 7 })).error);
    assert.equal(bg.store().draft, "edited");
  });

  it("popup keeps the unsaved-edit warning next to a later Start error", async function () {
    const els = {};
    const document = { getElementById: (id) => (els[id] ??= { id, textContent: "", value: "" }) };
    const START = "Couldn't start recording on this page. Reload the page, then click Start recording again.";
    const chrome = {
      runtime: {
        sendMessage: async (m) =>
          m.type === "dd-get" ? { tabId: null, events: [], draft: null } : { error: m.type === "dd-start" ? START : STORAGE_ERROR },
      },
      tabs: { query: async () => [{ id: 7 }] },
    };
    vm.runInContext(
      fs.readFileSync("extension/popup.js", "utf8"),
      vm.createContext({ chrome, document, window: { close() {} }, eventsToSteps: () => [], JSON })
    );
    await new Promise((r) => setTimeout(r, 10));
    await els.spec.oninput();
    await els.start.onclick();
    assert.equal(els.status.textContent, `${START} Couldn't save your edit. Copy or download the test before closing.`);
  });

  it("popup reports a worker that rejects Start or Stop, and a denied copy", async function () {
    const els = {};
    const document = { getElementById: (id) => (els[id] ??= { id, textContent: "", value: "" }) };
    const chrome = {
      runtime: {
        sendMessage: async (m) => {
          if (m.type === "dd-get") return { tabId: null, events: [], draft: null };
          throw new Error("Could not establish connection.");
        },
      },
      tabs: { query: async () => [{ id: 7 }] },
    };
    const navigator = { clipboard: { writeText: async () => Promise.reject(new Error("denied")) } };
    vm.runInContext(
      fs.readFileSync("extension/popup.js", "utf8"),
      vm.createContext({ chrome, document, navigator, window: { close() {} }, eventsToSteps: () => [], JSON })
    );
    await new Promise((r) => setTimeout(r, 10));
    const REACH = "Couldn't reach the recorder. Close this window and open it again.";
    await els.start.onclick();
    assert.equal(els.status.textContent, REACH);
    els.status.textContent = "";
    await els.stop.onclick();
    assert.equal(els.status.textContent, REACH);
    await els.copy.onclick();
    assert.equal(els.status.textContent, "Couldn't copy the test. Use Download instead.");
  });

  it("popup shows a Stop error", async function () {
    const els = {};
    const document = { getElementById: (id) => (els[id] ??= { id, textContent: "" }) };
    const replies = { "dd-get": { tabId: 7, events: [] }, "dd-stop": { error: STORAGE_ERROR } };
    const chrome = { runtime: { sendMessage: async (m) => replies[m.type] } };
    vm.runInContext(
      fs.readFileSync("extension/popup.js", "utf8"),
      vm.createContext({ chrome, document, window: {}, eventsToSteps: () => [], JSON })
    );
    await new Promise((r) => setTimeout(r, 10));
    await els.stop.onclick();
    assert.equal(els.status.textContent, STORAGE_ERROR);
  });

  it("starts recording when the page's recorder answers", async function () {
    const bg = loadBackground();
    assert.deepEqual(await bg.send({ type: "dd-start", tabId: 7 }), {});
    assert.equal(bg.store().tabId, 7);
  });

  it("checks which tab owns the recording when it appends, not before", async function () {
    let release;
    const gate = new Promise((r) => (release = r));
    let calls = 0;
    const bg = loadBackground({
      store: { tabId: 7, events: [] },
      // The first read (the old tab's event) stalls until a Start for tab 9
      // lands, then returns what it read.
      get: async (defaults, current) => {
        const snapshot = { ...defaults, ...current };
        if (calls++ === 0) await gate;
        return snapshot;
      },
    });
    const event = bg.send({ type: "dd-event", event: { type: "click" } }, 7);
    const start = bg.send({ type: "dd-start", tabId: 9 }, 9);
    setTimeout(release, 20);
    await Promise.all([event, start]);
    assert.deepEqual((await bg.send({ type: "dd-get" }, 9)).events, []);
  });

  it("answers dd-get with an error when storage can't be read", async function () {
    const bg = loadBackground({
      get: async () => {
        throw new Error("storage unavailable");
      },
    });
    assert.equal((await bg.send({ type: "dd-get" })).error, "Couldn't read or save the recording.");
  });

  it("content script acknowledges dd-start so the worker knows it's listening", function () {
    let listener;
    let started = 0;
    const chrome = {
      runtime: { onMessage: { addListener: (fn) => (listener = fn) }, sendMessage: async () => ({}) },
    };
    vm.runInContext(
      fs.readFileSync("extension/content.js", "utf8"),
      vm.createContext({ chrome, installRecorder: () => started++, window: {} })
    );
    let reply;
    listener({ type: "dd-start" }, {}, (r) => (reply = r));
    assert.equal(started, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(reply)), { ok: true });
  });

  it("popup makes the test read-only while recording and shows a start error", async function () {
    const els = {};
    const document = { getElementById: (id) => (els[id] ??= { id, disabled: false, readOnly: false, textContent: "", value: "" }) };
    const replies = { "dd-get": { tabId: 7, events: [] }, "dd-start": { error: "Couldn't start recording on this page. Reload the page, then click Start recording again." } };
    let closed = false;
    const chrome = {
      runtime: { sendMessage: async (m) => replies[m.type] },
      tabs: { query: async () => [{ id: 7 }] },
    };
    const ctx = vm.createContext({ chrome, document, window: { close: () => (closed = true) }, eventsToSteps: () => [], JSON });
    vm.runInContext(fs.readFileSync("extension/popup.js", "utf8"), ctx);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(els.spec.readOnly, true);
    replies["dd-get"] = { tabId: null, events: [] };
    await els.start.onclick();
    assert.equal(closed, false);
    assert.equal(els.status.textContent, replies["dd-start"].error);
  });

  it("popup says so when the worker can't be reached", async function () {
    const els = {};
    const document = { getElementById: (id) => (els[id] ??= { id, textContent: "" }) };
    const chrome = {
      runtime: {
        sendMessage: async () => {
          throw new Error("Could not establish connection. Receiving end does not exist.");
        },
      },
    };
    vm.runInContext(fs.readFileSync("extension/popup.js", "utf8"), vm.createContext({ chrome, document, window: {} }));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(els.status.textContent, "Couldn't reach the recorder. Close this window and open it again.");
  });

  it("has a valid MV3 manifest that loads the recorder before the content script", function () {
    const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
    assert.equal(manifest.manifest_version, 3);
    assert.deepEqual(manifest.content_scripts[0].js, ["generated/recorder.js", "content.js"]);
    for (const file of ["background.js", "content.js", "popup.html", "popup.js"])
      assert.ok(fs.existsSync(`extension/${file}`), file);
  });
});
