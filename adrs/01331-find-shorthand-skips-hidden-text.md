---
status: proposed
date: 2027-01-02
decision-makers: doc-detective maintainers
---

# A plain string in `find` and `click` matches only visible text

Amends [ADR 01130](01130-poll-shorthand-find-strategies-together.md).

## Context and Problem Statement

The docs say that text matching uses an element's "full visible text". The object form and the
regular expression form do that: both compare `getText()`, which is empty for a hidden element. The
plain string form takes the first XPath or accessible name match without checking it.

`<title>` comes first in every page, and many docs pages use the same words for the title and the
main heading. That goes wrong in two ways:

- `"click": "Install"` picks `<title>` and fails, although the page has a visible `Install` link.
- `"find": "Install"` passes on a page that lost its `Install` heading, because `<title>` still
  matches.

ADR 01130 already ranked the selector last to keep a bare `"Title"` away from `<title>`.

## Decision Drivers

- A test passes only when a reader can see the text.
- The three forms of the same text give the same result.
- An existing spec that finds a hidden element by id, test ID, or selector keeps working.
- A match that's visible costs no more than one extra driver call.

## Considered Options

- **A. Check `isDisplayed()` on text and accessible name matches.**
- **B. Skip matches with an empty `getText()`.**
- **C. Exclude `<head>` in the XPath.**

## Decision Outcome

Chosen option: **A**, because it's the only one that covers hidden headings and keeps icon buttons.

Two kinds of element are never displayed themselves but still name something a reader sees:

- An SVG `<title>`, which often names an icon button. The lookup returns the title's parent, such as
  the `<svg>`, if that is displayed.
- An `<option>` in a closed `<select>`. The lookup returns the option if its `<select>` is displayed
  and neither the option nor its `<optgroup>` has `display: none`.

Text in an offscreen `content-visibility: auto` section counts as displayed, as it does for the other
two forms.

If the first match isn't displayed, the lookup returns the first displayed match after it. If there
is none, that strategy doesn't match on this pass, and polling goes on as before. Lookups by id,
test ID, and selector don't change.

### Consequences

- Good, because a missing heading fails the test even when the page title has the same words.
- Good, because `click` reaches a visible link or heading that shares its text with the title.
- Neutral, because each text or accessible name match costs one `isDisplayed()` call.
- Bad, because a spec that relied on a hidden text match now fails. It can use an id or a selector.

### Confirmation

- `test/find-shorthand-polling.test.js` covers a hidden-only match and a hidden match before a visible
  one. It covers the step from text to accessible name, an SVG `<title>`, and an `<option>`. It also
  covers a hidden element found by id, test ID, or selector.
- `test/core-artifacts/interactions/find-shorthand.spec.json` covers `find` and `click` with the page
  title, with a hidden element that comes first, with an icon, with an
  `<option>`, and with an offscreen section.

## Pros and Cons of the Options

### A. `isDisplayed()`

- Good, because it covers `<title>`, scripts, and `display: none`.
- Bad, because of the extra call.

### B. Empty `getText()`

- Good, because the other two forms use it.
- Bad, because an icon button with an `aria-label` has no text, so the check can't apply to
  accessible names. `<title>` then still matches by name.

### C. Exclude `<head>`

- Good, because it needs no extra call.
- Bad, because a hidden heading in the body still matches, and the accessible name lookup isn't
  an XPath of ours.
