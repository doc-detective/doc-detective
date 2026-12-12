---
status: proposed
date: 2026-12-11
decision-makers: hawkeyexl
---

# Record macOS apps and iOS simulator apps

## Context and Problem Statement

ADR 01272 made `doc-detective record --app` record a user's own clicks and typing on Windows and
on Android emulators. It deferred macOS and iOS, and kept their research under "Deferred: macOS
and iOS". Until now, `record --app` on a Mac and `record --platform ios` fail with a usage error.

Mac users are the largest group of documentation writers who'd record an app, and iOS apps are
documented on Macs. Doc Detective already replays both: `startSurface` drives macOS apps through
Mac2 and iOS simulators through XCUITest.

How does `record --app` capture a user's clicks and typing in a macOS app, and in an app on an iOS
simulator? The steps must be the ones the Recorder window's Inspect tab would write.

ADR 01281 then folded `inspect` into `record`. It kept the usage error for macOS and iOS until this
ADR. It also dropped the mode that opened their apps in the Recorder window without capture.

This ADR amends ADR 01272's interface, and ADR 01281's for macOS and iOS. Everything they don't
change here still holds, including the helper event shape, password variables, the Recorder window,
`record --stdio`, and the save flow.

## Decision Drivers

- ADR 01272's drivers, unchanged: same steps and locators as the Inspect tab, and no keystroke
  logging. No password in the spec, replay through the existing surfaces, and no npm dependency or
  native addon.
- No Apple Developer ID, no notarization, and no binary hosted outside npm.
- A permission grant must survive a Doc Detective upgrade.
- Every limit is stated as present behavior, with a `Couldn't` message and exit code.

## Considered Options

- **A. One Swift helper, shipped as source and built on first use with `swiftc`. It taps clicks
  and three keys with a listen-only `CGEventTap`, and reads elements through the macOS
  Accessibility API. On iOS it reports clicks on the Simulator window, and Node hit-tests the
  XCUITest page source, as Android does.**
- B. A prebuilt helper binary, downloaded or shipped in the package.
- C. JXA through `osascript`.
- D. Coordinates plus a page-source hit-test on macOS too, with no Accessibility API.

## Decision Outcome

Chosen option: **A**. ADR 01272's research already chose it. B and C lose for the reasons that
ADR gives (an unsigned published executable, and no C callbacks from JXA). D loses on macOS as it
does on Windows. The Mac2 page source of a large app takes seconds, so the tree is stale at the
click. `AXUIElementCopyElementAtPosition` is current and fast.

### The helper

`src/recorder/native/macos-recorder.swift`, one file in the npm package.

- **Build.** On first use, the recorder runs `swiftc -O` on it. The binary goes to
  `<cacheDir>/recorder/macos-recorder-<first 12 hex of the source's sha256>`. It's built to a
  temporary name and renamed into place, so two recordings starting at once never run a half-written
  file. A later run with the same source reuses it. An upgrade that changes the source builds once.
- **Signing.** The linker ad-hoc signs the binary, which Apple Silicon requires. A locally built
  file has no quarantine attribute, so Gatekeeper doesn't check it.
- **Run.** The recorder spawns it as its own child, never through `open` or launchd. macOS then
  grants Accessibility and Input Monitoring to the responsible process: the terminal, IDE, or app
  that runs Doc Detective. A rebuilt helper keeps that grant. The Mac2 driver already needs the
  same Accessibility grant.
- **Permissions.** At start the helper checks `AXIsProcessTrusted()` and
  `CGPreflightListenEventAccess()`. When either is missing, it asks once with
  `AXIsProcessTrustedWithOptions` (prompt) or `CGRequestListenEventAccess()`, which show the system
  prompt, writes an `error` event naming the missing permission, and exits. The recorder prints the
  matching message below. A grant takes effect only after the responsible app restarts, so the
  helper never waits for one.
