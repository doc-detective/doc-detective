// Docs-as-tests examples live in two folders (ADR 01277): examples/ runs
// with the shared config, sharded by the Action; config-examples/ holds the
// examples with their own doc-detective.json, each run by its own Action step
// in docs-as-tests.yml. These keep the folders, the workflow, and the scripts
// that read both folders in step.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const YAML = require("yaml");
const { listExampleFiles, exampleDirs } = require("../docs/.scripts/checkDocsAsTests.js");
const { exampleFolders } = require("../docs/.scripts/buildDocsAsTestsSnippets.js");

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const examplesDir = path.join(repoRoot, "docs/docs-as-tests/examples");
const configExamplesDir = path.join(repoRoot, "docs/docs-as-tests/config-examples");
const folders = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name).sort();

describe("docs-as-tests layout", function () {
  it("keeps no doc-detective.json in examples/", function () {
    const own = folders(examplesDir).filter((name) => fs.existsSync(path.join(examplesDir, name, "doc-detective.json")));
    assert.deepEqual(own, []);
  });

  it("gives every config-examples/ folder its own doc-detective.json", function () {
    const names = folders(configExamplesDir);
    assert.ok(names.length > 0);
    assert.deepEqual(names.filter((name) => !fs.existsSync(path.join(configExamplesDir, name, "doc-detective.json"))), []);
  });

  it("checks the examples in both folders", function () {
    assert.deepEqual(exampleDirs, [examplesDir, configExamplesDir]);
    const dirs = new Set(listExampleFiles().map((f) => path.dirname(path.dirname(f))));
    assert.deepEqual([...dirs].sort(), [configExamplesDir, examplesDir].sort());
  });

  it("builds snippets for the examples in both folders", function () {
    const expected = [
      ...folders(examplesDir).map((n) => path.join(examplesDir, n)),
      ...folders(configExamplesDir).map((n) => path.join(configExamplesDir, n)),
    ];
    assert.deepEqual(exampleFolders(), expected);
  });
});

describe("docs-as-tests workflow", function () {
  const workflow = YAML.parse(fs.readFileSync(path.join(repoRoot, ".github/workflows/docs-as-tests.yml"), "utf8"));
  const isAction = (step) => String(step.uses || "").startsWith("doc-detective/github-action@");

  it("runs one own-config Action step per config-examples/ folder on each OS", function () {
    const job = workflow.jobs["docs-as-tests-config"];
    assert.deepEqual(job.strategy.matrix.os, ["ubuntu-latest", "windows-latest"]);
    // One run of all 85 took 39 min on Ubuntu (ADR 01277), so the steps are
    // dealt round-robin to parts, one leg per part and OS.
    const parts = job.strategy.matrix.part;
    assert.deepEqual(parts, [1, 2, 3, 4]);
    const steps = job.steps.filter(isAction);
    const expected = folders(configExamplesDir).map((name) => `docs/docs-as-tests/config-examples/${name}`);
    assert.deepEqual(steps.map((s) => s.with.input), expected);
    steps.forEach((step, i) => {
      assert.equal(step.with.config, `${step.with.input}/doc-detective.json`);
      assert.equal(step.if, `\${{ !cancelled() && matrix.part == ${(i % parts.length) + 1} }}`);
    });
  });

  it("shards the shared-config examples and merges them per OS", function () {
    const shards = workflow.jobs["docs-as-tests"];
    const merge = workflow.jobs["docs-as-tests-merge"];
    const [shardStep] = shards.steps.filter(isAction);
    const [mergeStep] = merge.steps.filter(isAction);
    for (const step of [shardStep, mergeStep]) {
      assert.equal(step.with.config, "docs/docs-as-tests/examples/.doc-detective.json");
      assert.equal(step.with.input, "docs/docs-as-tests/examples");
    }
    assert.equal(mergeStep.with.merge_shards, "true");
    // The Action pairs shards with a merge by the matrix minus `shard`, so
    // the shard legs may carry nothing but `os` and `shard`.
    const legs = shards.strategy.matrix.include;
    for (const leg of legs) assert.deepEqual(Object.keys(leg).sort(), ["os", "shard"]);
    assert.deepEqual([...new Set(legs.map((l) => l.os))], merge.strategy.matrix.os);
    for (const os of merge.strategy.matrix.os) {
      const mine = legs.filter((l) => l.os === os).map((l) => l.shard);
      const total = mine.length;
      assert.deepEqual(mine, Array.from({ length: total }, (_, i) => `${i + 1}/${total}`));
    }
  });
});
