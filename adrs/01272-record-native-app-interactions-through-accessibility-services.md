---
status: proposed
date: 2026-12-10
decision-makers: hawkeyexl
---

# Record a user's own actions in native apps through each platform's accessibility services

## Context and Problem Statement

ADR 01269 records a web page by injecting a capture script. ADR 01271 added app surfaces to the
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
are exactly the fields ADR 01271 maps to `elementId` and `elementAria`. Reasons 1 and 3 still
hold, and this ADR accepts them as the price, platform by platform.

How does `doc-detective record` capture the user's clicks and typing in a native app, on Windows,
macOS, Android, and iOS? The result must be the same steps, locators, and Recorder window that
`inspect` produces.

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

Chosen option: **A**. It's the only option that sees what the user does, and names the element
with the platform's own identifiers.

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

### Per platform

| Platform | Clicks | Typing | Secure fields | Permission | Helper |
|---|---|---|---|---|---|
| Windows | Low-level mouse hook, then UI Automation `ElementFromPoint` | UIA value-changed and text-changed events on the focused element. The keyboard hook reports only Enter, Tab, and Escape. | UIA `IsPassword` | None | PowerShell script with inline C#, shipped in the npm package |
| macOS | Listen-only `CGEventTap`, then `AXUIElementCopyElementAtPosition` | `AXObserver` value-changed notifications. The tap reports only Return, Tab, and Escape. | `AXSecureTextField` subrole. Secure Event Input also hides keys from taps. | Accessibility and Input Monitoring, for the app that runs Doc Detective | Signed and notarized Swift binary, downloaded on first use |
| Android | `AccessibilityService`, `TYPE_VIEW_CLICKED` with its source node and event text | `TYPE_VIEW_TEXT_CHANGED` | `AccessibilityEvent.isPassword()` and `AccessibilityNodeInfo.isPassword()` | None beyond adb. The recorder enables the service itself. | APK, downloaded on first use, installed with adb |
| iOS Simulator | The macOS tap, on the Simulator window, then a hit-test of the XCUITest page source | Page source `value` after typing pauses. The tap reports only Return, Tab, and Escape. | `XCUIElementTypeSecureTextField` | Accessibility and Input Monitoring, as on macOS | The macOS binary |
| iOS device | Not supported | | | | |

#### Windows

The helper is `src/recorder/native/windows.ps1`, run with `powershell.exe -NoProfile
-ExecutionPolicy Bypass -File`. It compiles its hook code with `Add-Type` at start. The Windows app
driver, NovaWindows, already runs on PowerShell and UI Automation, so nothing new ships.

- The hook callback only queues the point. UI Automation calls happen on another thread. Windows
  removes a low-level hook whose callback runs past `LowLevelHooksTimeout`.
- The helper sets per-monitor DPI awareness v2 on both threads. Hook points and UIA rectangles are
  then both physical pixels.
- Locators come from `AutomationId`, then `Name` with the control type.
- An app running as administrator can't be read from a normal process. The helper reports that
  once, and records nothing from it.
- A Group Policy that forces `AllSigned` blocks the script. NovaWindows has the same limit.

A .NET single-file helper was the alternative. It needs a signed binary, a download, and
SmartScreen trust, and gains nothing the spike needed.

#### macOS

The helper is `dd-recorder-mac`, a universal Swift binary. CI builds, signs, and notarizes it, and
publishes it as a release asset. The runtime downloads it on first use into the cache directory. It
checks a pinned sha256, as `src/runtime/toolchains.ts` does for toolchains and `windowsBash.ts` does
for MinGit.

- macOS grants Accessibility and Input Monitoring to the responsible process, the terminal or IDE.
  The Mac2 app driver already needs Accessibility there.
- The helper calls `CGRequestListenEventAccess()` once, which shows the system prompt. Some macOS
  versions need the terminal restarted after the grant.
- The tap and AX positions are both global display points, top-left origin. Retina scaling doesn't
  enter.

Compiling the helper on the user's machine with `swiftc` was the alternative. It needs the Xcode
command-line tools on every Mac, not only iOS users' Macs.

#### Android

The helper is a small APK, `dd-recorder.apk`, with one `AccessibilityService` in plain Java. CI
builds it with the SDK's own build tools (`javac`, `d8`, `aapt2`, `apksigner`), with no Gradle. It
signs it with one long-lived key and publishes it with a pinned sha256, like the macOS binary.

- The recorder installs it with `adb install -r`. A copy signed with another key can't be updated
  in place, so the recorder uninstalls that copy first.
