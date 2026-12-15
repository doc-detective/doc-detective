---
status: accepted
date: 2026-12-14
decision-makers: [hawkeyexl]
---

# Merge into `main` through a merge queue

## Context and Problem Statement

The `main` ruleset doesn't require a branch to be up to date before it merges (`strict` is off). Two
PRs that pass on their own can break `main` together. One example is two ADRs taking the same number.
Requiring up-to-date branches would fix that, but every merge would make every open PR rebase and
re-run CI. Maintainers chose a merge queue instead. This is item 17 of
[docs/design/review-practices-plan.md](../docs/design/review-practices-plan.md).

No workflow handled `merge_group` before this change. In a queue, a required check that never
reports on the queue's commit blocks the PR forever.

## Decision Drivers

* Every required check must report on the queue's commit.
* The queue should be quick: it re-checks the merged result, not everything the PR already ran.
* Anything read from the `pull_request` payload needs a fallback, since a queue run has none.

## Considered Options

* A. A merge queue, running the required checks and `all-checks` on the queue's commit.
* B. Turn on `strict` required status checks.
* C. A merge queue that re-runs all of CI, fixtures included.

## Decision Outcome

Chosen: **A**.

* `commitlint.yml`, `npm-test.yaml`, and `all-checks.yml` run on `merge_group`.
* `lint` checks ADR numbers against the queue's base. It skips commit-message validation there,
  because the PR run already validated the PR's own commits.
* `npm-test.yaml` selects tests from `git diff --no-renames <queue base> HEAD`, since there's no PR to
  list files from. It keeps the PR's matrix shape. The full suite runs only 2 node 24 shards, so the
  required shards 3 and 4 would never report.
* The fixture fan-out doesn't run in the queue. No fixture check is required, and the fixtures ran on
  the PR's head.
* `all-checks` checks the queue's commit, so in the queue it covers what runs there.
* The Claude review and the security review stay `pull_request` only. Their findings gate through
  resolved threads before a PR enters the queue.
* A maintainer turns on the queue in the `main` ruleset, with the merge method `MERGE`.

### Consequences

* Good: `main` is checked as merged, not just each PR alone.
* Bad: each merge waits for a queue run of the Ubuntu test shards.
* Bad: fixtures don't re-run on the merged result. A semantic conflict that only a fixture catches
  can still reach `main`, and the release gate catches it there.

### Confirmation

[test/merge-queue.test.js](../test/merge-queue.test.js) pins the triggers and every `merge_group`
fallback. [test/npm-test-workflow.test.js](../test/npm-test-workflow.test.js) pins the matrix shape.

## Pros and Cons of the Options

### A. Queue with the required checks

* Good: fast, and it catches conflicts between PRs.
* Bad: fixtures don't re-run on the merged result.

### B. `strict` status checks

* Bad: every merge makes every open PR rebase and re-run.

### C. Queue with all of CI

* Good: the strictest check of the merged result.
* Bad: about an hour per merge, and the fixture selector has no PR to narrow from, so it runs every
  bundle.
