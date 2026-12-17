---
status: accepted
date: 2026-12-14
decision-makers: hawkeyexl
---

# An embeddable web widget, backed by a portable core the CLI shares

## Context and Problem Statement

The runner works only as a Node process. Step logic, orchestration, and host plumbing are tangled
together in `src/core/tests.ts`. The HTTP actions reach for Node directly: `httpRequest` imports
`node:fs` and `node:path` and goes through axios.

A docs site wants to embed a procedure, such as a chain of API calls, that a reader runs in place,
in their own browser. Nothing in the tree can do that today. The design is in
[docs/design/multi-host-runner.md](../docs/design/multi-host-runner.md). This ADR records the
phase that ships: a `<doc-detective-run>` web component and the portable core under it.

How do we run Doc Detective HTTP procedures in a browser without forking the step logic the CLI
and `doc-detective inspect` rely on?

## Decision Drivers

- **One implementation of each step.** A verdict that differs between the CLI and the widget is a
  bug report waiting to happen.
- **The CLI and the Inspector lose nothing.** On Node, HTTP keeps going through axios with exactly
  today's options.
- **The reader is safe.** An embed must not be able to spend the reader's cookies, run anything
  on page load, or write data without the reader agreeing.
- **The page stays light.** The element must not make every docs page pay for the runner.
- **No infrastructure for v1.** A docs site owner who controls their own API can turn the widget
  on with CORS headers alone.

## Considered Options

- **A. A portable core behind a `Host` contract, shared by every host** (chosen).
- **B. A separate browser runner** that reimplements `httpRequest`, `checkLink`, and `wait` against
  `fetch`.
- **C. A hosted service** that runs specs server-side and streams results to a thin embed.

## Decision Outcome

Chosen option: **A**.

### The Host contract and the portable core

`src/core/portable/` holds the host-agnostic core. It imports no `node:*`, `fs`, `path`, `os`,
`child_process`, `axios`, `appium`, or `webdriverio`, and no Node-only module of the runner. A test
enforces the rule.

Everything the core needs from its environment comes through a `Host`
(`src/core/portable/host.ts`):

- `name`: `"node"`, `"browser"`, and so on.
- `env`: the variable store. On Node it's `process.env`.
- `http(req)`: behaves like axios. It resolves when `validateStatus(status)` is true, and
  otherwise rejects with an `Error` that carries `.response`. A timeout rejects with code
  `ECONNABORTED`, and a network or CORS failure rejects with `ERR_NETWORK` and no `.response`.
- Optional `log`, `files`, and `openApi`. Without `files`, `httpRequest.path`
  degrades. Without `openApi`, OpenAPI-backed requests are `SKIPPED`.

`getHost()` and `setHost()` select the active host. The Node host wraps axios with the options
the CLI uses today.

### The CLI and the Inspector run the same step pipeline

The CLI's `runStep` and the portable `runSpec` share `prepareStep`, the action dispatch, and
`finishStep`. That covers variable substitution with condition holding, step normalization, the
action, custom `assertions`, and the `variables` export into `host.env`. `doc-detective inspect`
already runs steps through `runStep`, so it picks up the shared pipeline with no change of its
own.

`runSpec(spec, { host, config, signal, onEvent })` is the step loop the widget uses. It
validates the spec first, and an invalid spec rejects with an error that names the problem. It
follows the CLI's rules: after a step fails, the rest of that test is `SKIPPED`, and results roll
up FAIL > WARNING > PASS > SKIPPED. A test with `before` or `after` steps rejects before any step
runs, because a portable host doesn't expand them. Runs take turns, one at a time per page, since
the active host is shared.

### Unsupported actions are SKIPPED with a reason

`PORTABLE_ACTIONS` is `httpRequest`, `checkLink`, `wait`, and `loadVariables` in v1. Any other
step is `SKIPPED` with `"<action> isn't available in the <host> host."`. `loadVariables` needs a host with files,
so the browser host skips it too. A spec written for the
CLI still loads, and the reader sees what didn't run and why. Nothing that runs code (`runShell`,
`runCode`) or drives a browser is in the browser host.

### Removal and attributes

- Removing the element from the page aborts its run, which sends no more requests, and answers an open
  confirmation as **Cancel** does. A move, which disconnects and connects the element at once, doesn't.
- The element reads its attributes once, when it loads the test. A framework that patches them in place
  would otherwise pair the old test with a new `confirm-writes="false"`.
- Its styles are a constructed style sheet, which a page's `style-src` policy doesn't block.
- **Copy as curl** quotes a method that isn't a plain word. An OpenAPI description names the method, and
  a hostile one could otherwise put a shell command there.

### The widget element