- It enables the service with `adb shell settings put secure enabled_accessibility_services`,
  appended to the current list. On exit it restores the previous list. TalkBack or another
  service stays as the user had it.
- The service writes one JSON line per event to logcat, under its own tag. The recorder reads
  them with `adb logcat`. No socket, port, or app permission is needed.
- The surface starts with `appium:disableSuppressAccessibilityService` set to `true`. Without it,
  the UiAutomator2 instrumentation suppresses other accessibility services.
- Locators come from `resource-id`, then `content-desc`, then `text`, as in ADR 01271.
- A click's source is often a clickable row with none of those. The row's text is in its children.
  The service then sends the event's text list, and its first entry becomes `elementText`.
- Recording runs on the emulators `startSurface` manages. Every adb command names the emulator's
  serial, so a phone plugged into the same machine is never touched.

The alternative, `adb shell getevent` plus a `uiautomator dump` hit-test, needs no APK. But
`getevent` reports raw touchscreen units, needing per-device scaling. It can't see what the
keyboard typed. And a dump takes a second or more, so the tree is often stale by the next tap. It
also can't tell a password field until after the fact. The spike below proved the APK route, so
the `getevent` route wasn't built.

#### iOS

iOS has no accessibility observer one app can use on another. So recording works on the Simulator
only.

- The macOS helper taps clicks and keys on the Simulator window.
- It maps the click to device points. It subtracts the device screen's frame in the window, then
  scales by device width over frame width. The frame is read on every click, since the window can
  be resized.
- The recorder hit-tests the latest XCUITest page source at that point, as the Inspect tab does
  for a screenshot click. It refreshes the page source after every event and when idle.
- A tap that lands before the refresh finishes uses the previous tree. Its step shows "Checked
  against the screen before this tap." in the Recorder window.

A real device fails at start with the message below.

### Password fields, on web pages and in apps

Today the web recorder writes `"keys": "$PASSWORD"` for every password field (ADR 01269).
`capture.ts` never stores the value, and `steps.ts` writes the placeholder. Two password fields
then share one variable, and nothing tells the user to set it.

This ADR changes that for `record <url>` and `record --app` alike. Each password field gets its
own variable, named from the field:

1. Take the field's `id`: the web `id`, `AutomationId`, the macOS `identifier`, the part of the
   Android `resource-id` after `:id/`, or the iOS `name`. Skip an `id` made only of digits.
2. Without a usable `id`, take its name: the web `name` attribute, else the accessible name.
3. Split camelCase words, turn each run of other characters into `_`, and uppercase the result.
4. Add `_PASSWORD` unless the result already contains `PASSWORD`. Use `PASSWORD` when nothing is
   left. Prefix `FIELD_` when it starts with a digit.
5. The same field always gets the same variable. A different field that lands on a taken name gets
   `_2`, then `_3`, and so on.

| Field | Variable |
|---|---|
| Web `<input type="password" id="password">` | `PASSWORD` |
| Web `<input type="password" id="loginPassword">` | `LOGIN_PASSWORD` |
| Web `<input type="password" name="pin">` | `PIN_PASSWORD` |
| Android `com.android.settings:id/password_entry` | `PASSWORD_ENTRY` |
| Windows `AutomationId` `104`, `Name` "Admin key" | `ADMIN_KEY_PASSWORD` |

The step types the variable: `{"type": {"keys": "$LOGIN_PASSWORD", "elementId": "loginPassword"}}`.
At run time, Doc Detective replaces `$LOGIN_PASSWORD` with that environment variable's value, and
masks it in output (ADR 01178). The value can come from the shell, or from the project's `.env`
file, which fills unset variables (ADR 01165). A test can also load a file with a `loadVariables`
step. An unset variable isn't replaced, so the step would type the literal text.

So the recorder flags every variable it wrote:

- On save, stderr lists them. The line prints even with `--quiet`, because the test can't pass
  without them.
- With `--json`, the output gains `variables`, an array of names. It's `[]` when there are none.
- The Recorder window shows the list beside **Save**, and each such step names its variable.

### Interface

No config keys change. `record`'s `<url>` argument becomes optional, and three flags are added.

| Argument or flag | Type | Default | Effect |
|---|---|---|---|
| `[url]` | string | none | Page to record, as before. |
| `--app <app>` | string | none | Starts this app and records it, as `startSurface`'s `app`: a path, AUMID, bundle ID, or package. |
| `--device <name>` | string | the context's default device | Android emulator or iOS simulator to use, as `startSurface`'s `device.name`. Needs `--app`. |
| `--platform <platform>` | `android` or `ios` | none | Mobile platform for `--app`, as `startSurface`'s `device.platform`. Needs `--app`. |

