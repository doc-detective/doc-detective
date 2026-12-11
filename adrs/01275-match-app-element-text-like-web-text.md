---
status: accepted
date: 2026-12-10
decision-makers: doc-detective maintainers
---

# Match app element text like web text: regex, whitespace, and invisible characters

## Context and Problem Statement

On an app surface, `find`, `click`, `type`, and `waitUntil.find` compile the element criteria into
one native locator (ADR 01021 and its platform siblings). Each value lands in an XPath string
literal, so the driver compares it raw against the element's attribute. Driving `doc-detective
inspect --stdio` against Windows apps showed three ways that breaks what the schema and the browser
promise:

1. **Regex doesn't work.** The schema says `elementText`, `elementId`, `elementTestId`, and
   `elementAria` take a `/pattern/`. On a page they do. On an app, `{"elementText": "/Display is/"}`
   compiles to `//*[@Name="/Display is/"]` and never matches.
2. **Text the inspector shows isn't text `find` matches.** Some apps put Unicode format characters
   in their accessible names. Bidirectional marks and isolates (U+200E, U+200F, U+202A–U+202E,
   U+2066–U+2069), zero-width characters, and the byte-order mark are common. They're invisible
   in `query` output and in any terminal, so an author copies `Display is 1` and the raw literal
   comparison fails against the marked-up name. Web text matching already ignores differences an
   author can't see: it collapses whitespace (ADR 01061).
3. **A miss doesn't say what was there.** A find that combined `elementId` with `elementText`
   failed after a two-app inspect session with only the criteria and the locator in the message.
   The element existed. Its text didn't match, and nothing said what its text was. The run that
   failed couldn't be reproduced in seven later runs on the same machine. Typing on Windows goes
   through the foreground window (NovaWindows focuses the element, then sends keys), so a window
   that takes focus mid-step can swallow keystrokes. The step passes, and only the later `find`
   notices.

## Decision Drivers

- The schema's promise holds on every surface: a `/pattern/` is a regex wherever the field is.
- What the inspector shows is what `find` matches. `suggest` counts agree with `find`.
- A plain-text find that matches raw stays as fast as it is now: no extra driver round trip.
- One rule for all four app platforms. Each keeps its own attribute mapping.
- A miss explains itself when the element is there and only its text differs.

## Considered Options

1. Resolve text and patterns against the page source, then compile a locator from the raw values
   that match.
2. Find candidates with the non-text criteria, then read each candidate's text attribute and
   filter in Node.
3. Compile to XPath functions (`contains()`, `translate()`, `normalize-space()`) and drop regex on
   apps.

## Decision Outcome

Chosen option: **1, resolve against the page source**, because it costs one `getPageSource` call
per poll no matter how many elements the tree holds, and it works through every driver's XPath
unchanged.

### Behavior

- **Regex.** A `/pattern/` in `elementText`, `elementId`, `elementTestId`, or `elementAria` (the
  string form or the object form's `name`) is a JavaScript regular expression on every app
  platform. The runner reads the page source. It collects the attribute values that field maps to
  on that platform and keeps those the pattern matches. Then it compiles the usual locator with
  those raw values as alternatives, such as `//*[@AutomationId="CalculatorResults" and (@Name="a"
  or @Name="b")]`. A pattern tests the value with invisible format characters removed. Whitespace
  stays as it is, the same as a web regex (ADR 01061).
- **Plain text.** A plain `elementText`, or an `elementAria` name, first matches raw, as before.
  When that finds nothing, the runner compares again after it removes invisible format characters
  and collapses whitespace on both sides. That's the ADR 01061 rule plus the invisible
  characters.
- **Invisible format characters** means U+00AD, U+200B–U+200F, U+202A–U+202E, U+2060–U+2064,
  U+2066–U+2069, and U+FEFF.
- **Ids stay exact.** A plain `elementId` or `elementTestId` compares raw, and a lone one keeps
  its fast path (Windows accessibility id, Android `id`).
- **Polling.** A find that resolves against the page source re-reads it every 500 ms until the
  step's `timeout`. On a mobile surface, auto-scroll keeps its bounds (phase A6).
- **The inspector's `query` and `suggest`** count matches through the same resolution, so their
  counts agree with `find`.
- **Misses.** When a find names an id and text, and an element has that id but not that text, the
  failure adds the text it has: ``The element with `elementId` `statusLabel` has the text "Signed
  in as kitt".``

No config, flag, or schema change.

### Consequences

- Good: regex works on apps as the schema says. `/^Display is \d+$/` is the natural way to check a
  value.
- Good: text copied from `query` matches, whatever invisible marks the app adds.
- Good: a near miss names the text that was there, so lost keystrokes or stale state show up in
  the message.
- Neutral: a regex or a text-normalized find reads the whole page source on each poll. That costs
  more on big trees than one XPath query. A raw-matching plain-text find never reads it.
- Bad: a plain-text find whose only match needs normalizing waits one poll longer than a raw match.

### Confirmation

- Unit tests in `test/app-surface.test.js` cover pattern and normalized resolution on Windows,
  macOS, and Android (attribute names, alternatives, the id fast path), the polling, and the
  near-miss message. Android is covered by unit tests only.
- The `apps` fixture `app-text-matching.spec.json` runs regex and plain finds against Character
  Map on Windows, and Calculator's display where Calculator is installed.

## Pros and Cons of the Options

### 1. Resolve against the page source

- Good: one driver call per poll, whatever the tree size.
- Good: the compiled locator is ordinary XPath, so every driver runs it.
- Bad: a candidate value that appears on several elements matches all of them. That's correct,
  because each one matches the criterion.

### 2. Filter candidates by attribute in Node

- Good: no XML parsing.
- Bad: one driver call per candidate. `{"elementText": "/x/"}` alone makes every element a
  candidate, so a big tree takes seconds per poll.

### 3. XPath functions

- Good: no page source read.
- Bad: XPath 1.0 has no regex, so the schema's promise stays broken.
- Bad: `translate()` can't strip characters reliably through every driver's XPath implementation.
