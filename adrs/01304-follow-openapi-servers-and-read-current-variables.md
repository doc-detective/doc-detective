---
status: proposed
date: 2026-12-17
decision-makers: hawkeyexl
---

# Follow OpenAPI server rules, and read variables' current values

## Context and Problem Statement

Six gaps were reported in how `httpRequest` follows OpenAPI and how variables are substituted. Each was
reproduced on `main` at `b1939cf2e`, through the CLI (`runTests`) and `runSpec` with the browser host:

| # | Gap | CLI | `runSpec` |
|---|---|---|---|
| 1 | Server variables keep `{region}` | Reproduced | Reproduced |
| 2 | A relative server ignores the description's URL | Reproduced | Already fixed ([ADR 01301](01301-openapi-in-the-browser-widget.md)), except with a server variable |
| 3 | `allowAdditionalFields: false` ignores arrays | Reproduced, at the root and nested | Same |
| 4 | An empty variable stays as `$NAME` | Reproduced | Reproduced |
| 5 | A `goToStep` revisit reuses old values | Already fixed (`76232e335`) | Already fixed |
| 6 | A context retry reuses old values | Reproduced | Can't happen: `runSpec` has no context retry |

Tracing gap 5 found a seventh case with gap 6's cause. A `goToTest` revisit, which only the CLI has, also
reuses the first visit's values.

What should each one do, and which are worth fixing?

## Decision Drivers

- **One behavior per host.** The CLI and `runSpec` give one spec the same requests and verdict.
- **Fix the shared cause.** One change where every caller passes, not one per caller.
- **No false passes.** A fix mustn't turn a check that fails today into one that checks nothing.
- **No surprises in a minor.** A test that passes today keeps passing until a major release.

## Considered Options

- **A. Fix the shared causes, and release the changes that can fail a passing test separately** (chosen).
- **B. Fix only what fails today.** Gaps 1 and 6, and gap 2 only without an `origin`.
- **C. Fix everything in one release, as bug fixes.**

Gaps 2, 3, and 4 each have a choice of rule too. Each section below covers its own.

## Decision Outcome

Chosen option: **A**. No flag, config key, or output field is added.

| # | Decision | Where | Can fail a passing CLI test |
|---|---|---|---|
| 1 | Fix | Both description loaders, through one function | No |
| 2 | Fix | The same function | **Yes** |
| 3 | Fix, following the body check's matching | `findUnexpectedKeys` | **Yes** |
| 4 | Fix for `httpRequest` only. Declined for other actions | `replaceEnvs` and its three `httpRequest` callers | **Yes**, rarely |
| 5 | Nothing left for `goToStep` and `retry`. `goToTest` is fixed with 6 | | |
| 6 | Fix, with `goToTest` | `runStepLoop` | No |

"No" means no test that checks the right thing. A test written to expect the wrong request can always change.

### 1. Server variables

Each `{name}` in a server URL becomes `variables.<name>.default`. The step's `server`, or the integration's,
still wins and is used as written.

```yaml
servers:
  - url: https://{region}.example.test/{version}
    variables:
      region: { default: eu, enum: [eu, us] }
      version: { default: v1 }
```

```json
{ "httpRequest": { "openApi": { "descriptionPath": "openapi.yaml", "operationId": "listUsers" } } }
```

| | Request |
|---|---|
| Before | `https://{region}.example.test/{version}/users`, which fails: ``Request to https://{region}.example.test/{version}/users failed: no response received.`` |
| After | `https://eu.example.test/v1/users` |

To use another region, set `server`: `"server": "https://us.example.test/v1"`.

- It applies to descriptions loaded from a file or a URL, at the description's, path's, and operation's `servers`.
- A default that isn't text, such as `8443`, becomes text.
- A variable with no `default` isn't valid OpenAPI. It stays as `{name}`, as today.
- A path parameter with the same name as a server variable now fills the path. Today it fills the server, and
  `{id}` stays in the path.

**Root cause.** `getOperation` and `arazzoToSpec` both read `servers[0].url` from a loaded description. Both
loaders return that description: `loadDescription` ([src/core/openapi.ts](../src/core/openapi.ts)) and
`loadDescriptionFromUrl` ([src/core/portable/openapi.ts](../src/core/portable/openapi.ts)). The second already
rewrites relative servers as it finishes. That loop moves to one exported function, `resolveServers(definition, base)`,
which fills the variables first. Both loaders call it. `getOperation`, the Arazzo translator, `config.ts`,
`resolveTests.ts`, the inspector, and the widget's confirmation don't change.