- **Display.** Over plain SSH there's no logged-in GUI session, and
  `CGSessionCopyCurrentDictionary()` is nil. The helper then reports no display, and the recorder
  prints ADR 01272's "needs a display" message.
- **Clicks.** The tap listens for left and right mouse-down. The callback only queues the point. A
  second thread calls `AXUIElementCopyElementAtPosition` on the system-wide element. Tap points and
  AX frames are both global display points with a top-left origin, so Retina scaling never enters.
- **Keys.** The tap listens for key-down and keeps only Return, keypad Enter, Tab, and Escape, by
  virtual key code. It never reads a key's characters. macOS disables a tap while Secure Event
  Input is on, when a password field has focus. The helper re-enables it on
  `kCGEventTapDisabledByUserInput`. Nothing is lost, because typing comes from values.
- **Typing.** An `AXObserver` on the target app watches `kAXFocusedUIElementChangedNotification`
  and `kAXValueChangedNotification`. The helper reports the focused field's `AXValue` after a
  change, before a reported key, and when focus leaves, as the Windows helper does. It reads the
  field's value when it takes focus, and sends that length as `before` on the first input since
  then.
- **Secure fields.** An element whose subrole is `AXSecureTextField` is never read. A value change
  on it sends a password `input`, which ADR 01272 turns into a variable.
- **Scope.** The helper keeps an event only when its element belongs to the target, by
  `AXUIElementGetPid`. Everything else is dropped in the helper, before it reaches Node: the
  terminal, the Recorder window, and other apps.
- **App closed.** When the target app terminates (`NSWorkspace.didTerminateApplicationNotification`),
  the helper sends `{"event":"closed"}` and exits 0. The recorder stops, as when a Windows app's
  last window closes.

#### Commands and events

Commands on stdin, one JSON object per line. `pause`, `resume`, and `stop` are ADR 01272's.

| Command | Effect |
|---|---|
| `{"command":"target","app":"com.apple.TextEdit"}` | macOS: record this app, by bundle id or `.app` path. Sent once, at start. |
| `{"command":"target","simulator":"iPhone 16"}` | iOS: record clicks and keys on this simulator's Simulator window. Sent once, at start. |

Events on stdout are ADR 01272's shape. macOS adds `closed`, and iOS's helper sends a raw
`simulator-click` that Node turns into a `click`:

```jsonc
{"event":"click","x":412,"y":288,
 "element":{"role":"XCUIElementTypeButton","name":"Bold","text":null,"id":"boldButton",
            "bounds":{"x":398,"y":276,"width":28,"height":24}}}
{"event":"input","value":"Hello","before":0,
 "element":{"role":"XCUIElementTypeTextView","name":null,"text":"Hello","id":"First Text View",
            "bounds":{"x":0,"y":52,"width":720,"height":480}}}
{"event":"closed"}
// iOS only. `screen` is the device screen's frame in the Simulator window, in global points.
{"event":"simulator-click","x":1120,"y":640,"screen":{"x":980,"y":120,"width":393,"height":852}}
```

The element is ADR 01271's tree shape, filled the way `parsePageSource(xml, "mac")` fills it from
Mac2, so `convert.ts` treats it like a tree node:

