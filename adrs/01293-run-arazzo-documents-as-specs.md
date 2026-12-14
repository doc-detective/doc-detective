---
status: accepted
date: 2026-12-14
decision-makers: hawkeyexl
---

# Run Arazzo documents as specs, through one portable translator

## Context and Problem Statement

[ADR 00092](00092-arazzo-workflow-support.md) records an Arazzo 1.0 translator in
doc-detective-core (`src/arazzo.js`). It mapped workflows to tests, steps to `httpRequest` steps,
and `sourceDescriptions` to `openApi[]`. A test opted in with `descriptionPath`, `workflowId`, and
`inputs` fields, and `config.integrations.arazzo` listed descriptions. The translator dropped what it
couldn't map with a console warning: `operationPath` steps, path parameters, nested workflows,
outputs, and every success criterion but `$statusCode`. The code left the tree in core commit
`d02fb3d` and never came back. Today [openapi.ts](../src/core/openapi.ts) only dereferences Arazzo
documents, and the v3 schemas have no field that names one.

The [multi-host runner design](../docs/design/multi-host-runner.md) §5.3 asks for the translator back,
as a pure function both the CLI and the `<doc-detective-run>` widget ([ADR 01290](01290-embeddable-web-widget-and-portable-core.md))
share. How should an Arazzo document reach the runner, and what happens to constructs that don't map?

## Decision Drivers

- **One translation.** The CLI and the widget must run the same tests from the same document.
- **Nothing dropped silently.** A step the translator can't express must stop the run with a reason,
  not vanish from it.
- **No new config.** The v3 config and spec schemas have no Arazzo fields. Adding them means a
  second way to name a file the input list already names.
- **Reuse the runner.** Variables, routing, assertions, and OpenAPI lookup already exist.

## Considered Options

- **A. Arazzo is an input format.** A JSON or YAML file with a top-level `arazzo` key translates to
  a spec at detection. The widget does the same for its `src`.
- **B. Restore the old opt-in.** Bring back `config.integrations.arazzo` and the test-level
  `descriptionPath`/`workflowId`/`inputs` fields.
- **C. A separate Arazzo engine.**

## Decision Outcome

Chosen option: **A**. It supersedes ADR 00092's wiring and keeps its mapping idea.

[src/core/portable/arazzo.ts](../src/core/portable/arazzo.ts) exports `arazzoToSpec(doc, { workflowId?, descriptions? })`.
It is pure and browser-safe, and returns `{ spec, inputs, outputs }`:

| Arazzo | Doc Detective |
|---|---|
| `sourceDescriptions` (type `openapi`) | Spec `openApi[]`: `{ name, descriptionPath: url }` |
| `workflows`, in `dependsOn` order | Tests, `testId` = `workflowId`. A chosen workflow brings its dependencies. |
| `workflow.inputs` (and `$ref` to `components.inputs`) | `$inputs.x` → `$x`. `inputs` lists name, description, default, and required for forms. |
| `operationId`, `$sourceDescriptions.<name>.<id>` | `httpRequest.openApi: { name?, operationId }` |
| `operationPath` | The `operationId` of the operation at the pointer, in the loaded description |
| Parameters: `query`, `header`, `cookie`, `path`, reusable, workflow-level | `request.parameters`, `request.headers`, a `Cookie` header, and `url` built from the operation's path and first server |
| `requestBody` `payload`, `contentType`, `replacements` | `request.body`, a `Content-Type` header, pointer replacements applied |
| `successCriteria` `$statusCode <op> N` | `statusCodes`, every code the comparisons allow |
| Other `simple` and `regex` criteria | Step `assertions` over `$$outputs.response.*` |
| `step.outputs` (`$response.body#/x`, `$statusCode`, `$response.header.X`) | Step `variables` named `<workflow>_<step>_<output>` |
| `$steps.s.outputs.o`, `$workflows.w.outputs.o` | `$<workflow>_s_o`, `$w_o` |
| `workflow.outputs` | A `variables` export named `<workflow>_<output>`, on the step that produces it |
| `onSuccess`/`onFailure` (and workflow `successActions`/`failureActions`): `end`, `goto` a step, `retry` | `onPass`/`onFail` entries `stop: "test"`, `goToStep`, `retry: { limit, delay }`, with `criteria` as `if` |

Values cross steps through environment variables, not `$$steps`. `$$steps` resolves only in `if` and
routing conditions, and the request fields and assertions also need the values.

Anything else throws an `ArazzoTranslationError` that lists every problem. That covers steps with a
`workflowId` (nested workflows), `goto` or `retry` to a workflow, and `retry` in `onSuccess`. It also
covers `jsonpath` and `xpath` criteria, and runtime expressions with no Doc Detective form (`$url`,
`$method`, `$request.*`). An unknown `workflowId` and a `dependsOn` cycle are errors too. So are
two names that normalize to one variable, and a replacement target that isn't an own key of the
payload. A `$response.body` pointer segment must be word characters.

A literal path parameter value is URL-encoded into the path. A `$VAR` value is substituted as is.

When any workflow has `dependsOn`, every test gets `onFail: [{ stop: "test" }]`, the test default.
That routes the spec, so the CLI runs its tests in order even with `concurrentRunners`.

**CLI.** `detectTests` translates a qualifying file before it validates the spec. A file that can't
translate, or whose translation isn't a valid spec, is skipped as an invalid spec. The error is its
reason. When a step uses `operationPath` or path parameters, the CLI loads the OpenAPI
descriptions through `nodeHost.openApi` first. A downloaded document's relative `sourceDescriptions`
URLs resolve against its URL. An input's `default` sets its variable when the environment doesn't,
once the translated spec is valid.

**Widget.** `<doc-detective-run src="x.arazzo.yaml" workflow="id">` translates after it loads. The
workflow inputs become the form's fields, each `description` a hint and each `default` a value.
Descriptions load through the browser host's `openApi`, and `sourceDescriptions` URLs resolve against
`src`. Without `workflow`, every workflow runs.

### Consequences

- Good: an Arazzo file runs wherever a spec does, with no config, in the CLI and the widget alike.
- Good: an unsupported construct is reported, by name, before anything runs.
- Good: negative tests keep ADR 00092's behavior: `$statusCode == 404` passes on a 404.
- Bad: values travel as environment variables, so two workflows that write the same output name
  share a variable. The names carry the workflow ID to make that rare.
- Bad: a `goto` from a failed step still reports that step as FAIL, where Arazzo treats the failure
  as handled.
- Neutral: the old `config.integrations.arazzo` and test-level fields stay gone.

### Confirmation

- [test/arazzo.test.js](../test/arazzo.test.js) covers every mapping row, the unsupported-construct
  errors, the old core sample, and detection. It also runs
  [arazzo-orders.arazzo.yaml](../test/core-artifacts/http/arazzo-orders.arazzo.yaml) end to end
  through the CLI against the echo server.
- That file is also a fixture in the `http` bundle. The widget fixture is
  [widget-arazzo.spec.json](../test/core-artifacts/widget/widget-arazzo.spec.json).

## Pros and Cons of the Options

### A. An input format

- Good: no schema change, and the file is the whole contract.
- Bad: one document's inputs come only from the environment or the widget form.

### B. The old opt-in

- Good: per-test inputs in the spec.
- Bad: new config and spec fields that duplicate `--input`, and the widget would need them too.

### C. A separate engine

- Good: full Arazzo fidelity.
- Bad: a second runner to keep in step with the first, against ADR 00092's own reasoning.