```html
<script type="module" src=".../doc-detective-widget.js"></script>

<doc-detective-run src="/specs/create-order.spec.json"></doc-detective-run>

<doc-detective-run title="Look up an order">
  <script type="application/json">{ "tests": [ ... ] }</script>
</doc-detective-run>
```

- **Spec source:** a `src` URL, or an inline `<script type="application/json">` child. A v2 spec is
  refused when it loads, and `runSpec` refuses one too. Both run and confirm steps as written, so a
  converted write would run unconfirmed.
- **Attributes:** `title`, and `confirm-writes="false"` to turn off write confirmation.
- **State:** the element reflects a `status` attribute: `loading`, `idle`, `confirming`, `running`, `PASS`, `FAIL`,
  `WARNING`, `SKIPPED`, or `error`.
- **JS API:** `el.run()` returns a `Promise` of the spec report, with its secret-named values masked.
- **Shadow DOM:** the host site's CSS can't break it. The Run button is `button.dd-run`, each step
  row is a `.dd-step` with a `data-result` attribute, and each input is
  `input.dd-input[name=<VAR>]`.
- **Inputs:** one per variable the spec references as `$VAR` that no step sets through
  `variables`. A setter that an `if` can skip, or a `goToStep` can jump over, doesn't count. Input values go into `host.env`.
- **Blank inputs:** a run doesn't start while an input that a request uses is blank, since the API would
  get the text `$NAME`. The status says ``Couldn't run the test: fill in `NAME`.`` and stays `idle`,
  and `run()` rejects with the same message. An input that a condition (`if`) also reads can stay blank,
  because the condition may be there to handle that, unless an Arazzo document marks it `required`.
- **Package:** `dist/widget/doc-detective-widget.js`, exported as `doc-detective/widget`.

### The direct transport only, in v1

The browser host's `http` is a `fetch`-based emulation of axios. It calls the API straight from
the reader's browser, so the API must allow the docs origin through CORS. It sees only the
response headers the API exposes through `Access-Control-Expose-Headers`.

It encodes a body as axios does. An object goes as JSON, unless the step's `Content-Type` is
`application/x-www-form-urlencoded` or `multipart/form-data`, which send it as that kind of form. Text
in a `POST`, `PUT`, or `PATCH` with no `Content-Type` is labeled `application/x-www-form-urlencoded`.
**Copy as curl** writes the same body: `--data-raw`, or one `--form-string` per field of a multipart form.
Neither reads a leading `@` as a file name.

The relay transport (a server makes the request) and the pipe transport (TLS inside the widget,
over a byte relay) are deferred. Each needs infrastructure and its own security review. The direct
transport needs neither, and it covers the common case: a docs site documenting its own API.

### Security

- **Credentials omitted.** Every API request a step sends, and every OpenAPI description or `$ref`
  fetch, uses `credentials: "omit"`, so the reader's cookies for other sites are never sent.
- **The spec file is the exception, on purpose.** The spec or Arazzo document the `src` attribute
  names is fetched with `credentials: "same-origin"`. A docs site can keep a private spec behind
  its own sign-in, and the reader's session on that site loads it. Cross-origin `src` URLs still
  get no cookies. Don't change it to `omit`: that breaks private specs and protects nothing, since
  same-origin cookies already belong to the page that embeds the widget.
- **No autorun.** Nothing runs on page load. The reader starts every run.
- **Write confirmation.** A step whose method isn't `GET`, `HEAD`, or `OPTIONS` waits for the
  reader to confirm it, unless the embed sets `confirm-writes="false"`. So does a step whose whole
  `httpRequest` is a variable, which can hold any request.
- **Secret masking.** Values typed into the inputs stay in memory. The widget masks the ones whose
  variable names look secret, and shows the rest, such as `$ORDER_ID`. It masks them in the rows, in
  **Copy as curl**, and in the report `run()` returns. ADR 01178 does the same for the CLI's JS API. The mask covers every value a secret name held during the run, so one that a later export
  replaced stays hidden. When a step exports a value that an earlier row shows, that row is masked again.
  The mask covers data keys too, and two keys that mask alike get masks of different lengths.
  Masking is for display. A step sends the real value wherever the spec puts it, a URL included.

### The page must allow `'unsafe-eval'`

[ADR 01303](01303-run-the-widget-without-unsafe-eval.md) replaces this section. The widget now interprets
expressions and schemas, and needs no `'unsafe-eval'`.

Every check compiles code. Assertions and conditions, including
the status check each `httpRequest` makes, are expressions that `new Function` evaluates. Ajv compiles the
OpenAPI schemas, which are known only at run time. So precompiling the spec validators doesn't remove the
need. On a page whose Content Security Policy blocks it, the run stops before any step. The widget may
already have loaded the test and its OpenAPI descriptions:

