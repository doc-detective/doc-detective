---
status: accepted
date: 2026-12-10
decision-makers: hawkeyexl
---

# Linux-first PR gate; the full grid and the root coverage ratchet gate the release

> Status note (ADR 01277): the `general-2` split is superseded. Under `split`, `general` now
> runs as two `--shard` legs and a merge leg. The platform scope and opt-in labels stand.
> `release.yml` now passes `split: true`, so the release gate splits `general` too. See the status
> note in [ADR 01249](01249-general-fixture-bundle-timeout-45-min.md).

## Context and Problem Statement

A code pull request runs the whole release gate. That's the mocha matrix on Ubuntu, Windows, and
macOS (9 cells), and every fixture bundle on all three OSes. It also runs the iOS legs, the Android
KVM legs, and both coverage ratchets. The last eight green PR runs measured:

* about 30 minutes of job time on the critical path. `fixtures / general` sets it on macOS and
  Windows (29–30 min each), with the macOS mocha shard close behind (19 min).
* 35–65 minutes of wall-clock on a quiet day, and 3–6 hours on a busy one. Almost all of it is
  queued time, for the 5-slot macOS pool and Windows runners.

`release.yml` already runs the same two reusable workflows with no inputs, so the full grid and both
ratchets gate every publish (`release: needs: [test, fixtures]`). The PR gate repeats that work
before merge. ADR 01048 made cross-OS execution on the PR a non-negotiable. This ADR revisits
that. The release gate is now the one place a merged tree is tested before it ships.

How fast can the PR gate get without letting a regression reach the registry?

## Decision Drivers

* **A pull request gets fast, partial feedback. A publish gets complete validation.** Anything cut
  from a PR still runs before a package reaches npm.
* **When unsure, run more.** Every narrowing falls back to the full set when it cannot prove a
  test or leg is unaffected.
* An author who knows a change touches a platform must be able to get that platform's legs on the
  PR, without a maintainer.
* The selection rules are pure, unit-tested functions. The workflows only plumb them.
* The required contexts must keep reporting on every pull request (ADR 01103).

## Considered Options

* **A. Linux-first PR gate with platform opt-in, per-file mocha selection, more Ubuntu shards, and
  the root ratchet at release only** (chosen).
* **B. Keep the full grid on PRs and only add per-file selection and shards.**
* **C. Linux-first PR gate, but keep the root ratchet on PRs against a second, Linux-only baseline.**

## Decision Outcome

Chosen: **option A**. The pieces:

**Platform legs on a PR.** The `changes` job in `npm-test.yaml` asks
`scripts/select-test-matrix.cjs` which platforms a PR needs. Ubuntu always runs. Others are added by
a PR label or by a changed path:

| Label | Path pattern (case-insensitive) | Adds |
|---|---|---|
| `ci:windows` | `windows`, `win32`, `powershell`, `*.ps1` | Windows mocha cells and fixture legs |
| `ci:macos` | `macos`, `darwin`, `mac-` | macOS mocha cells and fixture legs |
| `ci:ios` | `ios`, `xcuitest`, `wda`, `simulator`, `xcode` | macOS plus the iOS fixture legs |
| `ci:android` | `android`, `uiautomator`, `adb`, `avd`, `emulator` | the Android KVM fixture legs |
| `ci:all-os` | (none) | everything above |

The Android legs run on Ubuntu, but they're 35–45 minute jobs, so they leave the default PR gate
too. Adding or removing a label re-runs the gate (`labeled`/`unlabeled` triggers). A manual
`workflow_dispatch` run still gets the full grid. If the selector fails, every platform runs.

**Per-file mocha selection.** On a PR, `scripts/select-tests.cjs` picks the `test/*.test.js` files
a change can affect. Any changed path that isn't `src/**/*.ts` or `test/*.test.js` runs every test:
that covers `src/common/**`, JSON and schemas, test helpers and servers, fixtures, workflows,
scripts, and package files. Otherwise it follows imports through the built `dist/`, because tests import
`dist/`, not `src/`. It maps `src/x.ts` to `dist/x.js`. When anything under `src/` changed, it
also adds every test that spawns the CLI or names a `dist` file in a string. A change that reaches
`test/hooks.js`, which every mocha process loads, runs every test. No change list (more than 300
files, an API failure, a manual run) also runs every test.

**More Ubuntu shards.** A PR's Ubuntu node 24 cell runs 4 shards instead of 2, and the `general`
fixture bundle splits into two legs on Ubuntu. The matrix comes from `scripts/test-matrix.cjs`, so
the shard layout per OS is unit-tested instead of encoded in YAML `include` rules.

**Coverage off the PR path.** PR cells no longer collect V8 coverage, and the root ratchet
(`Coverage ratchet (root, cross-platform)`) runs only in the release gate. It measures the
cross-OS union of the full suite, which a Linux-only, selected PR run cannot produce. The
`src/common` ratchet is OS-independent and stays on PRs. The root context leaves the `main`
ruleset's required list, and its placeholder job is removed.

**The release gate is unchanged.** `release.yml` passes no inputs, so it keeps every OS, the full
suite, every fixture leg, and both ratchets before `release`.

### Consequences

* Good, because the PR critical path drops from about 30 minutes of job time to about 10–12.
  The PR also stops queueing for macOS and Windows runners, which was most of its wall-clock.
* Good, because an author who knows a change is platform-specific gets that platform with one
  label. Common platform-specific paths opt in without one.
* Bad, because an unlabeled, unmatched Windows, macOS, iOS, or Android regression now surfaces in
  the release run after merge, instead of on the PR. It still blocks the publish.
* Bad, because a coverage drop surfaces at release, after merge, and blocks every release on that
  branch until fixed. `test/AGENTS.md` says how to find and fix it.
* Bad, because import-graph selection misses edges a regex can't see (a computed specifier, a file
  read by path). The fallbacks and the release run's full suite bound the cost.
* Neutral, because the ruleset changes. It loses the root ratchet and gains Ubuntu shards 3 and 4,
  so every shard of a PR gates the merge. Ruleset 13338220 requires `lint`, the four Ubuntu node
  24 shard contexts, and `Coverage ratchet (src/common)`. Placeholders report all four shards on a
  PR with no code to exercise.

### Confirmation

Red-then-green unit tests cover `selectOses`, `test-matrix.cjs` (the required contexts exist in
every variant), the fixture OS, Android, and `general`-split options, `selectTests` and its import
scanner, and `run-test-shard.cjs --files`. `test/npm-test-workflow.test.js` pins the wiring.
The end-to-end confirmation has three parts. This pull request's own gate shows Ubuntu-only legs,
4 shards, and no Android. A labeled re-run adds a platform. The first release run after merge
shows the full grid and both ratchets.

## Pros and Cons of the Options

### A. Linux-first, opt-in platforms, selection, shards, release-only root ratchet

* Good, because it removes the slowest legs and the runner queue from the PR.
* Good, because every cut runs before publish.
* Bad, because platform and coverage regressions can land on `main` before they are caught.

### B. Full grid on PRs, with selection and shards only

* Good, because platform regressions stay on the PR.
* Bad, because `fixtures / general` on macOS and Windows still sets a 30-minute floor, and the
  macOS queue still dominates wall-clock.

### C. Linux-first, root ratchet on PRs against a Linux-only baseline

* Good, because coverage regressions stay on the PR.
* Bad, because it maintains a second baseline that drifts from the first, and per-file selection
  would still make a PR's coverage meaningless.
