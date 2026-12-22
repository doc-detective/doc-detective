---
status: accepted
date: 2026-12-22
decision-makers: hawkeyexl
---

# Resolve expressions in every step field

## Context and Problem Statement

[ADR 00104](00104-expressions-runtime.md) says a step can use `{{…}}` inside its fields. That never
shipped. `finishStep` resolves expressions only in `variables`, after the action. In any other field,
such as a `goTo` URL, `{{$$steps.create.outputs.response.body.id}}` was sent as that text.

Two more gaps sit beside it:

- `{{…}}` in `variables` ran `jq()`, `extract()`, and `totp()`, but not comparisons or arithmetic.
  `{{$$response.body.count + 1}}` saved the text `3 + 1`.
- `{{…}}` in a condition always made it true. `"if": "{{$$steps.a.outputs.n}} > 3"` became the text
  `1 > 3`, and text that isn't empty counts as true. So did `$$outputs.text contains "{{name}}"`.

The maintainer's decision: this is a bug. Expressions work everywhere. They're for comparing and
computing. `$NAME` is for putting a value in. An expression that can't be resolved fails the step.

## Decision Drivers

- One expression gives the same result in every field, in the CLI and the widget.
- Text that holds `{{…}}` for another tool, such as a Go, Jinja, or Vue template, stays as it is.
- A value from an API, a command, or the environment is data. It never runs as an expression or as
  JavaScript (ADR 01264), and it's never scanned for `$NAME`.
- Values stay masked in output (ADR 01178).
- `variables` values without `{{…}}` keep their results.

## Considered Options

- **A. Resolve `{{…}}` in the shared per-step pipeline, before the action** (chosen).
- **B. Resolve them in each action's handler.**
- **C. Keep the limit, and correct ADR 00104.**

For an expression that can't be resolved:

- **D1. Leave it as written, log a warning, and run the step.**
- **D2. Fail the step** (chosen).
- **D3. Put in empty text.**

## Decision Outcome

Chosen: **A and D2**. `prepareStep` resolves expressions in the same pass that puts in `$NAME`. Both
hosts and `getRunner()` already run every step through it.

### Interface

Before, `$NAME` was the only way to use a result in a later step:

```json
[
  { "httpRequest": "https://api.example.com/cart", "variables": { "COUNT": "$$response.body.count" } },
  { "goTo": "https://example.com/cart?count=$COUNT" }
]
```

After, a field can also compute:

```json
[
  { "stepId": "cart", "httpRequest": "https://api.example.com/cart" },
  { "goTo": "https://example.com/pages/{{$$steps.cart.outputs.response.body.page + 1}}" },
  { "wait": "{{$$steps.cart.outputs.response.headers.retry-after * 1000}}" }
]
```

| Where | When it's resolved | What it can read |
|---|---|---|
| Any step field that takes text, in objects and arrays too | Before the action, on each attempt | `$$steps.<stepId>.outputs`, `$$platform`, `$NAME` |
| `variables` | After the action | The same, and the step's own outputs, such as `$$response.body.id` |
| `assertions` | After the action | `$$outputs`, `$$steps.<stepId>.outputs`, `$$platform`, `$NAME` |
| `if`, on a step or a routing entry | As before | As before |

- **Operators:** `==`, `!=`, `<`, `>`, `<=`, `>=`, `contains`, `oneOf`, `matches`, `&&`, `||`, `!`,
  `+`, `-`, `*`, `/`, `%`, `? :`, parentheses, `jq()`, `extract()`, and `totp()`. They're the ones ADR
  01303 lists. Each goes between spaces.
- **Types:** a field that's one expression and nothing else keeps the result's type, so a request
  body gets the number `4`, not `"4"`. Where the field takes text, the number becomes text. Inside
  longer text, an object becomes JSON.
- **Null:** `null`, such as `extract()` finding nothing, counts as no value. As empty text it would turn
  `/users/{{…}}` into `/users/`, or an expected `stdio` into no check at all. It's kept only as a whole value in a
  request's or response's `body`. A variable gets the text `null`, as today.
