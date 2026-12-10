---
status: accepted
date: 2026-12-10
decision-makers: doc-detective maintainers
---

# Never close an app the run didn't launch

## Context and Problem Statement

A desktop `startSurface.app` step asks the platform's Appium driver to launch the app. Both desktop
drivers can end up driving an app that was already running before the step:

- **Windows (NovaWindows).** For a classic path, the driver runs `Start-Process`, then attaches to
  the newest window of the newest process with that executable name. An `aumid` attaches through
  the shared `ApplicationFrameHost` process. On Windows 11, Store Notepad runs one process for every
  window, and `notepad.exe` hands off to it. The driver then attaches to a window the user already
  had open. At session end, `deleteSession` closes the attached window (`shouldCloseApp`, on by
  default and fixed at session creation). The user loses unsaved work.
- **macOS (Mac2).** By default (`noReset: false`), the driver relaunches the app at session start:
  a running app is terminated and started again. At session end it terminates the app
  (`skipAppKill: false`). A run that targets an app the user has open kills it twice.

`startAppSurface` always recorded `launchedByUs: true`, and teardown called `deleteSession` on every
surface. What should a run do when the app it targets was already running?

## Decision Drivers

- A test run must never close or restart a window or app the user had open. Losing unsaved work is
  the worst failure a docs test can cause.
- Apps the run did launch must still close at the end, so CI machines and later tests start clean.
- The check runs on every desktop `startSurface`, so it must be cheap, and it must not slow the
  Android and iOS paths at all.
- The author should learn that the test attached, because the test now acts on the user's state.

## Considered Options

1. Snapshot the pids before launch, and treat a surface whose root-window pid pre-existed as
   attached (the inspector engine's interim workaround).
2. Snapshot the top-level window handles before launch on Windows, and treat a surface whose
   attached window pre-existed as attached. On macOS, probe whether the app is running before the
   session, and if it is, ask Mac2 to attach without relaunching and without terminating.
3. Always create sessions with `shouldCloseApp: false` / `skipAppKill: true`, and close launched
   apps ourselves.

## Decision Outcome

Chosen option: **2**.

**Windows.** Before creating the session, Doc Detective lists the desktop's top-level window
handles through UI Automation (one PowerShell call, about 270 ms). After the session starts, it
reads the attached window's handle. If that handle was in the snapshot, the surface is marked
`launchedByUs: false`. Closing it (`closeSurface`, a failed `waitUntil`, or context teardown)
then skips `deleteSession`, so the driver never closes the window. The session's server is stopped
at context teardown as usual, which ends the session without touching the app.

**macOS.** Before creating the session, Doc Detective asks JXA whether the app (bundle id or
`.app` path) is running. If it is, the session attaches by bundle id with `appium:noReset` and
`appium:skipAppKill` set, so Mac2 neither restarts nor terminates the app. Mac2 ignores `args` and
`env` when it attaches, so a step that sets them gets a warning that says so. The surface is marked
`launchedByUs: false`. Ending its session is safe, so closing it still calls `deleteSession`.

**Warning.** In both cases the run logs a warning and appends it to the step's description:
``App "<app>" was already running, so the test attached to it. Doc Detective will leave it open.``
The step still passes. An attached app is a legitimate way to run the test. Still, the author should
know the test acted on existing state. A clean run needs the app closed first.

**When the check can't tell.** The check is best-effort. On Windows, the window list or the
attached handle might be unreadable. On macOS, the JXA probe might fail. In those cases Doc
Detective keeps the previous behavior and treats the app as launched by the run. Only a positive match marks a surface as attached. This
keeps a broken probe from leaving every launched app open on CI machines, where no user apps run.

Option 1 doesn't work on Windows. Every `aumid` app attaches through `ApplicationFrameHost`, which
always exists before launch, so every UWP app would count as attached and never close. And the
driver closes a *window*, not a process: Store Notepad's new window in the user's existing process
is ours to close. Option 3 would make Doc Detective reimplement each driver's close logic. And the
NovaWindows close is a UI Automation window close that only the driver session can address.

### Consequences

- Good, because a run no longer closes or restarts a window or app the user already had open, on
  Windows or macOS.
- Good, because apps the run launched still close at the end of the context, as before.
- Good, because the author sees a warning when a test attached instead of launching.
- Neutral, because each Windows desktop `startSurface` spends about 270 ms on the window snapshot,
  and each macOS one spends one `osascript` call. Android and iOS are unaffected.
- Bad, because an attached Windows surface's session stays open on the app server until context
  teardown stops the server. That only holds a PowerShell host, not the app.
- Neutral, because Windows desktop sessions set `appium:newCommandTimeout` to 0. Appium ends an
  idle session with `deleteSession`, which would close an attached window. The run already ends
  every session itself: `closeSurface`, or the server stop at teardown.
- Bad, because a window that opens between the snapshot and the attach is counted as launched by
  the run. That race needs another app to open a matching window inside the launch, and it leaves
  the previous behavior in place.
- Bad, because the inspector engine (`src/recorder/inspect/engine.ts`, on the unmerged
  `feat/recorder-inspect` branch) still carries its pid-based workaround. Once both land, it should
  rely on `startAppSurface` setting `launchedByUs` and drop its own snapshot.

### Confirmation

- Unit tests in `test/app-surface.test.js` cover these cases:
  - A Windows surface whose window pre-existed is marked attached and warns.
  - Neither `closeAppSurface` nor teardown closes that window.
  - A new window still closes.
  - An unreadable snapshot keeps the old behavior.
  - A running macOS app gets `noReset` and `skipAppKill` by bundle id, and warns about ignored `args`.
  - A macOS app that isn't running gets neither.
- No stock app reproduces a real attach safely. Character Map is multi-instance, so the driver
  attaches to the new process. Notepad is the user's editor. `explorer.exe` would attach to the shell.
  So the Windows fixture `test/core-artifacts/apps/attach-running-app.spec.json` guards the
  neighboring case instead. With an outside Character Map open, the surface the run launched still
  closes, and the outside one keeps running.

## Pros and Cons of the Options

### Option 1: pid snapshot

- Good, because one CIM query covers it, and the inspector already does it.
- Bad, because every `aumid` app attaches through `ApplicationFrameHost`, so no UWP app would close.
- Bad, because it's the wrong unit: the driver closes a window, not a process.
- Bad, because it doesn't address the macOS relaunch at session start.

### Option 2: window snapshot (Windows) and running probe (macOS)

- Good, because it matches what each driver actually closes.
- Good, because the Windows query is cheaper than the CIM process table (about 270 ms against
  400 ms).
- Bad, because it's two platform-specific probes instead of one.

### Option 3: never let the driver close anything

- Good, because the driver can't close a user app by mistake.
- Bad, because Doc Detective would need its own close for every app kind. That duplicates each
  driver's close logic, and it still needs the same "did we launch it" check.
