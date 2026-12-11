---
status: accepted
date: 2026-12-11
decision-makers: doc-detective maintainers
---

# Record Android swipes and typing that lands before the first refresh, and keep the Recorder window current

## Context and Problem Statement

ADR 01272 records `doc-detective record --app <package> --platform android` from `getevent` on the
emulator's touchscreen and the UiAutomator2 page source. Recording a login flow in Chrome on an
emulator showed five gaps:

1. **Typing into the first field was lost.** The spec had `click username-input` but no `type`
   step, while the password and contact-email fields recorded. The recorder takes a field's
   starting text from the first page source in which the field has focus. A WebView page source
   takes a second or more to read. The test script typed right after the tap, so the first page
   source after the tap already held `kittens`. The recorder took `kittens` as the field's starting
   text, saw no change, and reported nothing.
2. **Swipes weren't recorded.** A drag was dropped as "not a tap". The replay never scrolled, so it
   couldn't reach the fields below the fold.
3. **Enter from the emulator console wasn't recorded, and Chrome didn't navigate.**
   `adb emu event send EV_KEY:KEY_ENTER:1 EV_KEY:KEY_ENTER:0` reaches no input device on an AVD
   with `hw.keyboard=no`. `getevent -lt` on every device shows nothing for it, while a console
   `event mouse` on the same emulator shows up on `virtio_input_multi_touch_1`. Android never sees
   the key, so neither the app nor the recorder can react to it.
4. **The Recorder window hid the last step.** The page holds the last recorded step back, because
   typing can still grow it. It showed only once another event arrived, so the user never saw
   their final action, such as the closing Login Submit click.
5. **The Inspect tab's tree went stale.** In `record --app`, the Inspect tab read the surface's
   tree and screenshot once, at start, and again only after **Run and add**. Recorded taps change
   the screen, but the tab kept showing the notification dialog from session start.
6. **A field a tap moved focus to recorded delete keys.** Tapping Chrome's search box opens the
   URL bar, a field the touch-down page source doesn't have. The page source after the tap can take
   over a second, and typing already sat in the URL bar when it came back. That partial text became
   the field's starting text, so the recorded step deleted it before typing the whole URL:
   `["$DELETE$", …, "$BACKSPACE$", …, "10.0.2.2:8092/enhanced-elements.html"]`. Replay deletes
   nothing from the empty URL bar, so the test passes, but the step reads wrong.

## Decision Drivers

- A recorded test must replay what the user did: every field's typing, and the scrolling that
  brought later fields on screen.
- A swipe step replays the way the swipe action defines it: `direction` is the finger's motion,
  `distance` a fraction of the surface along that axis.
- The Recorder window shows what's recorded while recording, without changing what's saved.
- No new device-side helper, and no adb call that isn't scoped to the emulator's serial.

## Considered Options

For typing (1):

- **A. Take the tapped field's starting text from the page source at touch-down.**
- B. Refresh the page source sooner after a tap.
- C. Diff every field in every page source, focused or not.

For swipes (2):

- **D. A drag becomes a directional `swipe` step: the finger's dominant axis and its travel.**
- E. A drag becomes a point-to-point `swipe` with `from` and `to` pixels.
- F. Keep dropping drags. Users add swipe steps by hand.

For the Recorder window (4, 5):

- **G. Show the held-back step below the list, marked in progress. Re-read the Inspect tab's tree
  and screenshot a second after recorded events stop arriving, and on a Refresh button.**
- H. Add the held-back step to the list once polls go quiet, and rewrite it in place as it grows.

## Decision Outcome

Chosen: **A**, **D**, and **G**. Enter from the emulator console (3) isn't fixable in the recorder
and is recorded here.

- **Typing.** On a tap, the recorder hit-tests the page source captured at touch-down, as
  ADR 01272 already does. When the tapped node is a text field it hasn't seen before, its text in
  that page source becomes the field's starting text. Typing that lands before the next page
  source then still counts as a change. A field already seen keeps its earlier starting text. A
  password field's starting point is its length, as before, and a hint counts as empty.
