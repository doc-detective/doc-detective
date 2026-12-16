# Multi-host runner (web widget first)

- **Status:** **in progress**. Phases 0–2 are built ([ADR 01299](../../adrs/01299-embeddable-web-widget-and-portable-core.md)).
- **Date:** 2026-12-14.
- **Owners:** the Doc Detective maintainers.
- **Personas / CUJs:** Diego, for [D2 · Test API requests and responses](../content-strategy/cujs.md)
  and [D3 · Generate API tests from an OpenAPI spec](../content-strategy/cujs.md). Diego also owns
  [D4 · Embed a runnable procedure for my readers](../content-strategy/cujs.md). Wren
  [W1 · Stand up doc testing for my docs](../content-strategy/cujs.md) also benefits, because the
  widget gives a docs site testing with nothing to install. The widget's end user is
  [Rosa, the docs reader](../content-strategy/personas.md), for R1–R3 in
  [`cujs.md`](../content-strategy/cujs.md) (see [§11](#11-open-questions)).

> Roadmap/design doc (per `CLAUDE.md`: *roadmaps and design → `docs/design/`*). Each phase ships
> with its own ADR and docs change. The ADR is authoritative once it lands. For the widget, Arazzo, and
> OpenAPI, sections 3 to 11 record the original design. ADRs 01298 to 01302 describe what was built.

## 1. Problem

The runner works only as a Node process. Step logic, orchestration, and host plumbing are tangled
together:

- `runStep` is a long `if (typeof step.X !== "undefined")` chain. It lives in
  [src/core/tests.ts](../../src/core/tests.ts), a 7k-line file. That file mixes the context, test, and step loop with
  WebDriver, Appium, process, and recording lifecycle.
- Actions reach for Node directly. [httpRequest.ts](../../src/core/tests/httpRequest.ts) imports
  `node:fs` and `node:path` to save responses, goes through axios (`loadAxios`), and loads OpenAPI
  descriptions from disk.

Many places can't reuse the runner as it is:

1. **A docs site** wants to embed an executable procedure, such as a sequence of chained API calls,
   that a reader runs in place. It works like an Arazzo or OpenAPI runner inside the page.
2. **The inspector** (`doc-detective inspect`; see [ADR 01284](../../adrs/01284-inspect-opens-and-continues-existing-tests.md)) already runs core `runStep`
   in Node ([src/recorder/inspect/engine.ts](../../src/recorder/inspect/engine.ts)). It must keep every
   behavior while the shared core moves underneath it.
3. **Web editors** (vscode.dev, github.dev) can't spawn Node.

## 2. Goal

Every host runs the **exact same core code**. A host supplies capabilities. It never reimplements
step logic.

**First deliverable:** a `<doc-detective-run>` web component that any docs site can embed. It runs
`httpRequest` procedures, either Doc Detective specs or Arazzo workflows, with chained values and
assertions, in the reader's browser.

### Non-goals (for now)

- Browser, app, or mobile automation from a web page. That needs an extension or a native host.
- Shell support in a browser. It stays `SKIPPED`. See [§9](#9-later-hosts-and-capabilities) for the
  optional VM path.
- Replacing the CLI. The Node host stays the full-capability host.

## 3. Architecture

```
runner-core/            pure: no node:* imports, no driver or Appium packages
  run(input, config, host) → results
  registry: { httpRequest, checkLink, wait, loadVariables, find, goTo, ... }
  expressions, routing, assertions, variables, outputs, result shaping
  arazzo → spec translation
hosts/
  node/        CLI and inspector: fs, child_process, WebDriver/Appium, ffmpeg, full fetch
  browser/     the widget: fetch transports, in-memory files, no shell
  extension/   later: CDP surfaces, CORS-free fetch
```

### 3.1 The `Host` contract

```ts
interface Host {
  fetch: typeof fetch;                 // every outbound request goes through this, so the transport is pluggable
  env: Record<string, string>;
  log(level: LogLevel, msg: string): void;
  sleep(ms: number): Promise<void>;
  files?: { read(p: string): Promise<string>; write(p: string, data: string): Promise<void> };
  shell?: { run(cmd: string, opts: ShellOptions): Promise<ShellResult> };
  code?: Partial<Record<"python" | "javascript" | "bash", CodeRunner>>;
  surfaces?: SurfaceProvider;          // builds on the existing browserSurface/activeSurface work
}
```

### 3.2 Capability declaration

Each registry entry declares what it needs:

```ts
registry.httpRequest = { needs: ["fetch"], optional: ["files"], run: httpRequest };
registry.runShell    = { needs: ["shell"], run: runShell };
```

When a host lacks a **required** capability, the step returns `SKIPPED` and gives a reason (for
example, "runShell needs a shell; the browser host has none"). This matches how `runOn` gating
already reads.

When a host lacks an **optional** capability, that part of the step degrades. For example,
`httpRequest.path` with no `files` keeps the response in memory and emits a `WARNING`.

### 3.3 Keeping the core portable

The core stays portable only if something checks it automatically:

- **Lint:** `no-restricted-imports` for `node:*`, `appium`, `webdriverio`, and `axios`, applied
  only to `runner-core/`.
- **Build gate:** CI bundles the core with `esbuild --platform=browser` and fails if any Node
  built-in gets pulled in.
- **Package `exports` conditions** (`"node"`, `"browser"`) pick the host at build time.
- **Ajv:** the browser build ships **precompiled standalone validators** for the Doc Detective schemas,
  which keeps the bundle smaller. It isn't free of `new Function`, though. The expression evaluator uses it for
  every assertion and condition, and Ajv's runtime compiler uses it for OpenAPI schemas. So the widget
  needs a page that allows `'unsafe-eval'`, and an extension, whose policy forbids it, needs an
  interpreter for both first.

## 4. Capability matrix

| Action | Node (CLI, inspector) | Browser widget | Extension (later) |
|---|---|---|---|
| `httpRequest`, `checkLink`, `wait`, expressions, step routing | ✅ | ✅ (with a transport, see [§6](#6-network-transports)) | ✅ |
| `httpRequest.path`, OpenAPI from a file | ✅ | Partial: URL or in-memory only | Partial |
| `runCode` Python | ✅ | Later: Pyodide in a Worker | Later |
| `runCode` JavaScript | ✅ | Later: Worker or QuickJS-wasm | Later |
| `runShell`, `runCode` bash | ✅ | ❌ `SKIPPED` | ❌ |
| Browser actions (`goTo`, `click`, `find`, `type`, `screenshot`) | ✅ | ❌ | ✅ via CDP (`chrome.debugger`) |
| App, mobile, recording | ✅ | ❌ | ❌ |

## 5. First target: the web widget

### 5.1 Embed

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/doc-detective-widget"></script>

<!-- A Doc Detective spec -->
<doc-detective-run src="/specs/create-order.spec.json"></doc-detective-run>

<!-- An Arazzo workflow -->
<doc-detective-run src="/api/orders.arazzo.yaml" workflow="createOrder"></doc-detective-run>

<!-- An inline spec -->
<doc-detective-run>
  <script type="application/json">{ "tests": [ ... ] }</script>
</doc-detective-run>
```

- **A web component with Shadow DOM.** It drops into any MDX or HTML page with no platform plugin,
  and the site's CSS can't break it.
- **Element attributes map into `config`.** The widget then follows the same rule as the CLI: one
  merged `config` object, validated against `config_v3`, and runtime code reads only `config`.
- **Size budget:** core, the browser host, precompiled validators, and the UI must stay under
  **60 kB gzipped** for the element entry. The runner chunk (the core plus precompiled validators)
  is far larger; the test editor's bundle of the same validators is 2.8 MB. So the element loads
  it with `import()` on the first Run click, never on page load.
- **Precedent:** `src/common` already bundles `<dd-test-editor>` for browsers with esbuild and
  inlined precompiled validators
  ([buildEditor.js](../../src/common/scripts/buildEditor.js)). The widget build follows it.

### 5.2 What the reader sees

- An **inputs form**, built from Arazzo `inputs` or from the spec's declared variables (for example,
  the reader's API key or a base URL).
- **Run all** and **Run step** buttons. Nothing runs on page load.
- For each step: the request (with secrets masked), the response, the pass or fail verdict with
  assertion details, and **Copy as curl**.
- Values chained between steps stay visible. A later step's request shows the resolved
  `$$steps.<id>.outputs.*` values.
- **Write confirmation:** steps that write data (anything but `GET`, `HEAD`, or `OPTIONS`) ask for
  confirmation unless the embed sets `confirm-writes="false"`.

### 5.3 Arazzo

[ADR 00092](../../adrs/00092-arazzo-workflow-support.md) records that Arazzo workflows were
translated into Doc Detective specs: `workflows` became tests, `steps` became `httpRequest` steps,
and `sourceDescriptions` became `openApi[]`. **That translation isn't in today's tree.**
[openapi.ts](../../src/core/openapi.ts) only dereferences Arazzo documents. Phase 1 rebuilds the
translator as a **pure function in `runner-core`**, so the CLI and the widget share it:

| Arazzo | Doc Detective |
|---|---|
| `workflow.inputs` | Widget input fields, and variables |
| `step.operationId` / `operationPath` | `httpRequest.openApi` |
| `step.parameters`, `requestBody` | `httpRequest` request fields |
| `step.successCriteria` | `statusCodes` and response assertions |
| `step.outputs` (`$response.body#/id`) | Step `outputs`, read later as `$$steps.<id>.outputs.*` |
| `workflow.outputs` | Test outputs, shown in the widget summary |

Arazzo constructs that don't map onto `httpRequest`, such as `onFailure` goto and retry actions and
nested `workflowId` steps, produce a clear **unsupported** result at translation time. They are
never dropped silently.

## 6. Network transports

On an arbitrary docs site the widget controls neither CORS nor the server, so the transport is the
central design choice. `host.fetch` picks the transport, and the `httpRequest` code doesn't change.

| Transport | How it works | Requires | Fidelity | Phase |
|---|---|---|---|---|
| **direct** | Plain `fetch` with `credentials: "omit"` | The API allows the docs origin through CORS | Partial: can't set `Cookie`, `Host`, or `User-Agent`, and sees only exposed response headers | 1 |
| **relay** | Browser sends an envelope; a server makes the real request | A relay URL (self-hosted) | Same as the CLI | 2 |
| **pipe** | wasm TLS client over a WebSocket byte relay | A hosted pipe with a per-site allowlist | Same as the CLI, and the relay never sees plaintext | 3 |

**Proposed config** (`config_v3`, with the CLI and attribute overrides following the
`CLAUDE.md` flag pattern):

```json
{ "httpTransport": { "mode": "direct" | "relay" | "pipe", "url": "https://relay.example.com" } }
```

The Node host ignores `httpTransport`, because it always makes requests directly.

### 6.1 Direct

This is the default, and it needs no infrastructure. Usually the docs site documents its **own**
API, so the owner can allow the docs origin. Ship a "make your API widget-ready" guide covering:

- `Access-Control-Allow-Origin` for the docs origin.
- `Access-Control-Allow-Headers` for auth and content headers.
- **`Access-Control-Expose-Headers`**. Without it, assertions on response headers see nothing,
  even when CORS succeeds. The widget should detect this case and show a `WARNING` rather than a
  confusing failure.

A failed direct `fetch` throws an opaque `TypeError`, so a CORS block can't be told apart from a
network error. The widget reports it as "blocked or unreachable" and links to the guide.

### 6.2 Relay (self-hosted)

The envelope contract:

```
POST /relay
{ "method": "GET", "url": "https://api.example.com/x", "headers": {...}, "body": "..." }
→ { "status": 200, "headers": {...all...}, "body": "..." }
```

The relay only forwards. Assertions, OpenAPI checks, and variables stay in the core.

Ship two forms:

- **`npx doc-detective relay`**, a local relay that reaches `localhost` and internal APIs. It must
  answer Chrome's Private Network Access preflight (`Access-Control-Request-Private-Network`).
- A **deployable template** (Cloudflare Worker or Vercel function). It has a destination allowlist
  configured on the server, a token, and a restricted `Access-Control-Allow-Origin`.

### 6.3 Pipe (hosted, end-to-end TLS)

A WebSocket byte relay, with TLS running inside the widget. The relay forwards ciphertext, so the
reader's API key and the payloads never appear in readable form outside the browser. That's the
difference from the proxied try-it consoles in [§7](#7-prior-art).

- Prior art to evaluate: **libcurl.js** and **epoxy-tls**. libcurl.js compiles curl and mbedTLS
  to wasm and offers a `fetch`-like API over a WebSocket proxy. epoxy-tls uses the Wisp protocol. Check maturity, license,
  and size. The wasm TLS client loads only when a page uses `mode: "pipe"`.
- **Abuse control is the destination allowlist, not the `Origin` header.** Scripts outside a
  browser can fake `Origin`. A site owner registers `docs.acme.com → api.acme.com:443`, and the
  pipe refuses anything else. Add rate limits, and block private and metadata IP ranges after
  resolving DNS, to stop DNS-rebinding attacks.

## 7. Prior art

| Tool | Default | Notes |
|---|---|---|
| Swagger UI (open source) | Direct | The API must send CORS headers. SmartBear's hosted products route "Try it out" through their servers. |
| Redoc (open source) | No try-it console | Not applicable |
| Redocly Replay | Proxy | Built-in `/_api/cors/` or `cors.redocly.com`. `corsProxyUrl` overrides it, and `false` turns it off. |
| Fern API Explorer | Proxy | Credentials pass through Fern's proxy. `disable-explorer-proxy` switches to direct. |
| Bump.sh | Proxy | Open-sourced their CORS proxy. |
| Redocly Respect | CLI | An Arazzo runner, not embeddable. |

The widget's niche is **multi-step procedures with chained values and assertions**. They run inline
on the page the reader follows, over a transport that can keep credentials end to end.

## 8. Security model

- **Credentials:** every cross-origin request uses `credentials: "omit"`, so the reader's cookies on
  other sites can never be sent.
- **Secrets:** values typed into the inputs form stay in memory. They never go into URLs, logs, or
  the copied curl output. The UI masks them. They're persisted only if the embed sets
  `remember-inputs`, and then only to `sessionStorage`.
- **No automatic runs:** the reader starts every run, and write steps ask for confirmation. A
  malicious embed gains nothing a plain `fetch` on that page couldn't already do.
- **Widget v1 runs only the network actions:** `httpRequest`, `checkLink`, `wait`, and
  expressions. The registry for the browser host simply doesn't include anything that runs code.
- **Spec integrity:** `src` loads like any other page resource. Sites that load specs from another
  origin can pin them with an `integrity` attribute that works like Subresource Integrity.

## 9. Later hosts and capabilities

- **Inspector:** a Node CLI, so it uses the Node host and picks up the shared pipeline through
  `runStep` with no changes of its own. Its Recorder page is served from `127.0.0.1`. The MV3
  extension in [extension/](../../extension/) records only. It's the natural place for a later
  extension host: CDP surfaces, and `fetch` without CORS through `host_permissions`.
- **Code in the browser:**
  - Python through **Pyodide** in a Worker. `worker.terminate()` gives `runCode.timeout` a hard
    kill. Pyodide's `requests` support goes through `fetch`, so it uses the same transport.
  - JavaScript in a Worker or **QuickJS-wasm**. Snippets that use Node globals return `SKIPPED`.
  - These wasm runtimes are the browser host's "heavy dependencies". They're fetched lazily and
    cached in Cache Storage, which mirrors [src/runtime/](../../src/runtime/).
- **Shell:** wasm VMs (v86, WebVM/CheerpX, container2wasm) are possible but heavy. A VM still can't
  get out of the browser's network sandbox; its traffic needs the pipe or a Tailscale-style exit
  node. Revisit only if users ask.
- **Cross-origin isolation** (`COOP: same-origin`, plus `COEP: require-corp` or `credentialless`)
  is needed only for `SharedArrayBuffer`: multithreaded ffmpeg.wasm, WebContainers, and Pyodide's
  soft interrupt. The phase 1 to 3 widget needs none of these, and shouldn't require isolation,
  because isolation breaks embeds and popups on the host site.
- **Extension host:** CDP surfaces for browser actions, and `fetch` free of CORS through
  `host_permissions`.

## 10. Phasing

Each phase ships an ADR, fixtures, and a docs assessment, per `CLAUDE.md`.

| Phase | Scope | Done when |
|---|---|---|
| **0. Core seam** | Action registry replaces the `runStep` chain. Add the `Host` contract and the Node host. The CLI behaves exactly as before. | The full test suite and fixtures pass unchanged. |
| **1. Portable HTTP slice** | Move `httpRequest`, `checkLink`, `wait`, `loadVariables`, expressions, and routing into `runner-core`. Swap axios for `host.fetch`. Rebuild the Arazzo translator. Add the lint rule and the `--platform=browser` gate. | The core bundles for the browser. The http fixtures pass on the Node host. |
| **2. Widget, direct** | `<doc-detective-run>`, the browser host, precompiled validators, the inputs form, the "widget-ready API" guide. | A **host parity check** runs [test/core-artifacts/http/](../../test/core-artifacts/http/) through both hosts in Playwright against the test servers (with CORS on), and the verdicts match. |
| **3. Relay** | `httpTransport` config, `npx doc-detective relay`, a deployable relay template. | Parity holds through the relay, including header assertions and forbidden headers. |
| **4. Pipe** | wasm TLS client and a hosted byte relay with per-site allowlists. | Parity holds, and a captured relay stream contains no plaintext. |
| **5+. More hosts** | Pyodide and QuickJS `runCode`, the extension host. | Set per phase in its ADR. |

Phases 0 and 1 are the risky part. Orchestration in `tests.ts` is entangled with driver and session
lifecycle. Extract it gradually behind the registry, not as one large rewrite.

## 11. Open questions

1. **Docs reader persona.** *Resolved:* the content strategy adds the docs reader as a sixth,
   indirect audience and the persona [Rosa](../content-strategy/personas.md). Her journeys are R1
   (run an embedded procedure), R2 (try the API with her own key, safely), and R3 (act on a failing
   step). The site owner's side is D4 (embed a runnable procedure). Reader content lives first in the
   widget's own text, then on the owner's page, then on one reader page at `/run-widget`. See the
   "Docs readers" section of [`information-architecture.md`](../content-strategy/information-architecture.md).
2. **Hosted pipe ownership.** Who runs it, what does it cost, and is it free for open-source docs?
3. **Results reporting.** Should widget runs report anywhere (to the site owner, or as signals
   about docs health), or stay local to the reader? This raises privacy questions.
4. **Spec discovery.** Should the widget also run inline tests detected from the host page's own
   Markdown or HTML, or only explicit specs?
5. **Packaging.** Is `doc-detective-widget` a separate npm package, published in lockstep like
   `doc-detective-common`, or a subpath export of `doc-detective`?

## 12. Risks

| Risk | Mitigation |
|---|---|
| The core drifts back to using Node APIs | Lint rule plus the browser bundle gate in CI |
| The browser and Node hosts disagree on verdicts | Host parity check over the http fixtures |
| Most target APIs lack CORS, so direct mode disappoints | Make the relay template easy to deploy; the widget detects CORS failures and links to the guide |
| The hosted pipe is abused as an open proxy | Per-site destination allowlists, IP-range blocks, rate limits |
| Bundle bloat | 60 kB gzipped budget for the element entry, checked in CI; the runner chunk and anything wasm-based load lazily |

## Sources

- [Fern API Explorer](https://buildwithfern.com/learn/docs/api-references/api-explorer) and
  [fern-api/docs#1699](https://github.com/fern-api/docs/pull/1699)
- [Redocly `corsProxy`](https://redocly.com/docs/realm/config/cors-proxy) and
  [Replay](https://redocly.com/docs/realm/content/api-docs/replay)
- [Swagger UI CORS](https://swagger.io/docs/open-source-tools/swagger-ui/usage/cors/) and
  [SwaggerHub CORS requirements](https://support.smartbear.com/swaggerhub/docs/ui/cors.html)
- [Bump.sh CORS proxy](https://bump.sh/blog/releasing-cors-proxy-opensource/)
