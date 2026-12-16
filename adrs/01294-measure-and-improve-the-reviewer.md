---
status: accepted
date: 2026-12-14
decision-makers: [hawkeyexl]
---

# Measure the automated reviewer, and improve it from its misses

## Context and Problem Statement

[ADR 01292](01292-risk-tiered-approval.md) lets the Claude bot's approval merge Low- and Medium-tier
PRs. That's safe only while its reviews stay good, and nothing measures them. Nobody can tell whether a
prompt change helped, whether findings are mostly wrong, or whether reverts are rising. This is
Phase 4 of [docs/design/review-practices-plan.md](../docs/design/review-practices-plan.md).

## Decision Drivers

* Loosening or tightening the tiers needs a number, not a feeling.
* A change to the reviewer's rules should be judged on bugs it catches, against bugs that really
  shipped.
* Bugs in old code shouldn't land on whichever unrelated PR touches the file next.
* Everything runs on the existing OAuth token and `claude-code-action`.

## Considered Options

* A. Four scheduled or path-triggered workflows, small scripts, and two authoring rules.
* B. A dashboard service collecting the same data.
* C. No measurement; rely on noticing problems.

## Decision Outcome

Chosen: **A**.

* **Metrics.** [review-metrics.yml](../.github/workflows/review-metrics.yml) runs weekly. It reports
  on merged PRs in the job summary and keeps a JSON artifact for 90 days. The numbers are:
  * human approvals per PR;
  * the bot's rounds to approval;
  * hours from open to merge;
  * reverts on `main`.

  The revert count is the guardrail for the tiers.
* **Outcome tags.** Authors reply `outcome: fixed`, `wrong`, `intentional`, or `didn't matter` on a
  bot finding's thread before resolving it. GitHub records no reason when a thread is resolved, so a
  reply is the only place to keep one. The metrics count the tags, and list the findings marked
  wrong as candidates for `REVIEW.md`.
* **Eval set.** [test/review-evals/cases.json](../test/review-evals/cases.json) holds past PRs that
  shipped a bug a later PR fixed, each with the bug's location. Clean PRs count false positives.
  [review-eval.yml](../.github/workflows/review-eval.yml) runs the reviewer on each case when its
  rules or the cases change, or on demand.
  * The reviewer writes its findings to a file, and never posts anything.
  * A finding within 3 lines of the bug counts as a hit.
  * The summary gives recall and false positives.
  * It evaluates `REVIEW.md` and the finder and verifier method. It doesn't evaluate the PR
    workflow's prompt word for word, since that prompt drives GitHub tools.
* **Nightly review.** [nightly-review.yml](../.github/workflows/nightly-review.yml) reviews the
  files directly in one directory a night, rotating through the list in
  [scripts/review-eval.cjs](../scripts/review-eval.cjs). It files at most 3 verified bugs as issues
  labelled `review-nightly`, after checking for duplicates. It can read code and file issues, nothing
  more.
* **Misses.** `CLAUDE.md` says that when a bug the reviewer should have caught reaches `main`, the fix
  includes a rule in `REVIEW.md`, a lint rule, a test, or a fixture. The PR that shipped the bug
  joins the eval set.

### Consequences

* Good: tier and prompt changes rest on measured recall, false positives, and reverts.
* Good: old bugs become tracked issues.
* Bad: the eval and the nightly review spend tokens. The eval runs only when the reviewer's rules
  change. The nightly review covers one directory and files at most 3 issues.
* Bad: outcome tags depend on authors replying. The untagged count shows how often they don't.
* Bad: the eval can't tell whether a prompt change scored better than `main` on its own. Compare its
  summary with the last run on `main`.

### Confirmation

[test/review-metrics.test.js](../test/review-metrics.test.js) and
[test/review-eval.test.js](../test/review-eval.test.js) cover the scripts, the seed cases' shape, and
the workflows' triggers and permissions.
[test/review-guidance.test.js](../test/review-guidance.test.js) pins the outcome-tag rule.

### Amendment: a score that can be trusted (2026-12-15)

* **A review that didn't run isn't a miss.** The Claude action skips itself on a PR that edits the
  workflow it runs in. PR #1248 therefore reported 0 of 8 bugs found without reviewing anything. A
  missing or unreadable findings file now shows as "did not run", and recall leaves that case out.
* **The reviewer can't see the answers.** The job had the full history, which holds each fix, and
  `cases.json`, which names each bug. Both are still in the job's `.git` directory. The reviewer
  therefore reads the diff from a file, and has no shell or web access. Unlike the real reviewer, it
  can't use `git log` or `git blame`. Scores from before this change aren't comparable.
* **Dismissed approvals count as rounds.** See the same change in
  [ADR 01291](01291-verified-convergent-review-and-security-pass.md).

### Amendment: score the live model, and keep the findings (2026-12-15)

* **Same model as the live reviews.** The first full run found 0 of 8 bugs, on Sonnet 4.6. The live
  reviewer gave most of those paths to Opus 5.5. Each case now uses the model its live review would
  use. Today that's Opus for every case, so the default run doesn't score Sonnet.
* **One model on demand.** The `model` input runs every case on one model, to compare two.
* **Findings are kept.** That run saved only counts, so nobody could tell a near miss from a real one.
  Each case's result artifact now holds its model and findings.

### Amendment: the reviewer has to launch its subagents (2026-12-16)

On Sonnet 5.5, the eval found 0 of 8 bugs. Nine of its 10 cases finished in under 30 seconds, too fast
for three finders and a verifier. The prompt asked for them, but nothing checked.

* **A check counts the launches.** It reads the action's execution file after each review. A launch
  that returned an error doesn't count. Standard
  effort needs 3 finders and deep needs 4. A review that reports a finding also needs its verifiers: 1
  for standard, 3 for deep. Light needs none.
* **A live review that falls short fails, and loses its approval.** The `all-checks` gate ignores the
  review job. Failing the job alone would still let the approval merge the PR. The approval exists
  until the dismissal runs, and stays if GitHub refuses the dismissal.
* **A rejected review doesn't cover its commit.** The next review starts from the last commit whose
  review job passed. Otherwise a re-run would see an empty diff, and could approve it.
* **An eval case that falls short isn't scored.** It shows as "skipped its subagents", and its job
  fails. Its findings stay in the artifact.
* **The prompts say the launches are required.** Scores from before this change aren't strictly
  comparable.
* The check counts launches, not roles. It can't tell a relaunched finder from a verifier. The nightly
  review doesn't have the check, because it approves nothing.

## Pros and Cons of the Options

### A. Workflows and scripts

* Good: nothing new to host, and each part is small and tested.
* Bad: the reports live in job summaries and artifacts, not one place.

### B. A dashboard service

* Good: trends at a glance.
* Bad: a service to run and secure, for a team of two.

### C. No measurement

* Bad: the bot's approval would be trusted blind.