- **A field a tap moved focus to (6).** Such a field is first seen in a page source after the tap.
  The recorder already sees taps on the on-screen keyboard, and drops them as steps. When the
  keyboard was tapped since the last tap that wasn't on it, the field's text in that first page
  source is typing that landed first, so its starting text is empty (a password's, zero).
  Otherwise its text there is its starting text, so a field that opens prefilled keeps it. A typed
  URL then records as one plain `type` step.
  - Limit: typing that doesn't tap the keyboard, such as `adb shell input text`, gives no signal,
    and its step keeps the delete keys. So does a prefilled field the user appended to before its
    first page source came back: its step types the whole text, without clearing the prefill.
  - Rejected: reading the focused element straight from the driver right after each tap. Each
    UiAutomator2 request waits for the screen to go idle, which Chrome's blinking caret delays, and
    the server serves one request at a time. On the emulator the reads queued the recorder's page
    sources and locator checks by tens of seconds, and the URL's `type` step was lost.
- **Swipes.** A touch that moves beyond the tap slop (24 px) between down and up becomes a
  `swipe` event. The direction is the finger's dominant axis. A drag from the bottom of the screen
  to the top is `up`, which scrolls the content down to reveal what's below. `distance` is the
  travel along that axis over the screen's size along it, in the page source's rotation. It's
  rounded to two decimals and kept within 0.01–1. Pending typing is reported first. A drag that starts on the
  on-screen keyboard is dropped, as taps there are. A drag whose start the stream never reported
  (the first touch, starting where the last touch before recording ended) has no direction and is
  dropped.
- **Steps.** A `swipe` event becomes `{ "swipe": { "direction": "up", "distance": 0.32 } }`. It
  names the app's `surface` when the test has more than one surface, as element steps do. It ends
  the open `type` step, so typing into the same field after a swipe starts a new step.
- **Enter.** The recorder already reads `EV_KEY KEY_ENTER` from any input device, such as the
  emulator's `AT Translated Set 2 keyboard` on an AVD with `hw.keyboard=yes`. The console's
  `event send` produces no kernel event on `hw.keyboard=no` AVDs, which the runner creates, so
  fixtures can't press Enter that way. They submit with a tap instead.
- **Recorder window.** The held-back step shows below the steps as `In progress: <summary>`, from
  the editor's own `describeStep`. It's still added to the list when the next step arrives, when
  **Add this step** or **Run and add** runs, and at save. What's saved doesn't change. In
  `record --app`, any poll that brings recorded events restarts a one-second timer. When it fires,
  the Inspect tab re-reads the selected surface's tree and screenshot. A **Refresh** button above
  the screenshot re-reads them on demand, in `inspect` too.

### Consequences

- Good: every field's typing records, however soon after the tap it lands.
- Good: a recorded test scrolls as the user did, so replay reaches fields below the fold.
- Good: the Recorder window shows the last action and the current screen while recording.
- Neutral: replayed swipes don't reproduce fling velocity. Content can stop a little short of or
  past where the user's swipe left it. A `find` before the next interaction absorbs that.
- Neutral: the Inspect tab reads the page source and a screenshot after each burst of recorded
  events. On a WebView screen that's a second or two of driver time, alongside the recorder's own
  reads.
- Bad: Enter can't be scripted through the emulator console on the runner's AVDs. A test that
  needs Enter types `$ENTER$` in a `type` step by hand.

### Confirmation

- `test/native-android.test.js`: a drag up and a drag left become `swipe` events with direction and
  distance. A drag from the keyboard is dropped. Typing that's already in the field in the first
  page source after the tap still reports, with `before: 0`.
- `test/native-android.test.js`: a field a tap moved focus to, first seen with text in it, starts
  empty when the keyboard was tapped in between, and keeps that text as its start when it wasn't.
- `test/recorder-steps.test.js` and `test/recorder-native-events.test.js`: a swipe event becomes a
  directional swipe step, with the surface when asked, and ends the open `type` step.
- `test/recorder-page-e2e.test.js`: the held-back click shows as `In progress: Click “Sign in”` and
  hides once added. In `record --app`, a recorded event and the Refresh button each re-read the
  tree.
- On an emulator: the test records the Chrome login flow. It taps the username field and types,
  taps the password field and types, swipes, types, swipes back, and taps Submit. The recording
  saves `type` steps for both fields, with `$PASSWORD` for the password, and `swipe` steps between
  them.

## Pros and Cons of the Options

### A. Starting text from the page source at touch-down

- Good: uses the tree the tap is already hit-tested against. No extra driver call.
- Good: holds however long the next page source takes.
- Bad: that tree can itself be stale, from before the previous tap. The field's starting text
  can then be older than the field's real one. Replay then clears too much or too little, as ADR 01269's
  clear keys would for any wrong starting text.

### B. A sooner refresh

- Bad: a WebView page source takes a second or more however soon it starts. A script, or a fast
  typist, beats it.

### C. Diff every field

- Bad: reports text a page fills in by itself, such as autofill, as typing.

### D. Directional swipe

- Good: replays at any screen size. It's the swipe shorthand the inspector and the docs offer.
- Bad: loses a diagonal drag's minor axis.

### E. Point-to-point swipe

- Good: exact on the recording's screen size.
- Bad: pixels break on another device or rotation.

### F. Keep dropping drags

- Bad: a recorded test can't reach anything below the fold.

### G. Show the held-back step apart, and refresh the tree after events settle

- Good: the save path and the editor's list don't change.
- Bad: the in-progress step isn't editable until it lands in the list.

### H. Add the step early and rewrite it

- Bad: rewriting a step in place would discard the user's edits to it, or need a merge.