### 2. Relative servers

A relative server resolves against the URL its description ended at, after any redirect. That's the rule
`runSpec` already has. It uses the root description's URL for every server, including one in a `$ref`'d file.

With `{ "servers": [{ "url": "/v2" }] }` loaded from `https://api.example.test/docs/openapi.json`:

| Case | Before (CLI) | After (CLI), and `runSpec` today |
|---|---|---|
| No `origin` | The step fails (below) | `https://api.example.test/v2/users` |
| `origin` is `https://docs.example.test` | `https://docs.example.test/v2/users` | `https://api.example.test/v2/users` |
| Server is `../v3` | `https://../v3/users`, which fails | `https://api.example.test/v3/users` |
| Server is `/{version}`, default `v4` | The step fails | `https://api.example.test/v4/users`. `runSpec` fails today too. |
| The step or integration sets `server` | That server | No change |
| The step sets `url: "/users"` | Joins `origin` | No change |

**Local files.** A description read from a file has no URL. A server that starts with `/` still joins the config's
`origin`, as today. With no `origin`, the step fails, and the message now names the key that fixes it:

```
Before: Couldn't send the request: `/v2/users` is a path, and the config has no `origin`. Set `origin` in the config, or use an absolute URL.
After:  Couldn't send the request: the server in the OpenAPI description is relative, and the config has no `origin` to join `/v2/users` to. Set `server` in the step's `openApi`, or set `origin` in the config.
```

The old message stays for a path in the step's own `url`. An Arazzo step with path parameters has its `url`
built when it's translated, so it keeps the old message too.

**Not resolved.** A server that starts with a scheme or with a variable, such as `$API_URL/v1`, stays as it is.
The second is a fix for `runSpec`, which treats `$API_URL` as a relative path today. So does one that still has a `{name}`.

**Breaking, in two ways:**

- With `origin` set, the request moves from `origin` to the description's host. This can send writes to
  a host the test didn't reach before, so it must not ship in a minor. Someone who points `origin` at staging has to set
  `server` on the integration instead. The docs already give `server` as the way to choose a server.
- A server with no scheme, such as `api.example.test/v1`, gets `https://` today. OpenAPI reads it as a relative
  path, and so does `runSpec`. The fix is `https://` in the description, or `server`.

**The alternative.** Keep `origin` first, and use the description's URL only when there's no `origin`. Nothing that
passes breaks. But the CLI keeps sending requests to a host the description doesn't name, and `runSpec` with an
`origin` has to change to match. The loader also has to carry the description's URL to the step, since it doesn't
know `origin`. This is the fallback if the break isn't acceptable.

**Limit.** With `DOC_DETECTIVE_ALLOW_LOCAL_URLS=1`, the CLI's loader doesn't learn where a redirect ended. Relative
`$ref`s already resolve against the URL that was asked for, and servers will too.

### 3. Unexpected fields in arrays

**The matching rule.** The body check decides which response item an expected item stands for, and the
unexpected-field check follows it:

- **Root array: by index.** Expected item 0 is checked against response item 0.
- **Nested array: by containment.** An expected item matches any response item that contains it, in any order.
  If one matching item has no unexpected fields, the expected item passes. Otherwise the fields of the first
  match are reported.
- **An array in an array is nested,** even directly under the root.
- **A field is a key in an object.** An extra item in an array isn't a field, so it's never reported. Nor are its
  keys, when no expected item matches it.
- **No match, nothing reported.** The body check already fails and says why. At the root, the index still pairs them,
  so a wrong value and an unexpected field can both be reported.
- **An empty root array** sets no constraint, as an empty root object does. An empty object inside an array still
  allows no keys.

Changing the root to containment would make the two levels agree. But it loosens every root array check that
relies on order, for every user, not only those who set `allowAdditionalFields`. It's declined.

```json
{ "httpRequest": { "url": "https://api.example.test/users", "allowAdditionalFields": false,
    "response": { "body": [{ "id": 1 }] } } }
```

