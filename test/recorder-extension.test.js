// The browser extension runs the same recorder code as the CLI (ADR 01288).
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
      sidePanel: { setPanelBehavior: async () => {} },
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
      sidePanel: { setPanelBehavior: async () => {} },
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
    assert.deepEqual(await bg.send({ type: "dd-get" }), { tabId: null, events: [], pick: null });
  });

  it("keeps a pick only from the tab it was asked of", async function () {
    const bg = loadBackground({ tabMessage: async () => ({}) });
    await bg.send({ type: "dd-pick", tabId: 5 });
    await bg.send({ type: "dd-event", event: { type: "pick", element: { tag: "a" } } }, 9);
    assert.equal((await bg.send({ type: "dd-get" })).pick, null);
    await bg.send({ type: "dd-event", event: { type: "pick", element: { tag: "b" } } }, 5);
    assert.deepEqual((await bg.send({ type: "dd-get" })).pick.element, { tag: "b" });
  });

  it("keeps the last recording when Start fails", async function () {
    const bg = loadBackground({
      store: { tabId: null, events: [{ type: "click" }] },
      tabMessage: async () => {
        throw new Error("Receiving end does not exist.");
      },
    });
    assert.ok((await bg.send({ type: "dd-start", tabId: 7 })).error);
    assert.deepEqual((await bg.send({ type: "dd-get" })).events, [{ type: "click" }]);
  });

  it("doesn't roll back a later Start on another tab when an earlier Start fails", async function () {
    const bg = loadBackground({
      // Tab 7's page answers late, with no recorder; tab 9's answers at once.
      tabMessage: async (tabId) => {
        if (tabId !== 7) return { ok: true };
        await new Promise((r) => setTimeout(r, 20));
        throw new Error("Receiving end does not exist.");
      },
    });
    const first = bg.send({ type: "dd-start", tabId: 7 });
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(await bg.send({ type: "dd-start", tabId: 9 }, 9), {});
    assert.ok((await first).error);
    assert.equal(bg.store().tabId, 9);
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

  it("starts with one write, so no later write can leave a half-started recording", async function () {
    // Only the first write succeeds.
    const bg = loadBackground({ store: { tabId: null, events: [], pick: null }, failWriteAt: 2 });
    assert.deepEqual(await bg.send({ type: "dd-start", tabId: 7 }), {});
    assert.deepEqual(JSON.parse(JSON.stringify(bg.store())), { tabId: 7, events: [], pick: null });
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

  // panel.js in a VM: `sendMessage` answers chrome.runtime.sendMessage.
  function loadPanel(sendMessage, { steps = [], confirm = () => true, timer = setTimeout } = {}) {
    const els = {};
    const el = (id) => (els[id] ??= { id, style: {}, textContent: "", classList: { add() {} }, click() {} });
    const buttons = [];
    const header = { insertBefore: (b) => buttons.push(b) };
    const editor = { spec: { tests: [{ steps }] } };
    let reloaded = false;
    const asked = [];
    const revoked = [];
    const window = {};
    vm.runInContext(
      fs.readFileSync("extension/panel.js", "utf8"),
      vm.createContext({
        window,
        setTimeout: timer,
        Blob,
        URL: { createObjectURL: () => "blob:1", revokeObjectURL: (u) => revoked.push(u) },
        document: {
          querySelector: (s) => (s === "dd-test-editor" ? editor : header),
          getElementById: el,
          createElement: () => ({ style: {}, click() {} }),
        },
        location: { reload: () => (reloaded = true) },
        confirm: (q) => (asked.push(q), confirm(q)),
        chrome: { runtime: { sendMessage }, tabs: { query: async () => [{ id: 7 }] } },
      })
    );
    return { api: window.ddRecorderApi, start: buttons[0], stop: buttons[1], els, asked, revoked, reloaded: () => reloaded };
  }

  // MV3 side panels don't show confirm(), so the panel asks in its own status
  // line: the first click warns, a second click clears and starts.
  it("side panel asks before Start recording clears steps in the editor, without confirm()", async function () {
    const sent = [];
    const reply = async (m) => (sent.push(m.type), {});

    let panel = loadPanel(reply, { steps: [{ goTo: "https://example.com" }] });
    await panel.start.onclick();
    assert.deepEqual(panel.asked, []);
    assert.deepEqual(sent, []);
    assert.equal(panel.reloaded(), false);
    assert.equal(panel.els.status.textContent, "Click Start recording again to clear the steps in the editor.");
    await panel.start.onclick();
    assert.deepEqual(sent, ["dd-start"]);
    assert.equal(panel.reloaded(), true);

    sent.length = 0;
    panel = loadPanel(reply);
    await panel.start.onclick();
    assert.deepEqual(panel.asked, []);
    assert.deepEqual(sent, ["dd-start"]);
  });

  it("side panel revokes a saved file's URL only after the download starts", async function () {
    // A slow device can take seconds to start the download, so the wait is generous.
    const scheduled = [];
    const panel = loadPanel(async () => ({}), { timer: (fn, ms) => scheduled.push({ fn, ms }) });
    await panel.api("/api/save", { tests: [] });
    assert.deepEqual(panel.revoked, []);
    assert.equal(scheduled.length, 1);
    assert.ok(scheduled[0].ms >= 60_000, `revoked after ${scheduled[0].ms} ms`);
    scheduled[0].fn();
    assert.deepEqual(panel.revoked, ["blob:1"]);
  });

  it("drains pending writes before Stop and Pick read which tab is recording", async function () {
    for (const type of ["dd-stop", "dd-pick"]) {
      let release;
      const gate = new Promise((r) => (release = r));
      const tabs = [];
      const bg = loadBackground({
        writeGate: gate,
        tabMessage: async (tabId, m) => (tabs.push([tabId, m.type]), { ok: true }),
      });
      const start = bg.send({ type: "dd-start", tabId: 7 }, 7);
      await new Promise((r) => setTimeout(r, 5));
      const next = bg.send({ type, tabId: 9 }, 9);
      setTimeout(release, 20);
      await Promise.all([start, next]);
      assert.deepEqual(tabs, [[7, "dd-start"], [7, type]], type);
    }
  });

  it("side panel shows a start or stop error and keeps the current test", async function () {
    const error = "Couldn't start recording on this page. Reload the page, then click Start recording again.";
    const panel = loadPanel(async (m) => (m.type === "dd-get" ? { tabId: null, events: [] } : { error }));
    await panel.start.onclick();
    assert.equal(panel.reloaded(), false);
    assert.equal(panel.els.status.textContent, error);
    panel.els.status.textContent = "";
    await panel.stop.onclick();
    assert.equal(panel.els.status.textContent, error);
  });

  it("side panel says so when the worker can't be reached", async function () {
    const panel = loadPanel(async () => {
      throw new Error("Could not establish connection. Receiving end does not exist.");
    });
    await assert.rejects(panel.api("/api/state"), {
      message: "Couldn't reach the recorder. Close the side panel and open it again.",
    });
    await assert.rejects(panel.api("/api/pick", {}), /Couldn't reach the recorder/);
  });

  it("side panel reports the worker's error reply", async function () {
    const panel = loadPanel(async () => ({ error: "Couldn't read or save the recording." }));
    await assert.rejects(panel.api("/api/state"), { message: "Couldn't read or save the recording." });
  });

  it("has a valid MV3 manifest that loads the recorder before the content script", function () {
    const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
    assert.equal(manifest.manifest_version, 3);
    assert.deepEqual(manifest.content_scripts[0].js, ["generated/recorder.js", "content.js"]);
    // Cross-browser MV3 background (MDN): Chrome 121+ runs `service_worker` and
    // ignores `scripts`; Firefox and Safari run `scripts` as an event page.
    assert.deepEqual(manifest.background, { service_worker: "background.js", scripts: ["background.js"] });
    for (const file of ["background.js", "content.js", "panel.js"])
      assert.ok(fs.existsSync(`extension/${file}`), file);
  });

  // ADR 01270: the toolbar button opens the side panel with the recorder page.
  it("opens the recorder page in the side panel instead of a popup", function () {
    const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
    assert.equal(manifest.side_panel.default_path, "generated/panel.html");
    assert.ok(manifest.permissions.includes("sidePanel"));
    assert.equal(manifest.sidebar_action.default_panel, "generated/panel.html");
    assert.equal(manifest.action.default_popup, undefined);
    assert.ok(!fs.existsSync("extension/popup.html"));
    assert.match(fs.readFileSync("extension/background.js", "utf8"), /setPanelBehavior\(\{ openPanelOnActionClick: true \}\)/);
  });

  it("ships the recorder page, the editor module, and the host script", function () {
    for (const file of ["host.js", "editor.js"])
      assert.equal(
        fs.readFileSync(`extension/generated/${file}`, "utf8"),
        fs.readFileSync(`dist/recorder/page/${file}`, "utf8"),
        file
      );
    const html = fs.readFileSync("extension/generated/panel.html", "utf8");
    // Extension pages allow only external scripts, loaded relative to the page:
    // the transport shim, then the recorder globals, then the host module.
    // Walk the opening tags rather than match whole elements, so no end-tag
    // spelling can hide inline code: anything after `>` up to the next tag is the body.
    // The search runs on `html.toLowerCase()`, so `<script` covers every case variant.
    const lower = html.toLowerCase();
    const srcs = [];
    for (let i = lower.indexOf("<script"); i !== -1; i = lower.indexOf("<script", i + 1)) {
      const end = html.indexOf(">", i) + 1;
      srcs.push(html.slice(i, end).match(/src="([^"]+)"/)?.[1]);
      assert.equal(html.slice(end, html.indexOf("<", end)).trim(), "", "no inline script");
    }
    assert.deepEqual(srcs, ["../panel.js", "recorder.js", "host.js"]);
    assert.match(html, /<dd-test-editor/);
  });

  it("exposes the inspector helpers the recorder page uses", async function () {
    const { suggestUses, actionsFor } = await import("../dist/recorder/suggest.js");
    const ctx = vm.createContext({});
    vm.runInContext(fs.readFileSync(out, "utf8"), ctx);
    assert.equal(ctx.suggestUses.toString(), suggestUses.toString());
    assert.equal(ctx.actionsFor.toString(), actionsFor.toString());
  });

  it("gives the recorder page an API over extension messaging", async function () {
    const sent = [];
    const state = { tabId: 7, events: [{ type: "navigate", url: "http://a/" }], pick: null };
    const header = { children: [], insertBefore(el) { this.children.push(el); } };
    const el = () => ({ style: {}, click() {} });
    const window = {};
    const ctx = vm.createContext({
      window,
      document: {
        readyState: "complete",
        addEventListener() {},
        querySelector: () => header,
        getElementById: () => el(),
        createElement: el,
      },
      chrome: {
        runtime: { sendMessage: async (m) => (sent.push(m), m.type === "dd-get" ? state : undefined) },
        tabs: { query: async () => [{ id: 7 }] },
      },
      URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} },
      Blob: class {},
      setTimeout,
    });
    vm.runInContext(fs.readFileSync("extension/panel.js", "utf8"), ctx);
    assert.equal(typeof window.ddRecorderApi, "function");
    assert.deepEqual(JSON.parse(JSON.stringify(await window.ddRecorderApi("/api/state"))), {
      events: state.events,
      pick: null,
      output: "recording.spec.json",
      recording: true,
      total: state.events.length,
    });
    assert.deepEqual(JSON.parse(JSON.stringify(await window.ddRecorderApi(`/api/state?since=${state.events.length}`))).events, []);
    await window.ddRecorderApi("/api/pick", {});
    assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), { type: "dd-pick", tabId: 7 });
    assert.deepEqual(JSON.parse(JSON.stringify(await window.ddRecorderApi("/api/save", { tests: [] }))), {
      output: "recording.spec.json",
    });
  });
});
