---
status: accepted
date: 2026-12-09
decision-makers: hawkeyexl
---

# Inspect app surfaces, and drive the inspector headless with `doc-detective inspect`

ADR 01281 supersedes this ADR's command name: `record --stdio` replaces `inspect`, and the protocol and app-surface decisions stand.

## Context and Problem Statement

ADR 01278 records a web page by injecting a script that listens for clicks and typing. ADR 01270
adds a Recorder window with a schema-driven editor and an element inspector. Both depend on the
page's DOM.

Native apps have no DOM to inject into. Doc Detective already drives them through Appium
(`startSurface` with `app`, and `find`, `click`, `type`, `screenshot` on app surfaces). Listening
to the user's own clicks in an app would need OS-level hooks. That means UI Automation event
handlers on Windows, accessibility observers on macOS, and an accessibility service on Android. Each needs its
own permissions and code, and none of them report a locator Doc Detective can replay.

Users still need to find an app's elements and turn them into steps. Agents need the same thing
without a window. They query what's on screen, get a recommended locator, and try a step. They
keep it if it works.

The web recorder stays. `record <url>` keeps capturing clicks and typing in the page, with the
Recorder window of ADR 01270. This ADR adds to it.

## Decision Drivers

- Keep `doc-detective record <url>` and the browser extension as the way to record a web page.
- One inspector, one set of locator ratings, and one action list for pages and apps.
- An agent can do everything the Recorder window does, over stdin and stdout, with no display.
- Reuse the runner's surfaces and steps. A step the inspector runs is the step the test runs.
- No new runtime dependency. `fast-xml-parser` is already installed.

## Considered Options

- **A. "Inspect and do": read the surface's element tree and a screenshot. The user or agent
  picks an element, and the chosen step runs and stays when it passes. One session core has two
  front ends: the Recorder window and a JSON-lines `--stdio` protocol.**
- **B. Capture the user's clicks in apps with OS accessibility hooks.**
- **C. Agents only, through an MCP server.**

## Decision Outcome

Chosen option: **A**.

### Recording means doing, for apps

An app can't report what the user clicked, so the inspector does the clicking. The user (or
agent) picks an element, chooses an action, and the inspector runs that step on the live
surface. When it passes, the step joins the test and the app has moved on. When it fails, the
step isn't kept and the message says why.

For a web page under `record`, nothing changes: the user acts on the page and the capture script
records it.

### The element tree

`tree` reads the surface's elements:

- **App surfaces**: the driver's page source (`getPageSource()`), parsed with
  `fast-xml-parser`.
- **Browser surfaces**: the page's elements, described by the capture script's `pick()` (ADR
  01270), for visible, interactive, or text-bearing elements.

Every platform maps onto one shape:

```json
{
  "ref": "e12",
  "role": "button",
  "name": "Save",
  "text": "Save",
  "id": "saveButton",
  "testId": null,
  "bounds": { "x": 640, "y": 412, "width": 96, "height": 32 },
  "children": []
}
```

| Field | Windows (UIA) | macOS | Android | iOS | Browser |
|---|---|---|---|---|---|
| `role` | element name (the ControlType) | element name (`XCUIElementType…`) | `class` | `type` | ARIA role or tag |
| `name` | `Name` | `title` | `content-desc` | `label` | accessible name |
| `text` | `Value`, or else `Name` | `value` | `text` | `value` | text content |
| `id` | `AutomationId` | `identifier` | `resource-id` | `name` | `id` |
| `testId` | none | none | none | none | `data-testid` |
| `bounds` | `x`, `y`, `width`, `height` | `x`, `y`, `width`, `height` | `bounds` | `x`, `y`, `width`, `height` | client rect |

A `ref` names an element until the next step runs or the next `tree`. After that it's stale.

### Locators and actions

`suggest` takes a `ref` and returns what ADR 01270's inspector shows: every locator with its
rating, the recommended one, and the grouped actions with their steps. App surfaces use the
locators `appSurface.ts` already maps:

| Locator | App mapping | Rating |
|---|---|---|
| `elementId` | AutomationId, `identifier`, `resource-id`, or accessibility id | Recommended |
| `elementAria` | role and name | Good |
| `elementText` | text | Readable |
| `selector` with `~id` | accessibility id (`content-desc` on Android, `name` on iOS, `AutomationId` on Windows) | Good |
| `selector` with `//xpath` | XPath built from the tree | Fragile |

#### Match counts come from the runner's find

Maintainer decision: element finding in the inspector uses the same strategies as the runner.
`query` and `suggest` don't filter or count the parsed tree themselves. They run the runner's
own find on the live surface:

