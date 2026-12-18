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

The model is set once, not per field, in a new top-level `providers` key in Doc Detective's config. It's
optional. The key has the same name and shape as the `providers:` map in manni's `manni.config.yaml`,
so a setting copies between the two tools unchanged:

```json
{
  "providers": {
    "provider": "openai",
    "model": "<model id>",
    "openai": { "baseUrl": "http://localhost:11434/v1", "apiKeyEnv": "OLLAMA_KEY" },
    "llama-cpp": { "modelsDir": "./models" }
  },
  "semanticMatch": { "samples": 3, "budget": 0.5 }
}
```

`providers` says which model answers. It's top-level, not under `semanticMatch`, because it isn't
specific to one feature: anything else in Doc Detective that calls a model later reads the same
setting. Its per-provider sections are connection settings only, as in manni: `anthropic.apiKeyEnv`,
`openai.baseUrl` and `apiKeyEnv`, `claude-cli.command`, and `llama-cpp.modelsDir` and `keepAlive`.
`semanticMatch` keeps only this feature's settings: a default `samples` and a per-run `budget` in
dollars.

Where the setting comes from, first match wins:

1. `providers` in Doc Detective's config, from a config file or `DOC_DETECTIVE_CONFIG`, validated
   against `config_v3` like every other key.
2. `providers:` in a `manni.config.yaml`, if one exists in the working directory. Doc Detective reads
   only that key, and only when it's there.
3. `auto`.

A `model` travels only with the `provider` its own level names, matching manni's rule, so a model
can't land on a provider that can't run it.

