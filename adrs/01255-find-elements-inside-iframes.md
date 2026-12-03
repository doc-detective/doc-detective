---
status: accepted
date: 2026-12-03
decision-makers: hawkeyexl
---

# Find elements inside iframes with `frame`

## Context and Problem Statement

Payment forms, embedded editors, and consoles put their controls in iframes
([#957](https://github.com/doc-detective/doc-detective/issues/957)). Doc Detective searches only the top
page, so it can't find them. How should a step reach an element inside an iframe?

## Decision Drivers

* A step stays self-contained. One step's frame never leaks into the next.
* Nested and cross-origin frames work.
* The same spec works in Chrome (WebDriver BiDi) and in the other browsers (classic WebDriver).

## Considered Options

* **A. A `frame` field on each step that finds an element** (chosen).
* **B. A `switchFrame` step.**
* **C. A special selector,** such as `#outer >>> button`.
* **D. Search every frame automatically.**

## Decision Outcome

Chosen option: **A**.

### Interface

Before, these fields searched only the top page. After, the object forms of `find`, `click`, `type`, and
`upload` accept `frame`:

```json
{ "find": { "elementText": "Pay", "frame": "#checkout" } }
{ "click": { "selector": "button.ok", "frame": ["#outer", "iframe[name=inner]"] } }
{ "type": { "keys": "4242", "selector": "#card", "frame": "#checkout" } }
{ "upload": { "selector": "#receipt", "path": "receipt.pdf", "frame": "#checkout" } }
```

| Key | Type | Default | Required | Effect |
|---|---|---|---|---|
| `frame` | string, or a non-empty array of strings | none: the top page | no | CSS or XPath selector of the iframe that holds the element. An array goes from the outer frame to the inner one. The first match is used at each level |

* `frame` applies to that step only. The next step starts at the top page again.
* The step's `timeout` covers finding the frames and the element together.
* `type` with `frame` needs an element field, because the focused element already decides where keys go.
* Screenshot crops, annotations, `dragAndDrop`, and `waitUntil.find` don't accept `frame`. They need the
  frame's position on the page.

No config key, flag, environment variable, or output field changes. No exported function changes.
`doc-detective-common` gains the `frame_v3` schema, which the four actions share.

### Messages

| Case | Status | Message |
|---|---|---|
| Found in a frame | PASS | The action's message |
| Frame not found | FAIL | ``Couldn't find frame `#checkout`.`` |
| Nested frame not found | FAIL | ``Couldn't find frame `iframe[name=inner]` inside `#outer`.`` |
| Not a frame | FAIL | ``Couldn't use `#checkout` as a frame: it isn't an iframe.`` |
| With `elementImage` | FAIL | ``Couldn't use `frame` with `elementImage`. Remove one of them.`` |
| `type` without an element field | FAIL | ``Couldn't use `frame`: set `selector`, `elementText`, or another finding field.`` |
| App or process surface | FAIL | ``Couldn't use `frame`: it works only in a browser.`` |

A frame that isn't there is a missing element, so the step reports `outputs.found: false`, as `find` does.

### Invocation ladder

The commands are the ones that run any spec:

```text
$ doc-detective -i checkout.spec.json                   # minimal; the step passes, exit 0
$ doc-detective run checkout.spec.json --test pay       # one test, exit 0
$ doc-detective run checkout.spec.json --json           # results on stdout
$ doc-detective run checkout.spec.json other.spec.json --test pay,nested --concurrent-runners 2 --output-dir out --reporters json,html

$ doc-detective validate bad-frame.spec.json            # "frame": [], exit 1
Couldn't validate `/abs/bad-frame.spec.json`.
  tests[0].steps[0].find.frame: must NOT have fewer than 1 items.
Checked 1 file: 0 valid, 1 invalid.
```

### How it works

[src/core/tests/frames.ts](../src/core/tests/frames.ts) enters the frames, and a `finally` leaves them. The
step enters after it switches windows, because a window switch resets the frame.

Every browser gets the classic WebDriver frame switch. Chrome's BiDi session ignores that switch when it
searches and runs scripts, so there the step also searches through WebdriverIO's handle for the frame.
Chrome still needs the classic switch to compute an accessible name for `elementAria`, because BiDi has no
command for it.

Entering a frame scrolls it into view when it's off screen. Firefox scrolls the pages around a cross-origin
frame too late for a click in that frame, so without the scroll the click misses and still reports success.

### Consequences

* Good, because embedded forms become testable, and existing specs behave the same.
* Bad, because screenshots still don't blur secret text inside iframes. `/docs/ci/secrets` already says so.
  A field that `type` fills with a secret inside a frame does show dots, because that script runs in the
  frame.

### Confirmation

* `test/frames.test.js` checks each message against a fake driver, and `src/common/test/` checks the schema.
* `test/core-artifacts/interactions/iframes.spec.json` covers each action, each `frame` shape, a cross-origin
  frame, a second tab, and the return to the top page, in real browsers.

## Pros and Cons of the Options

### A. A `frame` field on each step that finds an element

* Good, because the step says everything it needs, and it works with every finding field.
* Bad, because a long form in a frame repeats the field.

### B. A `switchFrame` step

* Good, because it's written once for a long form.
* Bad, because later steps depend on hidden state, and one forgotten switch back breaks the rest of the test.

### C. A special selector

* Good, because it adds no field.
* Bad, because it works only with `selector`, not with `elementText` and the other fields.

### D. Search every frame automatically

* Good, because specs don't mention frames.
* Bad, because every find is slower, and existing specs can match a different element.