- A browser runs `findElementByCriteria` with `all: true` and `timeout: 0`, the function a `find`
  step runs. It matches on the driver's rendered text, the computed accessible name, all
  listed classes, and `/regex/` values, as a step does.
- An app compiles the criteria with `buildAppLocator`, the mapping a `find` step on that
  platform uses, and asks the app driver for every element it matches.

Each element found maps back to its tree node by its bounds and role. An element that isn't a
tree node, such as a bare wrapper, adds to `matches` but returns no row. So a `query` row's
`matches` and a `suggest` locator's count are how many elements a `find` step with that locator
finds right now. User-visible effect: text that only a hidden element repeats no longer counts
twice. An `aria-label` counts every element with that accessible name, not only that attribute.
A browser query by more than three classes finds elements. On an app, `elementClass` and a CSS
`selector` answer with the runner's own refusal. An XPath of any shape finds elements, not
only the one `suggest` built.

On an app surface, the browser-only actions (`goTo`, `checkLink`, `runBrowserScript`,
`saveCookie`, `loadCookie`, `mockRequest`, `saveState`, `loadState`, `upload`, `dragAndDrop`)
stay listed, disabled, with "Browser pages only.". When the test has more than one surface,
every step that targets an element gets the surface's name. Other steps stay as written.

### The Recorder window

Under `inspect`, the Inspect tab gains a surface list: each surface the session started. For an
app it shows the screenshot, refreshed after each step, and the tree beside it. Clicking the
screenshot picks the smallest element whose bounds hold the point. Searching the tree picks by
text, name, role, or id.

Under `inspect`, every action's button is **Run and add**. Adding a `startSurface` step runs it,
so the surface appears in the list. Under `record`, the inspector keeps ADR 01270's behavior:
the recorded page only, and **Add this step**, because the user acts on the page.

### `doc-detective inspect`

A new command opens the inspector without recording. Every action is **Run and add**.

| Argument or flag | Type | Default | Effect |
|---|---|---|---|
| `[url]` | string | none | Opens Chrome on this page. |
| `--app <app>` | string | none | Starts this app, as `startSurface`'s `app`: a path, AUMID, bundle ID, or package. |
| `-o, --output <file>` | string | `inspection.spec.json` | File to save the test to. Must not exist yet. |
| `--stdio` | boolean | `false` | No window. Reads requests on stdin and writes results on stdout, one JSON object per line. Chrome runs headless. |

`[url]` and `--app` combine into one test with two surfaces. Without `--stdio`, one of them is
required. With `--stdio`, an agent can start surfaces later with `start`.

For anything `--app` can't say, such as `device`, `install`, or `args`, send a `start` request
with the full `startSurface` value.

#### The `--stdio` protocol

The first line out is `{"event":"ready"}`. Each line in is a request with an `id` and an `op`.
Each line out is its response, in order:

```json
{"id": 1, "op": "tree"}
{"id": 1, "ok": true, "result": [{"ref": "e1", "role": "window", "name": "Calculator", "children": ["…"]}]}
```

A failed request answers `{"id": 1, "ok": false, "message": "Couldn't …."}`. The session stays
open.

| Op | Request fields | Result |
|---|---|---|
| `start` | `surface`: a `startSurface` value | `{ "name" }`. The step joins the test. |
| `tree` | `surface` (optional), `depth` (optional) | The element tree. `depth` counts levels from the top: `1` is the top-level nodes without children. |
| `query` | `surface` (optional), at least one of `find`'s locator fields: `elementText`, `elementId`, `elementTestId`, `elementAria`, `elementClass`, `selector` | `[{ ref, matches, element }]`. `matches` is how many elements the locator finds, as a `find` step would. It's the same on every row. |
| `screenshot` | `surface` (optional) | `{ "path" }`, an absolute path to a PNG. |
| `suggest` | `ref` | `{ locator, locators, groups }`, as in ADR 01270. |
| `do` | `step`, `add` (default `true`) | `{ "status": "PASS", "index", "url", "title" }`. `url` and `title` are where the step left the page, so you can tell whether it navigated; a step on an app surface has neither. With `add: false` the step runs but isn't kept, and the result has no `index`. A kept `type` step into a password field also returns `variables`, as described under "Password fields". |
| `steps` | none | The spec so far. |
| `save` | `spec` (optional) | `{ "output", "steps", "variables" }`. Saves the given spec, or the one built so far. `variables` lists the password variables the saved spec types, as `record --json` does. It's `[]` when there are none. |
| `close` | none | `{}`. Closes every surface and exits 0. |

