---
status: accepted
date: 2026-12-10
decision-makers: hawkeyexl
---

# Record a user's own actions in native apps through each platform's accessibility services

## Context and Problem Statement

ADR 01278 records a web page by injecting a capture script. ADR 01271 added app surfaces to the
inspector, but only as "inspect and do": the user picks an element, and the inspector runs the
step. The user never acts in the app by hand.

ADR 01271 rejected option B, OS accessibility hooks, for three reasons:

1. Each OS needs its own code and permissions.
2. Events don't carry locators Doc Detective can replay.
3. Android and iOS have nothing without a service on the device.

Writers still ask to demonstrate a procedure in the app as they would for a reader. Driving every
click through the inspector is slow, and it hides how the app really behaves. So this ADR revisits
option B.

A spike on Windows (below) disproved reason 2. The element under a click carries the same
`AutomationId`, `Name`, and control type that the Windows app driver's page source carries. Those
are exactly the fields ADR 01271 maps to `elementId` and `elementAria`. Reason 1 still holds, and
this ADR accepts it as the price. Reason 3 is half true. Android gets no observer here, but the
emulator's touchscreen can be read from the host.

How does `doc-detective record` capture the user's clicks and typing in a native app? The result
must be the same steps, locators, and Recorder window that `inspect` produces.

This ADR implements recording on Windows and on Android emulators. macOS and iOS are deferred to a
later ADR. Their research and decisions so far are kept under "Deferred: macOS and iOS".

## Decision Drivers

- Steps from a hand-made recording are the steps `inspect` would write. Same tree shape, same
  locator ratings, same `find`, `click`, and `type` steps.
- No keystroke logging. Typed text comes from the control's value, never from a keyboard hook.
- A password never reaches the spec. Its step types an environment variable instead, and the user
  is told which variables to set. Web pages and apps follow one rule.
- The replay runs through the existing Appium surfaces, unchanged.
- No new npm dependency, and no native Node addon. Helpers are separate processes, so the runtime
  prune hazard (`src/runtime/AGENTS.md`) can't reach them.
- Every limit is stated as present behavior, with a `Couldn't` message and exit code.

## Considered Options

- **A. A helper process per platform listens through that platform's accessibility services. It
  streams element events as JSON lines, and the recorder turns them into steps.**
- **B. Capture only screen coordinates everywhere, then hit-test the Appium page source.**
- **C. Keep "inspect and do" only (ADR 01271 as it stands).**
- **D. Native Node addons (N-API) instead of helper processes.**

Within A, each platform has its own choice. They're listed under "Per platform" below.

## Decision Outcome

Chosen option: **A**, on Windows and on Android emulators. It's the only option that sees what the
user does, and names the element with the platform's own identifiers.

### How it fits with `inspect`

`record` gains `--app`, mirroring `inspect`'s `--app`. It starts the app as a `startSurface` step,
then starts the platform's helper. The Recorder window of ADR 01270 opens, with ADR 01271's Inspect
tab and its surface list.

Each helper event carries the element in ADR 01271's tree shape: `role`, `name`, `text`, `id`, and
`bounds`. The recorder runs that element through `suggest` (ADR 01271). It takes the recommended
locator, with match counts from the live surface. The event then becomes a `RecorderEvent`, and
`eventsToSteps()` from `src/recorder/steps.ts` builds the steps, unchanged:

| Helper event | `RecorderEvent` | Step |
|---|---|---|
| `click` | `{ type: "click", locator }` | `click` with the locator |
| `input` | `{ type: "input", locator, value, password, field }` | `type`. Repeated input into one field collapses to its final value. A password field types a variable, as described under "Password fields". |
| `key` (Enter, Tab, Escape only) | `{ type: "key", key, locator }` | Folds into the open `type` step's `keys`, as `$ENTER$` and the rest |

The Inspect tab still works during a recording. Its **Run and add** pauses the helper while the
step runs. Otherwise the driver's synthetic input would be recorded a second time.

Clicks and keys outside the app are ignored. The helper keeps an event only when its element
belongs to the surface's windows. That covers the Recorder window, the terminal, and other apps.

When the test has more than one surface, every element step gets `surface`, as in ADR 01271.

### Helper event shape

The Windows helper writes these objects to stdout, one JSON object per line, in UTF-8. Android has
no helper process. Its Node code builds the same objects from `getevent` and the page source, so
one consumer handles both platforms. The shape is internal, not a public interface.

`element` is ADR 01271's tree shape without `ref`, `testId`, and `children`. Points and `bounds`
are physical screen pixels on Windows and device pixels on Android.

