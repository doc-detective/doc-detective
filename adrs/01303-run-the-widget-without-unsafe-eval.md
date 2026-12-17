---
status: accepted
date: 2026-12-17
decision-makers: hawkeyexl
---

# Run the widget without `'unsafe-eval'`, and check schemas with one interpreter

## Context and Problem Statement

The `<doc-detective-run>` widget ([ADR 01299](01299-embeddable-web-widget-and-portable-core.md)) runs
only on pages whose Content Security Policy (CSP) allows `'unsafe-eval'`. Many docs sites can't allow
it. On those pages the run stops before any step.

Two parts of the portable core compile code at run time:

1. **Expressions.** [src/core/expressions.ts](../src/core/expressions.ts) rewrites a condition into
   JavaScript and runs it with `new Function`. That covers assertions, `if`, function operators in
   `variables`, and the checks every `httpRequest` makes itself, such as the status code.
   [src/core/routing.ts](../src/core/routing.ts) only calls into it.
2. **Schemas.** `checkSchema` in
   [httpRequest.ts](../src/core/portable/actions/httpRequest.ts) has Ajv compile the OpenAPI schema or
   `response.schema`.

The built bundle has three `new Function` calls: those two, and the probe in
[runSpec.ts](../src/core/portable/runSpec.ts) that shows the error. No other dependency in the bundle
generates code. The spec validators are precompiled, and `jq`, which needs WebAssembly, is stubbed out.

The schema check has a second problem, in every host. It uses Ajv's draft-07 build with
`strictSchema: false`, so it ignores keywords that draft doesn't have. OpenAPI 3.1 schemas are JSON
Schema 2020-12. Running the CLI against small descriptions with a mocked response gave:

| Schema | Response | Today | Correct |
|---|---|---|---|
| 3.1 `dependentRequired: {"card": ["cvc"]}` | `{"card": "4"}` | PASS | FAIL |
| 3.1 `prefixItems: [{"type": "string"}]` | `[5]` | PASS | FAIL |
| 3.1 `unevaluatedProperties: false` after an `allOf` | an extra field | PASS | FAIL |
| 3.1 `dependentSchemas` | breaks the dependent schema | PASS | FAIL |
| 3.1 `contains` with `minContains: 2` | one match | PASS | FAIL |
| 3.1 `$schema` set to the 2020-12 URL | valid | FAIL, "no schema with key or ref" | PASS |
| 3.0 `minimum: 0, exclusiveMinimum: true` | any | FAIL, "must be number" | check it |
| 3.0 `nullable: true` beside `allOf`, with no `type` | any | FAIL, "cannot be used without" | check it |
| Any `multipleOf: 0.01` | `19.99` | FAIL | PASS |

How should the widget evaluate expressions and check schemas without compiling code, and how should
every host check an OpenAPI 3.1 schema?

## Decision Drivers

- A page with a strict policy runs the same spec as CI, with the same verdicts.
- Expression results in the CLI and `inspect` don't change.
- A schema keyword is enforced or reported. It's never ignored silently.
- OpenAPI 3.0 schemas keep working, including `nullable`.
- The runner chunk, 303.4 kB gzipped, doesn't grow much.
- Use what's installed, or something small with a compatible license.

## Considered Options

Expressions, in the widget:

- **E1. A small interpreter of our own** (chosen).
- **E2. `acorn`**, which is already installed, plus a tree walker.
- **E3. `jsep`**, or an evaluator built on it, plus a tree walker.

Expressions, in the CLI and `inspect`:

- **C1. Keep `new Function`, and test the two for parity** (chosen).
- **C2. Share the interpreter.**

Schemas:

- **S1. `@cfworker/json-schema`, an interpreter, in every host** (chosen).
- **S2. `@cfworker/json-schema` in the widget, and Ajv with its 2020-12 build in the CLI.**
- **S3. Another interpreting validator.**
- **S4. Precompile the schemas.**

## Decision Outcome

Chosen: **E1, C1, and S1**. Together they remove every `new Function` from the widget and make its
runner chunk 23 kB smaller, because Ajv leaves it.

A prototype of all three ran in a browser on a page with `script-src 'self'`. On that page,
`new Function` threw `EvalError`. Assertions, true and false `if` conditions, and an OpenAPI 3.1
schema check all gave the right results. The current build stopped with its error on the same page.

### What expressions accept

Doc Detective keeps its text rewriting (`preprocessExpression`) in every host. Only the last step, running the
rewritten text, differs.

