---
status: accepted
date: 2026-11-30
decision-makers: hawkeyexl
---

# `autoRecord` is off by default in CI

## Context and Problem Statement

[ADR 01177](01177-capture-screenshots-and-recordings-by-default.md) turned `autoRecord` on when it's unset. Headed
browsers and desktop apps then record the screen with FFmpeg. Per
[ADR 01001](01001-resource-aware-concurrency-scheduler.md), the scheduler runs every
FFmpeg-recorded context one at a time on a shared display. In CI, nearly every run is headed on a
virtual display, so the default throws away `concurrentRunners` and makes runs much slower. Nobody
watches those videos unless they asked for them. The docs suite already works around it by setting
`autoRecord: false` in its own config.

What should an unset `autoRecord` mean in CI?

## Decision Drivers

- CI runs should use the concurrency users configure.
- Local runs keep the video archive ADR 01177 introduced.
- Any explicit value, at any level, wins over the default.
- One place decides the default, so every reader of `autoRecord` agrees: the runner, the
  run-folder gate, and runtime dependency inference.
- Reuse the CI detection the auto-update check already uses. No new dependency.

## Considered Options

1. Unset means off in CI, set at the config level in core `setConfig`.
2. Unset means off in CI, decided in `resolveAutoRecord`.
3. Keep unset as on everywhere, and tell CI users to set `autoRecord: false`.

## Decision Outcome

Chosen option: 1. When `autoRecord` is unset in the merged config and `CI` is set to any non-empty
value, core `setConfig` sets `config.autoRecord` to `false`. Outside CI, it stays unset, with
ADR 01177's lenient behavior. The default lands at the config level, so a spec-level or
test-level `autoRecord: true` still wins (test beats spec beats config). So do config files,
`DOC_DETECTIVE_CONFIG`, and `--auto-record`, which all set the config level before `setConfig`
sees it.

CI detection is `isCI()` in `src/envFlag.ts`, the same `CI` check `updateCheckAllowed` already
made, now shared.

This is a **non-breaking fix**, released as a patch. No config that sets `autoRecord` changes
behavior, no schema shape changes, and no run fails that passed before. A CI run that relied on
the unset default now produces no automatic videos, and it gets them back with
`autoRecord: true` or `--auto-record`.

### Consequences

- Good: CI runs regain `concurrentRunners`, and skip FFmpeg and its preflight unless asked.
- Good: the run folder, runtime dependency inference, and the runner all read the same value.
- Neutral: the resolved config shows `autoRecord: false` in CI, which is what happened.
- Bad: a user who relied on automatic CI videos must opt in. Documented on the automatic
  recording page and in the schema.

### Confirmation

- `test/config-coverage.test.js` covers unset in and out of CI, and explicit `true` and `false`
  in and out of CI. `test/cli-index-adapters-coverage.test.js` covers pre-resolved tests in CI.
  `test/run-artifacts.test.js` covers spec and test overrides of a config-level
  `false`.
- `test/core-artifacts/recording/autorecord-ci.spec.json` runs the CLI with `CI` set: unset
  records nothing, and config, flag, spec, and test `true` each record.
  `recording/autorecord-defaults.spec.json` keeps covering unset outside CI, with its nested runs
  clearing `CI`.

## Pros and Cons of the Options

### Option 1: config level in `setConfig`

- Good: one line, and every reader of `config.autoRecord` sees it with no changes.
- Good: spec and test overrides keep working through the existing precedence.
- Bad: callers that skip `setConfig` don't get the default for free. `runTests` with
  pre-resolved tests skips it, so it applies the same helper, `applyCiAutoRecordDefault`, after
  merging the caller's config. Only tests call the runner's helpers directly.

### Option 2: in `resolveAutoRecord`

- Good: the resolver is the one place the runner reads.
- Bad: the run-folder gate and runtime inference resolve `autoRecord` on their own, so they'd
  need the same change, three places to keep in sync.

### Option 3: no change

- Good: nothing to build.
- Bad: every CI user pays the serial-run cost until they find the setting.