```jsonc
// Once, when the hooks are installed (Windows) or getevent is streaming (Android).
{"event":"ready"}

// A click or tap inside the surface's windows.
{"event":"click","x":1312,"y":840,
 "element":{"role":"Button","name":"Select","text":"Select","id":"103",
            "bounds":{"x":1290,"y":826,"width":110,"height":34}}}

// The focused field's value after it changed. Windows: UIA value-changed or text-changed, or a read before a key or a focus change.
// Android: the page source's `text` after typing pauses. Windows trims a trailing CR or LF.
// `before`: the field's length when it took focus. Android sends it on every input. Windows sends
// it on the first input since focus, and never for a password field, whose value it never reads.
{"event":"input","value":"!abc","before":1,
 "element":{"role":"Edit","name":"Characters to copy :","text":"!abc","id":"104",
            "bounds":{"x":820,"y":1180,"width":600,"height":34}}}

// A password field: no `value` key, and the element's `text` is null. The helper never reads it.
{"event":"input","password":true,
 "element":{"role":"android.widget.EditText","name":"Device password","text":null,
            "id":"com.android.settings:id/password_entry",
            "bounds":{"x":63,"y":980,"width":954,"height":147}}}

// Enter, Tab, or Escape only, pressed in the surface. `element` is the focused element (Windows:
// the surface element that last had focus), or null when nothing in the surface has had focus.
{"event":"key","key":"Enter","element":{"role":"Edit","name":"Characters to copy :","text":"!abc","id":"104",
                                        "bounds":{"x":820,"y":1180,"width":600,"height":34}}}

// Windows only, once per window: a click landed in a window of an elevated process.
{"event":"elevated","window":"Registry Editor"}

// The helper can't continue. It exits non-zero after this line.
{"event":"error","message":"Couldn't install the mouse hook."}
```

The recorder writes commands to the Windows helper's stdin, one JSON object per line:

| Command | Effect |
|---|---|
| `{"command":"windows","handles":[1180342, 66930]}` | The surface's top-level window handles. Sent at start and whenever they change. The helper keeps an event only when its element's top-level window is one of them. |
| `{"command":"pause"}` | Stop emitting events, during **Run and add**. |
| `{"command":"resume"}` | Emit events again. |
| `{"command":"stop"}` | Remove the hooks and exit 0. Closing stdin does the same. |

### Per platform

| Platform | Clicks | Typing | Secure fields | Permission | Helper |
|---|---|---|---|---|---|
| Windows | Low-level mouse hook, then UI Automation `ElementFromPoint` | UIA value-changed and text-changed events on the focused element. Those events can stop arriving, so the helper also reads the value before each reported key and when focus leaves. The keyboard hook reports only Enter, Tab, and Escape. | UIA `IsPassword` | None | PowerShell script with inline C#, shipped in the npm package |
| Android emulator | `adb shell getevent` on the touchscreen, then a hit-test of the UiAutomator2 page source | Page source `text` of the focused field after typing pauses. On-device `getevent` filtering passes only Enter, Tab, and Escape. | Page source `password="true"` | None beyond adb | None. Uses adb and the Appium session the surface already has. |

Every other target is a usage error, exit 2: `--app` on macOS or Linux without `--platform android`,
`--platform ios`, and an Android device that isn't an emulator. The message is in the messages
table below.

#### Windows

The helper is `src/recorder/native/windows-recorder.ps1`, run with `powershell.exe -NoProfile
-ExecutionPolicy Bypass -File`. It compiles its hook code with `Add-Type` at start. The Windows app
driver, NovaWindows, already runs on PowerShell and UI Automation, so nothing new ships.

- The hook callback only queues the point. UI Automation calls happen on another thread. Windows
  removes a low-level hook whose callback runs past `LowLevelHooksTimeout`.
- The helper sets per-monitor DPI awareness v2 on both threads. Hook points and UIA rectangles are
  then both physical pixels.
- Locators come from `AutomationId`, then `Name` with the control type.
- A `type` step on a Windows app surface can't press `$ENTER$`, `$TAB$`, or `$ESCAPE$`. So the
  recorder drops the helper's `key` events on Windows, and records only the field's value. A
  key that changes the value, such as Enter in Character Map's field, still shows in it, minus a
  trailing line break.
- The helper reads the field's value when it takes focus, and sends its length as `before` on the
  first input since then. So replay clears a field that held text, as on the web and Android. A
  password field's value is never read, so its step clears nothing.
  - It reads that value on the focus event's own thread, as the event arrives. Its queue can run
    seconds behind on a busy machine, behind slow `ElementFromPoint` lookups. A value read when
    the focus change comes up there can already hold the typing, which then never counts as
    typed.
  - The length leaves out a trailing CR or LF, as the value does.
  - A focus change to another window keeps the field watched. Other windows raise focus events
    while the keyboard stays in the field. GitHub's Windows runner does it for a notification's
    web content, and dropping the field there lost its typing. A key reports only when a surface
    window was in front as it went down.
  - When the focus change brings another app to the front, the user left. The field's text up to
    then counts. Later changes to it aren't typing: an app can update the field in the
    background. They count again once the user is back: a click or key in the surface, or a
    change while a surface window is in front.
  - Stop queues behind the helper's pending events. The helper is killed only after 15 s with no
    output, so a backlogged helper drains instead of losing the typing that Enter reads.
  - A `type` step on a Windows app surface presses `$DELETE$` and `$BACKSPACE$`: NovaWindows
    presses the WebDriver key code points it gets in the typed text. Other `$KEY$` tokens are
    still refused there.
