import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = path.join(repoRoot, ".github", "workflows", "test-docs.yml");
const gatePath = path.join(repoRoot, "scripts", "check-uncited-changes.cjs");

// test-docs.yml runs only the specs a pull request affects (`changed`, ADR
// 01283), runs everything nightly and on dispatch, and fails a pull request
// that touches a page with uncited tests.
describe("test-docs workflow", function () {
  let workflow;
  before(function () {
    workflow = parseYaml(fs.readFileSync(workflowPath, "utf8"));
  });

  it("runs nightly, off the hour, and on dispatch", function () {
    const cron = workflow.on.schedule?.[0]?.cron;
    assert.ok(cron, "no schedule");
    assert.notEqual(cron.split(" ")[0], "0");
    assert.ok("workflow_dispatch" in workflow.on);
  });

  for (const job of ["test-docs", "test-docs-windows"]) {
    describe(job, function () {
      let steps;
      before(function () {
        steps = workflow.jobs[job].steps;
      });

      it("checks out full history, so git can find the merge base", function () {
        const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
        assert.equal(checkout.with["fetch-depth"], 0);
      });

      it("sets `changed` only on pull requests", function () {
        const run = steps.find((s) => s.name === "Run Doc Detective on the docs");
        assert.equal(
          run.env?.DOC_DETECTIVE_CONFIG,
          `\${{ github.event_name == 'pull_request' && '{"changed":true}' || '' }}`
        );
      });

      it("gates pull requests on uncited tests in changed pages", function () {
        const gate = steps.find((s) => s.run?.includes("scripts/check-uncited-changes.cjs"));
        assert.ok(gate, "no uncited gate");
        assert.match(gate.if, /always\(\)/);
        assert.match(gate.if, /github\.event_name == 'pull_request'/);
        assert.ok(gate.run.includes("doc-detective-output.json"));
      });
    });
  }

  it("lets the Windows gate pass a selected run that has no Windows tests", function () {
    const gate = workflow.jobs["test-docs-windows"].steps.find((s) => s.name === "Require every Windows test to run");
    assert.match(gate.run, /\.affected/);
  });
});

describe("check-uncited-changes", function () {
  let dir;
  before(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-uncited-gate-"));
  });
  after(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function gate(results) {
    const file = path.join(dir, "results.json");
    fs.writeFileSync(file, JSON.stringify(results));
    return spawnSync(process.execPath, [gatePath, file], { encoding: "utf8" });
  }
  const entry = (page, changed) => ({ specId: page, page, reaches: ["commands"], changed });

  it("passes a run with no `affected`", function () {
    assert.equal(gate({ specs: [] }).status, 0);
  });

  it("only warns about uncited tests the change didn't touch", function () {
    const out = gate({ affected: { uncited: [entry("a.mdx", false)] } });
    assert.equal(out.status, 0);
    assert.match(out.stdout, /::warning::/);
  });

  it("fails on uncited tests in changed pages, naming each page once and the docs", function () {
    const out = gate({
      affected: { uncited: [entry("b.mdx", true), entry("b.mdx", true), entry("c.mdx", true), entry("a.mdx", false)] },
    });
    assert.equal(out.status, 1);
    assert.equal(out.stderr.match(/b\.mdx/g).length, 1);
    assert.match(out.stderr, /c\.mdx/);
    assert.doesNotMatch(out.stderr, /a\.mdx/);
    assert.match(out.stderr, /https:\/\/docs\.doc-detective\.com\/docs\/ci\/citations/);
  });

  it("fails when the results file is missing", function () {
    const out = spawnSync(process.execPath, [gatePath, path.join(dir, "nope.json")], { encoding: "utf8" });
    assert.equal(out.status, 1);
  });
});
