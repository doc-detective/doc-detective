// samples/.doc-detective.json matches Markdown inline statements written as
// link reference definitions, `[label]: # (step ...)`. The label can be any
// valid reference label. The sample uses `[//]`, which markdownlint's MD053
// (unused or duplicate definitions) ignores by default. Issue #295.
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

  it("runs only the inline steps of kitten-search-inline.md, with step detection on", async function () {
    const specs = await detectTests({
      config: { input: [path.join(root, "samples", "kitten-search-inline.md")], logLevel: "silent", detectSteps: true, fileTypes: samplesConfig.fileTypes },
    });
    assert.equal(specs[0].tests.length, 1);
    assert.deepEqual(actions(specs[0].tests[0]), ["goTo", "record", "find", "type", "find", "stopRecord"]);
  });

  it("labels every statement in kitten-search-inline.md `[//]`, which MD053 ignores", function () {
    const text = fs.readFileSync(path.join(root, "samples", "kitten-search-inline.md"), "utf8");
    const labels = [...text.matchAll(/^\s*\[([^\[\]]+)\]:\s+#/gm)].map((m) => m[1]);
    assert.ok(labels.length > 0);
    assert.deepEqual([...new Set(labels)], ["//"], `labels: ${labels}`);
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
          // A step after the end statement lands in another test only if `[the end]` was recognized.
          '[after]: # (step {"find":"After the end"})',
          "",
        ].join("\n")
      );
      const specs = await detect(file);
      assert.equal(specs.length, 1);
      const [labeled, ...rest] = specs[0].tests;
      assert.equal(labeled.testId, "any-label");
      assert.deepEqual(actions(labeled), ["goTo", "find"]);
      assert.deepEqual(rest.flatMap(actions), ["find"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
