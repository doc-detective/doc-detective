---
status: accepted
date: 2026-12-14
decision-makers: hawkeyexl
---

# One step loop for the CLI and the widget

## Context and Problem Statement

[ADR 01299](01299-embeddable-web-widget-and-portable-core.md) shared the per-step pipeline between
the CLI and the browser widget, but not the loop around it. The CLI's `runContext` in
`src/core/tests.ts` owned step `if`, the `unsafe` gate, `$$steps.<id>.outputs`, onPass, onFail,
onWarning, and onSkip routing, retries, `goToStep`, and skip-after-stop. The portable `runSpec` had
its own shorter copy. That copy ignored test and spec `if` and the `unsafe` gate. It never fired
`onSkip` for a guard-skipped step, generated no stepIds, and sent `step-end` events with no
`step-start` for skipped steps.

How does a browser-hosted run get the CLI's control flow without a second copy that drifts?

## Decision Drivers

- **One behavior.** A spec routes the same way in CI and on a docs page.
- **The CLI loses nothing.** Driver, recording, screenshot, and stuck-navigation handling stay
  exactly as they are.
- **The core stays browser-safe** (`test/portable-browser-bundle.test.js`).
- **A reader is safe by default.** A page shouldn't run an `unsafe` step for a reader.

## Considered Options

1. Extract the loop into `src/core/portable/loop.ts`, with hooks for what only a host has.
2. Keep two loops, and copy each fix into both.
3. Run the CLI's `runContext` in the browser behind shims.

## Decision Outcome

Chosen option: **1, one loop with hooks**.

- `runStepLoop(steps, hooks)` runs the step `if` guard, the `unsafe` gate, `$$steps` outputs,
  routing with retries and `goToStep`, the `goToStep` visit cap, and skip-after-stop. It renames a
  step's `status` and `description` to `result` and `resultDescription` and stamps `startedAt` and
  `durationMs`.
- Hooks supply the rest: `runStep` (one attempt), `push` and `failRouted` (reports),
  `onStepStart`, `onRetry`, `aborted`, `delay`, `blockedReason`, `beforeRun`, `forceStop`, and `afterRun`.
  The CLI's hooks keep its debug logs, `metaValues`, the stuck-navigation stop (ADR 01252),
  autoScreenshot, and recording checkpoints.
- `prepareSteps` gives every step its stable ID, `<testId>~s<hash of the authored step>`, and makes
  it effective (ADR 01167). `visitStamper` stamps `visit`. `scopeGuardPasses` and
  `scopeGuardWarning` evaluate a spec's or test's `if`. The CLI and `runSpec` use all four.
- `runSpec` supports spec and test `if`. A test its `if` skips reports `SKIPPED` with the same
  reason as a CLI context and no steps. `$$platform` is unset in the browser, so a condition on it
  fails closed.
- **`runOn`.** A portable host can't check a context either, so `runOn` fails closed too. `runSpec`
  skips a test whose effective `runOn` is set: the test's, else the spec's, else the config's, as in
  `resolveTests`. The reason is ``Skipped: `runOn` limits this test to certain contexts, which the
  <host> host can't check.`` A test runs when it has no `runOn`, or when no entry sets `platforms`,
  `browsers`, `device`, `requires`, or `matrix`: such an entry is just the default context.
- **Variables on a second run of a step.** Each retry and each `goToStep` visit starts from the step as
  authored, so it reads the variables' current values, and routing reads them too. The CLI used to keep
  the first run's values, so a loop that pages through results asked for the same page every time.
  Each context gets its own copy of the steps, so a second browser reads current values too.
- **Abort.** An abort during a `wait`, a `checkLink` retry, or a retry delay ends it, so the next queued run can start. One from
  a `step-retry` subscriber stops that retry. An
  aborted run loads no more OpenAPI descriptions. Its steps report `SKIPPED`. An Arazzo document
  that can't translate without its descriptions rejects instead.
- **Self-references.** A variable can refer back to itself, directly or through others. In every host,
  that fails the step that uses it:
  ``Couldn't expand the variable `LOOP`: its value refers back to itself.``
  The step reports and routes as any FAIL does. It used to overflow the stack.
- **Unsafe default:** `runSpec` runs `unsafe` steps only when `config.allowUnsafeSteps` is `true`,
  the CLI's own rule. The widget passes no such config, so its unsafe steps are always `SKIPPED`.
- Events: every visit to a step emits `step-start`, including skipped steps. A retry emits
  `step-retry` with the attempt number and limit. A routing failure re-emits `step-end` for the step
  that routed. A guard-skipped test's `test-end` carries its `resultDescription`.
- The widget shows `N attempts` and `visit N` on a row, and fills a skipped test's rows as
  `SKIPPED` with the reason. A step that a jump skips over keeps an empty row.

Out of scope: test-level routing between tests (`goToTest`, `runRoutedSpec`). `runSpec` refuses a spec
that uses it, because a test the author meant to skip could otherwise send a write. The message is:

``Couldn't run the spec: test `<id>` has an `onFail` that routes to other tests (`goToTest` or `stop: "spec"`), which the <host> host can't do.``

A handler that only restates the default, such as `stop: "test"`, still runs. The inspector keeps
its own breakpoint-driven run control; it already shares `runStep`.

### Consequences

- Good, because routing, guards, and retries have one implementation, and a parity test proves the
  CLI and `runSpec` agree step by step.
- Good, because a widget spec gets the same stepIds as the same spec in the CLI.
- Bad, because `runContext` now reads through a hook object, so following a step's path means
  reading two files.

### Confirmation

- `test/portable-loop-parity.test.js` runs one spec through `runTests` and through `runSpec`. It
  asserts identical tests and steps (results, descriptions, stepIds, `attempts`, `visit`). It covers step
  `if`, retries, `goToStep` loops and jumps, onPass, onFail, onSkip, unknown targets, `unsafe`,
  test `if`, and a loop whose variable changes.
- `test/portable-runSpec.test.js` covers the events and the unsafe config switch.
- `test/core-artifacts/widget/widget-flow.spec.json` drives `test/server/public/widget-flow.html` in
  headless Chrome and Firefox.
- The routing, guard, core, inspect, HTTP, and widget suites pass unchanged.

## Pros and Cons of the Options

### One loop with hooks

- Good, because there's nothing to keep in sync.
- Neutral, because the hook list is long; each hook is a place the CLI did Node-only work.

### Two loops

- Bad, because the copy had already drifted in five ways before it shipped.

### `runContext` in the browser

- Bad, because it imports WebDriver, Appium, and `node:*` throughout.
