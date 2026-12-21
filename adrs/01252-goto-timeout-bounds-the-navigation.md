---
status: accepted
date: 2026-11-30
decision-makers: hawkeyexl
---

# `goTo`'s `timeout` bounds the navigation, and a timed-out navigation retries at once

Amends [ADR 01233](01233-retry-chrome-context-left-on-about-blank.md).

## Context and Problem Statement

ADR 01233 found a Chrome bug: once a BiDi intercept exists, Chrome sometimes never continues a
paused navigation. The `goTo` then waits on `browsingContext.navigate` until webdriverio's
180-second `bidiResponseTimeout`. Everything after it waits too. The auto screenshot's script times
out after 60 seconds. The context-retry probes (`getPageSource`, `getUrl`) queue behind the stuck
command until the session gives up. In `fixtures / general (windows-latest)`, run
46350240234, each hung attempt cost about 9 minutes before the fresh-session retry started.
`mock-request-har-filter` hung on both attempts and the leg failed.

`goTo.timeout` is documented as the "maximum time in milliseconds to wait for the page to be
ready. If exceeded, the goTo action fails." It only bounded the wait conditions after the
navigation returned, never the navigation itself.

## Decision Drivers

* A navigation Chrome lost should cost the step's `timeout`, not 9 minutes.
* `timeout` should mean what its description says.
* Keep ADR 01233's recovery: a fresh session usually passes.

## Considered Options

1. **Bound the navigation by `timeout`, and on expiry retry the context without probing it** (chosen).
2. Lower `bidiResponseTimeout` for every command.
3. Give the stalled-navigation case extra retries beyond `retries`.

## Decision Outcome

Chosen option 1.

* `goTo` races the navigation against `timeout`. If the navigation hasn't returned in time, the
  step FAILs with ``Couldn't open URL: the page didn't load within `timeout` (<n> ms). Raise
  `timeout` if the page is slow.`` and marks the session as stalled.
* The runner takes no auto screenshot of a stalled session.
* A stalled session stops the test whatever the step's routing says. Neither `onFail: continue`
  nor a step-level retry runs another step on it. A browser cleanup step from `after` is SKIPPED;
  other cleanup steps still run.
* `classifyContextRetry` returns `navigation-timed-out` for a stalled session without probing it,
  so the context retries on a fresh session at once, under the `retries` policy (default `1`).
* The wait conditions keep their own `timeout` budget, measured after the navigation returns, as
  before.

### Consequences

* Good: a lost navigation costs about `timeout` (default 30 seconds) per attempt instead of about
  9 minutes.
* Good: `timeout` bounds the whole page load, as documented.
* Bad: a page whose load event takes longer than `timeout` now FAILs, and retries once on a fresh
  session first. It used to pass as long as its wait conditions then finished in time. The message
  names `timeout`, the fix.
* Neutral: the Chrome bug itself remains. This makes it cheap, not impossible.
* Neutral: with a recording running, stopping it still waits for the stuck navigation to settle,
  so the recording is saved. The cursor and annotation re-injection after the step is skipped.

### Confirmation

* `test/goTo-navigation-timeout.test.js`: a navigation that never returns FAILs within `timeout`
  and marks the session; one that returns doesn't.
* `test/core-utils-coverage.test.js`: `classifyContextRetry` returns `navigation-timed-out` for
  a stalled session without calling its probes.
* `test/auto-screenshot-surface.test.js`: no auto screenshot of a stalled session.
* `test/core-core.test.js`: a `goTo` to the test server's `/slow` route, which answers after 8 seconds, with `timeout: 1000`
  FAILs in about a second and retries once on a fresh session. With `onFail: continue`, the next
  step is SKIPPED.

## Pros and Cons of the Options

### Option 2: lower `bidiResponseTimeout`

* Bad: one value for every BiDi command, including slow legitimate ones, and it ignores the
  step's own `timeout`.

### Option 3: extra retries for a stalled navigation

* Good: two hangs in a row would no longer fail the context.
* Bad: a second budget beside `retries` that users can't see. With each attempt now costing only
  `timeout`, raising `retries` gives the same result.