`[url]` and `--app` combine into one test with two surfaces. One of them is required. Every other
flag (`-o`, `-y`, `--replay`, `--no-editor`, `--quiet`, `--json`) works as in ADRs 01269 and
01270. Recording an app always shows its window. A headless emulator setting is ignored.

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

With `--json`, `record` prints one object, for web pages and apps:

```json
{ "output": "/work/sign-in.spec.json", "steps": 4, "variables": ["LOGIN_PASSWORD"] }
```

The helpers' JSON-lines events are internal and aren't a public interface. The programmatic API
doesn't change.

#### Messages

Stderr unless noted. Exit codes follow ADR 01146: `2` when the CLI couldn't proceed.

| When | Message | Exit |
|---|---|---|
| Recording an app starts, with the editor (not with `--quiet`) | `Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish.` | none |
| Recording an app starts, `--no-editor` (not with `--quiet`) | `Recording. Use the app, then press Enter here or close the app to stop.` | none |
| Neither `[url]` nor `--app` | ``Couldn't start recording: give a URL or `--app`.`` | 2 |
| `--device` or `--platform` without `--app` | ``Couldn't start recording: `--device` and `--platform` need `--app`.`` | 2 |
| `--app` on a host other than Windows or macOS, with no `--platform` | ``Couldn't record `<app>`: app recording runs on Windows and macOS, and on Android emulators and iOS simulators.`` | 2 |
| No display | ``Couldn't record `<app>`: recording an app needs a display, and none is available.`` | 2 |
| macOS Accessibility not granted | ``Couldn't record `<app>`: macOS Accessibility permission isn't granted. Open System Settings → Privacy & Security → Accessibility, enable the app that runs Doc Detective, then rerun.`` | 2 |
| macOS Input Monitoring not granted | ``Couldn't record `<app>`: macOS Input Monitoring permission isn't granted. Open System Settings → Privacy & Security → Input Monitoring, enable the app that runs Doc Detective, then restart it and rerun.`` | 2 |
| `--platform ios` with a real device | ``Couldn't record on `<device>`: recording works on iOS simulators only.`` | 2 |
| The helper can't download or fails its checksum | ``Couldn't install the app recorder for `<platform>`. <cause in words>.`` | 2 |
| The Android service can't be enabled | ``Couldn't record on `<device>`: Android didn't enable the recorder's accessibility service.`` | 2 |
| The helper stops mid-recording | ``Couldn't keep recording `<app>`: the recorder stopped. The steps so far are kept.`` Then the save flow. | per the save |
| A click lands in an app running as administrator (Windows, once) | ``Couldn't record clicks in `<window>`: it runs as administrator and Doc Detective doesn't. Run the terminal as administrator to record it.`` | none |
| The surface can't start | the `startSurface` step's own failure message | 2 |
| Saved with password fields, one variable (also with `--quiet`) | ``Set `LOGIN_PASSWORD` before you run the test. The recording kept no password, so its step types that variable. Set it in your shell or in the project's `.env` file.`` | 0 |
| Saved with password fields, several variables (also with `--quiet`) | ``Set `LOGIN_PASSWORD` and `ADMIN_PASSWORD` before you run the test. The recording kept no passwords, so their steps type those variables. Set them in your shell or in the project's `.env` file.`` | 0 |
| Saved, nothing to save, `--output` exists | as in ADRs 01269 and 01270 | 0, 1, 2 |

The current `error: missing required argument 'url'` for a bare `record` becomes the "give a URL
or `--app`" message above. The exit code stays 2.

#### Invocation ladder

