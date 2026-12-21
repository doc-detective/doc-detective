---
status: accepted
date: 2026-12-20
decision-makers: hawkeyexl
---

# `find` with `moveTo` scrolls the element into view, and a failed move fails the step

## Context and Problem Statement

The `find` docs promise that `moveTo: true` scrolls an element that isn't visible into view. It didn't.
`moveTo` read the element's `getLocation()`, which WebDriver reports relative to the *document*, and sent
a pointer move with `origin: "viewport"`. Nothing scrolled. For `#tables` on the test page, 1587 px down
an 800 px viewport, `window.scrollY` stayed at 0. The move target was past the viewport, so the driver
refused it, and `findElement` ignored `moveTo`'s result. The step still PASSed and said "Moved to element."

How should `moveTo` reach an element below the fold, and what should a refused move report?

## Decision Drivers

- The documented behavior (scroll into view) is what users and the `scrollTo`/`hover` Gherkin steps rely on.
- Pointer actions are viewport-relative; the target has to be computed in the same frame.
- A step must not report an effect that didn't happen.
- Don't disturb the frame path (`element.moveTo()`), visual matches, or app surfaces.

## Considered Options

1. Scroll the element into view in the page, then read its `getBoundingClientRect()` and move there.
2. Move with the element as the pointer `origin`, and let the driver scroll.
3. Keep page coordinates and subtract `window.scrollX/Y` after scrolling.

## Decision Outcome

Chosen option: **1**. `moveTo` runs one script on the element: if its client rect isn't fully inside the
viewport, `scrollIntoView({ block: "center", inline: "center", behavior: "instant" })`; then it returns the
client rect. `instant` keeps a page's `scroll-behavior: smooth` from leaving the rect at the old position. Alignment
and offsets apply to that viewport rect, and the pointer move keeps `origin: "viewport"`. An element that is
already fully visible doesn't scroll, so a bare re-hover doesn't jump the page.

A visual match (ADR 01201) has no DOM node and its rect is already in viewport coordinates, so it skips the
script. Elements in a frame keep `element.moveTo()`. App surfaces already reject `moveTo` before this runs.
Mobile browsers reject W3C pointer actions, so there `moveTo` scrolls and skips the pointer move.

`findElement` now checks `moveTo`'s result. A FAIL sets the step to FAIL with `moveTo`'s description and
returns, the same way a failed `click` sub-effect does. It's an EXECUTION failure: the `found` assertion
still PASSes and no extra assertion record is added.

### Consequences

- Good: `moveTo` does what the docs say; recordings show the cursor travelling to below-the-fold elements.
- Good: a refused move can no longer hide behind "Moved to element."
- Neutral: a `find` with `moveTo` now leaves the page scrolled to the element, which is the documented intent.
- Bad: a step that used to PASS while its move was silently refused now FAILs if the move still can't happen.

### Confirmation

- `test/browser-actions-coverage.test.js`: the scroll runs before the move, and the move uses the
  post-scroll viewport rect. The scroll script only scrolls an element that isn't fully in view.
- `test/findElement.test.js`: a refused move FAILs the step without "Moved to element."
- Fixture `test/core-artifacts/interactions/find-moveto-scroll.spec.json`: on headless Chrome, `#tables`
  starts below the fold. After the find, the page has scrolled and the element is in the viewport. The
  last `mousemove` landed inside it.
- The `find-move-to` doc test in `docs/fern/pages/docs/actions/find.mdx`.

## Pros and Cons of the Options

### Scroll in the page, then read the client rect

- Good: one round trip; coordinates come from the same frame the pointer uses.
- Good: the scroll works the same on desktop and mobile web contexts, which both support `execute`. Only
  desktop gets the pointer move.

### Element as pointer origin

- Good: no script.
- Bad: WebDriver doesn't require the driver to scroll for an element origin; an off-screen element can still
  raise "move target out of bounds". Alignment and offsets would need rework.

### Page coordinates minus scroll offsets

- Bad: two values to keep in sync, and wrong for elements inside scrolled containers, which
  `getBoundingClientRect()` handles for free.
