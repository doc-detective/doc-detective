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

A spike showed the cost. "Create the record only if it's missing" worked inside
one test through `$$steps.<id>.outputs`. A setup test couldn't hand that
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

Values are bound as data, never spliced into the expression text. The evaluator
compiles conditions with `new Function`. Splicing would let a value saved from
an external lookup, such as `"+(code)+"`, run as code in the runner. A set
`$NAME` that stands alone, bare or as a whole quoted literal (`"$NAME"`), is
rewritten to an internal `$$env.NAME` reference. The evaluator inserts that
value as an escaped string literal, as it does for every `$$` value. The
existing `replaceEnvs` reads each value, so it's masked like any other
substitution. A set variable binds even when its value is empty. A value of
`null` binds as `null`.

Custom `assertions` are conditions too, so they bind the same way. The step
record keeps the authored statement, such as `$SEATS >= 18`, not the value.

More changes keep values as data on every path:

- `runStep` substitutes environment variables into the whole step. It now
  leaves the step's `if`, its `assertions`, and its routing entries' `if`
  alone, in string and array form. Before, routing entries reached the evaluator with raw values already spliced in. So a
  quoted `"$NAME"` in a routing entry could run a value as code. That predated
  this ADR, and a fixture now covers it.
- The evaluator decides whether to compile an expression from the author's
  text, not the resolved text. A condition that's only a reference, such as
  `$FLAG` or `$$steps.a.outputs.stdio.stdout`, resolves to its value. Before, a
  value containing operator text, such as `(x = 1) == 1`, was compiled and run.
- `replaceEnvs` inserts values with a function replacer, so `$&`, `$$`, and
  similar sequences in a value stay literal.
- The evaluator replaces `$$` references in one pass over the author's text.
  Before, each replacement ran over the partly rewritten text, so a value
  that looked like a `$$` reference pulled a second value in as code.
- The bound values live in a map with no prototype, so an unset name such as
  `$constructor` can't resolve to an inherited property.

These stay as written:

- A quoted `"$NAME"` that's unset.
- A `$NAME` inside a larger string literal, such as `"id-$NAME"`.
- The `$name` inside a `$$name` runtime expression.

A bare `$NAME` that's unset becomes an unresolved reference. So does a bare or
quoted one that's set but can't bind. That's a JSON object or array, or a value
that refers to itself and expands without end. The condition is then false, even
with a word operator such as `matches` or `contains`. A quoted unset or
embedded one is compared as its literal text. The result depends on the other operand. For example,
`"$NAME" != "x"` is true, and `"$NAME" == "$NAME"` is true. The docs tell authors to write variables
bare.

A test guard that reads a `$NAME` variable is checked when the test starts, not
when tests are registered. So it sees variables that `beforeAll` specs set. The
first context of the test to start evaluates it, and every context of that test
shares the answer. A test guard that reads only `$$` values, such as
`$$platform`, is still checked at registration. Its answer can't change during
the run, and checking it early keeps skipped tests out of the Appium pool,
warm-up, and recording concurrency. Spec guards stay at registration.

### Consequences

- Good, because a setup test (usually a `beforeAll` spec) can export a value
  that gates steps and routing entries in later tests.
- Good, because a test guard that reads a variable behaves the same in every
  spec. Before, it was checked at registration unless the spec had test-level
  routing, so a value from `beforeAll` gated tests in one spec but not another.
- Neutral, because a test skipped by a variable guard still counts toward
  pool and warm-up sizing, since it was registered as runnable.
- Neutral, because spec guards are still evaluated when tests are registered,
  before any test runs. They see only variables set before the run starts.
- Good, because a step's `if` now behaves the same on the first attempt and on a
  `retry`.
- Neutral, because a lone `$FLAG` now behaves like a lone `$$` value: it's
  true when set to anything except empty, `false`, `null`, or a JSON object or array.
  So `no` and `0`
  count as true. Before, it was always plain text and false. Authors should
  still write a comparison, such as `$FLAG == true`.
- Neutral, because a value that's a number, `true`, `false`, or `null` compares
  as that value, with JavaScript's loose `==`. So `0 == false` is true. Other
  values compare as text.
- Neutral, because a variable can't be embedded in a larger string, such as
  `"id-$NAME"`. Authors compare the whole value or use `contains`.
- Bad, because a condition that contained a literal `$WORD` matching a set
  variable now changes meaning. No fixture or example did, and `$WORD` already
  meant a variable in every action field.
- Bad, because passing values between tests through the environment depends on
  test order. Only `beforeAll` guarantees that order when tests run
  concurrently.

### Confirmation

- `test/guard-if.test.js`: unit tests for set, mismatched, array, quoted, and
  unset variables, and a lone `true` and `false` flag. Another checks a
  `$$platform` condition with a same-named environment variable set. Injection
  tests check that a value like `"+(code)+"` never runs, whether bare, quoted,
  or inside a larger literal. Others check that quotes and backslashes in a
  value compare as data, that `$&` binds literally, and that an empty value
  binds as empty.
- `test/guard-if.test.js`: `guardReferencesEnv` detects `$NAME` and ignores
  `$$` values, so platform-only test guards stay at registration.
- `test/core-ordering.test.js`: a `beforeAll` spec sets a variable, and test
  guards reading it run or skip under `concurrentRunners: 2`.
- `test/custom-assertions.test.js`: an assertion binds `$NAME` as data, a
  hostile value never runs, and the record keeps the authored statement.
- `test/expressions-unit.test.js`: a lone `$$` reference whose value contains
  operator text resolves to that text and never runs.
- `test/core-utils-coverage.test.js`: `replaceEnvs` inserts `$&`, `$$`, and
  similar sequences literally.
- `test/core-artifacts/guards/guard-if-variables.spec.json`: step and routing
  permutations. Positive cases end with a step that fails unless the gated step
  ran, so a regression fails the fixture gate instead of skipping silently. A
  hostile value loaded from `guard-if-injection.env` checks that no step `if`,
  routing entry's `if`, or assertion runs it, in string or array form.

## Pros and Cons of the Options

### Option 1: substitute in `evaluateGuard`

- Good, because it's one change at the function every condition uses.
- Good, because it reuses `replaceEnvs`, including masking, and the escaping
  every `$$` value already gets.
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
