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
as a pure function both the CLI and the `<doc-detective-run>` widget ([ADR 01299](01299-embeddable-web-widget-and-portable-core.md))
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
  a spec when a host opens it.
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
| Parameters: `query`, `header`, `cookie`, `path`, reusable, workflow-level | `request.parameters`, `request.headers`, a `Cookie` header, and `url` built from the operation's path and its nearest server: the operation's, the path's, or the description's first |
| `requestBody` `payload`, `contentType`, `replacements` | `request.body`, a `Content-Type` header, pointer replacements applied |
| `successCriteria` `$statusCode <op> N`, and `regex` on `$statusCode` | `statusCodes`, every code they all allow |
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
payload. A repeated `workflowId` is an error, and so is a `stepId` repeated within a workflow. A list that isn't one, such
as `dependsOn: {}`, is named too. So is a reference that leads nowhere. That covers an output, step, or
workflow that isn't declared, a workflow that `dependsOn` doesn't put first, and a `goto` to a missing step. It also covers an input missing from
a schema that lists its `properties`. Each would otherwise send the variable's own name, and the step could pass. A schema that uses
`allOf`, `additionalProperties`, or another keyword that can add inputs isn't checked. A `$response.body` pointer segment must be word characters.
Text right after an embedded expression can't start with a letter, digit, `_`, or `$`: `{$inputs.id}x`
would read as the variable `$idx`. A replacement target is a bare JSON pointer, so `%20` in it is
literal.

A step's actions come first, then the workflow's, except those whose `name` the step also uses. Arazzo lets
a step override a workflow action but never remove it.

A step with no `$statusCode` criterion still needs one of the operation's declared success codes. A weak body
check then can't pass on a 500.

A literal path parameter value is URL-encoded into the path. A `$VAR` value is substituted as is.

When any workflow has `dependsOn`, every test gets `onFail: [{ stop: "test" }]`, the test default.
That routes the spec, so the CLI runs its tests in order even with `concurrentRunners`.

**One loader.** Every host opens a document through `loadSpec` in
[src/core/portable/loadSpec.ts](../src/core/portable/loadSpec.ts), so no host translates on its own:

```ts
loadSpec(doc, { host, locate?, workflowId? }): Promise<{ spec, inputs }>
applyInputDefaults(inputs, env): () => void
```

- A document with no top-level `arazzo` key comes back as it is, with no inputs.
- An Arazzo document loads the OpenAPI descriptions its translation needs through `host.openApi`,
  then translates. That's the descriptions the chosen workflow and its dependencies need, so another
  workflow's unavailable description can't stop it. The translated `openApi` leaves out the ones a chosen
  workflow can't use, too, so a run doesn't wait for them. A host without `openApi` gets an error that says so.
- `locate` turns a `sourceDescriptions` URL into what the host loads. When it returns an http(s) URL,
  the translated `descriptionPath` is that URL. A local path stays relative.
- `loadSpec` doesn't check the result against `spec_v3`. Each host already validates the spec it runs,
  and the widget loads its validators only on the first run.
- `applyInputDefaults` sets a variable only when `env` doesn't have it. Hosts call it once the spec is
  valid, so a rejected document can't set variables. It returns a function that takes the defaults back.
- A default that's an object or array is set as JSON, which substitution reads back. Text is set as it is.

**One default per input.** Workflows read their inputs from shared variables, so defaults aren't scoped
to a workflow. Two workflows to be run that give one input different defaults are a translation error
that names both. Choosing one workflow avoids it. Across the CLI's input files, the same conflict skips
the later file as an invalid spec. By default that rejects the whole run; with `exitOnFail: false`, the
other files run:

```
The input `color` has a different default in `/docs/a.arazzo.yaml`. Set the `color` variable to choose the value for both.
```

A value the caller set before the run always wins over the files' defaults. On Windows, variable names
ignore case, so an input named `username` reads the system's `USERNAME`. Overwriting a system variable such as
`PATH` could break the run, so its value still wins, and the CLI and `inspect` warn, unless `--quiet` is set:

```
The input `username` uses the value of the environment variable `USERNAME`, not its default, because Windows ignores case in variable names. Rename the input, or set `username` to the value you want.
```

**Types.** Variables hold text. A number or boolean inside a JSON object or array body gets its type back
from the operation's request schema (ADR 01301). One that is the whole body stays text.

**A default belongs to its run.** The CLI sets defaults in `process.env`, where steps read variables. When
`runTests` settles, resolved or rejected, it clears the ones it set, unless something replaced the value.
It leaves one that another run in progress also uses. A caller that only detects tests keeps the defaults
until the next detection, so it can pass the resolved tests to `runTests`. `runSpec` clears its defaults
from `host.env` the same way, so a reused host starts clean. One limit is left: runs that overlap in one
process share `process.env`, as they do for step exports, so each can read the other's defaults.