- **Patterns:** a reference in `matches /…/` matches its value as text.
- **Numbers:** in a computation, text that reads as a number is one, as in conditions. A leading zero
  or more digits than JavaScript keeps exactly leaves it text.
- **Schemas:** `goTo`, `checkLink`, and `httpRequest` URLs, `wait`, and `screenshot` paths accept a value that starts
  with (for `wait` and `screenshot`, is) `{{…}}`. They already accepted `$NAME` there.

No flag, config key, step field, or exit code is added or changed.

#### What counts as an expression

An expression that can't be resolved fails the step, and text doesn't. So this line decides what fails. In a
field, `{{…}}` is read in this order:

| It has | Read as | Examples |
|---|---|---|
| A `$$` reference, or a call to `jq()`, `extract()`, or `totp()` | An expression, valid or not | `{{$$steps.a.outputs.exitCode + 1}}`, `{{totp("$TOTP_SECRET")}}` |
| A `$NAME`, in valid syntax, that's set, or that it compares or computes with | An expression | `{{$COUNT * 2}}`, `{{$FLAG == true}}`, `{{$NAME}}` when it's set |
| `$NAME` alone, not set, or a path from one | Text, as `$NAME` is with no braces | `{{$NAME}}`, `{{$route.params.id}}` |
| A `$NAME` in any other syntax | Text, and a set `$NAME` in it is filled in | `{{.$FIELD}}`, `{{range $k, $v := .Labels}}`, `{{ $name \| upper }}` |
| None of these | Text | `{{.State.Status}}`, `{{ name \| upper }}`, `{{ 1 + 1 }}`, `{{dashboardUrl}}` |

Go, Jinja, Handlebars, and GitHub Actions templates fall on the text side. A Vue or AngularJS one that computes
with a `$` name, such as `{{$index + 1}}`, doesn't, because it reads the same as `{{$COUNT + 1}}` with `COUNT`
missing. To put such text in a field, or text such as `{{$$response.body.id}}`, set a variable to it before the
run, such as in a `.env` file, and write `$NAME`. A value is never read as an expression.

`{{…}}` in `variables` keeps its wider reading: text with no operator has its references filled in and
loses its braces, as today. There, an operator counts only with a space on each side, so `{{$$org/$$repo}}` still joins
two values. A `$$` reference with no value fails the step there too, inside braces. With no braces it stays as text,
which docs rely on ([ADR 01151](01151-fix-false-passes.md)).

#### When one can't be resolved

In a field, the step fails before its action runs. Nothing is sent, clicked, or started. In `variables`, the step
fails after its action, and the variable isn't set. The report shows the text as written, and says why. It names each
expression that failed:

```text
Couldn't resolve `{{$$steps.cart.outputs.total}}`: `$$steps.cart.outputs.total` has no value.
Couldn't resolve `{{$$response.body.id}}`: `$$response.body.id` has no value. Before a step runs, its fields can read only `$$steps.<stepId>.outputs` and `$$platform`.
Couldn't resolve `{{$NAME * 2}}`: the result isn't a number.
Couldn't set variable TOTAL from `{{$$response.body.total * 2}}`: `$$response.body.total` has no value.
```

Other reasons are `` `$NAME` isn't set. ``, ``the result is empty (`null`).``, `` `jq()` failed. `` (with jq's own
message when the query doesn't compile), and those from ADR 01303. The reason never quotes a value.

- It's a failure like any other: `onFail` routing and `retry` apply, and each attempt resolves the fields again.
- A step that its `if` skips doesn't resolve its fields. One whose action is skipped stays skipped.
- A condition doesn't change. One that can't be resolved is false, as in ADR 01151.

This replaces the parts of ADR 01014, 01151, and 01216 that keep a failed `{{…}}` in `variables` as text.

### Values are data

- The evaluator gets a name for each reference and the value beside it. The value is never part of the
  source, so quotes or code in it do nothing.
- In `variables`, the authored text decides what's an expression. Before, `$NAME` went into the source as text, and a
  `$NAME` value that held `{{…}}` or a function call was run.
- In fields, expressions run in the interpreter from ADR 01303 in every host. It has no way to reach
  JavaScript's own objects. So a field takes the documented syntax, and the CLI and the widget agree.
