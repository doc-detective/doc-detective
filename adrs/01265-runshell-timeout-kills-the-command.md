---
status: accepted
date: 2026-12-08
decision-makers: hawkeyexl
---

# A `runShell` timeout stops the command

## Context and Problem Statement

`runShell` races the command against a timer. When the timer wins, the step
fails with `Command timed out after <timeout> milliseconds`, but the command
keeps running. It can still write files, hold ports, or use CPU while later
steps and tests run. It can also keep the run's process alive after the run
ends. `runCode` runs its code, and its compile step, through `runShell`, so it
has the same problem.

## Decision Drivers

* A failed step shouldn't leave work running that changes what later steps see.
* A user who sets `timeout` expects the command to stop at that point.
* Shells start child processes, so stopping only the shell isn't enough.

## Considered Options

* Stop the command and every process it started (tree-kill) when the timeout passes.
* Stop only the shell process (`child.kill()`).
* Keep today's behavior and document it.

## Decision Outcome

Chosen option: "Stop the command and every process it started", because it's
the only option that stops the work. The project already depends on
`tree-kill`, which background processes use at teardown.

The step's result doesn't change: it still fails with
`Command timed out after <timeout> milliseconds.` and records no assertions.
The step returns once the command has stopped.

### Consequences

* Good, because a timed-out command no longer writes files, holds ports, or
  keeps the run alive after the step fails.
* Good, because `runCode` code and compile steps get the same fix.
* Bad, because a command that relied on finishing in the background after its
  timeout no longer does. Use `background` for that.

### Confirmation

A unit test in `test/runShell.test.js` runs a command that writes a file after
the timeout, and asserts the file never appears.

## Pros and Cons of the Options

### Stop only the shell process

* Good, because it needs no extra dependency.
* Bad, because the shell's children keep running. On Windows, killing `cmd`
  leaves its child running.

### Keep today's behavior and document it

* Good, because nothing changes.
* Bad, because the timeout doesn't do what its name says.
