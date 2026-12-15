import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

// ADR 01292: Low-tier PRs merge with no person, so they must pass ALL of CI,
// not just the required checks. `all-checks` is the one required check that
// says so.
const require = createRequire(import.meta.url);
const { evaluate, IGNORE } = require("../scripts/all-checks.cjs");
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const run = (name, status, conclusion = null) => ({ name, status, conclusion });
const status = (context, state) => ({ context, state });

describe("all-checks", function () {
  describe("evaluate", function () {
    it("passes when every other check succeeded, skipped, or was neutral", function () {
      const r = evaluate(
        [run("lint", "completed", "success"), run("fixtures / ios", "completed", "skipped"), run("CodeRabbit", "completed", "neutral")],
        [status("license/cla", "success")]
      );
      assert.equal(r.state, "pass");
    });

    it("fails on any failure, cancellation, timeout, or required action", function () {
      for (const c of ["failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"]) {
        const r = evaluate([run("lint", "completed", "success"), run("vale", "completed", c)], []);
        assert.equal(r.state, "fail", c);
        assert.deepEqual(r.failing, [`vale (${c})`]);
      }
    });

    it("fails on a failed or errored commit status", function () {
      for (const s of ["failure", "error"]) {
        assert.equal(evaluate([run("lint", "completed", "success")], [status("ext", s)]).state, "fail", s);
      }
    });

    it("waits while a check or status is still running", function () {
      assert.equal(evaluate([run("lint", "in_progress")], []).state, "pending");
      assert.equal(evaluate([run("lint", "queued")], []).state, "pending");
      assert.equal(evaluate([run("lint", "completed", "success")], [status("ext", "pending")]).state, "pending");
    });

    it("ignores itself and the Claude reviews, which gate through review threads", function () {
      const r = evaluate(
        [run("lint", "completed", "success"), ...IGNORE.map((n) => run(n, "in_progress"))],
        []
      );
      assert.equal(r.state, "pass");
      for (const n of ["all-checks", "review", "security-review"]) assert.ok(IGNORE.includes(n), n);
    });

    it("judges only the newest run of each check, so a cancelled duplicate doesn't fail it", function () {
      // `filter=latest` keeps the newest attempt per workflow run, not per name.
      // A PR title edit re-runs commitlint, and cancel-in-progress cancels the
      // first run: seen on PRs #1233 and #1220.
      const r = evaluate(
        [
          { name: "lint", status: "completed", conclusion: "cancelled", id: 1, started_at: "2026-12-01T10:00:00Z" },
          { name: "lint", status: "completed", conclusion: "success", id: 2, started_at: "2026-12-01T10:01:00Z" },
        ],
        []
      );
      assert.equal(r.state, "pass");
    });

    it("keeps two workflows' checks apart when they share a name", function () {
      // Seen on doc-detective/online: CI and Commitlint both have a `lint` job.
      const r = evaluate(
        [
          { ...run("lint", "completed", "failure"), workflow: "ci", id: 1, started_at: "2026-12-01T10:00:00Z" },
          { ...run("lint", "completed", "success"), workflow: "commitlint", id: 2, started_at: "2026-12-01T10:01:00Z" },
        ],
        []
      );
      assert.equal(r.state, "fail");
    });

    it("keeps same-named checks from one run apart", function () {
      const suite = { check_suite: { id: 7 }, workflow: "ci" };
      const r = evaluate(
        [
          { ...run("leg", "completed", "failure"), ...suite, id: 1, started_at: "2026-12-01T10:00:00Z" },
          { ...run("leg", "completed", "success"), ...suite, id: 2, started_at: "2026-12-01T10:01:00Z" },
        ],
        []
      );
      assert.equal(r.state, "fail");
    });

    it("doesn't let a skipped re-run hide a failure", function () {
      // A label that isn't ci:* starts a run whose jobs all skip (ADR 01269).
      const r = evaluate(
        [
          { ...run("test", "completed", "failure"), id: 1, started_at: "2026-12-01T10:00:00Z" },
          { ...run("test", "completed", "skipped"), id: 2, started_at: "2026-12-01T10:01:00Z" },
        ],
        []
      );
      assert.equal(r.state, "fail");
    });

    it("ignores the CLA status, which stays pending on maintainer PRs", function () {
      // PR #1230's head still has license/cla pending; it would hold the gate
      // until its timeout. Outside contributors need a maintainer's approval anyway.
      assert.equal(evaluate([run("lint", "completed", "success")], [status("license/cla", "pending")]).state, "pass");
    });

    it("waits rather than passes when nothing else has reported yet", function () {
      // Other workflows may not have created their check runs when this starts.
      assert.equal(evaluate([run("all-checks", "in_progress")], []).state, "pending");
    });
  });

  describe("workflow", function () {
    let wf;
    before(function () {
      wf = parseYaml(fs.readFileSync(path.join(repoRoot, ".github", "workflows", "all-checks.yml"), "utf8"));
    });

    it("reports a check named all-checks on every PR push", function () {
      assert.ok(wf.on.pull_request, "must run on pull_request");
      assert.ok(wf.jobs["all-checks"], "job id must be all-checks, the required check's name");
      assert.match(String(wf.jobs["all-checks"].steps.at(-1).run), /scripts\/all-checks\.cjs/);
    });

    it("runs again when a label or the title changes, since both re-run checks on the same commit", function () {
      for (const t of ["labeled", "unlabeled", "edited"]) assert.ok(wf.on.pull_request.types.includes(t), t);
    });

    it("can only read checks and statuses", function () {
      assert.deepEqual(wf.permissions, { checks: "read", statuses: "read", contents: "read", actions: "read" });
    });
  });
});
