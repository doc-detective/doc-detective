---
status: accepted
date: 2026-12-18
decision-makers: hawkeyexl
---

# Start Windows apps in their `workingDirectory`

Amends [ADR 01036](01036-app-window-selectors-on-desktop-drivers.md) and
[ADR 01187](01187-reject-keys-that-do-nothing.md).

## Context and Problem Statement

ADR 01036 stopped passing an app's `workingDirectory` to NovaWindows as `appium:appWorkingDir`, because
NovaWindows 1.4.x ignored it. A spike in #762 found that on 1.4.5 the capability hung session creation.
ADR 01187 then removed `workingDirectory` from the app descriptor, since no app driver honored it. To
start an app in a folder, authors had to launch it with `runShell`.

The hang was reported upstream as
[appium-novawindows-driver#103](https://github.com/AutomateThePlanet/appium-novawindows-driver/issues/103).
NovaWindows 1.5.0 fixed it, and Doc Detective pins that version. #762 re-tested the fix with Appium 4.0.0 and
NovaWindows 1.5.0 on Windows 11. Every session with `appium:appWorkingDir` started in about 1.3 seconds. The
launched app reported the requested folder, even when its path had a space.

Should an app's `workingDirectory` work again, and where?

## Decision Drivers

- A key that's valid does what it says (ADR 01150, ADR 01187).
- A mistake fails before the driver starts, with a message that names the cause.
- Windows apps often read files relative to the folder they start in.
- `env` stays out: NovaWindows has no capability for it.

## Considered Options

- **A. Accept `workingDirectory` on the app descriptor, honor it on Windows, and reject it elsewhere at run
  time.**
- **B. Keep it invalid, and keep the `runShell` workaround.**
- **C. Launch the app from Doc Detective, then attach the driver to its window.** This was option B in #762.

## Decision Outcome

Chosen option: **A**.

- `startSurface_v3`'s app descriptor has `workingDirectory` again: a string, resolved against the spec file
  like a process's `workingDirectory`, or against the current directory when `relativePathBase` is `cwd`.
- On Windows, when `app` is an executable path, Doc Detective passes the absolute folder as
  `appium:appWorkingDir`. It's absolute because the driver's PowerShell session has its own folder.
- If the folder doesn't exist, or the path is a file, the step fails before the driver starts:
  ``Couldn't start the app: the `workingDirectory` folder `<path>` doesn't exist.`` or
  ``Couldn't start the app: `workingDirectory` `<path>` isn't a folder.``
- NovaWindows runs `Set-Location -Path`, which reads `[` and `]` as wildcards. It also replaces each
  `%NAME%` with that environment variable first. A folder path with `[`, `]`, or a `%NAME%` sequence
  fails the step with guidance to rename the folder or use `runShell`.
- An identifier is an AppUserModelID only when it has a `!` and a `_` and no path separator or drive
  prefix. That's the test NovaWindows applies. So `C:\Apps\My!App\app.exe` and `Probe!Test.exe` are
  executable paths.
- An AppUserModelID app starts through `explorer.exe`, which ignores the folder. The Windows row's
  `unsupportedFields` fails it with guidance to use the executable path or `runShell`. Each `isSet` check
  now receives the descriptor as well as the value, so a field's support can depend on the app kind.
- The macOS, Android, and iOS rows list `workingDirectory` as unsupported, so it fails the step with
  ``startSurface.workingDirectory is not supported by the <platform> app driver.`` and guidance to launch the
  app with `runShell`.
- `env` stays unsupported on Windows.

ADR 01036's point that NovaWindows ignores the capability, and ADR 01187's removal of the key from the app
descriptor, no longer hold. The rest of both ADRs stands.

### Consequences

- Good: a Windows app starts in the folder the author names, without a `runShell` launch.
- Good: every other case fails early with a message that names the cause.
- Neutral: the key is valid on every platform but works only on Windows. On macOS, Android, and iOS it fails
  at the step instead of at validation, because the schema can't know where a spec will run.
- Bad: the support depends on NovaWindows 1.5.0 or later. An older pinned driver would hang again.

### Confirmation

- `test/app-surface.test.js` checks the capability, the relative-path resolution, the missing-folder
  failure, the AppUserModelID and macOS failures, and the unsupported rows on macOS, Android, and iOS.
- `src/common/test/strictKeys.test.js` accepts `workingDirectory` on an app.
- Fixture `apps/app-working-directory.spec.json` starts a WinForms probe with `workingDirectory: "."` on
  Windows and checks the folder the app reports. Nested runs check the missing-folder and AppUserModelID
  failures on Windows and the macOS failure. `cli/strict-keys.spec.json` no longer expects an app's
  `workingDirectory` to exit `2`.

## Pros and Cons of the Options

### A. Accept it, honor it on Windows, reject it elsewhere

- Good: small change, using the driver's own capability.
- Bad: tied to the driver's fix staying in place.

### B. Keep it invalid

- Good: no change.
- Bad: authors keep working around a driver bug that's fixed.

### C. Launch the app from Doc Detective and attach

- Good: would also support `env`.
- Bad: roughly 2–3 days of window-discovery work for splash screens, launcher stubs, and child-process
  windows, plus teardown that kills the process tree.
