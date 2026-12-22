---
status: accepted
date: 2026-12-09
decision-makers: hawkeyexl
---

# Record browser interactions into a test, from the CLI and a browser extension

## Context and Problem Statement

Writing a browser test by hand means finding a selector for every element and typing each step.
The Doc Detective Companion extension (`doc-detective/companion`, mothballed in 2024) found CSS
selectors and could sketch steps. But it lived in its own repository and emitted the retired v2
step shape, with an `action` property naming the step. It never got its planned "build tests
from browser interactions" feature. Doc Detective Online is a separate product and doesn't own this.

How do users capture clicks and typing on a page they name, from the CLI and the browser? The
result must be a v3 test they can save, edit, and replay.

## Decision Drivers

- One capture implementation. The CLI and the extension must emit the same steps for the same
  interactions.
- Replay uses the existing runner unchanged. A recording is an ordinary spec file.
- No new runtime dependencies. Reuse `getRunner()` (managed Chrome, Appium, WebDriver classic).
- Don't capture secrets: password values never reach the spec.

## Considered Options

- **A. Shared recorder module in this repo; CLI injects it over WebDriver classic; extension
  loads it as a content script.**
- **B. CLI launches Chrome with the extension loaded (`--load-extension`) and the extension
  posts events to a local server.** Branded Chrome 137+ ignores `--load-extension`, and the
  extension would become a hard CLI dependency.
- **C. CLI streams events over WebDriver BiDi (`addInitScript`).** Only Chrome sessions have
  BiDi (ADR 01219), and a stream needs a live socket the polling loop doesn't.
- **D. Revive `companion` as-is in its own repo.** Keeps v2 steps and a separate code base.

## Decision Outcome

Chosen option: **A**.

- `src/recorder/capture.ts` exports `installRecorder()`, a self-contained browser function. It
  listens for clicks, text input, and Enter/Tab/Escape, and picks a locator for each target. In
  order of preference: `data-testid` → `elementTestId`, unique `id` → `elementId`, short unique
  visible text of a button or link → `elementText`, `aria-label` → `elementAria`, otherwise a
  unique CSS path → `selector`. It buffers raw events in `sessionStorage`, so a same-origin
  navigation doesn't drop them. Each page load records a `navigate` event.
- `src/recorder/steps.ts` exports `eventsToSteps()`, a pure, self-contained function that turns
  the event list into v3 steps:
  - The first `navigate` becomes `goTo`. A later `navigate` is dropped only when the event right
    before it navigates by itself. The capture marks that event `navigates: true`. That's a click
    on a link with a real `href`, or on a submit control in a form. It's also Enter on a focused
    link or submit control. Enter in a form's input counts only when HTML's implicit submission
    would submit the form. The form's default button decides when it has one. Without one, the
    form submits only when it has exactly one field that blocks implicit submission. The capture
    records such an event after the page's handlers run. If a handler canceled it, or the click
    or submit it set off, the flag is `false`. The event must also be recent. Every event
    carries `at`, the page's `Date.now()`. The navigate must come within 10 seconds of the click
    or Enter. Every other navigate becomes `goTo`, such as a timer redirect after typing. So does
    one that no page opened: it has no referrer, or it's a reload or back/forward. So a link
    click stays a `click`. An address-bar navigation replays as `goTo` even after an
    interaction, as does a cross-origin click whose event the unload lost. A link with
    `rel="noreferrer"` replays as its `click` and a redundant `goTo` to the same page. A plain
    button whose script navigates replays as its `click` and a `goTo` that reopens the page the
    click led to. A link or submit control whose handler navigates elsewhere replays as its
    `click` only: replay reruns the click and its handler. Event lists with neither `navigates`
    nor `at` keep the earlier rule, where any click or Enter right before a navigate drops it.
  - Consecutive input into the same field collapses to one `type` step with the field's final
    value. A following Enter/Tab/Escape folds into that step's `keys` (`$ENTER$` etc.).
  - `type` clicks its field and types after what it holds, and has no portable "clear" key.
    `$CLEAR$` doesn't empty a field in Chrome, and select-all is Ctrl+A or Cmd+A depending on the
    OS. So each input event carries `before`, the length of the field's text before the edit. A
    `type` step for a field that held `n` characters starts with `n` `$DELETE$` and `n`
    `$BACKSPACE$` keys, which empty it wherever the click puts the caret. This covers a pre-filled
    field, a later edit of a field typed earlier, and a clear. A field cleared to empty keeps a
    step of only those keys. Input that leaves an empty field empty adds no step.
  - Enter/Tab/Escape outside a text field becomes a `type` step with no element, which presses
    the key wherever focus is. A located step would click the element first, activating a button
    that was only focused.
  - Password fields record `$PASSWORD` instead of the value, so replay reads the `PASSWORD`
    environment variable. ADR 01272 amends this: the first password field types `$PASSWORD`, and
    each later one gets its own variable, named from the field.
  - Typed text that holds a `$` becomes separate `keys` entries, with each `$` alone. So typing
    `$HOME$` replays the text, not the Home key, and `$PATH` isn't replaced by the variable.
