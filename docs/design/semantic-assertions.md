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
| `means` | yes | What must be true of the text, in plain language. One claim per statement works best. |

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
        "sources[0].title": "Names a page about vector search."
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
would silently change meaning, and a string has no room for options later. The object form is
unambiguous, and the schema validates it.

### Model config

Nothing is required. By default a small local NLI model makes every verdict, with no key, no server,
and no network after the first download. A team that wants a stronger judge names a provider in a new
top-level `providers` key in Doc Detective's config. The key has the same name and shape as the
`providers:` map in manni's `manni.config.yaml`, so a setting copies between the two tools unchanged:

```json
{
  "providers": {
    "provider": "anthropic",
    "model": "<model id>",
    "llama-cpp": { "modelsDir": "./models" }
  },
  "semanticMatch": { "threshold": 0.8, "samples": 3, "budget": 0.5 }
}
```

`providers` says which model answers. It's top-level, not under `semanticMatch`, because it isn't
specific to one feature: anything else in Doc Detective that calls a model later reads the same
setting. Its per-provider sections are connection settings only, as in manni. `semanticMatch` keeps
only this feature's settings: the confidence `threshold`, and `samples` and `budget`, which matter
only for generating judges.

Where the setting comes from, first match wins:

1. `providers` in Doc Detective's config, from a config file or `DOC_DETECTIVE_CONFIG`, validated
   against `config_v3` like every other key.
2. `providers:` in a `manni.config.yaml`, if one exists in the working directory. Doc Detective reads
   only that key, and only when it's there.
3. The local NLI model.

A `model` travels only with the `provider` its own level names, matching manni's rule, so a model
can't land on a provider that can't run it.

