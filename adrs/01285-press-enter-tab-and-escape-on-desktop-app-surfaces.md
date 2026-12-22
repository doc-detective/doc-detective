---
status: proposed
date: 2026-12-11
decision-makers: hawkeyexl
---

# Press Enter, Tab, and Escape on Windows and macOS app surfaces, and record them

## Context and Problem Statement

A `type` step on a Windows or macOS app surface presses `$DELETE$` and `$BACKSPACE$` (ADR 01272,
ADR 01282) and refuses every other `$KEY$` token, with:

```text
Special key tokens (…) aren't supported on Windows/macOS app surfaces yet — the device key vocabulary is mobile-only in this phase, except `$DELETE$` and `$BACKSPACE$` on Windows and macOS.
```

So `record --app` drops the helpers' `key` events on both desktops, though both helpers report
Enter, Tab, and Escape. The key's effect is lost from the recording: a submitted form, a dialog's
default button, a focus move, or a dismissal. Users add a substitute step by hand.

How does a `type` step press Enter, Tab, and Escape on Windows and macOS app surfaces, so that the
recorder can keep those keys?

This ADR amends ADR 01272 (Windows) and ADR 01282 (macOS) for the desktop key vocabulary and for
recording `key` events. Everything else in them still holds.

## Decision Drivers

- A recorded key replays as the user pressed it, in order with the typed text.
- Desktops and mobile record keys the same way, so a recording reads the same on every platform.
- No new driver command. `$DELETE$` and `$BACKSPACE$` already press through the typed text.

## Considered Options

1. Press the keys as characters in the typed text, as `$DELETE$` and `$BACKSPACE$` already are.
2. Press them through a separate driver command (WebDriver actions on Windows, `macos: keys` on
   Mac2), between text runs.
3. Keep refusing them, and keep dropping them from recordings.

## Decision Outcome

Chosen option: 1. It reuses the path `$DELETE$` and `$BACKSPACE$` already take, and needs no new
driver command. It also keeps the keys in order with the text in one `addValue` call.

### Runner

A `type` step on a Windows or macOS app surface presses these tokens, in order with the typed text:

| Token | Windows (NovaWindows, WebDriver key code point) | macOS (Mac2, XCTest `XCUIKeyboardKey`) |
|---|---|---|
| `$ENTER$` | `U+E007` | `\r` (`XCUIKeyboardKeyReturn`) |
| `$TAB$` | `U+E004` | `\t` (`XCUIKeyboardKeyTab`) |
| `$ESCAPE$` | `U+E00C` | `U+001B` (`XCUIKeyboardKeyEscape`) |
| `$DELETE$` | `U+E017` | `U+F728` (unchanged) |
| `$BACKSPACE$` | `U+E003` | `U+007F` (unchanged) |

Element criteria are still required. Any other `$KEY$` token still fails the step, and the message
names what desktops press:

```text
Special key tokens ($F11$) aren't supported on Windows/macOS app surfaces yet — the device key vocabulary is mobile-only in this phase, except `$ENTER$`, `$TAB$`, `$ESCAPE$`, `$DELETE$`, and `$BACKSPACE$` on Windows and macOS.
```

Before and after, for a step a user writes:

```json
{ "type": { "keys": ["abc", "$ENTER$"], "elementId": "104", "surface": { "app": "charmap" } } }
```

Before: FAIL with the refusal above. After: PASS, typing `abc` and pressing Enter.

### Recorder

`record --app` keeps `key` events on Windows and macOS. They fold into the open `type` step as
`$ENTER$`, `$TAB$`, and `$ESCAPE$`, as on Android and iOS (ADR 01272's event table). When no field
has focus, a key becomes a `type` step with only the key and no element. A desktop app surface
refuses that step, because it needs element criteria. A locator for the focused control would make
replay click it before the key, pressing a button twice, so the recorder adds none. The user adds
criteria or a `click`, as `get-started/record-a-test` says. No flag or config changes. The saved spec's
shape is the one Android and iOS recordings already have:

```json
{ "type": { "keys": ["!abc", "$ENTER$"], "elementId": "104" } }
```

A key can change the field's value after the helper reports it, such as the line break Return adds
to a macOS text view. The recorder already drops a trailing line break from a value. An input whose
value is then unchanged is no step, so it doesn't open a second `type` step for the same text.

### Consequences

- Good, because a recorded Enter, Tab, or Escape replays, so users no longer add a substitute step.
- Good, because every platform now records keys the same way.
- Bad, because the macOS encodings are verified only where macOS fixtures run with Accessibility and
  Input Monitoring granted (`DD_FIXTURES_RECORD_GRANTED`), not on GitHub-hosted runners.
- Neutral: a key whose effect closes the app, such as Escape on a dialog, replays that effect too.

### Confirmation

- `test/type-mobile-keys.test.js`: each of `$ENTER$`, `$TAB$`, and `$ESCAPE$` reaches `addValue`
  as its code point, in order with the text, on Windows and on macOS. `$F11$` still fails, and the
  message lists the five desktop keys.
- `test/recorder-command.test.js`: a Windows and a macOS recording keep `key` events.
- `test/recorder-native-events.test.js`: Enter folds into a Windows field's step without its line
  break. The line break Return adds to a macOS text view after the key makes no step.
- Verified on Windows against NovaWindows and Character Map: `$TAB$` moves focus, `$ENTER$` presses
  the focused Select button, and none of the three code points types a character.
- `test/core-artifacts/cli/record-app.spec.json`: the Windows case presses Enter in Character Map's
  field, checks that the saved `type` step ends in `$ENTER$`, and replays it. The macOS case does the
  same in TextEdit where `DD_FIXTURES_RECORD_GRANTED` is set.

## Pros and Cons of the Options

### 1. Key characters in the typed text

- Good, because NovaWindows and XCTest's `typeText` already press these characters as keys, which
  is how `$DELETE$` and `$BACKSPACE$` work today.
- Good, because the keys stay in one call with the text, so their order can't drift.
- Bad, because a driver that typed the characters literally would put them in the field. The
  fixtures replay on the real drivers to catch that.

### 2. A separate driver command per key

- Good, because it doesn't depend on how the driver types text.
- Bad, because it splits typing into runs and adds a command per platform for keys the typed text
  already presses.

### 3. Keep refusing them

- Good, because nothing changes.
- Bad, because recordings keep losing the key's effect, which is the problem.
