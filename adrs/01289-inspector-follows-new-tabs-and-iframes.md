---
status: accepted
date: 2026-12-13
decision-makers: hawkeyexl
---

# The Inspector follows new tabs and sees into iframes

## Context and Problem Statement

The runner already drives both pieces:

- `frame` puts a `find`, `click`, `type`, or `upload` step inside an iframe, nested ones included (ADR 01255).
- A browser `surface` with a `tab` selector moves a step to another tab, including a tab the page opened itself (`target="_blank"`, `window.open`).

The Inspector never produces either. Recording, picking, and `inspect --stdio` see only the top document of the tab they started on:

- **Recording installs the capture in the top frame only.** A click or typing inside an iframe records nothing, and a pick can't land there (ADR 01288: "iframes … aren't recorded").
- **A tab the page opens isn't followed.** The click that opens it is recorded. Everything the user then does in the new tab is lost (ADR 01270).
- **`tree`, `query`, and `suggest` read the top document of the session's current tab.** Iframe content is missing from `tree`. No op lists or chooses a tab. After a `do` step that moves to another tab, later reads silently follow the runner's focus.

Some docs walk a reader through an embedded checkout, a sign-in widget, or an "Open in new tab" link. Those can't be recorded or inspected end to end.

## Decision Drivers

- Produce steps the runner already replays. No new step fields.
- Same output from the CLI window, `--stdio`, and the extension, as far as each can see.
- Never record the Recorder window itself (ADR 01270).
- Locators inside a frame are rated and counted the same way as on the page (ADR 01270).
- Keep a person's view and an agent's view the same: what a person can click, an agent can find.

## Considered Options

- **A. Follow tabs and frames in the Inspector, emitting `surface.tab` and `frame`** (chosen).
- **B. Frames only.** Smaller, but a "new tab" walkthrough still can't be recorded.
- **C. Record a new tab as a separate test.** Splits one task across tests and loses the step order.

## Decision Outcome

Chosen option: **A**.

### Recording (CLI window and `--stdio` sessions)

- **The capture runs in every frame,** same- and cross-origin. Each frame's capture rates its locators in its own document, as the top frame does today.
- **An event from inside a frame carries `frame`:** the iframe selectors from the outer frame to the inner one, as the runner's `frame` takes them. For each level, the first of these that matches exactly one iframe in its parent document is used:
  1. `#id`
  2. `iframe[name="…"]`
  3. `iframe[title="…"]`
  4. `iframe[src="…"]`, with the URL exactly as written in the attribute
  5. a CSS path

  One frame gives a string. Nested frames give a list.
- **A tab the page opens is followed.** When the recorded tab opens a new tab or window, the capture is installed there, and recording continues in whichever tab the user acts in. The Recorder window is never followed: it's registered as internal, as the video recorder's tab is (`startRecording.ts`).
- **The first step in a different tab carries `surface`:** `{ "browser": "chrome", "tab": { "url": "<the tab's URL, query and hash removed>" } }`. A step back in the first tab carries `{ "browser": "chrome", "tab": 0 }`. Later steps in the same tab carry none: a `surface` stays active for the steps after it.
- **A `goTo` the user types into a followed tab's address bar** is recorded with that tab's `surface`, like any other step there.
- **Closing a followed tab** records nothing. The next step in another tab carries its `surface`.

### Picking

- Pick mode runs in every frame and every followed tab. The element panel's heading names the frame and tab when there is one: `Picked "Pay" button · in #checkout` or `· in tab "Receipt"`.
- The step the panel adds carries the same `frame` and `surface` that recording would give it.

### `inspect --stdio`

New ops:

| Request | Reply `result` | Effect |
|---|---|---|
| `{"op":"tabs"}` | `[{"tab":0,"title":"Shop","url":"https://…/","active":true}, …]` | Lists the browser surface's tabs in creation order. The Recorder window isn't listed. |
| `{"op":"tab","tab":1}` | `{"tab":1,"title":"…","url":"…"}` | Makes that tab the one `tree`, `query`, `suggest`, and `screenshot` read. Runs no step, adds no step. `tab` takes the same selectors as a step's `surface.tab`: an index, `-1`, a name, or `{"url":…}` / `{"title":…}`. |

Changed ops:

- **`tree`** descends into iframes. Nodes inside a frame carry `"frame"` with the same value a step would use. `depth` counts the iframe as one level.
- **`query`** takes an optional `"frame"`, and then searches inside that frame only. Without it, it searches the top document, as now.
- **`suggest`** returns locators and actions for an element inside a frame with that `frame` already set. When the tab isn't the first, they also carry the tab's `surface`.
- **`do`** with a step that changes tab (its `surface.tab` resolves to another tab) also moves the inspected tab, so later reads follow the step. The reply adds `"tab":<index>`.
- The `ready` line is unchanged.

