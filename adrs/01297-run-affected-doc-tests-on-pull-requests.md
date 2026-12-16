---
status: accepted
date: 2026-12-16
decision-makers: hawkeyexl
---

# Run only affected doc tests on pull requests, require citations for new ones, and run everything nightly

## Context and Problem Statement

`test-docs.yml` runs every inline test in `docs/fern/pages` on each docs pull request, on Linux and
Windows. `--changed` (ADR 01295) can run only the specs a change affects. It skips a spec only when
its pages cite the source code they describe, and few pages do. An audit found 84 specs that run
commands or reach the app. 83 of them are on pages with no citation.

How do we use `--changed` on this repository's own docs without losing coverage, and get to cited
pages without blocking everyday edits?

## Decision Drivers

* A skipped test must still run somewhere, soon.
* A typo fix on a page that was already uncited must not fail.
* The number of uncited tests must not grow.

## Considered Options

* **A. `--changed` on pull requests, a citation check on added tests, and a nightly full run**
  (chosen).
* **B. The same, with the check on every page a pull request edits.**
* **C. `--changed` with no check.**
* **D. Keep running everything.**

## Decision Outcome

Chosen: **option A**.

* **Pull requests** pass `changed: true` to the Doc Detective Action in both jobs. Checkout fetches
  full history, so git can find the merge base.
* **Citation check.** `scripts/check-uncited-changes.cjs` reads the run's results. It fails when a
  page in `affected.uncited` is new, or has more test statements than at the merge base. Test
  statements in code samples don't count. A moved page is compared with its old path. Other uncited pages get
  one warning. When the run couldn't read the base or the citations, every spec ran, so the check
  warns and passes.
* **Windows check.** "Require every Windows test to run" accepts a selected run that includes no
  Windows test. A skipped Windows test still fails, and so does a run of every spec that finds none.
* **Nightly and manual runs** don't set `changed`, so they run every spec.

### Consequences

* Good: each new docs test can be selected by the code it exercises.
* Good: the nightly run catches breaks that citations miss, within a day.
* Neutral: pull requests save little time at first. A spec on an uncited page always runs, so the
  saving grows as pages gain citations.
* Bad: the workflow still starts only for docs changes. A pull request that changes only source code
  doesn't run the docs tests that cite it. The nightly run does.
* Bad: replacing one test with another on an uncited page passes, because the count doesn't grow.

### Confirmation

`test/test-docs-workflow.test.js` checks the workflow's shape, and runs the check against real git
repositories. The cases cover new, edited, and moved pages, each comment style, and code samples.
They also cover a run that couldn't read the base or the citations.

## Pros and Cons of the Options

### A. Check only added tests

* Good: the uncited count can't grow, and existing pages can be edited freely.
* Bad: the existing uncited pages need a separate effort.

### B. Check every edited page

* Good: pages gain citations as they're edited.
* Bad: a typo fix on any of those uncited pages fails until someone cites its source code.

### C. No check

* Good: nothing to maintain.
* Bad: new tests stay uncited, so `--changed` never starts to skip them.

### D. Keep running everything

* Good: the simplest, and nothing is missed.
* Bad: every docs pull request pays for the whole suite, however many pages gain citations.