Provider names and selection come from
[`@hawkeyexl/inference`](https://github.com/hawkeyexl/inference), the shared inference layer manni
already uses, so one choice reads the same across the toolchain:

| `provider` | Runs | Credential |
|---|---|---|
| `auto` (default) | The first usable of `anthropic`, `openai`, `claude-cli`, then `llama-cpp` | — |
| `anthropic` | Anthropic API | `ANTHROPIC_API_KEY` |
| `openai` | OpenAI, or any OpenAI-compatible endpoint such as Ollama | `OPENAI_API_KEY` |
| `claude-cli` | The local `claude` CLI | its own login |
| `llama-cpp` | A local model, in process | none |

Keys come only from the environment, never from config, so they stay out of spec files and results.
`apiKeyEnv` names a different variable to read; it never holds the key.

## How a match is judged

**Method.** An LLM-as-judge call through `@hawkeyexl/inference`, not a client of our own. Its `judge()`
sends the `means` statement and the text with a fixed prompt, gets back JSON that validates against
its canonical verdict schema (verdict, confidence, reason), and runs `samples` times as an ensemble
with consensus math. The text is fenced as data, and the prompt tells the model to judge it, not follow
it. Temperature is 0. The library already gives us what this doc would otherwise build:

- Five providers, including a local model and a mock, behind one call.
- Validate-and-retry, where a provider error is recorded and **can never count as a pass**.
- A content-addressed cache, a price table, per-call cost, and budgets.
- `MockProvider` for unit tests with no network or key.

How each kind of field calls it:

- **Output checks and `response.means`:** one call per statement, after the action finishes. For
  `stdio`, stdout and stderr are judged separately, like today's substring match, and either can
  satisfy it.
- **`elementText`:** the step's other locators (`selector`, `elementAria`, `elementId`, and so on) narrow
  the candidates first, as they do today. The remaining candidates' texts go to the model **in one
  batched call** that returns which of them match, not one call per element. `judge()` takes one
  assertion at a time, so this uses the library's lower layer, `completeValidatedJSON`, with a schema
  for a list of matching indices. Verdicts are cached by text, so a poll sends only texts it hasn't
  seen; a poll with nothing new makes no call. If more than 50 candidates remain, the step fails and asks the author to add a
  `selector` or another locator, rather than sending a whole page. When several match, the existing
  rules for multiple matches apply.
- **`waitUntil.stdio`:** the runner judges only after new output arrives and then goes quiet for 500 ms,
  and it sends the last 8 KB of each stream. A process that streams continuously gets judged in
  pauses, not on every chunk. A wait makes at most 20 calls; after that it fails with the last reason,
  instead of spending until the deadline.

**Considered and rejected for the first step:**

- *Embedding similarity against a reference answer.* Cheap, offline, and repeatable, but it can't
  reliably fail a negated answer. See [Embeddings and negation](#embeddings-and-negation). It might
  still earn a place as a cheap pre-filter for `elementText` candidates.
- *A model bundled in the package.* Hundreds of megabytes on every install for a feature most users
  won't use. The library's `llama-cpp` provider gets the same result on demand: it installs its native
  binding and downloads weights only on first use, into Doc Detective's cache directory. See
  [Implementation shape](#implementation-shape-if-built).
- *Our own provider clients.* Three HTTP clients, structured output per provider, retries, and pricing
  would duplicate the library manni, docevals, and dockg already share. A provider fix should land
  once.

**Where it runs.** In the runner process. A hosted provider is an HTTPS call, and the text leaves the
machine for the provider the user chose. `llama-cpp` runs on the machine, so teams that can't send text
out use it or a local OpenAI-compatible server. Nothing runs on a Doc Detective server.

**Cost.** A statement plus a few paragraphs of output is roughly 500–1,500 input tokens and under 100
output tokens. A batched `elementText` call with 20 short candidates is similar. On a small, fast hosted
model each call costs a fraction of a cent; `llama-cpp` costs nothing but time. A suite with 50 semantic
fields at `samples: 3` is about 150 calls per run, more if waits poll. The library's price table turns
usage into dollars, so results report cost per step and per run. `semanticMatch.budget` caps a
run using the library's budgets. `claude-cli` reports no usage, so its cost shows as unknown and a
budget can't gate it.

**No usable provider.** Under `auto`, there almost always is one, because detection ends at the local
model. The first local run downloads the runtime and weights, with a one-time notice, the same way Doc
Detective installs browsers and drivers just in time. Nothing is usable when the local install is
refused (`INFERENCE_NO_AUTO_INSTALL`), fails, or the machine is offline without cached weights. Then:

- An **output check** or `response.means` entry is `SKIPPED` with the reason. The step's other checks,
  such as the exit code, still run, and the existing roll-up (FAIL > WARNING > all-SKIPPED > PASS)
  reports the step as `PASS` if they pass.
- A **locator or wait** can't be skipped on its own: without it, the step can't find its element or
  know the process is ready, and every later step would fail for the wrong reason. So a test that uses
  `means` in an `elementText` or `waitUntil` is `SKIPPED` before it starts, by a preflight, with the
  reason.

A contributor without a key still gets real verdicts from the local model. A CI job that can't
download weights gets a green run that still checks everything else.

### Embeddings and negation

Could an embedding model alone do the job, so no LLM is needed? The research (December 2026) says no,
for a pass/fail gate:

- **Off-the-shelf embedders barely see negation.** On NevIR, which ranks two documents that differ
  only by negation, no bi-encoder scored above 12% paired accuracy, most 5–10%
  ([Weller et al., EACL 2024](https://aclanthology.org/2024.eacl-long.139)). A 2025 reproduction found
  only cross-encoders and LLM rerankers did reasonably ([arXiv 2502.13506](https://arxiv.org/abs/2502.13506)).
  Across 60+ encoders, negated pairs often scored *more* similar than synonym swaps; models trained
  mostly on retrieval data, like the popular `all-*` family, were the most negation-blind
  ([Heros](https://arxiv.org/abs/2306.05083)).
- **Fixes help, but not enough.** A training-free adapter that reweights embedding dimensions raised
  simple-negation accuracy from about 77% to 82% on general embedders, and complex negation from about
  59% to 75%, but only after fitting on 200–1,000 labeled triples
  ([arXiv 2504.00584](https://arxiv.org/abs/2504.00584)). Fine-tuning MPNet on 248K negation triples
  raised NevIR from 8% to 41% and lowered its general MTEB score
  ([arXiv 2507.12782](https://arxiv.org/abs/2507.12782)). Wrong one time in four is too often to fail
  a build on.
- **Negation is the visible symptom.** Similarity measures relatedness, and the check needs
  entailment: does this text satisfy that statement? "The capital is Lyon" is close to "The capital is
  Paris" for the same reason a negation is. A cosine threshold also means something different for
  each statement, so no single threshold holds across a suite.

**The middle option: a local NLI model.** What makes an encoder negation-sensitive is natural-language
inference training, which treats contradictions as hard negatives (Heros). An NLI cross-encoder reads
the statement and the text together and labels them *entailment*, *neutral*, or *contradiction*,
which is the verdict this feature needs, including a negated answer as a contradiction. It's local,
small (`Xenova/nli-deberta-v3-xsmall` is about 90 MB quantized), runs in `@huggingface/transformers`,
which manni already uses for embeddings, and gives the same answer every time with no sampling.
Limits: about 512 tokens, so long output must be split into sentences and judged per sentence;
weaker on negation than an LLM (cross-encoders top out around 35–50% on NevIR); and English-only
for the small models. It isn't in `@hawkeyexl/inference`, so it would be a new provider there or a
separate path here.

Where that leaves it: embeddings stay a possible `elementText` pre-filter, never the verdict. An NLI
model is worth putting through the same labeled set as the LLM judge. If it scores close, it could
replace `llama-cpp` as the keyless fallback, being smaller, faster, and deterministic.

## Repeatability

The model can give different verdicts for the same text across runs. Temperature 0 narrows this but
doesn't remove it. Two controls:

- **`samples`.** The ensemble size. The library's consensus puts each result in a confidence zone. A
  confident pass is `PASS`, a confident fail is `FAIL`, and its `human-review` zone (a split, low
  confidence, or an errored run) is `WARNING`, which existing routing and the CI gate already treat as
  not-a-failure. For a locator, a candidate counts as a match on a majority, and the step reports
  `WARNING` if the match it used was split.
- **Recorded model.** Each result records the provider, the model id, and every sample's verdict and
  reason. When a verdict changes between runs, the report shows whether the output changed or the model
  did.

The library's cache is keyed by content, so the same statement, text, and model replay without a call.
Generated output rarely repeats across runs, so the main win is inside one step, across `elementText`
and `waitUntil` polls. Deterministic text, like a file under `checkFile`, also replays across runs. The
cache lives in Doc Detective's cache directory, under `inference/verdicts`.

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
    "semanticMatch": { "provider": "anthropic", "model": "<model id>", "calls": 3, "inputTokens": 2841, "outputTokens": 162, "costUsd": 0.004 }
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
`findStrategies.ts`. The semantic form adds one async module over `@hawkeyexl/inference` with three
entry points: judge one text (`judge()`), judge a batch of candidates (`completeValidatedJSON`), and
watch a stream with the quiet-period rule. A `stringOrMeaning` schema definition replaces the plain
string type on each field above, and `response.means` is new on `httpRequest`. The synchronous string
matchers stay as they are. The `elementText` filter is the largest change, because it's synchronous per
candidate today and becomes a batched async step.

`providers` and `semanticMatch` join `config_v3` like any other key, schema first, with `providers`
validated to manni's shape. The provider resolver reads `config.providers`, then a `manni.config.yaml`
if present, then falls back to `auto`, and builds the library's `ProviderSpec` from the winner.

The library is a plain dependency: ESM, Node 24 or later (Doc Detective already requires 24), and three
runtime dependencies (`@anthropic-ai/sdk`, `ajv`, `cross-spawn`), with `ajv` already ours. Load it
lazily, only when a spec uses `means`.

**Everything it stores goes in Doc Detective's cache directory** (`getCacheDir()`, which honors
`cacheDir`, `--cache-dir`, and `DOC_DETECTIVE_CACHE_DIR`), never in the library's default
`~/.hawkeyexl-inference`:

| What | Where | How |
|---|---|---|
| Local runtime (`node-llama-cpp`) | `<cacheDir>/inference/runtime` | `INFERENCE_RUNTIME_DIR`, set by Doc Detective unless the user already set it |
| Model weights | `<cacheDir>/inference/models` | `llama-cpp.modelsDir` in the provider spec, unless `providers` names one |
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
- **Locator cost and latency.** A chat reply streams in, so `elementText` polls while it grows. The
  per-step cache and quiet-period rule bound the calls, but a slow model can still push a step past its
  timeout. Measure this on a real chat UI before committing.
- **Lenient models.** LLM judges lean toward "pass". False passes are worse than no test, because the
  doc carries a `last-verified` date it didn't earn.
- **The local fallback.** It solves fork PRs and keyless contributors, but a small local model is a
  weaker judge than a hosted one, and its first run downloads weights on every fresh CI runner unless
  the job caches them. If local verdicts disagree with hosted ones on the labeled set, `auto` falling
  back to local would make results depend on which secrets a job has.
- **A pre-1.0 dependency.** The library is at 0.5.0. Its contract is narrow and owned by the same
  maintainer, but pin it, and route any change Doc Detective needs, such as batched candidates,
  through its ADR process.
- **Output that argues back.** The text under test comes from an LLM product and can contain
  instructions. Fencing and structured output reduce the risk, but the matcher is an LLM reading
  untrusted text. In a batched `elementText` call, one candidate's text could try to vouch for another.

## Recommended path

1. **Step 0, no product code.** Publish a recipe page: matching LLM output with `runShell` and the
   user's own model CLI, with a working example spec. Link it from #966 and watch for use. It covers
   command output only, so also ask whether people need the browser and API cases.
2. **Step 1, only if step 0 earns it.** The `{ "means": ... }` form on `runShell.stdio`, `elementText`,
   and `httpRequest.response.means`: one field per kind of check, so the hard cases are proved early.
   Built on `@hawkeyexl/inference`, with an ADR, unit tests on its `MockProvider`, fixtures that cover
   pass, fail, split, no-provider skip, and the candidate cap (against an OpenAI-compatible stub on the
   fixture test server, so CI needs no key or weights), and a docs page in the Diego journey.
3. **Step 2.** Extend to the remaining output fields and to both `waitUntil` forms.
4. **Close #966** if step 0 gets no takers after a release cycle.
