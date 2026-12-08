---
status: accepted
date: 2026-12-08
decision-makers: doc-detective maintainers
---

# A PTY that can't be created is retried once before its step skips

Amends [ADR 01004](01004-pty-background-processes.md).

## Context and Problem Statement

A `tty` process (`runShell`'s `background.tty`, a process surface's `tty`) spawns through node-pty. When
`pty.spawn` throws, the step SKIPs with `PTY could not be created on this platform: <cause>`. That error
usually means the platform can't host a PTY at all. For example, a prebuilt spawn helper may not run on
the OS or architecture.

Some of those throws are transient. Release run 47475760723 skipped `runCode-tty-bash` on a Windows
runner with `Unsupported fd type: UNKNOWN`. node-pty couldn't wrap the ConPTY input pipe it had just
created. Every other `tty` step on the same runner spawned fine. A skip there hides a step that
would have run. Should a failed spawn get another attempt before the step skips?

## Decision Drivers

- A transient spawn failure shouldn't cost the user a step's coverage.
- A platform that can't host a PTY should still SKIP, and quickly.
- No new configuration for a recovery the user never needs to tune.

## Considered Options

1. Retry the spawn once, after a short pause, then SKIP as today.
2. Keep skipping on the first failure.
3. Make the retry count configurable.

## Decision Outcome

Chosen option: 1. When `pty.spawn` throws, Doc Detective waits 250 ms and calls it once more. If the
second attempt succeeds, the step runs as if the first had. If it also throws, the step SKIPs with the
same message as before, naming the second attempt's cause. No config key, flag, or message changes.

### Consequences

- Good, because a transient failure like `Unsupported fd type: UNKNOWN` no longer skips the step.
- Good, because a platform that can't host a PTY still skips, about 250 ms later than before.
- Neutral, because a failed first attempt on Windows can leave an orphaned agent behind, and node-pty
  would still start the command from it. The command would then run twice. `guardOrphanedPtyAgentCleanup`
  (from PR #1167) now tears an orphan down instead of letting it start the command, so only the retry
  runs it.

### Confirmation

Unit tests in `test/background-process.test.js` drive a stubbed node-pty. One failed attempt followed by
a success spawns the process. Two failed attempts reject with `NODE_PTY_UNAVAILABLE` after exactly two
calls.

## Pros and Cons of the Options

### 1. Retry once, then skip

- Good, because it recovers transient failures at the cost of one extra call.
- Bad, because a persistent failure skips 250 ms later.

### 2. Skip on the first failure

- Good, because it's the current behavior, with nothing to change.
- Bad, because a transient failure silently drops a step's coverage.

### 3. Configurable retry count

- Bad, because it adds a knob nobody has asked to tune. One retry covers the failure seen so far.
