#!/usr/bin/env node
// The `all-checks` gate (ADR 01292). A Low-tier PR merges on the Claude bot's
// approval alone, so it has to pass ALL of CI, not just the required checks.
// This waits for every other check run and commit status on a commit, then
// fails if any of them didn't pass.
//
// CLI: node scripts/all-checks.cjs <owner/repo> <sha>
"use strict";

const { execFileSync } = require("node:child_process");

// The full-CI gate, copied from scripts/select-full-ci.cjs rather than
// required: this file is code-owned and that one isn't, so loading it would
// let an unowned edit steer the required gate (ADR 01323).
// test/select-full-ci.test.js keeps the two in agreement.
const FULL_LABEL = "ci:full";
const HOLD = new Set(["REVIEW_REQUIRED", "CHANGES_REQUESTED"]);
function fullRun({ event, labels, reviewDecision }) {
  if (event !== "pull_request" && event !== "pull_request_review") return true;
  if ((labels || []).some((l) => String(l).trim() === FULL_LABEL)) return true;
  return !HOLD.has(String(reviewDecision ?? "").trim());
}

// Itself, the job that re-runs it, and the Claude reviews: they report through review threads, which
// the ruleset requires resolved. Matched by check-run name, which is the job id.
const IGNORE = ["all-checks", "rerun-all-checks", "review", "security-review"];
const PASS = new Set(["success", "skipped", "neutral"]);
// The CLA bot's status stays pending on maintainer PRs (PR #1230). Outside
// contributors need a maintainer's approval anyway (ADR 01292).
const IGNORE_STATUSES = ["license/cla"];

