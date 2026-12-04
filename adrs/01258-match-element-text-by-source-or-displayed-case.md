---
status: accepted
date: 2026-12-04
decision-makers: hawkeyexl
---

# Match element text as written in the HTML or as CSS displays it

## Context and Problem Statement

CSS `text-transform` makes the text on screen differ from the text in the HTML.
`<button style="text-transform: uppercase">Get started</button>` has the source
text `Get started` and displays `GET STARTED`.

In 5.11.1, no plain string in `elementText` finds that button:

| Step | Result |
|---|---|
| `{ "find": { "elementText": "Get started" } }` | Fails |
| `{ "find": { "elementText": "GET STARTED" } }` | Fails |
| `{ "screenshot": { "crop": { "elementText": "Get started" } } }` | Fails, as does `GET STARTED` |
| `{ "find": "Get started" }` | Passes |
| `{ "find": "GET STARTED" }` | Passes in Chrome by `elementAria`. Fails in Firefox |

The object form collects candidates with XPath, which reads the source text.
Then it compares each candidate's `getText()`, which is the displayed text. A
string would have to equal both. The shorthand has no second check, so it
matches the source text only.

Which text should a plain string match?

## Decision Drivers

* Authors copy text from the page they see, or from the HTML or a Markdown
  source. Both are reasonable, and neither author can tell which one the tool
  wants.
* The shorthand and the object form accept the same strings.
* A spec that passes today keeps its target.
* ADR 01061's rules hold: whole-element text, normalized whitespace, and the
  innermost element. An element with no displayed text still isn't an
  `elementText` match in the object form.
* Letter case still counts. `SAVE` doesn't find a button that says `Save` in
  both its source and on screen.

## Considered Options

* **Source text only.** Drop the `getText()` check, or compare the source.
* **Displayed text only.** Collect candidates without XPath text matching.
* **Either the source text or the displayed text.**
* **Ignore case.**

## Decision Outcome

Chosen option: **either the source text or the displayed text**. It's the only
option under which what an author reads, in either place, works.

A plain string matches an element when, after whitespace is normalized, it
equals one of these:

1. the element's displayed text, or
2. the element's source text, when the displayed text differs from it only in
   letter case.

The letter-case condition in rule 2 keeps hidden text out. If part of an element
is hidden, its source text isn't what anyone sees, and the object form keeps
rejecting it.

### User-facing interface

No key, flag, or message changes. The strings that `elementText` accepts change,
wherever a browser step takes it: `find`, `click`, `type`, `dragAndDrop`,
`upload`, `screenshot` crop, annotations and masks, and `goTo`'s
`waitUntil.find`. For the button above:

| Step | Before | After |
|---|---|---|
| `{ "find": { "elementText": "Get started" } }` | Fails | Passes |
| `{ "find": { "elementText": "GET STARTED" } }` | Fails | Passes |
| `{ "find": { "selector": "button", "elementText": "Get started" } }` | Fails | Passes |
| `{ "find": { "selector": "button", "elementText": "GET STARTED" } }` | Passes | Passes |
| `{ "find": "Get started" }` | Passes | Passes |
| `{ "find": "GET STARTED" }` | Chrome only | Passes |
| `{ "find": { "elementText": "get STARTED" } }` | Fails | Fails |
| `{ "find": { "elementText": "/^GET STARTED$/" } }` | Passes | Passes |
| `{ "find": { "elementText": "/^Get started$/" } }` | Fails | Fails |

The table holds for Chrome and Firefox. Safari's driver reports the source text
as the element's text, so there `Get started` passes in every form, before and
after this change, and `GET STARTED` doesn't match by text. The source text is
the spelling that works in every browser.

### When several elements match

* **Object form.** An element that today's rules find wins over one that only
  this change finds. Say a page has a navigation link `Pricing` in CSS
  uppercase, then a plain heading `Pricing`. `{ "elementText": "Pricing" }`
  found the heading, and still does. Among equals, the first in the page wins.
* **`all: true`** on an annotation covers every match of either kind.
* **Shorthand.** A source-text match ranks first, as today. A displayed-text
  match ranks next and reports `elementText`. The accessible name, ID, test ID,
  and selector follow. Text ranks above those on purpose (ADR 01130).

As with ADR 01130, the steps act on what's on the page now. A match that only
this change finds is returned at once, without waiting for a better one.

### What doesn't change

* **Regular expressions** still test only the displayed text (ADR 01131).
* **`elementAria`** still compares the accessible name that the browser reports.
  Chrome and Firefox both report `GET STARTED` for the button, so
  `{ "elementAria": "GET STARTED" }` finds it and `"Get started"` doesn't. The
  name is what assistive technology receives, and the browser owns it. A
  second spelling would let a step pass on a name nobody hears.
* **Native apps**, which have no CSS.

### How

XPath 1.0 can't see `text-transform`, but it can ignore case with `translate()`.
The candidate query accepts any element whose source text equals the string
apart from case. `getText()` and, when needed, the `textContent` property then
decide. `textContent` is never compared on its own, so ADR 01131's objection to
it doesn't apply. A length check runs before `translate()`, so big containers
stay cheap.

### Consequences

* Good, because both spellings work, in both forms, in Chrome and Firefox, and
  the source text works in every browser.
* Good, because specs that pass today keep their targets in the object form.
* Neutral, because a hit in the object form costs one more round trip, about
  5 ms. A shorthand pass costs one more query.
* Bad, because a shorthand displayed-text match now outranks a match by
  accessible name, ID, test ID, or selector. A spec whose string names both gets
  the text one. That's the documented order, which the source-only check
  couldn't honor.
* Bad, because the displayed text still doesn't match in Safari. Doc Detective
  would have to work out the transformed text itself, for the element and each
  descendant, and the source text already works.
* Bad, because the query maps one letter to one letter. Displayed text whose
  length changes with case, such as `STRASSE` for `Straße`, doesn't match
  without a `selector`. Nor does an uppercase `Σ` whose source is a final `ς`.
  The source text matches in both cases.

### Confirmation

* [test/find-text-transform.test.js](../test/find-text-transform.test.js) pins
  both spellings, the preference order, `all`, the hidden-text and letter-case
  rules, and the query, with fake drivers.
* [find-text-transform.spec.json](../test/core-artifacts/interactions/find-text-transform.spec.json)
  runs `find` and `click` with both spellings in Chrome and Firefox, and with
  the source text in Safari. It runs the `screenshot` crop in the default
  browser. The page is
  [find-text-transform.html](../test/server/public/find-text-transform.html).

## Pros and Cons of the Options

### Source text only

* Good, because it agrees with the shorthand, and it's the smallest change.
* Bad, because the text an author sees on the page doesn't work, and the docs
  call the field display text.
* Bad, because `selector` with the displayed text passes today and would fail.

### Displayed text only

* Good, because it matches the regular expression rule.
* Bad, because the shorthand matches the source text today, so the two forms
  would still disagree, or existing specs would break.
* Bad, because text taken from a Markdown source doesn't work.

### Either the source text or the displayed text

* Good, because every reasonable spelling works and nothing that passes breaks.
* Bad, because one string can match two elements for different reasons, so it
  needs the order above.

### Ignore case

* Good, because it's simple to explain.
* Bad, because `Save` and `SAVE` are different labels, and a docs test exists to
  catch that difference.
