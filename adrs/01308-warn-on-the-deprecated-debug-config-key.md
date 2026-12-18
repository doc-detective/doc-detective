---
status: accepted
date: 2026-12-18
decision-makers: hawkeyexl
---

# Warn on the deprecated `debug` config key

## Context and Problem Statement

The `debug` config key was reserved for an interactive step-through debugger that was never
built. [ADR 00170](00170-debug-subcommand-diagnostic-dump.md) deprecated it, and it has been
ignored since. The schema still accepts it, so existing configs validate, but nothing tells a
user that the key does nothing. Stepping through a test now lives in `doc-detective inspect`
([ADR 01284](01284-inspect-opens-and-continues-existing-tests.md)).

Issue #888 plans to remove the key in 6.0. Removing a key that never warned would break configs
without notice. How should 5.x tell users before that?

## Decision Drivers

- Users learn about a removal before the major that makes it.
- Deprecations behave the same way: once per run, on stderr, through the log level
  (CLAUDE.md, "Plans and interfaces", rule 5).
- A config that sets `debug` keeps working in 5.x.

## Considered Options

- **A. Warn once and drop the key.** `renameDeprecatedConfigKeys` drops `debug` from each config
  source and warns once, like the `beforeAny` rename.
- **B. Remove it with no warning in 6.0.**
- **C. Make it a validation error now.**

## Decision Outcome

Chosen option: **A**.

When any config source sets `debug` to `true`, `false`, or `"stepThrough"`, Doc Detective prints once per run
on stderr:

```text
Warning: `debug` is deprecated and does nothing. Remove it.
```

Validation coerces `"true"`, `"false"`, `1`, and `0` to booleans, so those count too. A `null` value counts
as absent and doesn't warn. Any other value stays in the config, so validation still rejects it as before.
Every source is checked before the merge: the user config, the config file, `DOC_DETECTIVE`,
`DOC_DETECTIVE_CONFIG`, and a config passed to the JS API's `runTests`. Tests passed to `runTests`
pre-resolved are the exception, because that path skips `setConfig`. The key is removed from the
config, so the runner's own `setConfig` doesn't warn a second time. The warning goes through `log()`,
so `--quiet` and `logLevel` hide it. A v2 config file migrates to v3 from a copy without the key, so the
CLI carries `debug` over to the migrated config, and it warns the same way.

`renameDeprecatedConfigKeys` now calls its callback once per deprecated key, and callers print every
message instead of only the last one. A config that sets both `beforeAny` and `debug` gets both
warnings.

The schema keeps `debug` with `"deprecated": true`, and its description says that setting it prints
a warning. 6.0 removes the key (#888).

### Consequences

- Good: users see the removal coming and know what to do.
- Good: one code path handles every deprecated config key.
- Neutral: a config that sets `debug: false` warns too. The key does nothing whatever its value.

### Confirmation

Unit tests in `test/config-coverage.test.js` cover each value shape, `null`, several sources, and
the runner's `setConfig`. `test/cli-output-units.test.js` checks that the CLI prints the warning once,
beside the `beforeAny` warning.

## Pros and Cons of the Options

### A. Warn once and drop the key

- Good: matches the rule 5 contract for deprecations.
- Good: no change for users who don't set `debug`.

### B. Remove it with no warning in 6.0

- Bad: configs that set `debug` fail validation in 6.0 with no earlier notice.

### C. Make it a validation error now

- Bad: breaks working 5.x configs within the major.