// `filter=latest` keeps the newest attempt per workflow run, not per name. A
// re-triggered workflow (a PR title edit re-runs commitlint) leaves the
// cancelled first run beside the new one, so keep only the newest run of each.
// Two workflows can share a job name, so the workflow is part of the key, and
// one run can report a name twice, so keep all of that run's. A skipped check
// never replaces another: a label that isn't ci:* starts a run that skips
// every job (ADR 01269).
function newestRuns(runs) {
  const when = (r) => [r.started_at ?? "", r.id ?? 0];
  const newer = (a, b) => when(a)[0] > when(b)[0] || (when(a)[0] === when(b)[0] && when(a)[1] > when(b)[1]);
  const suite = (r) => r.check_suite?.id ?? r.id;
  const groups = new Map();
  for (const r of runs.filter((r) => r.conclusion !== "skipped")) {
    const key = `${r.workflow ?? r.app?.slug ?? ""}/${r.name}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].flatMap((group) => {
    let newest = group.reduce((a, b) => (newer(b, a) ? b : a));
    // A cancellation on this same head doesn't hide the latest substantive
    // verdict of the same check: a run that cancelled another may start
    // nothing to replace it (ADR 01323). Fall back to the newest suite that
    // isn't all cancelled, whatever its result: a failure still fails, and a
    // running check still waits. Only all-cancelled stays cancelled.
    const ofSuite = (x) => group.filter((r) => suite(r) === suite(x));
    const allCancelled = (x) => ofSuite(x).every((r) => r.status === "completed" && r.conclusion === "cancelled");
    if (allCancelled(newest)) {
      const substantive = group.filter((r) => !allCancelled(r));
      if (substantive.length) newest = substantive.reduce((a, b) => (newer(b, a) ? b : a));
    }
    return ofSuite(newest);
  });
}

// Fixtures (ADR 01323). Most PRs merge with `--admin`, which skips review and
// the merge queue, so a green all-checks must PROVE the fixtures ran on this
// head whenever the change set has code. A PR runs them once it's approved or
// labeled ci:full, in a run that may not have reported yet, so "everything
// that reported passed" isn't enough.
const FIXTURE_PREFIX = "fixtures / ";
const FIXTURE_SETUP = ["Select fixture bundles", "Queue the iOS legs first"];
// How long fixtures may stay missing, or a check cancelled without a
// replacement, once nothing on the head is queued or running, before this
// gives up (ADR 01324). Until then it waits as long as the job's timeout allows.
const FIXTURE_WAIT_MS = 30 * 60_000;

// What all-checks needs from the fixtures on this head:
//   none     nothing: not a PR event, or the change set has no code
//   expect   a passing fixture run (approved or ci:full)
//   held     they can't have run (code, but neither): fail fast
//   deciding the file list couldn't be read yet: wait
// `code` is true, false, or "pending".
function fixturePlan({ prEvent, full, code }) {
  if (!prEvent || code === false) return "none";
  if (full) return "expect";
  return code === "pending" ? "deciding" : "held";
}

// What counts as code: a copy of codePathsChanged in
// scripts/select-test-matrix.cjs. Copied, not required, because the PR's copy
// of that file isn't code-owned, and the changes job that runs it is the PR's
// to steer (ADR 01323). test/all-checks.test.js keeps the two in agreement.
const CODE_PATH_PREFIXES = ["src/", "test/", "bin/", "scripts/", ".github/actions/"];
const CODE_PATH_FILES = [
  "coverage-thresholds.json",
  "package.json",
  "package-lock.json",
  ".mocharc.yml",
  ".github/workflows/npm-test.yaml",
  ".github/workflows/test.yml",
  ".github/workflows/fixtures.yml",
];
function isCodePath(file) {
  const normalized = String(file || "").trim().replace(/\\/g, "/");
  if (normalized.length === 0) return false;
  if (CODE_PATH_FILES.includes(normalized)) return true;
  return CODE_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}
function hasCode(files) {
  if (!Array.isArray(files)) return true;
  const usable = files.map((f) => String(f || "").trim()).filter((f) => f.length > 0);
  if (usable.length === 0) return true;
  return usable.some(isCodePath);
}

// From prFiles' result: a list past the API cap counts as code; a read that
// failed retries ("pending"), under the wait.
function codeFromFiles(result) {
  if (result?.truncated) return true;
  if (!Array.isArray(result?.files)) return "pending";
  return hasCode(result.files);
}

// What to print when the wait runs out, by cause.
function expiryMessage(result, sha) {
  const reasons = result.reasons || [];
  const lines = [`Gave up waiting on ${sha}: ${(result.pending || []).join(", ")}`];
  if (reasons.includes("fixtures"))
    lines.push(
      `Couldn't confirm the fixture run for ${sha}. The PR is approved or labeled ci:full, so its fixtures must run here.`,
      "If Test's own check decided this PR has no code while all-checks counts it as code, its fixtures were skipped." +
        " That happens when the PR edits scripts/select-test-matrix.cjs, or after a retarget Test didn't re-run on." +
        " Push a commit, or re-run the head's pull_request Test run, then re-run this one."
    );
  if (reasons.includes("cancelled"))
    lines.push("A check was cancelled with no replacement. Re-run its workflow, then re-run this one.");
  if (reasons.includes("files"))
    lines.push("Couldn't read the PR's file list to tell whether it has code. Re-run this check.");
  return lines;
}

// Whether a workflow other than this one is still queued or running on the
// head. Its jobs may not have registered yet, so what's missing may still come.
function workflowsActive(workflowRuns) {
  return workflowRuns.some((w) => w.status !== "completed" && !String(w.path).includes("/all-checks.yml"));
}

// When the wait's clock started, or null while it's stopped. Time spent in the
// runner queue doesn't count: the clock restarts once the head goes idle.
function waitingSince(since, { unconfirmed, active, now }) {
  return unconfirmed && !active ? since ?? now : null;
}

function fixtureWaitExpired(since, now) {
  return since != null && now - since >= FIXTURE_WAIT_MS;
}

