// End to end: describePage() builds the inspector's tree for a browser page
// (ADR 01271), run in headless Chrome the way the engine runs it.
import assert from "node:assert/strict";
import http from "node:http";

const PAGE = `<!doctype html><body><main>
<h1>Drafts</h1>
<div role="group" aria-label="Actions"><button data-testid="save" id="s">Save</button><button>Save</button></div>
<label for="em">Email</label><input id="em" name="email">
<span style="display:none">Hidden</span>
<img src="data:," alt="Logo" width="10" height="10" tabindex="0">
</main></body>`;

describe("describePage end to end", function () {
  this.timeout(300000);
  this.retries(1);
  let describePage, getRunner;

  before(async function () {
    ({ describePage } = await import("../dist/recorder/inspect/tree.js"));
    ({ getRunner } = await import("../dist/core/index.js"));
  });

  it("describes visible interactive and text elements as a tree with rated locators", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    try {
      await runner.url(`data:text/html,${encodeURIComponent(PAGE)}`);
      const nodes = await runner.execute(describePage);
      const brief = (n) => [n.ref, n.role, n.name, n.children.map(brief)];
      assert.deepEqual(nodes.map(brief), [
        ["e1", "h1", "Drafts", []],
        ["e2", "group", "Actions", [["e3", "button", "Save", []], ["e4", "button", "Save", []]]],
        ["e5", "label", "Email", []],
        ["e6", "input", "Email", []],
        ["e7", "img", "Logo", []],
      ]);
      const save = nodes[1].children[0];
      assert.equal(save.id, "s");
      assert.equal(save.testId, "save");
      assert.equal(save.text, "Save");
      assert.ok(save.bounds.width > 0 && Number.isInteger(save.bounds.x));
      assert.deepEqual(
        save.locators.map((l) => [l.kind, l.matches]),
        [["testId", 1], ["id", 1], ["text", 2], ["css", 1]]
      );
      assert.deepEqual(save.locators[0].locator, { elementTestId: "save" });
      assert.deepEqual(
        nodes[3].locators.find((l) => l.kind === "name"),
        { kind: "name", locator: { selector: 'input[name="email"]' }, matches: 1 }
      );
      assert.equal(nodes[3].text, null);
    } finally {
      await cleanup();
    }
  });

  // ADR 01271: `query` and `suggest` counts are the runner's find on the live page.
  it("counts query and suggest matches with the runner's find", async function () {
    const { createEngine } = await import("../dist/recorder/inspect/engine.js");
    const { createInspectSession } = await import("../dist/recorder/inspect/session.js");
    const engine = await createEngine({ headless: true });
    const session = createInspectSession({ engine, output: "unused.spec.json" });
    const ok = async (request) => {
      const response = await session.handle(request);
      assert.equal(response.ok, true, JSON.stringify(response));
      return response.result;
    };
    const page = `<!doctype html><body><p hidden>Delete</p><button>Delete</button>
      <button style="text-transform:uppercase">save</button>
      <button aria-label="Close"><svg width="10" height="10"></svg></button><button>Close</button>
      <div class="a b c d">Four</div></body>`;
    const server = http.createServer((_req, res) => res.end(page));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
      const opened = await session.open(`http://127.0.0.1:${server.address().port}/`);
      assert.equal(opened.ok, true, JSON.stringify(opened));
      const rows = async (fields) => (await ok({ op: "query", ...fields })).map((r) => [r.element.text, r.matches]);
      // A hidden twin doesn't count; rendered text-transform text matches.
      assert.deepEqual(await rows({ elementText: "Delete" }), [["Delete", 1]]);
      assert.deepEqual(await rows({ elementText: "SAVE" }), [["save", 1]]);
      assert.deepEqual(await rows({ elementText: "/^Del/" }), [["Delete", 1]]);
      // Both buttons have the accessible name "Close".
      assert.equal((await rows({ elementAria: "Close" }))[0][1], 2);
      // More than three classes.
      assert.deepEqual(await rows({ elementClass: ["a", "b", "c", "d"] }), [["Four", 1]]);
      const tree = await ok({ op: "tree" });
      const aria = tree.find((n) => n.name === "Close" && !n.text);
      const { locators } = await ok({ op: "suggest", ref: aria.ref });
      assert.equal(locators.find((l) => l.kind === "aria").matches, 2);
      const upper = tree.find((n) => n.text === "save");
      const saved = await ok({ op: "suggest", ref: upper.ref });
      assert.deepEqual(saved.locators.find((l) => l.kind === "text").locator, { elementText: "SAVE" });
      assert.equal(saved.locators.find((l) => l.kind === "text").matches, 1);
    } finally {
      await ok({ op: "close" });
      server.close();
    }
  });

  // ADR 01286: a file:// URL opens, and the test starts with its `goTo`.
  it("opens a file:// URL and keeps it as the test's `goTo`", async function () {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const { pathToFileURL } = await import("node:url");
    const { createEngine } = await import("../dist/recorder/inspect/engine.js");
    const { createInspectSession } = await import("../dist/recorder/inspect/session.js");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-inspect-file-"));
    const file = path.join(dir, "page.html");
    fs.writeFileSync(file, "<!doctype html><body><h1>Local page</h1></body>");
    const url = pathToFileURL(file).href;
    const engine = await createEngine({ headless: true });
    const session = createInspectSession({ engine, output: "unused.spec.json" });
    try {
      const opened = await session.open(url);
      assert.equal(opened.ok, true, JSON.stringify(opened));
      const steps = await session.handle({ op: "steps" });
      assert.deepEqual(steps.result.tests[0].steps, [{ goTo: url }]);
      const found = await session.handle({ op: "query", elementText: "Local page" });
      assert.equal(found.result.length, 1, JSON.stringify(found));
    } finally {
      await session.handle({ op: "close" });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // Appium logs every command. Unread, its output fills the pipe and Appium
  // stops answering, a hundred or so commands in.
  it("keeps answering after hundreds of WebDriver commands", async function () {
    this.timeout(120000);
    this.retries(0);
    const { runner, cleanup } = await getRunner({ headless: true });
    try {
      await runner.url(`data:text/html,${encodeURIComponent("<title>t</title><p>x</p>")}`);
      for (let i = 0; i < 400; i++) assert.equal(await runner.getTitle(), "t");
    } finally {
      await cleanup();
    }
  });

  // ADR 01271's password amendment: the step types the real keys; the test keeps record's variable.
  it("types into a password field but keeps a variable in the test", async function () {
    const { createEngine } = await import("../dist/recorder/inspect/engine.js");
    const { createInspectSession } = await import("../dist/recorder/inspect/session.js");
    const engine = await createEngine({ headless: true });
    const session = createInspectSession({ engine, output: "unused.spec.json" });
    const ok = async (request) => {
      const response = await session.handle(request);
      assert.equal(response.ok, true, JSON.stringify(response));
      return response.result;
    };
    const page = `<!doctype html><body><input id="user"><input type="password" id="pw" data-testid="pw"></body>`;
    const server = http.createServer((_req, res) => res.end(page));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
      assert.equal((await session.open(`http://127.0.0.1:${server.address().port}/`)).ok, true);
      assert.equal((await ok({ op: "do", step: { type: { keys: "kitten", elementId: "user" } } })).variables, undefined);
      assert.deepEqual((await ok({ op: "do", step: { type: { keys: "hunter2", elementTestId: "pw" } } })).variables, ["PASSWORD"]);
      // The page got the real keys.
      assert.equal(await engine.execute("return document.getElementById('pw').value;", "chrome"), "hunter2");
      const steps = (await ok({ op: "steps" })).tests[0].steps;
      assert.deepEqual(steps.slice(1), [
        { type: { keys: "kitten", elementId: "user" } },
        { type: { keys: "$PASSWORD", elementTestId: "pw" } },
      ]);
    } finally {
      await ok({ op: "close" });
      server.close();
    }
  });
});
