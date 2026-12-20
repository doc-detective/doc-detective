---
status: accepted
date: 2026-12-07
decision-makers: hawkeyexl
---

# Inline before and after steps on a test

## Context and Problem Statement

A test that creates data has to remove it, however the test ends. A test's
`after` field already guarantees that. It names a spec file, and detection
appends the steps of that file's first test, marked as cleanup. The runner
always runs a cleanup step: after a failed step, after a routing `stop`, and
even when an earlier cleanup step fails.

The separate file is the friction. Cleanup lives away from the steps it undoes.
A one-step cleanup needs a spec of its own, and only the first test's `steps` in
that file count, which surprises authors. `before` has the same shape and the
same cost.

Should a test be able to write its setup and cleanup steps inline?

## Decision Drivers

- Cleanup should sit next to the steps it undoes.
- The existing guarantee, and the runner code behind it, shouldn't change.
- One field should mean "runs however the test ends", not two with an ordering
  rule between them.
- Existing specs that name files must keep working.

## Considered Options

1. Let `before` and `after` take an array of steps as well as a path.
2. Add a `finally` field that holds steps, beside `after`.
3. Leave both fields as paths.

## Decision Outcome

Chosen option: 1. `before` and `after` on a test accept either a path or a
non-empty array of steps. Detection treats an inline array exactly like the
steps of the named file. `before` steps go first and `after` steps go last,
marked as cleanup, so the runner needs no change. After the merge, detection
removes the inline array from the test, so each step appears once in the
resolved test and the report.

These hold for inline `after` steps, as they do for file ones:

- They run after the test's last main step, whether it passed, failed, warned,
  or stopped through routing.
- A test whose own `if` is false is skipped whole, so no cleanup runs.
- Each cleanup step honors its own `if`, and can read the main steps through
  `$$steps.<stepId>.outputs`. That allows "delete only what this test made".
- A failing cleanup step fails the test, and later cleanup steps still run.
- A retried context reruns the whole test, cleanup included.
- Each inline step validates as a step once it joins the test's steps. An
  invalid one is dropped with a warning, as an invalid step in a file is. The
  schema types the array's items only as objects. A `step_v3` reference
  there would double the dereferenced `spec_v3`
  (11 MB to 22 MB). That overflows the stack of any validator that compiles
  it. An authored step can't forge the cleanup marker.
- Paths inside inline steps resolve against the spec that declares them, like
  the test's own steps.

### Consequences

- Good, because cleanup sits beside the steps it undoes, in specs and in inline
  tests in docs, with no new keyword.
- Good, because the runner and its cleanup guarantee are untouched.
- Neutral, because the name `after` says when, not that it always runs. The
  docs lead with "runs however the test ends". A `finally` alias can come later
  if that isn't enough.
- Neutral, because editors that read the schema don't autocomplete inline
  steps, and a bad step is reported against `steps`, not `before` or `after`.
- Neutral, because a test can't use a file and inline steps in the same field.
  Authors who need both copy the file's steps inline.

### Confirmation

- `src/common/test/validate.test.js`: a test accepts `before` and `after` as a
  path or a step array, and rejects an empty array or a non-object item.
- `test/detect-before-after-inline.test.js`: detection prepends inline `before`
  steps and appends inline `after` steps with the cleanup marker. It scrubs
  forged markers and drops the inline arrays from the resolved test. It drops
  an invalid inline step.
- `test/core-ordering.test.js`: inline cleanup runs after a failed step, and a
  failing cleanup step doesn't skip the next one.
- `test/core-artifacts/cleanup/inline-cleanup.spec.json`: inline cleanup runs
  after a pass and after a routing stop. A guarded cleanup step skips. A test
  whose `if` is false runs no cleanup. Inline `before` runs first. The file form
  still works.

## Pros and Cons of the Options

### Option 1: arrays in `before` and `after`

- Good, because there's no new field to learn.
- Good, because a field holds one form or the other, so no ordering rule.
- Neutral, because the schema type becomes a union.

### Option 2: a `finally` field

- Good, because the name says "always".
- Bad, because it sits beside `after`, which already means the same thing, and
  needs a rule for which runs first when both are set.

### Option 3: paths only

- Good, because nothing changes.
- Bad, because every cleanup keeps needing its own spec file.
