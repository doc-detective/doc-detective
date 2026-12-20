---
status: accepted
date: 2026-12-20
decision-makers: hawkeyexl
---

# Bound agent CLI probes and installs

## Context and Problem Statement

`install agents` and the post-run hints both run vendor agent CLIs, such as `claude --version`,
`claude plugin list --json`, and `gemini extensions install …`, through `safeSpawn`
([src/agents/spawn-helper.ts](../src/agents/spawn-helper.ts)). `safeSpawn` settled only when the child
closed. A CLI that stalls on the network, or a grandchild that keeps the pipes open, hung `install
agents` forever (#1255).

The post-run hints race each adapter's `detect()` and `getInstallState()` against a 500 ms timeout
([src/hints/context.ts](../src/hints/context.ts)). That raises two more problems (#1305):

- `getInstallState()` also fetched the latest published version from GitHub, with a 5-second axios
  timeout. On a slow network the race timed out, and its fallback was `{ installed: false }`. The
  `installAgents` hint then told users who already had the adapter to install it.
- The race only stopped waiting. The abandoned CLI child and the axios request kept the event loop
  alive. The CLI exited only once they settled: about 5 seconds for the fetch, and never for a hung CLI.

How long may an agent CLI call run, and what does a probe that runs out of time mean?

## Decision Drivers

- No agent CLI call can hang `install agents` or the CLI's exit.
- Installs clone from GitHub, so their ceiling must allow a slow network.
- A probe that couldn't answer isn't evidence that the adapter is missing.
- The post-run hints stay local and fast. They never wait on the network.

## Considered Options

- **A. A timeout in `safeSpawn` that kills the process tree. Probes pass a shorter one, and the hints
  pass their own timeout, skip the latest-version check, and treat an unfinished probe as unknown.**
- **B. An `AbortSignal` threaded from the hints through every adapter into `safeSpawn` and axios.**
- **C. Keep the hints' race, and only add a fixed timeout to `safeSpawn`.**

## Decision Outcome

Chosen option: **A**.

- `safeSpawn(cmd, args, { timeoutMs })` defaults to `DEFAULT_SPAWN_TIMEOUT_MS`, 10 minutes. On expiry
  it kills the child's process tree (`taskkill /T /F` on Windows, where the child is `cmd.exe`, and
  `SIGKILL` elsewhere). It also destroys the pipes, then rejects with ``Couldn't finish `<command>`: it
  didn't exit within <n> seconds.``
- Read-only probes (`<cli> --version`, `claude plugin list --json`, `gemini extensions list`) default
  to `PROBE_TIMEOUT_MS`, 15 seconds.
- `detect()` and `getInstallState()` take `ProbeOptions`: `timeoutMs` overrides the probe timeout, and
  `checkLatest: false` skips the latest-version fetch. `install agents` keeps the defaults.
- The hints pass `{ timeoutMs: 500, checkLatest: false }`, so every probe child dies when the hints stop
  waiting for it, and no network request starts.
- A hint's install-state probe can time out or fail while no other scope shows the adapter installed.
  The agent is then dropped from `agentDetections`, as a timed-out `detect()` already was. `installAgents`
  therefore doesn't fire for it.

### Consequences

- Good, because a stalled vendor CLI fails `install agents` with a named command instead of hanging it.
- Good, because the post-run hints add at most about 1 s per agent and never hold the process open
  afterward. That's one 500 ms window to detect the agent and one to read its install state.
- Good, because users who already installed the adapter no longer get the `installAgents` hint on a
  slow network.
- Bad, because an install that legitimately takes more than 10 minutes now fails. No known install
  comes close.
- Bad, because on POSIX a grandchild that the CLI forked can outlive the kill. The pipes are released
  either way, so it can't hold the process open.
- Neutral, because a slow agent can miss the `installAgents` hint on one run. It gets it on a faster one.

### Confirmation

- [test/agents-spawn-helper.test.js](../test/agents-spawn-helper.test.js): a hanging child rejects
  near its `timeoutMs`, and its process is gone afterward. Every adapter's probes pass
  `PROBE_TIMEOUT_MS`.
- [test/hints.test.js](../test/hints.test.js) "install-state probes (#1305)": an installed adapter with a slow
  latest-version check reads as installed within the timeout. That check never runs. The
  hint's timeout reaches each spawned probe, and a timed-out install-state probe suppresses
  `installAgents`.

## Pros and Cons of the Options

### A. Timeout in `safeSpawn`, probe overrides, unknown on timeout

- Good, because one choke point bounds every agent CLI call.
- Good, because the hints reuse the same kill path through a plain `timeoutMs`.
- Bad, because it adds an options argument to each adapter's `run` dependency and probe methods.

### B. `AbortSignal` end to end

- Good, because the hints could cancel the axios request too.
- Bad, because with `checkLatest: false` the hints make no request, so there's nothing left for a
  signal to cancel that a timeout doesn't already cover.
- Bad, because it needs more plumbing than A for the same outcome.

### C. Fixed `safeSpawn` timeout only

- Good, because it's the smallest change.
- Bad, because the hints would still wait on the network, misreport installed adapters, and hold the
  exit open until the fixed timeout passed.
