---
status: proposed
date: 2026-12-20
decision-makers: hawkeyexl
---

# Semantic matching on `httpRequest` responses, in a `response.semanticMatch` sibling

Extends [ADR 01312](01312-semantic-match-on-runshell-stdio.md), which defines the engine, the config, the verdict
rule, and the skip and fail causes. This layer adds the same check to `httpRequest`.

## Context and Problem Statement

An LLM product's API returns generated prose in fixed fields, such as `answer`. `response.body` matches the whole
response, or a subset of it, literally. How does an author check that `answer` means what the doc says, while the
rest of the response stays exact?

## Decision Drivers

- The structure stays exact, and only the generated prose is judged by meaning.
- `response.body` can't take `{ "semanticMatch": … }`, because a body is arbitrary JSON. A response whose body
  really has a `semanticMatch` key would be indistinguishable.
- `httpRequest` runs in the portable core, which reaches Node only through the host.

## Considered Options

- **A. A `response.semanticMatch` sibling of `body`, like `response.required`.**
- B. A marker value inside `response.body`.

## Decision Outcome

Chosen option: **A**.

### What the author writes

```json
{
  "httpRequest": {
    "url": "https://api.acme.ai/v1/ask",
    "method": "post",
    "request": { "body": { "question": "What is a vector database?" } },
    "response": {
      "body": { "status": "ok" },
      "required": ["answer"],
      "semanticMatch": {
        "answer": "Explains that a vector database stores embeddings and finds similar items.",
        "sources[0].title": "Names a page about vector search."
      }
    }
  }
}
```

| `response.semanticMatch` | Type | Effect |
|---|---|---|
| a string, `minLength: 1` | string | The whole response body must entail it. |
| an object | path → statement, each statement `minLength: 1`, at least one entry | Each field's value must entail its statement. |

Paths use the dot and bracket notation of `response.required`. A field that is a string is judged as is. Any
other value is judged as its indented JSON. A string body is judged as is, and any other body as indented JSON.

### Results

- One implicit assertion, `$$outputs.semanticMatches == true`, runs after the `required` check, in the existing
  order. It is recorded:
  - `FAIL` if any entry fails;
  - else `WARNING` (severity `warning`) if any entry is unsure;
  - else `SKIPPED` if the model couldn't run;
  - else `PASS`.
- A path missing from the response fails its entry without asking the model. The cause is
  ``the response has no `<path>` ``.
- When the status code or `required` already failed, the model isn't asked. The check is `SKIPPED` by the usual
  short-circuit, and `outputs.semanticMatch` is absent.
- `outputs.semanticMatches` is `true` only on `PASS`.
- `outputs.semanticMatch` takes one of two shapes:
  - For the string form, it's one result object, shaped as in ADR 01312, with `stream` set to `body`.
  - For the object form, it maps each path to that result object, or to `{ "skipped": "<cause>" }` or
    `{ "failed": "<cause>" }`. Each result's `stream` is its path.

### Messages

ADR 01312's messages, naming the field instead of the stream. For example:
- ``Couldn't match `semanticMatch` for `answer`: it says the opposite (contradiction 0.94).``
- ``Couldn't match `semanticMatch` for `sources[0].title`: the response has no `sources[0].title`.``
- ``Skipped: couldn't run the decision model, because <cause>.``

The string form names `the response body`. When several entries skip for the same cause, the skip line appears
once. A skip's cause is the machine's, such as a failed install or a server that didn't answer. So after the first
skip, the remaining entries with text reuse it instead of asking the host again. An empty field never needs the
model: the host answers `neutral` ([ADR 01312](01312-semantic-match-on-runshell-stdio.md)). So it's always asked
about, and its FAIL doesn't depend on key order.

### Where it runs

Through the host's `semanticMatch` capability (ADR 01312). The Node host judges it. A host without the capability
records the check `SKIPPED`. A mocked response (`openApi.mockResponse`) is judged like a real one.

### Consequences

- Good, because the deterministic `body` and `required` checks keep the structure exact, and only prose is judged.
- Good, because the field follows `response.required`'s precedent.
- Bad, because each entry is one model call, so a response with many entries is slow on a CPU.

### Confirmation

- Unit tests cover each body and field shape, missing paths, and the aggregate rule.
- `test/core-artifacts/semantic/` fixtures run `httpRequest` against the test server's echo endpoint and its
  `/v1/systemone`. They cover a string body, a field path, a nested path, a skip, and a mock response.
- `test/core-core.test.js` asserts the `FAIL` and `WARNING` outcomes.

## Pros and Cons of the Options

### A. A sibling field

- Good, because it's unambiguous, and the schema validates it.
- Bad, because the author writes the path twice when it's also in `required`.

### B. A marker inside `body`

- Good, because the expectation sits where the value is.
- Bad, because any real response containing the marker shape changes meaning.
