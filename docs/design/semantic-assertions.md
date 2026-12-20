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
literal text or a `/regex/`. With this, it can also be an object with a `semanticMatch` statement:

```json
{
  "runShell": {
    "command": "acme-ai ask \"What is a vector database?\"",
    "stdio": { "semanticMatch": "Explains that a vector database stores embeddings and finds similar items." }
  }
}
```

The object takes one key:

| Key | Required | Meaning |
|---|---|---|
| `semanticMatch` | yes | What must be true of the text, in plain language. One claim per statement works best. |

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
| `httpRequest.response.semanticMatch` | new sibling of `body` | none |

**Output checks** run once, after the action, on one value. They're the simple case.

**`elementText`** picks matching elements out of many, inside a polling loop. That's also how a chat
UI gets tested: locate the newest reply bubble by `selector`, and its `elementText` must match the
answer's meaning. If no candidate matches before the timeout, the step fails, so a locator doubles as
an assertion.

```json
{
  "find": {
    "selector": ".chat-message.assistant:last-child",
    "elementText": { "semanticMatch": "Explains that a vector database stores embeddings and finds similar items." },
    "timeout": 30000
  }
}
```

**`waitUntil.stdio`** waits for a background process's output to mean something, for example a dev
server that prints a model-generated greeting when it's ready.

**`httpRequest`** can't take the object inside `body`, because a body is arbitrary JSON:
`{ "semanticMatch": "..." }` there is indistinguishable from an expected literal object with a
`semanticMatch` key. So it goes in a sibling field, `response.semanticMatch`. There's precedent:
`response.required` is already a sibling of `body` that checks the body by field path. A string checks
the whole body. An object maps field paths, in the same dot and bracket notation as
`response.required`, to statements:

```json
{
  "httpRequest": {
    "url": "https://api.acme.ai/v1/ask",
    "method": "post",
    "request": { "body": { "question": "What is a vector database?" } },
    "response": {
      "body": { "status": "ok" },
      "required": ["answer", "sources[0].url"],
      "semanticMatch": {
        "answer": "Explains that a vector database stores embeddings and finds similar items.",
        "sources[0].title": "Names a page about vector search."
      }
    }
  }
}
```

Deterministic `body` and `required` checks run alongside it, so the structure stays exact and only the
generated prose is checked. A path that doesn't exist in the response fails its entry, like `required`.

Out of scope for now: window `title` and `url` selectors. The `elementText` mechanism would cover them
if anyone asks.

### Considered: a marker inside the string

Mirroring `/regex/` with a sigil, such as `~Explains that...~`, needs no schema type change and reads
well inline. It was rejected because any existing literal value that starts and ends with the sigil
would silently change meaning. A string also has no room for options later. The object form is
unambiguous, and the schema validates it.

### Model config

