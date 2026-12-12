---
status: accepted
date: 2026-12-09
decision-makers: hawkeyexl
---

# A schema-driven test editor in common, and an element inspector for the recorder

## Context and Problem Statement

ADR 01278 records clicks and typing into a spec. Users review the result in a terminal
checklist (CLI) or a raw JSON text box (extension). Neither lets them reorder or fix a step.
Doc Detective Online edits specs as raw JSON too. Nobody can edit one step's fields with the
schema's help, defaults, and validation.

Users writing a test by hand also ask: "how do I point Doc Detective at *this* element, and what
can I do with it?" Tools like Appium Inspector and Playwright's recorder answer that with a
panel beside the browser.

The audience includes engineers and writers who don't read CSS. They need Doc Detective's
recommended choice first, with the reasoning. Advanced options stay in view, not hidden.

## Decision Drivers

- One test editor for the CLI, the extension, and Doc Detective Online.
- The editor's fields come from the schemas in `doc-detective-common`, and so does its
  validation. A schema change reaches the editor with no editor change.
- The inspector covers every step action, including non-browser ones for mixed-surface tests.
- No new runtime dependencies in the CLI. The browser code is plain JavaScript.
- The CLI's local server can't be driven by other pages on the machine.

## Considered Options

- **A. A framework-free web component, `<dd-test-editor>`, exported by `doc-detective-common`.
  The recorder's page hosts it beside an inspector. The CLI serves that page from a
  token-guarded `127.0.0.1` server in a second Chrome window. The extension shows it in the
  side panel.**
- **B. An editor page in the CLI package only.** Online couldn't reuse it.
- **C. A form library such as rjsf or JSON Forms.** Ties every host to React or a framework,
  and adds a dependency to common.

## Decision Outcome

Chosen option: **A**.

### The test editor, in `doc-detective-common`

`doc-detective-common` exports `doc-detective-common/editor`, an ES module for browsers.
Importing it defines the `<dd-test-editor>` custom element. Its styles live in its shadow root.

| Member | Kind | Effect |
|---|---|---|
| `spec` | property | The spec being edited, a `spec_v3` object. Setting it re-renders. Default `{"tests":[{"steps":[]}]}`. |
| `pick` | boolean attribute | Shows **Pick on the page** beside each element locator. |
| `addStep(step, test = 0, { open = true } = {})` | method | Appends a step to a test. Opens it unless `open` is `false`. |
| `validate()` | method | Returns `{ valid, errors }`, each error `{ path, message }`. |
| `change` | event | After every edit. `detail` is `{ spec, valid }`. |
| `pickrequest` | event | **Pick on the page** was pressed. `detail` is `{ path, resolve }`; call `resolve(locator)` with the picked element's locator. |
| `--dd-editor-fg`, `-bg`, `-border`, `-control-border`, `-muted`, `-accent`, `-error` | CSS custom properties | The editor's colors. Unset, they follow `prefers-color-scheme`, with light and dark defaults. |

The editor shows each test's description and steps. Each step row has a one-line summary
(`describeStep()`), move up, move down, and delete. **Add a step** offers every action in
`step_v3`. A step opens into two views:

- **Fields**, built from the action's schema (`<action>_v3`), then the shared step options from
  `step_v3` (`description`, `stepId`, and the rest under "More options"):
  - A string-or-object `anyOf` becomes a switch, such as **Text or selector** and
    **Locator fields**.
  - `required` fields are marked. An `enum` becomes a list, a boolean a checkbox, a number a
    number field with the schema default as its placeholder.
  - A nested object becomes a group. An open-ended map, such as `elementAttribute`, becomes
    key-value rows. A string list becomes one field per item.
  - The schema's `description` is the field's help text.
  - A shape the form doesn't draw gets a JSON field for that property alone.
- **JSON**, the step as text. It applies when it parses.

Validation uses common's compiled validators, the same ones `validate()` uses. Each error shows
on its field. `anyOf` noise is trimmed as Doc Detective Online trims it. Where a path reports
"must match a schema in anyOf", the per-branch `required` errors under it are dropped.