| Expected | Response | Before | After |
|---|---|---|---|
| `[{"id":1}]` | `[{"id":1,"secret":"x"},{"id":2}]` | PASS | FAIL, `[0].secret` |
| `[{"id":1}]` | `[{"id":1},{"id":2,"secret":"x"}]` | PASS | PASS |
| `[{"id":2}]` | `[{"id":1},{"id":2}]` | FAIL, by index | No change |
| `{"items":[{"id":1}]}` | `{"items":[{"id":9},{"id":1,"secret":"x"}]}` | PASS | FAIL, `items[1].secret` |
| `{"items":[{"id":1}]}` | `{"items":[{"id":1,"secret":"x"},{"id":1}]}` | PASS | PASS |

The message and the output don't change. `outputs.noUnexpectedFields` is `false`, and the description is
``Response contained unexpected fields: items[1].secret.`` The paths use the form `response.required` takes.

**Root cause.** `findUnexpectedKeys` returns nothing for an array, and its caller skips a body that isn't an object.
The function learns arrays, and reuses `objectExistsInObject` and `arrayExistsInArray` to find matches. The caller
accepts an array.

**Breaking.** A test with `allowAdditionalFields: false` and an array in its body can fail. The schema already says
"the step fails when the response data contains fields not specified in the response body", and
[ADR 01012](01012-fix-http-allow-additional-fields.md) released the same correction for objects as a fix.

### 4. Empty variables

In `httpRequest`, a variable set to an empty string becomes empty text. One that isn't set stays as `$NAME`. That
covers the whole action: the URL, headers, parameters, bodies, expected values, and OpenAPI examples and servers.

```json
{ "httpRequest": { "url": "https://api.example.test/orders?after=$CURSOR", "method": "post",
    "request": { "body": { "note": "$NOTE", "id": "$ID" } } } }
```

| With `CURSOR` and `NOTE` empty, and `ID` not set | Sent |
|---|---|
| Before | `/orders?after=$CURSOR` `{"note":"$NOTE","id":"$ID"}` |
| After | `/orders?after=` `{"note":"","id":"$ID"}` |

This matters most for a step that exports an empty value, such as the cursor of a last page. The next request sends the
text `$CURSOR` today. Conditions already read an empty variable as `""` ([ADR 01264](01264-substitute-environment-variables-in-guard-conditions.md)).

A `url` that becomes empty or a path gets an existing message:

```
Couldn't run the step: its definition isn't valid. httpRequest.url: must match pattern "^(https?://|/(?!/)|\$[A-Za-z0-9_]+|\$\$(matrix|with)\.[A-Za-z0-9_]+)".
Couldn't send the request: `/users` is a path, and the config has no `origin`. Set `origin` in the config, or use an absolute URL.
```

**Declined for every other action, and the config.** The one-line fix in `replaceEnvs` was tried. It made failing checks pass
without checking anything:

| Step, with `E` empty | Today | With the fix everywhere |
|---|---|---|
| `"find": "$E"` | FAIL, ``Couldn't find element `$E`.`` | PASS, on any element |
| `"runShell": { "command": "echo hi", "stdio": "$E" }` | FAIL | PASS, with no output check |
| `"screenshot": { "path": "a.png", "directory": "$E" }` | FAIL, `has a variable that isn't set` | PASS, saved elsewhere |

GitHub Actions sets a missing secret to an empty string, so this isn't rare. Shell commands don't need the fix: the shell
inherits the variable and expands `$E` itself.

**Root cause.** `if (value)` in `replaceEnvs` treats empty as unset. It gets a third parameter, `fillEmpty`, off by default.
`prepareStep` runs it again over `step.httpRequest` with it on. The two calls that already read what a description or integration adds, in
`getOperation` and `httpRequest`, turn it on too. Both hosts run all three.
The first has to be in `prepareStep`: later, `$E/users` has already become `https://$E/users`, which would send the request to a host
named `users`. An empty value isn't registered for masking, as today.

**Breaking, rarely.** The text `$NAME` has to be what a passing test relied on. An example is an API that rejects an empty
parameter and ignores an unknown value.

### 5. `goToStep` revisits: already fixed

