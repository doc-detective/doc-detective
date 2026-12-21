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

  // ADR 01323: once a PR is approved or labeled ci:full, `all-checks` must see
  // the fixture run on this head itself, not just whatever has reported.
  describe("expected fixtures", function () {
    const { fixturePlan, changesReadable, selectorTouched, codeFromAnnotations, newestChanges, fixtureWaitExpired, FIXTURE_WAIT_MS } = require("../scripts/all-checks.cjs");
    const at = (r, id, started_at, suite = id) => ({ ...r, id, started_at, check_suite: { id: suite }, workflow: "test" });
    const lint = run("lint", "completed", "success");

    it("plans the fixtures from the event, the gate, and the code decision", function () {
      // Not a PR, or no code: nothing to prove.
      assert.equal(fixturePlan({ prEvent: false, full: true, code: true }), "none");
      assert.equal(fixturePlan({ prEvent: true, full: false, code: false }), "none");
      assert.equal(fixturePlan({ prEvent: true, full: true, code: false }), "none");
      // Approved or ci:full: expect the run, even before the code decision lands.
      assert.equal(fixturePlan({ prEvent: true, full: true, code: true }), "expect");
      assert.equal(fixturePlan({ prEvent: true, full: true, code: null }), "expect", "an unknown annotation means expected");
      assert.equal(fixturePlan({ prEvent: true, full: true, code: "pending" }), "expect");
      // Neither: the fixtures can't have run, so all-checks can't be green.
      assert.equal(fixturePlan({ prEvent: true, full: false, code: true }), "held");
      assert.equal(fixturePlan({ prEvent: true, full: false, code: null }), "held", "an unknown annotation fails fast too");
      assert.equal(fixturePlan({ prEvent: true, full: false, code: "pending" }), "deciding");
    });

    it("treats conflicting fixtures-code annotations as unknown, so a forged one can't skip the fixtures", function () {
      const forged = { title: "fixtures-code", message: "false" };
      const genuine = { title: "fixtures-code", message: "true" };
      assert.equal(codeFromAnnotations([forged, genuine]), null);
      assert.equal(codeFromAnnotations([genuine, forged]), null);
      assert.equal(codeFromAnnotations([forged, { ...forged }]), false);
      assert.equal(fixturePlan({ prEvent: true, full: false, code: codeFromAnnotations([forged, genuine]) }), "held");
      assert.equal(fixturePlan({ prEvent: true, full: true, code: codeFromAnnotations([forged, genuine]) }), "expect");
    });

    it("waits for a replacement when the newest changes run was cancelled", function () {
      assert.equal(changesReadable({ status: "completed", conclusion: "success" }), true);
      assert.equal(changesReadable({ status: "completed", conclusion: "failure" }), true, "a failed run has no annotation: unknown");
      assert.equal(changesReadable({ status: "completed", conclusion: "cancelled" }), false);
      assert.equal(changesReadable({ status: "in_progress", conclusion: null }), false);
      assert.equal(changesReadable(null), false);
    });

    it("distrusts the annotation when the PR changes the script that computes it", function () {
      // The changes job runs the PR's own select-test-matrix.cjs, which isn't
      // code-owned, so a PR that edits it could make it report "no code".
      assert.equal(selectorTouched(["scripts/select-test-matrix.cjs"]), true);
      assert.equal(selectorTouched(["docs/a.md", "scripts/select-test-matrix.cjs"]), true);
      assert.equal(selectorTouched(["docs/a.md"]), false);
      assert.equal(selectorTouched(null), true, "an unreadable file list distrusts it");
    });

    it("reads the changes job's fixtures-code annotation", function () {
      assert.equal(codeFromAnnotations([{ title: "fixtures-code", message: "false" }]), false);
      assert.equal(codeFromAnnotations([{ title: "x", message: "y" }, { title: "fixtures-code", message: "true" }]), true);
      assert.equal(codeFromAnnotations([]), null);
      assert.equal(codeFromAnnotations([{ title: "fixtures-code", message: "maybe" }]), null);
    });

    it("picks the newest Detect code changes run that wasn't skipped", function () {
      const old = at(run("Detect code changes", "completed", "success"), 1, "2026-12-01T10:00:00Z");
      const skipped = at(run("Detect code changes", "completed", "skipped"), 3, "2026-12-01T10:09:00Z");
      const pending = at(run("Detect code changes", "in_progress"), 2, "2026-12-01T10:05:00Z");
      assert.equal(newestChanges([old, skipped]).id, 1);
      assert.equal(newestChanges([old, pending, skipped]).id, 2);
      assert.equal(newestChanges([lint]), null);
    });

    it("passes without fixtures when there's nothing to prove, as on a docs-only PR", function () {
      const r = evaluate([lint, run("fixtures", "completed", "skipped")], [], { fixtures: "none" });
      assert.equal(r.state, "pass");
    });

    it("fails fast on a code PR whose fixtures are held back, so an admin merge can't ride a green all-checks", function () {
      const r = evaluate([lint, run("fixtures", "completed", "skipped")], [], { fixtures: "held" });
      assert.equal(r.state, "fail");
      assert.ok(r.held);
      // Even while other checks still run: there is nothing to wait for.
      assert.equal(evaluate([run("vale", "in_progress")], [], { fixtures: "held" }).state, "fail");
    });

    it("waits while the changes job is still deciding, under the fixture time limit", function () {
      const r = evaluate([lint, run("Detect code changes", "in_progress")], [], { fixtures: "deciding" });
      assert.equal(r.state, "pending");
      assert.ok(r.fixturesUnconfirmed);
    });

    it("waits, rather than passes, when expected fixtures haven't reported", function () {
      const r = evaluate([lint], [], { fixtures: "expect" });
      assert.equal(r.state, "pending");
      assert.ok(r.fixturesUnconfirmed);
    });

    it("doesn't count a skipped fixtures caller as the run", function () {
      const r = evaluate([lint, run("fixtures", "completed", "skipped")], [], { fixtures: "expect" });
      assert.equal(r.state, "pending");
      assert.ok(r.fixturesUnconfirmed);
    });

    it("passes when the expected fixture run completed", function () {
      const r = evaluate(
        [lint, run("fixtures / Select fixture bundles", "completed", "success"), run("fixtures / general (ubuntu-latest)", "completed", "success")],
        [],
        { fixtures: "expect" }
      );
      assert.equal(r.state, "pass");
    });

    it("waits when the selector is green but no fixture leg has registered yet", function () {
      // The selector never picks zero bundles (fixtures.yml falls back to the
      // full grid), so a run with no leg is one whose legs haven't started.
      const r = evaluate(
        [lint, run("fixtures / Select fixture bundles", "completed", "success"), run("fixtures / Queue the iOS legs first", "completed", "success")],
        [],
        { fixtures: "expect" }
      );
      assert.equal(r.state, "pending");
      assert.ok(r.fixturesUnconfirmed);
    });

    it("still fails a fixture job that failed", function () {
      const r = evaluate([lint, run("fixtures / general", "completed", "failure")], [], { fixtures: "expect" });
      assert.equal(r.state, "fail");
    });

    it("waits on a cancelled fixture run, and passes once a newer run replaces it", function () {
      const cancelled = at(run("fixtures / general", "completed", "cancelled"), 1, "2026-12-01T10:00:00Z");
      const r1 = evaluate([lint, cancelled], [], { fixtures: "expect" });
      assert.equal(r1.state, "pending");
      assert.ok(r1.fixturesUnconfirmed);
      const replaced = at(run("fixtures / general", "completed", "success"), 2, "2026-12-01T10:05:00Z");
      assert.equal(evaluate([lint, cancelled, replaced], [], { fixtures: "expect" }).state, "pass");
    });

    it("fails a cancelled fixture run that's never replaced, once the wait runs out", function () {
      const cancelled = run("fixtures / general", "completed", "cancelled");
      assert.equal(evaluate([lint, cancelled], [], { fixtures: "expect" }).state, "pending");
      assert.equal(fixtureWaitExpired(1000, 1000 + FIXTURE_WAIT_MS - 1), false);
      assert.equal(fixtureWaitExpired(1000, 1000 + FIXTURE_WAIT_MS), true);
      assert.equal(fixtureWaitExpired(null, Date.now()), false);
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
      assert.deepEqual(wf.permissions, {
        checks: "read",
        statuses: "read",
        contents: "read",
        actions: "read",
        "pull-requests": "read",
      });
    });
  });
});
