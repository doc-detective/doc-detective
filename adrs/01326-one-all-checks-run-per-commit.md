---
status: accepted
date: 2026-12-21
decision-makers: hawkeyexl
---

# An approval re-runs `all-checks` instead of adding a second run

Amends [ADR 01323](01323-run-the-fixture-fan-out-on-approval-or-ci-full.md) (the `pull_request_review` trigger on
`all-checks.yml`).

## Context and Problem Statement

`all-checks.yml` ran on pushes and on reviews. An approval started a run from the review event and cancelled the one
from the push. The new run passed, but approved pull requests with green checks stayed blocked.

GitHub judges the newest `all-checks` run of each event separately, and every one of them has to pass. On
2026-12-21, #1301 and #1328 each had a cancelled push run and a passing review run, and both were blocked. Both merged
once the push run was re-run and passed. #1303 had three review runs, two cancelled and the newest passing, and no push
run. It wasn't blocked.

So a review run can never clear a push run that was cancelled, or one that failed because the fixtures hadn't run yet.

## Decision Drivers

* An approved pull request whose checks pass can merge with nobody re-running anything.
* A green `all-checks` keeps its meaning from ADR 01323.
* No ruleset change.

## Considered Options

* **A. Run `all-checks` on pull request events only, and have a review re-run it** (chosen).
* **B. Keep both triggers, and stop cancelling the older run.**
* **C. Keep both triggers, and re-run the push run when the review run passes.**

## Decision Outcome

Chosen: **option A**. `all-checks.yml` drops its `pull_request_review` trigger. A new workflow, `rerun-all-checks.yml`,
runs when a review approves or is dismissed. It finds the newest push run of `all-checks` on the head:

* finished without passing: re-run it. The re-run reads the live review state, so it now expects the fixtures.
* passed: leave it. The fixtures already ran on this head, or it has no code.
* queued: leave it. It reads the review state when it starts.
* running: watch it for two minutes, in case it read the state just before the review and is about to fail. After that,
  leave it. It reads the state again on every poll.

It does nothing if the pull request is closed or has moved to a newer commit. Re-running the old commit's `all-checks`
would cancel the new commit's run, because they share a concurrency group. A push can still land just as the re-run is
requested. So it checks the head again afterward, and re-runs the new commit's `all-checks` if that one was cancelled.
An API error is retried for the same two minutes. When two pull requests share a commit, it picks the reviewed one's run.

`all-checks.cjs` ignores the new job's name, so the two never wait on each other.

### Consequences

* Good, because each commit has one `all-checks` verdict, and an approval can turn it green.
* Good, because a comment-only review no longer starts or cancels an `all-checks` run.
* Bad, because the new workflow needs `actions: write`. It checks out nothing and runs no repository code.
* Bad, because a review on a fork's pull request gets a read-only token, so it can't re-run anything. A maintainer adds
  `ci:full` or re-runs `all-checks` by hand.
* Neutral, because a commit that already has a failed review run keeps it. Pull requests open today need a new commit.

### Confirmation

`test/select-full-ci.test.js`: `all-checks.yml` has only the `pull_request` and `merge_group` triggers. The new
workflow's shell runs against a stub `gh` for every state above, a moved head, a closed pull request, and API errors. It re-runs only a
finished run that didn't pass, on the current head.

## Pros and Cons of the Options

### A. One event, re-run on review

* Good, because it matches how GitHub counts required checks.
* Bad, because it adds a workflow with write access to Actions.

### B. Stop cancelling

* Good, because it's a one-line change.
* Bad, because it only helps a docs-only pull request. On a code change, the push run fails until the fixtures run, and
  that failure would block the merge just as a cancelled run does.

### C. Both triggers, plus a re-run

* Good, because the review's run reports early.
* Bad, because it runs the same check twice and still needs the re-run.