- An app running as administrator can't be read from a normal process. The helper reports that
  once, and records nothing from it.
- A Group Policy that forces `AllSigned` blocks the script. NovaWindows has the same limit.
- Recording needs the interactive desktop. The helper checks for one first, and without one,
  `record --app` fails with the "needs a display" message. Any other failure to start shows the
  helper's own error text.

A .NET single-file helper was the alternative. It needs a signed binary, a download, and
SmartScreen trust, and gains nothing the spike needed.

#### Android

Android needs no helper app. The recorder reads the emulator's touchscreen with `adb shell
getevent`, and the element tree from the UiAutomator2 session the surface already holds.

- A click on the emulator window reaches the guest as a touch on its virtio multi-touch device.
  `getevent -lt` on that device reports it in touchscreen units. The device is
  `virtio_input_multi_touch_1`, the main display's. Each extra display has one too, and API 34
  lists those first, so the recorder picks the main display's by name.
- The recorder scales units to pixels with the axis maximum from `getevent -p` and the size from
  `wm size`. It swaps axes for the current rotation.
- The kernel drops an axis value that hasn't changed, so a tap where the last touch ended has no
  position in the stream. The recorder then reads the tap's touch-down from `dumpsys input`'s
  recent queue, matched by its timestamp.
- It hit-tests the latest page source from the Appium session, as the Inspect tab does for a
  screenshot click. It refreshes the page source after every event and when idle. A tap that
  lands before the refresh finishes uses the previous tree. Its step gets the `description`
  "Checked against the screen before this tap.", which the Recorder window shows.
- Typing comes from the page source: the focused field's `text` after typing pauses. The field's
  text when it first took focus gives the clear keys of ADR 01278, so replay empties a filled
  field first.
- Taps on the on-screen keyboard hit-test to the app's root element, not to a key. So the recorder
  drops every tap inside the keyboard's touchable region, read from `dumpsys window InputMethod`.
- A field with `password="true"` is never read. Its page source briefly shows the newest character,
  as in `•••••••2`, so the recorder takes only the text's length, to notice typing. Its step types
  a variable.
- Enter, Tab, and Escape come from a hardware keyboard device. A `grep` on the emulator drops every
  other key before the stream leaves it. The AVDs the runner creates set `hw.keyboard=no`, so
  there they arrive only from an AVD with `hw.keyboard=yes`. The on-screen keyboard's Enter isn't a
  key event, so it doesn't fold into the `type` step.
- Locators come from `resource-id`, then `content-desc`, then `text`, as in ADR 01271. The
  smallest element at the point is often a row's title, so `elementText` names the row.
- Recording runs on emulators only, whether `startSurface` boots one or reuses one that's
  running. An emulator's serial starts with `emulator-`. Every adb command names that serial with
  `-s emulator-NNNN`, so a phone plugged into the same machine is never touched.
- The emulator shows its window when the host has a display. Without one, it runs headless, and
  `getevent` still reads every touch it receives.
- `adb shell input` injects above the touchscreen device, so `getevent` doesn't see it. Fixtures
  send a tap through the emulator console instead: `adb -s <emulator> emu event mouse <x> <y> 0 1`,
  then the same with `0 0`. The point is in pixels of the screen's natural orientation. The guest
  reads it as a stylus, so Gboard may show its stylus sheet.

Two other routes were tried, and both lose:

- `adb shell uiautomator events` prints every accessibility event with no install. Alone it
  reported clicks, text changes, and `Password: true`. With the Appium session attached it printed
  nothing. Its text also showed each password character as it was typed.
- An `AccessibilityService` APK reported clicks and text with `resource-id`. But it needs a
  build, a signing key, and an install on the emulator. A debug signature would do for emulators,
  with an uninstall before each reinstall. The `getevent` route needs none of that.

### Deferred: macOS and iOS

This ADR doesn't implement recording on macOS or iOS. `record --app` on a macOS host without
`--platform android`, and `record --platform ios`, fail with the usage error in the messages table.
The research below is the plan for a later ADR, which will amend this one's interface.

| Platform | Clicks | Typing | Secure fields | Permission | Helper |
|---|---|---|---|---|---|
| macOS | Listen-only `CGEventTap`, then `AXUIElementCopyElementAtPosition` | `AXObserver` value-changed notifications. The tap reports only Return, Tab, and Escape. | `AXSecureTextField` subrole. Secure Event Input also hides keys from taps. | Accessibility and Input Monitoring, for the app that runs Doc Detective | Swift source in the npm package, built on first use with `swiftc` |
| iOS Simulator | The macOS tap, on the Simulator window, then a hit-test of the XCUITest page source | Page source `value` after typing pauses. The tap reports only Return, Tab, and Escape. | `XCUIElementTypeSecureTextField` | Accessibility and Input Monitoring, as on macOS | The macOS helper |
| iOS device | Not planned | | | | |

#### macOS plan

The helper would be one Swift file, `src/recorder/native/macos.swift`, shipped in the npm package.
On first use the recorder would build it with `swiftc` from the Xcode command-line tools. The binary
would go in the cache directory, keyed by the source's sha256, so an upgrade rebuilds it once.

- No Apple Developer ID is needed. The linker ad-hoc signs the binary, which Apple Silicon
  requires. A file built locally has no quarantine attribute, so Gatekeeper doesn't check it.
- macOS grants Accessibility and Input Monitoring to the responsible process. For a child process
  that's the terminal or IDE that launched Doc Detective. The Mac2 app driver already needs
  Accessibility there.
- Because the grant belongs to the terminal, a rebuilt helper keeps it. The helper's own ad-hoc
  signature changes with each build, so a grant to the helper itself would be lost. The recorder
  would therefore always spawn it as a child, never through `open` or launchd.
- The helper would call `CGRequestListenEventAccess()` once, which shows the system prompt. Some
  macOS versions need the terminal restarted after the grant.
- The tap and AX positions are both global display points, top-left origin. Retina scaling doesn't
  enter.
- In password naming, the macOS `id` is the element's `identifier`.

Two other routes need no Developer ID, and both lose:

- A prebuilt binary, downloaded. Without notarization it still runs, because a download by Node
  carries no quarantine attribute. But Doc Detective would publish an unsigned executable, and any
  browser download of it would be blocked.
- JXA through `osascript`. Its Objective-C bridge can't create the C function pointers that
  `CGEventTapCreate` and `AXObserverCreate` take as callbacks. So it can't tap events or observe
  values.

The command-line tools are a one-time `xcode-select --install`. iOS users already have Xcode.

#### iOS plan

iOS has no accessibility observer one app can use on another. So recording would work on the
Simulator only.

- The macOS helper taps clicks and keys on the Simulator window.
- It maps the click to device points. It subtracts the device screen's frame in the window, then
  scales by device width over frame width. The frame is read on every click, since the window can
  be resized.
- The recorder hit-tests the latest XCUITest page source at that point, as on Android.
- In password naming, the iOS `id` is the element's `name`.

#### Messages the later ADR proposes

| When | Message | Exit |
|---|---|---|
| macOS Accessibility not granted | ``Couldn't record `<app>`: macOS Accessibility permission isn't granted. Open System Settings → Privacy & Security → Accessibility, enable the app that runs Doc Detective, then rerun.`` | 2 |
| macOS Input Monitoring not granted | ``Couldn't record `<app>`: macOS Input Monitoring permission isn't granted. Open System Settings → Privacy & Security → Input Monitoring, enable the app that runs Doc Detective, then restart it and rerun.`` | 2 |
| macOS without the Xcode command-line tools | ``Couldn't build the macOS app recorder: it needs the Xcode command-line tools. Run `xcode-select --install`, then rerun.`` | 2 |
| `swiftc` fails | ``Couldn't build the macOS app recorder. <first compiler error>.`` | 2 |
| `--platform ios` with a real device | ``Couldn't record on `<device>`: recording works on iOS simulators only.`` | 2 |

#### Confirmation the later ADR needs

- `test/recorder-macos-build.test.js`: the build is keyed by source hash, reused when present, and
  reports missing command-line tools.
- `test/recorder-ios-mapping.test.js`: Simulator window points map to device points across window
  sizes.
- On a Mac, before that ADR is accepted: build the helper with `swiftc`, grant the terminal, and
  rebuild. The grant must survive the rebuild.
- Fixtures: TextEdit through `test/core-artifacts/cli/record-app.spec.json`, and
  `test/core-artifacts/apps-ios/record-ios.spec.json` on the Simulator. GitHub-hosted macOS
  runners don't grant Accessibility or Input Monitoring to the runner's terminal, so both would
  skip there.

### Password fields, on web pages and in apps

Today the web recorder writes `"keys": "$PASSWORD"` for every password field (ADR 01278).
`capture.ts` never stores the value, and `steps.ts` writes the placeholder. Two password fields
then share one variable, and nothing tells the user to set it.

This ADR changes that for `record <url>` and `record --app` alike. The first password field still
types `$PASSWORD`. Each later password field gets its own variable, named from the field:

1. Take the field's `id`: the web `id`, `AutomationId`, or the part of the Android `resource-id`
   after `:id/`. Skip an `id` made only of digits.
2. Without a usable `id`, take its name: the web `name` attribute, else the accessible name.
3. Split camelCase words, turn each run of other characters into `_`, and uppercase the result.
4. Add `_PASSWORD` unless the result already contains `PASSWORD`. Use `PASSWORD` when nothing is
   left. Prefix `FIELD_` when it starts with a digit.
5. The same field always gets the same variable. A field is its locator on one page or surface,
   so the same locator after a navigation is a different field. A different field that lands on a
   taken name, `PASSWORD` included, gets `_2`, then `_3`, and so on.

A recording with one password field is unchanged from today. Examples, each as the second password
field in its recording:

| Second field | Variable |
|---|---|
| Web `<input type="password" id="confirmPassword">` | `CONFIRM_PASSWORD` |
| Web `<input type="password" name="pin">` | `PIN_PASSWORD` |
| Web `<input type="password" id="password">`, on a second page | `PASSWORD_2` |
| Android `com.android.settings:id/password_entry` | `PASSWORD_ENTRY` |
| Windows `AutomationId` `104`, `Name` "Admin key" | `ADMIN_KEY_PASSWORD` |

A step types its variable: `{"type": {"keys": "$CONFIRM_PASSWORD", "elementId": "confirmPassword"}}`.
At run time, Doc Detective replaces `$CONFIRM_PASSWORD` with that environment variable's value, and
masks it in output (ADR 01178). The value can come from the shell, or from the project's `.env`
file, which fills unset variables (ADR 01165). A test can also load a file with a `loadVariables`
step. An unset variable isn't replaced, so the step would type the literal text.

So the recorder flags every variable it wrote:

- On save, stderr lists them. The line prints even with `--quiet`, because the test can't pass
  without them.
- With `--json`, the output gains `variables`, an array of names. It's `[]` when there are none.
- The Recorder window shows the list beside **Save**, and each such step names its variable.

### Interface

No config keys change. `record`'s `<url>` argument becomes optional, and it gains three flags.
`inspect` gains `--platform` and `--device`, which amends ADR 01271's `inspect` interface. Both
commands use the same names, values, and messages.

`record`:

| Argument or flag | Type | Default | Effect |
|---|---|---|---|
| `[url]` | string | none | Page to record, as before. |
| `--app <app>` | string | none | Starts this app and records it, as `startSurface`'s `app`: a Windows path or AUMID, or an Android package with `--platform android`. |
| `--device <name>` | string | the context's default device | Android emulator to use, as `startSurface`'s `device.name`. Needs `--app`. |
| `--platform <platform>` | `android` or `ios` | none | Mobile platform for `--app`, as `startSurface`'s `device.platform`. Needs `--app`. `record` records `android`. `ios` is a usage error. |

`inspect`, with the rows ADR 01271 already has (`[url]`, `--app`, `-o`, `--stdio`):

| Flag | Type | Default | Effect |
|---|---|---|---|
| `--device <name>` | string | the context's default device | Android emulator or iOS simulator to use, as `startSurface`'s `device.name`. Needs `--app`. |
| `--platform <platform>` | `android` or `ios` | none | Mobile platform for `--app`, as `startSurface`'s `device.platform`. Needs `--app`. |

Under `inspect --stdio`, a `start` request with a full `startSurface` value still covers anything
the flags can't say.

For `record`, `[url]` and `--app` combine into one test with two surfaces. One of them is
required. Every other flag (`-o`, `-y`, `--replay`, `--no-editor`, `--quiet`, `--json`) works as in
ADRs 01278 and 01270.

The saved spec is an ordinary v3 spec. The first step starts the app:

```json
{
  "tests": [
    {
      "description": "Recorded from `charmap`",
      "steps": [
        { "startSurface": { "app": "C:\\Windows\\System32\\charmap.exe" } },
        { "click": { "elementId": "103" } },
        { "type": { "keys": "abc", "elementId": "104" } }
      ]
    }
  ]
}
```

With `--platform android`, the test also gains `"runOn": [{ "platforms": "android" }]`, so `run`
starts it on an emulator, and `startSurface` carries `"device": { "platform": "android" }`, with
`--device` as its `name`.

With `--json`, `record` prints one object, for web pages and apps:

```json
{ "output": "/work/sign-up.spec.json", "steps": 5, "variables": ["PASSWORD", "CONFIRM_PASSWORD"] }
```

The programmatic API doesn't change.

#### Messages

Stderr unless noted. Exit codes follow ADR 01146: `2` when the CLI couldn't proceed.

| When | Message | Exit |
|---|---|---|
| Recording an app starts, with the editor (not with `--quiet`) | `Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish.` | none |
| Recording an app starts, `--no-editor` (not with `--quiet`) | `Recording. Use the app, then press Enter here or close the app to stop.` | none |
| Neither `[url]` nor `--app` | ``Couldn't start recording: give a URL or `--app`.`` | 2 |
| `--device` or `--platform` without `--app` | ``Couldn't start recording: `--device` and `--platform` need `--app`.`` (`inspect`: ``Couldn't start inspecting: `--device` and `--platform` need `--app`.``) | 2 |
| `--platform` isn't `android` or `ios` | ``error: option '--platform <platform>' argument '<value>' is invalid. Allowed choices are android, ios.``, from commander, for both commands | 2 |
| `--app` on a host other than Windows with no `--platform`, `--platform ios`, or an Android device that isn't an emulator | ``Couldn't start recording: recording an app works on Windows and on Android emulators.`` | 2 |
| Windows with no interactive desktop (the helper reports it) | ``Couldn't record `<app>`: recording an app needs a display, and none is available.`` | 2 |
| The Windows helper can't start for any other reason | ``Couldn't start the app recorder: <the helper's error>`` (for example ``Couldn't start the app recorder: Couldn't install the mouse hook.``), or ``Couldn't start the app recorder: `powershell.exe` didn't run.`` or ``Couldn't start the app recorder: it exited with code <code>.`` | 2 |
| Android touch input can't be read | ``Couldn't record on `<device>`: Doc Detective couldn't read the emulator's touchscreen.`` | 2 |
| The helper stops mid-recording | ``Couldn't keep recording `<app>`: the recorder stopped. The steps so far are kept.`` Then the save flow. | per the save |
| A click lands in an app running as administrator (Windows, once per window) | ``Couldn't record clicks in `<window>`: it runs as administrator and Doc Detective doesn't. Run the terminal as administrator to record it.`` | none |
| The surface can't start | the `startSurface` step's own failure message | 2 |
| Saved with one password field (also with `--quiet`) | ``Set `PASSWORD` before you run the test. The recording kept no password, so its step types that variable. Set it in your shell or in the project's `.env` file.`` | 0 |
| Saved with several password fields (also with `--quiet`) | ``Set `PASSWORD` and `CONFIRM_PASSWORD` before you run the test. The recording kept no passwords, so their steps type those variables. Set them in your shell or in the project's `.env` file.`` Three or more join as `` `A`, `B`, and `C` ``. | 0 |
| Saved, nothing to save, `--output` exists | as in ADRs 01278 and 01270 | 0, 1, 2 |

The current `error: missing required argument 'url'` for a bare `record` becomes the "give a URL
or `--app`" message above. The exit code stays 2.

#### Invocation ladder

```console
$ npx doc-detective record --app "C:\Windows\System32\charmap.exe"
Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish.
Saved 3 steps to `C:\work\recording.spec.json`. Run them with `npx doc-detective run C:\work\recording.spec.json`.

