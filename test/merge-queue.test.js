import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

// ADR 01293: in a merge queue, every required check must report on the queue's
// merge_group commit, or the queued PR waits forever. That payload has no
// pull_request, so anything read from it needs a merge_group fallback.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wf = (f) => parseYaml(fs.readFileSync(path.join(repoRoot, ".github", "workflows", f), "utf8"));
const raw = (f) => fs.readFileSync(path.join(repoRoot, ".github", "workflows", f), "utf8");

describe("merge queue support", function () {
  for (const f of ["commitlint.yml", "npm-test.yaml", "all-checks.yml"]) {
    it(`${f} runs on merge_group, since it reports a required check`, function () {
      assert.ok("merge_group" in wf(f).on, `${f} needs an on: merge_group trigger`);
    });
  }

  describe("commitlint (lint)", function () {
    it("checks ADR numbers against the queue's base", function () {
      const step = wf("commitlint.yml").jobs.lint.steps.find((s) => s.name === "Check ADR numbers");
      assert.match(String(step.env.BASE_SHA), /merge_group\.base_sha/);
    });

    it("validates commit messages on the PR only, where the range is known", function () {
      const step = wf("commitlint.yml").jobs.lint.steps.find((s) => s.name === "Validate PR commits");
      assert.equal(step.if, "github.event_name == 'pull_request'");
    });
  });

  describe("Test (npm-test.yaml)", function () {
    it("keeps the PR's matrix shape in the queue, so shards 3 and 4 still report", function () {
      // full-suite runs 2 node 24 shards, and shard 3 and 4 are required.
      const full = String(wf("npm-test.yaml").jobs.test.with["full-suite"]);
      assert.match(full, /github\.event_name != 'merge_group'/);
    });

    it("selects tests from the queue's own diff", function () {
      const decide = wf("npm-test.yaml").jobs.changes.steps.find((s) => s.id === "decide");
      assert.match(String(decide.env.MG_BASE), /merge_group\.base_sha/);
      assert.match(String(decide.run), /git diff --name-only --no-renames "\$MG_BASE" HEAD/);
    });

    it("skips the fixture fan-out in the queue, which isn't required and ran on the PR", function () {
      assert.match(String(wf("npm-test.yaml").jobs.fixtures.if), /github\.event_name != 'merge_group'/);
    });
  });

  describe("all-checks", function () {
    it("checks the merge_group commit in the queue", function () {
      assert.match(raw("all-checks.yml"), /github\.event\.pull_request\.head\.sha \|\| github\.event\.merge_group\.head_sha/);
    });

    it("gives each queue entry its own concurrency group", function () {
      assert.match(String(wf("all-checks.yml").concurrency.group), /github\.event\.pull_request\.number \|\| github\.ref/);
    });
  });
});