| Field | From |
|---|---|
| `role` | `AXRole`, as the XCUI element type Mac2 reports: `AXButton` → `XCUIElementTypeButton`, `AXTextField` → `XCUIElementTypeTextField`, `AXTextArea` → `XCUIElementTypeTextView`, `AXStaticText` → `XCUIElementTypeStaticText`, and so on. A secure field is `XCUIElementTypeSecureTextField`. An unmapped role is `XCUIElementType` plus the role without `AX`. |
| `name` | `AXTitle`, else `AXDescription` (Mac2's `title`, else `label`) |
| `text` | `AXValue` when it's a string. Never read for a secure field. |
| `id` | `AXIdentifier` (Mac2's `identifier`) |
| `bounds` | `AXPosition` and `AXSize`, in points |

### macOS

- `record --app <bundle id or .app path>` on a macOS host starts the app as `startSurface` does,
  attaching to it when it's already running (ADR 01273), then starts the helper.
- A `type` step on a Mac2 surface can't press `$ENTER$`, `$TAB$`, or `$ESCAPE$`, so the recorder
  drops `key` events on macOS, as on Windows.
- Replay clears a field that held text, as on Windows. So a `type` step on a macOS app surface
  presses `$DELETE$` and `$BACKSPACE$`. The runner sends them in the typed text as XCTest's
  `XCUIKeyboardKeyForwardDelete` (`U+F728`) and `XCUIKeyboardKeyDelete` (`U+007F`), which Mac2's
  typing presses. Other `$KEY$` tokens are still refused there, and the refusal message names
  macOS alongside Windows.
- The saved test has no `runOn`, as a Windows recording has none: the app's bundle id already ties
  it to macOS.

### iOS simulators

iOS has no accessibility observer one app can use on another. macOS's view of a simulator window
doesn't carry the iOS app's identifiers. So clicks come from the helper, and elements and typing
come from the XCUITest page source, as on Android.

- The helper keeps clicks and keys only on the target simulator's Simulator window. That's the
  window of `com.apple.iphonesimulator` whose title is the device name, or the device name followed
  by ` – `. So `iPhone 16` never matches `iPhone 16 Pro`.
- For each click it reports the device screen's frame within that window, read on every click,
  since the window can move or resize. The frame is the largest AX descendant of the window whose
  aspect ratio is within 2% of the device's. The device's size is the page source's root
  `XCUIElementTypeApplication` frame, which the recorder sends with the target. A click outside the
  frame (the toolbar, a bezel) is dropped.
- Node maps the point to device points: subtract the frame's origin, then scale by device width
  over frame width. It hit-tests the latest page source at that point, as Android does. A tap checked
  against an earlier tree gets ADR 01272's note, "Checked against the screen before this tap."
- The page source refreshes after every event and when idle, as on Android.
- Typing: a tap on a field (`XCUIElementTypeTextField`, `XCUIElementTypeTextView`,
  `XCUIElementTypeSearchField`, `XCUIElementTypeSecureTextField`) makes it the watched field, until
  the next tap elsewhere. Its page-source `value` after typing pauses is its typed text. The value it
  had at the tap gives `before`. A field's placeholder, shown as its value while empty, counts as
  empty.
- `XCUIElementTypeSecureTextField` is never read. Its value is bullets, so the recorder takes only
  the length, to notice typing, and the step types a variable.
- Return, Tab, and Escape typed on the Mac keyboard while the Simulator window is in front fold into
  the `type` step as `$ENTER$`, `$TAB$`, and `$ESCAPE$`, which XCUITest replays. Taps on the iOS
  on-screen keyboard hit-test to keyboard elements (`XCUIElementTypeKey`, inside
  `XCUIElementTypeKeyboard`), and the recorder drops them.
- Locators come from `name`, then `label`, then `value`, as in ADR 01271.
- Recording works on simulators only. The recorder checks the surface's udid against
  `xcrun simctl list devices booted`. A real device is a usage error, before the helper starts.
  When `simctl` can't run, the device counts as real.
- The recorder reads the device's size from the first page source. Without it, recording stops
  with the "couldn't read the simulator's screen size" message.
- iOS page sources carry no reliable focus flag. So the watched field is found again in each new
  page source by `name`, then `label`, then role and position.

### Starting iOS apps

Until now the recorder's engine refused iOS apps ("the inspector starts desktop apps and Android
apps, not iOS apps"). It now starts them as the runner's iOS context does: the iOS context
preflight (toolchain, WebDriverAgent, simulator plan), then a simulator registry. On close it shuts
down only the simulators it booted. So `record --app <bundle id> --platform ios` starts the app,
and so does a `start` request under `record --stdio`, which runs no capture. One recording runs
apps on one platform, as one test does. A second platform is refused with
``Couldn't start the app: a test runs apps on one platform: the desktop, Android, or iOS.``, which
replaces the desktop-or-Android message.
- The saved test gains `"runOn": [{ "platforms": "ios" }]`, and `startSurface` carries
  `"device": { "platform": "ios" }`, with `--device` as its `name`, as Android's does.

### Interface

No config keys change. `record`'s flags keep their names. Help text and the accepted targets
change:

| Flag | Before | After |
|---|---|---|
| `--app <app>` | ``App to start and record, as `startSurface`'s `app`: a Windows path or AUMID, or an Android package with `--platform android`. With `--stdio`, any app `startSurface` starts.`` | ``App to start and record, as `startSurface`'s `app`: a Windows path or AUMID, a macOS bundle id or `.app` path, or an Android package or iOS bundle id with `--platform`. With `--stdio`, any app `startSurface` starts.`` |
| `--device <name>` | "Android emulator to use, as `startSurface`'s `device.name`. Needs `--app`." | "Android emulator or iOS simulator to use, as `startSurface`'s `device.name`. Needs `--app`." |
| `--platform <platform>` | `android` or `ios`; `ios` is a usage error | `android` or `ios`; both record |

`--stdio` doesn't change: it starts apps and runs no capture, on every platform. With `--stdio`,
`--platform ios` now starts the app, where the engine refused it before.

#### Messages

Stderr. Exit codes follow ADR 01146. New and changed rows only; ADR 01272's other rows hold.

| When | Message | Exit |
|---|---|---|
| `--app` on Linux with no `--platform`, `--platform ios` on a host other than macOS, or an Android device that isn't an emulator (changed) | ``Couldn't start recording: recording an app works on Windows, macOS, Android emulators, and iOS simulators.`` | 2 |
| `--platform ios` with a real device | ``Couldn't record on `<device>`: recording works on iOS simulators only.`` | 2 |
| macOS without the Xcode command-line tools | ``Couldn't build the macOS app recorder: it needs the Xcode command-line tools. Run `xcode-select --install`, then rerun.`` | 2 |
| `swiftc` fails | ``Couldn't build the macOS app recorder: <first compiler error line>.`` | 2 |
| Accessibility not granted | ``Couldn't record `<app>`: macOS Accessibility permission isn't granted. Open System Settings → Privacy & Security → Accessibility, enable the app that runs Doc Detective, then restart it and rerun.`` | 2 |
| Input Monitoring not granted | ``Couldn't record `<app>`: macOS Input Monitoring permission isn't granted. Open System Settings → Privacy & Security → Input Monitoring, enable the app that runs Doc Detective, then restart it and rerun.`` | 2 |
| No GUI session | ``Couldn't record `<app>`: recording an app needs a display, and none is available.`` (ADR 01272's) | 2 |
| The helper can't start for another reason | ``Couldn't start the app recorder: <the helper's error>`` (ADR 01272's) | 2 |
| The Simulator window for the device isn't open | ``Couldn't record on `<device>`: its Simulator window isn't open. Open it with `open -a Simulator`, then rerun.`` | 2 |
| The simulator's screen size can't be read from the page source | ``Couldn't record on `<device>`: Doc Detective couldn't read the simulator's screen size.`` | 2 |
| `--app` is a `.app` path with no readable bundle id | ``Couldn't start the app recorder: Couldn't read the bundle id of `<path>`.`` | 2 |
| `swiftc` exits non-zero with no `error:` line | ``Couldn't build the macOS app recorder: `swiftc` exited with code <code>.`` | 2 |
| Building, the first time and after an upgrade changes the helper (not with `--quiet`) | `Building the macOS app recorder. This happens once, and again after an upgrade that changes it.` | none |