Replies on failure:

| Case | Reply |
|---|---|
| `tab` matches no tab | `{"ok":false,"message":"Couldn't find tab \`<selector>\`. Send \`tabs\` to list them."}` |
| `tab` or `tabs` on an app surface | `{"ok":false,"message":"Couldn't list tabs: \`<surface>\` isn't a browser."}` |
| `query` with a `frame` that matches no iframe | `{"ok":false,"message":"Couldn't find frame \`<selector>\`."}` |
| `tab` without a `tab` field | `{"ok":false,"message":"Couldn't run \`tab\`: give \`tab\`, a tab's index, name, \`url\`, or \`title\`."}` |
| `query` with a `frame` that isn't a selector or a list of them | `{"ok":false,"message":"Couldn't run \`query\`: \`frame\` takes a selector or a list of them."}` |

Each failure keeps the session open, and `inspect` still exits 0 when stdin ends, as for every other `--stdio` failure.

### Extension

- Content scripts run in all frames (`"all_frames": true`, `"match_origin_as_fallback": true`), with the same `frame` output.
- A tab opened by the recorded tab (`openerTabId`) is followed, as in the CLI. A tab the user opens from the browser's own UI isn't.

### Messages (Recorder window status line)

| When | Status |
|---|---|
| The page opens a tab and the user acts in it | `Recording in a new tab: <title>.` |
| The user returns to the first tab | `Recording in the first tab.` |

No new CLI flags, config keys, or exit codes. The CLI ladder is unchanged: `doc-detective inspect <url>`, `--input`, `--test`, `--app`, and `--stdio` behave as before, and also see frames and follow tabs.

### Output, for a walkthrough that types in an iframe and opens a receipt tab

```json
{ "tests": [{ "steps": [
  { "goTo": "http://localhost:8092/shop.html" },
  { "type": { "keys": "4242", "elementId": "card", "frame": "#checkout" } },
  { "click": { "elementText": "Pay", "frame": "#checkout" } },
  { "click": "View receipt" },
  { "find": { "elementText": "Thanks for your order", "surface": { "browser": "chrome", "tab": { "url": "http://localhost:8092/receipt.html" } } } }
] }] }
```

### What shipped beyond or differently from the text above

Recorded after implementation, 2026-12-13.

