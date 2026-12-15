---
status: accepted
date: 2026-12-14
decision-makers: hawkeyexl
---

# OpenAPI-backed `httpRequest` steps in the browser widget

## Context and Problem Statement

[ADR 01298](01298-embeddable-web-widget-and-portable-core.md) shipped the `<doc-detective-run>`
widget on a portable core. A host without `openApi` makes OpenAPI-backed `httpRequest` steps
`SKIPPED`, and the browser host had none. `src/core/openapi.ts` mixed two kinds of code. Operation
lookup and example generation are pure. Loading is Node's: local files, YAML through a lazy
`require`, and the guarded fetch with the local-URL policy (ADR 01162).

The portable `runSpec` also passed only `config.integrations.openApi` to steps. The CLI adds the
spec's and the test's `openApi` arrays in `resolveTests.ts`, so a spec that names its description
there ran differently in the widget.

How do OpenAPI steps run in the widget with the same results as the CLI, without changing the
CLI?

## Decision Drivers

- **One implementation.** The CLI and the widget must give the same verdict and message for a step.
- **The CLI loses nothing.** Node loading, including `getGuarded` and the local-URL policy, stays
  byte for byte.
- **The page stays light.** OpenAPI libraries load only when a run needs them.
- **The reader is safe.** Description fetches send no cookies, like every widget request.

## Considered Options

- **A. Move the pure OpenAPI code into the portable core, and give each host its own loader**
  (chosen).
- **B. A separate browser OpenAPI implementation** in `src/widget/`.
- **C. Resolve descriptions on a server** and send the widget a dereferenced copy.

## Decision Outcome

Chosen option: **A**.

- `src/core/portable/openapi.ts` holds `getOperation` and its example and schema helpers, moved
  with the fixes below. `src/core/openapi.ts` imports and re-exports it, so the Node host runs the same
  function. A generator error goes to `host.log`, which on Node is the same `diag` line as before.
- `src/core/openapi.ts` keeps `loadDescription` unchanged: files, YAML, the guarded fetch, and the
  `$ref` refusals after a public document.
- `loadDescriptionFromUrl(url, readText)` in the portable module loads a description for a host
  without a file system. It parses JSON, or YAML by the URL's extension, with the messages Node uses.
  After a redirect, the extension of the URL where it ended comes first. Then it dereferences with `@apidevtools/json-schema-ref-parser`, using the description's
  URL as the base, the `file` resolver off, and every `$ref` read through `readText`. The parser's
  own private-address guard is off: in a page, the browser's rules (CORS) govern every fetch.
- The browser host's `openApi.loadDescription` resolves a relative path against its `baseUrl`,
  which is the spec's `src` URL or the page. It fetches with `credentials: "omit"`. A failed fetch
  names the URL and the cause: the HTTP status, or a blocked or unreachable request. Each read of a
  description or a `$ref`, headers and body, has 60 seconds.
- A browser host serves one run: its confirmation, then its steps. It keeps each description's load
  for that run, a failed load included. So an operation the confirmation couldn't resolve can't turn
  into an unconfirmed write when the server recovers.
- Three fixes to the moved code change the CLI only where it crashed or reused a stale value. A
  `statusCode` with no response of its own uses its range's (`2XX`), then `default`. A recursive
  schema no longer stops the step. The debug log names the operation instead of printing it. The
  schema check gets a copy with `$ref`s in place of the cycles. Variables in an example are
  substituted into a copy, so a later lookup reads their current values.
- More fixes to the shared code change what the CLI does:
  - **Server.** A step with no `server` uses the nearest `servers` entry: the operation's, then its
    path's, then the description's. It used to read only the description's.
  - **Inherited parameters.** An operation uses its path's parameters, and replaces one by `name` and `in`.
    Like any other, an inherited path parameter with no example gets a generated value.
  - **Response schema.** A live response is checked against the schema for the status it has: the exact
    code, its range, then `default`. A status the description doesn't declare keeps the operation's first
    schema, so no check is lost. `response.schema` and `openApi.statusCode` still win. A declared
    response with no schema has no check. When a response declares several media types, the one that
    matches `Content-Type` is used: the exact type, its range (`text/*`), then `*/*`. With no match, the first is.
  - **Assertions.** An assertion's variables are no longer substituted into its text before the request.
    The assertion binds them as data, as ADR 01264 says.
  - **Example bodies.** Only two objects merge. An array or text example is used as it is, and a body
    the step sets wins whole. A bare number or boolean example still isn't used.
  - **Schemas.** `false` is a schema that allows no body. A `$async` request schema is awaited. A request
    schema that doesn't compile fails the step, and no request is sent.
  - **Load errors.** A step FAILs, with the reason, when its own `descriptionPath` doesn't load or its
    operation can't be read. So `onFail` can route on it. It used to crash the context.