Nothing is required. With no config, the library's built-in `llama-cpp` provider decides every match
in process. It uses Nemotron 3.5 Decision 8B, a model trained to answer decisions. It needs no key, no
server, and no network after the first download. Ollama or another runner is never involved unless a team points at
one. This default depends on library changes listed in
[Required work in `@hawkeyexl/inference`](#required-work-in-hawkeyexlinference).

A team that wants a different decision model adds a connection under `integrations`, next to `openApi`,
`docDetectiveApi`, and `heretto`. It's an array of named entries, like `heretto`:

```json
{
  "integrations": {
    "inference": [
      {
        "name": "decision-server",
        "provider": "decision",
        "baseUrl": "http://gpu-box:8080",
        "models": { "decision": "nemotron-3.5-decision" }
      },
      {
        "name": "openai",
        "provider": "openai",
        "apiKeyFile": "./secrets/openai.key",
        "models": { "text": "<text model id>" }
      }
    ]
  }
}
```

| Key | Required | Meaning |
|---|---|---|
| `name` | yes | Identifies the entry in logs and results. |
| `provider` | yes | An [`@hawkeyexl/inference`](https://github.com/hawkeyexl/inference) provider: `llama-cpp`, `decision`, `jev`, `openai`, `anthropic`, `claude-cli`. |
| `baseUrl` | no | The server to call, for providers that call one. |
| `apiKey`, `apiKeyFile` | no | The credential, as for `docDetectiveApi`. `apiKeyFile` keeps it out of config files and the environment. |
| `models` | no | The model to use for each kind of work. An entry without it is a connection nothing uses yet. |

A model value is whatever the provider accepts. For `llama-cpp` that's a curated alias such as
`nemotron-3.5-decision-8b` or a Hugging Face file as `hf:<user>/<repo>/<file>.gguf`. It can also be a
path to a local `.gguf`, resolved against the config file's folder like other paths. For a server provider it's the
server's model name. Doc Detective passes it through, and the library downloads `hf:` files into the
models directory. Only GGUF files work: a Hugging Face repo of `safetensors` weights has to be converted
first.

An entry describes one connection. Its `models` names one model per kind, because a provider such as
OpenAI serves text, image, and speech models over the same key. A feature asks for a kind, not an
entry: semantic matching uses the first entry with `models.decision`, and with none it uses the
built-in default. The schema only allows kinds a feature reads, so for now `models` takes `decision`
alone; `text`, `image`, `speech`, and `embedding` join when a feature needs them.

A `models.decision` entry must be a real decision model, whatever the provider. Doc Detective asks the
library whether the model is one, not whether the provider can call `decide()`. `llama-cpp`, for
example, also answers decisions from a general-purpose LLM's letter probabilities, and OpenAI offers
only general-purpose models. Those are full-size LLMs behind a decision interface, so a `models.decision`
that names one is a config error that names the entry. It's an error rather than a silent fallback,
because the user asked for that model.

Never used for semantic matching, on purpose:

- **Generating LLMs**, even though the library can judge with them. They aren't repeatable without
  sampling, can cost money per check, and read untrusted text with a model that follows instructions.
- **Embedding models.** See [Embeddings and negation](#embeddings-and-negation).

The confidence threshold is a constant, set from the labeled set before shipping.
A per-field override can come later if real use needs one.

Doc Detective doesn't read `manni.config.yaml` or manni's `providers:` block. Sharing it would tie Doc
Detective to another tool's selector, which usually names a generating model. A manni user configures
the provider in both tools.

## How a match is judged

**Method: a decision, not generated text.** NLI (natural-language inference) is the task this
feature is. Given a text (the *premise*) and a statement (the *hypothesis*), say whether the text
*entails* the statement, *contradicts* it, or is *neutral*. A decision model reads both together and
returns a probability for each option. It doesn't write anything. So there's no output to parse, no
reasoning to sample, and nothing for the text under test to talk its way into.

Doc Detective asks through the library's decision contract, `decide()`, the same call every decision
provider answers. The text is the request's `state`, and each `semanticMatch` statement is one
question with three options:

| Option | Means | Verdict |
|---|---|---|
| `entails` | The text says this. | `PASS` |
| `contradicts` | The text says the opposite. | `FAIL` |
| `neutral` | The text doesn't say this either way. | `FAIL` |

`neutral` fails because a doc's claim the output never makes is a broken doc, the same as a wrong one.
The two fail options stay separate so the message can tell "says the opposite" from "doesn't
mention it".

The winning option must reach the confidence threshold (a constant, provisionally `0.8`, to be set
from the labeled set). Below it, the result is `WARNING`, which existing routing and the CI gate already treat as
not-a-failure. The model can't tell, and a person should look.

**Why a decision model:**

- *Embedding similarity* can't fail a negated answer, and it measures relatedness, not whether a
  statement holds. See [Embeddings and negation](#embeddings-and-negation).
- *A full-size LLM judge* costs money or a multi-gigabyte local model. It needs sampling to be
  repeatable, and follows instructions it finds in the text under test.
- *A decision model* is the shape of the question: deterministic, keyless when local, and it can only
  pick among fixed options. Nemotron 3.5 Decision 8B is trained for exactly this. It reads in both
  directions like an NLI cross-encoder, and runs in the library's own `llama-cpp` worker. Training on
  entailment is also what makes a model notice negation ([Heros](https://arxiv.org/abs/2306.05083)),
  the case embeddings miss.
- *A small NLI cross-encoder* is about 30 times smaller and runs in the same `llama-cpp` runtime.
  Tested on 2026-12-20, [`tasksource/ModernBERT-base-nli`](https://huggingface.co/tasksource/ModernBERT-base-nli)
  (Apache-2.0, three labels, 2,048-token context) converts to a 160 MB `q8_0` GGUF. The conversion
  uses the llama.cpp that node-llama-cpp 3.22.4 bundles. Through node-llama-cpp, its probabilities
  matched PyTorch within 0.0005 at `f16` and 0.02 at `q8_0`. It took about 15 ms a pair on CPU,
  identical across runs. Reading
  all three labels uses node-llama-cpp internals today, because the public ranking API returns only
  the first. On eight hand-written pairs it caught a negation, a wrong entity, and a refusal. But it gave
  install instructions only 0.44 `entails` against "tells the user how to install the CLI." The library
  won't read those internals, so NLI classifiers are out for now (see
  [Required work](#required-work-in-hawkeyexlinference)).

  A wider screen on the same day ran seven current NLI models through PyTorch and through node-llama-cpp
  at `q8_0`. They ran on 200 ANLI round-3 test pairs (adversarial, so scores run low) and 24 hand-written pairs
  shaped like LLM product output. At a 0.8 `entails` threshold:

  | Model (Apache-2.0 unless noted) | GGUF size | CPU ms/pair | ANLI accuracy | ANLI false passes | Hand-set false passes |
  |---|---|---|---|---|---|
  | Nemotron 3.5 Decision 8B (OpenMDW-1.1), via `decide()`, for comparison | 5.2 GB | 1,710 (60 on an RTX 4090) | 82% | 6% | 0 of 13 |
  | [`dleemiller/finecat-nli-v2-l`](https://huggingface.co/dleemiller/finecat-nli-v2-l) | 423 MB | 75 | 72% | 7% | 0 of 13 |
  | `tasksource/ModernBERT-large-nli` | 423 MB | 76 | 68% | 6% | 0 of 13 |
  | `dleemiller/finecat-nli-v2-m` | 161 MB | 28 | 66% | 10% | 0 of 13 |
  | `dleemiller/finecat-nli-v2-s` | 75 MB | 14 | 66% | 10% | 0 of 13 |
  | `tasksource/ModernBERT-base-nli` | 161 MB | 30 | 63% | 13% | 0 of 13 |
  | `dleemiller/ModernCE-large-nli` (MIT) | 423 MB | 75 | 65% | 9% | 1 of 13 |
  | `MoritzLaurer/ModernBERT-large-zeroshot-v2.0` | 423 MB | 77 | 70% | 13% | 0 of 13 |

  Nemotron is the most accurate by a wide margin. At 0.8 it misses 41% of ANLI's true entailments,
  where the small models miss 60–80%. But on a CPU, where most CI runs, it's about 23 times slower
  than finecat-nli-v2-l. An `elementText` poll with 50 candidates would take over a minute. With
  the small models out, the default is Nemotron. CPU latency is then the main risk for `elementText`
  and `waitUntil`: the candidate cap, or Nemotron only for output checks, has to come from measured
  runs. For the small models, the GGUF's verdicts matched
  PyTorch's within a point. The finecat v2 models read 8K
  tokens; the screen capped input at 2,048. Three kinds of model didn't run in `llama-cpp`:

  - DeBERTa models. The bundled converter has no DeBERTa support, which rules out FactCG and
    MiniCheck-DeBERTa.
  - T5-based checkers such as Vectara HHEM.
  - mmBERT-based models such as `Horizon-Labs/hallucination-guard-base` and `SupersonicLabs/Julia-1`.
    node-llama-cpp 3.22.4's llama.cpp rejects the mmBERT tokenizer, even in ggml-org's own Julia-1
    GGUF. Julia-1 also judged poorly in its own runtime, passing a negation and a wrong entity.

**Long text.** The library reports each model's input limit through `stateLimit()`; Nemotron reads far
more than a sentence pair. Text over the limit is split into overlapping windows of whole sentences,
and each window is checked against the statement. The statement passes if any window entails it, and
fails as `contradicts` if any window contradicts it with confidence over the threshold. A statement
whose evidence spans two distant sentences can come out `neutral`; the docs should advise one claim
per statement.

How each kind of field asks:

- **Output checks and `response.semanticMatch`:** one `decide()` request after the action finishes,
  with one question per statement. For `stdio`, stdout and stderr are separate premises, like today's
  substring match, and either can satisfy it. For `response.semanticMatch`, every path's value goes in
  one request.
- **`elementText`:** the step's other locators (`selector`, `elementAria`, `elementId`, and so on)
  narrow the candidates first, as they do today. Each remaining candidate is a premise, all in one
  request. Verdicts are cached by text, so a poll sends only texts it hasn't seen; a poll with nothing
  new does nothing. Over a cap on candidates (provisionally 50, to be set from measured latency), the
  step fails and asks for a narrower `selector`. When several match, the existing rules for multiple
  matches apply.
- **`waitUntil.stdio`:** checked when new output arrives and then goes quiet for 500 ms, on the last
  few windows of each stream. The deadline bounds it; whether it also needs a call cap depends on
  measured latency.

**Where it runs.** In the runner process, in the library's `llama-cpp` worker. The default never sends
text off the machine. A configured `decision` server gets it at its `baseUrl`, and `jev` sends it to
TypeSafe. Nothing runs on a Doc Detective server.

**Cost.** Free by default, but not small. It's a one-time 5.2 GB download and several gigabytes of
memory while it runs. It also has an 8B model's latency per request on a CPU. That latency is to be measured before
the caps above are set.
A `decision` server is free but needs someone to run it. `jev` is billed by TypeSafe per its own
pricing.

**No usable provider.** The default is usable once downloaded, so this is rare. The causes are a refused
or failed first download, an offline machine without the cached model, and a machine without the
memory to load it. A configured `decision` server or `jev` that can't be reached is another. Then:

- An **output check** or `response.semanticMatch` entry is `SKIPPED` with the reason. The step's other
  checks, such as the exit code, still run. The existing roll-up (FAIL > WARNING > all-SKIPPED >
  PASS) reports the step as `PASS` if they pass.
- A **locator or wait** can't be skipped on its own. Without it, the step can't find its element or
  know the process is ready, and every later step would fail for the wrong reason. So a test that uses
  `semanticMatch` in an `elementText` or `waitUntil` is `SKIPPED` before it starts, by a preflight,
  with the reason.

Fork PRs and contributors without keys get the same verdicts as everyone else, because the default
needs no key.

### Embeddings and negation

Could an embedding model alone do the job? The research (December 2026) says no, for a pass/fail
gate, which is what led to a decision model:

- **Off-the-shelf embedders barely see negation.** On NevIR, which ranks two documents that differ
  only by negation, no bi-encoder scored above 12% paired accuracy. Most scored 5–10%
  ([Weller et al., EACL 2024](https://aclanthology.org/2024.eacl-long.139)). A 2025 reproduction found
  only cross-encoders and LLM rerankers did reasonably ([arXiv 2502.13506](https://arxiv.org/abs/2502.13506)).
  Across 60+ encoders, negated pairs often scored *more* similar than synonym swaps. Models trained
  mostly on retrieval data, like the popular `all-*` family, were the most negation-blind, and
  NLI-trained ones the most sensitive ([Heros](https://arxiv.org/abs/2306.05083)).
- **Fixes help, but not enough.** A training-free adapter that reweights embedding dimensions raised
  complex-negation accuracy from about 59% to 75%. That was after fitting on 200–1,000 labeled triples
  ([arXiv 2504.00584](https://arxiv.org/abs/2504.00584)). Fine-tuning MPNet on 248K negation triples
  raised NevIR from 8% to 41% and lowered its general MTEB score
  ([arXiv 2507.12782](https://arxiv.org/abs/2507.12782)). Wrong one time in four is too often to fail
  a build on.
- **Negation is the visible symptom.** Similarity measures relatedness, and the check needs
  entailment. "The capital is Lyon" is close to "The capital is Paris" for the same reason a negation
  is. A cosine threshold also means something different for each statement.

Decision models aren't perfect on negation either. Small ones are weaker on it than large ones.
The cross-encoders in NevIR topped out around 35–50% on that ranking task, which is harder than a
single-pair verdict. The labeled set must include negated and wrong-entity answers. If the default
misses them, the next step is a larger decision model, not an LLM judge.

## Repeatability

- **Decision models** score the input in one forward pass with no sampling. So the same text and
  statement give the same probabilities every run, up to floating-point noise across hardware. No
  repeated samples needed. A verdict that changes between runs means the output changed.
- **Recorded model.** Each result records the provider, the model id, the winning option, and its
  probabilities. A changed verdict then shows whether the output or the model moved.

The library's cache is keyed by content, so the same statement, text, and model replay without
recomputing. Generated output rarely repeats across runs, so the main win is inside one step, across
`elementText` and `waitUntil` polls. The cache lives in Doc Detective's cache directory, under
`inference/verdicts`.

## What results look like

The match reports through the existing assertion records
([assertion_v3](../../src/common/src/schemas/src_schemas/assertion_v3.schema.json)), next to the step's
implicit checks. So reporters, annotations, and the CI gate need no new handling. The record gains an
optional `reason`.

A pass:

```json
{
  "runShell": {
    "command": "acme-ai ask \"What is a vector database?\"",
    "stdio": { "semanticMatch": "Explains that a vector database stores embeddings and finds similar items." }
  },
  "result": "PASS",
  "outputs": {
    "exitCode": 0,
    "stdio": { "stdout": "A vector database stores embeddings...", "stderr": "" },
    "semanticMatch": { "integration": "built-in", "provider": "llama-cpp", "model": "nemotron-3.5-decision-8b", "durationMs": 640 }
  },
  "assertions": [
    { "statement": "$$outputs.exitCode oneOf [0]", "source": "implicit", "result": "PASS" },
    {
      "statement": "stdio semantically matches \"Explains that a vector database stores embeddings and finds similar items.\"",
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

A contradiction reads "Verdict: contradicts, 0.94: the output says the opposite."

A locator fail names what it checked:

```text
FAIL  docs/chat.md › Ask in the chat window › step 3 (find)
  No element matching ".chat-message.assistant:last-child" semantically matches, after 30000 ms.
  Expected meaning: Explains that a vector database stores embeddings and finds similar items.
  Checked 3 texts as the reply streamed in. Last verdict: neutral, 0.88.
```

A verdict under the threshold is the same block under `WARNING`, with the probabilities.

## Implementation shape, if built

Matching is spread across helpers today: `matchesExpectedOutput` in `src/core/utils.ts`, the `stdio`
check in `runShell.ts`, `waitForStdio` in `utils.ts`, and the `elementText` filters in
`findStrategies.ts`. The semantic form adds one async module over `@hawkeyexl/inference`'s `decide()`.
It has two entry points. One checks a set of premises against statements, and one watches a stream with the
quiet-period rule. A `stringOrSemanticMatch` schema definition replaces the plain string type on each
field above, and `response.semanticMatch` is new on `httpRequest`. The synchronous string matchers stay
as they are. The `elementText` filter is the largest change, because it's synchronous per candidate
today and becomes a batched async step.

`integrations.inference` joins `config_v3` schema first, as an array of named entries like
`heretto`; it's the only new config key. `apiKeyFile` joins the credential files that
`src/utils.ts` reads into `apiKey` and that `src/core/files.ts` resolves against the config file's
folder. The resolver takes the first entry with `models.decision`. It asks the library whether that model
is a real decision model (a config error if not), and builds the library's `ProviderSpec`. With no
such entry, it builds the spec for the built-in default.

The library is a plain dependency: ESM, Node 24 or later (Doc Detective already requires 24), and three
runtime dependencies (`@anthropic-ai/sdk`, `ajv`, `cross-spawn`), with `ajv` already ours. Its
`llama-cpp` provider installs `node-llama-cpp` on first use. Load the library lazily, only when a spec
uses `semanticMatch`.

**Everything it stores goes in Doc Detective's cache directory** (`getCacheDir()`, which honors
`cacheDir`, `--cache-dir`, and `DOC_DETECTIVE_CACHE_DIR`), never in the library's default
`~/.hawkeyexl-inference`:

| What | Where | How |
|---|---|---|
| The `llama-cpp` runtime (`node-llama-cpp`) | `<cacheDir>/inference/runtime` | `INFERENCE_RUNTIME_DIR`, set by Doc Detective unless the user already set it |
| Model weights, including the 5.2 GB default | `<cacheDir>/inference/models` | `INFERENCE_MODELS_DIR`, set the same way |
| Verdict cache | `<cacheDir>/inference/verdicts` | the library's `JsonCache` |

So `doc-detective install` can fetch the runtime and default model ahead of a run, which also lets a CI
job cache one directory. A CI job that skips that cache downloads 5.2 GB on every run, so the docs page
must show the cache step. Cache cleanup removes them with everything else, and a user's own
`INFERENCE_MODELS_DIR` still wins. The runtime is a sibling of Doc Detective's managed npm runtime, not inside it.
The library runs its own `npm install --prefix`, and sharing that prefix would reopen the npm prune
hazard in [src/runtime/AGENTS.md](../../src/runtime/AGENTS.md). If setting an environment variable for
the runtime directory proves fragile, ask the library for a spec option instead.

## Required work in `@hawkeyexl/inference`

As of 0.7.0 the `decision` provider calls Ollama when it has no `baseUrl`. Also, nothing says whether a
`llama-cpp` provider's answers came from a decision model. [inference#19](https://github.com/hawkeyexl/inference/pull/19)
(draft, ADR 01023) fixes both, and Doc Detective's default depends on it:

- **With no `baseUrl`, the `decision` provider runs Nemotron 3.5 Decision in process,** on the
  library's own `llama-cpp` runtime. Ollama, llama-server, vLLM, and SGLang are each a `baseUrl`
  away, never a default.
- **In process it answers from decision models only.** A general-purpose model would answer from
  letter probabilities, and it's refused with an error. So Doc Detective asks for
  `{ provider: "decision" }` and can rely on every answer coming from a decision model. A
  general-purpose LLM under `models.decision` fails on the first check.

`llama-cpp`'s own `auto` selector is unchanged. NLI classifiers such as finecat-nli-v2-l aren't
supported. node-llama-cpp exposes a classifier's three outputs only through its internals, and the
library won't depend on them. If node-llama-cpp adds a public API for classifier outputs, finecat
becomes the smaller default to measure against Nemotron.

## What would make or break it

**Makes it:**

- **Demand we can see.** #966 depends on it, and today there's none on record. The trigger to build is
  users of LLM products asking for it, or a design partner whose docs would use it in CI.
- **Verdicts people trust.** Before shipping, run the decision model on a labeled set of real outputs,
  both good and bad. It needs near-total agreement with a human. If it can't hit that, a red step
  teaches users to ignore red, against the rollout's "red has to be useful" principle.
- **It fits where authors already look.** Authors put the expected meaning in the field they'd already
  fill, including the chat UI's reply and the API's answer field. That's the reason to build this
  instead of telling people to script it.

**Breaks it:**

- **Decision accuracy on real output.** LLM product output is long, hedged, formatted, and full of
  code. Nemotron might miss the bar on the labeled set, especially on negated and wrong-entity
  answers. If it does and no other decision model hits it either, close #966 rather than fall back to an LLM judge.
  This is the first thing to measure.
- **The default's weight.** 5.2 GB and several gigabytes of memory is a lot to pull in for one
  assertion. Latency on a CI runner might make `elementText` and `waitUntil` polling impractical, or
  users might balk at the download. Then the feature needs a lighter decision model before it can be a default.
- **False passes.** False passes are worse than no test, because the doc carries a `last-verified`
  date it didn't earn. `neutral` failing helps; the threshold is set from the labeled set's false-pass
  rate, not its accuracy.
- **Verdicts that depend on the provider.** If the default and a configured decision model disagree on
  the labeled set, results depend on config. Each result records which model decided, so it's visible, but
  a team should pick one and stay on it.
- **No written reason.** A decision is a label and probabilities. "neutral, 0.91" tells an author the
  claim isn't there, not why. The message shows which window came closest, so the author can see what
  the model read.
- **A pre-1.0 dependency.** The library is at 0.7.0, and the default this design needs is the
  [required work](#required-work-in-hawkeyexlinference) above. Its contract is narrow and owned by the
  same maintainer, but pin it.
- **Output that argues back.** The text under test comes from an LLM product and can contain
  instructions. A decision model follows none and can only pick among fixed options, which is a real
  advantage over an LLM judge.

## Recommended path

1. **Step 0, no product code.** Publish a recipe page: a `runShell` step that runs a short script
   calling the library's `llama-cpp` provider with `nemotron-3.5-decision-8b` through `decide()`, then
   asserts the exit code. That works on 0.7.0 today, by naming the model. Link it from #966 and watch
   for use. It covers command output only, so also ask whether people need the browser and API cases.
2. **Step 1, only if step 0 earns it.** First the
   [required library work](#required-work-in-hawkeyexlinference). Then the `{ "semanticMatch": ... }`
   form on `runShell.stdio`, `elementText`, and `httpRequest.response.semanticMatch`. That's one field per
   kind of check, so the hard cases are proved early. Before any Doc Detective code: the labeled set, run
   through the default, to set the threshold and measure latency for the candidate cap. Then an ADR,
   unit tests on the library's `MockProvider`, fixtures, and a docs page in the Diego journey. The
   fixtures cover entails, contradicts, neutral, below-threshold, and a configured `decision` server.
   They also cover a general-purpose model under `models.decision` failing as a config error,
   no-provider skip, and the candidate cap. Fixtures that load the real model need a cached models directory and enough memory.
   Gate them with `runOn` to the jobs that have both, and let the rest land as `SKIPPED`.
3. **Step 2.** Extend to the remaining output fields and to both `waitUntil` forms.
4. **Close #966** if step 0 gets no takers after a release cycle, or if no decision model passes the
   labeled set.
