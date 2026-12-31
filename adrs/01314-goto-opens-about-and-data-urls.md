---
status: accepted
date: 2026-12-20
decision-makers: hawkeyexl
---

# `goTo` opens `about:` and `data:` URLs

Amends [ADR 01286](01286-goto-opens-file-urls.md). Fixes issue #700.

## Context and Problem Statement

`goTo` adds `https://` to any URL that doesn't contain `://`. That's how a variable that resolves to a bare host,
such as `$BASE_URL` set to `localhost:8092`, becomes a URL the browser can open. It also turns `about:blank` into
`https://about:blank`. A test that blanks a tab between steps then lands somewhere meaningless, and the failure
shows up later as a confusing `find`.

Skipping the prefix for anything shaped like a scheme doesn't work. The schema refuses `about:blank`, so the step
would fail validation instead. And `localhost:8092` is shaped like a scheme too.

There's a second trap. The runner treats `data:,` as the sign of a navigation that never took (ADR 01084): it
retries and then fails. A step that asks for `data:,` would fail that way.

## Decision Drivers

- `about:blank` is a reasonable way to reset a tab, and a `data:` URL loads a small page with no server.
- A bare host from a variable must still get `https://`.
- Don't accept a URL that has no meaning as a page to open (ADR 01286's driver).

## Considered Options

- **A. Accept `about:` and `data:` in `goTo`'s pattern, and skip the prefix for those two schemes only.**
- **B. Also accept `blob:`, `view-source:`, and `javascript:`, as issue #700 listed.**
- **C. Skip the prefix for any `scheme:` value.**

## Decision Outcome

Chosen option: **A**, because `about:` and `data:` are complete pages a browser opens from a fresh tab, and an
allow-list keeps a bare host working.

### Interface

`goTo_v3`'s `pageUrl` pattern adds `about:` and `data:`:

```text
^(https?://|file://|about:|data:|/(?!/)|\$[A-Za-z0-9_]+|\$\$(matrix|with)\.[A-Za-z0-9_]+)
```

| Value | `goTo` | `checkLink` and `httpRequest` |
| --- | --- | --- |
| `about:blank` | Valid, opened as written | Invalid |
| `data:text/html,<h1>Hi</h1>`, `data:,` | Valid, opened as written | Invalid |
| `$BASE_URL/docs` that resolves to `localhost:8092/docs` | Valid, opens `https://localhost:8092/docs` | Valid |
| `blob:…`, `view-source:…`, `javascript:…` | Invalid | Invalid |

```json
{ "goTo": "about:blank" }
```

- The runner skips the `https://` prefix for a URL that starts with `about:` or `data:`. Everything else without
  `://` still gets it.
- A step whose URL is `data:,` passes once the browser is there. The blank-document retry and its failure
  (ADR 01084, ADR 01088) apply only when the step asked for some other page.
- A later step can fail with the session left on `data:,`. The context retry for that (ADR 01084)
  is skipped when the last navigation in that tab of the primary session asked for `data:,`. `goTo` notes the tab on
  the session it navigates, just before it navigates. So a `goTo` in another tab or session, or one that failed before
  navigating, doesn't count.
- `params` still append to the URL as written, as for any URL.

### Consequences

- Good, because `about:blank` resets a tab, and a spec can load inline HTML with no server.
- Good, because a bare host from a variable still opens over `https://`.
- Neutral, because the schema matches the scheme in lowercase only, as it does `http://` and `https://`.
- Bad, because `blob:` and `view-source:` users still can't open those URLs. A `blob:` URL only exists inside the
  page that made it, and a `javascript:` URL runs a script rather than opening a page; `runBrowserScript` covers
  that. They can be added if someone needs them.

### Confirmation

- Schema tests in `src/common/test/validate.test.js`: `goTo` accepts `about:blank`, `data:,` and a `data:text/html`
  URL in both forms; `checkLink` and `httpRequest` refuse them; `blob:`, `view-source:` and `javascript:` are refused.
- Unit tests in `test/goTo.test.js`: `about:blank` and a `data:` URL reach the driver unchanged, and
  `localhost:8092/x` still becomes `https://localhost:8092/x`.
- A unit test in `test/goTo-unnavigated.test.js`: a step for `data:,` passes without a retry.
- The `navigation/goTo-non-network.spec.json` fixture opens `about:blank` and checks `location.href`, opens `data:`
  URLs in both forms, and opens `data:,`.

## Pros and Cons of the Options

### A. `about:` and `data:` only

- Good, because both are pages a browser opens directly.
- Bad, because the list may need to grow.

### B. Also `blob:`, `view-source:`, `javascript:`

- Good, because it covers every scheme the issue named.
- Bad, because a `blob:` URL can't exist before the page that makes it, `view-source:` is browser-specific, and a
  `javascript:` URL is a script, not a page.

### C. Any `scheme:` value

- Good, because it needs no list.
- Bad, because `localhost:8092/x` would lose its `https://` and fail to open.
