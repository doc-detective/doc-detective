# Design: Inline cleanup steps

Status: **proposed** (2026-12-07).

## Problem

A test that creates data has to undo it, however the test ends. Today the only way to guarantee that is
a test's `after` field, which names a separate spec file:

```json
{ "testId": "create-invoice", "after": "cleanup/delete-invoice.spec.json", "steps": [ ... ] }
```

The guarantee already works. Detection appends the file's steps and tags them with the internal
`_fromAfter` marker (`src/core/detectTests.ts`). The runner always runs a tagged step: after a failed
step, after a routing `stop`, and without skipping later cleanup steps when one fails
(`src/core/tests.ts`, the `_fromAfter` exceptions). There are three exceptions:

- The browser is stuck on a navigation the step would queue behind (ADR 01252).
- A `goToStep` loop hits the visit limit. The runner breaks out of the loop before it reaches the
  cleanup steps.
- The step is unsafe and unsafe steps aren't allowed. That check comes before the `_fromAfter` one.

This proposal keeps all three. Inline steps get the same guarantee as the file's, no more.

What hurts is the separate file. The cleanup lives away from the procedure it undoes, and a one-step cleanup
needs its own spec. Only the first test's `steps` in that file are used, which surprises people.

## Proposal

Let `after` (and `before`, for symmetry) take an array of steps as well as a path:

```json
{
  "testId": "create-invoice",
  "steps": [
    { "stepId": "create", "httpRequest": { "url": "$API/invoices", "method": "post", "request": { "body": { "name": "DT-$RUN_ID" } } },
      "variables": { "INVOICE_ID": "$$response.body.id" } },
    { "goTo": "$APP/invoices/$INVOICE_ID" },
    { "find": "DT-$RUN_ID" }
  ],
  "after": [
    { "if": "$$steps.create.outputs.response.statusCode == 201",
      "httpRequest": { "url": "$API/invoices/$INVOICE_ID", "method": "delete" } }
  ]
}
```

Detection treats an inline array like the file's steps. An `after` array is appended, and each step is
tagged `_fromAfter`. A `before` array is prepended, and each step is tagged `_fromBefore`. The runner
doesn't change.

### Why extend `after` instead of adding `finally`

| | Extend `after` | New `finally` field |
|---|---|---|
| New keyword to learn | None | One, beside `after`, which already means "runs however the test ends" |
| Both forms on one test | Impossible: `after` is one or the other | Needs an order rule (`finally` before or after the file's steps?) |
| Runner changes | None | None |
| Schema | `after: string \| step[]` | New field, plus deprecation questions for `after` |
| Discoverability | Name says "after", not "always" | Name says "always" |

Recommendation: extend `after`, and make "runs however the test ends" the first sentence of its
description and docs. If the guarantee needs a louder name, `finally` can be added later as an alias.
Adding a second field now buys a naming win at the cost of an ordering rule.

### Semantics to pin down in the ADR

1. **When it runs.** After the test's last main step, whatever the outcome: PASS, FAIL, WARNING, or a
   routing `stop` or `goToTest`. A test whose own `if` is false is SKIPPED as a whole, so there's
   nothing to undo and cleanup doesn't run.
2. **Guarded cleanup.** Cleanup steps honor their own `if`, and can read main steps through
   `$$steps.<stepId>.outputs`. That gives "delete only what this test created". Once `if` substitutes
   variables (PR #1162), they can also read `$NAME` variables.
3. **Results.** A failing cleanup step fails the test, as today. Every cleanup step still runs, apart
   from the three exceptions under Problem.
4. **Context retries.** A retried context reruns the whole test, cleanup included, so each attempt
   cleans up after itself. The file form already does this, and inline steps inherit it, so it needs
   no new test.
5. **Validation.** Inline steps validate against `step_v3` like any step. The `_fromAfter` marker
   stays non-enumerable, so it never reaches hashing, step IDs, or the report.
6. **Inline tests in docs.** A test declared in a Markdown comment can carry `after` steps in its JSON,
   with no new markup.
7. **`before` has no guarantee.** Inline `before` steps are prepended as ordinary steps. The
   `_fromBefore` tag only tracks where a step came from. If a `before` step fails, the test fails and
   the main steps don't run, as with the file form.

### Out of scope

- **Spec-level or run-level inline cleanup.** `afterAll` already covers run-level cleanup. Add a spec
  form only when someone needs it.
- **Cleanup when the process is killed.** On SIGINT and SIGTERM the runner kills child processes and
  exits. Running any pending cleanup steps first is a possible follow-up. SIGKILL and a reclaimed CI
  runner can't run anything, so a leftover sweep in `afterAll` stays the backstop.

## Work

1. ADR: inline `before` and `after` steps.
2. Schema (`test_v3`): `before` and `after` become `string | step_v3[]` (`minItems: 1`). Run
   `npm run build:common`, and add positive and negative cases to `src/common/test/validate.test.js`.
   Rewrite the fields' descriptions for both forms. Today's text says only the first test's `steps`
   are used, which is true of the file form alone.
3. Detection: in `detectTests.ts`, accept an array where it reads the file. One branch each for
   `before` and `after`, and the tagging code is shared. Two more places assume a path:
   - Spec qualification checks that the `before` and `after` files exist. Skip that check for an array.
   - `resolvePaths` in `files.ts` treats only `steps` items as steps. Inline `before` and `after`
     items need the same step-aware handling, so a `saveState` path still resolves against
     `outputDir`, not the spec file.
4. Unit tests: detection appends and tags inline steps, and a forged `_fromAfter` in authored steps is
   still scrubbed.
5. Fixtures, in `test/core-artifacts/routing/` or a new `cleanup/` group added to the general bundle
   in `scripts/select-fixture-bundles.cjs`,
   one test per permutation:
   - Inline `after` on a passing test runs.
   - Inline `after` after a routing `stop: "test"` runs.
   - Inline `after` after a routing `goToTest` runs.
   - A guarded cleanup step (`if` on `$$steps.<id>`) skips when the main step didn't create anything.
   - A test with a false `if` runs no cleanup.
   - Inline `before` runs first.
   - The file form still works.

   Two permutations fail the test by design, so they can't be fixtures, which must PASS or SKIP.
   `onFail: [{ "continue": true }]` doesn't help, because it runs the next step but the test still
   fails. Assert these in mocha by checking each step's status. Use `test/core-ordering.test.js`,
   which already holds the file form's cleanup assertions, rather than `test/core-core.test.js`:
   - Inline `after` runs after a failing step.
   - A failing cleanup step doesn't skip the next cleanup step.
6. Docs: the `test` schema reference for both forms, plus a journey section on cleaning up test data,
   with the guarded-delete pattern and the `afterAll` leftover sweep. Persona Diego, D2, with a
   pointer from W2.

Size: small. The guarantee exists, so this is a schema field, two branches in detection, fixtures, and
docs.
