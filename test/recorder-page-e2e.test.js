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

  it("records in one column, picks into the element panel, runs and adds a step, and saves (ADR 01283)", async function () {
    const ran = [];
    const editor = await startEditorServer({
      output: "/work/recording.spec.json",
      run: async (step) => (ran.push(step), step.find ? { ok: false, message: "Couldn't run the step. Couldn't find element `save`." } : { ok: true }),
    });
    const { runner, cleanup } = await getRunner({ headless: true });
    const shadow = (fn) =>
      runner.execute(
        (src) => new Function("el", "root", `return (${src})(el, root)`)(document.querySelector("dd-test-editor"), document.querySelector("dd-test-editor").shadowRoot),
        fn.toString()
      );
    const summaries = () => shadow((el, root) => [...root.querySelectorAll(".summary")].map((s) => s.textContent));
    const text = async (sel) => (await runner.$(sel)).getText();
    const shown = (sel) =>
      runner.execute((s) => {
        const el = document.querySelector(s);
        return !!el && !el.closest("[hidden]") && el.getClientRects().length > 0;
      }, sel);
    const until = (fn) => runner.waitUntil(fn, { timeout: 30000, timeoutMsg: `Timed out waiting for: ${fn.toString()}` });
    const inPicker = (fn, ...args) =>
      runner.execute(
        (src, args) => new Function("root", "args", `return (${src})(root, args)`)(document.querySelector("dd-action-picker").shadowRoot, args),
        fn.toString(),
        args
      );
    const pickAction = async (id) => {
      // An action outside the open category: search for it first.
      await inPicker((root, [id]) => {
        if (!root.querySelector(`.actions button[data-id='${id}']`)) {
          const input = root.querySelector("input[type=search]");
          input.value = id;
          input.dispatchEvent(new Event("input"));
        }
        root.querySelector(`.actions button[data-id='${id}']`).click();
      }, id);
      await inPicker((root) => root.querySelector(".go").click());
    };
    const pick = (element) => editor.addEvents([{ type: "pick", element }]);
    const SAVE = {
      tag: "button",
      text: "Save draft",
      attributes: { "data-testid": "save" },
      locators: [
        { kind: "text", locator: { elementText: "Save draft" }, matches: 3 },
        { kind: "testId", locator: { elementTestId: "save" }, matches: 1 },
      ],
    };
    try {
      await runner.url(editor.url);
      await until(() => runner.execute(() => !!customElements.get("dd-test-editor")));

      // The token leaves the address bar and history; after a reload the page
      // still reaches the API, which the steps below prove.
      assert.equal(await runner.execute(() => location.href), new URL("/", editor.url).href);
      await runner.refresh();
      await until(() => runner.execute(() => !!customElements.get("dd-test-editor")));

      // One column: no tabs.
      assert.equal(await runner.execute(() => document.querySelectorAll("[role=tab], [role=tablist]").length), 0);
      assert.equal(await text("#mode"), "Recording");
      assert.equal(await text("#save"), "Save test");

      // A test built from scratch has run control too (ADR 01284).
      await until(async () => (await shadow((el, root) => [...root.querySelectorAll(".runbar button")].map((b) => b.textContent).join())) === "Run,Step,Pause,Stop");

      // Recorded steps flow in; the last one is the recording row, at the insertion point.
      editor.addEvents([
        { type: "navigate", url: "http://shop.example.com/" },
        { type: "click", locator: { elementText: "Sign in" } },
      ]);
      await until(async () => (await summaries()).length === 1);
      assert.deepEqual(await summaries(), ["Go to http://shop.example.com/"]);
      await until(async () => (await shadow((el, root) => root.querySelector("li.pending .what")?.textContent)) === "Click “Sign in”");
      assert.match(await shadow((el, root) => root.querySelector("li.pending").textContent), /Recording\. It lands when you take your next action\./);
      assert.equal(await runner.execute(() => document.getElementById("recordingRow")), null);
      assert.equal(await text("#where"), "shop.example.com");
      // Footer: the count, and the tip, which says where new steps go.
      assert.equal(await text("#count"), "1 step");
      assert.equal(await text("#status"), "Click and type in Chrome to add steps. New steps go at the end.");

      // Pick element stays pressed while the pick waits, then the panel opens with ratings.
      assert.equal(await shown("#panel"), false);
      await (await runner.$("#pick")).click();
      assert.equal(await (await runner.$("#pick")).getAttribute("aria-pressed"), "true");
      await until(async () => editor.takePickRequest());
      pick(SAVE);
      await until(() => shown("#panel"));
      assert.equal(await (await runner.$("#pick")).getAttribute("aria-pressed"), "false");
      // The panel fades in from opacity 0, where WebDriver reads its text as "".
      await until(async () => (await text("#element")) !== "");
      assert.match(await text("#element"), /“Save draft”\s*button/);
      const ways = await runner.$$("#ways .loc");
      assert.equal(ways.length, 2);
      assert.match(await ways[0].getText(), /^Test ID\s+save\s+Recommended/);
      assert.equal(await runner.execute(() => document.querySelector("#ways .loc input").checked), true);
      assert.match(await ways[1].getText(), /^Text\s+Save draft\s+Readable/);
      assert.match(await ways[1].getText(), /3 match; uses the first\./);

      // Then: the chips, with the suggested one pressed, and the step it adds.
      assert.deepEqual(
        await runner.execute(() => [...document.querySelectorAll("#chips .chip[data-id]")].map((b) => b.textContent)),
        ["Click", "Check it's on the page", "Check its text", "Screenshot it", "Highlight"]
      );
      assert.equal(await (await runner.$("#chips .chip[data-id='click']")).getAttribute("aria-pressed"), "true");
      assert.equal(await text("#adds"), "Adds step 3");
      assert.equal(await text("#json"), '{"click":{"elementTestId":"save"}}');
      // Choosing another way to find it changes the step.
      await ways[1].click();
      assert.equal(await text("#json"), '{"click":{"elementText":"Save draft"}}');
      await ways[0].click();

      // Try it runs without adding.
      await (await runner.$("#try")).click();
      await until(async () => /^Ran: Click\. It wasn't added\.$/.test(await text("#status")));
      assert.deepEqual(ran.at(-1), { click: { elementTestId: "save" } });
      assert.equal((await summaries()).length, 1);

      // A failed run shows the runner's message in the footer and adds nothing.
      await (await runner.$("#chips .chip[data-id='find']")).click();
      await (await runner.$("#add")).click();
      await until(async () => /Couldn't run the step\. Couldn't find element `save`\./.test(await text("#status")));
      assert.match(await (await runner.$("#status")).getAttribute("class"), /error/);
      assert.equal((await summaries()).length, 1);

      // More actions opens the shared picker: ADR 01270's groups, every action, unfit ones
      // disabled with their reason, and search.
      await (await runner.$("#moreActions")).click();
      await until(() => inPicker((root) => root.querySelector("dialog").open));
      const opened = await inPicker((root) => ({
        title: root.querySelector("h2").textContent,
        cats: [...root.querySelectorAll(".cats .cat")].map((c) => c.textContent),
        go: root.querySelector(".go").textContent,
      }));
      assert.equal(opened.title, "More actions");
      assert.deepEqual(opened.cats.slice(0, 3), ["Check", "Act on it", "Capture for the docs"]);
      assert.equal(opened.go, "Choose");
      const searchPicker = (q) =>
        inPicker((root, [q]) => {
          const input = root.querySelector("input[type=search]");
          input.value = q;
          input.dispatchEvent(new Event("input"));
        }, q);
      await searchPicker("upload");
      assert.deepEqual(
        await inPicker((root) => [root.querySelector("[data-id='upload']").disabled, root.querySelector("[data-id='upload'] .what").textContent]),
        [true, "File inputs only."]
      );
      await searchPicker("screenshot");
      assert.deepEqual(await inPicker((root) => [...root.querySelectorAll(".actions button")].map((b) => b.dataset.id)), ["screenshot", "screenshotPage", "outline", "arrow", "badge", "callout", "blur"]);
      // Choose closes the picker; the choice shows as a pressed chip and sets the step.
      await pickAction("screenshot");
      assert.equal(await inPicker((root) => root.querySelector("dialog").open), false);
      assert.equal(await (await runner.$("#chips .chip[data-id='screenshot']")).getAttribute("aria-pressed"), "true");
      assert.equal(await text("#json"), '{"screenshot":{"path":"save-draft.png","crop":{"elementTestId":"save"}}}');

      // The step's options are editable before running it, in <dd-step-form>.
      const inForm = (fn) =>
        runner.execute((src) => new Function("root", `return (${src})(root)`)(document.querySelector("#panel dd-step-form").shadowRoot), fn.toString());
      await until(() => inForm((root) => !!root.querySelector("input[data-path='/screenshot/path']")));
      await inForm((root) => {
        const input = root.querySelector("input[data-path='/screenshot/path']");
        input.value = "cart.png";
        input.dispatchEvent(new Event("input"));
      });
      assert.equal(await text("#json"), '{"screenshot":{"path":"cart.png","crop":{"elementTestId":"save"}}}');
      // Polling the server doesn't reset the edit.
      await runner.pause(1200);
      assert.equal(await text("#json"), '{"screenshot":{"path":"cart.png","crop":{"elementTestId":"save"}}}');

      // Run and add runs the edited step, then adds it after the recorded step that came first.
      await (await runner.$("#add")).click();
      await until(async () => (await summaries()).length === 3);
      assert.deepEqual(ran.at(-1), { screenshot: { path: "cart.png", crop: { elementTestId: "save" } } });
      assert.deepEqual(await summaries(), ["Go to http://shop.example.com/", "Click “Sign in”", "Take a screenshot"]);
      assert.equal(await shadow((el, root) => root.querySelector("li.pending")), null);
      assert.equal(await shown("#panel"), false);
      assert.equal(await text("#count"), "3 steps");

      // Escape closes the panel; ✕ does too.
      await (await runner.$("#pick")).click();
      await until(async () => editor.takePickRequest());
      pick(SAVE);
      await until(() => shown("#panel"));
      await runner.keys("Escape");
      await until(async () => !(await shown("#panel")));
      await (await runner.$("#pick")).click();
      await until(async () => editor.takePickRequest());
      pick(SAVE);
      await until(() => shown("#panel"));
      await (await runner.$("#closePanel")).click();
      await until(async () => !(await shown("#panel")));

      // The footer names the variables the test uses.
      await shadow((el) => el.addStep({ type: { keys: "$PASSWORD", elementId: "pw" } }, 0, { open: false }));
      await until(async () => (await text("#vars")) === "Variables: $PASSWORD");

      // Save sends the spec to the server.
      await (await runner.$("#save")).click();
      const saved = await editor.saved;
      assert.deepEqual(saved.tests[0].steps.map((s) => Object.keys(s)[0]), ["goTo", "click", "screenshot", "type"]);
      assert.deepEqual(saved.tests[0].steps[2].screenshot.crop, { elementTestId: "save" });
      await until(async () => /Saved to/.test(await text("#status")));

      // Once saved, the server closes; the page stops polling and disables Save.
      await editor.close();
      await runner.pause(1500);
      assert.match(await text("#status"), /Saved to/);
      assert.equal(await (await runner.$("#save")).isEnabled(), false);
    } finally {
      await cleanup();
      await editor.close();
    }
  });

  it("adds without running where there's no runner, as in the extension", async function () {
    const editor = await startEditorServer({ output: "/work/recording.spec.json" });
    const { runner, cleanup } = await getRunner({ headless: true });
    const until = (fn) => runner.waitUntil(fn, { timeout: 30000, timeoutMsg: `Timed out waiting for: ${fn.toString()}` });
    try {
      await runner.url(editor.url);
      await until(() => runner.execute(() => !!customElements.get("dd-test-editor")));
      await (await runner.$("#pick")).click();
      await until(async () => editor.takePickRequest());
      editor.addEvents([{ type: "pick", element: { tag: "a", text: "Docs", locators: [{ kind: "text", locator: { elementText: "Docs" }, matches: 1 }] } }]);
      await until(() => runner.execute(() => !document.getElementById("panel").hidden));
      assert.equal(await runner.execute(() => document.getElementById("try").hidden), true);
      assert.equal(await (await runner.$("#add")).getText(), "Add step");
      await (await runner.$("#add")).click();
      await until(() => runner.execute(() => document.querySelector("dd-test-editor").spec.tests[0].steps.length === 1));
      assert.deepEqual(await runner.execute(() => document.querySelector("dd-test-editor").spec.tests[0].steps[0]), { click: { elementText: "Docs" } });
    } finally {
      await cleanup();
      await editor.close();
    }
  });

  // ADR 01289: the heading names the frame, and the added step enters it.
  it("names the frame of a pick inside an iframe and adds its step with `frame`", async function () {
    const editor = await startEditorServer({ output: "/work/recording.spec.json" });
    const { runner, cleanup } = await getRunner({ headless: true });
    const until = (fn) => runner.waitUntil(fn, { timeout: 30000, timeoutMsg: `Timed out waiting for: ${fn.toString()}` });
    try {
      await runner.url(editor.url);
      await until(() => runner.execute(() => !!customElements.get("dd-test-editor")));
      await (await runner.$("#pick")).click();
      await until(async () => editor.takePickRequest());
      const locators = [{ kind: "text", locator: { elementText: "Pay" }, matches: 1 }];
      editor.addEvents([{ type: "pick", element: { tag: "button", text: "Pay", frame: ["#shop", "#checkout"], locators } }]);
      await until(() => runner.execute(() => !document.getElementById("panel").hidden));
      // The panel fades in from opacity 0, where WebDriver reads its text as "".
      await until(async () => (await (await runner.$("#element")).getText()) !== "");
      assert.equal(await (await runner.$("#element")).getText(), "“Pay” button · in #checkout");
      await (await runner.$("#add")).click();
      await until(() => runner.execute(() => document.querySelector("dd-test-editor").spec.tests[0].steps.length === 1));
      assert.deepEqual(await runner.execute(() => document.querySelector("dd-test-editor").spec.tests[0].steps[0]), {
        click: { elementText: "Pay", frame: ["#shop", "#checkout"] },
      });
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
            // The real reply also carries the run state, beside the spec.
            return { ok: true, result: { tests: [{ steps }], test: "Test 1", next: null, breakpoints: [], results: {} } };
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
    const inPicker = (fn, ...args) =>
      runner.execute(
        (src, args) => new Function("root", "args", `return (${src})(root, args)`)(document.querySelector("dd-action-picker").shadowRoot, args),
        fn.toString(),
        args
      );
    const pickAction = async (id) => {
      // An action outside the open category: search for it first.
      await inPicker((root, [id]) => {
        if (!root.querySelector(`.actions button[data-id='${id}']`)) {
          const input = root.querySelector("input[type=search]");
          input.value = id;
          input.dispatchEvent(new Event("input"));
        }
        root.querySelector(`.actions button[data-id='${id}']`).click();
      }, id);
      await inPicker((root) => root.querySelector(".go").click());
    };
    // Every action is under More actions; the chips hold the common ones.
    const moreActions = async () => {
      await (await runner.$("#moreActions")).click();
      await until(() => inPicker((root) => root.querySelector("dialog").open));
    };
    const runAndAdd = async (id) => {
      await moreActions();
      await pickAction(id);
      const add = await runner.$("#add");
      assert.equal(await add.getText(), "Run and add");
      await add.click();
    };
    try {
      await runner.url(editor.url);
      // An app opens the element panel with the surface list, screenshot, and tree.
      await until(async () => (await runner.$$("#surfaces button")).length === 1);
      assert.match(await (await runner.$("#surfaces")).getText(), /charmap/);
      assert.equal(await (await runner.$("#panel")).isDisplayed(), true);
      assert.equal(await (await runner.$("#where")).getText(), "charmap");
      assert.equal(await (await runner.$("#status")).getText(), "Use the app to add steps. New steps go at the end.");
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
      await moreActions();
      await inPicker((root) => {
        const input = root.querySelector("input[type=search]");
        input.value = "goTo";
        input.dispatchEvent(new Event("input"));
      });
      assert.equal(await inPicker((root) => root.querySelector("[data-id='goTo']").disabled), true);
      await inPicker((root) => root.querySelector("dialog").close());

      // Run and add sends `do`; the step lands in the editor, and refs refresh.
      const trees = requests.filter((r) => r.op === "tree").length;
      await runAndAdd("click");
      await until(async () => (await summaries()).length === 2);
      assert.deepEqual(requests.filter((r) => r.op === "do").at(-1).step, { click: { elementId: "103" } });
      await until(async () => /^Added: Click\.$/.test(await statusText()));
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

  describe("open, run, and extend a test (ADR 01284)", function () {
    const CHECKOUT = {
      specId: "shop",
      tests: [
        { testId: "cart", steps: [{ goTo: "http://shop.test/" }, { click: "Add" }, { find: "Cart (1)" }, { click: "Checkout" }, { find: "Total" }] },
        { testId: "pay", description: "Pay for the order", steps: [{ find: "Pay" }] },
      ],
    };
    const PICKED = { tag: "button", text: "Save draft", locators: [{ kind: "testId", locator: { elementTestId: "save" }, matches: 1 }] };

    // The page on a server with an opened spec, and a fake runner: `fails` maps a step's JSON to
    // the runner's message, and `hold.until`, while set, holds `hold.step` until it resolves.
    async function openPage(opened, { fails = {}, hold = {} } = {}) {
      const ran = [];
      const editor = await startEditorServer({
        output: "/work/checkout.spec.json",
        opened,
        run: async (step) => {
          ran.push(step);
          if (hold.until && JSON.stringify(step) === JSON.stringify(hold.step)) await hold.until;
          const reason = fails[JSON.stringify(step)];
          return reason ? { ok: false, message: `Couldn't run the step. ${reason}`, reason } : { ok: true };
        },
      });
      const { runner, cleanup } = await getRunner({ headless: true });
      const inEditor = (fn, ...args) =>
        runner.execute(
          (src, args) => new Function("el", "root", "args", `return (${src})(el, root, args)`)(document.querySelector("dd-test-editor"), document.querySelector("dd-test-editor").shadowRoot, args),
          fn.toString(),
          args
        );
      const t = {
        editor,
        runner,
        ran,
        inEditor,
        cleanup: async () => (await cleanup(), await editor.close()),
        until: (fn) => runner.waitUntil(fn, { timeout: 30000, timeoutMsg: `Timed out waiting for: ${fn.toString()}` }),
        text: async (sel) => (await runner.$(sel)).getText(),
        shown: (sel) => runner.execute((s) => { const el = document.querySelector(s); return !!el && !el.closest("[hidden]") && el.getClientRects().length > 0; }, sel),
        steps: () => inEditor((el) => el.spec.tests.map((test) => test.steps)),
        summaries: () => inEditor((el, root) => [...root.querySelectorAll("li.step .summary")].map((s) => s.textContent)),
        debug: () => inEditor((el) => el.debug),
        // A run toolbar button, by its label.
        control: (label) => inEditor((el, root, [label]) => [...root.querySelectorAll(".runbar button")].find((b) => b.textContent === label).click(), label),
        menu: (n, label) =>
          inEditor((el, root, [n, label]) => [...root.querySelectorAll(`[role=menu][aria-label='Step ${n} options'] [role=menuitem]`)].find((i) => i.textContent === label).click(), n, label),
        status: async () => (await runner.$("#status")).getText(),
      };
      try {
        await runner.url(editor.url);
        await t.until(() => runner.execute(() => !!customElements.get("dd-test-editor")));
      } catch (error) {
        await t.cleanup();
        throw error;
      }
      return t;
    }

    it("runs the opening goTo, then runs to a breakpoint, steps, records before the next step, fails, pauses, stops, and saves the whole spec", async function () {
      const hold = { step: { click: "Add" } };
      const t = await openPage({ spec: CHECKOUT, test: 0 }, { fails: { '{"find":"Total"}': "Couldn't find element `Total`." }, hold });
      try {
        // Opening the test runs its goTo, and pauses before step 2.
        await t.until(async () => (await t.status()) === "Opened the test. Paused before step 2.");
        assert.deepEqual(t.ran, [{ goTo: "http://shop.test/" }]);
        assert.deepEqual(await t.debug(), { next: 1, running: false, breakpoints: [], results: { 0: "pass" } });
        assert.equal((await t.summaries()).length, 5, "only the chosen test shows");
        assert.equal(await t.shown("#testMenu"), true);

        // A breakpoint on step 4, then Continue runs to it.
        await t.inEditor((el, root) => root.querySelectorAll("button.num")[3].click());
        await t.until(async () => (await t.debug()).breakpoints.join() === "3");
        await t.control("Continue");
        await t.until(async () => (await t.status()) === "Paused before step 4.");
        assert.equal(t.ran.length, 3);

        // Step runs one step.
        await t.control("Step");
        await t.until(async () => (await t.status()) === "Paused before step 5.");
        assert.deepEqual(t.ran.at(-1), { click: "Checkout" });

        // Recorded while paused: the step lands before the next one, which stays next,
        // and the step being recorded shows there too.
        t.editor.addEvents([
          { type: "click", locator: { elementText: "Coupon" } },
          { type: "click", locator: { elementText: "Apply" } },
        ]);
        await t.until(async () => (await t.steps())[0].length === 6);
        assert.deepEqual((await t.steps())[0][4], { click: { elementText: "Coupon" } });
        const run = await t.debug();
        assert.equal(run.next, 5);
        assert.equal(run.results[4], "pass");
        await t.until(() => t.inEditor((el, root) => !!root.querySelector("li.pending")));
        assert.deepEqual(
          await t.inEditor((el, root) => [...root.querySelectorAll("ol.steps > li")].map((li) => (li.classList.contains("pending") ? "pending" : li.querySelector(".num").textContent))),
          ["1", "2", "3", "4", "5", "pending", "6"]
        );
        // "Paused before step 5." no longer names the next step, so the tip says where steps go.
        await t.until(async () => (await t.status()) === "Click and type in Chrome to add steps. New steps go after step 5.");

        // A failing step pauses on it, with the runner's message.
        await t.control("Continue");
        await t.until(async () => (await t.status()) === "Couldn't run step 6. Couldn't find element `Total`.");
        assert.match(await (await t.runner.$("#status")).getAttribute("class"), /error/);
        assert.deepEqual([(await t.debug()).next, (await t.debug()).results[5]], [5, "fail"]);

        // Run from here makes step 2 next without running it; Pause finishes the running step.
        const ranBefore = t.ran.length;
        await t.menu(2, "Run from here");
        await t.until(async () => (await t.debug()).next === 1);
        assert.equal(t.ran.length, ranBefore);
        let release;
        hold.until = new Promise((r) => (release = r));
        await t.control("Continue");
        await t.until(async () => (await t.status()) === "Running step 2 of 6.");
        await t.control("Pause");
        release();
        await t.until(async () => (await t.status()) === "Paused before step 3.");
        assert.equal(t.ran.length, ranBefore + 1);

        // Stop ends the run; new steps go at the end again.
        await t.control("Stop");
        await t.until(async () => (await t.debug()).next === null);
        await t.until(async () => (await t.status()) === "Click and type in Chrome to add steps. New steps go at the end.");

        // Save writes the whole spec: its fields, the other test as read, and the edited test.
        await (await t.runner.$("#save")).click();
        const saved = await t.editor.saved;
        assert.equal(saved.specId, "shop");
        assert.deepEqual(saved.tests[1], CHECKOUT.tests[1]);
        assert.deepEqual(saved.tests[0].steps, [
          ...CHECKOUT.tests[0].steps.slice(0, 4),
          { click: { elementText: "Coupon" } },
          CHECKOUT.tests[0].steps[4],
          { click: { elementText: "Apply" } },
        ]);
      } finally {
        await t.cleanup();
      }
    });

    it("runs nothing on open when the test starts with another step, and Run and add lands before the next step", async function () {
      const t = await openPage({ spec: { tests: [{ steps: [{ find: "Welcome" }, { click: "Next" }] }] }, test: 0 });
      try {
        await t.until(async () => (await t.summaries()).length === 2);
        await t.until(async () => (await t.status()) === "Click and type in Chrome to add steps. New steps go at the end.");
        await t.runner.pause(500);
        assert.deepEqual(t.ran, []);
        assert.deepEqual(await t.debug(), { next: null, running: false, breakpoints: [], results: {} });
        assert.equal(await t.shown("#testMenu"), false, "one test, so no Test menu");

        await t.control("Step");
        await t.until(async () => (await t.status()) === "Paused before step 2.");

        // Run and add while paused: it runs, then goes before the next step.
        await (await t.runner.$("#pick")).click();
        await t.until(async () => t.editor.takePickRequest());
        t.editor.addEvents([{ type: "pick", element: PICKED }]);
        await t.until(() => t.shown("#panel"));
        await t.until(async () => (await t.text("#adds")) === "Adds step 2");
        await (await t.runner.$("#add")).click();
        await t.until(async () => (await t.steps())[0].length === 3);
        assert.deepEqual((await t.steps())[0], [{ find: "Welcome" }, { click: { elementTestId: "save" } }, { click: "Next" }]);
        assert.deepEqual(await t.debug(), { next: 2, running: false, breakpoints: [], results: { 0: "pass", 1: "pass" } });

        await t.control("Continue");
        await t.until(async () => (await t.status()) === "Ran to the end.");
        assert.deepEqual(t.ran.map((s) => Object.keys(s)[0] + ":" + JSON.stringify(Object.values(s)[0])), ['find:"Welcome"', 'click:{"elementTestId":"save"}', 'click:"Next"']);
        assert.equal((await t.debug()).next, null);
      } finally {
        await t.cleanup();
      }
    });

    it("counts an opening startSurface for the app `--app` started as already run, and runs the rest", async function () {
      const start = { startSurface: { app: "charmap.exe" } };
      const other = { startSurface: { app: "notepad.exe" } };
      const t = await openPage({ spec: { tests: [{ steps: [start, other, { find: "Select" }] }] }, test: 0, alreadyOpen: [JSON.stringify(start)] });
      try {
        await t.until(async () => (await t.status()) === "Opened the test. Paused before step 3.");
        assert.deepEqual(t.ran, [other], "only the other app's startSurface ran");
        assert.deepEqual(await t.debug(), { next: 2, running: false, breakpoints: [], results: { 0: "pass", 1: "pass" } });
      } finally {
        await t.cleanup();
      }
    });

    it("asks which test when the spec has several, and switches tests from the Test menu", async function () {
      const spec = { tests: [{ testId: "login", description: "Sign in", steps: [{ goTo: "http://a.test/" }, { find: "Hi" }] }, { steps: [{ find: "Pay" }] }] };
      const t = await openPage({ spec, test: null });
      try {
        await t.until(() => t.shown("#chooser"));
        assert.equal(await t.text("#chooser h2"), "Which test?");
        const rows = await t.runner.$$("#chooser li button");
        assert.equal(rows.length, 2);
        assert.match(await rows[0].getText(), /^login\s+Sign in\s+2 steps$/);
        assert.match(await rows[1].getText(), /^Test 2\s+1 step$/);
        assert.equal(await t.shown("dd-test-editor"), false);
        assert.equal(await t.shown("#testMenu"), false, "no Test menu until a test is chosen");
        assert.equal(await t.text("#count"), "2 tests");
        assert.deepEqual(t.ran, []);

        // Choosing a test opens it: its goTo runs.
        await rows[0].click();
        await t.until(async () => (await t.status()) === "Opened the test. Paused before step 2.");
        assert.equal(await t.shown("#chooser"), false);
        assert.equal(await t.inEditor((el) => el.test), 0);
        assert.deepEqual(
          await t.runner.execute(() => [...document.querySelectorAll("#testMenu option")].map((o) => [o.value, o.textContent])),
          [["0", "login"], ["1", "Test 2"]]
        );

        // A recorded step lands in the open test, before its next step.
        t.editor.addEvents([
          { type: "click", locator: { elementText: "A" } },
          { type: "click", locator: { elementText: "B" } },
        ]);
        await t.until(async () => (await t.steps())[0].length === 3);

        // The Test menu switches tests; steps already added stay where they were added.
        await t.runner.execute(() => {
          const menu = document.getElementById("testMenu");
          menu.value = "1";
          menu.dispatchEvent(new Event("change"));
        });
        await t.until(async () => (await t.inEditor((el) => el.test)) === 1);
        assert.deepEqual((await t.steps())[0], [{ goTo: "http://a.test/" }, { click: { elementText: "A" } }, { click: { elementText: "B" } }, { find: "Hi" }]);
        assert.equal((await t.summaries()).length, 1);
        assert.deepEqual(await t.debug(), { next: null, running: false, breakpoints: [], results: {} });
        assert.equal(t.ran.length, 1, "the other test runs nothing on open");
      } finally {
        await t.cleanup();
      }
    });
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