`prepareStep` still changes the step in place. But since `76232e335`, `runStepLoop` restores the authored step before each visit and
each retry, in both hosts. With a counter that goes 1, 2, 3, a loop requests `/use/1`, `/use/2`, and `/use/3` in
both. `d28ade30a` gave each context its own steps, which is a different leak: between contexts, not between visits. Nothing remains
within one run of the loop.

### 6. Context retries and `goToTest` revisits

Both run a context's steps again, so each request uses the variables' current values.

```json
{ "steps": [
    { "httpRequest": { "url": "https://api.example.test/next" }, "variables": { "N": "$$response.body.n" } },
    { "httpRequest": { "url": "https://api.example.test/use/$N" } },
    { "goTo": { "url": "https://app.example.test", "timeout": 3000 } } ] }
```

| `/next` returns 1, then 2 | Before | After |
|---|---|---|
| The browser gets stuck, and the context retries | `/use/1`, then `/use/1` | `/use/1`, then `/use/2` |
| A later test's `goToTest` runs this test again | `/use/1`, then `/use/1` | `/use/1`, then `/use/2` |

The step passes before and after, so nothing reports the stale request today.

**Root cause.** It's gap 5's, one level up. `runStepLoop` keeps its authored copies for one call. It leaves
`context.steps` filled in, so the next call copies the filled-in steps as authored. The fix is one line: when the loop ends, it restores every step it visited.
Reports keep the values they ran with, because a restore replaces nested objects and doesn't edit them. So one fix covers the context retry and `goToTest`. Adding `steps` to
`RUN_CONTEXT_MUTATED_KEYS` would miss `goToTest`, and its shallow copy wouldn't protect them.

### The interface

Flags, config, and exit codes don't change. This is what a user runs and sees, with a description at
`http://127.0.0.1:8899/openapi.json` whose server is `/{version}`, with the default `v2`. The output is abridged:

```
$ npx doc-detective --input users.spec.json
PASS users.spec.json/users (windows)
1 of 1 test passed.                                                        exit 0

$ npx doc-detective --input users.spec.json --json
<the report; the step's `httpRequest.url` is http://127.0.0.1:8899/v2/users>    exit 0

$ npx doc-detective --input strict.spec.json
FAIL strict.spec.json/users (windows)
1. strict.spec.json › users › default › list
   Returned 200. Response contained unexpected fields: [0].email. Expected response body was present in actual response body.
1 of 1 test failed.                                                        exit 1

$ npx doc-detective --input
error: option '-i, --input <paths>' argument missing
(add --help for usage)                                                     exit 2
```

`strict.spec.json` uses every option this ADR touches:

```json
{ "tests": [{ "testId": "users", "steps": [{ "stepId": "list", "httpRequest": {
    "openApi": { "descriptionPath": "http://127.0.0.1:8899/openapi.json", "operationId": "listUsers",
                 "server": "http://127.0.0.1:8899/staging" },
    "response": { "body": [{ "id": 1, "name": "Ada" }] },
    "allowAdditionalFields": false } }] }] }
```

In the programmatic API, `replaceEnvs` gains the optional third parameter. `resolveServers` is internal.

### Release

Two layers in one `gh stack`, so the safe fixes don't wait for a major:

| Layer | Gaps | Commits | Release |
|---|---|---|---|
| Bottom | 1 and 6 | `fix(openapi)`, `fix(routing)` | Patch, now |
| Top | 2, 3, and 4 | `fix(openapi)!`, `fix(httpRequest)!`, each with a `BREAKING CHANGE:` footer | The next major |

In the bottom layer, the CLI passes no base to `resolveServers`, so it only fills variables. The top layer passes it.
`runSpec` is already a preview surface ([ADR 01302](01302-ship-the-widget-and-inspector-as-previews.md)) and resolves both from the bottom
layer on. Gaps 3 and 4 can move to the bottom layer if the maintainer treats them as contract bugs, as ADR 01012 did. Gap 2 can't,
because it can send a write to another host.

The top layer amends ADR 01301, which says the CLI joins a relative server to `origin`, and ADR 01012, which says arrays have no
keys to compare. The same PR updates both.

### Docs impact

User-facing, for Diego (D1 to D3) and Wren's API steps:

- [httpRequest.mdx](../docs/fern/pages/docs/actions/httpRequest.mdx): `server` (variables, relative servers, local files),
  `allowAdditionalFields` (arrays and the matching rule), and empty variables.
