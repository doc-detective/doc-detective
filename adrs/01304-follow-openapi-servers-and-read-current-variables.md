---
status: accepted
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
- **No new destination.** A test that uses `origin` to reach staging must not start sending writes to the host its
  description came from.

## Considered Options

- **A. Fix the shared causes now, and keep `origin` first for relative servers** (chosen).
- **B. Resolve a relative server against its description, even when `origin` is set,** and hold that for a major.
- **C. Fix only what fails today.** Gaps 1, 2, and 6.

Gaps 2, 3, and 4 each have a choice of rule too. Each section below covers its own.

## Decision Outcome

Chosen option: **A**. No flag, config key, or output field is added.

| # | Decision | Where |
|---|---|---|
| 1 | Fix | Both description loaders, through one function |
| 2 | Fix when there's no `origin` | The same function |
| 3 | Fix, following the body check's matching | `findUnexpectedKeys` |
| 4 | Fix for `httpRequest` only. Declined for other actions | `replaceEnvs` and its three `httpRequest` callers |
| 5 | Already fixed. Nothing to do | |
| 6 | Fix, with `goToTest` | `runStepLoop` |

All of it ships now, as `fix:` commits. **Gaps 3 and 4 can make a test fail that passes wrongly today.** They're
contract bugs, as [ADR 01012](01012-fix-http-allow-additional-fields.md) decided for objects: the test passed only because the step
didn't do what it said. The PR and the docs say so. The other gaps only change requests that fail or that send a stale value.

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

In the CLI, a relative server goes to, in order:

1. The step's or integration's `server`, which replaces it.
2. The config's `origin`, as [ADR 01301](01301-openapi-in-the-browser-widget.md) says.
3. The URL its description ended at, after any redirect. This is new.

With `{ "servers": [{ "url": "/v2" }] }` loaded from `https://api.example.test/docs/openapi.json`:

| Case | Before (CLI) | After (CLI) |
|---|---|---|
| No `origin` | The step fails (below) | `https://api.example.test/v2/users` |
| `origin` is `https://staging.example.test` | `https://staging.example.test/v2/users` | No change |
| The step or integration sets `server` | That server | No change |
| The step sets `url: "/users"` | Joins `origin`, or fails without one | No change |
| Server is `../v3`, no `origin` | `https://../v3/users`, which fails | `https://api.example.test/v3/users` |
| Server is `../v3`, with the `origin` above | `https://../v3/users`, which fails | `https://staging.example.test/v3/users` |
| Server is `/{version}`, default `v4`, no `origin` | The step fails | `https://api.example.test/v4/users` |
| Server is `api.example.test/v1`, with no scheme | `https://api.example.test/v1/users` | No change |

`runSpec` with the browser host keeps its rule: every relative server, one with no scheme included, resolves against the
description's URL. Two bugs there are fixed. A relative server with a variable now resolves, and one that starts with a
Doc Detective variable, such as `$API_URL/v1`, stays as it is. It was read as a relative path.

So the hosts differ on purpose, when `origin` is set or the server has no scheme. A page has no `origin`.

**Root cause.** The CLI's loader knows the URL a description ended at, and nothing after it does. So the loader resolves the server,
and it has to know whether there's an `origin`. `Host.openApi.loadDescription` takes the config's `origin` as an optional second
argument, and each caller that has a config passes it. The browser host ignores it. The resolved server never carries the
credentials in the description's URL, so they can't reach a report or another path.

**Local files.** A description read from a file has no URL. A server that starts with `/` joins `origin`, as today. With no
`origin`, the step still fails, and the message now names the key that fixes it:

```
Before: Couldn't send the request: `/v2/users` is a path, and the config has no `origin`. Set `origin` in the config, or use an absolute URL.
After:  Couldn't send the request: the server in the OpenAPI description is relative, and the config has no `origin` to join `/v2/users` to. Set `server` in the step's `openApi`, or set `origin` in the config.
```

The old message stays for a path in the step's own `url`. An Arazzo step with path parameters has its `url`
built when it's translated, so it keeps the old message too.

