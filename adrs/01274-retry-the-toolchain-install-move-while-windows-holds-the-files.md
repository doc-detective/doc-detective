---
status: accepted
date: 2026-12-11
decision-makers: doc-detective maintainers
---

# Retry the managed toolchain install's final move while Windows holds the files

## Context and Problem Statement

A managed toolchain install (ADR 01260) downloads and extracts into a side folder. It runs the new
binary to verify it, then removes any old copy and renames the side folder into place. On Windows
the rename often failed with `EPERM: operation not permitted, rename '...\<version>.tmp-...\a0\<tool>'
-> '...\<version>'`. Windows briefly locks files a process just ran (antivirus, the search
indexer), and the verify step had just run them. The install failed on the first refusal. So
`fixtures / toolchains (windows-latest)` failed for a different toolchain each time. A user's
first `runCode` that needs a toolchain could fail the same way. Should the install wait out a
transient lock, and for how long?

## Decision Drivers

* A lock that clears in a moment must not fail an install that otherwise succeeded.
* A lock that doesn't clear must still fail promptly, not hang a run.
* The failure a user sees must stay the one they'd look up: the original file-system error.
* Errors that aren't locks (a full disk, a missing folder) must fail at once.

## Considered Options

* Retry the move on lock errors with a short bounded backoff.
* Sleep a fixed time after the verify step, before the move.
* Copy the side folder into place instead of renaming it.

## Decision Outcome

Chosen option: "Retry the move on lock errors with a short bounded backoff". It costs nothing when
there's no lock, and waits only as long as a lock lasts.

* The move retries when the rename throws `EPERM`, `EBUSY`, or `EACCES`. Any other error code
  fails at once.
* It makes at most 6 attempts, with waits of 100, 200, 300, 500, and 900 ms between them, about
  2 s in total (`LOCK_RETRY_DELAYS_MS` in `src/runtime/toolchains.ts`).
* When the last attempt fails, the install rejects with that attempt's original error, unchanged.
  The side folder is removed as before, so nothing half-moved is left in the cache.
* The removal of an old copy before the move uses Node's built-in `rmSync` `maxRetries`
  (5 retries, 100 ms apart), which already covers `EPERM` and `EBUSY`.

### Consequences

* Good, because a transient Windows lock no longer fails a toolchain install.
* Good, because the error for a lock that outlasts the retry is the same one users saw before.
* Bad, because a lock that never clears now fails about 2 s later than before.
* Neutral, because the retry applies on every platform. Elsewhere these codes mean a real
  permission problem, which costs the same 2 s before failing with the same error.

### Confirmation

Unit tests in `test/runtime-toolchains.test.js` inject a rename that throws each of the three codes
three times, then succeeds. Another never succeeds: 6 attempts, the original `EPERM`, and an empty
cache folder. A third throws `ENOSPC` and gets 1 attempt. The `toolchains` fixture bundle on
`windows-latest` exercises the real path.

## Pros and Cons of the Options

### Retry the move on lock errors with a short bounded backoff

* Good, because it waits only while the lock lasts.
* Good, because the bound keeps a stuck lock from hanging the run.
* Bad, because the bound is a guess. A longer lock still fails, and the delays would need raising.

### Sleep a fixed time after the verify step, before the move

* Good, because it's one line.
* Bad, because every install pays the delay, locked or not.
* Bad, because a lock longer than the sleep still fails.

### Copy the side folder into place instead of renaming it

* Good, because reading a locked file often works where renaming its folder doesn't.
* Bad, because a copy isn't atomic, so a failure partway leaves a half-installed toolchain in the
  cache.
* Bad, because toolchains run to hundreds of megabytes, so a copy is slow.