When both permissions are missing, Accessibility's message prints, since Mac2 needs it too. The
helper asks for one permission per run, so a user missing both restarts twice. It checks for a
display before it asks, so no prompt shows where there's no screen.

#### Invocation ladder

```console
$ npx doc-detective record --app com.apple.TextEdit
Building the macOS app recorder. This happens once, and again after an upgrade that changes it.
Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish.
Saved 3 steps to `/work/recording.spec.json`. Run them with `npx doc-detective run /work/recording.spec.json`.

$ npx doc-detective record --app /System/Applications/TextEdit.app --no-editor -o textedit.spec.json
Recording. Use the app, then press Enter here or close the app to stop.
? Steps to keep …
Saved 4 steps to `/work/textedit.spec.json`. …

$ npx doc-detective record --app com.example.notes --platform ios
Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish.
Saved 3 steps to `/work/recording.spec.json`. …

$ npx doc-detective record https://example.com/login --app com.example.notes --platform ios --device "iPhone 16" -o mixed.spec.json --yes --replay --quiet --json
{"output":"/work/mixed.spec.json","steps":6,"variables":["PASSWORD"]}
Set `PASSWORD` before you run the test. …                                     # stderr
… the replay's run output …                                                  # exit = the run's

$ npx doc-detective record --app com.apple.TextEdit                          # Accessibility not granted
Couldn't record `com.apple.TextEdit`: macOS Accessibility permission isn't granted. Open System Settings → Privacy & Security → Accessibility, enable the app that runs Doc Detective, then restart it and rerun.   # exit 2

$ npx doc-detective record --app com.apple.TextEdit                          # no command-line tools
Couldn't build the macOS app recorder: it needs the Xcode command-line tools. Run `xcode-select --install`, then rerun.   # exit 2

$ npx doc-detective record --app com.example.notes --platform ios --device "Manny's iPhone"
Couldn't record on `Manny's iPhone`: recording works on iOS simulators only.  # exit 2