- [generate-tests-from-openapi.mdx](../docs/fern/pages/docs/test-code/generate-tests-from-openapi.mdx): the paragraph on which server a step uses.
- [embed-api-widget.mdx](../docs/fern/pages/docs/test-code/embed-api-widget.mdx): server variables, by the line on relative servers.
- The `server` and `allowAdditionalFields` descriptions in `openApi_v3` and `httpRequest_v3`, then the generated reference.
- The migration guide for the major: a row each for gaps 2, 3, and 4, with what to do.
- Gap 6 needs only a changelog entry.

### Consequences

- Good, because a description with server variables works with no `server` workaround, in every host.
- Good, because the CLI and `runSpec` send an OpenAPI step to the same place.
- Good, because a retried context and a revisited test stop sending stale values without saying so.
- Bad, because an empty variable means different things in `httpRequest` and in other actions. The alternative is checks that pass on nothing.
- Bad, because three corrections wait for a major.
- Neutral, because nested arrays still match in any order and root arrays by index. The rule is now written down.

### Confirmation

Each test is written first and fails for the reason in the tables above. A throwaway patch of the built output gave every "After" result
here, except the new local-file message, and 763 existing tests in the affected suites still passed.

**Parity.** One spec runs through `runTests` and `runSpec` against one local server. The test compares the requests the server got, the results, and the descriptions.

| File | Covers |
|---|---|
| `test/portable-openapi.test.js` | `resolveServers`: each `servers` level, a number default, no default, a default that's a whole URL, `$VAR`, a file base, and a second call that changes nothing. Both loaders give the same servers for one URL. |
| `test/widget-openapi.test.js` | Parity for gaps 1 and 2: variables, relative, both, a redirect, the step's and the integration's `server`, and a config `origin`. The existing "templated" case keeps its `{scheme}`, which has no default. |
| `test/openapi-coverage.test.js` | Local files: variables filled, `/v2` joined to `origin`, and the new message with no `origin`. |
| `test/arazzo.test.js` | A path parameter with a server variable, and with a relative server. |
| `test/httprequest-coverage.test.js` | Every row of the gap 3 table, an array in a root array, `[]`, `[{}]`, and two expected items that match one. |
| `test/portable-runSpec.test.js` | Gaps 3 and 4 in `runSpec`: an integration's header, an empty whole value, part of a value, a header, an expected body, an empty export, and an unset variable. |
| `test/portable-loop-parity.test.js` | Gap 4 parity. Gap 6: two loops over the same steps, and `goToTest` in the CLI. The existing `goToStep` test guards gap 5. |
| `test/browser-fallback.test.js` | Gap 6: `runContextWithRetries` over a context whose steps a first attempt ran. |
| `test/core-core.test.js` | Gap 4's refusals: `find`, `stdio`, and `directory` with an empty variable still fail. |

**Fixtures.** All pass or skip. They join groups that already run:

- `http/openapi-servers.spec.json`: server variables from a file and from a URL, a relative server, both together, and the step's `server`. It needs a
  description under `test/server/public/`, with a relative server that reaches the echo route. Assertions read `x-echo-path`.
- `http/httpRequest_additional_fields_arrays.spec.json`: the passing rows of the gap 3 table. The failing ones are unit tests, since a fixture can't FAIL.
- `http/empty-variables.spec.json`: an empty export in a query, a header, and a body.
- `routing/routing-goToTest.spec.json`: a revisit that reads a changed variable.
- `widget/widget-openapi.spec.json`: server variables and an empty variable.

A context retry has no fixture. A browser that gets stuck once isn't repeatable across platforms.

## Pros and Cons of the Options

### A. Fix the causes, and release the breaking changes separately

- Good, because each fix is in one shared place.
- Good, because no passing test breaks in a minor.
- Bad, because the top layer stays open until the next major.

### B. Fix only what fails today

- Good, because nothing breaks.
- Bad, because the CLI and `runSpec` keep sending one step to different hosts when `origin` is set.
- Bad, because `allowAdditionalFields: false` keeps accepting fields it says it rejects.

### C. Everything in one release, as bug fixes

- Good, because it's one PR, and ADR 01012 is a precedent for gap 3.
- Bad, because a patch could send a test's writes to another host.