End of stdin closes the session the same way, with no response line. The Recorder window sends the same requests to the
local server of ADR 01270, at `POST /api/inspect`, with the same token.

#### Password fields

Amendment, 2026-12-10. A `type` step keeps a password out of the test, as `record` does (ADR
01272). The step runs with the keys the agent sent. The step the test keeps types a variable
instead, named by `record`'s rules. The first password field types `$PASSWORD`, and later ones a
name from the field's `id` or name. The same field on the same page keeps its variable.

A field is a password field when the step's target is:

- On a page, an `<input type="password">`. The target is the first element the step's locator
  finds, by the runner's find, as `query` counts it. A `type` step with no locator targets the
  focused element.
- On a Windows app, an element whose UIA `IsPassword` is true. On an Android app, a node with
  `password="true"`. A `type` step with no locator is kept as sent.
- On macOS and iOS apps, nothing. `record` doesn't record those platforms, so their steps are kept
  as sent.

In the kept step, the typed text becomes the variable. Special keys such as `$ENTER$` stay where
they were. A step that types no literal text, only special keys or `$NAME` variables, is kept as
sent.

```json
{"id": 4, "op": "do", "step": {"type": {"keys": ["hunter2", "$ENTER$"], "elementTestId": "password-field"}}}
{"id": 4, "ok": true, "result": {"status": "PASS", "index": 3, "url": "http://localhost:8092/", "title": "Kittens", "variables": ["PASSWORD"]}}
{"id": 5, "op": "steps"}
{"id": 5, "ok": true, "result": {"tests": [{"steps": [{"goTo": "http://localhost:8092/"}, "…", {"type": {"keys": ["$PASSWORD", "$ENTER$"], "elementTestId": "password-field"}}]}]}}
{"id": 6, "op": "save"}
{"id": 6, "ok": true, "result": {"output": "/work/inspection.spec.json", "steps": 4, "variables": ["PASSWORD"]}}
```

`variables` in a `do` result names the variable that step types. It's absent when the step typed
no password. Under the Recorder window, saving prints `record`'s notice on stderr, even with
`--quiet`, and `--json` output gains `variables`:

| When | Message | Where | Exit |
|---|---|---|---|
| The saved test types one password variable | ``Set `PASSWORD` before you run the test. The recording kept no password, so its step types that variable. Set it in your shell or in the project's `.env` file.`` | stderr | 0 |
| More than one | ``Set `PASSWORD` and `CONFIRM_PASSWORD` before you run the test. The recording kept no passwords, so their steps type those variables. Set them in your shell or in the project's `.env` file.`` | stderr | 0 |

`--stdio` prints no notice: the `save` result's `variables` carries the same names.

#### Messages

Messages on stdout are protocol responses. Messages on stderr are the CLI's.

| When | Message | Where | Exit |
|---|---|---|---|
| Neither `[url]` nor `--app`, without `--stdio` | ``Couldn't start inspecting: give a URL or `--app`, or use `--stdio`.`` | stderr | 2 |
| `--output` exists | ``Couldn't save the inspection: `<path>` already exists. Choose another file with `--output`.`` | stderr | 2 |
| A surface can't start | the `startSurface` step's own failure message | stderr, or a response | 1 without `--stdio` |
| A line isn't JSON | `Couldn't read the request: it isn't JSON.` | response, `id` null | none |
| Unknown `op` | ``Couldn't run `<op>`: it isn't an operation. Use `start`, `tree`, `query`, `screenshot`, `suggest`, `do`, `steps`, `save`, or `close`.`` | response | none |
| Stale `ref` | ``Couldn't find element `<ref>`: the screen changed. Call `tree` again.`` | response | none |
| A `query` with no locator field | ``Couldn't run `query`: give at least one of `elementText`, `elementId`, `elementTestId`, `elementAria`, `elementClass`, or `selector`.`` | response | none |
| A `query` `/pattern/` isn't a valid regular expression | ``Couldn't read `<pattern>` as a regular expression.`` | response | none |
| A `query` the app's locator mapping refuses, such as `elementClass` | ``Couldn't find elements: <the mapping's reason>`` | response | none |
| Invalid step | `Couldn't run the step: it isn't valid. <first schema error>.` | response | none |
| Step fails | `Couldn't run the step.` then the step result's description | response | none |
| Nothing to save | `Couldn't save: the test has no steps.` | response, or stderr | 1 without `--stdio` |
| Saved, window | ``Saved <n> steps to `<path>`. Run them with `npx doc-detective run <path>`.`` | stdout | 0 |

