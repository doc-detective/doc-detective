---
status: accepted
date: 2026-12-11
decision-makers: doc-detective maintainers
---

# Find WebView elements in Android apps: bare ids, absolute XPaths, scrolling, and any start activity

## Context and Problem Statement

Replaying an Android Chrome recording (`record --app com.android.chrome --platform android`, ADR
01272) against `enhanced-elements.html` failed in four places. Each one is a general rule of the
Android app surface, not a Chrome quirk:

1. **A bare `elementId` never matched a web element.** A lone `elementId` or `elementTestId`
   compiled to UiAutomator2's `id` strategy (ADR 01025). That strategy prefixes the app package
   to a value without `:id/`, so `username-input` became `com.android.chrome:id/username-input`.
   Elements in a WebView expose their DOM `id` as a bare resource-id, so they never matched.
   `//*[@resource-id="username-input"]` finds them.
2. **The recorder's own XPaths were rejected.** The recorder writes positional paths that start
   with `/*/…` (`appXpaths` in `src/recorder/inspect/tree.ts`). The native-selector classifier
   took only `//…` and `(…` as XPath, so these fell through to "CSS selectors are browser-only".
3. **Find auto-scroll stopped after one swipe.** Find scrolled once and gave up, even with a
   30-second timeout. The cause: `mobile: scrollGesture` returned `false` ("can't scroll further")
   after a swipe that did scroll the page. On the emulator, the same spec failed with `scrolled
   1 time(s)` and passed once the step stopped trusting that `false`. The driver's answer
   depends on native scroll feedback, which Chrome's rendered web content doesn't give.
4. **`startSurface` failed when the app opened another activity first.** With no `activity`,
   the driver waits for the launcher activity it resolved. Chrome opens its first-run activity
   instead, and the session failed with "… never started".

Replaying the re-recorded flow, with its recorded swipes, then failed in three more places:

5. **Swipes with the keyboard open moved nothing.** After typing into a field, the on-screen
   keyboard covers the lower half of the screen. The Android swipe gestured over the whole
   window, and the keyboard swallowed it, so the page stayed put.
6. **A downward swipe opened Chrome's tab switcher.** The directional Android swipe used
   `mobile: swipeGesture` over the inset window area. That gesture starts at the area's edge, so a
   swipe down started in Chrome's toolbar, where swiping down opens the tab switcher. The
   recorded swipes started in the page. iOS already swipes from points centered on the surface,
   as the swipe action defines.
7. **A find gave up before its timeout.** On a mobile surface, find waits 1.5 seconds, then
   scrolls. Scrolling can stop early, since a slow page-source read leaves room for one swipe.
   Find then returned its miss at once, with seconds of the timeout left. Chrome's URL bar, still
   animating into place after a tap on the search box, appeared after that. About half the
   replays failed on it.

## Decision Drivers

- What `record` writes, `run` must replay on the same app.
- Existing specs that use a short native id (`save_button` for `com.app:id/save_button`) keep
  working.
- Find on a mobile surface keeps scrolling until the element shows up or the content ends.

## Considered Options

For the bare id:

- **A. XPath that matches the bare id or a native id's short name** (chosen).
- B. XPath on the exact bare id only.
- C. Keep the `id` strategy and retry with XPath on a miss.

For scroll-end detection:

- **D. Trust `scrollGesture`'s `true`; on `false`, compare the page source before and after the
  swipe** (chosen).
- E. Ignore `scrollGesture`'s result and stop only at the scroll limit, as iOS does.

## Decision Outcome

1. A lone `elementId` or `elementTestId` that contains `:id/` keeps the `id` strategy, which
   uses it as-is. Any other lone id compiles to
   `//*[@resource-id="v" or substring(@resource-id, …)=":id/v"]`. That matches a WebView's bare
   id and still matches the short name of a native `pkg:id/v`, which is what the package prefix
   used to match. The suffix test accepts any package's `:id/v`, a superset of the old
   current-package match.
