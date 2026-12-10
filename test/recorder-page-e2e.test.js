// End to end: the Recorder page served by the editor server, in headless
// Chrome (ADR 01270). Events and picks come from the server side, as `record`
// would feed them.
import assert from "node:assert/strict";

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

      // Recorded steps flow in; the last one waits until the next arrives.
      editor.addEvents([
        { type: "navigate", url: "http://a/" },
        { type: "click", locator: { elementText: "Sign in" } },
      ]);
      await runner.waitUntil(async () => (await summaries()).length === 1);
      assert.deepEqual(await summaries(), ["Go to http://a/"]);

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