$ npx doc-detective record --app "C:\Windows\System32\charmap.exe" --no-editor
Recording. Use the app, then press Enter here or close the app to stop.
? Steps to keep …
Saved 4 steps to `C:\work\recording.spec.json`. …

$ npx doc-detective record --app com.android.settings --platform android
Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish.
Saved 3 steps to `/work/recording.spec.json`. …

$ npx doc-detective record --app com.example.notes --platform android --device Pixel_8 -o notes.spec.json --yes
Recording. Use the app, then press Enter here or close the app to stop.
Saved 5 steps to `/work/notes.spec.json`. …

$ npx doc-detective record https://example.com/login -o sign-in.spec.json --yes --quiet
Saved 4 steps to `/work/sign-in.spec.json`. Run them with `npx doc-detective run /work/sign-in.spec.json`.
Set `PASSWORD` before you run the test. The recording kept no password, so its step types that variable. Set it in your shell or in the project's `.env` file.

$ npx doc-detective record https://example.com/sign-up -o sign-up.spec.json --yes --json
{"output":"/work/sign-up.spec.json","steps":5,"variables":["PASSWORD","CONFIRM_PASSWORD"]}
Set `PASSWORD` and `CONFIRM_PASSWORD` before you run the test. …              # stderr

$ npx doc-detective inspect --app com.example.notes --platform android --device Pixel_8 --stdio
{"event":"ready"}