2. A native `selector` that starts with `/` is XPath. No CSS selector starts with `/`. The
   window-scoped find on Windows and macOS (ADR 01036) re-anchors only `//…`; an absolute `/…`
   path stays document-absolute, as written.
3. The Android `scrollStep` reads the page source before swiping. When `scrollGesture` returns
   `false`, it reads the source again and reports more content when the source changed. At the
   true end, a swipe changes nothing, so the loop stops. `MAX_FIND_SCROLLS` still bounds it.
4. With no `activity`, the Android capabilities set `appium:appWaitActivity` to `*`, so any
   activity of the app counts as started. An explicit `activity` keeps the driver's default
   wait for that activity.
5. A `swipe` step on Android hides an open on-screen keyboard first, as a person scrolls the page
   rather than the keyboard. Find's auto-scroll doesn't. Hiding the keyboard can also close the
   transient UI a find waits on, such as Chrome's URL bar in edit mode.
6. A directional Android swipe is a touch drag between points centered on the surface, the same
   `directionToPoints` iOS uses, kept inside the 10% inset. `mobile: swipeGesture` is no longer
   used.
7. After find's scroll loop ends, find waits out the rest of its timeout for the element before
   it reports the miss.

### Consequences

- Good: recorded Chrome and WebView specs replay with bare ids, positional XPaths, and
  below-the-fold targets.
- Good: short native ids keep working.
- Bad: a bare id can match an element with the same short name in another package's view on
  screen, such as a system dialog. That's rare, and a fully-qualified id avoids it.
- Bad: each Android scroll step reads the page source once more, and twice when the gesture
  reports the end.
- Neutral: an app that starts on a splash or first-run activity now starts the session there.
  Steps then act on whatever that activity shows.
- Neutral: a swipe step that follows typing leaves the field without its keyboard. The next
  `type` step reopens it.
- Bad: a find that will miss now always takes its full timeout on a mobile surface.

### Confirmation

Unit tests in `test/app-surface.test.js` (locator, classifier, capabilities) and
`test/app-gestures.test.js` (scroll step, keyboard, centered swipe), `test/swipe.test.js`, and
`test/find-autoscroll.test.js` (waiting out the timeout). The re-recorded kitten flow replays on
the emulator, with its swipes. The `apps-android/android-chrome-webview.spec.json`
fixture drives Chrome on the emulator. It finds a WebView element by bare id and by absolute
XPath, and scrolls to one below the fold. Its helper starts Chrome with Vulkan off. On CI's
API 34 image under SwiftShader, Chrome 113's GPU process crashes on Vulkan. The system's crash
dialog then takes focus from the page. The page comes from the job's test server, so every
leg that runs `apps-android` starts it. The helper fails fast when it isn't up. The
below-the-fold step is its own test, gated on `DD_FIXTURE_CHROME_AUTOSCROLL`, and SKIPs on the
managed-boot leg. That leg's emulator is CPU-starved (Pixel profile, API 34, Chrome 113,
SwiftShader). After a swipe, Chrome drops the page's web content from its accessibility tree
for 20 s or more. Then no find can see the target, and two identical sources read as the end of
the page. Scrolling can't recover what the tree doesn't expose. This is a known limit of starved
emulators, not a scroll bug.

## Pros and Cons of the Options

### A. Bare id or short-name XPath

- Good: one locator covers WebView ids and short native ids.
- Bad: slower than the `id` strategy on large trees.

### B. Exact bare id only

- Good: simplest.
- Bad: breaks every spec that relies on the package prefix.

### C. `id` strategy, XPath on a miss

- Good: keeps the fast path.
- Bad: a miss waits out the timeout before the fallback runs, and two locators complicate the
  miss message.

### D. Compare page source on `false`

- Good: keeps the cheap signal where it works, and detects the real end everywhere.
- Bad: extra page-source reads.

### E. Ignore the result

- Good: no extra reads.
- Bad: at the real end, find keeps swiping until the scroll limit, slowing every true miss.