Provider names come from [`@hawkeyexl/inference`](https://github.com/hawkeyexl/inference), the shared
inference layer manni already uses. They fall into two kinds, and the kind decides how a match is
judged:

| Kind | `provider` | Runs | Credential |
|---|---|---|---|
| Decision (default) | the NLI provider being added to the library (name TBD) | A small NLI model, in process | none |
| Decision | `systemone` | A local decision server, such as Nemotron 3.5 Decision on Ollama ([inference#15](https://github.com/hawkeyexl/inference/pull/15)) | none |
| Decision | `jev` | TypeSafe's hosted decision API | its key |
| Decision or generating | `llama-cpp` | A local LLM, in process, which answers decisions by option probabilities | none |
| Generating | `anthropic`, `openai`, `claude-cli` | A hosted LLM or the Claude CLI | the provider's key or login |

The rule is the library's own `canDecide()`: a provider that can decide is asked through `decide()`,
and one that can't goes through `judge()`.

Keys come only from the environment, never from config, so they stay out of spec files and results.
`apiKeyEnv` names a different variable to read; it never holds the key.

## How a match is judged

**Method: a decision, not generated text.** NLI (natural-language inference) is the task this
feature is: given a text (the *premise*) and a statement (the *hypothesis*), say whether the text
*entails* the statement, *contradicts* it, or is *neutral*. An NLI model is a cross-encoder that reads
both together and returns a probability for each label. It doesn't write anything, so there's no
output to parse, no reasoning to sample, and nothing for the text under test to talk its way into.

Doc Detective asks through the library's decision contract, `decide()`, the same call every decision
provider answers. The text is the request's `state`, and each `means` statement is one question with
three options:

| Option | Means | Verdict |
|---|---|---|
| `entails` | The text says this. | `PASS` |
| `contradicts` | The text says the opposite. | `FAIL` |
| `neutral` | The text doesn't say this either way. | `FAIL` |

`neutral` fails because a doc's claim the output never makes is a broken doc, the same as a wrong one.
The two fail options stay separate so the message can tell "says the opposite" from "doesn't
mention it".

The winning option must reach `semanticMatch.threshold` (default `0.8`, to be set from the labeled
set). Below it, the result is `WARNING`, which existing routing and the CI gate already treat as
not-a-failure: the model can't tell, and a person should look.

**Why NLI over the alternatives:**

- *Embedding similarity* can't fail a negated answer, and it measures relatedness, not whether a
  statement holds. See [Embeddings and negation](#embeddings-and-negation).
- *An LLM judge* is stronger on hard cases, and stays available as a configured provider. As the
  default it costs money or a multi-gigabyte local model, needs sampling to be repeatable, and reads
  untrusted text with a model that follows instructions.
- *An NLI model* is the shape of the question, small (the DeBERTa-v3 xsmall class is about 90 MB
  quantized), fast on a CPU, deterministic, and keyless. NLI training is also what makes an encoder
  notice negation ([Heros](https://arxiv.org/abs/2306.05083)), the case embeddings miss.

**Long text.** NLI models read about 512 tokens. The library reports each provider's limit through
`stateLimit()`. Text over it is split into overlapping windows of whole sentences, and each window is
judged against the statement. The statement passes if any window entails it, and fails as
`contradicts` if any window contradicts it with confidence over the threshold. A statement whose
evidence spans two distant sentences can come out `neutral`; the docs should advise one claim per
`means`.

How each kind of field asks:

- **Output checks and `response.means`:** one `decide()` request after the action finishes, with one
  question per statement. For `stdio`, stdout and stderr are separate premises, like today's substring
  match, and either can satisfy it. For `response.means`, every path's value goes in one request.
- **`elementText`:** the step's other locators (`selector`, `elementAria`, `elementId`, and so on)
  narrow the candidates first, as they do today. Each remaining candidate is a premise, all in one
  request. Verdicts are cached by text, so a poll sends only texts it hasn't seen; a poll with nothing
  new does nothing. An NLI pass is milliseconds per pair on a CPU, so the cap on candidates is
  generous: over 200, the step fails and asks for a narrower `selector`. When several match, the
  existing rules for multiple matches apply.
- **`waitUntil.stdio`:** judged when new output arrives and then goes quiet for 500 ms, on the last
  few windows of each stream. With a local NLI model this is cheap, so there's no call cap; the
  deadline bounds it.

**With a generating provider.** If `providers` names `anthropic`, `openai`, or `claude-cli`, the
match goes through the library's `judge()` instead: a fixed prompt, a structured
verdict with a reason, and `semanticMatch.samples` runs as an ensemble whose `human-review` zone maps
to `WARNING`. Same three outcomes, same results shape, plus a written reason, at the cost of tokens
and repeatability. `budget` caps the spend.

**Where it runs.** In the runner process. The NLI model never sends text off the machine. A hosted
provider does, to the provider the user chose. Nothing runs on a Doc Detective server.

**Cost.** Free with the NLI model: a one-time download of tens of megabytes, then CPU time in
milliseconds per statement. With a hosted LLM, a statement plus a few paragraphs is roughly
500–1,500 input tokens, a fraction of a cent on a small model, and the library's price table reports
cost per step and per run.

**No usable provider.** The NLI model is always usable once downloaded, so this is rare: a refused or
failed first download, or an offline machine without the cached model. Then:

- An **output check** or `response.means` entry is `SKIPPED` with the reason. The step's other checks,
  such as the exit code, still run, and the existing roll-up (FAIL > WARNING > all-SKIPPED > PASS)
  reports the step as `PASS` if they pass.
- A **locator or wait** can't be skipped on its own: without it, the step can't find its element or
  know the process is ready, and every later step would fail for the wrong reason. So a test that uses
  `means` in an `elementText` or `waitUntil` is `SKIPPED` before it starts, by a preflight, with the
  reason.

Fork PRs and contributors without keys get the same verdicts as everyone else, because the default
needs no key.

### Embeddings and negation

Could an embedding model alone do the job? The research (December 2026) says no, for a pass/fail
gate, which is what led to NLI:

- **Off-the-shelf embedders barely see negation.** On NevIR, which ranks two documents that differ
  only by negation, no bi-encoder scored above 12% paired accuracy, most 5–10%
  ([Weller et al., EACL 2024](https://aclanthology.org/2024.eacl-long.139)). A 2025 reproduction found
  only cross-encoders and LLM rerankers did reasonably ([arXiv 2502.13506](https://arxiv.org/abs/2502.13506)).
  Across 60+ encoders, negated pairs often scored *more* similar than synonym swaps; models trained
  mostly on retrieval data, like the popular `all-*` family, were the most negation-blind, and
  NLI-trained ones the most sensitive ([Heros](https://arxiv.org/abs/2306.05083)).
- **Fixes help, but not enough.** A training-free adapter that reweights embedding dimensions raised
  complex-negation accuracy from about 59% to 75%, after fitting on 200–1,000 labeled triples
  ([arXiv 2504.00584](https://arxiv.org/abs/2504.00584)). Fine-tuning MPNet on 248K negation triples
  raised NevIR from 8% to 41% and lowered its general MTEB score
  ([arXiv 2507.12782](https://arxiv.org/abs/2507.12782)). Wrong one time in four is too often to fail
  a build on.
- **Negation is the visible symptom.** Similarity measures relatedness, and the check needs
  entailment. "The capital is Lyon" is close to "The capital is Paris" for the same reason a negation
  is. A cosine threshold also means something different for each statement.

NLI isn't perfect on negation either: small models are weaker than LLMs on it, and the cross-encoders
in NevIR topped out around 35–50% on that ranking task, which is harder than a single-pair verdict. The
labeled set must include negated and wrong-entity answers, and the LLM judge is the fallback if the NLI
model misses them. Embeddings keep one possible role: a pre-filter for large `elementText` candidate
sets.

## Repeatability

- **NLI and other decision providers** score the input in one forward pass with no sampling, so the
  same text and statement give the same probabilities every run, up to floating-point noise across
  hardware. No `samples` needed. A verdict that changes between runs means the output changed.
- **Generating providers** can change their minds at temperature 0. `semanticMatch.samples` runs an
  ensemble, and a split is `WARNING`.
- **Recorded model.** Each result records the provider, the model id, the winning option, and its
  probabilities, so a changed verdict shows whether the output or the model moved.

The library's cache is keyed by content, so the same statement, text, and model replay without
recomputing. Generated output rarely repeats across runs, so the main win is inside one step, across
`elementText` and `waitUntil` polls. The cache lives in Doc Detective's cache directory, under
`inference/verdicts`.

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
    "stdio": { "means": "Explains that a vector database stores embeddings and finds similar items." }
  },
  "result": "PASS",
  "outputs": {
    "exitCode": 0,
    "stdio": { "stdout": "A vector database stores embeddings...", "stderr": "" },
    "semanticMatch": { "provider": "<nli provider>", "model": "<model id>", "durationMs": 41 }
  },
  "assertions": [
    { "statement": "$$outputs.exitCode oneOf [0]", "source": "implicit", "result": "PASS" },
    {
      "statement": "stdio means \"Explains that a vector database stores embeddings and finds similar items.\"",
      "source": "implicit",
      "result": "PASS",
      "reason": "stdout entails the statement (entails 0.96, neutral 0.03, contradicts 0.01)."
    }
  ]
}
```

A fail, as a CLI user sees it:

```text
FAIL  docs/vector-db.md › Ask a question › step 1 (runShell)
  stdio doesn't say what the doc says.
  Expected meaning: Explains that a vector database stores embeddings and finds similar items.
  Verdict:          neutral, 0.91: the output doesn't make this claim.
  stdout:           "A vector database is a database that organizes data into tables with rows and..." (412 chars)
```

A contradiction reads "Verdict: contradicts, 0.94: the output says the opposite." With a generating
provider, a `Reason:` line carries the model's written explanation.

A locator fail names what it judged:

```text
FAIL  docs/chat.md › Ask in the chat window › step 3 (find)
  No element matching ".chat-message.assistant:last-child" means what the doc says, after 30000 ms.
  Expected meaning: Explains that a vector database stores embeddings and finds similar items.
  Judged 3 texts as the reply streamed in. Last verdict: neutral, 0.88.
```

A verdict under the threshold is the same block under `WARNING`, with the probabilities.

## Implementation shape, if built

Matching is spread across helpers today: `matchesExpectedOutput` in `src/core/utils.ts`, the `stdio`
check in `runShell.ts`, `waitForStdio` in `utils.ts`, and the `elementText` filters in
`findStrategies.ts`. The semantic form adds one async module over `@hawkeyexl/inference` with two
entry points: judge a set of premises against statements, and watch a stream with the quiet-period
rule. Inside, it picks `decide()` when the provider can decide, and `judge()` when it can't, so every
field gets both paths for free. A `stringOrMeaning` schema definition replaces the plain
string type on each field above, and `response.means` is new on `httpRequest`. The synchronous string
matchers stay as they are. The `elementText` filter is the largest change, because it's synchronous per
candidate today and becomes a batched async step.

`providers` and `semanticMatch` join `config_v3` like any other key, schema first, with `providers`
validated to manni's shape. The provider resolver reads `config.providers`, then a `manni.config.yaml`
if present, then falls back to the NLI provider, and builds the library's `ProviderSpec` from the winner.

The library is a plain dependency: ESM, Node 24 or later (Doc Detective already requires 24), and three
runtime dependencies (`@anthropic-ai/sdk`, `ajv`, `cross-spawn`), with `ajv` already ours. Load it
lazily, only when a spec uses `means`.

**Everything it stores goes in Doc Detective's cache directory** (`getCacheDir()`, which honors
`cacheDir`, `--cache-dir`, and `DOC_DETECTIVE_CACHE_DIR`), never in the library's default
`~/.hawkeyexl-inference`:

| What | Where | How |
|---|---|---|
| Local runtimes (the NLI model's, and `node-llama-cpp` if used) | `<cacheDir>/inference/runtime` | `INFERENCE_RUNTIME_DIR`, set by Doc Detective unless the user already set it |
| Model weights, NLI included | `<cacheDir>/inference/models` | the models directory in the provider spec, unless `providers` names one |
| Verdict cache | `<cacheDir>/inference/verdicts` | the library's `JsonCache` |

So `doc-detective install` can fetch the runtime and default weights ahead of a run, which also lets a
CI job cache one directory. Cache cleanup removes them with everything else, and a user's explicit
`modelsDir` still wins. The runtime is a sibling of Doc Detective's managed npm runtime, not inside it:
the library runs its own `npm install --prefix`, and sharing that prefix would reopen the npm prune
hazard in [src/runtime/AGENTS.md](../../src/runtime/AGENTS.md). If setting an environment variable for
the runtime directory proves fragile, ask the library for a spec option instead.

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
- **NLI accuracy on real output.** NLI models are trained on short sentence pairs. LLM product output is
  long, hedged, formatted, and full of code. If the NLI model can't hit the bar on the labeled set,
  especially on negated and wrong-entity answers, the default has to become an LLM, and the cost, key,
  and repeatability problems come back. This is the first thing to measure.
- **False passes.** False passes are worse than no test, because the doc carries a `last-verified`
  date it didn't earn. `neutral` failing helps; the threshold is set from the labeled set's false-pass
  rate, not its accuracy.
- **Verdicts that depend on the provider.** If the NLI default and a configured LLM disagree on the
  labeled set, results depend on config. Each result records which model decided, so it's visible, but
  a team should pick one and stay on it.
- **No written reason by default.** An NLI verdict is a label and probabilities. "neutral, 0.91" tells
  an author the claim isn't there, not why. If that proves too thin, a reason could come from a
  generating provider on failures only.
- **A pre-1.0 dependency.** The library is at 0.5.0, and the NLI provider this design defaults to is
  still being added. Its contract is narrow and owned by the same maintainer, but pin it, and route any
  change Doc Detective needs through its ADR process.
- **Output that argues back.** The text under test comes from an LLM product and can contain
  instructions. An NLI model follows none, which is a real advantage of the default. With a generating
  provider, fencing and structured output reduce the risk, but the judge is an LLM reading untrusted
  text.

## Recommended path

1. **Step 0, no product code.** Publish a recipe page: matching LLM output with `runShell` and the
   user's own model CLI, with a working example spec. Link it from #966 and watch for use. It covers
   command output only, so also ask whether people need the browser and API cases.
2. **Step 1, only if step 0 earns it.** The `{ "means": ... }` form on `runShell.stdio`, `elementText`,
   and `httpRequest.response.means`: one field per kind of check, so the hard cases are proved early.
   Built on `@hawkeyexl/inference` with the NLI provider as the default, once that provider ships.
   Before any code: the labeled set, run through the NLI model and one LLM, to set the threshold and
   confirm NLI can be the default. Then an ADR, unit tests on the library's `MockProvider`, fixtures
   that cover entails, contradicts, neutral, below-threshold, no-provider skip, and the candidate cap,
   and a docs page in the Diego journey. The fixtures can run the real NLI model in CI, since it's
   small, keyless, and deterministic; caching the models directory keeps the download to once.
3. **Step 2.** Extend to the remaining output fields and to both `waitUntil` forms.
4. **Close #966** if step 0 gets no takers after a release cycle.
