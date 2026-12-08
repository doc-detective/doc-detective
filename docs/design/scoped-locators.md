# Design: Scoped locators (`within`)

Status: **proposed, recommend not building yet** (2026-12-07).

## Request

Find an element inside a container that matches its own criteria. Typically that means "the Edit button
in the row whose name is Bayline Service". The request says this would replace long XPath expressions,
and would have prevented a mix-up between "Bayline Service" and "Bayline Service Division".

## What works today

In a browser, `selector` is passed to WebdriverIO unchanged, so XPath works there. XPath can scope to a
row by its text. A spike on a table with both rows (in Firefox, headless, on Windows):

| `click.selector` | Clicked |
|---|---|
| `//tr[contains(., 'Bayline Service')]//button` | **Division's** button. The step passed. |
| `//tr[td[normalize-space()='Bayline Service']]//button[normalize-space()='Edit']` | Service's button, the right one |

So the mix-up wasn't a missing feature. It was `contains()`, which matches a substring, and the first
substring match won. An exact comparison on the cell fixes it with what ships today.

## What `within` would look like

```json
{ "click": {
    "within": { "selector": "tr", "elementText": "/^Bayline Service\\b(?! Division)/" },
    "elementText": "Edit"
} }
```

`within` takes the same locator fields as `find`. Doc Detective resolves the container first, then
searches inside it. The container's text is the whole row, "Bayline Service Edit", so an exact
`elementText` doesn't match it. A cell-level container doesn't help, because the Edit button is in a
sibling cell. Authors need a regular expression instead, and they meet the same substring trap in a
different syntax.

## Assessment

What `within` would add over XPath:

- **Readability** for people who don't know XPath.
- **Doc Detective's text semantics** in the container: whitespace normalization, regex, and matching
  displayed or source text (ADR 01258).
- **Reach where XPath is weak.** XPath can't cross a shadow root, and it's slow in native-app
  Appium sessions.

What it costs:

- A recursive locator on `find`, `click`, `type`, `screenshot.crop`, and every other field that takes an
  element, with its own timeout, error messages, and report shape.
- It doesn't prevent the reported mistake. "Row containing the name" is still the natural thing to
  write, and it still matches the longer name.

## Recommendation

**No-go for now.** Document the pattern instead:

1. A short section on the `find` reference page, "Find an element in a table row". Show the
   exact-match XPath, and explain why `contains()` picks the wrong row when one name starts with another.
2. A matching example in `docs/docs-as-tests/examples/`, embedded in that page, so it's tested.

Revisit `within` if a real need appears that XPath can't meet, such as a container inside a shadow root
or rows in a native app. Revisit too if repeated bug reports show authors can't write the XPath.
