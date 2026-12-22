---
status: proposed
date: 2026-12-20
decision-makers: hawkeyexl
---

# Semantic matching on `elementText`, narrowed by another locator

Extends [ADR 01312](01312-semantic-match-on-runshell-stdio.md), which defines the engine, the config, the verdict
rule, and the skip and fail causes. This layer adds the same check to `elementText`, which locates elements.

## Context and Problem Statement

A chat UI's answer is generated text in a bubble. A step can find the bubble by `selector`. But `elementText`
matches literal text or a `/regex/`, so it can't say "the reply explains what a vector database is". How does an
author locate, and so assert, an element by what its text means?

## Decision Drivers

- A locator picks elements out of many, inside a polling loop, so a check runs many times.
- A model call per element per poll is too slow on a CPU: about 1.7 s a call for the default model.
- A locator can't be skipped on its own. Without it, the step can't find its element, and every later step fails
  for the wrong reason.

## Considered Options

- **A. `elementText` takes `{ "semanticMatch": "<statement>" }`.** It's judged only among elements another locator
  already narrowed, with verdicts cached by text. A preflight skips the test when no model can run.
- B. Judge every visible element on the page.
- C. Skip only the step when no model can run.

## Decision Outcome

Chosen option: **A**.

### What the author writes

```json
{
  "find": {
    "selector": ".chat-message.assistant:last-child",
    "elementText": { "semanticMatch": "Explains that a vector database stores embeddings and finds similar items." },
    "timeout": 30000
  }
}
```

`elementText` takes a string, as before, or `{ "semanticMatch": "<statement>" }` with one key, `minLength: 1`. The
object form is accepted wherever `elementText` is: `find`, `click`, `type`, `dragAndDrop` (both ends), `goTo`'s
`waitUntil.find`, `screenshot` crops, `upload`, and annotations. It's judged in browsers only. On a native app
surface the step fails: ``Couldn't find an element: `elementText.semanticMatch` works in browsers only.``

### How a match is judged

- The step's other locators (`selector`, `elementAria`, `elementId`, `elementTestId`, `elementClass`,
  `elementAttribute`) find the candidates first, as they do today. At least one is required. Without one, the step
  fails: ``Couldn't find an element: `elementText.semanticMatch` needs `selector` or another finding field to
  narrow the elements.`` `elementImage` can't narrow, because an image match has no text. Combined with
  `semanticMatch`, the step fails: ``Couldn't find an element: `elementText.semanticMatch` can't be combined with
  `elementImage`.``
- When the narrowing locators return an error other than a plain miss, the step fails with it at once. It doesn't
  wait out the timeout. No narrowing locator returns one today, so this branch is defensive.
- Judging stops when the step's `timeout` passes, even partway through a poll's new texts. With `all`, a stop that
  leaves texts unjudged fails the step rather than return part of the matches: ``Couldn't find every element:
  `elementText.semanticMatch` ran out of time with <N> texts left to judge. Raise `timeout`.``
- A match is checked again for its element after the verdict, as a literal match is (ADR 01131), since judging can
  take a while.
- Each candidate's text is the premise, judged by ADR 01312's rule. A candidate matches when its verdict is `PASS`.
- Verdicts are cached by text for the step, so each poll asks only about text it hasn't seen. A poll with no new
  text asks nothing. Each new text is one call, since the engine takes one premise per call.
- More than 50 candidates on one poll fails the step: ``Couldn't find an element: `selector` matched <N> elements,
  more than the 50 `elementText.semanticMatch` judges. Narrow `selector`.``
- When several candidates match, the existing rules for several matches apply.
- A candidate with empty text never matches, and isn't asked about.

### When no model can run

A preflight runs when the test starts, after `beforeAll`, so a decision server that `beforeAll` starts is up for it.
When any step in the test uses `elementText.semanticMatch`, it asks the host whether a decision model can run. The
probe asks one short question, since a server can't be shown to answer without a request, and its answer is cached
per run. A probe from a `beforeAll` test isn't cached, since a later `beforeAll` spec may still start the server.
The preflight scans step locators only, so an `elementText` key inside an `httpRequest` body doesn't count. A test
whose `if` guard isn't met is skipped by the guard first, and the model isn't probed.

When no model can run, every context of the test is recorded `SKIPPED`, with this description:

```text
Skipped: test `<testId>` locates an element by `elementText.semanticMatch`, and Doc Detective couldn't run the decision model, because <cause>.
```

The causes are ADR 01312's skip causes. A config mistake (ADR 01312's fail causes) isn't a skip: the step fails with
``Couldn't find an element: <cause>.``

### Results

- No new assertion. A locator that finds its element passes, and one that doesn't fails, as today.
- `outputs.semanticMatch` on the step holds the matched element's result object (ADR 01312's shape, with `stream`
  set to `elementText`), when one matched.
- A failed step's description names the closest candidate: ``Couldn't find an element whose text entails
  `semanticMatch` after <timeout> ms. Checked <N> texts. Closest: <verdict> <probability>.`` When no text was checked, it leaves out
  `Closest`.

### Other code that reads `elementText`

The editor, the recorder, annotations, hints, and app surfaces read `elementText` as a string. Each treats the
object form as having no literal text. It never matches literally, it isn't shown as a label, and the recorder never
writes it.

### Consequences

- Good, because a chat UI's answer can be located, and so asserted, by meaning.
- Good, because narrowing and the text cache keep model calls to a few per step.
- Bad, because the preflight loads the model when the test starts, even when the step that needs it comes late.
- Bad, because `elementText` widens from a string to a string or an object in 9 source schemas, through one shared definition.

### Confirmation

- Unit tests cover the narrowing requirement, the cache, the cap, empty text, the `all` timeout failure, and the
  preflight.
- `test/core-artifacts/semantic/` fixtures run a headless browser against a test-server page with chat-style
  replies, through the test server's `/v1/systemone`. They cover a match, a click on the matched element, a
  preflight skip, and literal and regex `elementText` unchanged.
- `test/semantic-match-element.test.js` asserts the no-match failure, the missing-locator failure, and the cap.
  `test/core-core.test.js` asserts the preflight skip, and that a decision server `beforeAll` starts is up for the
  probe, in flat and routed specs.

## Pros and Cons of the Options

### A. Narrowed, cached, preflighted

- Good, because the model sees a handful of texts, and a missing model skips cleanly.
- Bad, because the author must give another locator.

### B. Judge every visible element

- Good, because the author writes only the statement.
- Bad, because a page has hundreds of text nodes, which is minutes per poll on a CPU.

### C. Skip only the step

- Good, because no preflight.
- Bad, because the next step fails without its element, which reports the wrong cause.