// `waitOnCancelled` (PR events): a cancelled check is usually one a newer run
// of its workflow (a label, a review) superseded before its own jobs
// registered, so wait for the replacement. The caller fails it after the wait.
function evaluate(checkRuns, statuses, { fixtures = "none", waitOnCancelled = false } = {}) {
  const reported = checkRuns.filter((r) => !IGNORE.includes(r.name));
  const runs = newestRuns(reported);
  statuses = statuses.filter((s) => !IGNORE_STATUSES.includes(s.context));
  const failing = [];
  const pending = [];
  // Nothing to wait for: these fixtures won't start until someone acts.
  if (fixtures === "held")
    return { state: "fail", failing: ["fixtures (held back: not approved, no ci:full)"], pending, held: true };
  const expectFixtures = fixtures === "expect";
  // A fixture LEG, not the selector or the iOS stagger. The selector never
  // picks zero bundles (fixtures.yml falls back to the full grid), so a run
  // with no leg yet hasn't started its legs.
  const isLeg = (r) => r.name.startsWith(FIXTURE_PREFIX) && !FIXTURE_SETUP.includes(r.name.slice(FIXTURE_PREFIX.length));
  // Why this is waiting under the time limit: "files", "fixtures", "cancelled".
  const reasons = new Set();
  if (fixtures === "deciding") {
    reasons.add("files");
    pending.push("the PR's file list (deciding whether fixtures must run)");
  }
  if (expectFixtures && !runs.some(isLeg)) {
    reasons.add("fixtures");
    pending.push("fixtures (expected, not reported yet)");
  }
  for (const r of runs) {
    // A cancelled fixture job is likewise one an approval or dismissal run
    // superseded, so it waits whenever fixtures are expected.
    if ((waitOnCancelled || (expectFixtures && r.name.startsWith(FIXTURE_PREFIX))) && r.conclusion === "cancelled") {
      reasons.add(expectFixtures && r.name.startsWith(FIXTURE_PREFIX) ? "fixtures" : "cancelled");
      pending.push(`${r.name} (cancelled, waiting for a replacement)`);
    } else if (r.status !== "completed") pending.push(r.name);
    else if (!PASS.has(r.conclusion)) failing.push(`${r.name} (${r.conclusion})`);
  }
  for (const s of statuses) {
    if (s.state === "pending") pending.push(s.context);
    else if (s.state !== "success") failing.push(`${s.context} (${s.state})`);
  }
  const unconfirmed = reasons.size > 0;
  const why = { unconfirmed, reasons: [...reasons] };
  // Nothing reported yet means the other workflows haven't started: wait.
  if (failing.length) return { state: "fail", failing, pending, ...why };
  if (pending.length || reported.length + statuses.length === 0)
    return { state: "pending", failing, pending, ...why };
  return { state: "pass", failing, pending, ...why };
}

const gh = (path) =>
  JSON.parse(execFileSync("gh", ["api", "--paginate", "--slurp", path], { encoding: "utf8", maxBuffer: 1 << 28 }));
// The fixture plan for this head (ADR 01323), from live API reads of the
// CURRENT PR: its review state, labels, and full file list, so a retarget or
// a new label is seen on the next run. A failed review-state read counts as
// full, so a blip waits for fixtures rather than passing without them.
function planFixtures(repo) {
  const event = process.env.EVENT;
  const prEvent = event === "pull_request" || event === "pull_request_review";
  if (!prEvent) return "none";
  let pr = { reviewDecision: "", labels: [] };
  try {
    pr = JSON.parse(
      execFileSync("gh", ["pr", "view", process.env.PR, "--repo", repo, "--json", "reviewDecision,labels"], {
        encoding: "utf8",
      })
    );
  } catch (err) {
    console.log(`Couldn't read the review state, expecting fixtures: ${err.message}`);
  }
  const full = fullRun({ event, labels: (pr.labels || []).map((l) => l.name), reviewDecision: pr.reviewDecision });
  const files = prFiles(repo);
  if (files.error) console.log(`Couldn't read the PR's file list, retrying: ${files.error}`);
  return fixturePlan({ prEvent, full, code: codeFromFiles(files) });
}

