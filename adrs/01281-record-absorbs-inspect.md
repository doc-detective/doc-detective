---
status: "accepted; the command's name is superseded by ADR 01284"
date: 2026-12-12
decision-makers: hawkeyexl
---

# `record` absorbs `inspect`; Doc Detective ships one command for building a test

## Context and Problem Statement

The recorder branch has two commands that build a test from a live page or app:

- `record` (ADR 01288, 01272) captures clicks and typing in Chrome, or in a Windows or Android
  emulator app. Its Recorder window also has an Inspect tab, where a user picks an element and
  runs a step on it (ADR 01270).
- `inspect` (ADR 01271) opens the same Recorder window without capturing input, and adds a
  headless `--stdio` mode for agents. It also opens app surfaces that `record` can't capture
  from, such as a macOS app.

Both save a spec of the steps that passed. A user who runs `inspect https://example.com` and
clicks in the page gets no steps, because only `record` captures clicks. Two names for one job
make users guess, and the help text has to explain the difference. Neither command is on `main`
yet, so the choice costs no deprecation.

## Decision Drivers

- One command for the job "build a test from what happens on a page or app".
- The verb says what the user gets. "Record" names the output, a test made from actions, and
  matches Playwright codegen, Selenium IDE, and Chrome's Recorder. "Inspect" reads as read-only,
  as in browser devtools.
- Agents keep everything `inspect --stdio` does, with the same protocol.
- Nothing a person needs is lost. Opening an app the recorder can't capture from in the Recorder
  window is dropped: macOS and iOS recording is deferred.

## Considered Options

1. Keep both commands.
2. `inspect` absorbs `record`.
3. `record` absorbs `inspect`, and `inspect` is removed.

## Decision Outcome

Chosen option: **3, `record` absorbs `inspect`**. `record` names the outcome, and its Recorder
window already holds the Inspect tab. The work left is `--stdio`, a start without a URL, and app
surfaces --stdio drives.

### Interface

```text
doc-detective record [url] [options]
```

| Flag | Type | Default | Effect |
|---|---|---|---|
| `[url]` | string | none | Page to open in Chrome and record on. |
| `--app <app>` | string | none | App to start, as `startSurface`'s `app`: a Windows path or AUMID, or an Android package with `--platform android`. With `--stdio`, any app `startSurface` opens. |
| `--device <name>` | string | none | Android emulator, as `startSurface`'s `device.name`. Needs `--app`. |
| `--platform <platform>` | `android` \| `ios` | none | `startSurface`'s `device.platform` for `--app`. |
| `-o, --output <file>` | path | `recording.spec.json` | File to save the test to. Must not exist yet. |
| `-y, --yes` | boolean | `false` | Save every recorded step without the review checklist. |
| `--replay` | boolean | `false` | Run the saved spec right after recording. |
| `--no-editor` | boolean | editor on | Review the steps in the terminal checklist instead of the Recorder window. |
| `--stdio` | boolean | `false` | **Moves from `inspect`.** Read JSON requests on stdin and write replies on stdout, one per line, with no window. Chrome runs headless. |

No config keys change. The `--stdio` protocol is unchanged: the same ready line, ops, request
fields, and reply shapes ADR 01271 defines. `record --help` carries the "Agent protocol (--stdio)"
section that `inspect --help` had, with its examples rewritten to `record --stdio`.

What each mode does:

- **A page** (`record <url>`): as today. Clicks and typing become steps, and the Recorder window's
  Inspect tab adds steps by picking elements.
- **An app `record` captures from** (`--app` on Windows, or an Android emulator): as today.
- **An app it can't capture from** (a macOS bundle ID, or `--platform ios`): the existing error,
  unchanged. `inspect --app` opened these in the Recorder window without capture; that mode is
  dropped until macOS and iOS recording lands.
- **Agents** (`record --stdio [url] [--app …]`): as `inspect --stdio` was, on any app surface it
  drove. No URL is allowed: the agent opens a surface with `start`.

`doc-detective inspect` no longer exists. The root command's "did you mean" check names `record`
when someone types `inspect`, as it does for any mistyped command. No alias is kept: `inspect`
never reached `main`, only prerelease tags (`@recorder`, `@inspect-agent-help`).

### Messages