| Syntax | Widget | CLI and `inspect` |
|---|---|---|
| Strings with JavaScript escapes, numbers, `true`, `false`, `null`, `undefined`, `NaN`, `Infinity`, arrays, objects | Yes | Yes |
| `==`, `!=`, `<`, `>`, `<=`, `>=`, with JavaScript's loose comparison | Yes | Yes |
| `contains`, `oneOf`, `matches`, `extract()`, `totp()` | Yes | Yes |
| `&&`, <code>&#124;&#124;</code>, `!`, parentheses | Yes | Yes |
| `===`, `!==`, `+`, `-`, `*`, `/`, `%`, `? :` | Yes | Yes |
| A context name and its own fields, such as `outputs.list[0]` or `outputs.list.length` | Yes | Yes |
| `jq()` | No, as today | Yes |
| Any other JavaScript: globals (`Math`, `JSON`, `process`), method calls (`.startsWith()`), `=>`, `new`, `typeof`, `in`, `?.`, `??`, `**`, template strings, regular expression literals outside `matches` | No | Yes, undocumented |

`&&`, `||`, `!`, and parentheses aren't in the expressions reference today. They're needed, because
an Arazzo `simple` criterion reaches the evaluator as written.

The text rewriting doesn't understand a parenthesis or `!` beside the operands of `contains`, `matches`,
or `oneOf`. So `!($$a contains b)` is false in every host, and `($$a matches /b/)` is true in the CLI
whatever `$$a` holds, and false in the widget. A condition with no operator but `&&`, `||`, or `!` is never
evaluated, so it's true in every host whenever its values exist. That's unchanged, and the docs warn about both.

A search of the fixtures, docs, and examples found 207 distinct expressions in `if`, `assertions`,
`variables`, and `{{...}}`. None uses the last row. An author who does use it gets a CLI pass and a
widget failure, with the reason in the console.

### Interface

#### The page's policy

Before:

```http
Content-Security-Policy: script-src 'self' 'unsafe-eval'; connect-src 'self' https://api.example.com
```

After:

```http
Content-Security-Policy: script-src 'self'; connect-src 'self' https://api.example.com
```

| Directive | Needed | Value | Effect |
|---|---|---|---|
| `script-src` | Yes, if the site sends a policy | The folder that hosts the widget | Loads the script and its `chunks/`. `'unsafe-eval'` isn't needed, and has no effect on results. |
| `connect-src` | Yes, if the site sends a policy | The API, the spec, and any OpenAPI descriptions | Unchanged. |

No attribute, flag, config key, spec key, or environment variable is added or changed.

#### Widget embeds, from smallest to largest

Every embed below runs on a page with the policy above.

```html
<!-- 1. One request. The status check is an expression. -->
<doc-detective-run>
  <script type="application/json">
    { "tests": [{ "steps": [{ "httpRequest": "https://api.example.com/health" }] }] }
  </script>
</doc-detective-run>

<!-- 2. A spec with assertions and conditions. -->
<doc-detective-run src="/specs/orders.spec.json"></doc-detective-run>

<!-- 3. Schema checks from an OpenAPI description. -->
<doc-detective-run src="/specs/orders.spec.json" openapi="/openapi.json"></doc-detective-run>

<!-- 4. Everything at once. -->
<doc-detective-run src="/api/orders.arazzo.yaml" workflow="create-order" openapi="/openapi.json"
  title="Create an order" confirm-writes="false"></doc-detective-run>
```