$ npx doc-detective record --app org.gnome.TextEditor                         # on Linux
Couldn't start recording: recording an app works on Windows, macOS, Android emulators, and iOS simulators.   # exit 2
```

A recorded macOS spec:

```json
{
  "tests": [
    {
      "description": "Recorded from `com.apple.TextEdit`",
      "steps": [
        { "startSurface": { "app": "com.apple.TextEdit" } },
        { "click": { "elementAria": "Bold" } },
        { "type": { "keys": "Hello", "elementId": "First Text View" } }
      ]
    }
  ]
}
```

The programmatic API doesn't change.

### Security and privacy

- The event tap is listen-only. It reads mouse-down points and the key codes of Return, keypad
  Enter, Tab, and Escape. It never reads a key's characters, so the helper isn't a keylogger, even
  though macOS lists it under Input Monitoring.
- Secure fields are never read: `AXSecureTextField` on macOS, `XCUIElementTypeSecureTextField` on
  iOS.
- Events outside the target app or Simulator window are dropped in the helper.
- The helper runs only while `record --app` runs. It writes nothing but its own build to the cache
  directory. Its source ships in the npm package, so users can read what runs.

### Consequences

- Good: macOS and iOS simulator users record an app by using it, with the steps the Inspect tab writes.
- Good: no Developer ID, no download, no notarization. The grant survives upgrades.
- Bad: the first recording takes a few seconds to build the helper.
- Neutral: the helper alone builds with the Xcode command-line tools. A macOS recording still needs
  full Xcode, because it starts the app and checks locators through Mac2, whose first session builds
  its agent with `xcodebuild`. Replay needs Xcode for the same reason. Recording without Mac2 was
  rejected: `open -b` and an AX-only uniqueness check. It would add a second way to start apps and
  check locators, whose answers could differ from replay's. It would also lose **Run and add**.
- Bad: two permission grants, and a restart of the terminal or IDE after them.
- Bad: GitHub-hosted macOS runners can't grant either permission, so CI can't record there. The
  fixtures skip on them, and the behavior is checked on a developer Mac.
- Bad: on iOS, a fast tap can be checked against the screen before it, as on Android.
- Changed: a `type` step on a macOS app surface presses `$DELETE$` and `$BACKSPACE$`.
- Changed: the unsupported-target message names macOS and iOS simulators.

### Confirmation

- `test/recorder-macos-build.test.js`: the binary path is keyed by the source hash. An existing
  binary is reused with no `swiftc` call. A missing `swiftc`, or `xcrun` reporting no tools, gives
  the command-line-tools message. A compiler error gives its first line. The build lands through a
  rename.
- `test/native-macos.test.js`: against a fake helper process, the `target` command is sent, the
  `ready`, `closed`, and `error` events behave as Windows' do, each permission error maps to its
  message, and `stop` drains.
- `test/native-ios.test.js`: `simulator-click` points map to device points across window sizes and
  frames. Clicks outside the screen frame drop, and hit-testing picks the smallest element. Keyboard
  keys drop. A tapped field's paused value becomes `input` with `before`. A secure field is never
  read, and a real device is refused before the helper starts.
- `test/inspect-engine.test.js`: the engine starts an iOS app after the iOS preflight, and gives
  its udid and device as the target. It shuts down only its simulators, and refuses a second
  platform. A
  macOS surface's target is its app.
- `test/recorder-command.test.js`: macOS and `--platform ios` now reach the capture. Linux and the
  other unsupported targets keep exit 2 with the new message. An iOS recording gains `runOn` and the
  device, and a macOS recording drops `key` events.
- Runner: a unit test that a `type` step on a Mac2 surface sends `U+F728` and `U+007F` for
  `$DELETE$` and `$BACKSPACE$`, and still refuses `$ENTER$` with the message naming macOS.
- Fixtures, PASS or SKIPPED:
  - `test/core-artifacts/cli/record-app.spec.json` gains a macOS test, `runOn` platform `mac`. Its
    script records TextEdit with `--yes`, posts a click and typing with `CGEventPost` through JXA,
    sends Enter, and checks the saved steps, then replays. It skips itself, printing why, when the
    helper reports a missing permission, which is the case on GitHub-hosted runners. The existing
    unsupported-target test moves to Linux only.
  - `test/core-artifacts/apps-ios/record-ios.spec.json`, `runOn` platform `ios`, on the legs that
    run `apps-ios`. It records a tap and typing on the Simulator window, and skips itself the same
    way when the permissions are missing.
- On a developer Mac, before this ADR is accepted: build the helper, and grant the responsible app
  both permissions. Record TextEdit and a simulator app, then change the source and rebuild. The grant
  must survive the rebuild.

### Documentation impact

Yes. Persona Wren (W1, W3) and Aria (A1). The CLI reference's `record` section gets the new help
text and messages. The journey page "Record yourself using the app" (ADR 01272) gains macOS and iOS
simulator sections. They cover Xcode, as for replaying macOS and iOS apps, and the two permission
grants and the restart. They also cover the simulator-only limit. Priya (P1) gets the CI note: recording isn't available on
GitHub-hosted macOS runners.

## Pros and Cons of the Options

### A. Swift helper built on first use

- Good: current, fast hit-testing on macOS; nothing to sign or host.
- Bad: needs the command-line tools, and a build on first use.

### B. Prebuilt helper binary

- Good: no build step.
- Bad: Doc Detective would publish an unsigned executable; a browser download of it is blocked.
- Bad: a new binary per release changes the ad-hoc signature, which drops a grant to the helper.

### C. JXA through `osascript`

- Good: nothing to build.
- Bad: its bridge can't create the C callbacks `CGEventTapCreate` and `AXObserverCreate` take.

### D. Page-source hit-test on macOS

- Good: one approach for macOS and iOS.
- Bad: Mac2 page sources are slow on large apps, so clicks resolve against stale trees.
