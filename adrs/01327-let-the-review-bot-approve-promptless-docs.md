---
status: accepted
date: 2026-12-21
decision-makers: hawkeyexl
---

# Let the review bot approve Promptless PRs that touch only published docs

Amends [ADR 01292](01292-risk-tiered-approval.md), which kept the bot from approving any pull request a bot opened.

## Context and Problem Statement

Promptless opens small docs pull requests, about 28 of them open today. The Claude review bot reviews each one, but
ADR 01292 lets it approve only a maintainer's. A clean review posts "Nothing to fix" as a comment, and the pull request
waits for a person. Most change one or two pages.

## Decision Drivers

* A reviewed docs fix shouldn't wait for a person.
* A bot must not get an approval on anything that steers agents, checks, builds, or tests.
* When something can't be read, the bot doesn't approve.

## Considered Options

* **A. Allow Promptless pull requests in which every file is on a short allowlist** (chosen).
* **B. Allow any Promptless pull request that changes only Markdown.**
* **C. Keep a person on every one.**

## Decision Outcome

Chosen: **option A**. `canApprove()` in `scripts/review-context.cjs` allows a bot's pull request only when all of these
hold:

* its author is the `promptless[bot]` app;
* its branch is in this repository, not a fork, and targets `main`;
* every file, and the old name of every renamed file, is a `.md` or `.mdx` page under `docs/fern/pages/`, or
  `CONTRIBUTIONS.md`;
* no file is named `AGENTS` or `CLAUDE`, in any case, or sits in a hidden folder;
* the file list is complete;
* the head commit and the target branch are still the ones the review started from.

The head commit rule covers maintainers' pull requests too. The target branch rule doesn't. A stacked pull request
retargets when the one below it merges, and a maintainer's approval doesn't rest on the file list.

The security pass normally skips a pull request that changes only Markdown. It now runs on every Promptless pull
request, because no person may look at one. Its prompt used to rule out anything in docs. It now names what can do harm
in a page, such as an inline test that sends data out. The rest of ADR 01292 still applies. That pass has to succeed, and every **Important** finding has to be
fixed in the code. The ruleset still holds the merge until its thread is resolved. The workflow dismisses an approval
the script didn't allow. A push dismisses the approval and starts a new review. The merge
queue and `all-checks` are unchanged.

### Consequences

* Good, because a clean Promptless docs fix can merge with no person involved, once auto-merge is on.
* Good, because agent guidance, maintenance guides, workflows, example specs, and scripts still need a maintainer.
* Bad, because two bots can now publish a docs change between them. A wrong but plausible page could go live. The
  review's accuracy check is the only guard, and a revert fixes it.
* Bad, because a docs page can hold inline tests, which CI runs. CI already runs them on the pull request, before any
  approval. After a merge, the nightly docs run repeats them, with read-only access to the repository.
* Neutral, because Promptless pull requests that touch other files wait for a maintainer, as before.
* Neutral, because reverting this doesn't take back an approval already given. To stop those merges too, turn off
  auto-merge on the open Promptless pull requests.

### Confirmation

`test/review-context.test.js` covers the allowed files, each kind of file left out, and a rename. It also covers another
bot, a user with a similar name, a fork, a stacked pull request, and an incomplete or missing file list. It checks that
the security pass runs on every Promptless pull request, and that a moved or retargeted one isn't approved. It also
runs the whole script against a stub GitHub, for each way the approval is held.

## Pros and Cons of the Options

### A. Allowlist

* Good, because a new kind of file is left out until someone adds it.
* Bad, because the list needs an edit if published pages move.

### B. Any Markdown

* Good, because it's simpler.
* Bad, because `CLAUDE.md`, `AGENTS.md`, `REVIEW.md`, and skills are Markdown, and they steer the bots themselves.

### C. A person on every one

* Good, because someone reads each page before it's published.
* Bad, because the queue of small fixes keeps growing.
