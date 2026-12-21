# CI auto-rerun for lost runners

The [`Rerun Lost Runners`](../../.github/workflows/rerun-lost-runners.yml)
workflow re-runs a `Test` or `Release` run once when its only failures are lost
hosted runners. An infrastructure hiccup then doesn't need a human to click "Re-run
failed jobs". For the design rationale, see
[ADR 01054](../../adrs/01054-auto-rerun-lost-runner-jobs.md), and
[ADR 01256](../../adrs/01256-auto-rerun-release-runs-that-lost-runners.md) for
Release runs. The decision is made in
[`scripts/rerun-lost-runners.cjs`](../../scripts/rerun-lost-runners.cjs).

## When it fires

On a completed `Test` or `Release` run, it reruns exactly when **all** hold:

- the run concluded `failure` on its **first** attempt (`run_attempt == 1`);
- **no** job concluded `failure` or `timed_out` (a genuine red stays red). A failed
  `merged` leg doesn't count when one of its own shards was cancelled, because a
  merge can't pass without every shard;
- **at least one** job concluded `cancelled`.

That combination almost always means a lost runner. It does **not** key on step
counts, because a runner can be reaped after running many steps.

A job that hits its `timeout-minutes` also concludes `cancelled`. If timeouts are
the only problem, the whole run concludes `cancelled` and isn't rerun. Rerun it
yourself with `gh run rerun <runId> --failed`. For a `Release` run, first check
that it meets the three conditions below.

A sharded fixture leg is the exception. When a shard times out, its `merged` leg
fails, so the run concludes `failure` and gets its one rerun.

A `Release` run must also meet all of these:

- its `release` job was **skipped**. If that job started, it may have published,
  and a rerun could turn an incomplete release green. Recover it by following
  [release-operations.md](release-operations.md) instead;
- it's the **newest** Release run on its branch. A newer run ships the same
  changes;
- its commit is still the **head** of its branch. Otherwise `semantic-release`
  exits green without publishing. A docs-only merge causes this, because it moves
  the branch without starting a Release run. Start a new run instead, with
  `gh workflow run release.yml --ref <branch>`.

## What a maintainer sees

- A second `run_attempt` appears on the run with **no human trigger**.
  This workflow created it. It's not a flaky pipeline or a compromised token.
- The `Rerun Lost Runners` run's **summary** names the clipped jobs.

## Operational notes

- **Exactly once.** The rerun bumps `run_attempt` to 2, and the `run_attempt
  == 1` guard blocks the re-triggered event. A run still red after one rerun
  is a real problem. Investigate, don't re-trigger blindly.
- **Repeated reruns on one OS pool are a signal, not noise.** If the step
  summary shows the same pool clipped week over week, the pool is degrading.
  Escalate rather than leaning on the auto-rerun. Pin the runner image, switch
  pool, or file with GitHub Support. The summary note exists precisely so this
  trend is visible.
- **Default-branch only.** `workflow_run` workflows run from the default
  branch, so changes to this file can't be validated from a PR. The first live
  exercise is after merge. Validate a change by replaying a known run before
  you merge it. `DRY_RUN=1` prints the decision without rerunning anything. Set
  `REPO`, `RUN_ID`, and `WORKFLOW`, plus `WORKFLOW_ID`, `BRANCH`, and
  `HEAD_SHA` for a `Release` run, then run `node scripts/rerun-lost-runners.cjs`.
- **A genuine failure plus a lost runner in the same sweep** is left red on
  purpose, when `real > 0`. A human reruns after confirming the real failure
  was the infra event, not a code bug.