### The inspector, in the recorder

- `installRecorder()` (ADR 01278) gains `pick()`. The next click on the page selects an element
  instead of acting on it, and emits a `pick` event. The event describes the element: tag, text,
  input type, `href`, safe attributes, and every locator that finds it with its match count.
  Escape cancels. `eventsToSteps()` ignores `pick` events.
- `src/recorder/suggest.ts` exports `suggestUses(element)`. It rates every locator and picks the
  recommended one, the first that matches exactly one element in this order:

  | Locator | Rating | Note |
  |---|---|---|
  | `elementTestId` | Recommended | Test IDs exist for testing and rarely change. |
  | `elementId` | Good | Stable unless the page generates IDs. |
  | `elementText` | Readable | Breaks when the wording changes. A docs test often wants that. |
  | `elementAria` | Good | The accessible name screen readers announce. |
  | `selector` `tag[name=…]` | Good | Form field names rarely change. |
  | `elementClass` | Fragile | Styling classes change often. |
  | `selector` (CSS path) | Fragile | Breaks when the page structure changes. |

  A locator that matches more than one element adds "Matches N elements, so Doc Detective uses
  the first." In the CLI, each match count comes from the runner's `findElementByCriteria`. It
  counts the elements that locator finds on the live page when the pick drains, as for recorded
  locators (ADR 01278). So "matches 1" means a `find` step finds that element alone. A
  hidden twin doesn't count, and an `aria-label` counts every element with that accessible name.
  The extension has no WebDriver session, so it shows the page's own count.
- The recorder page has two tabs: **Steps** hosts `<dd-test-editor pick>`, and **Inspect** is
  the inspector. After a pick, the inspector shows the element and **Ways to find it**. That's
  the table above, as a choice every action uses. Below it are a search box and every action,
  grouped. Actions
  that don't fit the element stay listed, disabled, with the reason, such as "Text fields only".

  | Group | Actions |
  |---|---|
  | Check | `find`, with `elementText`, `elementAttribute`, or `timeout` |
  | Act on it | `click` (left, right, press and hold), `type`, `upload`, `dragAndDrop`, `find` with `moveTo`, `swipe` |
  | Capture for the docs | `screenshot` (element `crop` or page), `annotate` (outline, callout, blur), `record`, `stopRecord` |
  | Page and session | `goTo`, `checkLink`, `saveState`, `loadState`, `saveCookie`, `loadCookie`, `mockRequest`, `runBrowserScript` |
  | Beyond the browser | `runShell`, `runCode`, `httpRequest`, `checkFile`, `loadVariables`, `includeSteps`, `startSurface`, `closeSurface`, `wait` |

  The selected action shows its reason, its step as JSON, and **Add this step**. Drag and drop
  asks for a second pick, the drop target. An action with no element to fill starts from its
  schema's first example.

### CLI

`doc-detective record <url>` opens the recorder page by default when it can prompt:

| Flag | Type | Default | Effect |
|---|---|---|---|
| `--no-editor` | boolean | editor on | Review in the terminal checklist instead of the Recorder window. |

The terminal flow of ADR 01278 runs instead with `--no-editor`, `--yes`, `--no-input` (or
`DOC_DETECTIVE_NO_INPUT`), or when stdout isn't a TTY.

With the Recorder window:

- The CLI serves it on `127.0.0.1` at a random port. API calls need a random per-run token,
  which only the window's URL carries. Any other API request gets `403`.
- Security: the page reads the token, keeps it in its tab's `sessionStorage` for reloads, and
  removes it from the address bar and history. Every response sends `Referrer-Policy: no-referrer`.
  The API refuses, with `403`, any request whose `Host` isn't the server's own `127.0.0.1:<port>`.
  It also refuses an `Origin` from elsewhere, or a `Sec-Fetch-Site` other than `same-origin` or
  `none`. A page opened during the recording therefore can't call the API, even with the token.
- The page window takes the left 60% of the screen, and the Recorder window the right 40%. Both
  are in the same Chrome session.
