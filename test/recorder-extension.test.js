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

  it("has a valid MV3 manifest that loads the recorder before the content script", function () {
    const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
    assert.equal(manifest.manifest_version, 3);
    assert.deepEqual(manifest.content_scripts[0].js, ["generated/recorder.js", "content.js"]);
    for (const file of ["background.js", "content.js", "popup.html", "popup.js"])
      assert.ok(fs.existsSync(`extension/${file}`), file);
  });
});