// The PR's changed paths, both sides of a rename: { files }, { truncated }
// past the files API's 3000-record cap, or { error }.
function prFiles(repo) {
  try {
    const records = gh(`repos/${repo}/pulls/${process.env.PR}/files?per_page=100`).flat();
    const expected = JSON.parse(execFileSync("gh", ["api", `repos/${repo}/pulls/${process.env.PR}`], { encoding: "utf8" }))
      .changed_files;
    if (!Number.isInteger(expected)) return { error: "no changed_files" };
    if (records.length < expected) return { truncated: true };
    return { files: records.flatMap((r) => [r.filename, r.previous_filename].filter(Boolean)) };
  } catch (err) {
    return { error: err.message };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const [repo, sha] = process.argv.slice(2);
  if (!repo || !sha) {
    console.error("usage: all-checks.cjs <owner/repo> <sha>");
    process.exit(2);
  }
  const pollMs = 30_000;
  // Workflows start a little apart, so a pass only counts once it has held
  // for two polls and the first few minutes have gone by.
  const settleMs = 3 * 60_000;
  const start = Date.now();
  let passedBefore = false;
  // When the head went idle with something still missing or cancelled, or null.
  let fixturesSince = null;
  for (;;) {
    let result;
    try {
      const workflowRuns = gh(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`).flatMap((p) => p.workflow_runs);
      // A check run doesn't name its workflow. Its check suite links the two.
      const workflows = new Map(workflowRuns.map((w) => [w.check_suite_id, w.workflow_id]));
      const runs = gh(`repos/${repo}/commits/${sha}/check-runs?per_page=100`)
        .flatMap((p) => p.check_runs)
        .map((r) => ({ ...r, workflow: workflows.get(r.check_suite?.id) }));
      const statuses = gh(`repos/${repo}/commits/${sha}/status?per_page=100`).flatMap((p) => p.statuses);
      const prEvent = ["pull_request", "pull_request_review"].includes(process.env.EVENT);
      result = evaluate(runs, statuses, { fixtures: planFixtures(repo), waitOnCancelled: prEvent });
      // Only here, so an API blip leaves the clock as it was.
      fixturesSince = waitingSince(fixturesSince, {
        unconfirmed: result.unconfirmed,
        active: workflowsActive(workflowRuns),
        now: Date.now(),
      });
    } catch (err) {
      console.log(`Couldn't read checks, retrying: ${err.message}`);
      result = { state: "pending", failing: [], pending: ["(API error)"] };
    }
    if (result.state !== "fail" && fixtureWaitExpired(fixturesSince, Date.now())) {
      for (const line of expiryMessage(result, sha)) console.log(line);
      process.exit(1);
    }
    if (result.held) {
      console.log(`Couldn't pass all-checks: fixtures haven't run on ${sha}.`);
      console.log("Add the `ci:full` label, or approve the PR, to start them. This re-runs all-checks.");
      process.exit(1);
    }
    if (result.state === "fail") {
      console.log(`Failed: ${result.failing.join(", ")}`);
      console.log("Re-run the failed checks, then re-run this one.");
      process.exit(1);
    }
    if (result.state === "pass" && passedBefore && Date.now() - start >= settleMs) {
      console.log("Every check passed.");
      return;
    }
    passedBefore = result.state === "pass";
    if (result.pending.length) console.log(`Waiting on ${result.pending.length}: ${result.pending.join(", ")}`);
    await sleep(pollMs);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  evaluate,
  IGNORE,
  fixturePlan,
  fullRun,
  hasCode,
  codeFromFiles,
  workflowsActive,
  waitingSince,
  fixtureWaitExpired,
  expiryMessage,
  FIXTURE_WAIT_MS,
  CODE_PATH_PREFIXES,
  CODE_PATH_FILES,
  planFixtures,
};
