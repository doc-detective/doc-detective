import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const require = createRequire(import.meta.url);
const script = require.resolve("../scripts/rerun-lost-runners.cjs");
const { decide } = require(script);
const workflows = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.github/workflows"
);
const readWorkflow = (file) =>
  parseYaml(fs.readFileSync(path.join(workflows, file), "utf8"));

const passed = { name: "test / Test (ubuntu-latest)", conclusion: "success" };
const lost = { name: "fixtures / apps (macos-latest)", conclusion: "cancelled" };
const red = { name: "fixtures / general (windows-latest)", conclusion: "failure" };
const releaseSkipped = { name: "release", conclusion: "skipped" };

describe("rerun-lost-runners", function () {
  describe("Test runs", function () {
    const test = (jobs) => decide({ workflow: "Test", jobs }).rerun;

    it("reruns when the only reds are cancelled jobs", function () {
      assert.equal(test([passed, lost]), true);
    });

    it("leaves a run with a real failure or timeout red", function () {
      assert.equal(test([lost, red]), false);
      assert.equal(test([lost, { ...red, conclusion: "timed_out" }]), false);
    });

    it("doesn't count a merge leg that failed because its shard was lost", function () {
      const shard = { name: "fixtures / general (macos-latest, shard 1/2)", conclusion: "cancelled" };
      const merge = { name: "fixtures / general (macos-latest, merged)", conclusion: "failure" };
      assert.equal(test([passed, shard, merge]), true);
      // Another bundle's or OS's merge, or a failed sibling shard, is a real failure.
      assert.equal(test([lost, merge]), false);
      assert.equal(test([shard, { ...merge, name: "fixtures / general (windows-latest, merged)" }]), false);
      assert.equal(test([shard, { ...merge, name: "fixtures / recording (macos-latest, merged)" }]), false);
      assert.equal(test([shard, merge, { name: "fixtures / general (macos-latest, shard 2/2)", conclusion: "failure" }]), false);
    });

    it("leaves a run with no cancelled job alone", function () {
      assert.equal(test([passed]), false);
    });
  });

  describe("Release runs", function () {
    const release = (jobs, state = {}) =>
      decide({
        workflow: "Release",
        jobs,
        isLatestRun: true,
        isBranchHead: true,
        ...state,
      }).rerun;

    it("reruns the branch's latest run when publishing never started", function () {
      assert.equal(release([passed, lost, releaseSkipped]), true);
    });

    it("leaves a real failure red", function () {
      assert.equal(release([lost, red, releaseSkipped]), false);
    });

    it("doesn't rerun when a newer run exists", function () {
      assert.equal(release([lost, releaseSkipped], { isLatestRun: false }), false);
    });

    it("doesn't rerun a commit the branch has moved past", function () {
      // A docs-only merge moves main without starting a Release run, and
      // semantic-release then exits green without publishing.
      assert.equal(release([lost, releaseSkipped], { isBranchHead: false }), false);
    });

    it("doesn't rerun once the release job has started", function () {
      for (const conclusion of ["cancelled", "success"]) {
        assert.equal(release([lost, { name: "release", conclusion }]), false);
      }
    });

    it("says which variables a manual run is missing", function () {
      const { status, stderr } = spawnSync(process.execPath, [script], {
        encoding: "utf8",
        env: { WORKFLOW: "Release", REPO: "o/r", RUN_ID: "1" },
      });
      assert.equal(status, 2);
      assert.match(stderr, /set WORKFLOW_ID, BRANCH, HEAD_SHA\./);
    });

    it("doesn't rerun when the release job is missing", function () {
      const { rerun, reason } = decide({ workflow: "Release", jobs: [lost] });
      assert.equal(rerun, false);
      assert.match(reason, /no `release` job/);
    });
  });

  describe("workflow wiring", function () {
    it("watches both workflows by their current names", function () {
      const { on } = readWorkflow("rerun-lost-runners.yml");
      assert.deepEqual(on.workflow_run.workflows, [
        readWorkflow("npm-test.yaml").name,
        readWorkflow("release.yml").name,
      ]);
    });

    it("gates on a job release.yml still has, with no display name", function () {
      // The API reports a job by `name:` when set, so a rename would make every
      // Release run look unsafe to rerun.
      const job = readWorkflow("release.yml").jobs.release;
      assert.ok(job);
      assert.equal(job.name, undefined);
    });

    it("matches the names fixtures.yml gives shard and merge legs", function () {
      const { jobs } = readWorkflow("fixtures.yml");
      const leg = "${{ matrix.bundle.name }} (${{ matrix.os }}, ";
      assert.equal(jobs["fixtures-sharded"].name, `${leg}shard \${{ matrix.shard }})`);
      assert.equal(jobs["fixtures-merge"].name, `${leg}merged)`);
    });

    it("reruns first attempts of failed runs only", function () {
      const condition = readWorkflow("rerun-lost-runners.yml").jobs.rerun.if;
      assert.match(condition, /conclusion == 'failure'/);
      assert.match(condition, /run_attempt == 1/);
    });
  });
});
