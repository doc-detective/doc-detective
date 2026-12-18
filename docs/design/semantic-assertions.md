# Design: semantic matching for nondeterministic output

Status: **Exploration only.** Planned for [#966](https://github.com/doc-detective/doc-detective/issues/966),
a Phase 5 bet in [v5-rollout.md](v5-rollout.md#phase-5-bets) that depends on demand. This doc shows what
the feature would look like so we can decide whether to build it. Closing #966 after reading it is a
valid outcome. No product code, ADR, or fixtures ship with it.

## Problem

Docs for LLM products show a command or request and its output. The output changes on every run, so
today's checks can't hold it:

- Expected-text fields like `runShell.stdio` match a substring, or a regex when the value is wrapped in
  `/.../`. "The model explains what a vector database is" has no regex.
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

The same form works in each output field:

| Action | Field | Today |
|---|---|---|
| `runShell` | `stdio` | substring or `/regex/` |
| `runCode` | `stdio` | substring or `/regex/` |
| `runBrowserScript` | `output` | substring or `/regex/` |
| `checkFile` | `content` | substring or `/regex/` |

Inline in Markdown, next to the documented output:

```markdown
<!-- step {"runShell": {"command": "acme-ai ask \"What is a vector database?\"", "stdio": {"means": "Explains that a vector database stores embeddings and finds similar items."}}} -->
```

The object takes:

| Key | Required | Meaning |
|---|---|---|
| `means` | yes | What must be true of the output, in plain language. |
| `samples` | no, default `1` | How many times to ask the model. See [Repeatability](#repeatability). |

Plain strings and `/regex/` keep working exactly as they do now. An existing spec changes behavior
only if someone rewrites a field into the object form.

### Fields left out, on purpose

- **Locator fields** such as `find.elementText`, window `title`, and `url`. These pick one element or
  window out of many, inside a polling loop. A semantic match there means a model call per candidate per
  poll: slow, costly, and a flaky way to find a button. Output fields check one value, once per step.
- **`httpRequest` response bodies.** A body is arbitrary JSON, so `{ "means": "..." }` inside it is
  indistinguishable from an expected literal object with a `means` key. Supporting bodies needs a
  different marker. Left as an open question.
- **`waitUntil.stdio`** on background processes. It polls on every chunk of output.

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

**Method.** An LLM-as-judge call. After the step runs, the runner sends the `means` statement and the
captured output to the configured model with a fixed prompt, and asks for structured output:
`{ "verdict": "pass" | "fail", "reason": "..." }`. The output is fenced as data, and the prompt tells
the model to judge it, not follow it. Temperature is 0. For `runShell` and `runCode`, stdout and stderr
are judged separately, like today's substring match, and either can satisfy it.

**Considered and rejected for the first step:**

- *Embedding similarity against a reference answer.* Cheap, offline, and repeatable, but it scores
  "Paris is the capital of France" and "Paris is not the capital of France" as near-identical. It can't
  check a statement, only topical closeness.
- *A bundled local model.* Hundreds of megabytes on every install for a feature most users won't use.
  The `openaiCompatible` provider lets anyone who wants local matching point at their own Ollama.

**Where it runs.** In the runner process, as an HTTPS call made after the step's action finishes.
Nothing runs on a Doc Detective server. The output leaves the machine for the provider the user chose.
Teams that can't allow that use a local endpoint.

**Cost.** One call per sample. A statement plus a few paragraphs of output is roughly 500–1,500 input
tokens and under 100 output tokens. On a small, fast model that's a fraction of a cent per match. A
suite with 50 semantic fields at `samples: 3` is 150 calls per run. The user's key pays, so the result
reports token totals per step and per run.

**No key, no match.** With no provider configured or no key in the environment, the semantic
assertion is `SKIPPED` with the reason. The step's other checks, such as the exit code, still run. The
existing roll-up (FAIL > WARNING > all-SKIPPED > PASS) then reports the step as `PASS` if those pass. A
contributor running the suite without a key gets a green run that still checks everything it can.

## Repeatability

The model can give different verdicts for the same text across runs. Temperature 0 narrows this but
doesn't remove it. Two controls:

- **`samples`.** Ask N times. All pass: `PASS`. All fail: `FAIL`. A split: `WARNING`, which existing
  routing and the CI gate already treat as not-a-failure. A model that can't make up its mind is a
  signal about the statement or the output, not a broken doc.
- **Recorded model.** Each result records the provider, the model id, and every sample's verdict and
  reason. When a verdict changes between runs, the report shows whether the output changed or the model
  did.

Not planned: caching verdicts. The output under test changes every run, so a cache would rarely hit.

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
    "semanticMatch": { "provider": "anthropic", "model": "<model id>", "verdicts": ["pass", "pass", "pass"], "inputTokens": 2841, "outputTokens": 162 }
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

A split is the same block under `WARNING`, with "agreed 2 of 3 times" and the dissenting reason.

## Implementation shape, if built

Matching is spread across helpers today: `matchesExpectedOutput` in `src/core/utils.ts`, the `stdio`
check in `runShell.ts`, and others. The semantic form adds one async helper that the four output
fields call when their value is an object, plus a `stringOrMeaning` schema definition those fields
`$ref`. The synchronous string matchers stay as they are.

## What would make or break it

**Makes it:**

- **Demand we can see.** #966 depends on it, and today there's none on record. The trigger to build is
  users of LLM products asking for it, or a design partner whose docs would use it in CI.
- **Verdicts people trust.** Before shipping, run the matcher on a labeled set of real outputs, both
  good and bad. It needs near-total agreement with a human, and the same verdict on repeat runs of the
  same text. If it can't hit that, a red step teaches users to ignore red, against the rollout's "red
  has to be useful" principle.
- **It fits where authors already look.** Putting meaning next to the command, in the field they'd
  already fill, is the reason to build this instead of telling people to script it.

**Breaks it:**

- **The workaround is good enough.** Anyone can do this today without us: a `runShell` step that pipes
  the output into an LLM CLI or a short script, then asserts the exit code. If the first users are
  happy with a documented recipe, the feature isn't worth a schema change across four actions, a config
  block, provider clients, and the support burden.
- **Lenient models.** LLM judges lean toward "pass". False passes are worse than no test, because the
  doc carries a `last-verified` date it didn't earn.
- **Keys in CI.** Every team that wants it needs a provider key as a CI secret, and fork PRs won't have
  it. That turns into `SKIPPED` on exactly the PRs that change docs.
- **Output that argues back.** The text under test comes from an LLM product and can contain
  instructions. Fencing and structured output reduce the risk, but the matcher is an LLM reading
  untrusted text.

## Recommended path

1. **Step 0, no product code.** Publish a recipe page: matching LLM output with `runShell` and the
   user's own model CLI, with a working example spec. Link it from #966 and watch for use.
2. **Step 1, only if step 0 earns it.** The `{ "means": ... }` form on `runShell.stdio` first, with one
   provider and `openaiCompatible`, an ADR, fixtures that cover pass, fail, split, and no-key skip
   (against a stub endpoint, so CI needs no key), and a docs page in the Diego journey. Extend to
   `runCode`, `runBrowserScript`, and `checkFile` once it holds.
3. **Close #966** if step 0 gets no takers after a release cycle.
