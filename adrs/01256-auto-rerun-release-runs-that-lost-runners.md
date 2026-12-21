---
status: accepted
date: 2026-12-03
decision-makers: hawkeyexl
---

# Auto-rerun Release runs whose only failures are lost runners

> Status note (2026-12-17): a merge leg ([ADR 01277](01277-shard-ci-suites-with-doc-detective.md)) fails
> when one of its shards lost its runner. That isn't a real failure, so it no longer stops the rerun. The
> rerun repeats the lost shard and the merge. A shard that fails its own tests still keeps the run red.
> A shard that times out is also `cancelled`, so it gets the one rerun too.

Extends [ADR 01054](01054-auto-rerun-lost-runner-jobs.md), which covers `Test` runs only.

## Context and Problem Statement

Ten Release runs on `main` failed between 2026-11-29 and 2026-12-03. In five of them, the only jobs that
didn't pass were macOS jobs that never got a runner. GitHub annotated them
`The job was not acquired by Runner of type hosted even after multiple attempts`.

A Release run publishes only when every test and fixture job passes. Each of those runs blocked its release
until a person reran it or another merge started a new run.

`Rerun Lost Runners` heals this for `Test` runs. It didn't watch `Release`.

A Release run differs from a `Test` run in two ways. It publishes, and it waits in a concurrency group that
holds one running and one pending run per branch.

## Decision Drivers

* A runner shortage shouldn't need a person to unblock a release.
* A rerun must never hide a release that published only in part.
* A rerun must never displace a newer run.
* A real failure stays red.

## Considered Options

* **A. Watch `Release` too, with extra guards** (chosen).
* **B. Watch `Release` with the `Test` rules unchanged.**
* **C. Drop the macOS jobs from the release gate.**

## Decision Outcome

Chosen option: **A**. The workflow watches both `Test` and `Release`. A Release run must meet ADR 01054's rules
and all of these:

* **The `release` job was skipped.** If it started, it may have tagged or published. A second attempt would
  then find nothing to release, skip promotion, and turn the run green.
* **It's the newest Release run on its branch.** The newer run ships the same changes. Rerunning the older one
  would waste runners and could replace the pending run.
* **Its commit is still the head of its branch.** `semantic-release` exits green without publishing when its
  commit is behind. A docs-only merge causes this, because it moves the branch without starting a Release run.

The decision moves from inline shell to `scripts/rerun-lost-runners.cjs`, so tests can cover it. The job checks
out the default branch to run it, never the code of the run it's judging. The script retries reads, because
GitHub's jobs endpoint often answers 502 for runs this large.

### Consequences

* Good: a release survives one round of lost runners with no one watching.
* Bad: it reruns once. A shortage that outlasts the second attempt still blocks the release.
* Bad: a docs-only merge during a failing run still leaves the release to a person, who starts a new run.
* Neutral: a job that hits `timeout-minutes` concludes `cancelled`, not `timed_out` as ADR 01054 expected. A
  run with both a timeout and a lost runner still concludes `failure`, like run 46474240776, so it's rerun. A
  run whose only problem is a timeout concludes `cancelled`, like run 47248438018, so a person reruns it.
* Neutral: a run with both a lost runner and a failed job stays red.

### Confirmation

* `test/rerun-lost-runners.test.js` covers each guard. It also pins the workflow names and the `release` job
  name that the guards match on.
* Dry runs against real runs leave all four red. Runs 47005200302 and 47239215653 have failed fixtures. Run
  46996487434 has a failed `release` job. Run 47185052735 has a newer run after it.
* `workflow_run` runs only from the default branch, so the first live run comes after merge.

## Pros and Cons of the Options

### A. Watch `Release` with extra guards

* Good: covers the common case without touching a run that may have published.
* Bad: two more API calls, and a checkout.

### B. Watch `Release` with the `Test` rules unchanged

* Good: a one-word change.
* Bad: a `release` or promotion job that lost its runner midway could be rerun to green while the release
  stayed incomplete.

### C. Drop the macOS jobs from the release gate

* Good: removes the dependency on the scarcest runners.
* Bad: releases would ship without a macOS check on the merged commit.
