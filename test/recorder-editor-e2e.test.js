// End to end: the <dd-test-editor> web component from doc-detective-common/editor,
// driven in headless Chrome (ADR 01270).
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const bundle = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "common", "dist", "editor", "index.js");
const PAGE = `<!doctype html><meta charset="utf-8"><title>Editor</title>
  <dd-test-editor pick></dd-test-editor>
  <script type="module">
    import { describeStep, rateLocator } from "/editor.js";
    window.describeStep = describeStep;
    window.rateLocator = rateLocator;
    const el = document.querySelector("dd-test-editor");
    window.changes = [];
    el.addEventListener("change", (e) => window.changes.push(e.detail));
    el.addEventListener("pickrequest", (e) => { window.picked = e.detail.path; e.detail.resolve({ elementTestId: "save" }); });
  </script>`;

describe("test editor end to end", function () {
  this.timeout(300000);
  this.retries(1);
  let server, base, getRunner;

  before(async function () {
    ({ getRunner } = await import("../dist/core/index.js"));
    server = http.createServer((req, res) => {
      if (req.url === "/editor.js") {
        res.writeHead(200, { "content-type": "text/javascript" });
        return fs.createReadStream(bundle).pipe(res);
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end(PAGE);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(function () {
    server?.close();
  });

  it("edits, validates, and picks steps in a spec", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const inEditor = (fn, ...args) =>
      runner.execute(
        (src, args) => new Function("el", "root", "args", `return (${src})(el, root, args)`)(document.querySelector("dd-test-editor"), document.querySelector("dd-test-editor").shadowRoot, args),
        fn.toString(),
        args
      );
    const field = (p) => runner.$("dd-test-editor").shadow$(`[data-path="${p}"]`);
    const lastChange = () => runner.execute(() => window.changes.at(-1));
    try {
      await runner.url(`${base}/`);
      await runner.waitUntil(() => runner.execute(() => !!customElements.get("dd-test-editor") && !!window.describeStep));

      // Renders each step with its summary.
      const summaries = await inEditor((el, root) => {
        el.spec = {
          tests: [{ description: "Demo", steps: [{ goTo: "https://example.com" }, { dragAndDrop: { source: { elementText: "A" }, target: "B" } }] }],
        };
        return [...root.querySelectorAll(".summary")].map((s) => s.textContent);
      });
      assert.deepEqual(summaries, ["Go to https://example.com", "dragAndDrop step"]);
      assert.equal(await inEditor((el, root) => root.querySelector("[data-path='/tests/0/description']").value), "Demo");

      // Editing a field updates `spec` and fires `change`.
      await inEditor((el, root) => root.querySelectorAll(".summary")[1].click());
      await (await field("/dragAndDrop/duration")).setValue("250");
      assert.equal(await inEditor((el) => el.spec.tests[0].steps[1].dragAndDrop.duration), 250);
      assert.equal((await lastChange()).valid, true);
      assert.equal((await lastChange()).spec.tests[0].steps[1].dragAndDrop.duration, 250);

      // An invalid value shows an inline error on that field.
      await (await field("/dragAndDrop/duration")).setValue("-5");
      const invalid = await inEditor((el, root) => {
        const input = root.querySelector("[data-path='/dragAndDrop/duration']");
        const ids = (input.getAttribute("aria-describedby") || "").split(" ");
        return { aria: input.getAttribute("aria-invalid"), text: ids.map((id) => root.getElementById(id)?.textContent).join(" ") };
      });
      assert.equal(invalid.aria, "true");
      assert.match(invalid.text, /`duration` must be 0 or more\./);
      assert.equal((await lastChange()).valid, false);
      assert.equal((await inEditor((el) => el.validate())).errors[0].path, "/tests/0/steps/1/dragAndDrop/duration");
      await (await field("/dragAndDrop/duration")).setValue("250");
      assert.equal((await lastChange()).valid, true);

      // Switching the source from locator fields to text keeps the text.
      await inEditor((el, root) => {
        const radio = [...root.querySelectorAll("input[type=radio][name='/dragAndDrop/source']")].find((r) => r.labels[0].textContent === "Element (simple)");
        radio.click();
      });
      assert.equal(await inEditor((el) => el.spec.tests[0].steps[1].dragAndDrop.source), "A");
      assert.equal(await inEditor((el, root) => root.querySelector("[data-path='/dragAndDrop/source']").value), "A");

      // addStep appends the step and opens it.
      const added = await inEditor((el, root) => {
        el.addStep({ click: { elementText: "Save", button: "right" } });
        const rows = root.querySelectorAll(".summary");
        return { count: rows.length, open: rows[2].getAttribute("aria-expanded"), summary: rows[2].textContent };
      });
      assert.deepEqual(added, { count: 3, open: "true", summary: "Click “Save”" });

      // With `open: false`, the step arrives collapsed and the open step stays open.
      const collapsed = await inEditor((el, root) => {
        el.addStep({ find: "Done" }, 0, { open: false });
        const rows = root.querySelectorAll(".summary");
        return { count: rows.length, expanded: [...rows].map((r) => r.getAttribute("aria-expanded")), bodies: root.querySelectorAll(".body").length };
      });
      assert.deepEqual(collapsed, { count: 4, expanded: ["false", "false", "true", "false"], bodies: 1 });
      await inEditor((el) => { const spec = el.spec; spec.tests[0].steps.pop(); el.spec = spec; });
      await inEditor((el, root) => root.querySelectorAll(".summary")[2].click());

      // Pick on the page fills the locator and keeps the other keys.
      await inEditor((el, root) => root.querySelector("button.pick[data-for='/click']").click());
      await runner.waitUntil(() => inEditor((el) => !!el.spec.tests[0].steps[2].click.elementTestId));
      assert.equal(await runner.execute(() => window.picked), "/tests/0/steps/2/click");
      assert.deepEqual(await inEditor((el) => el.spec.tests[0].steps[2].click), { button: "right", elementTestId: "save" });

      // Moving and deleting steps, from each row's ⋯ menu.
      const order = await inEditor((el, root) => {
        const item = (n, label) => [...root.querySelectorAll(`[role=menu][aria-label='Step ${n} options'] [role=menuitem]`)].find((i) => i.textContent === label);
        item(3, "Move up").click();
        item(1, "Delete").click();
        return el.spec.tests[0].steps.map((s) => Object.keys(s)[0]);
      });
      assert.deepEqual(order, ["click", "dragAndDrop"]);
      assert.equal(await runner.execute(() => window.describeStep({ find: "Welcome" })), "Find “Welcome”");
      assert.deepEqual(await runner.execute(() => window.rateLocator({ elementId: "go" })), { kind: "ID", rating: "Good" });
    } finally {
      await cleanup();
    }
  });

  it("numbers rows, names their locators, and offers a ⋯ menu (ADR 01283)", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const inEditor = (fn, ...args) =>
      runner.execute(
        (src, args) => new Function("el", "root", "args", `return (${src})(el, root, args)`)(document.querySelector("dd-test-editor"), document.querySelector("dd-test-editor").shadowRoot, args),
        fn.toString(),
        args
      );
    try {
      await runner.url(`${base}/`);
      await runner.waitUntil(() => runner.execute(() => !!customElements.get("dd-test-editor") && !!window.describeStep));

      // An empty test says how to add steps, naming Chrome only where picking works.
      const empty = await inEditor((el, root) => {
        const text = () => root.querySelector(".empty").textContent;
        const withPick = text();
        el.removeAttribute("pick");
        const without = text();
        el.setAttribute("pick", "");
        return [withPick, without];
      });
      assert.deepEqual(empty, ["No steps yet. Click and type in Chrome, or add a step.", "No steps yet."]);

      // The description has a label and a placeholder.
      const description = await inEditor((el, root) => {
        const input = root.querySelector("[data-path='/tests/0/description']");
        return { label: input.labels[0].textContent, placeholder: input.placeholder };
      });
      assert.deepEqual(description, { label: "Description", placeholder: "What this test checks" });

      // Each row: number, summary, and how it finds its element, or its target.
      const rows = await inEditor((el, root) => {
        el.spec = { tests: [{ steps: [{ goTo: "https://example.com" }, { click: { elementTestId: "submit-login" } }, { wait: 5 }] }] };
        return [...root.querySelectorAll("li.step")].map((li) => ({
          n: li.querySelector(".num").textContent,
          summary: li.querySelector(".summary").textContent,
          loc: li.querySelector(".loc")?.textContent ?? null,
          rating: li.querySelector(".loc")?.getAttribute("data-rating") ?? null,
        }));
      });
      assert.deepEqual(rows, [
        { n: "1", summary: "Go to https://example.com", loc: "https://example.com", rating: null },
        { n: "2", summary: "Click test ID `submit-login`", loc: "By test ID submit-login · Recommended", rating: "Recommended" },
        { n: "3", summary: "wait step", loc: null, rating: null },
      ]);

      // Clicking a row's second line opens the step.
      assert.equal(await inEditor((el, root) => { root.querySelectorAll(".loc")[0].click(); return root.querySelectorAll(".summary")[0].getAttribute("aria-expanded"); }), "true");

      // The ⋯ menu: four items, keyboard first, Escape closes it.
      const menu = await inEditor((el, root) => {
        const btn = root.querySelector("button.more");
        btn.click();
        const m = root.getElementById(btn.getAttribute("popovertarget"));
        return {
          label: btn.getAttribute("aria-label"),
          haspopup: btn.getAttribute("aria-haspopup"),
          open: m.matches(":popover-open"),
          items: [...m.querySelectorAll("[role=menuitem]")].map((i) => [i.textContent, i.disabled]),
        };
      });
      assert.deepEqual(menu, {
        label: "Step 1 options",
        haspopup: "menu",
        open: true,
        items: [["Move up", true], ["Move down", false], ["Duplicate", false], ["Delete", false]],
      });
      // Opening moves focus to the first item that applies.
      assert.equal(await inEditor((el, root) => root.activeElement?.textContent), "Move down");
      await runner.keys(["ArrowDown"]);
      assert.equal(await inEditor((el, root) => root.activeElement?.textContent), "Duplicate");
      await runner.keys(["Enter"]);
      assert.deepEqual(await inEditor((el) => el.spec.tests[0].steps.map((s) => Object.keys(s)[0])), ["goTo", "goTo", "click", "wait"]);
      await inEditor((el, root) => root.querySelectorAll("button.more")[3].click());
      await runner.keys(["Escape"]);
      // The popover's toggle event, which returns focus, fires after Escape.
      await runner.waitUntil(() => inEditor((el, root) => !root.querySelector(":popover-open") && !!root.activeElement), { timeout: 5000 }).catch(() => {});
      assert.deepEqual(
        await inEditor((el, root) => ({ open: !!root.querySelector(":popover-open"), focused: root.activeElement?.getAttribute("aria-label") })),
        { open: false, focused: "Step 4 options" }
      );
    } finally {
      await cleanup();
    }
  });

  it("adds steps from the action picker (ADR 01283)", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const inEditor = (fn, ...args) =>
      runner.execute(
        (src, args) => new Function("el", "root", "args", `return (${src})(el, root, args)`)(document.querySelector("dd-test-editor"), document.querySelector("dd-test-editor").shadowRoot, args),
        fn.toString(),
        args
      );
    const panel = () =>
      inEditor((el, root) => {
        const d = root.querySelector("dd-action-picker").shadowRoot.querySelector("dialog.picker");
        return {
          open: d.open,
          heading: d.querySelector(".actions h3").textContent,
          items: [...d.querySelectorAll(".actions button")].map((b) => b.querySelector(".name").textContent),
          none: d.querySelector(".none")?.textContent ?? null,
          choice: d.querySelector(".choice").textContent,
          go: [d.querySelector(".go").textContent, d.querySelector(".go").disabled],
        };
      });
    const choose = (name) =>
      inEditor((el, root, [name]) => [...root.querySelector("dd-action-picker").shadowRoot.querySelectorAll("dialog.picker .actions button")].find((b) => b.querySelector(".name").textContent === name).click(), name);
    const category = (name) =>
      inEditor((el, root, [name]) => [...root.querySelector("dd-action-picker").shadowRoot.querySelectorAll("dialog.picker .cats button")].find((b) => b.querySelector(".cat").textContent === name).click(), name);
    const search = (q) =>
      inEditor((el, root, [q]) => {
        const input = root.querySelector("dd-action-picker").shadowRoot.querySelector("dialog.picker input[type=search]");
        input.value = q;
        input.dispatchEvent(new Event("input"));
      }, q);
    try {
      await runner.url(`${base}/`);
      await runner.waitUntil(() => runner.execute(() => !!customElements.get("dd-test-editor") && !!window.describeStep));

      // + Add a step opens the panel on Suggested, with every category and its count.
      const opened = await inEditor((el, root) => {
        root.querySelector("button.add-step").click();
        const d = root.querySelector("dd-action-picker").shadowRoot.querySelector("dialog.picker");
        return {
          cats: [...d.querySelectorAll(".cats button")].map((b) => `${b.querySelector(".cat").textContent} ${b.querySelector(".count").textContent}`),
          pressed: d.querySelector(".cats [aria-pressed=true] .cat").textContent,
          placeholder: d.querySelector("input[type=search]").placeholder,
          note: [...d.querySelectorAll(".actions button")].map((b) => b.querySelector(".note")?.textContent ?? null),
        };
      });
      assert.deepEqual(opened, {
        cats: ["Suggested 4", "Elements 6", "Page 3", "Screenshots and video 4", "Code and APIs 6", "Session and data 6", "Apps and windows 2"],
        pressed: "Suggested",
        placeholder: "Search 27 actions, like click, screenshot, or http",
        note: ["You pick the element next", "You pick the element next", "You pick the element next", null],
      });
      assert.deepEqual(await panel(), {
        open: true,
        heading: "Suggested",
        items: ["Check it’s on the page", "Screenshot it", "Click", "Wait"],
        none: null,
        choice: "Choose an action.",
        go: ["Add step", true],
      });

      // Search filters every action; no match says what to try.
      await search("http");
      assert.deepEqual((await panel()).items, ["Send an HTTP request"]);
      assert.equal((await panel()).heading, "Results for “http”");
      await search("zzz");
      assert.equal((await panel()).none, "No action matches. Try another word, like click, check, or wait.");

      // An action with no element: Add step adds it open on its fields.
      await category("Page");
      await choose("Go to a page");
      assert.deepEqual((await panel()).choice, "Go to a page: you set its options in the new step.");
      await inEditor((el, root) => root.querySelector("dd-action-picker").shadowRoot.querySelector("dialog.picker .go").click());
      const added = await inEditor((el, root) => ({
        open: root.querySelector("dd-action-picker").shadowRoot.querySelector("dialog.picker").open,
        step: el.spec.tests[0].steps[0],
        expanded: root.querySelector(".summary").getAttribute("aria-expanded"),
      }));
      assert.equal(added.open, false);
      assert.deepEqual(Object.keys(added.step), ["goTo"]);
      assert.equal(added.expanded, "true");

      // An element action with `pick`: Pick element adds the step and asks for its locator.
      await inEditor((el, root) => root.querySelector("button.add-step").click());
      await choose("Click");
      assert.deepEqual((await panel()).choice, "Click: pick the element on the page next.");
      assert.deepEqual((await panel()).go, ["Pick element", false]);
      await inEditor((el, root) => root.querySelector("dd-action-picker").shadowRoot.querySelector("dialog.picker .go").click());
      await runner.waitUntil(() => inEditor((el) => !!el.spec.tests[0].steps[1]?.click?.elementTestId));
      assert.equal(await runner.execute(() => window.picked), "/tests/0/steps/1/click");
      assert.deepEqual(await inEditor((el) => el.spec.tests[0].steps[1]), { click: { elementTestId: "save" } });

      // Without `pick`, the same choice adds the step from its example instead.
      await inEditor((el, root) => { el.removeAttribute("pick"); root.querySelector("button.add-step").click(); });
      await choose("Click");
      assert.deepEqual((await panel()).go, ["Add step", false]);
      assert.equal(await inEditor((el, root) => root.querySelector("dd-action-picker").shadowRoot.querySelector("dialog.picker .note")), null);
      await inEditor((el, root) => root.querySelector("dd-action-picker").shadowRoot.querySelector("dialog.picker .go").click());
      assert.equal(await inEditor((el) => el.spec.tests[0].steps.length), 3);

      // Escape and ✕ close the panel.
      await inEditor((el, root) => root.querySelector("button.add-step").click());
      await runner.keys(["Escape"]);
      assert.equal((await panel()).open, false);
      await inEditor((el, root) => { root.querySelector("button.add-step").click(); root.querySelector("dd-action-picker").shadowRoot.querySelector("dialog.picker button.close").click(); });
      assert.equal((await panel()).open, false);
      assert.equal(await inEditor((el) => el.spec.tests[0].steps.length), 3);
    } finally {
      await cleanup();
    }
  });

  it("draws an annotate step's annotations as forms with a Type switch (ADR 01283)", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const inEditor = (fn, ...args) =>
      runner.execute(
        (src, args) => new Function("el", "root", "args", `return (${src})(el, root, args)`)(document.querySelector("dd-test-editor"), document.querySelector("dd-test-editor").shadowRoot, args),
        fn.toString(),
        args
      );
    const form = () =>
      inEditor((el, root) => {
        const box = root.querySelector("fieldset[data-path='/annotate/add/0']");
        return {
          json: !!root.querySelector("textarea[data-path^='/annotate']"),
          types: [...box.querySelectorAll(":scope > .switch[aria-label='Type'] input")].map((r) => [r.nextSibling.textContent, r.checked]),
          fields: [...box.querySelectorAll(":scope > fieldset > legend > code, :scope > .field label > code")].map((c) => c.textContent),
          adds: [...box.querySelectorAll(":scope > select option")].map((o) => o.value).filter(Boolean),
        };
      });
    try {
      await runner.url(`${base}/`);
      await runner.waitUntil(() => runner.execute(() => !!customElements.get("dd-test-editor") && !!window.describeStep));
      await inEditor((el, root) => {
        el.spec = { tests: [{ steps: [{ annotate: { add: [{ outline: "#save" }] } }] }] };
        root.querySelector(".summary").click();
      });
      // One box per annotation, its type as a switch, and no JSON box.
      const before = await form();
      assert.equal(before.json, false);
      assert.deepEqual(before.types, [["outline", true], ["arrow", false], ["badge", false], ["callout", false], ["blur", false], ["text", false]]);
      assert.equal(before.fields[0], "outline");
      assert.equal(before.adds.some((k) => ["arrow", "badge", "callout", "blur", "text"].includes(k)), false);
      assert.equal(before.adds.includes("label"), true);

      // Switching the type keeps the target.
      await inEditor((el, root) => {
        const radio = [...root.querySelectorAll(".switch[aria-label='Type'] input")].find((r) => r.nextSibling.textContent === "callout");
        radio.click();
      });
      assert.deepEqual(await inEditor((el) => el.spec.tests[0].steps[0]), { annotate: { add: [{ callout: "#save" }] } });
      assert.equal((await form()).fields[0], "callout");

      // + Add an item adds an annotation that starts as an outline; ✕ removes one.
      await inEditor((el, root) => root.querySelector("fieldset[data-path='/annotate/add'] > .add-item").click());
      assert.deepEqual(await inEditor((el) => el.spec.tests[0].steps[0].annotate.add), [{ callout: "#save" }, { outline: "" }]);
      await inEditor((el, root) => root.querySelector("fieldset[data-path='/annotate/add/0'] > legend .remove").click());
      assert.deepEqual(await inEditor((el) => el.spec.tests[0].steps[0].annotate.add), [{ outline: "" }]);
    } finally {
      await cleanup();
    }
  });

  it("draws run state, asks the host to run, and places new steps (ADR 01284)", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const inEditor = (fn, ...args) =>
      runner.execute(
        (src, args) => new Function("el", "root", "args", `return (${src})(el, root, args)`)(document.querySelector("dd-test-editor"), document.querySelector("dd-test-editor").shadowRoot, args),
        fn.toString(),
        args
      );
    const bar = () => inEditor((el, root) => root.querySelector(".runbar") && [...root.querySelectorAll(".runbar button")].map((b) => [b.textContent, b.disabled]));
    const item = (n, label) =>
      inEditor((el, root, [n, label]) => [...root.querySelectorAll(`[role=menu][aria-label='Step ${n} options'] [role=menuitem]`)].find((i) => i.textContent === label).click(), n, label);
    const FOUR = { tests: [{ steps: [{ goTo: "https://example.com" }, { find: "A" }, { find: "B" }, { find: "C" }] }] };
    const finds = () => inEditor((el) => el.spec.tests[0].steps.map((s) => s.find ?? "goTo"));
    const openRow = () => inEditor((el, root) => [...root.querySelectorAll("li.step")].findIndex((li) => li.classList.contains("open")));
    try {
      await runner.url(`${base}/`);
      await runner.waitUntil(() => runner.execute(() => !!customElements.get("dd-test-editor") && !!window.describeStep));
      await inEditor((el, root, [spec]) => {
        window.runs = [];
        window.edits = [];
        el.addEventListener("runrequest", (e) => window.runs.push(e.detail));
        el.addEventListener("stepchange", (e) => window.edits.push(e.detail));
        el.spec = spec;
      }, FOUR);

      // Without `debug`: no toolbar, plain numbers, no marks, and the ⋯ menu as before.
      assert.equal(await bar(), null);
      assert.deepEqual(
        await inEditor((el, root) => ({
          debug: el.debug,
          numButtons: root.querySelectorAll("button.num").length,
          marks: root.querySelectorAll(".next-mark, .result, li.pending, li.next").length,
          items: [...root.querySelector("[role=menu]").querySelectorAll("[role=menuitem]")].map((i) => i.textContent),
        })),
        { debug: null, numButtons: 0, marks: 0, items: ["Move up", "Move down", "Duplicate", "Delete"] }
      );

      // The toolbar: idle, running, and paused.
      await inEditor((el) => { el.debug = { next: null, running: false, breakpoints: [], results: {} }; });
      assert.deepEqual(await bar(), [["Run", false], ["Step", false], ["Pause", true], ["Stop", true]]);
      await inEditor((el) => { el.debug = { next: 2, running: true, breakpoints: [3], results: { 0: "pass", 1: "fail" } }; });
      assert.deepEqual(await bar(), [["Continue", true], ["Step", true], ["Pause", false], ["Stop", false]]);
      await inEditor((el) => { el.debug = { next: 2, running: false, breakpoints: [3], results: { 0: "pass", 1: "fail" } }; });
      assert.deepEqual(await bar(), [["Continue", false], ["Step", false], ["Pause", true], ["Stop", false]]);

      // Rows: Next, ✓, ✕, and breakpoints on the number.
      const rows = await inEditor((el, root) =>
        [...root.querySelectorAll("li.step")].map((li) => {
          const num = li.querySelector("button.num");
          const result = li.querySelector(".result");
          return {
            next: li.classList.contains("next") ? li.querySelector(".next-mark").textContent : null,
            result: result ? [result.textContent, result.getAttribute("aria-label")] : null,
            num: [num.textContent, num.getAttribute("aria-label"), num.getAttribute("aria-pressed")],
          };
        })
      );
      assert.deepEqual(rows, [
        { next: null, result: ["✓", "Passed"], num: ["1", "Breakpoint on step 1", "false"] },
        { next: null, result: ["✕", "Failed"], num: ["2", "Breakpoint on step 2", "false"] },
        { next: "Next", result: null, num: ["3", "Breakpoint on step 3", "false"] },
        { next: null, result: null, num: ["4", "Breakpoint on step 4", "true"] },
      ]);
      assert.deepEqual(
        await inEditor((el, root) => [...root.querySelectorAll("[role=menu][aria-label='Step 4 options'] [role=menuitem]")].map((i) => i.textContent)),
        ["Run to here", "Run from here", "Move up", "Move down", "Duplicate", "Delete"]
      );

      // Each control asks the host; the editor leaves `debug` as it was.
      await inEditor((el, root) => {
        const button = (label) => [...root.querySelectorAll(".runbar button")].find((b) => b.textContent === label);
        button("Continue").click();
        button("Step").click();
        button("Stop").click();
        el.debug = { ...el.debug, running: true };
        button("Pause").click();
        el.debug = { ...el.debug, running: false };
        root.querySelectorAll("button.num")[1].click();
      });
      await item(4, "Run to here");
      await item(4, "Run from here");
      assert.deepEqual(await runner.execute(() => window.runs), [
        { action: "run" },
        { action: "step" },
        { action: "stop" },
        { action: "pause" },
        { action: "breakpoint", index: 1 },
        { action: "runTo", index: 3 },
        { action: "runFrom", index: 3 },
      ]);
      assert.deepEqual(await inEditor((el) => el.debug), { next: 2, running: false, breakpoints: [3], results: { 0: "pass", 1: "fail" } });
      // A number click toggles a breakpoint, not the step.
      assert.equal(await openRow(), -1);

      // insertionIndex: before the next step during a run, else after the open step, else at the end.
      assert.equal(await inEditor((el) => el.insertionIndex()), 2);
      await inEditor((el, root) => { el.debug = { next: null, running: false, breakpoints: [], results: {} }; root.querySelectorAll(".summary")[0].click(); });
      assert.equal(await inEditor((el) => el.insertionIndex()), 1);
      await inEditor((el, root) => root.querySelectorAll(".summary")[0].click());
      assert.equal(await inEditor((el) => el.insertionIndex(0)), 4);
      assert.equal(await inEditor((el) => { el.debug = null; return el.insertionIndex(); }), 4);

      // addStep: to the insertion point, or to `at`, keeping the open step open.
      await inEditor((el, root) => { window.edits = []; el.debug = { next: 2, running: false, breakpoints: [], results: {} }; root.querySelectorAll(".summary")[3].click(); });
      assert.equal(await inEditor((el) => el.addStep({ find: "New" }, 0, { open: false, ran: true })), 2);
      assert.deepEqual(await finds(), ["goTo", "A", "New", "B", "C"]);
      assert.equal(await openRow(), 4);
      assert.equal(await inEditor((el) => el.addStep({ find: "Top" }, 0, { at: 0 })), 0);
      assert.deepEqual(await finds(), ["Top", "goTo", "A", "New", "B", "C"]);
      assert.equal(await openRow(), 0);
      assert.deepEqual(await runner.execute(() => window.edits), [
        { test: 0, kind: "inserted", at: 2, ran: true },
        { test: 0, kind: "inserted", at: 0, ran: false },
      ]);

      // stepchange for Duplicate, Delete, Move up, and Move down; none for `spec` or edits in place.
      await inEditor((el, root, [spec]) => { el.debug = null; el.spec = spec; window.edits = []; }, FOUR);
      await item(2, "Duplicate");
      await item(3, "Delete");
      await item(3, "Move up");
      await item(1, "Move down");
      assert.deepEqual(await finds(), ["B", "goTo", "A", "C"]);
      await inEditor((el, root) => {
        root.querySelectorAll(".summary")[0].click();
        const input = root.querySelector("[data-path='/find']");
        input.value = "A2";
        input.dispatchEvent(new Event("input"));
      });
      assert.deepEqual(await runner.execute(() => window.edits), [
        { test: 0, kind: "inserted", at: 2, ran: false },
        { test: 0, kind: "removed", at: 2 },
        { test: 0, kind: "moved", from: 2, to: 1 },
        { test: 0, kind: "moved", from: 0, to: 1 },
      ]);

      // `pending`: a dashed row at the insertion point, not a step and not counted.
      const pending = () =>
        inEditor((el, root) => {
          const items = [...root.querySelectorAll("ol.steps > li")];
          const row = root.querySelector("li.pending");
          return row && {
            at: items.indexOf(row),
            text: row.textContent,
            nums: [...root.querySelectorAll("li.step .num")].map((n) => n.textContent),
          };
        });
      await inEditor((el, root, [spec]) => { el.spec = spec; el.pending = "Click “Save”"; el.debug = { next: 2, running: false, breakpoints: [], results: {} }; }, FOUR);
      assert.deepEqual(await pending(), { at: 2, text: "Click “Save”Recording. It lands when you take your next action.", nums: ["1", "2", "3", "4"] });
      await inEditor((el, root) => { el.debug = null; root.querySelectorAll(".summary")[0].click(); });
      assert.equal((await pending()).at, 1);
      await inEditor((el, root) => root.querySelectorAll(".summary")[0].click());
      assert.equal((await pending()).at, 4);
      assert.equal(await inEditor((el) => { el.pending = null; return el.shadowRoot.querySelector("li.pending"); }), null);

      // `test`: one test shown, the others kept in `spec`; `debug` applies to it.
      const shown = await inEditor((el, root) => {
        el.spec = { tests: [{ steps: [{ find: "First" }] }, { description: "Second", steps: [{ find: "X" }, { find: "Y" }] }] };
        const all = root.querySelectorAll("section.test").length;
        el.test = 1;
        el.debug = { next: 1, running: false, breakpoints: [], results: { 0: "pass" } };
        const one = {
          sections: root.querySelectorAll("section.test").length,
          headings: root.querySelectorAll("h2").length,
          description: root.querySelector("[data-path='/tests/1/description']")?.value,
          summaries: [...root.querySelectorAll(".summary")].map((s) => s.textContent),
          next: [...root.querySelectorAll("li.step")].findIndex((li) => li.classList.contains("next")),
          insertion: el.insertionIndex(),
          tests: el.spec.tests.length,
        };
        el.test = null;
        el.debug = null;
        return { all, one, after: root.querySelectorAll("section.test").length };
      });
      assert.deepEqual(shown, {
        all: 2,
        one: { sections: 1, headings: 0, description: "Second", summaries: ["Find “X”", "Find “Y”"], next: 1, insertion: 1, tests: 2 },
        after: 2,
      });
    } finally {
      await cleanup();
    }
  });

  it("edits one step in <dd-step-form> (ADR 01283)", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const inForm = (fn, ...args) =>
      runner.execute(
        (src, args) => {
          const el = document.querySelector("dd-step-form");
          return new Function("el", "root", "args", `return (${src})(el, root, args)`)(el, el.shadowRoot, args);
        },
        fn.toString(),
        args
      );
    try {
      await runner.url(`${base}/`);
      await runner.waitUntil(() => runner.execute(() => !!customElements.get("dd-step-form")));
      await runner.execute(() => {
        const el = document.createElement("dd-step-form");
        window.formChanges = [];
        el.addEventListener("change", (e) => window.formChanges.push(e.detail));
        document.body.append(el);
        el.step = { annotate: { add: [{ outline: "#save" }] } };
      });
      // The step's body only: Fields and JSON tabs, the fields, More options; no rows or + Add a step.
      const shape = await inForm((el, root) => ({
        tabs: [...root.querySelectorAll("[role=tab]")].map((t) => t.textContent),
        rows: root.querySelectorAll("li.step, .add-step, .desc-label").length,
        types: [...root.querySelectorAll(".switch[aria-label='Type'] input")].map((r) => r.nextSibling.textContent),
        more: !!root.querySelector("details summary"),
      }));
      assert.deepEqual(shape, { tabs: ["Fields", "JSON"], rows: 0, types: ["outline", "arrow", "badge", "callout", "blur", "text"], more: true });

      // Edits change `step` and fire `change` with the step and whether it's valid.
      await inForm((el, root) => [...root.querySelectorAll(".switch[aria-label='Type'] input")].find((r) => r.nextSibling.textContent === "arrow").click());
      assert.deepEqual(await inForm((el) => el.step), { annotate: { add: [{ arrow: "#save" }] } });
      assert.deepEqual(await runner.execute(() => window.formChanges.at(-1)), { step: { annotate: { add: [{ arrow: "#save" }] } }, valid: true });
      await inForm((el, root) => [...root.querySelectorAll("[role=tab]")].find((t) => t.textContent === "JSON").click());
      await inForm((el, root) => {
        const area = root.querySelector("textarea");
        area.value = JSON.stringify({ annotate: { add: [{ arrow: "#save", duration: -1 }] } });
        area.dispatchEvent(new Event("input"));
      });
      assert.equal(await runner.execute(() => window.formChanges.at(-1).valid), false);
      // `step` returns a copy, and setting it redraws.
      await inForm((el) => { el.step.click = 1; el.step = { click: "Save" }; });
      assert.deepEqual(await inForm((el) => el.step), { click: "Save" });
    } finally {
      await cleanup();
    }
  });
});

