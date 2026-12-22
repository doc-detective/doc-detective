---
status: accepted
date: 2026-12-03
decision-makers: hawkeyexl
---

# Intercept only mocked URLs in Chrome

Amends [ADR 01225](01225-mock-requests.md), which built `mockRequest` on webdriverio's `browser.mock()`, and
[ADR 01233](01233-retry-chrome-context-left-on-about-blank.md), which recovered from the hang this ADR prevents.

## Context and Problem Statement

On `windows-latest`, a `goTo` after a `mockRequest` step sometimes never finishes. ADR 01233 retries the context on a
fresh session, and [ADR 01252](01252-goto-timeout-bounds-the-navigation.md) makes each hang cost the `goTo` `timeout`.
Sometimes both attempts hang, and the run fails. Release runs 46454070366 (`mock-request-body-file`) and 47239215653
(`mock-request-passthrough-headers`) each lost their `general (windows-latest)` leg this way.

`browser.mock()` adds a WebDriver BiDi intercept. For any intercept, Chrome's BiDi mapper (`CdpTarget.toggleFetchIfNeeded`
in chromium-bidi) enables CDP `Fetch` with `urlPattern: '*'`, for requests and responses. Chrome then pauses every
request twice, page loads included, and something must continue each one. A glob mock also pauses every request for
webdriverio to continue through ChromeDriver. We don't know which part loses the continue, because the hang never
reproduced locally.

How can a mock leave unrelated page loads alone?

Similar hangs are reported upstream, and we found no fix for this one:
[selenium #18116](https://github.com/SeleniumHQ/selenium/issues/18116),
[selenium #17373](https://github.com/SeleniumHQ/selenium/issues/17373),
[webdriverio #13977](https://github.com/webdriverio/webdriverio/issues/13977) and
[webdriverio #15466](https://github.com/webdriverio/webdriverio/issues/15466).

## Decision Drivers

* A page no mock matches is never paused.
* No change to the `mockRequest` contract (ADR 01225, ADR 01242).
* No new dependency.

## Considered Options

1. **Enable CDP `Fetch` ourselves, with patterns limited to the mocked URLs** (chosen).
2. **Send `Fetch.enable` through the BiDi socket** with `goog:cdp.sendCommand`.
3. **Arm the intercept after the navigation.**
4. **More retries or longer timeouts.**
5. **Wait for an upstream fix.**

## Decision Outcome

Chosen option 1.

### Interface

There's no user-facing change. The schema, flags, config, `outputs.matched`, results, messages and exit codes stay as
they are:

```json
{ "mockRequest": { "url": "**/api/invoices*", "response": { "body": { "next": "2026-12-03" } } } }
```

A DevTools connection or an intercept that fails reports the existing message: ``Couldn't mock requests to `<url>` in
`<browser>`. The browser refused the request intercept.``

### Behavior

* The first mock of a session connects to Chrome's DevTools endpoint with Node's built-in `WebSocket`. ChromeDriver
  returns its address as `goog:chromeOptions.debuggerAddress`.
* `Fetch.enable` runs on the browser target, for the request stage only, with one pattern per mock. The browser target
  covers every page, popup, iframe and worker that opens later.
* The browser target doesn't reach documents that are already loaded: its handler doesn't update their loaders. So the
  first mock also attaches to each open `page`, `iframe` and `service_worker` target and enables the same patterns.
* CDP patterns know only `*` and `?`. Each mock's pattern is a superset: the host and path, cut before any other
  `URLPattern` syntax. The exact `URLPattern` and the method then decide each paused request.
* The oldest matching mock answers with `Fetch.fulfillRequest`, and a replacement counts as the newest. webdriverio
  ranked mocks the same way. A request no mock matches gets `Fetch.continueRequest`.
* An answer Chrome rejects becomes `Fetch.failRequest`, so no request stays paused.
* Closing the socket at the end of the test removes every intercept and releases anything still paused.

### Consequences

* Good: Chrome doesn't pause an unrelated page load, so there's no continue to lose.
* Good: neither the BiDi mapper nor ChromeDriver handles a mocked request.
* Good: responses are no longer paused. The override that kept pass-through response headers goes away.
* Neutral: the fresh-session retry (ADR 01233) and the `goTo` bound (ADR 01252) stay for other causes.
* Neutral: a mock whose pattern covers the page, such as `**` or a HAR that records the page, still pauses it. Doc
  Detective answers or continues it directly.
* Bad: Doc Detective owns the interception, URL matching and cleanup that webdriverio handled.
* Bad: this path is Chrome only. A browser that joins `BIDI_BROWSERS` without a DevTools endpoint needs its own.

### Confirmation

* Spike on Chrome 158.0.8127.107, through `getRunner()`. With browser-level and target-level patterns, mocks answered a
  loaded page, a popup, a cross-origin iframe and a worker. Each was opened both before and after the mock. A mocked
  page document worked too.
  With the browser-level pattern alone, the loaded page's request reached the server.
* A before-and-after run on `windows-latest` with Chrome 158: 40 copies of the nine existing Chrome mock tests, 360 in
  all, on two runners. Before (run 47257377443), 30 page loads hung and 9 tests failed both attempts. After (run
  47257405071), none hung and all 360 passed.
* `test/mockRequest.test.js`: an unrelated page URL matches no pattern, and every pattern covers what its mock matches.
  It also covers the answer, continue, order, replacement, failure and cleanup paths.
* `test/core-artifacts/http/mock-request.spec.json`: a mock set after the page loaded and a mocked page document.
  It also covers requests from an iframe, a popup and a worker, next to the ADR 01225 permutations.

## Pros and Cons of the Options

### Option 1: our own `Fetch.enable` with narrow patterns

* Good: removes the pause at its source.
* Bad: a second DevTools client, and code to own.

### Option 2: through the BiDi socket

* Bad: the mapper continues any request paused on its own page sessions, so a mock would race it. It doesn't forward
  events from the browser session, so the pause would never reach us.

### Option 3: arm the intercept after the navigation

* Bad: misses the requests a page makes while it loads, and can't mock the page itself.

### Option 4: more retries or longer timeouts

* Bad: hides the hang and slows every failure. Both attempts already hung in two release runs.

### Option 5: wait for upstream

* Bad: no fix to wait for, and releases stay blocked meanwhile.
