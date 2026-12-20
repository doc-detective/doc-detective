// samples/.doc-detective.json matches Markdown inline statements written as
// link reference definitions, `[label]: # (step ...)`. The label can be any
// valid reference label, so each statement can have its own and markdownlint's
// MD053 (duplicate definitions) passes. Issue #295.
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const samplesConfig = JSON.parse(fs.readFileSync(path.join(root, "samples", ".doc-detective.json"), "utf8"));

describe("samples config: inline statements in link reference definitions", function () {
  this.timeout(60000);
  let detectTests;
  before(async function () {
    ({ detectTests } = await import("../dist/core/index.js"));
  });

  // detectSteps: false isolates inline statements from markup-detected steps.
  const detect = (input) =>
    detectTests({ config: { input: [input], logLevel: "silent", detectSteps: false, fileTypes: samplesConfig.fileTypes } });
  const actions = (test) => test.steps.map((s) => Object.keys(s).find((k) => !["stepId", "location", "description"].includes(k)));

  it("finds every step in kitten-search-inline.md", async function () {
    const specs = await detect(path.join(root, "samples", "kitten-search-inline.md"));
    assert.equal(specs.length, 1);
    assert.deepEqual(actions(specs[0].tests[0]), ["goTo", "record", "find", "type", "find", "stopRecord"]);
  });

  it("gives each statement in kitten-search-inline.md its own label (MD053)", function () {
    const text = fs.readFileSync(path.join(root, "samples", "kitten-search-inline.md"), "utf8");
    const labels = [...text.matchAll(/^\s*\[([^\[\]]+)\]:\s+#/gm)].map((m) => m[1].toLowerCase());
    assert.ok(labels.length > 0);
    assert.equal(new Set(labels).size, labels.length, `duplicate labels: ${labels}`);
  });

  it("matches any label, not only [comment]", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-samples-labels-"));
    try {
      const file = path.join(dir, "labels.md");
      fs.writeFileSync(
        file,
        [
          '[//]: # (test {"testId":"any-label"})',
          "",
          '[open the page]: # (step {"goTo":"https://example.com"})',
          '[step-2]: # (step {"find":"Example Domain"})',
          "",
          "[the end]: # (test end)",
          "",
        ].join("\n")
      );
      const specs = await detect(file);
      assert.equal(specs.length, 1);
      assert.equal(specs[0].tests[0].testId, "any-label");
      assert.deepEqual(actions(specs[0].tests[0]), ["goTo", "find"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
