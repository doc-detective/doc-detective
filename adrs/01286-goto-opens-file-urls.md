---
status: accepted
date: 2026-12-12
decision-makers: hawkeyexl
---

# `goTo` opens `file://` URLs

Amends [ADR 01174](01174-one-url-pattern-and-one-header-shape.md) for `goTo` only.

## Context and Problem Statement

ADR 01174 gave `goTo`, `checkLink`, and `httpRequest` one URL pattern. A value matches if it's an absolute `http://` or `https://` URL, or a
path that starts with one `/`. It also matches if it starts with a variable or a `$$matrix.<key>` or `$$with.<key>`
reference. A `file://` URL matches none of these. That means a spec can't open a local HTML file. Examples are a built docs
page, a prototype, or a test page that sits next to the spec.

The same rule breaks `inspect`. `doc-detective inspect "file:///C:/x/page.html" --stdio` builds the step
`{"goTo": "file:///C:/x/page.html"}` to open the page. Validation rejects it, so the session starts with nothing
open and no `goTo` step. The Recorder window has the same gap: a navigate to a `file:` page records a `goTo` that
the saved spec can't run.

Chrome and Firefox open `file://` URLs through WebDriver, and the runner already treats one as absolute: it
doesn't join `origin`, and it doesn't prefix `https://`. Only the schema refuses it.

## Decision Drivers

- A local page is a common thing to document and test, and `inspect` should be able to start on one.
- `checkLink` checks an HTTP status code, and `httpRequest` sends an HTTP request. A file has neither.
- One shared pattern stays the source of truth for what a web URL is (ADR 01174).
- Don't loosen what's accepted beyond what has a meaning.

## Considered Options

- **A. `goTo` alone also accepts absolute `file://` URLs.** `checkLink` and `httpRequest` keep the shared http(s)
  pattern.
- **B. All three accept `file://` URLs.**
- **C. Refuse `file://` URLs in `inspect` with a message, and leave the schema as it is.**

## Decision Outcome

Chosen option: **A**, because a browser can open a file, but a file has no status code to check and takes no
HTTP request.

### Interface

`goTo_v3` gets its own URL component, `components.schemas.pageUrl`. It extends the shared `url` pattern with
`file://`:

```text
^(https?://|file://|/(?!/)|\$[A-Za-z0-9_]+|\$\$(matrix|with)\.[A-Za-z0-9_]+)
```

`goTo`'s string form and its object form's `url` reference `pageUrl`. `checkLink` and `httpRequest` keep
referencing `url`, unchanged.

`goTo` accepts:

| Value | Valid for `goTo` | Valid for `checkLink` and `httpRequest` |
| --- | --- | --- |
| `https://example.com/docs`, `http://localhost:8080` | Yes | Yes |
| `file:///C:/docs/page.html`, `file:///home/me/docs/page.html` | Yes | No |
| `file://server/share/page.html` (a UNC path) | Yes | No |
| `/docs` (joined to `origin`) | Yes | Yes |
| `$PAGE_URL`, `$BASE_URL/docs`, `$$matrix.url` | Yes | Yes |
| `file:docs/page.html`, `file:/docs/page.html` | No | No |
| `//example.com`, `example.com`, `docs/page.html` | No | No |

The string form:

```json
{ "goTo": "file:///C:/docs/page.html" }
```

The object form:

```json
{ "goTo": { "url": "file:///C:/docs/page.html", "params": { "lang": "en" } } }
```

- `origin` and the config's `originParams` don't apply to a `file://` URL. They apply only to a path, as for any
  absolute URL.
- `params` appends to a `file://` URL's query, as it does to any URL. The example opens
  `file:///C:/docs/page.html?lang=en`.
- A `file://` URL that names no file fails the step as any page that doesn't load does. There's no new message.

An absolute path is tied to one machine, so a spec that runs elsewhere takes the URL from a variable:

```json
{
  "tests": [
    {
      "steps": [
        { "goTo": "$PAGE_URL" },
        { "find": "Welcome" }
      ]
    }
  ]
}
```

`inspect` takes a `file://` URL as its `[url]` argument, in the window and with `--stdio`:

```bash
doc-detective inspect "file:///C:/docs/page.html" --stdio
```

The session opens the page, and `{"op":"steps"}` lists `{"goTo": "file:///C:/docs/page.html"}` first. In the
Recorder window, a navigate to a `file:` page records a `goTo` with its URL.

The schema descriptions for `goTo` say it takes `file://` URLs. The `goTo` action page says so too, with the
portability note.

### Consequences

- Good, because a spec can test a local page, and `inspect` can start on one.
- Good, because `checkLink` and `httpRequest` keep refusing a URL they can't check.
- Bad, because an absolute `file://` path in a spec only works on machines with the same path. A variable, such as
  `$PAGE_URL`, set per machine or computed in a `runShell` step, avoids that.
- Neutral, because a variable that expands to a `file://` URL in `checkLink` or `httpRequest` still passes the
  schema, which sees only the variable. It fails at run time, as before.

### Confirmation

- Schema tests in `src/common/test/validate.test.js`: `goTo` accepts `file://` URLs in both forms; `checkLink` and
  `httpRequest` still refuse them; `file:` without `//` and `//x` are refused.
- Unit tests show the runner treats a `file://` URL as absolute: no `origin` join, no `https://` prefix, `params`
  appended.
- `inspect` tests show a `file://` URL opens and records a `goTo`.
- The `navigation/goTo-file.spec.json` fixture opens a repo HTML file through a computed `$PAGE_URL`, and the
  `cli/inspect-file.spec.json` fixture shows `inspect <file URL> --stdio` lists the `goTo`.

## Pros and Cons of the Options

### A. `goTo` alone accepts `file://`

- Good, because it covers what a browser can open and nothing more.
- Bad, because `goTo` and the other two now have different URL rules, which the docs must say.

### B. All three accept `file://`

- Good, because there's still one URL rule.
- Bad, because `checkLink` and `httpRequest` would accept a URL they can only fail on.

### C. Refuse in `inspect`

- Good, because nothing in the schema changes.
- Bad, because a local page still can't be tested or inspected.
