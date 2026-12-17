---
status: accepted
date: 2026-11-29
decision-makers: hawkeyexl
---

# The `general` fixture bundle gets a 45-min timeout

> Status note (2026-12-17): the bundle is now split at release too, as Confirmation below calls for.
> It had grown to 18 groups. Its macOS leg took 41 min in three releases, then hit the 45-min timeout in
> a fourth (run 50126051415) while its tests were still passing. `release.yml` passes `split: true`, so
> `general` runs as two `--shard` legs and a merge leg per OS
> ([ADR 01277](01277-shard-ci-suites-with-doc-detective.md)). That adds one macOS job per release.
> The timeout stays at 45 min.

## Context and Problem Statement

[ADR 01113](01113-one-general-fixture-bundle.md) merged the fast fixture groups into one `general`
bundle with a 30-min timeout. Its confirmation was that no `general` leg comes within 10 min of
that timeout. The bundle has since grown from 9 groups to 14.

We measured release and PR runs from 2026-11-27 to 2026-11-29. The macOS legs took 13–29.6 min.
The Windows legs took 19.6–26.9 min. Two Windows legs hit the 30-min limit and were cancelled: the
release run for #1122 and the release run for #1125. A timed-out leg fails `fixtures`, and
`release` needs `fixtures`, so each one blocked a release.

## Decision Drivers

* A slow but healthy leg must not block a release.
* A hung leg should still fail in reasonable time.
* Keep ADR 01113's 10-min headroom rule.

## Considered Options

* Raise the `general` timeout to 45 min (chosen).
* Split `general` into two bundles.

## Decision Outcome

Chosen option: raise the timeout to 45 min in `scripts/select-fixture-bundles.cjs`. That's 15 min
over the slowest measured leg.

### Consequences

* Good, because healthy legs no longer time out, and releases stop failing on them.
* Bad, because a hung `general` leg now takes 15 min longer to fail.
* Neutral, because wall clock and job-minutes don't change for healthy legs.

### Confirmation

`test/select-fixture-bundles.test.js` asserts the `general` timeout is at least 40 min. Re-measure
when the bundle gains a group. A leg within 10 min of the timeout means split the bundle.

## Pros and Cons of the Options

### Raise the timeout to 45 min

* Good, because it's a one-line change.
* Bad, because the bundle keeps growing toward the new limit.

### Split `general` into two bundles

* Good, because each leg gets shorter.
* Bad, because it adds a macOS job per PR, which ADR 01113 removed to relieve the 5-slot macOS pool.