**`runSpec`.** It takes an Arazzo document or a spec, and loads either through `loadSpec`. It accepts
`locate` and `workflowId`, and applies input defaults to `host.env`.

**CLI.** `detectTests` loads a qualifying file before it validates the spec. A file that can't
translate, or whose translation isn't a valid spec, is skipped as an invalid spec. The error is its
reason. A downloaded document's relative URLs resolve against its own URL. A local one's resolve as a
spec's paths do: from the working directory when `relativePathBase` is `cwd`, else from the document's
folder. Translation and execution read the same description. A file found by scanning a folder counts too.
So Arazzo files that a run ignored before now run, or stop the run when they can't translate.

**Widget.** `<doc-detective-run src="x.arazzo.yaml" workflow="id">` loads the document before it draws
the form. The workflow inputs become the form's fields, each `description` a hint and each `default`
a value. URLs resolve against where `src` ended, after any redirect. Without `workflow`, every workflow runs.

**Inspector.** `doc-detective inspect --input` opens an Arazzo document as the spec it translates to.
Each workflow is a test, so `--test` takes a `workflowId`. The inspector also resolves `openApi` steps
now, in Arazzo documents and in specs, from the same definitions the CLI uses. Each step
also gets the config's `origin` and `originParams`. `inspect` loads the project's `.env`, unless the new `--no-env-file` flag is set, and the config's
`loadVariables` file. As under `run`, their values win over an input's default.

Saving never writes to the Arazzo document, because the translated spec would replace it:

| `--output` | Where an opened Arazzo document saves |
|---|---|
| Not given | `recording.spec.json`, the command's own default. A spec still saves to its `--input` file. |
| Another file | That file, which must not exist yet |
| The Arazzo document | Usage error, exit 2 |

A relative `descriptionPath` is rewritten to resolve from the saved file's folder. When the config sets
`relativePathBase` to `cwd`, it stays as written, because `run` resolves it from the working directory
wherever the file is. One that starts with a variable holding a URL or an absolute path stays as
written too. The file never gets the variable's value.

```
$ npx doc-detective inspect --input orders.arazzo.yaml --test create-order
$ npx doc-detective inspect --input orders.arazzo.yaml --test create-order --stdio
$ npx doc-detective inspect --input orders.arazzo.yaml --test create-order --output orders.spec.json --no-editor --replay

$ npx doc-detective inspect --input orders.arazzo.yaml --output orders.arazzo.yaml
Couldn't save to `/docs/orders.arazzo.yaml`: it's the Arazzo document `--input` opened. Choose another file with `--output`.    exit 2

$ npx doc-detective inspect --input nested.arazzo.yaml
Couldn't open `/docs/nested.arazzo.yaml`: couldn't translate the Arazzo document: <each problem>    exit 1
```

### Consequences

- Good: an Arazzo file runs wherever a spec does, with no config, in the CLI, the
  inspector, the widget, and any later host.
- Good: an unsupported construct is reported, by name, before anything runs.
- Good: negative tests keep ADR 00092's behavior: `$statusCode == 404` passes on a 404.
- Good: output names carry the workflow and step IDs, so workflows `a` and `b` can both export `id`, as
  `a_id` and `b_id`. Two outputs whose names still normalize to one variable are a translation error.
- Bad: values travel as environment variables, so workflows share each input by name, default included.
- Bad: a `goto` from a failed step still reports that step as FAIL, where Arazzo treats the failure
  as handled.
- Neutral: the old `config.integrations.arazzo` and test-level fields stay gone.

### Confirmation

- [test/arazzo.test.js](../test/arazzo.test.js) covers every mapping row, the unsupported-construct
  errors, the old core sample, and detection. It also runs
  [arazzo-orders.arazzo.yaml](../test/core-artifacts/http/arazzo-orders.arazzo.yaml) end to end
  through the CLI against the echo server.
- [test/portable-loadSpec.test.js](../test/portable-loadSpec.test.js) covers `loadSpec`,
  `applyInputDefaults`, and `runSpec` with an Arazzo document.
- [test/inspect-spec-file.test.js](../test/inspect-spec-file.test.js),
  [test/recorder-command.test.js](../test/recorder-command.test.js), and
  [test/inspect-session.test.js](../test/inspect-session.test.js) cover opening an Arazzo document and
  the `--output` rules. [test/inspect-engine.test.js](../test/inspect-engine.test.js) covers the
  inspector's OpenAPI definitions.
- [inspect-arazzo.spec.json](../test/core-artifacts/cli/inspect-arazzo.spec.json) drives
  `inspect --input <arazzo> --stdio` through the real CLI.
- The orders document is also a fixture in the `http` bundle. The widget fixture is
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
