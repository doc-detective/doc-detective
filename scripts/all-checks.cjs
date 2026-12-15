#!/usr/bin/env node
// The `all-checks` gate (ADR 01292). A Low-tier PR merges on the Claude bot's
// approval alone, so it has to pass ALL of CI, not just the required checks.
// This waits for every other check run and commit status on a commit, then
// fails if any of them didn't pass.
//
// CLI: node scripts/all-checks.cjs <owner/repo> <sha>
"use strict";

const { execFileSync } = require("node:child_process");

// Itself, and the Claude reviews: they report through review threads, which
// the ruleset requires resolved. Matched by check-run name, which is the job id.
const IGNORE = ["all-checks", "review", "security-review"];
const PASS = new Set(["success", "skipped", "neutral"]);
// The CLA bot's status stays pending on maintainer PRs (PR #1230). Outside
// contributors need a maintainer's approval anyway (ADR 01292).
const IGNORE_STATUSES = ["license/cla"];

// `filter=latest` keeps the newest attempt per workflow run, not per name. A
// re-triggered workflow (a PR title edit re-runs commitlint) leaves the
// cancelled first run beside the new one, so keep the newest run of each name.
function newestByName(runs) {
  const key = (r) => [r.started_at ?? "", r.id ?? 0];
  const newest = new Map();
  for (const r of runs) {
    const prev = newest.get(r.name);
    if (!prev || key(r)[0] > key(prev)[0] || (key(r)[0] === key(prev)[0] && key(r)[1] > key(prev)[1])) {
      newest.set(r.name, r);
    }
  }
  return [...newest.values()];
}

function evaluate(checkRuns, statuses) {
  const runs = newestByName(checkRuns.filter((r) => !IGNORE.includes(r.name)));
  statuses = statuses.filter((s) => !IGNORE_STATUSES.includes(s.context));
  const failing = [];
  const pending = [];
  for (const r of runs) {
    if (r.status !== "completed") pending.push(r.name);
    else if (!PASS.has(r.conclusion)) failing.push(`${r.name} (${r.conclusion})`);
  }
  for (const s of statuses) {
    if (s.state === "pending") pending.push(s.context);
    else if (s.state !== "success") failing.push(`${s.context} (${s.state})`);
  }
  // Nothing reported yet means the other workflows haven't started: wait.
  if (failing.length) return { state: "fail", failing, pending };
  if (pending.length || runs.length + statuses.length === 0) return { state: "pending", failing, pending };
  return { state: "pass", failing, pending };
}

const gh = (path) =>
  JSON.parse(execFileSync("gh", ["api", "--paginate", "--slurp", path], { encoding: "utf8", maxBuffer: 1 << 28 }));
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
  for (;;) {
    let result;
    try {
      const runs = gh(`repos/${repo}/commits/${sha}/check-runs?per_page=100`).flatMap((p) => p.check_runs);
      const statuses = gh(`repos/${repo}/commits/${sha}/status?per_page=100`).flatMap((p) => p.statuses);
      result = evaluate(runs, statuses);
    } catch (err) {
      console.log(`Couldn't read checks, retrying: ${err.message}`);
      result = { state: "pending", failing: [], pending: ["(API error)"] };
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

module.exports = { evaluate, IGNORE };
