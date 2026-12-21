---
status: accepted
date: 2026-12-14
decision-makers: [hawkeyexl]
---

# Give the automated reviewer repo-specific rules, and stop it approving

> [ADR 01292](01292-risk-tiered-approval.md) replaces this ADR's rule that the bot never approves.
> The rest still stands.

## Context and Problem Statement

The "Claude PR Review - Auto" workflow
([.github/workflows/claude-pr-review.yml](../.github/workflows/claude-pr-review.yml)) reviews every
non-draft PR. Its prompt was copied from another project. It asked about Supabase RLS policies and
`checkSession` redirects, and neither exists in this repo. It said nothing about what actually
breaks here: schemas that stop validating, fixtures that FAIL, CI gates that get skipped.
It could also submit `APPROVE`, so a bot's approval could stand where a person's belongs.

The `main` ruleset requires code-owner review, but the repo has no `CODEOWNERS` file, so that rule
has never applied. There is no PR template, so nothing asks an author how a change was tested or
how to undo it.

This is Phase 1 of the [review-practices plan](../docs/design/review-practices-plan.md).
That plan adapts the practices in "How the Claude Code team does code review" (2026-10-15).

## Decision Drivers

* Review rules should live with the code owners, in one short file, not inside a workflow's YAML.
* A finding without file:line evidence is a guess. Nits and pre-existing bugs shouldn't block, or
  trigger another agent fix round.
* An agent's approval never counts as a person's.
* High-blast-radius paths (CI, release, installers, schemas, telemetry) need a maintainer.

## Considered Options

* A. Move review rules into `REVIEW.md`, keep the workflow prompt to mechanics, and never `APPROVE`.
* B. Keep everything in the workflow prompt and fix its content there.
* C. Replace the action with the managed Code Review product.

## Decision Outcome

Chosen: **A**.

* [REVIEW.md](../REVIEW.md) defines failure per area and the paths to skip. It sets the tags
  **Important**, **Nit**, and **Pre-existing**, a nit cap, and the file:line evidence rule. The
  summary opens with the count.
* The workflow prompt points at `REVIEW.md` and `CLAUDE.md`, asks for a root-cause check on bug
  fixes, and always submits `COMMENT`. It never submits `APPROVE`, and never `REQUEST_CHANGES`
  either: a bot's `CHANGES_REQUESTED` stays in `reviewDecision` until an `APPROVED` review or a
  dismissal clears it, and a later `COMMENTED` review doesn't. With no bot approvals it would never
  clear. **Important** findings gate the merge as unresolved threads instead. The
  ruleset's `required_review_thread_resolution` enforces that. The summary's count tells a reader
  whether the review is clean.
* The workflow allows the GitHub MCP server's current PR tools: `pull_request_read`,
  `pull_request_review_write`, and `add_comment_to_pending_review`. The server renamed its old ones.
  Under those names the bot never posted an inline comment: 31 reviews on PR #1183, and no inline
  comments. Without inline comments no finding became a thread that could gate the merge.
* `@Promptless` is tagged only for **Important** findings (narrowed from "Blocking or Important",
  since **Blocking** is gone).
* [.github/CODEOWNERS](../.github/CODEOWNERS) owns CI, release config, `bin/`, `src/runtime/`,
  schemas, and telemetry.
* [.github/pull_request_template.md](../.github/pull_request_template.md) asks for Testing, Risk, and
  How to revert, plus the ADR / fixtures / docs-impact checklist from `CLAUDE.md`.

### Consequences

* Good: the reviewer checks this repo's failure modes, and its rules change with a one-file PR.
* Good: `require_code_owner_review` now applies to the listed paths.
* Bad: a maintainer's own PR touching an owned path needs the other maintainer, or an admin bypass.
* Neutral: no PR merges on the bot's review alone. Today that was already the case, since the
  ruleset requires one approval.

### Confirmation

[test/claude-review-workflow.test.js](../test/claude-review-workflow.test.js) asserts the prompt
has no copied checks, points at `REVIEW.md` and `CLAUDE.md`, never approves, and tags `@Promptless`
only for **Important** findings. [test/review-guidance.test.js](../test/review-guidance.test.js)
pins the `REVIEW.md` rules, the CODEOWNERS entries, and the template headings.

## Pros and Cons of the Options

### A. `REVIEW.md` + slim prompt (CHOSEN)

* Good: one source of truth that a local `/code-review` run can read too.
* Bad: one more file to keep current. The reviewer flags stale lines in it.

### B. Fix the prompt in place

* Good: no new file.
* Bad: rules stay buried in YAML that maintainers rarely open, so they go stale the same way.

### C. Managed Code Review product

* Good: built-in finding verification.
* Bad: rejected by maintainers in favor of keeping the GitHub Action
  (see the plan's Decisions section).
