---
status: accepted
date: 2026-12-18
decision-makers: hawkeyexl
---

# Pin cached browsers without network checks, and skip offline checks quietly

Amends [ADR 01209](01209-replace-outdated-cached-browsers.md).

## Context and Problem Statement

ADR 01209 checks each cached browser and driver against its channel at most once a day. It replaces an
outdated build. `DOC_DETECTIVE_SKIP_BROWSER_UPDATE=1` keeps the outdated build, but a check still runs once
the day has passed. Chrome and Firefox call `resolveBuildId` over the network, learn the newer build, and
warn. A CI cache restored more than a day after it was saved pays that call on every run. A slow or blocked
endpoint turns it into a flake.

When the check can't reach the network at all, Doc Detective keeps the installed build. It still warns on
every run that hits the failure. On a laptop without a connection, or a runner that blocks the browser
download hosts, that's noise.

Issue #590 proposed a new `DOC_DETECTIVE_PIN_BROWSERS` variable for the first problem. How should a user
pin cached builds, and how loud should an offline check be?

## Decision Drivers

- One variable per concept: pinning cached builds is what `DOC_DETECTIVE_SKIP_BROWSER_UPDATE` already says.
- An exact cache hit should need no network.
- A missing install still installs, and `--force` still reinstalls.
- Being offline is normal and shouldn't print a warning on every run.

## Considered Options

- **A. Extend `DOC_DETECTIVE_SKIP_BROWSER_UPDATE`.** With it set, an installed browser or driver makes no
  network call.
- **B. Add `DOC_DETECTIVE_PIN_BROWSERS`** beside it, as #590 proposed.
- **C. Keep the behavior.**

## Decision Outcome

Chosen option: **A**.

- With `DOC_DETECTIVE_SKIP_BROWSER_UPDATE` set, `ensureBrowserInstalled` returns an installed browser or
  driver without calling `resolveBuildId` or downloading, whatever the age of the last check. It doesn't
  write to `installed.json`. Geckodriver already behaved this way.
- It warns only when an earlier check already recorded a newer build (`latestKnownVersion`), and then makes
  no network call to learn more.
- A missing asset still installs, and `--force` still reinstalls.
- Sometimes a check or an update download can't reach the network, for a browser or a driver. Doc Detective then keeps the
  installed build, and logs at `debug` instead of `warning`. A network failure is an error code such as
  `ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, `ENETUNREACH`, or `EHOSTUNREACH`, on
  the error or its `cause`, or the check's own timeout. The check still waits out the day before it retries.
- Any other check or download failure still warns, as before.

### Consequences

- Good: a pinned cache makes no browser-resolution network call.
- Good: no new variable to learn. The official images already set this one.
- Good: offline runs stay quiet.
- Bad: a pinned cache no longer learns that a newer build exists, so it can't warn about one it hasn't
  seen. Unset the variable, or run `install browsers --force`, to update.
- Neutral: a failure that isn't a network error, such as a bad response, still warns.

### Confirmation

`test/runtime-browsers.test.js` covers the variable. With it set, an installed browser makes no channel
check and no write, and a recorded newer build still warns. A missing browser installs, and `--force`
reinstalls.

The same file covers offline checks. For Chrome, `ENOTFOUND`, a refused connection in `cause`, and the
check's timeout each skip quietly, and so does an update download that fails with `ENOTFOUND`. For
geckodriver, `ENOTFOUND` does too. Another failure still warns.

No feature fixture covers this. Network conditions and the age of a CI cache can't be made deterministic in
a fixture run, so the unit tests carry the contract.

## Pros and Cons of the Options

### A. Extend `DOC_DETECTIVE_SKIP_BROWSER_UPDATE`

- Good: one switch for "keep my cached builds".
- Bad: changes what an existing setting does, though only by removing a network call.

### B. Add `DOC_DETECTIVE_PIN_BROWSERS`

- Bad: two variables that mean nearly the same thing.

### C. Keep the behavior

- Bad: pinned caches still pay a network call and its flakes.
