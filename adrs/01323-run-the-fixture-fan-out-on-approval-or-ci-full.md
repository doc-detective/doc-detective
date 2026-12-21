---
status: proposed
date: 2026-12-20
decision-makers: hawkeyexl
---

# A green `all-checks` proves the fixtures ran; `ci:full` or approval starts them

Amends [ADR 01103](01103-required-test-contexts-report-on-every-pull-request.md) (the `fixtures` job's gate) and
[ADR 01292](01292-risk-tiered-approval.md) (what `all-checks` waits for).

## Context and Problem Statement

About 18 pull requests are open at once, and many pushes are automated review-fix commits. Every push runs the
required test matrix and the feature-fixture fan-out from `fixtures.yml`. That's dozens of jobs per push, across
Ubuntu, Windows, macOS, iOS, and Android legs. The fan-out is most of the runner time. The merge queue's runs wait
in the same line, and they have hit the queue's check timeout.

Most of those fan-outs test a commit nobody will merge. The review bot pushes back, the author pushes a fix, and the
fan-out starts again. Only the commit that merges needs the fixtures.

Most pull requests merge with `gh pr merge --admin`. The maintainer can't approve their own pull requests, and
`--admin` bypasses review, the required checks, and the merge queue. The merge queue doesn't run fixtures anyway
([ADR 01293](01293-merge-queue.md)). So the last gate before `main` is what the maintainer sees on the pull
request. In practice, that's a green `all-checks`. If fixtures can be skipped while
`all-checks` stays green, an admin merge on green ships code no fixture run tested.

## Decision Drivers

* Cut runner time on pull requests that aren't ready to merge.
* A green `all-checks` on a code change always means the fixtures ran and passed on that head. Admin merges rely on
  it.
* An unready pull request must not occupy a runner waiting for fixtures that won't start.
* Every required context still reports on every pull request (ADR 01103). No ruleset or settings change.
* The merge queue, pushes, `release.yml`, and manual runs stay unchanged.
* A comment-only review, or a label that isn't `ci:full`, must not start the fan-out.

## Considered Options

* **A. Start the fixtures on `ci:full` or approval, and make `all-checks` fail fast on a code change without them**
  (chosen).
* **B. Start the fixtures on approval or `ci:full`, and let `all-checks` pass without them until then.**
* **C. Run the fixtures in the merge queue instead of on the pull request.**
* **D. Keep running everything, and rely on cancelling superseded runs.**

## Decision Outcome

Chosen: **option A**.

### What starts the fixtures

`npm-test.yaml` gains a `pull_request_review` (`submitted` and `dismissed`) trigger. A dismissal counts because a
dismissed blocking review can leave the PR approved with no new review. Its `changes` job gets a `gate` step that
asks `scripts/select-full-ci.cjs` whether this run is a full one. The answer is `true` when:

* the event isn't a pull request or a review of one, which covers the merge queue and manual runs;
* the pull request carries the `ci:full` label; or
* GitHub's `reviewDecision` for the pull request is `APPROVED`.

`REVIEW_REQUIRED` and `CHANGES_REQUESTED` hold the fan-out back. Anything else, including a failed or empty API
read, runs it, the same fail-safe direction as ADR 01103. The gate uses `reviewDecision`, so an approval that
doesn't satisfy the ruleset doesn't start it either. The bot's approval on a code-owner path is one.

The `fixtures` job adds `needs.changes.outputs.full != 'false'` to its `if:`. The required matrix (`test`) is
unchanged on `pull_request`. On a review event it's skipped. The `pull_request` run already reported the required
contexts on that commit, and a skipped caller emits no nested check runs, so they stand.

An approval or dismissal on a PR that already has `ci:full` starts no fixtures. Its `changes` job skips, so the
`gate` step doesn't run. The label or push run already covers that head, so a second fan-out would be waste. As a
backstop, `startsFixtures()` in `select-full-ci.cjs` returns `false` for such a review if its `gate` runs anyway. `all-checks` still expects the fixtures, and finds the label run's.

A review that isn't an approval or a dismissal skips `changes`, so the run does nothing. Its concurrency group is
its own, so it can't cancel the run in progress. Approvals and dismissals share a separate `-review` group for the
same reason.

`ci:full` starts with `ci:`, so adding or removing it re-runs `npm-test.yaml` and `all-checks.yml`
([ADR 01269](01269-linux-first-pr-gate.md)). For an admin merge, `ci:full` is the way to start the fixtures.

### What `all-checks` requires

`all-checks.yml` gains the same `pull_request_review` trigger, with no job-level `if:`. A skipped `all-checks` run
would land on the required context.

`all-checks.cjs` is code-owned, and `select-full-ci.cjs` isn't. So `all-checks.cjs` keeps its own copy of
`fullRun()` instead of requiring it. Otherwise a lower-tier pull request could edit the unowned script to exit
early and turn the required gate green. A test keeps the two copies in agreement.

`all-checks` decides from live API reads, not timing, what this head needs. It reads the CURRENT pull request's
`reviewDecision`, labels, and full file list, and runs `fullRun()` and its own code rule on them. A retarget or a new
label re-runs `all-checks` (`edited`, `labeled`), so it re-reads them.

The code rule is a copy of `codePathsChanged()` from `scripts/select-test-matrix.cjs`, kept in `all-checks.cjs`.
`all-checks` doesn't take the answer from the `changes` job. That job runs the PR's own copy of the selector, which
isn't code-owned, and its log is PR-controlled. An earlier version read a `changes` annotation and needed guards
against forged log lines, shared head SHAs, and stale classifications. Reading the PR's file list with a code-owned
rule removes all three. Loading the selector from the base branch would also work, but needs a fetch and a temp file
for the same result. A test keeps the copy in agreement with the selector over a table of paths. A file list past the
API's 3000-record cap counts as code. A read that fails is retried, under the 30-minute wait.

The two can still disagree. That happens when the PR edits the selector, or after a retarget that `Test` didn't re-run
on. Then `changes` skips the fixtures while `all-checks` counts code, so `all-checks` fails safe, and its message says
to push or re-run the head's `pull_request` `Test` run. `changes` still prints filenames only inside a
`::stop-commands::` block with a random token, and its file-list heredoc uses a random delimiter. No filename can run
as a workflow command or close the heredoc.

The plan is one of four:

* **none**: not a pull request event, or the change set has no code. `all-checks` behaves as before, so a docs-only
  pull request stays green with no fixtures. The merge queue and pushes always get this.
* **held**: code (or a file list past the API cap), but not approved and no `ci:full`. The fixtures can't have run, so
  `all-checks` fails at once: "Couldn't pass all-checks: fixtures haven't run on <sha>. Add the `ci:full` label, or
  approve the PR, to start them." It doesn't poll, so it frees its runner in about a minute.
* **deciding**: not full, and the file list couldn't be read yet. `all-checks` retries.
* **expect**: approved or `ci:full`. `all-checks` needs at least one fixture leg on the head that wasn't skipped,
  and every `fixtures / …` check must pass. A leg is any `fixtures / …` check except the selector
  (`Select fixture bundles`) and the iOS stagger (`Queue the iOS legs first`). A green selector with no leg yet
  means wait. The selector never picks zero bundles, because `fixtures.yml` falls back to the full grid. So a run
  with no leg is one whose legs haven't registered. A skipped `fixtures` caller doesn't count.

When fixtures are expected, a missing fixture run means wait. On a pull request event, so does any cancelled check.
A newer run of its workflow usually superseded it before its own jobs registered: a second approval, a dismissal, or
a label change. `newestRuns()` picks the replacement once it registers. In the merge queue, a cancellation still
fails at once. If the
fixtures stay missing, or a check stays cancelled, for 30 minutes, `all-checks` fails with "Couldn't confirm the fixture run for
<sha>". A failed review-state read counts as full, so a blip waits for fixtures rather than passing without them.

A review on a pull request that already has `ci:full` starts no fixtures, so it must not cancel a run that did. It
gets a throwaway `-ignored-<run_id>` group and skips `changes`, as a non-approving review does. Otherwise a second
review would cancel the first review's fixture legs, and nothing would replace them. As a second guard,
`newestRuns()` looks past a newer cancellation of a check on the same head to the latest substantive verdict. That's
the newest run of the check that wasn't cancelled, whatever its result. An older pass never stands over a newer
failure, and a running check still waits. When the wait runs out, the message names its cause. The causes are a check
cancelled with no replacement, fixtures not confirmed, and a file list it couldn't read.

A dismissal keeps the approval's `-review` group rather than a group of its own. A group of its own wouldn't remove
the cancellation: a second approval cancels the first approval's fixtures the same way. So `all-checks` handles
cancellation once, for both.

### Consequences

* Good, because a pull request in review runs only the required matrix, a few jobs instead of dozens per push.
* Good, because a green `all-checks` on a code change means its fixtures ran and passed on that head, so an admin
  merge on green is safe.
* Good, because a code pull request that isn't ready fails `all-checks` in about a minute, without holding a runner.
* Good, because every required context reports as before, and the ruleset is untouched.
* Neutral, because `all-checks` is red on every code pull request until it gets `ci:full` or an approval. The
  message says how to start the fixtures.
* Bad, because fixture failures now surface just before merge rather than on the first push.
* Good, because an approval on a pull request that already has `ci:full` doesn't start a second fan-out.
* Neutral, because `fullRun()` lives in two files. A test checks they agree on every event, label set, and
  decision.
* Bad, because each pull request labeled `ci:full` runs the full fan-out on every push. Add it only to a pull
  request that's about to merge, or the backlog comes back.
* Bad, because a fixture run that never starts, or a check cancelled for good, fails `all-checks` only after a
  30-minute wait.
* Neutral, because the code rule lives in two files. A test checks they agree.
* Bad, because an approving review's run keeps going if a push follows it. The push dismisses the approval, so the
  fixtures don't run on the new commit, but the old run isn't cancelled.
* Bad, because approval-started runs rest on review events triggering workflows. A review submitted with a
  workflow's own `GITHUB_TOKEN` starts nothing. `ci:full` is the fallback.
* Neutral, because auto-merge is not a trigger. Many pull requests keep it on, and starting the fan-out for it would
  bring the backlog back.

### Confirmation

`test/select-full-ci.test.js`, written red before green:

* The selector runs everything off pull requests. It holds `REVIEW_REQUIRED` and `CHANGES_REQUESTED` back, and runs
  on `APPROVED` and on `ci:full`. An empty, null, or unknown decision fails safe to running.
* The wiring: both workflows trigger on `pull_request_review` `submitted` and `dismissed`. `changes` skips other
  reviews. The concurrency group, keyed by PR number, separates review runs. The `gate` step uses the selector and
  `reviewDecision`. `fixtures` is gated by `full != 'false'`. `test` skips review events. `all-checks` has no
  job-level `if:`, gets the event and PR number, and may read pull requests. `changes` emits no code annotation.
* `startsFixtures()` returns `false` for a review on a `ci:full` pull request, and `fullRun()` otherwise. The copy in
  `all-checks.cjs` isn't required from `select-full-ci.cjs`, and it agrees with it over a table of events, label
  sets, and decisions. `cancel-closed-pr-runs.yml` cancels `pull_request_review` runs too, but only `npm-test.yaml` and
  `all-checks.yml` ones, so it never cancels a Claude task.
* Adding `ci:full`, end to end: both workflows re-run on the label. A `ci:*` label keeps the main concurrency group
  and runs `changes`. The gate reads labels, `ci:full` makes the run full, `fixtures` opens, and `all-checks` plans
  `expect`.

`test/all-checks.test.js`, red before green, covers the plan and `evaluate`. Not a PR, or no code, means none. Full
means expect, even with a pending code decision. Not full with code means held, and held fails at once, even while
other checks run. Not full with a pending decision means deciding, which waits. The file list classifies docs as no
code, code paths as code, a list past the cap as code, and a failed read as pending. The code rule agrees with
`select-test-matrix.cjs`. With none, a docs-only PR passes without fixtures. Expected and missing waits. Expected with only a
skipped caller waits. Expected and done passes. A failed fixture job fails. Cancelled, then replaced by a newer run,
passes, for a fixture job and for any check on a pull request event. Cancelled and never replaced waits, then fails
once the wait runs out. In the merge queue, a cancellation fails at once.

A green selector with no leg waits. The workflow test checks that every filename listing sits in a random-token
`stop-commands` block, and that the heredoc delimiter is random.

The end-to-end confirmation is a code pull request whose `all-checks` fails fast before `ci:full`, then runs the
fixtures and passes after it.

## Pros and Cons of the Options

### A. `ci:full` or approval starts them; `all-checks` fails fast without them

* Good, because a green `all-checks` can be trusted for an admin merge.
* Good, because it cuts the largest cost with no settings change.
* Bad, because every code pull request shows a red `all-checks` until someone adds `ci:full` or approves it.

### B. Start them on approval, and pass `all-checks` until then

* Good, because `all-checks` stays green during review.
* Bad, because a green `all-checks` doesn't mean the fixtures ran. An admin merge on green ships untested code, and
  admin merges are the common case.

### C. Run the fixtures in the merge queue

* Good, because only commits about to merge would pay for them.
* Bad, because the queue's runs already hit its timeout. Adding the slowest jobs makes that worse.
* Bad, because `--admin` skips the queue, so admin merges would get no fixtures at all.

### D. Keep running everything

* Good, because feedback is immediate.
* Bad, because it is the backlog this decision exists to remove.
