---
status: accepted
date: 2026-12-20
decision-makers: hawkeyexl
---

# Crop screenshots to a fixed box

## Context and Problem Statement

A `screenshot` step captures the viewport, the whole page (`fullPage`, ADR 01224), or one element
(`crop`, with optional `padding`). Some authors want a region that isn't one element, such as the
top-left 200×200 pixels of a dashboard. They have no way to ask for it (#106). Padding an element to
reach the region is fragile, and cropping downstream means a second tool.

How should a `screenshot` step crop to a fixed region of the viewport?

## Decision Drivers

* Reuse the `crop` key authors already know, in the schema's progressive string/object style.
* Authors think in CSS pixels, the units of the page's layout and the browser's viewport setting.
* The saved image must be the same region on a 1× and a 2× display.
* A region that falls outside the viewport must fail clearly, not save a different region.
* No new interaction to explain with `fullPage`, app surfaces, or element crops.

## Considered Options

* A third `crop` shape, `{ x, y, width, height }`, exclusive with element locators.
* A box relative to an element: element locators plus `x`/`y`/`width`/`height` offsets.
* A separate `clip` key beside `crop`.

## Decision Outcome

Chosen option: a third `crop` shape, `{ x, y, width, height }`, exclusive with element locators.

* All four keys are required numbers in CSS pixels from the viewport's top-left corner. `x` and `y`
  are at least `0`; `width` and `height` are greater than `0`.
* The shape sets `additionalProperties: false` and shares no keys with the element shape, so a box
  can't name an element or take `padding`. Mixing them is a schema error.
* It's still `crop`, so the existing guards apply unchanged: `crop` with `fullPage: true` is a
  schema error (ADR 01224), and `crop` on an app surface is a schema error.
* At runtime the box doesn't find or scroll to anything. It must fit inside the viewport
  (`x + width <= innerWidth` and `y + height <= innerHeight`), reported as the existing
  `$$fitsViewport` assertion. If it doesn't fit, the step FAILs before capture with
  `Couldn't fit the box in the viewport` and the sizes involved.
* The box is scaled by `devicePixelRatio` and rounded. Its width and height stay at least 1 image
  pixel, so a sub-pixel box such as `width: 0.25` still saves an image. A sub-pixel box at the
  capture's right or bottom edge is the exception. Growing it inward would shift it, so the step
  FAILs with its own message.
* A box is never shifted. The scaled box is checked against the captured image too. The window can
  change size between the viewport check and the capture. The box's edges are rounded, not its
  size. The browser rounds `innerWidth` and `innerHeight` to whole CSS pixels. At a fractional
  pixel density, a box flush with the edge can still end past the capture. The overshoot is at
  most half a CSS pixel, `round(devicePixelRatio / 2)` image pixels, and that much is trimmed when
  the capture is the checked viewport's size within the same allowance. At a whole-number density the scale is exact, so any overshoot is a resize.
  The step then FAILs with `Couldn't crop to the box`, as it does for a larger overshoot.
  Element crops keep the shifting clamp.
* Like element crops, a box crop skips the resize-to-reference retake (ADR 01144). Its image size
  comes from the box, not the window.

Element crops and box crops are mutually exclusive rather than composable. No one has asked for a
box relative to an element. It also raises questions the absolute box doesn't, such as whether the
element scrolls first and how padding combines with offsets. Authors who need a
region lower on the page can scroll first, for example with `runBrowserScript`, then crop a
box. A relative form
can be added later as new keys on the element shape without breaking this one.

### Consequences

* Good, because #106's request is one obvious line: `"crop": { "x": 0, "y": 0, "width": 200, "height": 200 }`.
* Good, because the schema rejects every ambiguous combination, so the runtime has one branch.
* Good, because the same spec saves the same region on any pixel density.
* Bad, because a box is fixed to the viewport. Content that moves with the layout, for example after
  a responsive breakpoint, needs an element crop instead.
* Neutral, because `$$cropElementFound` isn't set for a box crop. There's no element to find.

### Confirmation

* `src/common/test/validate.test.js`: a box validates; a missing key, zero width, negative `x`, a box
  mixed with an element locator, a box with `padding`, and a box with `fullPage: true` are rejected.
* `test/recording-screenshot-coverage.test.js`: a box extracts the right pixels at 2× without an
  element lookup or scroll. A box past the viewport edge FAILs on `$$fitsViewport` and writes
  nothing. A box the capture can't hold FAILs instead of shifting. A sub-pixel box saves a 1×1
  image.
* `test/core-artifacts/capture/screenshot-crop-box.spec.json`: headless Chrome and Firefox, a
  corner box and an offset box with `fullPage: false`, each asserting the image is the box times
  `devicePixelRatio`.

## Pros and Cons of the Options

### A third `crop` shape

* Good, because it reuses `crop`, its guards, its outputs, and its docs.
* Good, because the shapes are disjoint, so validation errors stay specific.
* Bad, because `crop` now means two kinds of thing. The docs explain both.

### A box relative to an element

* Good, because it follows content that moves.
* Bad, because no one asked for it, and it multiplies the cases: scrolling, padding, and boxes that
  extend past the element.

### A separate `clip` key

* Good, because it mirrors Playwright's `clip`.
* Bad, because it needs new exclusivity rules with `crop`, `fullPage`, and app surfaces, which
  `crop` already has.
