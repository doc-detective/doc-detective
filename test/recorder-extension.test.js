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
    const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
    assert.deepEqual(
      scripts.map((m) => m[1].match(/src="([^"]+)"/)?.[1]),
      ["../panel.js", "recorder.js", "host.js"]
    );
    for (const m of scripts) assert.equal(m[2].trim(), "", "no inline script");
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
    });
    vm.runInContext(fs.readFileSync("extension/panel.js", "utf8"), ctx);
    assert.equal(typeof window.ddRecorderApi, "function");
    assert.deepEqual(JSON.parse(JSON.stringify(await window.ddRecorderApi("/api/state"))), {
      events: state.events,
      pick: null,
      output: "recording.spec.json",
      recording: true,
    });
    await window.ddRecorderApi("/api/pick", {});
    assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), { type: "dd-pick", tabId: 7 });
    assert.deepEqual(JSON.parse(JSON.stringify(await window.ddRecorderApi("/api/save", { tests: [] }))), {
      output: "recording.spec.json",
    });
  });
});