#### Invocation ladder

```console
$ npx doc-detective inspect https://example.com
Inspecting. Pick elements and add steps in the Recorder window, then save there.
Saved 4 steps to `/work/inspection.spec.json`. Run them with `npx doc-detective run /work/inspection.spec.json`.

$ npx doc-detective inspect --app "C:\Windows\System32\notepad.exe" -o notepad.spec.json
Inspecting. Pick elements and add steps in the Recorder window, then save there.
Saved 3 steps to `/work/notepad.spec.json`. …

$ npx doc-detective inspect https://example.com --stdio
{"event":"ready"}
< {"id":1,"op":"query","elementText":"More information"}
{"id":1,"ok":true,"result":[{"ref":"e7","matches":1,"element":{"role":"link","name":"More information…"}}]}
< {"id":2,"op":"suggest","ref":"e7"}
{"id":2,"ok":true,"result":{"locator":{"elementText":"More information…"},"locators":[…],"groups":[…]}}
< {"id":3,"op":"do","step":{"click":{"elementText":"More information…"}}}
{"id":3,"ok":true,"result":{"status":"PASS","index":1}}
< {"id":4,"op":"save"}
{"id":4,"ok":true,"result":{"output":"/work/inspection.spec.json","steps":2,"variables":[]}}
< {"id":5,"op":"close"}
{"id":5,"ok":true,"result":{}}

$ npx doc-detective inspect https://example.com --app com.example.app -o mixed.spec.json --stdio --quiet

$ npx doc-detective inspect
Couldn't start inspecting: give a URL or `--app`, or use `--stdio`.     # exit 2
```

### What stays the same

- `doc-detective record <url>`, its flags, and its messages (ADRs 01278 and 01270).
- The browser extension records web pages only. It has no app surfaces.
- `startSurface`, `find`, and the other steps keep their schemas. The inspector writes ordinary
  steps.

### Consequences

- Good: app tests get the same inspector, ratings, and editor as web tests.
- Good: an agent can author a test against a live page or app with no display, and every step it
  keeps has already passed once.
- Good: one session core backs the window and the protocol, so they can't drift.
- Neutral: app steps run as they're added, so building a test changes the app's state. Undo means
  restarting the surface.
- Neutral: an agent that wants to watch can't, since `--stdio` runs Chrome headless. App surfaces
  always show their windows.
- Bad: the inspector doesn't see what the user does in an app by hand. Only the inspector's own
  steps are recorded.

### Confirmation

- `test/inspect-tree.test.js`: page-source XML from each platform (fixtures for UIA, macOS,
  UiAutomator2, XCUITest) maps onto the tree shape, refs, and bounds. Hit-testing picks the
  smallest containing element.
- `test/recorder-suggest.test.js`: app locators, ratings, and disabled browser-only actions.
- `test/inspect-session.test.js`: every op against a fake runner, every message above, stale
  refs, and `do` keeping only passing steps. A `type` step into a password field runs with its keys
  and is kept typing `record`'s variable, and `do` and `save` report it.
- `test/inspect-stdio.test.js`: the JSON-lines transport, `ready`, ordering, bad lines, and end of
  stdin.
- `test/inspect-command.test.js`: flags, the usage errors and exit codes, and the existing
  `--output` guard.
- Fixtures in `test/core-artifacts/cli/inspect.spec.json` drive `inspect --stdio` with `runShell`
  against the local test server (headless, every OS), and against Character Map (`runOn` Windows). Not Notepad: on Windows 11 it hands off to
  the Store app's single process, which may hold the user's own windows.

### Documentation impact

Yes. The CLI reference gains `inspect`. A journey page, "Find elements and build a test with the
inspector", serves Wren (W1, W3) with the Recorder window and app surfaces. It serves Aria (A1)
with the `--stdio` protocol. The agent skills learn the protocol.

## Pros and Cons of the Options

### A. Inspect and do

- Good: works on every surface Doc Detective can drive, with no OS hooks.
- Good: a kept step is a passing step.
- Bad: the user acts through the inspector, not the app.

### B. OS accessibility hooks

- Good: users act in the app as they normally would.
- Bad: separate code and permissions on each OS, and events don't carry replayable locators.
- Bad: nothing on Android or iOS without installing a service on the device.

### C. An MCP server only

- Good: native to agent hosts that speak MCP.
- Bad: no window for people. A plain JSON-lines protocol serves any agent, and an MCP wrapper can
  sit on top of it later.
