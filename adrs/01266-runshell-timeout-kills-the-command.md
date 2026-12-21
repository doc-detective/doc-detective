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
the only option that stops the work.

* On Linux and macOS, a command with a timeout runs in its own process group,
  and the timeout kills the group. That also stops a process whose shell has
  already exited, such as `node server.js &`, which a search by parent process
  can't find. It needs no `ps`, which minimal containers may lack. A terminal's
  Ctrl-C doesn't reach the group. So while such a command runs, Doc Detective
  kills the group on SIGINT or SIGTERM, whatever called it. When nothing else
  handles the signal, the signal then ends the program as before.
* On Windows, the timeout uses `tree-kill`, which background processes already
  use at teardown. A process whose shell has already exited isn't found.
* Either way, Doc Detective then closes its ends of the command's output pipes,
  so a process that escaped can't keep the step waiting.

The step's result doesn't change: it still fails with
`Command timed out after <timeout> milliseconds.` and records no assertions.
The step returns once the command has stopped.

### Consequences

* Good, because a timed-out command no longer writes files, holds ports, or
  keeps the run alive after the step fails.
* Good, because `runCode` code and compile steps get the same fix.
* Bad, because a command that relied on finishing in the background after its
  timeout no longer does. Use `background` for that.
* Bad, because on Windows a process that outlives its shell still survives the
  timeout. A Windows job object would stop it.

### Confirmation

Unit tests in `test/runShell.test.js` start a descendant process that writes a
file after the timeout. They assert the descendant started, the file never
appears, and the process is gone. On Linux and macOS, a second case starts the
descendant with `&`, so its shell exits first.

## Pros and Cons of the Options

### Stop only the shell process

* Good, because it needs no extra dependency.
* Bad, because the shell's children keep running. On Windows, killing `cmd`
  leaves its child running.

### Keep today's behavior and document it

* Good, because nothing changes.
* Bad, because the timeout doesn't do what its name says.