| When | Stream | Text | Exit |
|---|---|---|---|
| Start, a page, editor | stderr | `Recording. Click and type in Chrome, and edit the test in the Recorder window. Save there, or press Enter here, to finish.` (unchanged) | |
| Start, an app with capture, editor | stderr | `Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish.` (unchanged) | |
| No URL, no `--app`, no `--stdio` | stderr | ``Couldn't start recording: give a URL or `--app`, or use `--stdio`.`` (was without the `--stdio` clause) | 2 |
| `--device` or `--platform` without `--app` | stderr | ``Couldn't start recording: `--device` and `--platform` need `--app`.`` (unchanged) | 2 |
| `--stdio` with `--yes`, `--replay`, or `--no-editor` | stderr | ``Couldn't start recording: `--stdio` can't be used with `--yes`.`` (naming the flag given) (new) | 2 |
| `--app` an app it can't capture from, without `--stdio` | stderr | `Couldn't start recording: recording an app works on Windows and on Android emulators.` (unchanged) | 2 |
| Output exists | stderr | ``Couldn't save the recording: `<path>` already exists. Choose another file with `--output`.`` (unchanged) | 2 |
| `inspect` typed | stderr | commander's unknown-command error with the "did you mean `record`?" hint | 2 |

`inspect`'s `Inspecting. Pick elements and add steps in the Recorder window, then save there.`
and ``Couldn't start inspecting: …`` lines go away. Under `--stdio`, stdout carries only the
protocol, as before.

### CLI invocation ladder

```text
$ doc-detective record https://example.com
Recording. Click and type in Chrome, and edit the test in the Recorder window. Save there, or press Enter here, to finish.
Saved 4 steps to `/abs/recording.spec.json`. Run them with `npx doc-detective run /abs/recording.spec.json`.

$ doc-detective record --app com.android.settings --platform android -o settings.spec.json
Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish.

$ doc-detective record https://example.com --stdio -o example.spec.json
{"event":"ready"}
< {"id":1,"op":"query","elementText":"/Learn/"}
{"id":1,"ok":true,"result":[{"ref":"e7","matches":1,"element":{…}}]}

$ doc-detective record https://example.com --no-editor --yes --replay -o out.spec.json --quiet
(the CLI's existing quiet verdict line)

$ doc-detective record
Couldn't start recording: give a URL or `--app`, or use `--stdio`.        (exit 2)

$ doc-detective record https://example.com --stdio --yes
Couldn't start recording: `--stdio` can't be used with `--yes`.           (exit 2)

$ doc-detective inspect https://example.com
error: unknown command 'inspect' (Did you mean record?)                    (exit 2)
```

### Programmatic API

Neither `doc-detective` nor `doc-detective-common` exports `record` or `inspect`, so no export
changes.

### What else changes

- ADR 01271's command name, `inspect`, is superseded by this ADR. Its protocol and app-surface
  decisions stand.
- Docs: "Build a test with the inspector" becomes a section of "Record a test", for the Inspect
  tab and `--stdio`. The CLI reference is regenerated.
- Fixtures: `cli/inspect.spec.json` runs `record --stdio`, and gains cases for the new usage
  errors.
- agent-tools: the `doc-detective-inspect` skill is renamed `doc-detective-record`, and its helper
  and text drive `record --stdio`. The inspect eval keeps its name and history, and its shim
  logs `record --stdio` sessions.

### Consequences

- Good: one verb to learn; `record --help` covers people and agents.
- Good: agents lose nothing: `--stdio` keeps every op and surface.
- Bad: a macOS or iOS app no longer opens in the Recorder window. It did only under `inspect`.
- Neutral: an agent "records" even when it only reads a page. The help text says `--stdio` builds
  the test step by step.
- Bad: prerelease users of `inspect` must switch to `record`. The unknown-command hint points them
  there.

### Confirmation

- CLI tests: `record --stdio` speaks the protocol, and `inspect` is an unknown command with the
  `record` hint. Each new usage error has its text and exit code 2.
- The existing `inspect` session, stdio, engine, and tree tests run unchanged against `record`.
- Fixture `cli/inspect.spec.json` passes through `record --stdio`.
- `record --help` holds the agent protocol section.

## Pros and Cons of the Options

### 1. Keep both

- Good: no work.
- Bad: two names for one job; users pick wrong, as `inspect`-then-click shows.

### 2. `inspect` absorbs `record`

- Good: the protocol and agent material keep their name.
- Bad: "inspect" reads as read-only, and hides that the command saves a test.

### 3. `record` absorbs `inspect`

- Good: the verb names the outcome and matches other tools.
- Good: the Recorder window already holds the Inspect tab.
- Bad: renames across the agent skill and docs.
