---
status: accepted
date: 2026-12-07
decision-makers: hawkeyexl
---

# Substitute environment variables in guard conditions

## Context and Problem Statement

A step's `variables` field writes values to the environment, and later steps and
tests read them as `$NAME` in action fields. Guard conditions (the `if` on a
spec, test, or step) didn't substitute them. The runner evaluates a step's `if`
before `runStep` substitutes environment variables into the step, and test and
spec guards are never substituted at all. So `"if": "$RECORD_STATE == missing"`
compared the literal text `$RECORD_STATE` and always skipped, even when the
variable held `missing`.

A spike showed the cost: "create the record only if it's missing" worked inside
one test through `$$steps.<id>.outputs`, but a setup test couldn't hand that
decision to a later test. The skip looked deliberate in the report, so nothing
flagged it.

Routing entries (`onPass`, `onFail`, `onWarning`, `onSkip`) already worked, but
only by accident: `runStep` substitutes the step object in place, routing
entries included, before the runner evaluates them. A step's own `if` also
substituted on a `retry` pass for the same reason, but not on the first one.

Should guard conditions substitute environment variables?

## Decision Drivers

- `variables` is the only way to pass a value from one test to another. A guard
  that can't read it makes "set up once, branch later" impossible.
- Conditions should behave the same whether they're on a spec, test, step, or
  routing entry, and on the first attempt or a retry.
- `$$` runtime expressions such as `$$platform` must never be rewritten.
- Substituted values must stay masked in output (ADR 01178).
- An unset variable must keep failing closed (ADR 01151).

## Considered Options

1. Substitute `$NAME` in `evaluateGuard` before evaluating each condition.
2. Expose the environment to conditions as `$$env.NAME`.
3. Add test-level outputs that later tests read as `$$tests.<testId>.outputs.*`.
4. Leave guards as they are, and document the limit.

## Decision Outcome

Chosen option: 1, substitute in `evaluateGuard`. Every guard (spec, test, step)
and every routing entry's `if` goes through that function. So one change makes
all conditions consistent, and `$NAME` already means "environment variable"
everywhere else in a step.

Each `$NAME` not preceded by `$` goes through the existing `replaceEnvs`, so the
substituted value is masked like any other substitution. An unset variable stays
literal and the condition fails closed. A variable whose value parses as a JSON
object isn't spliced into the condition, which stays literal instead.

### Consequences

- Good, because a setup test (usually a `beforeAny` spec) can export a value
  that gates later tests, steps, and routing entries.
- Good, because a step's `if` now behaves the same on the first attempt and on a
  `retry`.
- Neutral, because a lone `$FLAG` still evaluates as plain text and is false.
  Authors write `$FLAG == true`, as the docs already advised.
- Bad, because a condition that contained a literal `$WORD` matching a set
  variable now changes meaning. No fixture or example did, and `$WORD` already
  meant a variable in every action field.
- Bad, because passing values between tests through the environment depends on
  test order. Only `beforeAny` guarantees that order when tests run
  concurrently.

### Confirmation

- `test/guard-if.test.js`: unit tests for set, mismatched, array, quoted, and
  unset variables, and for a `$$platform` condition with a same-named
  environment variable set.
- `test/core-artifacts/guards/guard-if-variables.spec.json`: step and routing
  permutations. Positive cases end with a step that fails unless the gated step
  ran, so a regression fails the fixture gate instead of skipping silently.

## Pros and Cons of the Options

### Option 1: substitute in `evaluateGuard`

- Good, because it's one change at the function every condition uses.
- Good, because it reuses `replaceEnvs`, including masking.
- Bad, because it changes the meaning of a condition with a literal `$WORD`.

### Option 2: `$$env.NAME`

- Good, because it can't collide with literal text.
- Bad, because it's a second spelling for the same variable, and `$NAME` would
  still silently fail in conditions.

### Option 3: test-level outputs

- Bad, because a test runs once per context, so `$$tests.<id>.outputs` doesn't
  say which context's run to read.
- Bad, because it makes test order part of the contract, which breaks under
  concurrent runners.

### Option 4: leave it

- Bad, because the failure is silent: the guard skips and the run passes.
