// End to end: the Recorder page served by the editor server, in headless
// Chrome (ADR 01270). Events and picks come from the server side, as `record`
// would feed them.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

describe("Recorder page end to end", function () {
  this.timeout(300000);
  this.retries(1);
  let startEditorServer, getRunner;

  before(async function () {
    ({ startEditorServer } = await import("../dist/recorder/server.js"));
    ({ getRunner } = await import("../dist/core/index.js"));
  });

  it("shows recorded steps, inspects a pick, adds a step, and saves", async function () {
    const editor = await startEditorServer({ output: "/work/recording.spec.json" });
    const { runner, cleanup } = await getRunner({ headless: true });
    const shadow = (fn) =>
      runner.execute(
        (src) => new Function("el", "root", `return (${src})(el, root)`)(document.querySelector("dd-test-editor"), document.querySelector("dd-test-editor").shadowRoot),
        fn.toString()
      );
    const summaries = () => shadow((el, root) => [...root.querySelectorAll(".summary")].map((s) => s.textContent));
    try {
      await runner.url(editor.url);
      await runner.waitUntil(() => runner.execute(() => !!customElements.get("dd-test-editor")));

      // The token leaves the address bar and history; after a reload the page
      // still reaches the API, which the steps below prove.
      assert.equal(await runner.execute(() => location.href), new URL("/", editor.url).href);
      await runner.refresh();
      await runner.waitUntil(() => runner.execute(() => !!customElements.get("dd-test-editor")));

      // Recorded steps flow in; the last one waits until the next arrives.
      editor.addEvents([
        { type: "navigate", url: "http://a/" },
        { type: "click", locator: { elementText: "Sign in" } },
      ]);
      await runner.waitUntil(async () => (await summaries()).length === 1);
      assert.deepEqual(await summaries(), ["Go to http://a/"]);
      // The held-back step still shows, marked in progress.
      await runner.waitUntil(async () => (await (await runner.$("#pending")).getText()) === "In progress: Click “Sign in”");

      // The inspector asks for a pick, and shows the picked element.
      await (await runner.$("#tabInspect")).click();
      await (await runner.$("#pick")).click();
      await runner.waitUntil(async () => editor.takePickRequest());
      editor.addEvents([
        {
          type: "pick",
          element: {
            tag: "button",
            text: "Save draft",
            attributes: { "data-testid": "save" },
            locators: [
              { kind: "text", locator: { elementText: "Save draft" }, matches: 1 },
              { kind: "testId", locator: { elementTestId: "save" }, matches: 1 },
            ],
          },
        },
      ]);
      await runner.waitUntil(async () => (await runner.$$("#ways .loc")).length === 2);
      assert.match(await (await runner.$("#ways")).getText(), /Recommended/);

      // Choosing an action and adding it puts the pending recorded step first.
      await (await runner.$("button.action[data-id='screenshot']")).click();
      await (await runner.$("#add")).click();
      assert.deepEqual(await summaries(), ["Go to http://a/", "Click “Sign in”", "Take a screenshot"]);
      assert.equal(await (await runner.$("#pending")).isDisplayed(), false);

      // Save sends the spec to the server.
      await (await runner.$("#save")).click();
      const saved = await editor.saved;
      assert.deepEqual(
        saved.tests[0].steps.map((s) => Object.keys(s)[0]),
        ["goTo", "click", "screenshot"]
      );
      assert.deepEqual(saved.tests[0].steps[2].screenshot.crop, { elementTestId: "save" });
      await runner.waitUntil(async () => /Saved to/.test(await (await runner.$("#status")).getText()));

      // Once saved, the server closes; the page stops polling and disables Save.
      await editor.close();
      await runner.pause(1500);
      assert.match(await (await runner.$("#status")).getText(), /Saved to/);
      assert.equal(await (await runner.$("#save")).isEnabled(), false);
    } finally {
      await cleanup();
      await editor.close();
    }
  });

  it("inspects an app surface: lists surfaces, picks from the screenshot and the tree, runs and adds steps, and saves", async function () {
    // A fake inspect session (ADR 01271) with canned answers.
    const requests = [];
    const list = [{ name: "charmap", kind: "app", platform: "windows" }];
    const kept = [{ startSurface: { app: "charmap.exe" } }]; // As `--app` starts it.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-page-e2e-"));
    const shot = path.join(dir, "shot.png");
    fs.writeFileSync(shot, png(200, 100));
    const tree = [
      {
        ref: "e1", role: "Window", name: "Character Map", text: null, id: null, bounds: { x: 0, y: 0, width: 200, height: 100 },
        children: [
          { ref: "e2", role: "Button", name: "Select", text: "Select", id: "103", bounds: { x: 10, y: 10, width: 50, height: 20 }, children: [] },
          { ref: "e3", role: "Edit", name: "Characters to copy :", text: "", id: "104", bounds: { x: 10, y: 50, width: 100, height: 20 }, children: [] },
        ],
      },
    ];
    const locatorsFor = (ref) =>
      ref === "e2"
        ? [
            { kind: "elementId", locator: { elementId: "103" }, matches: 1 },
            { kind: "elementText", locator: { elementText: "Select" }, matches: 1 },
          ]
        : [{ kind: "elementId", locator: { elementId: "104" }, matches: 1 }];
    const inspect = {
      surfaces: () => list,
      handle: async (r) => {
        requests.push(r);
        switch (r.op) {
          case "tree":
            return { ok: true, result: tree };
          case "screenshot":
            return { ok: true, result: { path: shot } };
          case "suggest":
            return { ok: true, result: { locator: locatorsFor(r.ref)[0].locator, locators: locatorsFor(r.ref), groups: [] } };
          case "do":
            if (r.step.screenshot) return { ok: false, message: "Couldn't run the step. Couldn't find element `103`." };
            if (r.step.startSurface) list.push({ name: "notes", kind: "app", platform: "windows" });
            kept.push(r.step);
            return { ok: true, result: { status: "PASS", index: kept.length - 1 } };
          case "steps": {
            // Like the real session: with two surfaces, earlier element steps name theirs.
            const steps = list.length < 2 ? kept : kept.map((s) => (s.click && !s.click.surface ? { click: { ...s.click, surface: { app: "charmap" } } } : s));
            return { ok: true, result: { tests: [{ steps }] } };
          }
          case "save":
            return { ok: true, result: { output: "/work/inspection.spec.json", steps: r.spec.tests[0].steps.length } };
          default:
            return { ok: false, message: "Couldn't run that." };
        }
      },
    };
    const editor = await startEditorServer({ output: "/work/inspection.spec.json", inspect });
    const { runner, cleanup } = await getRunner({ headless: true });
    const summaries = () =>
      runner.execute(() => [...document.querySelector("dd-test-editor").shadowRoot.querySelectorAll(".summary")].map((s) => s.textContent));
    const statusText = async () => (await runner.$("#status")).getText();
    const until = (fn) => runner.waitUntil(fn, { timeout: 30000, timeoutMsg: `Timed out waiting for: ${fn.toString()}` });
    const runAndAdd = async (id) => {
      await (await runner.$(`button.action[data-id='${id}']`)).click();
      const add = await runner.$("#add");
      assert.equal(await add.getText(), "Run and add");
      await add.click();
    };
    try {
      await runner.url(editor.url);
      // Inspect mode opens on the Inspect tab with the surface list, screenshot, and tree.
      await until(async () => (await runner.$$("#surfaces button")).length === 1);
      assert.match(await (await runner.$("#surfaces")).getText(), /charmap/);
      assert.equal(await (await runner.$("#inspect")).isDisplayed(), true);
      assert.equal(await (await runner.$("#pick")).isDisplayed(), false);
      await until(() => runner.execute(() => document.getElementById("shot").naturalWidth === 200));
      await until(async () => (await runner.$$("#tree .node")).length === 3);
      // The editor starts with the steps the session already kept.
      await until(async () => (await summaries()).length === 1);

      // Clicking the screenshot picks the smallest element under the point, scaled to the shown size.
      await runner.execute(() => {
        const img = document.getElementById("shot");
        const r = img.getBoundingClientRect();
        const scale = r.width / img.naturalWidth;
        img.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + 30 * scale, clientY: r.top + 20 * scale }));
      });
      await until(async () => (await runner.$$("#ways .loc")).length === 2);
      assert.deepEqual(requests.filter((r) => r.op === "suggest").at(-1), { op: "suggest", ref: "e2" });
      assert.match(await (await runner.$("#ways")).getText(), /Recommended/);
      // Browser-only actions are disabled on an app.
      assert.equal(await (await runner.$("button.action[data-id='goTo']")).isEnabled(), false);

      // Run and add sends `do`; the step lands in the editor, and refs refresh.
      const trees = requests.filter((r) => r.op === "tree").length;
      await runAndAdd("click");
      await until(async () => (await summaries()).length === 2);
      assert.deepEqual(requests.filter((r) => r.op === "do").at(-1).step, { click: { elementId: "103" } });
      await until(async () => /^Added: Click it\.$/.test(await statusText()));
      await until(async () => requests.filter((r) => r.op === "tree").length > trees);

      // The search box picks by text, name, role, or id.
      await (await runner.$("#find")).setValue("characters");
      await until(async () => (await runner.$$("#tree .node")).length === 1);
      await (await runner.$("#tree .node")).click();
      await until(async () => requests.filter((r) => r.op === "suggest").at(-1).ref === "e3");

      // A failed step shows its message and isn't added.
      await until(async () => (await runner.$$("#ways .loc")).length === 1);
      await runAndAdd("screenshot");
      await until(async () => /Couldn't run the step\. Couldn't find element `103`\./.test(await statusText()));
      assert.match(await (await runner.$("#status")).getAttribute("class"), /error/);
      assert.equal((await summaries()).length, 2);

      // Adding a `startSurface` step runs it, so the surface joins the list.
      await runAndAdd("startSurface");
      await until(async () => (await runner.$$("#surfaces button")).length === 2);
      assert.equal((await summaries()).length, 3);

      // Save sends the editor's spec through the session.
      await (await runner.$("#save")).click();
      const saved = await editor.saved;
      assert.deepEqual(saved.tests[0].steps.map((s) => Object.keys(s)[0]), ["startSurface", "click", "startSurface"]);
      // The second surface tags the earlier element step in what's saved, too.
      assert.deepEqual(saved.tests[0].steps[1], { click: { elementId: "103", surface: { app: "charmap" } } });
      assert.deepEqual(requests.find((r) => r.op === "save").spec, saved);
      await until(async () => /Saved 3 steps/.test(await statusText()));
    } finally {
      await cleanup();
      await editor.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refreshes an app surface's tree as recorded steps arrive, and on Refresh", async function () {
    const requests = [];
    const inspect = {
      surfaces: () => [{ name: "chrome-app", kind: "app", platform: "android" }],
      handle: async (r) => {
        requests.push(r);
        if (r.op === "tree") return { ok: true, result: [] };
        if (r.op === "steps") return { ok: true, result: { tests: [{ steps: [] }] } };
        return { ok: false, message: "Couldn't run that." };
      },
    };
    const editor = await startEditorServer({ output: "/work/recording.spec.json", inspect, recording: true });
    const { runner, cleanup } = await getRunner({ headless: true });
    const trees = () => requests.filter((r) => r.op === "tree").length;
    const until = (fn) => runner.waitUntil(fn, { timeout: 30000, timeoutMsg: `Timed out waiting for: ${fn.toString()}` });
    try {
      await runner.url(editor.url);
      await until(async () => trees() === 1);
      editor.addEvents([{ type: "click", locator: { elementId: "username-input" } }]);
      await until(async () => trees() === 2);
      await (await runner.$("#refresh")).click();
      await until(async () => trees() === 3);
    } finally {
      await cleanup();
      await editor.close();
    }
  });

  it("shows the recording stopped, not an error, when the CLI stops and closes the server", async function () {
    const editor = await startEditorServer({ output: "/work/recording.spec.json" });
    const { runner, cleanup } = await getRunner({ headless: true });
    try {
      await runner.url(editor.url);
      await runner.waitUntil(() => runner.execute(() => !!customElements.get("dd-test-editor")));
      await runner.waitUntil(() => runner.execute(() => !document.getElementById("recDot").hidden));
      editor.stop();
      await editor.close();
      await runner.waitUntil(async () => (await (await runner.$("#status")).getText()) === "Recording stopped.");
      assert.equal(await runner.execute(() => document.getElementById("recDot").hidden), true);
      assert.equal(await runner.execute(() => document.getElementById("status").classList.contains("error")), false);
    } finally {
      await cleanup();
      await editor.close();
    }
  });
});

// A solid white PNG, so the page's <img> has a real natural size.
function png(width, height) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 255)]);
  const pixels = zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", pixels), chunk("IEND", Buffer.alloc(0))]);
}
