#!/usr/bin/env node
// Decides whether a failed Test or Release run lost its hosted runners, and
// reruns its failed jobs once if so. Called by
// .github/workflows/rerun-lost-runners.yml. See ADR 01054 and ADR 01256.
//
// Set DRY_RUN=1 to print the decision without rerunning anything.

const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

// The caller has already checked that the run concluded `failure` on its first
// attempt. `isLatestRun` and `isBranchHead` matter only for Release runs.
function decide({ workflow, jobs, isLatestRun, isBranchHead }) {
  const lost = jobs.filter((job) => job.conclusion === "cancelled");
  // A merge leg refuses an incomplete set of shards (ADR 01277), so its failure
  // isn't counted when its shard was cancelled: lost, or past its time limit.
  const lostItsShard = ({ name }) =>
    name.endsWith(", merged)") &&
    lost.some((job) => job.name.startsWith(name.replace(/merged\)$/, "shard ")));
  const real = jobs.filter(
    (job) =>
      ["failure", "timed_out"].includes(job.conclusion) && !lostItsShard(job)
  );
  const no = (reason) => ({ rerun: false, reason, lost });

  if (real.length > 0) return no(`${real.length} job(s) really failed`);
  if (lost.length === 0) return no("no job was cancelled");
  if (workflow === "Release") {
    // A release job that started may have tagged or published. A second attempt
    // would find nothing to release, skip promotion, and turn the run green.
    const release = jobs.find((job) => job.name === "release");
    if (!release) return no("the run has no `release` job to check");
    if (release.conclusion !== "skipped") {
      return no("the release job wasn't skipped, so it may have published");
    }
    // A rerun could displace the newer run waiting in the concurrency group.
    if (!isLatestRun) return no("a newer Release run covers this commit");
    // semantic-release exits green without publishing when its commit is behind
    // the branch. A docs-only merge gets there without starting a newer run.
    if (!isBranchHead) {
      return no("the branch has moved on, so start a new Release run instead");
    }
  }
  return { rerun: true, reason: "only lost runners", lost };
}

function main() {
  const { REPO, RUN_ID, WORKFLOW, WORKFLOW_ID, BRANCH, HEAD_SHA, DRY_RUN } = process.env;
  const required = { REPO, RUN_ID, WORKFLOW };
  if (WORKFLOW === "Release") Object.assign(required, { WORKFLOW_ID, BRANCH, HEAD_SHA });
  const missing = Object.keys(required).filter((name) => !required[name]);
  if (missing.length > 0) {
    console.error(`Couldn't check the run: set ${missing.join(", ")}.`);
    process.exit(2);
  }

  const gh = (...args) =>
    execFileSync("gh", ["api", ...args], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  // The jobs endpoint often answers 502 for large runs. Asking for 30 jobs a page
  // failed less than 100 when ADR 01256 was written, so keep the pages small.
  const read = (...args) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return gh(...args);
      } catch (error) {
        if (attempt === 5) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * 3000);
      }
    }
  };

  const jobs = read(
    `repos/${REPO}/actions/runs/${RUN_ID}/jobs?filter=latest&per_page=30`,
    "--paginate",
    "--jq",
    ".jobs[] | {name, conclusion} | tojson"
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const isRelease = WORKFLOW === "Release";
  const branch = isRelease && encodeURIComponent(BRANCH);
  const isLatestRun =
    isRelease &&
    read(
      `repos/${REPO}/actions/workflows/${WORKFLOW_ID}/runs?branch=${branch}&per_page=1`,
      "--jq",
      ".workflow_runs[0].id"
    ).trim() === RUN_ID;
  const isBranchHead =
    isRelease &&
    read(`repos/${REPO}/commits/${branch}`, "--jq", ".sha").trim() === HEAD_SHA;

  const { rerun, reason, lost } = decide({
    workflow: WORKFLOW,
    jobs,
    isLatestRun,
    isBranchHead,
  });
  console.log(`${rerun ? "Rerunning" : "Not rerunning"} ${WORKFLOW} run ${RUN_ID}: ${reason}.`);
  for (const job of lost) console.log(`- ${job.name}`);
  if (!rerun || DRY_RUN) return;

  gh("-X", "POST", `repos/${REPO}/actions/runs/${RUN_ID}/rerun-failed-jobs`);
  // Written after the POST, so a failed rerun never leaves a summary claiming one.
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [
      "### Auto-rerun: lost runners",
      `Re-ran ${WORKFLOW} run \`${RUN_ID}\` once. ${lost.length} cancelled job(s), no real failures:`,
      ...lost.map((job) => `- ${job.name}`),
      "",
      "_If this recurs on one OS pool, the pool may be degrading. Investigate rather than leaning on the rerun._",
      "",
    ].join("\n")
  );
}

module.exports = { decide };

if (require.main === module) main();