- `runSpec` gathers each test's definitions through `openApiDefinitionsFor`
  (`src/core/portable/openapiDefinitions.ts`) the way the CLI does. That's the config integrations
  (loaded, with failures dropped), then the spec's and the test's arrays, then the config
  integrations again. A later `name` replaces an earlier one. A description that won't load is logged and
  left out, so the step FAILs with the CLI's message. A browser has no log, so there the message also
  gives the reason the description didn't load. Each description loads once per run.
- The browser loader resolves a relative server URL, such as `/api/v3`, against the URL its description
  ended at, as OpenAPI says. A page has no config `origin` to join it to. The CLI still joins one to `origin`.
- A whole-string variable in a request body is text, so `"quantity": "$QUANTITY"` didn't match an `integer`
  schema. When the body doesn't match, a value that came from such a variable takes the number or boolean
  type its schema asks for. The text must convert exactly (`2`, not `007`), and the whole body must then match.
  Text the author wrote as a literal never converts. Nor does a body that is itself one variable, such as
  `"body": "$COUNT"`. A secret sent this way is masked as a number too, in request and response bodies. This changes the CLI only where the step failed.
- The element's `openapi` attribute adds one config integration, named `openapi`, resolved against
  the page.
- The widget build stubs what's Node-only, explicitly. `fs`, which the parser's file resolver
  imports, becomes a stub that throws. In the parser's modules, `Buffer` becomes a shim that
  reports nothing is a Buffer. The browser host reads text, so the binary parser and the http
  resolver's own read never run.

### Consequences

- Good, because an OpenAPI spec runs in the widget with the CLI's results: the parity test runs the
  same specs both ways.
- Good, because the runner chunk didn't grow. json-schema-faker (about 16 kB gzipped) and the ref
  parser with js-yaml (about 32 kB gzipped) are lazy chunks. They load on the first OpenAPI step.
- Neutral, because the CLI can now call another server for an operation that names its own. That's the
  server the description says to use. Set `server` to choose one.
- Bad, because the parser can't be capped in a browser. Fetch follows redirects itself. There's
  no size limit, and the 60 seconds are per file.

### Confirmation

- `test/portable-openapi.test.js`: Node's `getOperation` is the portable one, and
  `loadDescriptionFromUrl` gives the Node loader's result on every `*.openapi.json` fixture.
- `test/widget-openapi.test.js`: the browser host's loading with a fake fetch, including remote
  `$ref`s and failures. Plus CLI-versus-browser-host parity on the OpenAPI fixture specs and on
  spec-level, test-level, config, and missing definitions.
- `test/widget-bundle.test.js`: the `fs` stub, and dereferencing with no global `Buffer`.
- `test/portable-browser-bundle.test.js` also bundles `src/core/portable/openapi.ts`.
- `test/portable-runSpec.test.js` covers the server, parameter, schema, example, and load-error rules.
  `test/core-artifacts/http/openapi-nearest.spec.json` runs them through the CLI.
- `test/core-artifacts/widget/widget-openapi.spec.json` drives
  `test/server/public/widget-openapi.html` in headless Chrome and Firefox.

## Pros and Cons of the Options

### A. Move the pure code; a loader per host

- Good, because the operation lookup and examples can't drift between hosts.
- Good, because Node's loader and its guards don't change.
- Bad, because two loaders exist. They share parsing rules by copy, checked by the parity tests.

### B. A separate browser implementation

- Good, because it doesn't touch the CLI's module.
- Bad, because it forks `getOperation`, and the verdicts drift.

### C. Resolve on a server

- Good, because the page never loads the OpenAPI libraries.
- Bad, because it needs infrastructure, which ADR 01298 rules out for v1.