```console
$ npx doc-detective record --app "C:\Windows\System32\charmap.exe"
Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish.
Saved 3 steps to `C:\work\recording.spec.json`. Run them with `npx doc-detective run C:\work\recording.spec.json`.

$ npx doc-detective record --app com.apple.TextEdit --no-editor
Recording. Use the app, then press Enter here or close the app to stop.
? Steps to keep …
Saved 4 steps to `/work/recording.spec.json`. …

$ npx doc-detective record --app com.example.notes --platform android --device Pixel_8 -o notes.spec.json --yes
Recording. Use the app, then press Enter here or close the app to stop.
Saved 5 steps to `/work/notes.spec.json`. …

$ npx doc-detective record --app com.example.notes --platform ios --device "iPhone 16" -o notes-ios.spec.json --yes

$ npx doc-detective record https://example.com/login -o sign-in.spec.json --yes --quiet
Saved 4 steps to `/work/sign-in.spec.json`. Run them with `npx doc-detective run /work/sign-in.spec.json`.
Set `LOGIN_PASSWORD` before you run the test. The recording kept no password, so its step types that variable. Set it in your shell or in the project's `.env` file.

$ npx doc-detective record https://example.com --app com.example.notes --platform android --device Pixel_8 -o mixed.spec.json --yes --replay --quiet --json
{"output":"/work/mixed.spec.json","steps":7,"variables":[]}
… the replay's run output …                                                  # exit = the run's

$ npx doc-detective record
Couldn't start recording: give a URL or `--app`.                             # exit 2

$ npx doc-detective record https://example.com --device Pixel_8
Couldn't start recording: `--device` and `--platform` need `--app`.          # exit 2

$ npx doc-detective record --app com.example.notes --platform web
error: option '--platform <platform>' argument 'web' is invalid. Allowed choices are android, ios.   # exit 2

$ npx doc-detective record --app com.apple.TextEdit          # Input Monitoring not granted
Couldn't record `com.apple.TextEdit`: macOS Input Monitoring permission isn't granted. …   # exit 2

$ npx doc-detective record --app com.example.notes --platform ios --device "Pat's iPhone"
Couldn't record on `Pat's iPhone`: recording works on iOS simulators only.   # exit 2
```

With `--platform`, `--app` names a mobile app: an Android package or an iOS bundle ID. If that
app isn't on the device, `startSurface` fails with its own message, and the exit code is 2.

### Security and privacy

- No helper records characters from a keyboard hook. Hooks and taps report only Enter or Return,
  Tab, and Escape. Text comes from the field's value after the user types.
- Secure fields are never read. Each platform flags them: UIA `IsPassword`, the macOS
  `AXSecureTextField` subrole, Android `isPassword()`, and iOS `XCUIElementTypeSecureTextField`.
  The step types a variable named from the field, and the user is told to set it.
- Events outside the app's windows are dropped in the helper, before they reach Node.
- The helpers run only while `record --app` runs. They write nothing to disk. Android's service is
  disabled on exit, including on Ctrl+C.
- The macOS and Android helpers are pinned by sha256. The Windows helper is a script in the npm
  package, so users can read it.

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
- **Roles**: Character Map's Win32 buttons report `ControlType.Pane`, not `Button`. Recorded steps
  use `AutomationId`, so this doesn't affect replay. The role mapping in ADR 01271 takes the
  control type as given.
- The spike stopped only the Character Map it started. No other process was touched.

#### Android

A second spike (`.tmp/android-spike/`, not committed) built a 40-line `AccessibilityService` on the
same Windows host. It used only the installed SDK: `javac`, `d8`, `aapt2`, `zipalign`, and
`apksigner`, with no Gradle.

- **Emulator**: a fresh AVD on the `android-36` `google_apis` x86_64 image, booted with the
  runner's own arguments (`-avd`, `-port 5580`, headless, `-no-snapshot`, `-no-boot-anim`). It was
  ready in about 21 seconds on WHPX. Every adb command named `emulator-5580`.
- **Enabling**: `adb install`, then `settings put secure enabled_accessibility_services`. `dumpsys
  accessibility` then listed the service as bound. No dialog or tap was needed.
- **Click**: tapping "Network & internet" in Settings gave `TYPE_VIEW_CLICKED`. Its source was the
  row, a `LinearLayout` with no id, text, or description. The event text was `[Network & internet,
  Mobile, Wi‑Fi, hotspot]`. So the first entry is the locator, `elementText`.
- **Typing**: typing in Settings search gave `TYPE_VIEW_TEXT_CHANGED` per character. Each carried
  `resource-id` `com.google.android.settings.intelligence:id/open_search_view_edit_text` and the
  field's full text. `eventsToSteps()` collapses those into one `type` step.
- **Password**: the screen-lock password field gave `TYPE_VIEW_CLICKED`, then one
  `TYPE_VIEW_TEXT_CHANGED` per character. The event and node both had `isPassword()` true. The node
  had `resource-id` `com.android.settings:id/password_entry` and description "Device password". The
  service read no text from it. The spike backed out without setting a lock.
- **Signing**: reinstalling a build signed with a new key failed with
  `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. Hence one long-lived release key, and uninstall on mismatch.
- **Not verified**: the service alongside a live UiAutomator2 session, with
  `disableSuppressAccessibilityService`. The spike used `uiautomator dump` between events only.
