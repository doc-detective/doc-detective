---
status: accepted
date: 2026-12-08
decision-makers: doc-detective maintainers
---

# A recording that can't start fails its step, not its context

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
- The message follows the repo's message style.

## Considered Options

1. Catch in `startRecording`, for every engine, and return `FAIL`. The `browser` engine also closes its recorder
   tab and switches back.
2. Catch every action's throw in `runStep`.
3. Leave it. A crashed context is rare.

## Decision Outcome

Chosen option: **1**.

`startRecording` catches any error its engine throws and returns:

```json
{ "status": "FAIL", "description": "Couldn't start the recording. The recorder returned an error: <driver message>." }
```

Before returning, the `browser` engine cleans up, each step best-effort. It closes the recorder tab it opened,
switches back to the page's tab, and puts the page's title back.

The rest follows from existing rules, unchanged:

- An authored `record` step reports that `FAIL`, like any failed step. Steps before it keep their results, and
  the steps after it follow the step's `onFail` routing. The default stops the test, so they report `SKIPPED`.
- `autoRecord: true` reports the `FAIL` as the context's `autoRecording` (ADR 01179), and the default routing
  stops the test, as it already did for other start failures.
- `autoRecord` unset (defaulted, ADR 01177) reports `SKIPPED`:
  ``Skipped: couldn't start the automatic recording: The recorder returned an error: <driver message>. Set `autoRecord: false` to turn it off.``

No config key, flag, or output field changes. Exit codes don't change: a run with a `FAIL` still exits 1.

### Consequences

- Good: a recorder that can't start reports like any failed step, and the context keeps its results.
- Good: a defaulted `autoRecord` no longer fails a test through a thrown error.
- Neutral: the driver's own message is quoted in the description. It's the only cause the runner has.

### Confirmation

`test/recording-start-errors.test.js` drives `startRecording` with a Chrome driver whose recorder `execute`
rejects. It asserts the `FAIL` and its description, the cleanup calls, and the `SKIPPED` form for a defaulted
automatic recording.

## Pros and Cons of the Options

### 1. Catch in `startRecording`

- Good: one catch covers every engine, and it's where the recorder tab can be cleaned up.
- Good: the result goes through the existing autoRecord rules.
- Bad: other actions that throw still crash their context.

### 2. Catch in `runStep`

- Good: covers every action.
- Bad: much wider behavior change, and it can't clean up an engine's half-started state.

### 3. Leave it

- Bad: one stalled capture still erases the whole context's results.
