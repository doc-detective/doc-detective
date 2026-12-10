---
status: accepted
date: 2026-12-08
decision-makers: hawkeyexl
---

# Include another test's steps with `includeSteps`

Closes the last part of [#958](https://github.com/doc-detective/doc-detective/issues/958): reusable steps, asked for
in [#213](https://github.com/doc-detective/doc-detective/issues/213). Builds on
[ADR 01240](01240-matrix-on-runon-contexts.md), whose `$$matrix` substitution it reuses, and on
[ADR 01261](01261-inline-before-and-after-steps.md).

## Context and Problem Statement

Docs teams repeat the same steps, such as signing in or dismissing a banner, across specs, and the copies drift.
What exists today covers parts of that:

| Existing | What it does | What it can't do |
|---|---|---|
| `before` / `after` | Adds steps, from a file's first test or inline, to the start or end of a test. `after` always runs. | Put steps mid-test, use more than one file, pick a test, take values |
| `beforeAll` / `afterAll` | Runs whole specs once per run | Share the test's browser |
| `saveState` / `loadState` | Skips a repeated sign-in by reusing its cookies | Reuse any steps |
| `variables`, `loadVariables`, `$VAR` | Shares values, through `process.env` for the whole run | Reuse steps. Concurrent tests overwrite each other's values |
| `goToStep`, `goToTest` | Jumps within one test or spec | Reach another file, or return |
| Documentation includes (ADR 01212) | Finds tests in snippets a page includes | Anything in a spec file |

How can a test reuse another test's steps, at any position, with different values each time?

## Decision Drivers

- Included steps behave exactly like steps typed in their place.
- A mistake fails before anything runs.
- A failed step points to the file to fix.
- No new runtime machinery.
- No confusion with documentation includes, which ADR 01212 calls "includes".

## Considered Options

- **A. An `includeSteps` step, expanded into ordinary steps while tests are detected.**
- **B. A step that runs a nested test at run time.**
- **C. JSON `$ref` in specs.**
- **D. Let `before` and `after` take lists of files.**

## Decision Outcome

Chosen option: **A**.

### The step

`includeSteps` is a string, the `path`, or an object:

| Key | Type | Required | Default | Effect |
|---|---|---|---|---|
| `path` | string | yes | | A spec file ending in `.json`, `.yaml`, or `.yml`. Resolves like every other spec path: against the file that names it, or the working directory with `relativePathBase: "cwd"`. No URL. |
| `testId` | string | when the file has more than one test | the only test | The test to take steps from. |
| `with` | object of string, number, or boolean values | when the steps use `$$with` | `{}` | Values for `$$with.<key>` in the included steps. Keys match `^[A-Za-z0-9_]+$`. |

The step may also set `if`, which is checked before each included step along with that step's own `if`; `unsafe: true`,
which marks every included step unsafe; and `description`. It can't set `stepId`, `variables`, `assertions`, or any
routing handler: there's no single result to attach them to. The schema rejects them.

The name isn't `include`. "Include" already means documentation includes: `resolveIncludes`,
`fileTypes[].includeStatements`, and the Includes page. `includeSteps` says what it does and reads like `loadState` and
`runShell`. `with`, not `params`, holds the values: `params` already means URL query parameters on `goTo` and
`checkLink`.

### Expansion

Detection replaces each `includeSteps` step with the steps of the test it names, after `before` and `after` merge:

- Only the test's `steps` come along. Its `runOn`, `if`, `before`, `after`, routing, `openApi`, and `publicVariables`
  don't. The including test's apply.
- Paths inside the included file resolve against that file.
- `$$with.<key>` uses `$$matrix`'s rules: a whole-string reference keeps its value's type, and one inside longer text is
  inserted as text. It reaches only the steps directly included, so a nested include forwards a value with
  `with: { user: $$with.user }`. A value can hold `$VAR`, which resolves and is masked at run time, or `$$matrix.<key>`.
  Substitution happens on that copy of the steps, never in `process.env`.
- A variable an included step sets is visible to later steps, as if the step were typed there.
- An included `stepId` already taken in the test gets the suffix generated IDs use, such as `submit-2`, on every step of
  that copy that has it. `goToStep` and `$$steps.<stepId>` inside that copy follow the new ID. The including test's own IDs never change.
- Included steps can include more. A chain that reaches a test it's already in is an error that names the chain. A
  chain can't repeat a test, so it always ends, and there's no depth limit.
- In an `after` file or an inline `after`, the included steps are cleanup steps too. A `path` in a `before` or `after`
  file resolves against the test's own spec, like that file's other paths.
- An included test without `$$with` also runs on its own when it's in `input`. A test that uses `$$with` can't run
  without values, so it runs only where it's included. If nothing in the run includes it, its spec is invalid.
- A test's generated ID comes from the spec as written, so editing a shared file doesn't change it.

Contexts resolve after expansion, so `$$matrix` works in included steps and in `with`, and an included browser step
makes its test need a browser. Each included step keeps its own `unsafe`, checked before it runs.

No URLs: a remote file could add shell commands to a run, and detection would need the network. ADR 01241 refuses URLs
for `matrix` files for the same reasons. A documentation page isn't a source either. Its tests can be copied into a
spec, which then serves both.

### Results

Included steps appear in results as ordinary steps, in order. The `includeSteps` step doesn't. An included step
from another file names that file in `location.file`, which ADR 01212 added, so the report schema doesn't change. One
from the same file has no `location.file`, like any other step there.
`validate` reports include errors, and `audit` credits an inline `includeSteps` statement to where it's written. The
LSP checks the step's shape from the schema, and doesn't read the file it names.

### Messages

Each makes its spec invalid, so a run exits `2` and `validate` exits `1`. With `exitOnFail: false`, a run skips the spec
with a warning. A problem in a nested include ends with `` (included by `<file>`) ``.

- ``tests[<i>]: Couldn't read <absolute path>: the file doesn't exist.``
- ``tests[<i>]: Couldn't read <absolute path>: it isn't valid YAML (<cause>).``
- ``tests[<i>]: Couldn't include steps from `<absolute path>`: it isn't a valid spec. <schema errors>``
- ``tests[<i>]: Couldn't include steps from `<absolute path>`: it has 2 tests. Set `testId` to `sign-in` or `sign-out`.``
- ``tests[<i>]: Couldn't include steps from `<absolute path>`: no test has the `testId` `sign-inn`.``
- ``tests[<i>]: Couldn't include steps from `<absolute path>`: it includes itself (`a.spec.yaml#one` → `b.spec.yaml#two` → `a.spec.yaml#one`).``
- ``tests[<i>]: Couldn't include steps from `<absolute path>`: `$$with.user` has no value. Add `user` to `with`.``
- ``tests[<i>]: Couldn't include steps from `<absolute path>`: `with` key `usr` isn't used.``
- ``tests[<i>]: Couldn't include steps: a step can only have one action, but this one sets `includeSteps` and `wait`.``
- With several keys, one message names them all:
  ``… `$$with.user` and `$$with.pass` have no value. Add `user` and `pass` to `with`. `with` keys `usr` and `pas` aren't used.``
- ``tests[<i>]: Couldn't include steps from `<absolute path>`: with these `with` values, <schema errors>``
- ``tests[<i>]: `$$with.user` has no value. Only steps that `includeSteps` adds can use `$$with`.``

The last one comes from a run, not `validate`, because it depends on what else the run includes.

### Consequences

- Good, because a shared procedure lives in one file, with values per use.
- Good, because routing, `unsafe`, matrix, reports, run comparison, and the runner need no change.
- Bad, because a group of included steps can't be retried or routed as one.
- Bad, because `path` can't vary by matrix combination: files load before contexts exist.
- Neutral, because a shared test without `$$with` that sits in `input` also runs on its own.
- Neutral, because a file in `input` is checked as written. There, a `$$with` reference in a field with a fixed
  format, such as `wait`'s number, makes the file invalid. Included files are checked after their values are filled,
  so such a file works when it's kept out of `input`.
- Neutral, because the keys an `includeSteps` step forbids, such as `stepId`, sit in a step-level `if`/`then` on
  `includeSteps`, not in its action branch. They apply only to a step with `includeSteps`, and a second action
  beside `includeSteps` still fails the one-action rule.

### Confirmation

- `src/common/test/validate.test.js`: the step's forms, and each key it rejects.
- `src/common/test/matrix.test.js`: `$$with` substitution beside `$$matrix`.
- `test/include-steps.test.js`: expansion, paths, `with`, step IDs, nesting, cycles, `after`, inline statements,
  `audit`, and every message.
- `test/core-artifacts/include-steps/`: every form through the real runner, and the errors through
  `dry-run-detect.cjs`.

## Pros and Cons of the Options

### A. Expand while detecting

- Good, because included steps are ordinary steps everywhere after detection.
- Bad, because there's no group to retry or route.

### B. Run a nested test at run time

- Good, because a group could retry or route as one.
- Bad, because it needs a nested report shape, a cursor stack in the step loop, and browser detection that looks ahead.

### C. JSON `$ref` in specs

- Good, because it could reuse any part of a spec.
- Bad, because it has no values, no step ID handling, and poor errors.

### D. Lists of files in `before` and `after`

- Good, because there's no new key.
- Bad, because steps still can't go mid-test.
