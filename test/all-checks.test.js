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

  // ADR 01323: most PRs merge with --admin, so a green all-checks must prove
  // the fixtures ran on this head whenever the change set has code.
  describe("expected fixtures", function () {
    const { fixturePlan, hasCode, codeFromFiles, fixtureWaitExpired, FIXTURE_WAIT_MS, expiryMessage, CODE_PATH_PREFIXES, CODE_PATH_FILES } =
      require("../scripts/all-checks.cjs");
    const at = (r, id, started_at, suite = id) => ({ ...r, id, started_at, check_suite: { id: suite }, workflow: "test" });
    const lint = run("lint", "completed", "success");
    const leg = (c = "success") => run("fixtures / general (ubuntu-latest)", "completed", c);

    it("plans the fixtures from the event, the gate, and the code decision", function () {
      assert.equal(fixturePlan({ prEvent: false, full: true, code: true }), "none");
      assert.equal(fixturePlan({ prEvent: true, full: false, code: false }), "none");
      assert.equal(fixturePlan({ prEvent: true, full: true, code: false }), "none");
      assert.equal(fixturePlan({ prEvent: true, full: true, code: true }), "expect");
      assert.equal(fixturePlan({ prEvent: true, full: true, code: "pending" }), "expect");
      assert.equal(fixturePlan({ prEvent: true, full: false, code: true }), "held");
      assert.equal(fixturePlan({ prEvent: true, full: false, code: "pending" }), "deciding");
    });

    it("classifies the PR's own file list, counting an incomplete one as code", function () {
      assert.equal(codeFromFiles({ files: ["docs/a.md", "adrs/01000-x.md"] }), false);
      assert.equal(codeFromFiles({ files: ["docs/a.md", "src/core/tests.ts"] }), true);
      assert.equal(codeFromFiles({ truncated: true }), true, "a list past the API cap counts as code");
      assert.equal(codeFromFiles({ error: "boom" }), "pending", "an API blip retries, under the wait");
      assert.equal(codeFromFiles({ files: [] }), true, "an empty list can't prove there's no code");
    });

    it("lists exactly the selector's code paths, so an entry added to one side fails here", function () {
      const selector = require("../scripts/select-test-matrix.cjs");
      assert.deepStrictEqual(CODE_PATH_PREFIXES, selector.CODE_PATH_PREFIXES);
      assert.deepStrictEqual(CODE_PATH_FILES, selector.CODE_PATH_FILES);
    });

    it("lets an older pass of a check stand over a newer cancellation, but never over a newer failure", function () {
      // A second review run on a ci:full PR could cancel the first's legs with
      // nothing to replace them; the label run's pass on this head still counts.
      const pass = at(leg("success"), 1, "2026-12-01T10:00:00Z");
      const cancelled = at(leg("cancelled"), 2, "2026-12-01T10:10:00Z");
      const failed = at(leg("failure"), 3, "2026-12-01T10:20:00Z");
      assert.equal(evaluate([lint, pass, cancelled], [], { fixtures: "expect", waitOnCancelled: true }).state, "pass");
      assert.equal(evaluate([lint, pass, cancelled], [], { fixtures: "none" }).state, "pass");
      assert.equal(evaluate([lint, pass, cancelled, failed], [], { fixtures: "expect", waitOnCancelled: true }).state, "fail");
      assert.equal(evaluate([lint, pass, failed], [], { fixtures: "expect" }).state, "fail");
      // A pass that's newer still wins, as before.
      const later = at(leg("success"), 4, "2026-12-01T10:30:00Z");
      assert.equal(evaluate([lint, cancelled, later], [], { fixtures: "expect" }).state, "pass");
    });

    it("falls back past a cancellation to the latest substantive verdict, whatever it is", function () {
      const t = (c, id, status = "completed") => at({ ...leg(c), status }, id, `2026-12-01T10:0${id}:00Z`);
      const opts = { fixtures: "expect", waitOnCancelled: true };
      // success, then failure, then cancel: the failure is the verdict.
      assert.equal(evaluate([lint, t("success", 1), t("failure", 2), t("cancelled", 3)], [], opts).state, "fail");
      // success, then still running, then cancel: wait for the running one.
      assert.equal(evaluate([lint, t("success", 1), t(null, 2, "in_progress"), t("cancelled", 3)], [], opts).state, "pending");
      // success, then cancel: the success stands.
      assert.equal(evaluate([lint, t("success", 1), t("cancelled", 2)], [], opts).state, "pass");
      // cancel only: waits (and fails once the wait runs out).
      const only = evaluate([lint, t("cancelled", 1)], [], opts);
      assert.equal(only.state, "pending");
      assert.ok(only.unconfirmed);
    });

    it("words the expiry by its cause", function () {
      const sha = "abc123";
      const cancelled = evaluate([lint, run("vale", "completed", "cancelled")], [], { fixtures: "none", waitOnCancelled: true });
      assert.deepEqual(cancelled.reasons, ["cancelled"]);
      const m1 = expiryMessage(cancelled, sha).join("\n");
      assert.match(m1, /cancelled with no replacement/);
      assert.doesNotMatch(m1, /approved or labeled ci:full/);

      const missing = evaluate([lint], [], { fixtures: "expect" });
      assert.deepEqual(missing.reasons, ["fixtures"]);
      const m2 = expiryMessage(missing, sha).join("\n");
      assert.match(m2, /Couldn't confirm the fixture run for abc123/);
      assert.match(m2, /approved or labeled ci:full/);

      const deciding = evaluate([lint], [], { fixtures: "deciding" });
      assert.deepEqual(deciding.reasons, ["files"]);
      const m3 = expiryMessage(deciding, sha).join("\n");
      assert.match(m3, /couldn't read the PR's file list/i);
      assert.doesNotMatch(m3, /approved or labeled ci:full/);
    });

    it("agrees with select-test-matrix.cjs on what counts as code", function () {
      // all-checks.cjs keeps its own copy: it's code-owned, and the PR's copy
      // of select-test-matrix.cjs isn't, so the PR can't steer the gate.
      const { codePathsChanged } = require("../scripts/select-test-matrix.cjs");
      const paths = [
        "src/core/tests.ts", "test/x.test.js", "bin/doc-detective.js", "scripts/all-checks.cjs",
        ".github/actions/dd-cache/action.yml", "package.json", "package-lock.json", "coverage-thresholds.json",
        ".mocharc.yml", ".github/workflows/npm-test.yaml", ".github/workflows/test.yml", ".github/workflows/fixtures.yml",
        ".github/workflows/vale.yml", "docs/fern/pages/a.mdx", "adrs/01323-x.md", "README.md", "CLAUDE.md",
        "src\\core\\win.ts", "  src/a.ts  ", "", "srcx/a.ts", "testing.md",
      ];
      const sets = [[], ...paths.map((p) => [p]), ["docs/a.md", "src/a.ts"], ["docs/a.md", "README.md"], ["", " "]];
      for (const files of sets) assert.equal(hasCode(files), codePathsChanged(files), JSON.stringify(files));
      assert.equal(hasCode(null), codePathsChanged(null));
    });

    it("passes without fixtures when there's nothing to prove, as on a docs-only PR", function () {
      const r = evaluate([lint, run("fixtures", "completed", "skipped")], [], { fixtures: "none" });
      assert.equal(r.state, "pass");
    });

    it("fails fast on a code PR whose fixtures are held back, so an admin merge can't ride a green all-checks", function () {
      const r = evaluate([lint, run("fixtures", "completed", "skipped")], [], { fixtures: "held" });
      assert.equal(r.state, "fail");
      assert.ok(r.held);
      assert.equal(evaluate([run("vale", "in_progress")], [], { fixtures: "held" }).state, "fail");
    });

    it("waits while the file list can't be read yet, under the wait", function () {
      const r = evaluate([lint], [], { fixtures: "deciding" });
      assert.equal(r.state, "pending");
      assert.ok(r.unconfirmed);
    });

    it("waits, rather than passes, when expected fixtures haven't reported", function () {
      const r = evaluate([lint], [], { fixtures: "expect" });
      assert.equal(r.state, "pending");
      assert.ok(r.unconfirmed);
    });

    it("doesn't count a skipped fixtures caller as the run", function () {
      const r = evaluate([lint, run("fixtures", "completed", "skipped")], [], { fixtures: "expect" });
      assert.equal(r.state, "pending");
      assert.ok(r.unconfirmed);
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
      assert.ok(r.unconfirmed);
    });

    it("passes when the expected fixture run completed", function () {
      const r = evaluate([lint, run("fixtures / Select fixture bundles", "completed", "success"), leg()], [], { fixtures: "expect" });
      assert.equal(r.state, "pass");
    });

    it("still fails a fixture job that failed", function () {
      assert.equal(evaluate([lint, leg("failure")], [], { fixtures: "expect" }).state, "fail");
    });

    it("waits on a cancelled fixture run, and passes once a newer run replaces it", function () {
      const cancelled = at(run("fixtures / general (ubuntu-latest)", "completed", "cancelled"), 1, "2026-12-01T10:00:00Z");
      const r1 = evaluate([lint, cancelled], [], { fixtures: "expect" });
      assert.equal(r1.state, "pending");
      assert.ok(r1.unconfirmed);
      const replaced = at(run("fixtures / general (ubuntu-latest)", "completed", "success"), 2, "2026-12-01T10:05:00Z");
      assert.equal(evaluate([lint, cancelled, replaced], [], { fixtures: "expect" }).state, "pass");
    });

    it("on a PR, waits on any cancelled check, and passes once a newer run of it replaces it", function () {
      // A label or review re-runs a workflow and cancels the old run. Its
      // cancelled checks stand until the new run's register.
      const cancelled = at(run("Detect code changes", "completed", "cancelled"), 1, "2026-12-01T10:00:00Z");
      const r1 = evaluate([lint, cancelled], [], { fixtures: "none", waitOnCancelled: true });
      assert.equal(r1.state, "pending");
      assert.ok(r1.unconfirmed);
      const replaced = at(run("Detect code changes", "completed", "success"), 2, "2026-12-01T10:01:00Z");
      assert.equal(evaluate([lint, cancelled, replaced], [], { fixtures: "none", waitOnCancelled: true }).state, "pass");
      // Off a PR (the merge queue), a cancellation still fails at once.
      assert.equal(evaluate([lint, cancelled], [], { fixtures: "none" }).state, "fail");
    });

    it("fails a cancellation that's never replaced, once the wait runs out", function () {
      const cancelled = run("fixtures / general (ubuntu-latest)", "completed", "cancelled");
      assert.equal(evaluate([lint, cancelled], [], { fixtures: "expect" }).state, "pending");
      assert.equal(fixtureWaitExpired(1000, 1000 + FIXTURE_WAIT_MS - 1), false);
      assert.equal(fixtureWaitExpired(1000, 1000 + FIXTURE_WAIT_MS), true);
      assert.equal(fixtureWaitExpired(null, Date.now()), false);
    });
  });

  describe("time spent waiting for a runner (ADR 01324)", function () {
    const { waitingSince, workflowsActive, fixtureWaitExpired, FIXTURE_WAIT_MS } = require("../scripts/all-checks.cjs");
    const wfRun = (file, status) => ({ path: `.github/workflows/${file}`, status });

    it("counts a workflow that's queued or running, but not itself or a finished one", function () {
      for (const s of ["queued", "in_progress", "waiting", "pending", "requested"])
        assert.equal(workflowsActive([wfRun("npm-test.yaml", s)]), true, s);
      assert.equal(workflowsActive([wfRun("npm-test.yaml", "completed"), wfRun("all-checks.yml", "in_progress")]), false);
      assert.equal(workflowsActive([]), false);
    });

    it("runs the clock only while nothing on the head is queued or running", function () {
      assert.equal(waitingSince(null, { unconfirmed: true, active: false, now: 5 }), 5);
      assert.equal(waitingSince(5, { unconfirmed: true, active: false, now: 9 }), 5);
      assert.equal(waitingSince(5, { unconfirmed: true, active: true, now: 9 }), null);
      assert.equal(waitingSince(5, { unconfirmed: false, active: false, now: 9 }), null);
    });

    it("outlasts an hour in the runner queue, then still gives up on fixtures that never start", function () {
      let since = null;
      let now = 0;
      for (; now <= 60 * 60_000; now += 30_000) {
        since = waitingSince(since, { unconfirmed: true, active: true, now });
        assert.equal(fixtureWaitExpired(since, now), false);
      }
      const idle = now;
      while (!fixtureWaitExpired(since, now)) {
        now += 30_000;
        since = waitingSince(since, { unconfirmed: true, active: false, now });
      }
      assert.ok(now - idle >= FIXTURE_WAIT_MS);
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
