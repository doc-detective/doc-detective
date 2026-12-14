---
status: accepted
date: 2026-12-14
decision-makers: hawkeyexl
---

# OpenAPI-backed `httpRequest` steps in the browser widget

## Context and Problem Statement

[ADR 01290](01290-embeddable-web-widget-and-portable-core.md) shipped the `<doc-detective-run>`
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
  verbatim. `src/core/openapi.ts` imports and re-exports it, so the Node host runs the same
  function. A generator error goes to `host.log`, which on Node is the same `diag` line as before.
- `src/core/openapi.ts` keeps `loadDescription` unchanged: files, YAML, the guarded fetch, and the
  `$ref` refusals after a public document.
- `loadDescriptionFromUrl(url, readText)` in the portable module loads a description for a host
  without a file system. It parses JSON, or YAML by the URL's extension, with the messages Node
  uses. Then it dereferences with `@apidevtools/json-schema-ref-parser`, using the description's
  URL as the base, the `file` resolver off, and every `$ref` read through `readText`. The parser's
  own private-address guard is off: in a page, the browser's rules (CORS) govern every fetch.
- The browser host's `openApi.loadDescription` resolves a relative path against its `baseUrl`,
  which is the spec's `src` URL or the page. It fetches with `credentials: "omit"`. A failed fetch
  names the URL and the cause: the HTTP status, or a blocked or unreachable request.
- `runSpec` gathers each test's definitions through `openApiDefinitionsFor`
  (`src/core/portable/openapiDefinitions.ts`) the way the CLI does. That's the config integrations
  (loaded, with failures dropped), then the spec's and the test's arrays (a later `name` replaces
  an earlier one), then the config integrations again. A description that won't load is logged and
  left out, so the step FAILs with the CLI's message. Each description loads once per run.
- The element's `openapi` attribute adds one config integration, named `openapi`, resolved against
  the page.
- The widget build stubs what's Node-only, explicitly. `fs`, which the parser's file resolver
  imports, becomes a stub that throws. In the parser's modules, `Buffer` becomes a shim that
  reports nothing is a Buffer: the browser host reads text, so the binary parser and the http
  resolver's own read never run.

### Consequences

- Good, because an OpenAPI spec runs in the widget with the CLI's results: the parity test runs the
  same specs both ways.
- Good, because the runner chunk didn't grow: json-schema-faker (about 16 kB gzipped) and the ref
  parser with js-yaml (about 32 kB gzipped) are lazy chunks that load on the first OpenAPI step.
- Neutral, because a step's own `descriptionPath` that doesn't load throws, as in the CLI, where
  it crashes the context. In the widget, the run stops and shows the reason.
- Bad, because the parser can't be capped in a browser: fetch follows redirects itself, and there's
  no size limit or timeout beyond the browser's.

### Confirmation

- `test/portable-openapi.test.js`: Node's `getOperation` is the portable one, and
  `loadDescriptionFromUrl` gives the Node loader's result on every `*.openapi.json` fixture.
- `test/widget-openapi.test.js`: the browser host's loading with a fake fetch, including remote
  `$ref`s and failures. Plus CLI-versus-browser-host parity on the OpenAPI fixture specs and on
  spec-level, test-level, config, and missing definitions.
- `test/widget-bundle.test.js`: the `fs` stub, and dereferencing with no global `Buffer`.
- `test/portable-browser-bundle.test.js` also bundles `src/core/portable/openapi.ts`.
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
- Bad, because it needs infrastructure, which ADR 01290 rules out for v1.
