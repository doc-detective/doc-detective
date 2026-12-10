// End to end: describePage() builds the inspector's tree for a browser page
// (ADR 01271), run in headless Chrome the way the engine runs it.
import assert from "node:assert/strict";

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
});
