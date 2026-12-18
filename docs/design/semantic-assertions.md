# Design: semantic matching for nondeterministic output

Status: **Exploration only.** Planned for [#966](https://github.com/doc-detective/doc-detective/issues/966),
a Phase 5 bet in [v5-rollout.md](v5-rollout.md#phase-5-bets) that depends on demand. This doc shows what
the feature would look like so we can decide whether to build it. Closing #966 after reading it is a
valid outcome. No product code, ADR, or fixtures ship with it.

## Problem

Docs for LLM products show a command, a request, or a chat UI, and its output. The output changes on
every run, so today's checks can't hold it:

- Expected-text fields like `runShell.stdio` and `elementText` match literal text, or a regex when the
  value is wrapped in `/.../`. "The model explains what a vector database is" has no regex.
- A loose regex (`/vector/i`) passes on wrong answers and fails on good ones that phrase it differently.

So these docs go untested, or the author tests only the exit code. The ask: check that output *means*
what the doc says, not that it matches characters.

## What the user writes

No new step. The string fields that already hold expected text gain a third form. Today a value is
literal text or a `/regex/`. With this, it can also be an object that states a meaning:

```json
{
  "runShell": {
    "command": "acme-ai ask \"What is a vector database?\"",
    "stdio": { "means": "Explains that a vector database stores embeddings and finds similar items." }
  }
}
```

The object takes:

| Key | Required | Meaning |
|---|---|---|
| `means` | yes | What must be true of the text, in plain language. |
| `samples` | no, default `1` | How many times to ask the model. See [Repeatability](#repeatability). |

Plain strings and `/regex/` keep working exactly as they do now. An existing spec changes behavior
only if someone rewrites a field into the object form.

### Where it applies

| Field | Kind | Today |
|---|---|---|
| `runShell.stdio`, `runCode.stdio` | output check | substring or `/regex/` |
| `runBrowserScript.output` | output check | substring or `/regex/` |
| `checkFile.content` | output check | substring or `/regex/` |
| `elementText`, wherever a step locates an element (`find`, `click`, `type`, `goTo` and `wait` `waitUntil.find`, and the rest) | locator | exact text or `/regex/` |
| `waitUntil.stdio` on `runShell`, `runCode`, and `startSurface` background processes | wait | substring or `/regex/` |
| `httpRequest.response.means` | new sibling of `body` | none |

**Output checks** run once, after the action, on one value. They're the simple case.

**`elementText`** picks matching elements out of many, inside a polling loop. That's also how a chat
UI gets tested: locate the newest reply bubble by `selector`, and its `elementText` must mean the
answer. If no candidate matches before the timeout, the step fails, so a locator doubles as an
assertion.

```json
{
  "find": {
    "selector": ".chat-message.assistant:last-child",
    "elementText": { "means": "Explains that a vector database stores embeddings and finds similar items." },
    "timeout": 30000
  }
}
```

**`waitUntil.stdio`** waits for a background process's output to mean something, for example a dev
server that prints a model-generated greeting when it's ready.

**`httpRequest`** can't take the object inside `body`, because a body is arbitrary JSON:
`{ "means": "..." }` there is indistinguishable from an expected literal object with a `means` key. So
meaning goes in a sibling field, `response.means`. There's precedent: `response.required` is already a
sibling of `body` that checks the body by field path. A string judges the whole body. An object maps field
paths, in the same dot and bracket notation as `response.required`, to meanings:

```json
{
  "httpRequest": {
    "url": "https://api.acme.ai/v1/ask",
    "method": "post",
    "request": { "body": { "question": "What is a vector database?" } },
    "response": {
      "body": { "status": "ok" },
      "required": ["answer", "sources[0].url"],
      "means": {
        "answer": "Explains that a vector database stores embeddings and finds similar items.",
        "sources[0].title": { "means": "Names a page about vector search.", "samples": 3 }
      }
    }
  }
}
```

Deterministic `body` and `required` checks run alongside it, so the structure stays exact and only the
generated prose is judged. A path that doesn't exist in the response fails its entry, like `required`.

Out of scope for now: window `title` and `url` selectors. The `elementText` mechanism would cover them
if anyone asks.

### Considered: a marker inside the string

Mirroring `/regex/` with a sigil, such as `~Explains that...~`, needs no schema type change and reads
well inline. It was rejected because any existing literal value that starts and ends with the sigil
would silently change meaning, and a string has no room for `samples`. The object form is
unambiguous, and the schema validates it.

### Model config

The model is set once in config, not per field:

```json
{
  "semanticMatch": { "provider": "anthropic", "model": "<model id>" }
}
```

`provider` is one of `anthropic`, `openai`, or `openaiCompatible` (with a `baseUrl`, which covers
Ollama and other local servers). The API key comes only from the provider's usual environment
variable, never from config, so it stays out of spec files and results.

## How a match is judged

**Method.** An LLM-as-judge call. The runner sends the `means` statement and the text to the
configured model with a fixed prompt, and asks for structured output: `{ "verdict": "pass" | "fail",
"reason": "..." }`. The text is fenced as data, and the prompt tells the model to judge it, not follow
it. Temperature is 0.

How each kind of field calls it:

- **Output checks and `response.means`:** one call per statement, after the action finishes. For
  `stdio`, stdout and stderr are judged separately, like today's substring match, and either can
  satisfy it.
- **`elementText`:** the step's other locators (`selector`, `elementAria`, `elementId`, and so on) narrow
  the candidates first, as they do today. The remaining candidates' texts go to the model **in one
  batched call** that returns which of them match, not one call per element. Verdicts are cached by
  text for the life of the step, so a poll sends only texts it hasn't seen; a poll with nothing new
  makes no call. If more than 50 candidates remain, the step fails and asks the author to add a
  `selector` or another locator, rather than sending a whole page. When several match, the existing
  rules for multiple matches apply.
- **`waitUntil.stdio`:** the runner judges only after new output arrives and then goes quiet for 500 ms,
  and it sends the last 8 KB of each stream. A process that streams continuously gets judged in
  pauses, not on every chunk. A wait makes at most 20 calls; after that it fails with the last reason,
  instead of spending until the deadline.

**Considered and rejected for the first step:**

- *Embedding similarity against a reference answer.* Cheap, offline, and repeatable, but it scores
  "Paris is the capital of France" and "Paris is not the capital of France" as near-identical. It can't
  check a statement, only topical closeness. It might still earn a place as a cheap pre-filter for
  `elementText` candidates.
- *A bundled local model.* Hundreds of megabytes on every install for a feature most users won't use.
  The `openaiCompatible` provider lets anyone who wants local matching point at their own Ollama.

**Where it runs.** In the runner process, as an HTTPS call. Nothing runs on a Doc Detective server.
The text leaves the machine for the provider the user chose. Teams that can't allow that use a local
endpoint.

**Cost.** A statement plus a few paragraphs of output is roughly 500–1,500 input tokens and under 100
output tokens. A batched `elementText` call with 20 short candidates is similar. On a small, fast model
each call costs a fraction of a cent. A suite with 50 semantic fields at `samples: 3` is about 150 calls
per run, more if waits poll. The user's key pays, so the result reports token totals per step and per
run.

**No key.** With no provider configured or no key in the environment:

- An **output check** or `response.means` entry is `SKIPPED` with the reason. The step's other checks,
  such as the exit code, still run, and the existing roll-up (FAIL > WARNING > all-SKIPPED > PASS)
  reports the step as `PASS` if they pass.
- A **locator or wait** can't be skipped on its own: without it, the step can't find its element or
  know the process is ready, and every later step would fail for the wrong reason. So a test that uses
  `means` in an `elementText` or `waitUntil` is `SKIPPED` before it starts, by a preflight, with the
  reason.

A contributor running the suite without a key gets a green run that still checks everything it can.

## Repeatability

The model can give different verdicts for the same text across runs. Temperature 0 narrows this but
doesn't remove it. Two controls:

- **`samples`.** Ask N times. All pass: `PASS`. All fail: `FAIL`. A split: `WARNING`, which existing
  routing and the CI gate already treat as not-a-failure. For a locator, a candidate counts as a match
  on a majority, and the step reports `WARNING` if the match it used was split.
- **Recorded model.** Each result records the provider, the model id, and every sample's verdict and
  reason. When a verdict changes between runs, the report shows whether the output changed or the model
  did.

Not planned: caching verdicts across runs. The output under test changes every run, so a cache would
rarely hit. The per-step cache for `elementText` polls is enough.

## What results look like

The match reports through the existing assertion records
([assertion_v3](../../src/common/src/schemas/src_schemas/assertion_v3.schema.json)), next to the step's
implicit checks, so reporters, annotations, and the CI gate need no new handling. The record gains an
optional `reason`.

A pass:

```json
{
  "runShell": {
    "command": "acme-ai ask \"What is a vector database?\"",
    "stdio": { "means": "Explains that a vector database stores embeddings and finds similar items.", "samples": 3 }
  },
  "result": "PASS",
  "outputs": {
    "exitCode": 0,
    "stdio": { "stdout": "A vector database stores embeddings...", "stderr": "" },
    "semanticMatch": { "provider": "anthropic", "model": "<model id>", "calls": 3, "inputTokens": 2841, "outputTokens": 162 }
  },
  "assertions": [
    { "statement": "$$outputs.exitCode oneOf [0]", "source": "implicit", "result": "PASS" },
    {
      "statement": "stdio means \"Explains that a vector database stores embeddings and finds similar items.\"",
      "source": "implicit",
      "result": "PASS",
      "reason": "Agreed 3 of 3 times. The answer says it stores vector embeddings and runs nearest-neighbor search to find similar items."
    }
  ]
}
```

A fail, as a CLI user sees it:

```text
FAIL  docs/vector-db.md › Ask a question › step 1 (runShell)
  stdio doesn't mean what the doc says (disagreed 3 of 3 times).
  Expected meaning: Explains that a vector database stores embeddings and finds similar items.
  Reason:           The answer describes a relational database with indexes. It never mentions embeddings or similarity.
  stdout:           "A vector database is a database that organizes data into tables with rows and..." (412 chars)
```

A locator fail names the candidates it judged:

```text
FAIL  docs/chat.md › Ask in the chat window › step 3 (find)
  No element matching ".chat-message.assistant:last-child" means what the doc says, after 30000 ms.
  Expected meaning: Explains that a vector database stores embeddings and finds similar items.
  Judged 1 candidate in 4 calls. Last reason: The reply says the service is unavailable and asks the user to retry.
```

A split is the same block under `WARNING`, with "agreed 2 of 3 times" and the dissenting reason.

## Implementation shape, if built

Matching is spread across helpers today: `matchesExpectedOutput` in `src/core/utils.ts`, the `stdio`
check in `runShell.ts`, `waitForStdio` in `utils.ts`, and the `elementText` filters in
`findStrategies.ts`. The semantic form adds one async module with three entry points: judge one text,
judge a batch of candidates, and watch a stream with the quiet-period rule. A `stringOrMeaning` schema
definition replaces the plain string type on each field above, and `response.means` is new on
`httpRequest`. The synchronous string matchers stay as they are. The `elementText` filter is the
largest change, because it's synchronous per candidate today and becomes a batched async step.

## What would make or break it

**Makes it:**

- **Demand we can see.** #966 depends on it, and today there's none on record. The trigger to build is
  users of LLM products asking for it, or a design partner whose docs would use it in CI.
- **Verdicts people trust.** Before shipping, run the matcher on a labeled set of real outputs, both
  good and bad. It needs near-total agreement with a human, and the same verdict on repeat runs of the
  same text. If it can't hit that, a red step teaches users to ignore red, against the rollout's "red
  has to be useful" principle.
- **It fits where authors already look.** Putting meaning in the field they'd already fill, including
  the chat UI's reply and the API's answer field, is the reason to build this instead of telling people
  to script it.

**Breaks it:**

- **The workaround is good enough.** Anyone can match command output today without us: a `runShell`
  step that pipes the output into an LLM CLI or a short script, then asserts the exit code. That
  workaround doesn't reach `elementText` or waits, which is the strongest argument for the feature.
- **Locator cost and latency.** A chat reply streams in, so `elementText` polls while it grows. The
  per-step cache and quiet-period rule bound the calls, but a slow model can still push a step past its
  timeout. Measure this on a real chat UI before committing.
- **Lenient models.** LLM judges lean toward "pass". False passes are worse than no test, because the
  doc carries a `last-verified` date it didn't earn.
- **Keys in CI.** Every team that wants it needs a provider key as a CI secret, and fork PRs won't have
  it. That turns into `SKIPPED` on exactly the PRs that change docs.
- **Output that argues back.** The text under test comes from an LLM product and can contain
  instructions. Fencing and structured output reduce the risk, but the matcher is an LLM reading
  untrusted text. In a batched `elementText` call, one candidate's text could try to vouch for another.

## Recommended path

1. **Step 0, no product code.** Publish a recipe page: matching LLM output with `runShell` and the
   user's own model CLI, with a working example spec. Link it from #966 and watch for use. It covers
   command output only, so also ask whether people need the browser and API cases.
2. **Step 1, only if step 0 earns it.** The `{ "means": ... }` form on `runShell.stdio`, `elementText`,
   and `httpRequest.response.means`: one field per kind of check, so the hard cases are proved early.
   One provider plus `openaiCompatible`, an ADR, fixtures that cover pass, fail, split, no-key skip, and
   the candidate cap (against a stub endpoint, so CI needs no key), and a docs page in the Diego
   journey.
3. **Step 2.** Extend to the remaining output fields and to both `waitUntil` forms.
4. **Close #966** if step 0 gets no takers after a release cycle.
