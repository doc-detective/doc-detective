---
status: accepted
date: 2026-12-17
decision-makers: hawkeyexl
---

# Recover from Appium startup failures

## Context and Problem Statement

Windows CI jobs sometimes ended with `Appium server on port <port> failed to start within 120 seconds`.
One was a docs shard where Doc Detective ran alone and its 10-second heartbeat never slipped. Another was
the recording job of the 5.19.0 release run, where three nested runs in a row failed the same way.

Doc Detective discarded everything Appium printed and didn't notice when the process exited, so the logs
couldn't show a cause.

Since version 4, Appium takes a lock file while it reads its list of drivers. The file is
`~/.cache/appium/locks/<hash of APPIUM_HOME>.lock`, and every server started from one cache folder shares it.
Two failures reproduce on Windows with Appium 4.0.0:

- **An abandoned lock.** Appium releases the lock by deleting the file, and ignores an error from the delete.
  A process killed while it holds the lock leaves the file too. Each later server then waits 120 seconds and
  exits with code 1. Doc Detective's own limit is also 120 seconds, so every run fails until someone deletes
  the file.
- **A crash when servers start together.** Creating the file while Windows is still deleting it fails with
  `EPERM`. Appium retries only `EEXIST`, so it exits within a second. This happened in 1 of 200 local starts.
  Doc Detective then waited 120 seconds for a process that was gone.

Which of the two hit each CI job isn't proven, because the output was discarded. Both produce the observed
message.

How should Doc Detective start Appium so that neither fails a run, and so that any other cause is visible?

## Decision Drivers

- A leftover file must not break every later run on a user's machine.
- A failed start says why.
- Never remove a lock that a server is using.
- No new configuration.

## Considered Options

- **A. Notice an early exit, retry it once, and remove an abandoned lock** (chosen).
- **B. Raise the 120-second limit.**
- **C. Give each server its own `APPIUM_HOME`.**
- **D. Only rerun the CI jobs.**

## Decision Outcome

Chosen option: **A**. It applies to every Appium server Doc Detective starts: the browser pool, app
surfaces, warm-up, and `getRunner()`.

- While it waits for a server, Doc Detective also watches the process. If the process exits, the wait ends at
  once.
- A server that exits before it's ready is started once more, on a new port. A second exit fails that
  server's start, and each caller handles it as before. The browser pool and `getRunner()` fail the run. An
  app surface fails its step, or skips the context when the server starts along with a device.
  A server that the run itself is shutting down isn't restarted.
- Before and during the wait, Doc Detective deletes the lock file for its own `APPIUM_HOME` once the file is
  more than 60 seconds old. Appium normally holds the lock for under a second, and the slowest local start
  under load held it for less than 20 seconds. The waiting server then takes the lock and starts.
- The 120-second limit stays. A server that reaches it isn't retried.

There is no new flag, config key, or output field.

### Messages

| When | Level | Message |
|---|---|---|
| First early exit | warning | `Couldn't start Appium: the process exited with code 1 before it was ready. Trying once more.` |
| Second early exit | error, handled by the caller as before (exit code 2 from the browser pool) | `Couldn't start Appium: the process exited with code 1 before it was ready. Appium's last output: <up to 2,000 characters>` |
| Time limit | error, handled by the caller as before (exit code 2 from the browser pool) | `Couldn't start Appium: the server on port 4723 wasn't ready within 120 seconds. Appium's last output: <up to 2,000 characters>` |
| Abandoned lock removed | warning | ``Removed an abandoned Appium lock file: `<absolute path>`.`` |

A process that a signal ended reads `was ended by SIGTERM` in place of `exited with code 1`. The
`Appium's last output` sentence is left out when there was none.

### Consequences

- Good: a leftover lock costs at most about a minute, once, instead of failing every run.
- Good: an early exit is reported in about a second, with Appium's own error.
- Bad: Doc Detective depends on where Appium keeps the lock. If Appium moves it, the cleanup does nothing, and
  the other two parts still work.
- Bad: a process that holds the lock for over 60 seconds can lose it. A slow `appium driver install` run by
  hand against Doc Detective's cache folder could. Two processes could then write the driver list at once.
  Appium rebuilds that list from the installed packages. Doc Detective installs drivers with npm, which
  doesn't take this lock.

### Confirmation

Unit tests in `test/appium-ready.test.js` cover the early exit, the retry, the second failure, the time limit,
and the lock's age and path. One of them starts a real Appium server with an abandoned lock in place. The
existing browser fixtures cover a normal start. No fixture is added, because a spec can't plant a lock
for the server that runs it.

Docs impact: none. Nothing is configurable, and the messages say what happened.

## Pros and Cons of the Options

### A. Notice an early exit, retry it once, and remove an abandoned lock

- Good, because it handles both reproduced causes and shows any other.
- Bad, because it copies Appium's lock path.

### B. Raise the limit

- Bad, because Appium itself gives up after 120 seconds, and the lock stays.

### C. Give each server its own `APPIUM_HOME`

- Good, because servers never share a lock.
- Bad, because it splits the single home that
  [ADR 01111](01111-one-appium-home-in-the-runtime-cache.md) chose, and each home needs its own driver list.

### D. Only rerun the CI jobs

- Bad, because users hit the same failure and can't rerun their way out of an abandoned lock.
