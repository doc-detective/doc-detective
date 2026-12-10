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
- **C. CLI streams events over WebDriver BiDi (`addInitScript`).** Every browser context here
  runs with `wdio:enforceWebDriverClassic` (ADR 01072 records BiDi crashing headed sessions).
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
  - The first `navigate` becomes `goTo`. A later `navigate` becomes `goTo` only when no click or
    key event came since the previous one. So a link click stays a `click`. An address-bar
    navigation still replays as `goTo`, as does a cross-origin click whose event the unload lost.
  - Consecutive input into the same field collapses to one `type` step with the field's final
    value. A following Enter/Tab/Escape folds into that step's `keys` (`$ENTER$` etc.).
  - Password fields record `$PASSWORD` instead of the value, so replay reads the `PASSWORD`
    environment variable.
- The CLI command `doc-detective record <url>` opens headed Chrome through `getRunner()` and
  navigates. Where no display is available, `getRunner()` falls back to headless. The command
  polls the page every 250 ms. It injects `installRecorder` when the page lacks it, then drains
  the buffer. Enter in the
  terminal, Ctrl+C, or closing the browser stops recording. The user can deselect steps in an
  interactive checklist, and the spec is written to `--output`. `--replay` runs the saved spec
  through `doc-detective run`.
- The extension lives in `extension/` (Manifest V3). `npm run build:extension` writes the
  content script and popup helpers from the compiled `installRecorder` and `eventsToSteps`
  sources, so the extension can't drift from the CLI. The popup starts and stops a recording,
  shows the spec in an editable text box, and downloads or copies it.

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
| `--json` | boolean | `false` | Print `{"output": "<absolute path>", "steps": <count>}` instead of the "Saved" line. |

Ladder (stderr lines marked `2>`):

```text
$ npx doc-detective record https://example.com
2> Recording. Click and type in Chrome, then press Enter here or close Chrome to stop.
   (checklist of steps, all selected)
Saved 3 steps to `/abs/recording.spec.json`. Run them with `npx doc-detective run /abs/recording.spec.json`.   exit 0

$ npx doc-detective record https://example.com -o sign-in.spec.json --yes
$ npx doc-detective record https://example.com -o sign-in.spec.json --yes --replay      exit = the run's
$ npx doc-detective record https://example.com -o s.spec.json -y --replay --quiet --json

$ npx doc-detective record https://example.com          # recording.spec.json exists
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
- Bad: a `type` step types into the field, so a field that was pre-filled before recording gets
  the recorded value appended on replay.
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
- Bad: contradicts the runner's WebDriver classic decision (ADR 01072).

### D. Revive companion separately

- Good: least work now.
- Bad: v2 output, separate code, no CLI.