$ npx doc-detective record https://example.com --app com.example.notes --platform android --device Pixel_8 -o mixed.spec.json --yes --replay --quiet --json
{"output":"/work/mixed.spec.json","steps":7,"variables":[]}
… the replay's run output …                                                  # exit = the run's

$ npx doc-detective record
Couldn't start recording: give a URL or `--app`.                             # exit 2

$ npx doc-detective record https://example.com --device Pixel_8
Couldn't start recording: `--device` and `--platform` need `--app`.          # exit 2

$ npx doc-detective inspect --device Pixel_8 --stdio
Couldn't start inspecting: `--device` and `--platform` need `--app`.         # exit 2

$ npx doc-detective record --app com.example.notes --platform web
error: option '--platform <platform>' argument 'web' is invalid. Allowed choices are android, ios.   # exit 2

$ npx doc-detective record --app com.apple.TextEdit                          # on macOS
Couldn't start recording: recording an app works on Windows and on Android emulators.   # exit 2

$ npx doc-detective record --app com.example.notes --platform ios --device "iPhone 16"
Couldn't start recording: recording an app works on Windows and on Android emulators.   # exit 2
```

With `--platform android`, `--app` names an Android package. If that app isn't on the device,
`startSurface` fails with its own message, and the exit code is 2.

### Security and privacy

- No helper records characters from a keyboard hook. Hooks report only Enter, Tab, and Escape.
  Text comes from the field's value after the user types.
- Secure fields are never read. Each platform flags them: UIA `IsPassword` and Android
  `password="true"`. The step types a variable, and the user is told to set it.
- Events outside the app's windows are dropped in the helper, before they reach Node. On Android,
  the emulator filters keys before they leave it.
- The helpers run only while `record --app` runs, and write nothing to disk. Nothing is installed
  on the emulator.
- Every helper ships as source in the npm package, so users can read what runs. Nothing is
  downloaded.

### Spike results

#### Windows

A throwaway PowerShell spike (`.tmp/uia-spike.ps1`, not committed) ran on Windows 11 at 150% display
scaling (2560×1440, 144 DPI). It started its own Character Map, then clicked **Select**, **Copy**,
and the **Characters to copy** field with `SendInput`. It typed `abc` only after checking that
Character Map was the foreground window.

- **Hooks**: a `WH_MOUSE_LL` and a `WH_KEYBOARD_LL` hook on their own message-loop thread saw every
  synthetic event. Each event's `injected` flag was set, which fixtures can rely on.
- **Elements**: `ElementFromPoint` returned the right element for all three clicks. For example,
  `{"automationId":"103","name":"Select","controlType":"ControlType.Pane","className":"Button"}`.
  The field was `{"automationId":"104","name":"Characters to copy :","controlType":"ControlType.Edit"}`.
- **Typing**: the focused element at each key was the field. Its `ValuePattern` value afterwards
  was `!abc`. That's the character **Select** added, then the typed text.
- **Latency**: `ElementFromPoint` took about 11 ms cold and 1 to 2 ms warm.
- **DPI**: with per-monitor awareness v2, the hook points fell inside the UIA rectangles. With the
  UIA thread DPI-unaware, the same physical points resolved to a different app's window. UIA read
  them as logical pixels, 1.5 times too far. So the helper must set per-monitor awareness v2.
- **Roles**: the spike read Character Map's Win32 buttons as `ControlType.Pane`. The helper reads
  them through the control view and reports `Button`. Recorded steps use `AutomationId`, so the
  role doesn't affect replay. The role mapping in ADR 01271 takes the control type as given.
- The spike stopped only the Character Map it started. No other process was touched.

#### Android

Two spikes (`.tmp/android-spike/`, not committed) ran on the same Windows host, on emulators only.
Each used a fresh AVD on the `android-36` `google_apis` x86_64 image. Each booted with the runner's
own arguments: `-avd`, `-port`, headless, `-no-snapshot`, and `-no-boot-anim`. Boot took about 21
seconds on WHPX. Every adb command named the emulator's serial.

The no-APK spike also started Appium from Doc Detective's runtime cache. It opened a UiAutomator2
session on Settings with the runner's capabilities, as `startSurface` does.

- **`uiautomator events`, alone**: a tap on "Network & internet" printed `TYPE_VIEW_CLICKED`, with
  class `LinearLayout` and text `[Network & internet, Mobile, Wi‑Fi, hotspot]`. The screen-lock
  password field printed `Password: true` and description "Device password". No event carried a
  `resource-id`.
- **`uiautomator events`, password text**: each `TYPE_VIEW_TEXT_CHANGED` showed the newest
  character before it was masked, such as `[h•]` and `[••••••2•]`.
- **`uiautomator events`, with Appium attached**: it printed nothing, with the same taps, until
  its 30-second timeout. The Appium session kept working. So this route fails in the runner's real
  situation.
- **`getevent`, with Appium attached**: `getevent -p` listed `virtio_input_multi_touch_1` with
  both axes from 0 to 32767, and `wm size` was 1080×2400. A touch sent with `emu event send` at
  12985, 9625 showed in `getevent -lt` as those values. It also opened "Network & internet",
  so it was a real tap. The capture code later settled on `emu event mouse`, which takes pixels and
  sends the touch-down and touch-up the capture needs.
- **`adb shell input tap`**: `getevent` didn't see it, because it injects above the touch device.
- **Hit-test, with Appium attached**: the scaled point, 428, 705, fell in three elements of the
  page source. The smallest was a `TextView` with `resource-id` `android:id/title` and text
  "Network & internet". The page source took 969 ms cold and 143 to 487 ms warm.
- **Password, with Appium attached**: after typing 8 characters, the page source had
  `com.android.settings:id/password_entry` with `password="true"`. Its `text` was 8 bullets, with
  no character shown.

The APK spike built a 40-line `AccessibilityService` with the SDK's `javac`, `d8`, `aapt2`,
`zipalign`, and `apksigner`, with no Gradle. Enabled through `settings put secure`, it reported the
same click, plus `resource-id` on typing and `isPassword()` on the password field. Reinstalling a
build signed with another key failed with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. It wasn't tried
with Appium attached, because the `getevent` route made it unnecessary.

Each spike set no screen lock, stopped only its own emulator and Appium, and deleted its AVD. The
machine's other AVD wasn't booted.

### Consequences

- Good: users record an app by using it, and get the same steps and locators `inspect` writes.
- Good: typed text never passes through a keyboard hook, so no helper is a keylogger.
- Good: Windows needs no binary and no permission. Android needs nothing installed.
- Good: nothing is signed or hosted outside npm, so no signing key is needed.
- Bad: a helper in PowerShell with C#. Android's logic lives in Node.
- Bad: on Android, a fast tap can be checked against the screen before it.
- Bad: Android works on emulators only.
- Bad: macOS and iOS can't record yet. They get a usage error until the later ADR.
- Changed for web recordings: the second and later password fields get their own variables. A
  recording with one password field still types `$PASSWORD`, as before.
- Changed: `record --json` output gains `variables`, and saving prints which variables to set.
- Changed: `inspect` gains `--platform` and `--device` (amends ADR 01271).
- Good: a test with two password fields can now hold two different values.

### Confirmation

- `test/recorder-native-events.test.js`: the Windows and Android event shapes above map onto ADR
  01271's tree shape and a `RecorderEvent`. Events outside the app's windows are dropped. Enter,
  Tab, and Escape fold into `type`. A password `input` carries no value.
- `test/native-android.test.js`: `getevent -lt` lines become pixel points across axis
  ranges, screen sizes, and rotations. Hit-testing picks the smallest element. A field with
  `password="true"` is never read. Every adb call names `-s emulator-NNNN`.
- `test/recorder-steps.test.js`: the first password field types `$PASSWORD`. Then the naming rule,
  every row of its table, digits-only ids, collisions with `PASSWORD`, and one field reused. Web
  and app password events give the same steps.
- `test/native-windows.test.js` and `test/recorder-command.test.js`: against a fake helper, the
  helper pauses during **Run and add**, and a helper crash keeps the steps. The recorder resends
  the `windows` command when the surface's windows change.
- `test/recorder-command.test.js` and `test/inspect-command.test.js`: the new flags on both
  commands, every message above, and the exit codes. The unsupported-target error covers macOS,
  Linux, `--platform ios`, and a non-emulator Android device. The variables message prints with
  and without `--quiet`, and `--json` carries `variables`.
- Fixtures, each PASS or SKIPPED:
  - `test/core-artifacts/cli/record-app.spec.json`, in the `general` bundle. One test is `runOn`
    Windows: a script starts `record --app` on Character Map with `--yes`. It clicks and types with
    `SendInput`, then sends Enter. `runShell` checks the saved steps' locators and that no typed
    password is in the file, then replays. Another test is `runOn` macOS and Linux: it asserts the
    unsupported-target message and exit 2.
  - `test/core-artifacts/apps-android/record-android.spec.json`, `runOn` platform `android`. It
    runs on the Linux KVM legs that already run `apps-android` (`fixtures-android-reuse` and the
    managed-boot leg in `.github/workflows/fixtures.yml`), which require a PASS. Taps go through
    `adb -s <emulator> emu event mouse`. It covers a row click, Settings search, and the screen-lock
    password field's variable. The general matrix SKIPs it, as it does every `apps-android` spec.
  - `test/core-artifacts/cli/record.spec.json` gains a password field on the local test page. It
    checks the step's variable, the stderr message, and `variables` in `--json`.
- Never Notepad in tests: on Windows 11 it hands off to the Store app, which may hold the user's
  own windows.

### Documentation impact

Yes. The CLI reference gains `--app`, `--device`, and `--platform` on `record`, `--device` and
`--platform` on `inspect`, and the new messages. The journey page from ADR 01271 gains "Record
yourself using the app", for Windows and Android emulators. It serves Wren (W1, W3). Priya (P1)
gets the CI notes: Windows runners record Windows apps, and Linux runners with KVM record Android.
The recording page for web pages changes too. It explains password variables and how to set them in
the shell, `.env`, or CI secrets.

## Pros and Cons of the Options

### A. Accessibility helpers per platform

- Good: sees the user's own actions, and names elements with the identifiers the drivers replay.
- Good: typed values come from controls, so passwords can be skipped by the platform's own flag.
- Bad: one helper per desktop platform.
- Neutral: on Android, A falls back to B's hit-test, because no observer works there with the
  Appium session attached.

### B. Coordinates plus page-source hit-test everywhere

- Good: one approach on every platform.
- Bad: page source takes from 150 ms to over a second, so the tree can be stale at the click.
- Bad: on the desktop, the platform's own hit-test is faster and always current.

### C. Inspect and do only

- Good: no new code, no permissions.
- Bad: the user can't demonstrate the procedure in the app itself.

### D. Native Node addons

- Good: no extra process.
- Bad: prebuilt binaries per OS, CPU, and Node ABI, and exposure to the runtime prune hazard.
- Bad: a crash in the hook takes the CLI down with it.