- The spike stopped its own emulator with `adb -s emulator-5580 emu kill`, and deleted its AVD. The
  machine's other AVD wasn't booted.

### Consequences

- Good: users record an app by using it, and get the same steps and locators `inspect` writes.
- Good: typed text never passes through a keyboard hook, so no helper is a keylogger.
- Good: Windows needs no binary and no permission.
- Neutral: Doc Detective publishes two signed artifacts, a macOS binary and an Android APK, outside
  npm. Each release pins their checksums.
- Bad: four helpers in three languages: PowerShell with C#, Swift, and Kotlin.
- Bad: macOS needs two permissions, and the Input Monitoring grant can need a terminal restart.
- Bad: iOS works on the Simulator only, and a fast tap can use the screen before it.
- Bad: as on the web, a `type` step appends to a field that was filled before recording.
- Changed for web recordings too: a password field types a variable named from the field, not
  always `$PASSWORD`. Specs recorded before keep working. A new recording of the same page may need
  a different variable, such as `LOGIN_PASSWORD`.
- Changed: `record --json` output gains `variables`, and saving prints which variables to set.
- Good: a test with two password fields can now hold two different values.

### Confirmation

- `test/recorder-native-events.test.js`: each platform's event shape maps onto ADR 01271's tree
  shape and a `RecorderEvent`. Events outside the app's windows are dropped. Enter, Tab, and
  Escape fold into `type`. An Android row click with no id takes its first event text.
- `test/recorder-steps.test.js`: the variable-naming rule, every row of its table, digits-only ids,
  collisions, and one field reused. Web and app password events give the same steps.
- `test/recorder-command.test.js` also covers the variables message, with and without `--quiet`,
  and `variables` in `--json`.
- `test/recorder-native-session.test.js`: against a fake helper, the helper pauses during
  **Run and add**, a helper crash keeps the steps, and Android's service list is restored.
- `test/recorder-command.test.js`: the new flags, every message above, and the exit codes.
- `test/recorder-ios-mapping.test.js`: Simulator window points map to device points across window
  sizes.
- Fixtures, each PASS or SKIPPED:
  - `test/core-artifacts/cli/record-app.spec.json`, `runOn` Windows: a script starts
    `record --app` on Character Map with `--yes`. It clicks and types with `SendInput`, then sends
    Enter. `runShell` checks the saved steps' locators and `$PASSWORD`-free values, then replays.
    The same spec runs TextEdit on macOS. It's SKIPPED where the runner lacks Accessibility or
    Input Monitoring.
  - `test/core-artifacts/apps-android/record-android.spec.json`: an emulator, taps through
    `adb -s <emulator> shell input`, on the Linux job that already runs Android app surfaces. It
    covers a row click, Settings search, and the screen-lock password field's variable.
  - `test/core-artifacts/cli/record.spec.json` gains a password field on the local test page. It
    checks the step's variable, the stderr message, and `variables` in `--json`.
  - `test/core-artifacts/apps-ios/record-ios.spec.json`: the Simulator on macOS. SKIPPED without the
    two permissions, which GitHub's hosted macOS runners don't grant today.
- Never Notepad in tests: on Windows 11 it hands off to the Store app, which may hold the user's
  own windows.

### Documentation impact

Yes. The CLI reference gains `--app`, `--device`, and `--platform` on `record`, and the new
messages. The journey page from ADR 01271 gains "Record yourself using the app". It serves Wren
(W1, W3), with a permissions section for macOS. Priya (P1) gets the CI notes: which runners can
record, and why macOS fixtures skip. The recording page for web pages changes too. It explains
password variables and how to set them in the shell, `.env`, or CI secrets.

## Pros and Cons of the Options

### A. Accessibility helpers per platform

- Good: sees the user's own actions, and names elements with the identifiers the drivers replay.
- Good: typed values come from controls, so passwords can be skipped by the platform's own flag.
- Bad: one helper per platform, and two signed artifacts outside npm.

### B. Coordinates plus page-source hit-test everywhere

- Good: one approach on every platform.
- Bad: page source takes a second or more on large apps, so the tree is often stale at the click.
- Bad: it sees no typed values, so typing would need a keystroke log.

### C. Inspect and do only

- Good: no new code, no permissions.
- Bad: the user can't demonstrate the procedure in the app itself.

### D. Native Node addons

- Good: no extra process.
- Bad: prebuilt binaries per OS, CPU, and Node ABI, and exposure to the runtime prune hazard.
- Bad: a crash in the hook takes the CLI down with it.
