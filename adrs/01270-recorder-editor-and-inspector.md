---
status: accepted
date: 2026-12-09
decision-makers: hawkeyexl
---

# Recorder test editor and element inspector, shared by the CLI and the extension

## Context and Problem Statement

ADR 01269 records clicks and typing into a spec. Users review the result in a terminal
checklist (CLI) or a raw JSON text box (extension). Neither lets them reorder or fix a step, and
neither answers the question users ask most while writing a test by hand: "how do I point Doc
Detective at *this* element, and what can I do with it?" Tools like Appium Inspector and
Playwright's recorder answer it with a panel beside the browser.

The audience includes engineers and writers who don't read CSS. They need Doc Detective's
recommended choice first, with the reasoning, and the advanced options in view rather than
hidden behind a toggle.

## Decision Drivers

- One editor page. The CLI and the extension show the same page; only the transport differs.
- Recommendations come from one pure, testable function, and every step it suggests validates
  against `spec_v3`.
- No new runtime dependencies: `node:http`, plain browser JavaScript, the existing runner.
- The editor's local server can't be driven by other pages on the machine.

## Considered Options

- **A. A static editor page (`src/recorder/ui/`) that talks to a host object (`window.ddHost`).
  The CLI serves it from a token-guarded `127.0.0.1` server and opens it as a second Chrome window
  beside the page; the extension shows it in the browser's side panel.**
- **B. A terminal UI (TUI) for the CLI and a separate extension page.** Two editors to keep in
  step, and a TUI can't show a picked element well.
- **C. Open the editor in the user's default browser.** Puts the editor in a different browser
  from the page under test, with no reliable placement beside it.

## Decision Outcome

Chosen option: **A**.

### Shared pieces

- `installRecorder()` (ADR 01269) gains `pick()`: the next click on the page highlights and
  selects an element instead of acting on it, and emits a `pick` event describing it: tag, text,
  role, input type, `href`, safe attributes, and every locator that finds it with its match count.
  Escape cancels. `eventsToSteps()` ignores `pick` events.
- `src/recorder/suggest.ts` exports two self-contained functions:
  - `suggestUses(element)` returns the recommended locator, every locator with a rating and a
    note, recommended steps, and more steps.
  - `describeStep(step)` returns a one-line, plain-language summary of a step.
