---
status: accepted
date: 2026-12-20
decision-makers: doc-detective maintainers
---

# Deprecate two environment overrides, and read the internal API file setting everywhere

## Context and Problem Statement

Two environment variables override built-in defaults that users have no reason to change:

- `DOC_DETECTIVE_PTY_PROBE_TIMEOUT_MS` changes the 15-second budget of the Windows pseudo-terminal
  allocation probe ([ADR 01024](01024-watchdog-conpty-allocation-behind-worker-timeout.md)).
- `DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH` points iOS sessions at a WebDriverAgent build the user manages,
  in place of the managed build ([ADR 01059](01059-managed-webdriveragent-prebuild.md)).

Both appeared in the docs, so removing them outright could break someone who set them.

Separately, the internal pre-resolved-tests setting can come from `DOC_DETECTIVE_API` or from a file named
by `DOC_DETECTIVE_API_FILE`. The CLI read both forms. Two other readers checked only `DOC_DETECTIVE_API`:
the runner's decision about whether a run dispatches remotely (`src/core/index.ts`), and the `debug`
command's config provenance (`src/debug/provenance.ts`). With the file form, a run that loaded pre-resolved
tests could still try to dispatch, and `debug` reported the setting as not set.

## Decision Drivers

- Nothing a user set may stop working within the major.
- A user who sets a variable that's going away hears about it once, at the configured log level.
- Every reader of one setting agrees on whether it's set.
- The API variables are internal. They aren't documented.

## Considered Options

1. Deprecate the two overrides: they keep working, warn once when set, and go in the next major.
   Gate every reader of the API setting on one shared predicate.
2. Remove the two overrides now, with their defaults built in.
3. Leave both variables as they are, and fix only the two API readers.

## Decision Outcome

Chosen option: **1**.

- `checkDeprecatedEnv()` in `src/envFlag.ts` lists the two variables. Core `setConfig` calls it after it
  wires the environment-warning sink, so the CLI and JS API callers both see it. A variable set to a
  non-blank value warns once per process through `warnOnce`. The warning prints through `log()` at
  the configured level:
  ``Warning: `NAME` is deprecated. Unset it to use the default.``
  Behavior doesn't change: both variables work exactly as before.
- `apiEnvSet()` in `src/envFlag.ts` is true when `DOC_DETECTIVE_API` or `DOC_DETECTIVE_API_FILE` is
  non-blank. The CLI's reader, the runner's dispatch gate, and the `debug` provenance all use it.
  The dispatch gate asks for more with the file form: the run stays local only when its plan was
  handed in. A file setting with no plan, such as one loaded mid-run, doesn't stop an API-keyed run
  from dispatching. The value form alone still keeps a run local, as before.
- A run whose tests came pre-resolved sends its results back once it finishes. If that upload is
  rejected, the CLI logs the error and exits `2`, whatever the tests did. The exit code used to
  follow the tests alone, so a run could pass with its results lost. `exitOnFail: false` doesn't
  relax this, because the upload isn't a test result. The CLI doesn't retry the upload.
- The current docs drop all four variables. Published changelogs, ADRs, and design notes keep them as
  history. The `debug` provenance
  shows the API setting's line only when it's applied.

### Consequences

- Good: both overrides keep working, and anyone using them gets a major's notice.
- Good: a run whose plan came from the file form no longer tries to dispatch.
- Good: a green exit code means the results arrived.
- Bad: a brief outage at upload time fails a run whose tests passed. Rerunning it sends new results.
- Bad: the two overrides stay in the code until the next major.

### Confirmation

- `test/env-flag.test.js`: each variable warns once when set, nothing warns when they're unset or blank,
  core `setConfig` prints the warning, and `apiEnvSet` reads both forms.
- `test/debug.test.js`: provenance counts the file form as applied.
- `test/available-apps-lazy.test.js`: with the file form and an API key set, a handed-in plan runs
  locally, and a run with no plan still dispatches.
- `test/resolvedTests.test.js`: the real CLI exits `0` when the upload is accepted, and `2` when it's
  rejected though every test passed.
- The existing iOS and pty-watchdog tests still pass unchanged, so behavior holds.

## Pros and Cons of the Options

### 1. Deprecate, then remove in the next major

- Good: no breaking change inside the major.
- Bad: the code that reads the variables stays until the next major.

### 2. Remove now

- Good: less code right away.
- Bad: breaks anyone who followed the docs and set them.

### 3. Leave them

- Good: no change.
- Bad: keeps knobs nobody should need, with no path to removing them.