- The authored text is read once. A `{{…}}` or `$NAME` inside a value stays text. `httpRequest` used to fill in
  `$NAME` again before it sent a request, to cover what an OpenAPI config adds. It now does that where it adds
  them. Otherwise an API could answer with `$API_TOKEN` in a URL, and be sent the token. One exception does no harm: in a
  request, the name of a variable that's set to nothing becomes nothing.
- `runShell.command` and `runCode.code` get the value as text, exactly as they get a `$NAME` value. The shell
  then reads it as part of the command. Quoting it here would be wrong inside the author's own quotes, and differs
  by shell. The docs say to pass a value you don't control another way.
- A result from a function that reads `$NAME`, such as a code from `totp("$TOTP_SECRET")`, is masked
  under that name. A result that still contains the variable's value is masked already.

### What changes for existing tests

1. A field with `{{…}}` that names an earlier step's output, `$$platform`, or a set `$NAME` now gets the
   result. `{{$NAME}}` used to keep its braces around the value.
2. A field with an expression that can't be resolved fails the step. It used to be used as text.
3. `{{…}}` in `variables` runs a comparison or arithmetic it used to save as text. `{{$$first - $$last}}`
   with two names can't be computed, so it fails the step. Put the dash outside: `{{$$first}} - {{$$last}}`.
4. `{{…}}` in `variables` fails the step when a `$$` reference in it has no value, or a function in it fails, such as a bad
   `jq()` query or `totp()` secret. It used to save the text.
5. A condition with `{{…}}` is evaluated, so one that was always true can be false. In a condition, `{{…}}` outside
   quotes is always an expression.
6. `$$steps` and `$$platform` resolve in `variables`, and `$$steps` in `assertions`. They were text, or
   made the assertion fail.
7. A `variables` value that's a `$NAME` holding an expression, such as `EXPR='{{$$response.body.id}}'` from a `.env` file, is
   saved as that text. Write the expression in the spec.

### Consequences

- Good, because ADR 00104's promise holds, with one pipeline for both hosts.
- Good, because a condition can't pass just because it has braces.
- Good, because an action never runs with an expression's text. A `POST` body with `{{…}}` in it would pass.
- Neutral, because a field whose schema takes only a number or a boolean, such as `timeout`, still takes no
  expression. It takes no `$NAME` either.
- Neutral, because `$$matrix` and `$$with` are filled in before the run, as text. `{{$$matrix.count + 1}}`
  then refers to nothing, so it stays text.
- Neutral, because a relative file path joins the spec's folder before the run, so an expression in one must give a
  relative path. `$NAME` has the same limit.
- Bad, because a test that holds text such as `{{$$response.body.id}}` on purpose fails until that text moves to a
  variable.
- Bad, because a step's `description` is a field too, so an expression that can't be resolved there fails the step.

### Confirmation

- `test/step-expressions.test.js`: every rule above, through `prepareStep`, `finishStep`, `evaluateAssertion`,
  and `runSpec`, with the CLI's compiler and without it.
- `test/core-artifacts/http/expressions.spec.json` and `test/core-artifacts/process/expressions.spec.json`:
  each kind of field, through the runner.
- `test/false-passes.test.js`: a field and a variable that can't be resolved, and another tool's template, through the CLI.

## Pros and Cons of the Options

### A. The shared pipeline

- Good, because every field and action gets it, and new ones will too.
- Bad, because `prepareStep` becomes asynchronous.

### B. Each handler

- Bad, because it's the same code about 30 times, and one that's missed fails silently.

### C. Keep the limit

- Bad, because a step then needs a variable for every value it computes, and `$NAME` can't compute.

### D1. Leave it, and warn

- Good, because no test that passes today fails.
- Bad, because an action that takes any text passes with `{{…}}` in it, and a warning is easy to miss.

### D2. Fail the step

- Good, because the action never runs with the wrong text.
- Bad, because tests that hold `{{$$…}}` as text fail.

### D3. Empty text

- Bad, because `/users/` is a valid URL, so the mistake can pass.
