---
status: accepted
date: 2026-12-08
decision-makers: doc-detective maintainers
---

# A recording that can't start retries once, then fails its step, not its context

Amends [ADR 01177](01177-capture-screenshots-and-recordings-by-default.md).

## Context and Problem Statement

Step handlers catch driver errors and return `FAIL`. `record` didn't catch them. Its `browser` engine starts
Chrome's recorder through `driver.execute`, which waits for `getDisplayMedia`. When that call throws, for example
WebDriver's `script timeout` on a host that stalls for more than 30 seconds, the error escaped the step. The runner
then reported the whole context as crashed:

```text
Context 'windows-chrome' crashed: script timeout: the script did not finish within 30000ms. ...
```

A crashed context reports no steps (`steps: []`), so the results of the steps that already ran are lost, and
context `retries` don't apply. The recorder tab the engine opened is also left open and active.

## Decision Drivers

- A recording that can't start should fail like any other step, not erase the context's results.
- `autoRecord` is evidence, not a test. ADR 01177 already turns a defaulted automatic recording's start `FAIL` into
  `SKIPPED`. A thrown error has to reach that rule.
- A thrown error is the runtime's fault, not the user's. User input problems, such as an invalid step, an unset
  variable, or an existing file, already come back as a `FAIL` result and are never thrown. A runtime fault can
  pass on a second try, so it shouldn't fail the user's test on the first.
- The message follows the repo's message style.

## Considered Options

1. Catch in `startRecording`, for every engine. Retry the start once, then return `FAIL`. The `browser` engine
   closes its recorder tab and switches back after each failed attempt.
2. Catch in `startRecording` and return `FAIL` with no retry.
3. Catch every action's throw in `runStep`.
4. Leave it. A crashed context is rare.

## Decision Outcome

Chosen option: **1**.

`startRecording` catches any error its engine throws and starts the recording again from the beginning, once. A
result the engine returns, `FAIL` included, isn't retried: it comes from the user's input or from a check that
already ran. When the second attempt also throws, the step returns:

```json
{ "status": "FAIL", "description": "Couldn't start the recording. The recorder returned an error on both attempts: <driver message>." }
```

Before the retry, the run logs a warning on stderr:

```text
Warning: Couldn't start the recording, so it starts again. The recorder returned an error: <driver message>.
```

The `FAIL` message quotes the second attempt's error. The retry has no delay of its own, and no config key sets the
number of attempts.

After each failed attempt, the `browser` engine cleans up, each step best-effort. It closes the recorder tab it opened,
switches back to the page's tab, and puts the page's title back.

The rest follows from existing rules, unchanged:

- An authored `record` step reports that `FAIL`, like any failed step. Steps before it keep their results, and
  the steps after it follow the step's `onFail` routing. The default stops the test, so they report `SKIPPED`.
- `autoRecord: true` reports the `FAIL` as the context's `autoRecording` (ADR 01179), and the default routing
  stops the test, as it already did for other start failures.
- `autoRecord` unset (defaulted, ADR 01177) reports `SKIPPED`:
  ``Skipped: couldn't start the automatic recording: The recorder returned an error on both attempts: <driver message>. Set `autoRecord: false` to turn it off.``

No config key, flag, or output field changes. Exit codes don't change: a run with a `FAIL` still exits 1.

### Consequences

- Good: a recorder that can't start reports like any failed step, and the context keeps its results.
- Good: a defaulted `autoRecord` no longer fails a test through a thrown error.
- Good: a transient runtime fault, such as a host that stalls past WebDriver's script timeout, passes on the retry.
- Bad: an error that repeats costs the start twice. A `script timeout` then takes about a minute before the step
  fails.
- Neutral: the driver's own message is quoted in the description. It's the only cause the runner has.

### Confirmation

`test/recording-start-errors.test.js` drives `startRecording` with a Chrome driver whose recorder `execute`
rejects. It asserts a start that passes on the retry, and the `FAIL` and its description after two failed
attempts. It also asserts the cleanup calls and the `SKIPPED` form for a defaulted automatic recording.

## Pros and Cons of the Options

### 1. Catch in `startRecording`, retry once

- Good: one catch covers every engine, and it's where the recorder tab can be cleaned up.
- Good: a transient runtime fault doesn't fail the user's test.
- Good: the result goes through the existing autoRecord rules.
- Bad: other actions that throw still crash their context.
- Bad: a repeating error doubles the time before the step fails.

### 2. Catch in `startRecording`, no retry

- Good: fails fastest.
- Bad: fails the user's test for a fault that isn't theirs and would likely pass on a second try.

### 3. Catch in `runStep`

- Good: covers every action.
- Bad: much wider behavior change, and it can't clean up an engine's half-started state.

### 4. Leave it

- Bad: one stalled capture still erases the whole context's results.