**Nested files.** The root description's URL is the base for every server, including one in a `$ref`'d file.

**Redirects with `DOC_DETECTIVE_ALLOW_LOCAL_URLS=1`.** That mode reads the description with a plain request, which
didn't say where a redirect ended. The loader now asks it, so servers resolve there in every mode. A relative `$ref` in that mode still
resolves against the URL that was asked for, as today. Changing it could break a test that passes.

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

**A passing test can fail.** That's a test with `allowAdditionalFields: false`, an array in its body, and a response item with a field the body
doesn't list. The schema says "the step fails when the response data contains fields not specified in the response body", so the test
passed wrongly. Add the field to the expected item, or remove `allowAdditionalFields`.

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

**A passing test can fail,** when it relied on the API getting the text `$NAME`. An example is an API that rejects an empty
parameter and ignores an unknown value. Give the variable a value, or leave it out of the request.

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

In the programmatic API, `replaceEnvs` gains the optional third parameter, and `Host.openApi.loadDescription` an optional `origin`. `resolveServers` is internal.

### Release

One PR, with `fix:` commits, so the next release is a patch. Nothing is marked breaking.

### Docs impact

User-facing, for Diego (D1 to D3) and Wren's API steps:

- [httpRequest.mdx](../docs/fern/pages/docs/actions/httpRequest.mdx): `server` (variables, relative servers, local files),
  `allowAdditionalFields` (arrays and the matching rule), and empty variables.
- [generate-tests-from-openapi.mdx](../docs/fern/pages/docs/test-code/generate-tests-from-openapi.mdx): the paragraph on which server a step uses.
- [embed-api-widget.mdx](../docs/fern/pages/docs/test-code/embed-api-widget.mdx): server variables, by the line on relative servers.
- The `server` and `allowAdditionalFields` descriptions in `openApi_v3` and `httpRequest_v3`, then the generated reference.
- The docs changelog: what changed for each gap, and that gaps 3 and 4 can fail a test that passed wrongly.

### Consequences

- Good, because a description with server variables works with no `server` workaround, in every host.
- Good, because a description loaded from a URL works with its relative server and no `origin`.
- Good, because a retried context and a revisited test stop sending stale values without saying so.
- Bad, because an empty variable means different things in `httpRequest` and in other actions. The alternative is checks that pass on nothing.
- Bad, because a suite can start to fail after a patch release. Each failure is a check that wasn't working.
- Bad, because with `origin` set, the CLI sends a relative server's request somewhere OpenAPI doesn't. `server` overrides it.
- Neutral, because nested arrays still match in any order and root arrays by index. The rule is now written down.

### Confirmation

Each test is written first and fails for the reason in the tables above.

**Parity.** One spec runs through `runTests` and `runSpec` against one local server. The test compares the requests the server got, the results, and the descriptions.

| File | Covers |
|---|---|
| `test/portable-openapi.test.js` | `resolveServers`: each `servers` level, a number default, no default, a default that's a whole URL, `$VAR`, a file base, and a second call that changes nothing. Both loaders give the same servers for one URL. |
| `test/widget-openapi.test.js` | Parity for gaps 1 and 2: variables, relative, both, a redirect, the step's and the integration's `server`, and a server with no scheme. The existing "templated" case keeps its `{scheme}`, which has no default. |
| `test/openapi-coverage.test.js` | Local files: variables filled, `/v2` and `../v3` joined to `origin`, and the new message with no `origin`. `origin` first for a description from a URL, the final URL after a redirect in both URL policies, and no credentials in the server. |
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

### A. Fix now, with `origin` first

- Good, because each fix is in one shared place.
- Good, because no request moves to a host the test didn't already reach.
- Bad, because a wrongly passing test can fail after a patch release.

### B. The description's URL first

- Good, because it's OpenAPI's rule, and `runSpec`'s.
- Bad, because a test that points `origin` at staging would send its writes to the description's host.
- Bad, because it would have to wait for a major.

### C. Fix only what fails today

- Good, because no passing test changes.
- Bad, because `allowAdditionalFields: false` keeps accepting fields it says it rejects, and an empty variable keeps sending its own name.
