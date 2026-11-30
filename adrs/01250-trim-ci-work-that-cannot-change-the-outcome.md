---
status: accepted
date: 2026-11-29
decision-makers: hawkeyexl
---

# Trim CI work that can't change the outcome

## Context and Problem Statement

The repository runs on GitHub's shared hosted-runner pool: 20 concurrent jobs, 5 of them macOS.
From 2026-11-27 18:29Z to 2026-11-29 05:30Z, CI held all 20 slots and all 5 macOS slots at peak.
The 90th-percentile wait before a job started was 100 to 117 minutes in every workflow. A
five-second "Detect code changes" job waited 116 minutes.

Much of that load couldn't change any result:

* `test-docs.yml` ran 14 jobs (Linux, Windows, and 12 docs-as-tests example shards) on any
  `docs/**` change. That included design notes, content strategy, and maintenance runbooks, which
  contain no tests. It used about 5,300 runner-minutes in the window, more than the PR test matrix.
* The 12 example shards re-ran on every docs page edit. Page edits can't change what they do. Only
  edits to the examples, their setup specs, or the scripts that drive them can.
* Release runs kept every matrix cell and fixture leg going after a cell had failed. A single red
  cell already blocks the publish. Four of five release runs in the window failed this way.
* A merged or closed PR's queued and running jobs kept their slots. Concurrency groups cancel only
  on a newer push.
* Five small PR workflows had no concurrency group at all.

## Decision Drivers

* Shorter queues for the runs that matter.
* No loss of coverage: every check that can change an outcome still runs.
* Changes small enough to review in one sitting.

## Considered Options

* Trim the work that can't change the outcome (this decision).
* Move the cross-OS matrix and all fixtures into a merge queue. This is a larger restructure, with
  required-check and release changes. It's deferred, not rejected.
* Buy more concurrency (GitHub Team, or larger runners).

## Decision Outcome

Chosen option: trim the work that can't change the outcome.

* `test-docs.yml` ignores `docs/design/**`, `docs/content-strategy/**`, `docs/maintenance/**`, and
  the Markdown files at the `docs/` root. `adrs/**` was never on its path list.
* The docs-as-tests example shards move to `docs-as-tests.yml`. That workflow runs when
  `docs/docs-as-tests/**`, `docs/test-setup/**`, `docs/.scripts/**`, or the workflow itself
  changes. The snippet and coverage checks stay in `test-docs.yml`, because page edits can break
  them.
* `release.yml` also ignores `adrs/**`. An ADR-only push to `main` cuts no release, so it no longer
  runs the full matrix.
* On `push` (release), the test and fixture matrices are `fail-fast`, and a red test matrix cancels
  the whole run. On `pull_request` they stay `fail-fast: false`, so authors see every failure and
  `rerun-lost-runners.yml` keeps its signature.
* `cancel-closed-pr-runs.yml` cancels a PR's queued and running runs when it's merged or closed.
* `commitlint`, `cite-check`, `preview-docs`, `docs-cli-ref`, and `docs-schema-refs` cancel
  superseded runs.

Commitlint (which checks ADR numbers), Vale (the house voice deliberately covers ADRs), and
cite-check still run on prose-only PRs. Each takes about a minute.

### Consequences

* Good, because docs-only PRs drop from 14 test jobs to 2, and design, ADR, and content-strategy
  PRs run no Doc Detective jobs.
* Good, because a failed release frees its runners within minutes instead of hours.
* Bad, because a failed release run shows cancelled siblings, so it reports only the first failure.
  A code fix gets a fresh release run from its own push. For a transient failure, use "Re-run
  failed jobs", which also reruns the cancelled cells.
* Neutral, because a change to the product code still doesn't trigger the docs suite on PRs, as
  before.

### Confirmation

After merge, check that a `docs/design/**` PR triggers neither `Test docs` nor `Docs as tests`. A
`docs/fern/pages/**` PR should trigger `Test docs` only. Closing a PR with queued runs should
leave them cancelled.

## Pros and Cons of the Options

### Trim the work that can't change the outcome

* Good, because it needs no ruleset or process change.
* Bad, because the cross-OS matrix still runs on every code push and isn't required, so it can
  still be merged over.

### Merge queue

* Good, because the full matrix runs once per merge batch and becomes a real gate.
* Bad, because it needs ruleset, required-check, and release-workflow changes.

### More concurrency

* Good, because it needs no workflow changes.
* Bad, because it costs money and leaves the wasted work in place.
