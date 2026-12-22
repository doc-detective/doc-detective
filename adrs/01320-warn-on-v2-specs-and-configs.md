---
status: accepted
date: 2026-12-20
decision-makers: hawkeyexl
---

# Warn when a spec or config uses a v2 shape

## Context and Problem Statement

`validate()` in `doc-detective-common` still accepts the v2 shapes: `config_v2`, `spec_v2`,
`test_v2`, `context_v2`, `openApi_v2`, and the action-keyed v2 steps (`goTo_v2`, `runShell_v2`, and
the rest). When an object fails its v3 schema but matches a v2 one, `validate()` upgrades it to v3
without a word. Only the LSP warns, so a CLI or CI user never learns that the shape is old.

The v5 rollout plan keeps v2 specs in 5.0, because removing them gains little and breaks authors.
Issue #887 plans to remove them in 6.0. Removing a shape that never warned would break specs without
notice. How should 5.x tell users before that?

## Decision Drivers

- Users learn about a removal before the major that makes it.
- Deprecations behave the same way: once per run, on stderr, through the log level
  (CLAUDE.md, "Plans and interfaces", rule 5).
- v2 input keeps working in 5.x exactly as it does today.
- `doc-detective-common` stays browser-safe, and the LSP and the widget, which call `validate()`
  too, print nothing.

## Considered Options

- **A. `validate()` reports the upgrade, and the runner warns.** `ValidateResult` gains
  `upgradedFrom`, the v2 schema key it upgraded from. Common exports the message for each key. The
  runner and the CLI warn once per run for each key, through `log()`.
- **B. `validate()` warns itself,** with `console.warn`, as `renameAliases` does for step aliases.
- **C. Remove v2 support with no warning in 6.0.**

## Decision Outcome

Chosen option: **A**.

`validate()` sets `upgradedFrom` on its result when it upgraded the object from a v2 schema. It's
the matched key, such as `spec_v2` or `goTo_v2`, and it's absent for v3 input and for input no v2 schema matches.
`v2DeprecationWarning(upgradedFrom)` in common returns the message for that key. Wherever the runner
validates an authored config or spec file, it passes that message to the runner's `warnOnce`. Common's
`detectTests` reports the inline tests and steps it upgrades through a new `onUpgrade` callback,
beside `onInvalid`, and the runner warns for those too. `warnOnce` is the same once-per-process queue the deprecated environment variables use. So
each message prints once per run, at the configured log level. `--quiet` and `logLevel` hide it.

The messages, each printed as `Warning: <message>`:

| Upgraded from | Message |
|---|---|
| `config_v2` | ``The v2 config format is deprecated. Use the v3 format: top-level `input` instead of `runTests.input`, and `loadVariables` instead of `envVariables`.`` |
| `spec_v2` | ``The v2 spec format is deprecated. Use the v3 format: `specId` and `testId` instead of `id`, and the action name as each step's key, such as `{"goTo": …}`.`` |
| `test_v2` | ``The v2 test format is deprecated. Use the v3 format: `testId` instead of `id`, and the action name as each step's key, such as `{"goTo": …}`.`` |
| `context_v2` | ``The v2 context format is deprecated. Use the v3 format: `browsers` instead of `app`.`` |
| `openApi_v2` | ``The v2 `openApi` format is deprecated. Use the v3 format: `headers` instead of `requestHeaders`.`` |
| `<action>_v2` | ``The v2 step form `{"action": "<action>"}` is deprecated. Use the v3 form, with the action name as the key: `{"<v3 action>": …}`.`` |

The v3 action names are the ones the upgrade writes: `typeKeys` becomes `type`, `saveScreenshot`
becomes `screenshot`, `startRecording` becomes `record`, `stopRecording` becomes `stopRecord`, and
`setVariables` becomes `loadVariables`. The others keep their names.

A run warns once for each key, not once for each file. Rule 5's "once per run" keeps a large v2
suite from flooding stderr. The message doesn't name a file for the same reason. The LSP keeps its
per-step diagnostic, and the step message uses the same words: the action name is the key.

6.0 removes the v2 schemas and the upgrade (#887).

### Consequences

- Good: users see the removal coming and know which v3 form to use.
- Good: common stays pure. The LSP and the widget get `upgradedFrom` and print nothing.
- Neutral: a v2 spec file prints the spec message and a step message for each v2 action it uses.
  The runner checks a spec's steps on their own too. Each message still prints once per run.
- Neutral: a v2 test pulled in through `includeSteps` prints only the spec message. It's validated
  as a spec, which upgrades its steps in the same pass.
- Neutral: a JS API caller that calls `runTests()` twice sees each message only the first time, as
  with the environment-variable deprecations.

### Confirmation

`src/common/test/validate.test.js` covers `upgradedFrom` and every message, and
`src/common/test/detectTests.test.js` covers `onUpgrade`. `test/v2-deprecation.test.js`
runs the real CLI on a v2 spec, a v2 config, a v2 inline step, and v3 input. It checks that each
warning prints once and names the v3 form, and that v2 input still runs. It also covers a v2 test
pulled in through `includeSteps`, and JS API `setConfig` calls at their own log level. A call at `silent` after one at `info`
stays quiet. A call at `info` after one at `silent` warns. The `guards/v2-shapes.spec.json`
fixture runs a v2 spec end to end and passes.

## Pros and Cons of the Options

### A. `validate()` reports the upgrade, and the runner warns

- Good: matches the rule 5 contract, and goes through the log level.
- Good: the browser and LSP callers stay silent.
- Bad: each runner call site that validates authored input has to pass the result on.

### B. `validate()` warns itself

- Good: one place, so no call site can miss it.
- Bad: `console.warn` ignores `--quiet` and `logLevel`, and the LSP and the widget would print it.

### C. Remove v2 support with no warning in 6.0

- Bad: v2 specs fail validation in 6.0 with no earlier notice.