- `src/recorder/ui/editor.html` and `editor.js` are the editor. Two panes:
  - **Steps**: the test description and one row per step, with a plain-language summary,
    move up, move down, edit (the step's JSON, validated as JSON on apply), and delete.
    Recorded steps arrive live; a step the user edited is never overwritten by later recording.
    The whole spec shows as JSON below the list.
  - **Inspect**: **Pick an element**, then the picked element's summary and three groups, all
    visible:
    1. **Recommended**: check it's on the page (`find`), then click it, or type into it for a
       text field. Each has **Add step**.
    2. **Ways to find it**: every locator, best first, with its match count and a note:

       | Locator | Rating | Note |
       |---|---|---|
       | `elementTestId` | Recommended | Test IDs exist for testing and rarely change. |
       | `elementId` | Good | Stable unless the page generates IDs. |
       | `elementText` | Readable | Breaks when the wording changes, which a docs test may want to catch. |
       | `elementAria` | Good | The accessible name screen readers announce. |
       | `selector` `tag[name=…]` | Good | Form field names rarely change. |
       | `elementClass` | Fragile | Styling classes change often. |
       | `selector` (CSS path) | Fragile | Breaks when the page structure changes. |

       A locator matching more than one element adds "Matches N elements, so Doc Detective uses
       the first." Each row has **Add find step**.
    3. **More options**: check its text too (`find` with the best locator plus `elementText`),
       wait longer (`timeout: 10000`), scroll to and click in one step (`moveTo`, `click`),
       screenshot only this element (`screenshot.crop`), and, for a link, check that the link
       works (`checkLink`).
    4. **Every other browser action**, so the inspector can build any browser step, not only
       the common ones. An action that doesn't fit the picked element stays listed, disabled,
       with the reason (for example "Text fields only"):

       | Group | Actions |
       |---|---|
       | Check | `find`, with `elementText`, `elementAttribute`, or `timeout` |
       | Act on it | `click` (left, right, press-and-hold `duration`), `type`, `upload` (file inputs), `dragAndDrop` (a second pick chooses the drop target), `find` with `moveTo`, `swipe` |
       | Capture for the docs | `screenshot` (element `crop` or whole page), `annotate` (outline, badge, callout, blur), `record` and `stopRecord` |
       | Page and session | `goTo` (the current URL), `checkLink` (links), `saveState`, `loadState`, `saveCookie`, `loadCookie`, `mockRequest`, `runBrowserScript`, `wait` |

       The panel's layout is chosen from the design review on the canvas linked in the PR.
- The recommended locator is the first locator that matches exactly one element, in the table's
  order; that's the order the recorder already uses.

### CLI

`doc-detective record <url>` opens the editor by default when it can prompt:

| Flag | Type | Default | Effect |
|---|---|---|---|
| `--no-editor` | boolean | editor on | Review in the terminal checklist instead of the editor window. |

The editor is skipped, and the ADR 01269 terminal flow runs, with `--no-editor`, `--yes`,
`--no-input` (or `DOC_DETECTIVE_NO_INPUT`), or a non-TTY stdout.

With the editor:

- The CLI serves the editor on `127.0.0.1` at a random port. API calls need a random per-run
  token, which only the editor URL carries; any other request to the API gets `403`.
- The page window takes the left 60% of the screen and the editor window the right 40%, in the
  same Chrome session.
- **Save** in the editor validates the spec against `spec_v3`, writes it to `--output`, and ends
  the recording. An invalid spec isn't written; the editor shows
  `Couldn't save: the test isn't valid. <first schema error>.` A spec with no steps shows
  `Couldn't save: the test has no steps.`
- Enter in the terminal, or closing the page window, ends the recording and saves the editor's
  current steps, edits included. Closing only the editor window keeps recording; the edits made
  so far are kept.

Messages (stderr unless noted):

| When | Message | Exit |
|---|---|---|
| Recording starts with the editor (not with `--quiet`) | `Recording. Click and type in Chrome, and edit the test in the Recorder window. Save there, or press Enter here, to finish.` | — |
| The editor window can't open | `Couldn't open the Recorder window, so review the steps here when you stop.` Then the terminal flow. | — |
| Saved | stdout, as ADR 01269 | 0 |
| Nothing to save | as ADR 01269 | 1 |
| `--output` exists | as ADR 01269 | 2 |

Invocation ladder:

```console
$ npx doc-detective record https://example.com
Recording. Click and type in Chrome, and edit the test in the Recorder window. Save there, or press Enter here, to finish.
Saved 3 steps to `/work/recording.spec.json`. Run them with `npx doc-detective run /work/recording.spec.json`.

$ npx doc-detective record https://example.com --no-editor
Recording. Click and type in Chrome, then press Enter here or close Chrome to stop.
? Steps to keep …
Saved 3 steps to `/work/recording.spec.json`. …

$ npx doc-detective record https://example.com -o login.spec.json --replay --quiet --json
{"output":"/work/login.spec.json","steps":3}
… the replay's run output …

$ npx doc-detective record --no-editor
error: missing required argument 'url'          # exit 2
```

### Extension

The toolbar button opens the browser's side panel with the editor (Chrome `side_panel`, Firefox
`sidebar_action`), replacing the popup. The panel adds **Start recording** and **Stop**, and
**Save** downloads `recording.spec.json`. **Pick an element** works whether or not a recording
is running.

### Consequences

- Good: one editor and one recommendation engine for both surfaces, tested once.
- Good: users see why a locator is recommended, and the fragile options are labeled, not hidden.
- Neutral: the CLI now runs a short-lived local HTTP server during `record`.
- Bad: the CLI's editor window lives in the same Chrome session, so the page window must stay
  the session's current window. A page that opens a new tab or window isn't followed (as in
  ADR 01269).

### Confirmation

- `test/recorder-suggest.test.js`: ratings, order, the recommended locator, and every suggested
  step validates against `spec_v3`; `describeStep()` summaries.
- `test/recorder-server.test.js`: token guard, static files, state, pick requests, drafts, and
  save validation messages.
- `test/recorder-command.test.js`: editor default and skip rules, save from the editor, stop
  with Enter saving the draft, the fallback message, window placement, and a closed page window.
- `test/recorder-e2e.test.js`: in Chrome, `pick()` describes the clicked element without
  clicking it, and the editor page renders recorded steps, adds an inspector step, and saves.
- `test/recorder-extension.test.js`: the build ships the editor and the side panel manifest.
- Fixture `test/core-artifacts/cli/record.spec.json` covers `--no-editor`.

## Pros and Cons of the Options

### A. Shared static editor with a host object

- Good: one page, two thin transports.
- Good: the Chrome window sits beside the page, like Appium Inspector.
- Bad: a local server needs a token guard.

### B. TUI plus a separate extension page

- Bad: two editors, and a terminal can't show element details well.

### C. Default browser

- Bad: a different browser from the page, with no placement control.