- The CLI command `doc-detective record <url>` opens headed Chrome through `getRunner()` and
  navigates. Where no display is available, `getRunner()` falls back to headless. It
  registers `installRecorder` with BiDi `script.addPreloadScript` for the top frame, so the
  capture listens from the start of each document. A preloaded page sends each event to the CLI
  over a BiDi channel (`script.message`) as it happens. So nothing waits in `sessionStorage`,
  which a form posted to another origin would leave behind. Channel events keep the element
  references the locator check needs; only the extension drops them. The CLI also polls every
  250 ms. It keeps the sent events before it drains, so a failed drain can't lose them. It
  checks their locators, drains the page's buffer, and injects `installRecorder` when the page
  lacks the recorder. That covers a session without BiDi and a document the preload missed, such
  as one that loaded before it was registered. Runner Chrome sessions always have BiDi
  (ADR 01219), so the channel is the normal path. If it can't be opened, the CLI keeps
  recording through the page buffer. It then prints this line, unless `--quiet`:
  `Couldn't open the event channel to Chrome, so a form that submits to another site may lose its last click.`
  Enter in
  the terminal, Ctrl+C, SIGTERM, or closing the browser stops recording. The last collection
  gets up to five tries, since a page mid-navigation can't run scripts. If every try fails, the
  CLI still saves and prints "Couldn't collect the last steps: the page didn't answer. The
  saved test may be missing them." on stderr. Closing Chrome prints the same line when there's
  no channel, since the page's buffer closes with it. Events that arrive during the last
  collection get the locator check too, in up to five rounds. Events still arriving after that
  are saved unchecked, and the CLI prints, unless `--quiet`:
  `Couldn't check the locators of the last <n> steps: the page kept sending events. Check them before you run the test.`
  The user can deselect
  steps in an interactive checklist. The spec is written to `--output` with exclusive creation,
  so a file that appeared while recording is never overwritten. `--replay` runs the saved spec
  through `doc-detective run`.
- The extension lives in `extension/` (Manifest V3). `npm run build:extension` writes the
  content script and popup helpers from the compiled `installRecorder` and `eventsToSteps`
  sources, so the extension can't drift from the CLI. The popup starts and stops a recording,
  shows the spec in a text box, and downloads or copies it. The text box is read-only while
  recording, because Stop rebuilds the spec from the events. After Stop, edits are saved in
  session storage, so reopening the popup shows them until the next Start that begins
  recording. If an edit can't be saved, the popup says "Couldn't save your edit. Copy or
  download the test before closing." until the next edit saves, also next to a later Start or
  Stop error. Start doesn't record on a tab
  that has no content script, such as one opened before the extension loaded. It keeps the last
  recording and its edits. The popup shows
  "Couldn't start recording on this page. Reload the page, then click Start recording again."

### Locators are checked with the runner's own find

Maintainer decision: element finding in the recorder uses the same strategies as the runner.
So a recorded locator means exactly what a `find` step does at run time.

The capture lists every candidate locator for the target in the order above. It keeps the
target element in the page under a per-page reference. After each drain, the CLI asks the
runner's `findElementByCriteria` (`all: true`, `timeout: 0`) for each candidate on the live page.
It keeps the first candidate that finds exactly one element, where that element is the target or
inside it. The runner's find reads the driver's rendered text and the browser's computed
accessible name, which no in-page script can reproduce.

The page may have changed between the event and the drain. A click handler can remove a twin
that shared the target's test ID, for example. So the capture also records how many elements
each candidate matched in the page when the event happened, counting visible elements for text.
The CLI skips a candidate that matched more than one. A count of 0 means the page couldn't
tell, such as text that CSS `text-transform` changes, so that candidate stays eligible.

Considered alternative: move the runner's text, aria, and class matching into one
self-contained function that the capture also injects. Rejected: the runner matches on
WebDriver's Get Element Text and Get Computed Label, which aren't page APIs. An in-page copy
would still be an approximation.

User-visible effect:

- A button whose text has a hidden twin elsewhere on the page, or whose text CSS
  `text-transform` changes, now records as `elementText` instead of a CSS path.
- An `aria-label` another element's accessible name also matches is no longer recorded as
  `elementAria`, so replay can't click the wrong element. The next candidate that finds only the
  target is recorded.
- When the target is gone by the time of the drain, such as after a link click that navigated,
  the capture's own choice stands. It checks uniqueness in the page.
- The extension has no WebDriver session, so it keeps the capture's own choice.

### Interface

No config keys change. `record` is a new command; it takes the global flags like every other
command.

| Flag | Type | Default | Effect |
|---|---|---|---|
| `<url>` | string, required | | Page to start recording on. |
| `-o, --output <file>` | string | `recording.spec.json` | File to save the spec to. Must not exist. |
| `-y, --yes` | boolean | `false` | Save every step without the checklist. `--no-input` does the same. |
| `--replay` | boolean | `false` | Run the saved spec right after saving, and exit with its exit code. |
| `--quiet` | boolean | `false` | Leave out the "Recording." line. |
| `--json` | boolean | `false` | Print `{"output": "<absolute path>", "steps": <count>}` instead of the "Saved" line. With `--replay`, the run reports on stderr. |

Ladder (stderr lines marked `2>`):

```text
$ npx doc-detective record https://example.com
2> Recording. Click and type in Chrome, then press Enter here or close Chrome to stop.
   (checklist of steps, all selected)
Saved 3 steps to `/abs/recording.spec.json`. Run them with `npx doc-detective run /abs/recording.spec.json`.   exit 0

$ npx doc-detective record https://example.com -o sign-in.spec.json --yes
$ npx doc-detective record https://example.com -o sign-in.spec.json --yes --replay      exit = the run's
$ npx doc-detective record https://example.com -o s.spec.json -y --replay --quiet --json

$ npx doc-detective record https://example.com          # recording.spec.json exists, at start or at save
2> Couldn't save the recording: `/abs/recording.spec.json` already exists. Choose another file with `--output`.   exit 2
$ npx doc-detective record https://example.com          # stopped before any page loaded
2> Couldn't save the recording: no steps were recorded.   exit 1
$ npx doc-detective record
2> error: missing required argument 'url'   exit 2
```

The spec shape is an ordinary v3 spec: `{"tests": [{"description": "Recorded from <url>",
"steps": [...]}]}`. The programmatic API (`doc-detective` exports) doesn't change.

### Consequences

- Good: one capture and conversion path; recordings are plain specs that the LSP, `runTests`,
  and the GitHub Action already understand.
- Good: no new dependencies; the extension has no build-time dependencies beyond the compiled repo.
- Bad: iframes, shadow DOM, drag, hover, and `<select>` changes aren't recorded.
- Bad: replacing a field's text takes two keys per character it held, so a long field makes a
  long `keys` list.
- Bad: the extension can't run the runner's find, so its locators aren't checked for a single
  match. Two elements that share a test ID, ID, or label can give a step that finds the wrong
  one. The CLI checks every locator.
- Neutral: the extension isn't published to stores by this change.

### Confirmation

- Unit tests for `eventsToSteps` (`test/recorder-steps.test.js`) and the `record` command wiring
  (`test/recorder-command.test.js`).
- An end-to-end test (`test/recorder-e2e.test.js`) drives a page through `getRunner()` with the
  recorder installed and converts the events. It validates the spec against `spec_v3`, then
  replays it through `runTests` to PASS.
- `test/recorder-extension.test.js` checks that the extension's recorder is generated from the
  compiled CLI modules and that its manifest loads it.
- The `cli/record.spec.json` fixture runs the real CLI: `--yes` saves, `--replay` replays to PASS,
  and an existing output file exits 2 untouched.

## Pros and Cons of the Options

### A. Shared module, WebDriver classic polling

- Good: reuses `getRunner()`; works in every Chrome the runner already manages.
- Bad: polling, so a cross-origin click immediately followed by unload can lose its event. The
  `navigate` rule above keeps the replay correct by emitting a `goTo` instead.

### B. CLI loads the extension

- Good: one runtime for both surfaces.
- Bad: not supported by branded Chrome; couples the CLI to the extension build.

### C. BiDi streaming

- Good: no lost events across navigation.
- Bad: Chrome only (ADR 01219), and it adds a socket to the loop. A preload script gets the
  same document-start capture without one.

### D. Revive companion separately

- Good: least work now.
- Bad: v2 output, separate code, no CLI.
