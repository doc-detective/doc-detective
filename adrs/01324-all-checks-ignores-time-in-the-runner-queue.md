---
status: accepted
date: 2026-12-21
decision-makers: hawkeyexl
---

# `all-checks` doesn't count time spent waiting for a runner

Amends [ADR 01323](01323-run-the-fixture-fan-out-on-approval-or-ci-full.md) (the 30-minute wait).

## Context and Problem Statement

`all-checks` gives up when expected fixtures stay missing, or a check stays cancelled, for 30 minutes. The clock
started as soon as something was missing. With 28 workflow runs queued, a `Test` run could wait over an hour for
its first runner. Its fixtures hadn't registered by then, so `all-checks` failed six approved pull requests whose
tests hadn't failed.

## Decision Drivers

* A busy runner queue must not fail a pull request.
* Fixtures that will never start must still fail `all-checks`, well before the job's own timeout.
* A green `all-checks` keeps its meaning from ADR 01323.

## Considered Options

* **A. Run the clock only while no other workflow on the head is queued or running** (chosen).
* **B. Raise the limit.**
* **C. Drop the limit, and rely on the job's timeout.**

## Decision Outcome

Chosen: **option A**. `all-checks` already lists the head's workflow runs on every poll. While any of them, other than
`all-checks.yml`, isn't completed, the clock is stopped. It starts from zero once they've all finished, and 30 minutes
later `all-checks` gives up as before. An API error leaves the clock as it was. What passes and what fails is unchanged.

### Consequences

* Good, because a long runner queue no longer fails an approved pull request.
* Good, because a run that finished without its fixtures still fails after 30 minutes.
* Bad, because a waiting `all-checks` holds a runner for longer. The job's 180-minute timeout is the only limit
  while another workflow is queued. A longer queue than that still fails the check.
* Neutral, because `all-checks` still doesn't re-run by itself after it has failed.

### Confirmation

`test/all-checks.test.js`: a queued or running workflow stops the clock. `all-checks.yml` itself and finished runs don't.
An hour in the queue doesn't expire the wait, and an idle head with missing fixtures does after 30 minutes.

## Pros and Cons of the Options

### A. Count only idle time

* Good, because the limit measures what it was meant to: a run that isn't coming.
* Bad, because it depends on the workflow run list as well as the check runs.

### B. Raise the limit

* Good, because it's a one-line change.
* Bad, because any fixed limit is wrong for some queue, and a higher one delays every real failure.

### C. Drop the limit

* Good, because it's the least code.
* Bad, because fixtures that never start would hold a runner for three hours.
