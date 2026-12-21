---
status: proposed
date: 2026-12-20
decision-makers: hawkeyexl
---

# Run the fixture fan-out on approval or `ci:full`

Amends [ADR 01103](01103-required-test-contexts-report-on-every-pull-request.md) (the `fixtures` job's gate) and
[ADR 01292](01292-risk-tiered-approval.md) (what `all-checks` waits for).

## Context and Problem Statement

About 18 pull requests are open at once, and many pushes are automated review-fix commits. Every push runs the
required test matrix and the feature-fixture fan-out from `fixtures.yml`. That's dozens of jobs per push, across
Ubuntu, Windows, macOS, iOS, and Android legs. The fan-out is most of the runner time. The merge queue's runs wait in the same line,
and they have hit the queue's check timeout.

Most of those fan-outs test a commit nobody will merge. The review bot pushes back, the author pushes a fix, and
the fan-out starts again. Only the commit that's approved needs the fixtures before it merges. The merge queue
doesn't re-run them ([ADR 01293](01293-merge-queue.md)), so that commit still has to get them on the pull request.

## Decision Drivers

* Cut runner time on pull requests that aren't ready to merge.
* An approved commit still gets the full fan-out before it merges. Under-running at merge time is the risk.
* Every required context still reports on every pull request (ADR 01103). No ruleset or settings change.
* The merge queue, `release.yml`, and manual runs stay unchanged.
* A comment-only review, or a label that isn't `ci:full`, must not start the fan-out.

## Considered Options

* **A. Gate the `fixtures` job on approval or a `ci:full` label, and re-run on an approving review** (chosen).
* **B. Run the fixtures in the merge queue instead of on the pull request.**
* **C. Keep running everything, and rely on cancelling superseded runs.**

## Decision Outcome

Chosen: **option A**.

`npm-test.yaml` gains a `pull_request_review` (`submitted` and `dismissed`) trigger. A dismissal counts because a
dismissed blocking review can leave the PR approved with no new review. Its `changes` job gets a `gate` step that asks
`scripts/select-full-ci.cjs` whether this run is a full one. The answer is `true` when:

* the event isn't a pull request or a review of one, which covers the merge queue and manual runs;
* the pull request carries the `ci:full` label; or
* GitHub's `reviewDecision` for the pull request is `APPROVED`.

`REVIEW_REQUIRED` and `CHANGES_REQUESTED` hold the fan-out back. Anything else, including a failed or empty API
read, runs it, the same fail-safe direction as ADR 01103. The gate uses `reviewDecision`, so an approval that
doesn't satisfy the ruleset doesn't start it either. The bot's approval on a code-owner path is one.

The `fixtures` job adds `needs.changes.outputs.full != 'false'` to its `if:`. The required matrix (`test`) is
unchanged on `pull_request`. On a review event it's skipped. The `pull_request` run already reported the required
contexts on that commit, and a skipped caller emits no nested check runs, so they stand.

A review that isn't an approval skips `changes`, so the run does nothing. Its concurrency group is its own, so it
can't cancel the run in progress. An approving review runs in a separate `-review` group for the same reason.

`all-checks.yml` gains the same `pull_request_review` trigger, with no job-level `if:`, so every submitted review
re-evaluates. After an approval it waits for the fixture jobs the approval started. A skipped `all-checks` run is
avoided on purpose: it would land on the required context. A skipped fixture run never fails `all-checks`, because
`scripts/all-checks.cjs` passes skipped checks and a gated-out caller emits only skipped check runs.

`all-checks` doesn't trust timing to see the approval's fixtures. On a pull request or review event it decides for
itself whether this head's fixtures are expected. Two things must hold. `fullRun(...)` is true for the PR's current
`reviewDecision` and labels. And the newest `Detect code changes` run that wasn't skipped says the change set has
code. `changes` reports that as a `fixtures-code` notice annotation, which `all-checks` reads from the check-run
annotations API. A `changes` run still in progress, a missing or unreadable annotation, or a failed review-state read
all mean expected. When fixtures are expected, `all-checks` needs at least one `fixtures / …` check run on the head
that wasn't skipped. A skipped `fixtures` caller doesn't count. Until one reports, it waits. A cancelled fixture job
also means wait. A newer run usually superseded it before its own jobs registered. That's a second approval, or a
dismissal, which shares the approval's `-review` concurrency group. If the fixtures stay missing or cancelled for 30
minutes, `all-checks` fails with "Couldn't confirm the fixture run for <sha>". On an unapproved PR without `ci:full`,
nothing is expected, and `all-checks` behaves as before. The merge queue never expects them.

A dismissal keeps the approval's `-review` group rather than a group of its own. A group of its own wouldn't remove
the cancellation: a second approval cancels the first approval's fixtures the same way. So `all-checks` handles
cancellation once, for both.

`ci:full` starts with `ci:`, so adding or removing it already re-runs `npm-test.yaml` and `all-checks.yml`
([ADR 01269](01269-linux-first-pr-gate.md)).

### Consequences

* Good, because a pull request in review runs only the required matrix, a few jobs instead of dozens per push.
* Good, because an approved commit still runs every fixture bundle its change set selects before merge.
* Good, because every required context reports exactly as before, and the ruleset is untouched.
* Neutral, because `ci:full` gives an author the full run on demand, before review.
* Bad, because fixture failures now surface after approval rather than on the first push. A fix then needs a push
  and a fresh approval, since the ruleset dismisses stale reviews.
* Good, because an `all-checks` run that starts after the approval can't pass until that head's fixture run has
  reported and passed. It no longer depends on the fixture jobs registering during its settling polls.
* Neutral, because the pre-approval `all-checks` pass still stands for the seconds until the approval's
  `all-checks` run is queued. Merge once that run is listed.
* Bad, because a fixture run that never starts fails `all-checks` only after a 30-minute wait.
* Bad, because an approving review's run keeps going if a push follows it. The push dismisses the approval, so the
  fixtures don't run on the new commit, but the old run isn't cancelled.
* Bad, because it rests on review events triggering workflows. A review submitted with a workflow's own
  `GITHUB_TOKEN` starts nothing. `ci:full` is the fallback.

### Confirmation

`test/select-full-ci.test.js`, written red before green:

* The selector runs everything off pull requests. It holds `REVIEW_REQUIRED` and `CHANGES_REQUESTED` back, and runs
  on `APPROVED` and on `ci:full`. An empty, null, or unknown decision fails safe to running.
* The wiring: both workflows trigger on `pull_request_review` `submitted` and `dismissed`. `changes` skips other
  reviews that aren't approvals. The concurrency group, keyed by PR number, separates review runs. The `gate` step uses the selector and `reviewDecision`. `fixtures` is
  gated by `full != 'false'`. `test` skips review events. `all-checks` has no job-level `if:`.

`test/all-checks.test.js` covers the expectation, red before green. Fixtures are expected only on a full run with
code, and an unknown annotation means expected. It reads the annotation and picks the newest unskipped `changes`
run. Expected and missing means wait. Expected with only a skipped caller means wait. Expected and done means pass.
A failed fixture job fails. Cancelled, then replaced by a newer run, means pass. Cancelled and never replaced waits,
then fails once the wait runs out. Not expected keeps today's behavior.

The end-to-end confirmation is a pull request that shows no fixture jobs before approval and runs them after.

## Pros and Cons of the Options

### A. Gate on approval or `ci:full`

* Good, because it cuts the largest cost with no settings change.
* Good, because the decision is a unit-tested script.
* Bad, because fixture feedback arrives later, and there is the approval window described above.

### B. Run the fixtures in the merge queue

* Good, because only commits about to merge would pay for them.
* Bad, because the queue's runs already hit its timeout. Adding the slowest jobs makes that worse.
* Bad, because a failure would eject the pull request from the queue, after review, with the same late feedback.

### C. Keep running everything

* Good, because feedback is immediate.
* Bad, because it is the backlog this decision exists to remove.
