#!/usr/bin/env node
// The `all-checks` gate (ADR 01292). A Low-tier PR merges on the Claude bot's
// approval alone, so it has to pass ALL of CI, not just the required checks.
// This waits for every other check run and commit status on a commit, then
// fails if any of them didn't pass.
//
// CLI: node scripts/all-checks.cjs <owner/repo> <sha>
"use strict";

const { execFileSync } = require("node:child_process");
const { fullRun } = require("./select-full-ci.cjs");

// Itself, and the Claude reviews: they report through review threads, which
// the ruleset requires resolved. Matched by check-run name, which is the job id.
const IGNORE = ["all-checks", "review", "security-review"];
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
    const newest = group.reduce((a, b) => (newer(b, a) ? b : a));
    return group.filter((r) => suite(r) === suite(newest));
  });
}

// Expected fixtures (ADR 01323). Once a PR is approved or labeled ci:full, its
// fixtures run in a separate, approval-triggered run that may not have
// reported yet, so "everything that reported passed" isn't enough. This
// expects the fixture run itself on the head commit.
const FIXTURE_PREFIX = "fixtures / ";
const CHANGES_NAME = "Detect code changes";
const CODE_TITLE = "fixtures-code";
// How long fixtures may stay missing or cancelled-without-replacement before
// this gives up. Running fixture jobs wait as long as the job's timeout allows.
const FIXTURE_WAIT_MS = 30 * 60_000;

// `code` comes from the changes job's annotation: null when it can't be read,
// which expects the fixtures, the same fail-safe as the fixtures job's own `if:`.
function fixturesExpected({ full, code }) {
  return full !== false && code !== false;
}

function codeFromAnnotations(annotations) {
  const a = (annotations || []).find((x) => x.title === CODE_TITLE);
  const v = String(a?.message ?? "").trim();
  return v === "true" ? true : v === "false" ? false : null;
}

// The `changes` job of the newest npm-test run that didn't skip it. A
// non-approving review's run skips it, and must not hide the real one.
function newestChanges(runs) {
  const ours = runs.filter((r) => r.name === CHANGES_NAME && r.conclusion !== "skipped");
  if (!ours.length) return null;
  const key = (r) => [r.started_at ?? "", r.id ?? 0];
  return ours.reduce((a, b) => (key(b)[0] > key(a)[0] || (key(b)[0] === key(a)[0] && key(b)[1] > key(a)[1]) ? b : a));
}

function fixtureWaitExpired(since, now) {
  return since != null && now - since >= FIXTURE_WAIT_MS;
}

function evaluate(checkRuns, statuses, { expectFixtures = false } = {}) {
  const reported = checkRuns.filter((r) => !IGNORE.includes(r.name));
  const runs = newestRuns(reported);
  statuses = statuses.filter((s) => !IGNORE_STATUSES.includes(s.context));
  const failing = [];
  const pending = [];
  let fixturesUnconfirmed = false;
  if (expectFixtures && !runs.some((r) => r.name.startsWith(FIXTURE_PREFIX))) {
    fixturesUnconfirmed = true;
    pending.push("fixtures (expected, not reported yet)");
  }
  for (const r of runs) {
    // A cancelled fixture job is usually one a newer run (an approval, a
    // dismissal) superseded before its own jobs registered. Wait for the
    // replacement; the caller fails it if none comes.
    if (expectFixtures && r.name.startsWith(FIXTURE_PREFIX) && r.conclusion === "cancelled") {
      fixturesUnconfirmed = true;
      pending.push(`${r.name} (cancelled, waiting for a replacement)`);
    } else if (r.status !== "completed") pending.push(r.name);
    else if (!PASS.has(r.conclusion)) failing.push(`${r.name} (${r.conclusion})`);
  }
  for (const s of statuses) {
    if (s.state === "pending") pending.push(s.context);
    else if (s.state !== "success") failing.push(`${s.context} (${s.state})`);
  }
  // Nothing reported yet means the other workflows haven't started: wait.
  if (failing.length) return { state: "fail", failing, pending, fixturesUnconfirmed };
  if (pending.length || reported.length + statuses.length === 0)
    return { state: "pending", failing, pending, fixturesUnconfirmed };
  return { state: "pass", failing, pending, fixturesUnconfirmed };
}

const gh = (path) =>
  JSON.parse(execFileSync("gh", ["api", "--paginate", "--slurp", path], { encoding: "utf8", maxBuffer: 1 << 28 }));
// Are this head's fixtures expected (ADR 01323)? Only on a pull request or a
// review of one; the merge queue doesn't run them. Every read that fails
// expects them.
function expectFixtures(repo, runs) {
  const event = process.env.EVENT;
  if (event !== "pull_request" && event !== "pull_request_review") return false;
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
  if (!full) return false;
  const changes = newestChanges(runs);
  let code = null;
  if (changes?.status === "completed") code = codeFromAnnotations(gh(`repos/${repo}/check-runs/${changes.id}/annotations?per_page=100`).flat());
  return fixturesExpected({ full, code });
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
  // When the expected fixtures first went missing or cancelled, or null.
  let fixturesSince = null;
  for (;;) {
    let result;
    try {
      // A check run doesn't name its workflow. Its check suite links the two.
      const workflows = new Map(
        gh(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`)
          .flatMap((p) => p.workflow_runs)
          .map((w) => [w.check_suite_id, w.workflow_id])
      );
      const runs = gh(`repos/${repo}/commits/${sha}/check-runs?per_page=100`)
        .flatMap((p) => p.check_runs)
        .map((r) => ({ ...r, workflow: workflows.get(r.check_suite?.id) }));
      const statuses = gh(`repos/${repo}/commits/${sha}/status?per_page=100`).flatMap((p) => p.statuses);
      result = evaluate(runs, statuses, { expectFixtures: expectFixtures(repo, runs) });
    } catch (err) {
      console.log(`Couldn't read checks, retrying: ${err.message}`);
      result = { state: "pending", failing: [], pending: ["(API error)"] };
    }
    if (result.fixturesUnconfirmed) fixturesSince ??= Date.now();
    // An API blip keeps the clock running rather than resetting it.
    else if (!result.pending.includes("(API error)")) fixturesSince = null;
    if (result.state !== "fail" && fixtureWaitExpired(fixturesSince, Date.now())) {
      console.log(`Couldn't confirm the fixture run for ${sha}: ${result.pending.join(", ")}`);
      console.log("The PR is approved or labeled ci:full, so its fixtures must run here. Re-run the Test workflow, then this one.");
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
  fixturesExpected,
  codeFromAnnotations,
  newestChanges,
  fixtureWaitExpired,
  FIXTURE_WAIT_MS,
  CODE_TITLE,
  expectFixtures,
};