```
Couldn't run the spec: this page's Content Security Policy blocks `'unsafe-eval'`, which the checks need. Add `'unsafe-eval'` to the policy's `script-src`.
```

Removing the requirement takes an interpreter for both the expressions and the schemas. That's a separate
decision.

### The runner chunk loads lazily

The element entry is small. It `import()`s the runner chunk, the core plus its validators, on the
first Run click. A page with a widget the reader never runs never downloads the runner.

### Consequences

- Good, because the CLI, the Inspector, and the widget produce verdicts from the same code. A fix
  to `httpRequest` lands everywhere.
- Good, because a docs site can embed a runnable API procedure with one script tag and CORS
  headers, and no server.
- Good, because the portability test stops the core from drifting back to Node APIs.
- Bad, because the direct transport can't reach APIs that don't send CORS headers, and can't set
  forbidden headers such as `Cookie`, `Host`, or `User-Agent`. Header assertions fail on headers
  the API doesn't expose.
- Neutral: every host runs one step loop (ADR 01300), so a change to step ordering reaches all of them.
- Neutral: the docs reader is a new audience in the content strategy.

### Confirmation

- **Portability:** [test/portable-browser-bundle.test.js](../test/portable-browser-bundle.test.js)
  bundles `src/core/portable/` for the browser and fails on any Node built-in or unguarded
  `process`/`Buffer` use. [test/widget-bundle.test.js](../test/widget-bundle.test.js) checks the
  element entry's size budget and that the bundled `validate()` matches the Node build.
- **Shared pipeline:** the full mocha suite and the `http` fixture group
  ([test/core-artifacts/http/](../test/core-artifacts/http/)) pass unchanged through the CLI. CI
  runs the group in the `general` fixture bundle through the Doc Detective GitHub Action.
- **`runSpec` and the widget:** [test/portable-runSpec.test.js](../test/portable-runSpec.test.js)
  covers SKIPPED unsupported actions, SKIPPED after FAIL, rollups, `variables` export, and abort.
  [test/widget-browser-host.test.js](../test/widget-browser-host.test.js) covers the fetch transport's
  axios parity. [test/widget-helpers.test.js](../test/widget-helpers.test.js) covers input
  detection, secret masking, and Copy as curl.
- **Test server CORS:** [test/server-cors.test.js](../test/server-cors.test.js) checks the CORS and
  expose headers on `/api/*` and `/status/*`, the 204 preflight, and `/widget/`.
- **End to end:** [test/core-artifacts/widget/widget.spec.json](../test/core-artifacts/widget/widget.spec.json)
  drives the widget in headless Chrome and Firefox on every OS. It uses the embeds on the
  [fixture page](../test/server/public/widget-fixtures.html). Their specs
  call the 8093 API from the 8092 page, so each request is cross-origin:
  - `widget-no-autorun`: every embed stays `idle` on load.
  - `widget-chain`: a reader input, a chained variable, a response-header assertion, `checkLink`,
    and `wait` all PASS.
  - `widget-expected-fail`: the widget shows FAIL, then SKIPPED. The fixture itself passes.
  - `widget-unsupported-action`: `goTo` and `runShell` are SKIPPED, and the run passes.
  - `widget-src-embed`: a spec loaded from `src` passes.
  - `widget-writes-confirm-off` and `widget-writes-confirm-default`: a POST runs with
    `confirm-writes="false"`, and doesn't pass on its own by default.
  - `widget-demo-page`: the shipped demo page loads at `/widget/`.

## Pros and Cons of the Options

### A. A portable core behind a Host contract

- Good, because there's one implementation of each step, and verdicts can't diverge.
- Good, because later hosts (an extension, a relay) plug in a `Host` rather than a runner.
- Bad, because moving logic out of `tests.ts` without changing CLI behavior takes care.

### B. A separate browser runner

- Good, because it's fast to build and leaves the CLI untouched.
- Bad, because every assertion, variable, and rollup rule exists twice and drifts.

### C. A hosted service

- Good, because it has no CORS limits and full HTTP fidelity.
- Bad, because the reader's secrets and payloads pass through someone else's server, and somebody
  has to run and pay for it.

## More Information

- Design and later phases (relay, pipe, Arazzo, more hosts):
  [docs/design/multi-host-runner.md](../docs/design/multi-host-runner.md).
- User docs: [Embed a runnable API procedure](../docs/fern/pages/docs/test-code/embed-api-widget.mdx)
  and [Make your API widget-ready](../docs/fern/pages/docs/test-code/widget-ready-api.mdx).