- **Which tabs are followed.** The CLI follows every new tab that opens while it records, including one the user opens. BiDi's `browsingContext.contextCreated` tells the two apart: a tab the user opened has no `originalOpener`. Its first page is recorded as `{ "goTo": { "url": "<its URL>", "newTab": true } }`, so the test opens that tab too. A tab a recorded click or script opened still records no step for its first page. The exception is a tab that opened blank, where the user typed a URL into the address bar a second or more later. That page, loaded with no referrer, records a `goTo` in that tab. A browser that doesn't report `originalOpener` gets the second behavior for every tab. The extension follows only a tab whose `openerTabId` is the recorded tab or a tab it already follows. It uses `chrome.tabs.onCreated`, with no permission beyond `tabs`. A tab opened from the browser's own UI isn't followed there.
- **Tab-following and iframes need the BiDi channel.** Without it, the CLI records only the first tab and its top frame. Draining another tab would mean switching the session to it every poll. The polling fallback also installs the capture in the top frame only.
- **Tabs whose URLs match without query or hash.** The runner takes the first tab whose URL matches. So when another tab's URL is the same once its query and hash are removed, the `surface` adds the tab's creation-order `index`: `{ "url": "…/item", "index": 2 }`. The runner applies both. Recording and `suggest` both do this.
- **`suggest` names the first tab too.** When more than one tab is open, its steps and locators carry the inspected tab's `surface`, `"tab": 0` for the first. Otherwise a saved step could run in whichever tab the step before it chose. A `screenshot` or `goTo` shorthand takes its object form to hold the `surface`.
- **A run step with its own `surface`** (Try it, Run and add, run control) leaves the recorded steps' tab unknown. So the next recorded step names its tab, even when it's the tab before. Typing after it starts a new `type` step, even in the same field.
- **While a run step runs, the CLI doesn't switch tabs.** Events from another tab wait until the step ends, so the step keeps the tab and frame it chose.
- **`query` matches a `frame` by the iframe it finds,** not by its spelling. `iframe#checkout` returns the same rows as `#checkout`. A `frame` it can't match to an iframe in `tree`, such as an `aria/` selector, is refused rather than returning no rows.
- **A kept `type` step with `surface.tab`** is checked for a password field in that tab and frame, and focus goes back after. When the check can't reach the tab, the step doesn't run.
- **`do` reads its `tab` and page from the focused tab** without switching, and leaves out the page when that tab is gone. `suggest` refuses, and drops refs, when focus moves to another tab while it reads.
- **`tabs` marks as `active` the tab focus really landed on,** read back after it restores focus or falls back to a tab still open.
- **`elementAria` inside a cross-origin frame.** The runner's `elementAria` find returns 0 elements there. The recorder never picks it there. The CLI's locator check promotes only a locator the runner's find matches exactly once in the event's frame. A pick's and `suggest`'s counts are the runner's too. A step the CLI records or `suggest` gives inside a cross-origin frame therefore replays. The extension has no runner to check with, so the capture itself doesn't offer `elementAria` inside a cross-origin frame. An element there whose only name is its `aria-label` gets the next locator, often a CSS path.
- **The element panel heading** names the innermost frame after the element, as `"Pay" button · in #checkout`. It doesn't name the tab.
- **A key pressed inside an iframe.** Enter, Tab, or Escape in a text field there records a `type` step with the field's locator and `frame`. On anything else, it records no locator, as in the top page, because a located `type` step clicks its element first. That step has no `frame`, since `frame` needs a locator. Replay presses the key wherever its focus is. After the recorded steps before it, that's inside the iframe. A key with no locator reaches the focused element in an iframe, same-origin or cross-origin, in Chrome and Firefox. So the step replays as recorded (#1239).
- **The extension's picks** run in the panel's active tab when that tab is recorded or followed, else in the recorded tab. The pick guard keeps only the pick from the tab it was asked of.
- **Closing a followed tab** records a `closeSurface` step on the CLI, such as `{ "closeSurface": { "browser": "chrome", "tab": { "url": "…/item", "index": 1 } } }`. It names the tab as it was while open, so replay closes it too and later `index` values hold. A tab its own page closed with `window.close()` gets no `closeSurface`, since replay's same action closes it. A `closeSurface` there could close another tab with the same URL. The capture reports that call only when the browser accepted it. A browser can refuse it, and the user can then close the tab by hand. The call counts only when the tab's close follows it within a second, with no event from the tab between. The close's time is when the browser closed the tab, from BiDi's `browsingContext.contextDestroyed`. So a slow poll can't make the page's own close read as the user's. Without that event, it's when a poll finds the tab gone. A step the Recorder window runs keeps a tab's close, even though what the step does on the page isn't recorded. Its page's `window.close()` counts too when the test keeps the step, as Run and add and run control do. Try it's step isn't in the test, so a tab it closed gets a `closeSurface`. A tab no step opened gets no `closeSurface` and no place in later `index` values. One such tab is a blank tab the user opened that never loads a page. A blank tab the page opened has its place, since replay's same step opens it. The extension still records nothing for a closed tab.
- **The extension's frames.** Every frame runs the content script, and an iframe's capture hands its events to the top frame's, which adds `frame`. Only the top frame sends events to the background, so none is sent twice.

### Consequences

- Good: embedded checkouts, sign-in widgets, and "open in new tab" flows can be recorded, picked, and inspected. They replay with the runner's existing `frame` and `surface`.
- Good: an agent can see the same frames and tabs a person sees, through `tree`, `tabs`, and `tab`.
- Bad: a frame whose element has no id, name, title, or stable `src` gets a CSS-path `frame`, which is fragile. The step's locator rating doesn't cover the `frame` itself.
- Bad: following tabs adds a `getWindowHandles` call to each poll in the CLI.
- Neutral: shadow DOM, drag, hover, and `<select>` changes stay unrecorded (ADR 01288).

### Confirmation

- Unit tests:
  - frame-selector choice, in order, with each fallback
  - `surface` emitted on a tab change and not on the steps after it
  - `tabs` and `tab` replies and their errors
  - `tree` nodes and `query` inside a frame
- Recorder e2e tests on a fixture page with a same-origin iframe, a cross-origin iframe with a nested frame, and a `target="_blank"` link. The test records, saves, and replays the spec through the runner.
- Feature fixtures in `test/core-artifacts/cli/`, `runOn`-gated like the existing `cli-inspect` ones: `--stdio` `tabs`, `tab`, `tree` into a frame, and a saved spec that replays.
- Docs: `record-a-test.mdx` and the `inspect --stdio` help text cover frames, tabs, `tabs`, and `tab`. The agent-tools `doc-detective-inspect` skill learns `tabs`, `tab`, and `frame`.

## Pros and Cons of the Options

### A. Tabs and frames

- Good: the steps match what the runner already replays.
- Bad: the most work: the frame mapping, tab following, and two new `--stdio` ops.

### B. Frames only

- Good: half the change.
- Bad: "open in new tab" docs still can't be recorded, and agents still can't see other tabs.

### C. A new tab as a new test

- Good: no `surface` on steps.
- Bad: one task split across tests, with order lost between them, and no runner support for continuing a session across tests.
