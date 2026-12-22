---
status: accepted
date: 2026-12-14
decision-makers: [hawkeyexl]
---

# Approve by risk tier: the Claude bot for Low and Medium, a maintainer too for High

## Context and Problem Statement

The `main` ruleset requires one approving review. In the last 60 merges, hawkeyexl wrote 48 PRs and
Promptless wrote 12. Every approval came from the Claude review bot. No person approved a PR, and
GitHub won't let authors approve their own PRs.

[ADR 01290](01290-review-guidance-and-no-bot-approvals.md) stopped the bot approving. With one
active maintainer, that left an admin bypass as the only way to merge most PRs. The bypass skips
every rule, not just the approval.

How much review a change needs depends on what it touches, not on who wrote it. This is Phase 3 of
[docs/design/review-practices-plan.md](../docs/design/review-practices-plan.md).

## Decision Drivers

* A routine change shouldn't wait for a person who isn't there, or use a bypass that skips CI.
* A change to CI, release, installers, schemas, or telemetry needs a person.
* A PR the model approves must pass all of CI, not just the six required checks.
* PR text can steer a model, so "may the bot approve?" can't rest on the prompt alone.

## Considered Options

* A. The bot approves Low and Medium PRs. `CODEOWNERS` lists only the High paths, so they need a
  maintainer too. A new `all-checks` gate requires every check to pass.
* B. The bot approves everything, and `CODEOWNERS` only requests reviewers.
* C. Keep ADR 01290: the bot never approves, and a person approves every PR.
* D. Two people approve High PRs.

## Decision Outcome

Chosen: **A**.

| Tier | Paths | Approval |
|---|---|---|
| Low | docs, copy, test- and fixture-only | The Claude bot |
| Medium | everything not High, including `package.json` and the rest of `scripts/` | The Claude bot |
| High | `.github/workflows/`, `.github/actions/`, `CODEOWNERS`, `.releaserc.json`, `scripts/review-context.cjs`, `scripts/all-checks.cjs`, `bin/`, `src/runtime/`, `src/common/src/schemas/`, telemetry | The Claude bot and a maintainer, or an admin bypass with the reason in the PR |

Every tier also needs the `all-checks` gate, the security review, and every review thread resolved.

* The bot submits `APPROVE` only when all three hold:
  * the PR's author is a maintainer (`OWNER`, `MEMBER`, or `COLLABORATOR`, and not a bot);
  * this review has no **Important** finding;
  * no earlier **Important** or **Security** thread is open.

  Otherwise it submits `COMMENT`. It still never requests changes.
* [scripts/review-context.cjs](../scripts/review-context.cjs) decides the author rule and outputs
  `approve_allowed`. If it can't read the PR, the answer is no.
* A step after the review dismisses any bot approval when `approve_allowed` isn't `true`. That step is
  the trust boundary, not the prompt.
* So Promptless PRs, PRs opened by an app, and outside contributions always need a maintainer.
* `CODEOWNERS` lists only High paths, and the ruleset requires code-owner review. A catch-all `*` line
  would make every PR High.
* [scripts/all-checks.cjs](../scripts/all-checks.cjs) backs a new `all-checks` workflow. It waits for
  every other check run and commit status on the head commit. Anything not `success`, `skipped`, or
  `neutral` fails it. It ignores itself and the two Claude review jobs, which gate through threads.
* The ruleset needs four changes, which a maintainer applies:
  * require `all-checks`;
  * `dismiss_stale_reviews_on_push: true`, so a push after the bot approves needs a new approval;
  * `required_review_thread_resolution: true`;
  * remove the Copilot review rule.
* ADR 01290 still stands, except for its rule that the bot never approves.

### Consequences

* Good: most PRs merge without a bypass, and a merged PR passed all of CI.
* Good: High-tier changes still get a person.
* Bad: a model's approval is enough for ordinary source changes. The guardrail is the revert rate
  (plan item 18). If it rises, move paths to High.
* Bad: hawkeyexl's own High-tier PRs still need jstjoe or a bypass.
* Bad: every check now gates, including ones that weren't required. `vale` failed on 5 of the last 12
  merged PRs, and each of those PRs would now be blocked until its prose is fixed.
* Neutral: the `license/cla` status is ignored, since it stays pending on maintainer PRs.
* Bad: `all-checks` fails as soon as one check fails. After re-running that check, re-run
  `all-checks` too. A rerun by [rerun-lost-runners](../.github/workflows/rerun-lost-runners.yml)
  doesn't re-run it.
* Bad: the bot can't review a PR that changes its own workflow, because the action rejects a modified
  workflow. Those PRs are High anyway.

### Confirmation

* [test/review-context.test.js](../test/review-context.test.js) covers the author rule.
* [test/claude-review-workflow.test.js](../test/claude-review-workflow.test.js) pins the approval rule
  and the dismissal step.
* [test/review-guidance.test.js](../test/review-guidance.test.js) pins which paths `CODEOWNERS` owns.
* [test/all-checks.test.js](../test/all-checks.test.js) covers the gate's decision and workflow.

## Pros and Cons of the Options

### A. Bot for Low and Medium, a maintainer too for High

* Good: it fits a team with one active maintainer, and keeps a person on the riskiest paths.
* Bad: it rests on the bot's review quality for most PRs.

### B. Bot approves everything

* Good: nothing waits.
* Bad: a model alone approves changes to CI, release, and installers.

### C. A person approves every PR

* Good: the strictest option.
* Bad: with one active maintainer, nearly every PR merges by bypass, which skips CI too.

### D. Two people for High

* Bad: the repo has two maintainers, and the author can't approve, so High PRs would only ever merge
  by bypass.

## Amendment: who can be approved, and what counts as failed (2026-12-15)

* **Maintainers.** The bot's approval now depends on the author's permission on the repo. The first
  version read `author_association`. With a workflow token, that field hides private org membership, so
  the bot could never approve a maintainer's PR.
* **Open findings.** The context step lists the bot's unresolved **Important** and **Security** threads.
  The reviewer checks in the code that each is fixed before it approves.
* **`all-checks`.** It keeps two workflows' checks apart when they share a name. A skipped re-run no
  longer hides a failure. A label change re-runs the gate, because a `ci:*` label starts more checks on
  the same commit.