Each shows a row per step and an overall `PASS`, `FAIL`, `WARNING`, or `SKIPPED`. There's no usage
error for a policy anymore. An expression the widget can't run is the new error case, in
[Messages](#messages).

#### The CLI

The commands don't change. A 3.1 check that passed wrongly now fails:

```text
$ doc-detective run --input pay.spec.json
Before: PASS, Returned 200. Response data matched the OpenAPI schema.
After:  FAIL, Returned 200. Response data didn't match the OpenAPI schema. [
          {
            "instancePath": "",
            "schemaPath": "#/dependentRequired",
            "keyword": "dependentRequired",
            "message": "Instance has \"card\" but does not have \"cvc\"."
          }
        ]
```

The exit codes keep their meaning. A run that exits 0 today and has such a step fails, as any run with a
failed step does. No usage error is added.

#### Schema keywords

One set of keywords applies to every schema: OpenAPI 3.0, OpenAPI 3.1, and `response.schema`. No
version or `$schema` switches it. The drafts conflict in few places, and both forms work:

| Keyword | Effect |
|---|---|
| Every validation keyword of draft-07 | As today. |
| `prefixItems`, `dependentRequired`, `dependentSchemas`, `unevaluatedProperties`, `unevaluatedItems`, `minContains`, `maxContains` | Enforced. Ignored today. |
| `items` as an array, with `additionalItems` | Enforced, as today. |
| `exclusiveMinimum` and `exclusiveMaximum` as `true` or `false` | Read as OpenAPI 3.0 defines them. Today the check fails. |
| `nullable: true` with a `type` | Allows `null`, as today, in 3.1 too. An `enum` must still list `null`. |
| `dependencies` | Enforced, as today. A mismatch names it as `dependentRequired` or `dependentSchemas`. |
| `nullable: true` with no `type` | No effect, as OpenAPI 3.0.3 says. Today the check fails. |
| `$schema` | No effect. Today, any URL but draft-07's fails the check. |
| `format` | Every `ajv-formats` format, with its own patterns, as today. |
| `$ref` | Points to any place in the schema, to an `$id`, or to an `$anchor`, as today. |
| `$dynamicRef`, `$recursiveRef` | The check fails and says so. Ignored today. |
| `formatMinimum`, `formatMaximum`, `formatExclusiveMinimum`, `formatExclusiveMaximum` | The check fails and says so. These are Ajv's own keywords, enforced today though no page documents them. |
| `default` | Filled in request bodies before the check, and never in responses, as today. That now includes defaults under `dependentSchemas` and `prefixItems`, and those of the `then` or `else` that the filled body takes. |

#### Messages

Removed:

```text
Couldn't run the spec: this page's Content Security Policy blocks `'unsafe-eval'`, which the checks need. Add `'unsafe-eval'` to the policy's `script-src`.
```

New, only in the widget, when an expression uses something it can't run. `<reason>` is one of:

```text
`<name>` isn't available in the browser host.
the browser host can't read `<token>` in an expression.
the expression uses a name that isn't available in the browser host.
the expression has a <string, number, name, or character> out of place.
the expression ends early.
```

`<name>` is a name or call, such as `Math` or `.startsWith()`. The reason shows only symbols and
JavaScript's own names. Any other text could be part of a substituted value, and a secret.

| Where the expression is | Result | Text |
|---|---|---|
| `assertions` | The assertion is `FAIL`. | Browser console: ``Error: Couldn't evaluate `<condition>`: <reason>`` |
| `if`, on a spec, test, step, or routing entry | The condition is false. | Browser console: the same line. |
| `variables` | The step is `FAIL`. | In the row: ``Couldn't set variable <NAME>: <reason>`` |
| `{{...}}`, except in a condition | The text stays as written. | Browser console: ``Warning: Could not evaluate embedded expression '<text>'; preserving it verbatim: <reason>`` |

`<condition>` is what the author wrote. The widget has no log today, so it drops every evaluation
warning. The browser host gets one that writes errors and warnings to the browser console, with
secrets masked. Two messages that quote substituted values in the CLI don't in the widget:

```text
Couldn't evaluate an expression: <problem>
Couldn't run `extract()`: <problem>
```

`<problem>` comes from the kind of error: "a pattern in it isn't a valid regular expression.", "a value in it
is missing, or isn't the type it needs.", or "it failed while running."

Changed, in every host. A mismatch keeps its sentence. In the list after it, `message` has new wording,
`params` is gone, and `instancePath`, `schemaPath`, and `keyword` stay:

```text
Before: {"instancePath": "/total", "schemaPath": "#/properties/total/type", "keyword": "type", "params": {"type": "number"}, "message": "must be number"}
After:  {"instancePath": "/total", "schemaPath": "#/properties/total/type", "keyword": "type", "message": "Instance type \"string\" is invalid. Expected \"number\"."}
```

`schemaPath` is the place the check reached through any `$ref`s, not the place the `$ref` points to.

A missing body that the schema doesn't accept has one entry, for the keyword that needs a body. Its
`message` is `There's no body, and the schema needs one.`

A schema that isn't valid keeps its sentence. The reason inside it changes:

```text
Before: Couldn't check the response against the OpenAPI schema because the schema isn't valid JSON Schema: data/properties/total/minimum must be number. Fix the response schema in the OpenAPI description.
After:  Couldn't check the response against the OpenAPI schema because the schema isn't valid JSON Schema: `/properties/total/minimum` has a value that isn't allowed there. Fix the response schema in the OpenAPI description.
```

The other two sentences with that reason change the same way:

```text
Couldn't check the response against the response schema because the schema isn't valid JSON Schema: <reason>. Fix `response.schema`.
Couldn't check the request body against the OpenAPI schema, so the request wasn't sent: the schema isn't valid JSON Schema (<reason>). Fix the request schema in the OpenAPI description.
```

There, `<reason>` is one of these two. A URL in `<target>` is redacted.

```text
`<pointer>` has a value that isn't allowed there
`$ref` points to `<target>`, which isn't in the schema
```

New, in every host, for a keyword the checker can't apply, such as `$dynamicRef`:

```text
Couldn't check the response against the OpenAPI schema because it uses `$dynamicRef`, which Doc Detective can't check. Set `openApi.validateAgainstSchema` to `request` or `none`.
Couldn't check the response against the response schema because it uses `$dynamicRef`, which Doc Detective can't check. Remove it from `response.schema`.
Couldn't check the request body against the OpenAPI schema, so the request wasn't sent: it uses `$dynamicRef`, which Doc Detective can't check. Set `openApi.validateAgainstSchema` to `response` or `none`.
```

All of these are step failures, with the usual exit code for a failed run.

#### Programmatic API

The `Host` contract gains one optional member, `compileExpression`. The Node host supplies today's
`new Function` through it. A host without it gets the interpreter, so the portable core has no
code generation. `doc-detective` and `doc-detective-common` export nothing new.

### Is the schema fix breaking?

It can turn a passing CLI test red, with no change to the spec. That happens when a description
already says something the API doesn't do, and Doc Detective claimed to have checked it.

**No. It ships as `fix:`.** The check is documented to enforce the schema, and a
wrong pass is the bug. There's a close precedent: [ADR 01246](01246-inline-response-schema-for-httprequest.md)
started to enforce `format` in OpenAPI schemas, which had the same effect, and shipped in 5.10.0. The
changelog and the docs' troubleshooting section name the new failures and the way out,
`validateAgainstSchema`. Other users see the reverse: the four false failures in the first table pass
or get a real check.

The widget change is `feat:`. The widget is in preview, so its part can't break
([ADR 01302](01302-ship-the-widget-and-inspector-as-previews.md)).

### Consequences

- Good, because a docs site can run the widget without weakening its policy.
- Good, because the CLI and the widget check schemas with the same code, so CI and the page agree.
- Good, because OpenAPI 3.1 keywords are enforced, and valid 3.0 and price schemas stop failing.
- Good, because the runner chunk shrinks from 303.4 kB to 280.8 kB gzipped.
- Good, because text from an API response can't run as code in a reader's page.
- Bad, because undocumented JavaScript in an expression works in the CLI and not in the widget. It works today
  on pages that allow `'unsafe-eval'`.
- Bad, because we own a small expression parser.
- Bad, because the CLI gets a new dependency for a job Ajv did. Ajv stays for Doc Detective's own
  schemas.
- Bad, because the new checker needs an adapter for what Ajv did for us. It fills defaults, finds an
  invalid schema, and handles `nullable` and a request with no body.
- Neutral, because scripts that read `params` or the wording in a mismatch need a change.
- Neutral, because a request variable whose schema allows both text and a number now stays text. Today,
  it becomes a number if some other field in the body has the wrong type. So does one that only a
  `contains` or an `if` asks to be a number.
- Neutral, because an interpreter is slower on large data. Checking 20,000 items took 47 ms, not 4 ms.
  A five-item check took 0.2 ms, not 2.8 ms, because nothing is compiled. A 5.5 MB value in an
  expression took 277 ms, not 48 ms.

### Documentation

Serves Diego, D2 to D4, and Priya, whose runs can turn red.

| Page | Change |
|---|---|
| `test-code/embed-api-widget.mdx` | Remove `'unsafe-eval'` from "Before you begin". In "Limits", say which expression syntax the widget runs, and that the console shows why one failed. |
| `reference/expressions.mdx` | Add `&&`, `\|\|`, `!`, and parentheses. Say that an expression isn't general JavaScript, and that only documented syntax runs in the widget. |
| `docs/actions/httpRequest.mdx` | Say that one set of keywords covers OpenAPI 3.0, 3.1, and `response.schema`, and list the new ones. Keep the format list. |
| `test-code/http-and-api.mdx` | Extend "An OpenAPI schema check fails after an upgrade" beyond `format`. |
| `test-code/generate-tests-from-openapi.mdx` | In "Validate the response", say that 3.0 and 3.1 schemas are both checked. |
| `docs/fern/changelog/` | One entry per release, written when the release is recorded there. Name the 3.1 keywords, the changed error list, and the policy change. |

[ADR 01299](01299-embeddable-web-widget-and-portable-core.md)'s section "The page must allow
`'unsafe-eval'`" gets a note that this ADR replaces it. So does the Ajv point in
[multi-host-runner.md](../docs/design/multi-host-runner.md).

### Fixtures

- **`widget/widget.spec.json`**, test `widget-csp`. It asserts the old error today. Its page,
  [widget-csp.html](../test/server/public/widget-csp.html), keeps `script-src 'self'` and gains a
  script file that records whether `new Function` throws. The fixture asserts that it does, so it can't
  pass on a page that allows code generation. Separate embeds cover:
  - assertions with each operator and function, `&&`, `||`, `!`, and parentheses, all `PASS`;
  - an `if` that's true, one that's false (`SKIPPED`), and one on a routing entry;
  - `variables` with `extract()`, read by a later step;
  - an OpenAPI 3.1 response that matches, and one that breaks `dependentRequired`, where the widget
    shows `FAIL`;
  - a `response.schema` check;
  - an OpenAPI request body with a missing default and a numeric variable;
  - an Arazzo document with a `simple` criterion that uses `&&`;
  - an assertion with `Math.max()`, where the widget shows `FAIL`.
- **`http/openapi-31-schema.spec.json`**, new. Each 3.1 keyword with a matching response, the 2020-12
  `$schema`, 3.0 `nullable` and boolean `exclusiveMinimum`, and `multipleOf: 0.01`. Every test is
  `PASS`. The failing halves are unit tests, since a fixture can't expect `FAIL`.
- The other `widget/`, `http/`, and `guards/` fixtures pass unchanged.

Both groups are already in a bundle in `fixtures.yml`.

### Confirmation

Unit tests, each written to fail first:

- **`test/expressions-parity.test.js`**, new. It runs each expression from the fixtures, the
  widget pages they load, and the docs through both evaluators, with a range of values. It adds a seeded set of
  generated expressions over the whole syntax table. The results must be equal. It also checks each
  item in the table's last row for its message in the widget, and its unchanged result in the CLI.
- **`test/expressions-unit.test.js`** and the routing and guard suites pass unchanged on the CLI's
  evaluator.
- **`test/schema-check.test.js`**, new. Each row of the first table, each keyword in the keyword
  table, and each message. It also covers `$ref` to names that need escaping, recursive schemas, two
  `example` objects with the same `id`, a missing body, and defaults. A seeded comparison with Ajv's draft-07 and 2020-12
  builds lists the known differences by name, so a new one fails.
- **`test/openapi-coverage.test.js`** and **`test/httprequest-coverage.test.js`**: the failing half of
  each 3.1 keyword through a real step, and type conversion of request variables.
- **`test/portable-runSpec.test.js`**: the test that expects the policy error now expects the run to
  finish with `Function` blocked.
- **`test/widget-bundle.test.js`**: no `new Function`, `Function(`, or `eval(` in any file of
  `dist/widget`. **`test/portable-browser-bundle.test.js`** checks the same for the portable core.
- **`test/widget-browser-host.test.js`**: the console log, its levels, and masking.

### How to split the work

Two stacked pull requests:

1. **`fix(httpRequest): check OpenAPI 3.1 schema keywords`.** `checkSchema` moves to a file of its own
   in `src/core/portable/`, backed by the new validator. Schema tests, the `http/` fixture, and the
   schema docs. The widget still needs `'unsafe-eval'` after this one.
2. **`feat(widget): run on pages that block unsafe-eval`.** The interpreter, `compileExpression`, the
   console log, removing the probe, the bundle check, the CSP fixture, and the widget and expressions
   docs.

The first one touches `httpRequest.ts`, which separate OpenAPI and variable fixes also touch. Moving
`checkSchema` out keeps the overlap to its call sites.

## Pros and Cons of the Options

All sizes are gzipped changes to the 303.4 kB runner chunk, from real builds of the widget with a
working prototype swapped in. Versions and licenses are from npm on 2026-12-17.

### Expressions in the widget

Each prototype ran 2,575 cases built from expressions in the repo and 30,000 generated ones, against
`new Function`.

| Option | Size | License | Maintenance | Differences |
|---|---|---|---|---|
| **E1. Our own** | +1.3 kB | Ours | Ours, 46 dense lines in the prototype | 0 |
| E2. `acorn` 8.19 and a walker | +35.1 kB | MIT | Active | 0 |
| E3. `jsep` 1.6 and a walker | +4.1 kB | MIT | Active, released 2026-10 | 3,112 generated cases |
| `jse-eval` 1.5 (on `jsep`) | +6.0 kB | MIT | Last released in 2022 | Not compared |
| `subscript` 10.8 | +6.1 kB | ISC | Active | Not compared |
| `eval-estree-expression` 4.0 (on `acorn`) | +40.3 kB | MIT | Active, has its own `new Function` calls | Not compared |

- E1 is good, because it accepts exactly the table above, and can name what it refuses.
- E2 is good, because it parses exactly as JavaScript does and is installed. It's bad, because it's 27
  times the size for the same results, and still needs a walker.
- E3 is bad, because it reads `" "` as `u2028` and rejects `0x1F`. The evaluator writes
  ` ` itself when a value contains that character, so this is reachable.

### Expressions in the CLI and `inspect`

- C1 is good, because no CLI result can change.
- C1 is bad, because there are two evaluators. The parity test covers what the docs describe.
- C2 is good, because there's one evaluator.
- C2 is bad, because it breaks `Math.max(...)`, `.startsWith()`, `process.platform`, and anything else
  in the table's last row. These work in the CLI today. It could be reconsidered for a major version.

### Schemas

| Option | Size | License | Notes |
|---|---|---|---|
| Ajv today, with `ajv-formats` | 0 | MIT | Compiles code. It accounts for 34.1 kB. |
| **S1. `@cfworker/json-schema` 4.1.8**, with our adapter | -26.5 kB | MIT | No dependencies. Six releases since 2026-10-30, after a gap from January 2025. The MCP TypeScript SDK lists it as an optional peer. |
| `jsonschema` 1.5 | -26.5 kB, with no adapter | MIT | Last released in January 2025. |
| `@hyperjump/json-schema` 1.18 | -16.9 kB, with no adapter | MIT | Active. Seven dependencies, an asynchronous registry, and Node imports to stub. |
| `json-schema-library` 11.6 | -0.4 kB, with no adapter | MIT | Active. 3.2 MB installed. |
| Ajv's draft-07 and 2020-12 builds together | +2.8 kB | MIT | Fixes 3.1, not the policy. |

The S1 prototype was compared with Ajv on generated schemas and data:

| Compared with | Checks | Different on `multipleOf` | Different otherwise | Ajv crashed |
|---|---|---|---|---|
| Ajv draft-07, today's settings | 120,000 | 82 | 0 | 0 |
| Ajv 2020-12 | 240,000 | 181 | 12 | 7 |

On `multipleOf`, Ajv is wrong. For example, it says `0.3` isn't a multiple of `0.1`. Of the other 12,
11 mix `unevaluatedItems` with another keyword, and one puts `prefixItems` beside `contains`. In the
three checked by hand, Ajv was wrong. Its crashes are type errors in the code it generates for nested
`unevaluated` keywords. One more difference is known: Ajv accepts `{}` for `required: ["toString"]`,
because it counts inherited names.

The library has flaws of its own, which the adapter corrects. It counts what a parent schema evaluated
toward a subschema's `unevaluatedProperties`. It reads names in a `dependencies` map as keywords. It can't
follow a `$ref` to a place no keyword reaches, such as `#/components/schemas/Pet`. It also runs out of
stack on an `anyOf` branch with more than about 100,000 errors.

- **S1** is good, because every host gives the same verdict, and the adapter has to exist for the
  widget anyway.
- **S1** is bad, because it changes the CLI's error wording and adds a dependency.
- **S2** is good, because the CLI changes only where 3.1 keywords apply, and its error wording stays.
- **S2** is bad, because CI and the page can disagree, starting with prices and `multipleOf`. It also
  keeps today's false failures in the CLI unless the adapter's conversions run there too.
- **S3** is bad, because the alternatives are larger, or less maintained.
- **S4** can't cover this. A description loads from a URL at run time, and a `response.schema` is in the
  spec. Precompiling would give site owners a build step and stale checks. Doc Detective's own schemas
  are fixed, and they're already precompiled
  ([ADR 01138](01138-precompile-validators-with-ajv-standalone.md)).