- Steps the Recorder adds, recorded or added from the inspector, arrive collapsed, one summary
  line each, such as `Click “Save”`. A step opens only when the user opens it, so the list stays
  in view while recording. A step from the editor's own **Add a step** opens, to be filled in.
- The steps column fills the window's width, up to `72rem`.
- **Save** validates the spec against `spec_v3`, writes it to `--output`, and ends the
  recording. An empty spec shows `Couldn't save: the test has no steps.` An invalid one shows
  `Couldn't save: the test isn't valid. <first schema error>.`
- Enter in the terminal, or closing the page window, ends the recording. The CLI saves the
  editor's current steps, edits included. Closing only the Recorder window keeps recording, and
  keeps the edits made so far.

Messages (stderr unless noted):

| When | Message | Exit |
|---|---|---|
| Recording starts with the editor (not with `--quiet`) | `Recording. Click and type in Chrome, and edit the test in the Recorder window. Save there, or press Enter here, to finish.` | none |
| The Recorder window can't open | `Couldn't open the Recorder window, so review the steps here when you stop.` Then the terminal flow. | none |
| Saved | stdout, as in ADR 01278 | 0 |
| Nothing to save | as in ADR 01278 | 1 |
| `--output` exists | as in ADR 01278 | 2 |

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

The toolbar button opens the browser's side panel with the recorder page (Chrome `side_panel`,
Firefox `sidebar_action`). The panel replaces the popup. It adds **Start recording** and
**Stop**, and **Save** downloads `recording.spec.json`. **Pick an element** works whether or not
a recording is running. The panel adds recorded steps to the editor as they arrive, so edits
made while recording are kept and the editor stays editable. When Start or Stop fails, the
panel shows the worker's message, such as "Couldn't start recording on this page. Reload the
page, then click Start recording again." When the worker can't be reached, it shows "Couldn't
reach the recorder. Close the side panel and open it again."

### Consequences

- Good: Online, the CLI, and the extension edit tests with one component.
- Good: the form follows the schemas, so new actions and fields appear without editor work.
- Good: users see why a locator is recommended. Fragile options are labeled, not hidden.
- Neutral: the editor module carries common's compiled validators, a few megabytes. Hosts load
  it only where they edit.
- Neutral: the CLI runs a short-lived local HTTP server during `record`.
- Bad: the Recorder window shares the page's Chrome session, so the page window must stay the
  session's current window. A page that opens a new tab isn't followed, as in ADR 01278.

### Confirmation

- `src/common/test/editor.test.js`: the form model built from schemas (variants, required,
  enums, defaults, maps, lists, the JSON fallback), error trimming, and `describeStep()`.
- `test/recorder-editor-e2e.test.js`: in Chrome, `<dd-test-editor>` renders a spec, edits a
  field, shows a schema error on that field, and emits `change`. It also covers `pickrequest`.
- `test/recorder-suggest.test.js`: ratings, order, the recommended locator, and every suggested
  step validates against `spec_v3`.
- `test/recorder-server.test.js`: token guard, cross-origin refusal, `Referrer-Policy`, static
  files, state, pick requests, drafts, and save messages.
- `test/recorder-page-e2e.test.js`: in Chrome, the recorder page takes the token out of its URL
  and still works after a reload. It shows recorded steps, inspects a pick, adds a step, and
  saves through the server.
- `test/recorder-command.test.js`: editor default and skip rules, save from the editor, Enter
  saving the draft, the fallback message, window placement, and a closed page window.
- `test/recorder-e2e.test.js`: `pick()` describes the clicked element without clicking it.
- `test/recorder-extension.test.js`: the build ships the recorder page, the editor module, and
  the side panel manifest.
- Fixture `test/core-artifacts/cli/record.spec.json` covers `--no-editor`.

## Pros and Cons of the Options

### A. Web component in common

- Good: every host, any framework, one editor.
- Good: the schemas and validators it needs already live in common.
- Bad: common gains browser code and a bigger package.

### B. Editor page in the CLI only

- Bad: Online would need its own editor.

### C. A form library

- Bad: a framework dependency for every host, and generic forms that don't know Doc Detective's
  string-or-object shorthands.
