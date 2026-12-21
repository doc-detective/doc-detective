---
status: accepted
date: 2026-12-14
decision-makers: [hawkeyexl]
---

# Verify review findings, cap review rounds, and add a security pass

## Context and Problem Statement

[ADR 01290](01290-review-guidance-and-no-bot-approvals.md) gave the automated reviewer repo-specific
rules. It still runs as one agent in one pass. Nothing checks a finding before it's posted, every
push gets a full re-review, and nothing stops a PR from cycling.

On the last 40 merged PRs the bot averaged 4.4 reviews per PR, median 2. PR #1183 had 31 reviews,
and seven more PRs had 10 to 15. Later rounds were mostly "nits only": each round found a few more
things in code the PR didn't change, rarely anything new. With agent authors, a nit costs a push
and another round, not a few seconds.

There's also no security review.

This is Phase 2 of [docs/design/review-practices-plan.md](../docs/design/review-practices-plan.md).

## Decision Drivers

* Catch real bugs first, and cut review rounds second.
* Keep the GitHub Action and the existing OAuth token. Maintainers chose this over the managed Code
  Review product. `anthropics/claude-code-security-review` needs an Anthropic API key, and the repo
  has none.
* Spend effort where a missed bug costs most.

## Considered Options

* A. Keep the action, and add a context step, finder/verifier subagents, a round cap, and a separate
  security workflow on the same action.
* B. Use `anthropics/claude-code-security-review`, after adding an API-key secret.
* C. Cap rounds by skipping the review job after N runs.

## Decision Outcome

Chosen: **A**.

* [scripts/review-context.cjs](../scripts/review-context.cjs) runs before the review. It reads the PR
  through the GitHub API and outputs:
  * the round, which is the number of the bot's submitted reviews plus 1;
  * the last reviewed commit;
  * a file of earlier findings: inline comments, plus the last summary;
  * the effort and model, set by the changed paths. Light is prose only. Deep is `src/core/`,
    `src/runtime/`, source schemas, workflows, or `bin/`. Standard is everything else. Deep uses a
    stronger model.
* The review prompt in [claude-pr-review.yml](../.github/workflows/claude-pr-review.yml):
  * From round 2, it reviews only `git diff <last reviewed> <head>` and never repeats an earlier
    finding.
  * It reports a bug class once, with every place it occurs.
  * Standard effort runs 3 finder subagents and 1 verifier. Deep runs 4 finders and 3 verifiers, and a
    finding is posted only when a majority of verifiers confirm it. Light is a single pass.
  * It drops style-only, cleanup-only, and diagnostic-only findings.
  * From round 4, it posts only new **Important** findings, asks the author to step back, and never
    tags `@Promptless`.
* the `security-review` job in [claude-pr-review.yml](../.github/workflows/claude-pr-review.yml) is a separate pass on
  every non-draft PR that changes code. It reports exploitable vulnerabilities this PR introduces, as
  inline **Security** threads, and always submits `COMMENT`.
* `CLAUDE.md` asks authors to verify and self-review before opening a PR: paste test output, and run
  `/code-review` and `/security-review` locally. The CLI-flags guide moves to `src/AGENTS.md`, since
  every review loads `CLAUDE.md`.

### Consequences

* Good: fewer false positives reach the PR. Agent authors stop cycling after round 3, and a person
  takes over.
* Good: security findings block the merge the same way bug findings do, once the ruleset requires
  resolved threads.
* Bad: standard and deep reviews cost more tokens and time. The incident eval set (plan item 19) is
  what proves the trade-off.
* Bad: a step back on round 4 can't force anything. It relies on the author, or a person, acting on it.
* Neutral: the security pass skips PRs that change only docs or Markdown.

### Confirmation

[test/review-context.test.js](../test/review-context.test.js) covers the round, effort, and findings
helpers. [test/claude-review-workflow.test.js](../test/claude-review-workflow.test.js) asserts:
* the context step runs before the review and feeds the prompt;
* subagents are allowed;
* the round cap and the diff-only rule are in the prompt.

[test/claude-security-review-workflow.test.js](../test/claude-security-review-workflow.test.js)
asserts the security workflow's trigger, permissions, OAuth token, read-only tools, and COMMENT-only
output.

## Pros and Cons of the Options

### A. Same action, more structure (CHOSEN)

* Good: no new secret or vendor, and one set of review rules.
* Bad: verification is prompt-driven, so it's only as reliable as the model's adherence.

### B. Dedicated security action

* Good: purpose-built false-positive filtering.
* Bad: needs an API key that's billed separately from the OAuth token, and its comments don't follow
  `REVIEW.md`.

### C. Skip the job after N rounds

* Good: hard cap.
* Bad: a genuinely new bug in round 5 goes unreviewed. The prompt cap still reports new **Important**
  findings.

## Amendment: make the review post (2026-12-15)

After this merged, 11 review runs on PR #1240 passed without posting a review. These changes fix that:

* **Tool names.** The action starts its own `github` MCP server, v0.17.1, and a `github` entry in the
  workflow doesn't replace it. The workflow now uses that release's tool names.
* **No pending review.** That release looks up the bot's oldest review on a PR, so its pending-review
  tools fail from the second review on. Each finding now posts as its own inline comment. One
  submitted review carries the summary. Only reviews with a body count as rounds.
* **A check that it posted.** Each job fails if Claude ran but submitted no review during that run.
* **One workflow.** `security-review` is now a job that runs before `review`. The review can
  approve, so it has to see the security findings first. If the security pass fails, it can't approve. Security reviews don't count toward the round cap.
* **Dismissed approvals count.** `main` dismisses approvals on each push (ADR 01292), so leaving
  them out hid rounds from the cap and moved the last reviewed commit back.
* **Foreground subagents.** One run ended while its finders were still working in the background.

## Amendment: Opus for sensitive paths, Sonnet for the rest (2026-12-15)

The changed paths now pick the model for the security pass and the nightly review too. Before, both
always used Opus 5.5.

* **Models.** Sensitive paths get Opus 5.5 and a deep review. Everything else gets Sonnet 5.5, which
  replaces Sonnet 4.6. One sensitive file makes the whole PR sensitive.
* **Sensitive paths.** The list is `DEEP` in
  [scripts/review-context.cjs](../scripts/review-context.cjs). It now covers every path that needs a
  code owner, and a test keeps it that way. It also covers code where a bug reaches every run or leaks
  user data:
  * `src/core/`, `src/runtime/`, `src/recorder/`, and all of `src/common/src/`;
  * `src/utils.ts` and `src/debug/redact.ts`;
  * the install and publish scripts.
* Good: the stronger model goes where a missed bug costs most.
* Bad: the security pass uses the weaker model on a PR that touches no sensitive path.

## Amendment: Opus for every review (2026-12-16)

This replaces the choice of model above. The sensitive paths still set the effort.

* **Why.** On the eval in [ADR 01294](01294-measure-and-improve-the-reviewer.md), Sonnet 5.5 ran all its
  subagents and found 2 of 8 bugs. Opus 5.5 had found 4, with the earlier prompt. The bot's approval can
  merge a PR, so a missed bug costs more than the tokens.
* **Scope.** The bug review, the security pass, the nightly review, and the eval's default all use
  `REVIEW_MODEL` in [scripts/review-context.cjs](../scripts/review-context.cjs).
* Bad: in those runs, Opus logged about 3.5 times the cost of Sonnet.
* Bad: each score is one run over 8 bugs, so the gap could be partly chance.
