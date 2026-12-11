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
    import { describeStep } from "/editor.js";
    window.describeStep = describeStep;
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

      // Moving and deleting steps.
      const order = await inEditor((el, root) => {
        root.querySelector("button[aria-label='Move step 3 up']").click();
        root.querySelector("button[aria-label='Delete step 1']").click();
        return el.spec.tests[0].steps.map((s) => Object.keys(s)[0]);
      });
      assert.deepEqual(order, ["click", "dragAndDrop"]);
      assert.equal(await runner.execute(() => window.describeStep({ find: "Welcome" })), "Find “Welcome”");
    } finally {
      await cleanup();
    }
  });
});
