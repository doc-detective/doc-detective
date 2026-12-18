# Design: semantic assertions for nondeterministic output

Status: **Exploration only.** Planned for [#966](https://github.com/doc-detective/doc-detective/issues/966),
a Phase 5 bet in [v5-rollout.md](v5-rollout.md#phase-5-bets) that depends on demand. This doc shows what
the feature would look like so we can decide whether to build it. Closing #966 after reading it is a
valid outcome. No product code, ADR, or fixtures ship with it.

## Problem

Docs for LLM products show a command or request and its output. The output changes on every run, so
today's checks can't hold it:

- `runShell.stdio` and `find` match exact text or a regex. "The model explains what a vector database
  is" has no regex.
- A loose regex (`/vector/i`) passes on wrong answers and fails on good ones that phrase it differently.

So these docs go untested, or the author tests only the exit code. The ask: check that output *means*
what the doc says, not that it matches characters.

## What the user writes

One new step, `judge`. It takes text and a plain-language claim, and passes when the text satisfies the
claim. The text usually comes from an earlier step's output.

```json
{
  "runShell": { "command": "acme-ai ask \"What is a vector database?\"" },
  "variables": { "ANSWER": "$$outputs.stdio.stdout" }
},
{
  "judge": {
    "text": "$ANSWER",
    "claim": "Explains that a vector database stores embeddings and finds similar items.",
    "samples": 3
  }
}
```

Inline in Markdown, next to the documented output:

```markdown
<!-- step {"judge": {"text": "$ANSWER", "claim": "Explains that a vector database stores embeddings and finds similar items."}} -->
```

Fields:

| Field | Required | Meaning |
|---|---|---|
| `text` | yes | The text to judge. Usually a variable from an earlier step. |
| `claim` | yes, or `reference` | What must be true of the text, in plain language. |
| `reference` | yes, or `claim` | An example answer. Passes when `text` says the same thing. Sugar for a generated claim. |
| `samples` | no, default `1` | How many times to ask the judge. See [Repeatability](#repeatability). |

The judge model is set once in config, not per step:

```json
{
  "judge": { "provider": "anthropic", "model": "<model id>" }
}
```

`provider` is one of `anthropic`, `openai`, or `openaiCompatible` (with a `baseUrl`, which covers
Ollama and other local servers). The API key comes only from the provider's usual environment
variable, never from config, so it stays out of spec files and results.

## How a check is judged

**Method.** An LLM-as-judge call. The runner sends the claim and the text to the configured model with a
fixed prompt, and asks for structured output: `{ "verdict": "pass" | "fail", "reason": "..." }`. The
text is fenced as data, and the prompt tells the model to judge it, not follow it. Temperature is 0.

**Considered and rejected for the first step:**

- *Embedding similarity against a reference.* Cheap, offline, and repeatable, but it scores "Paris is
  the capital of France" and "Paris is not the capital of France" as near-identical. It can't check a
  claim, only topical closeness.
- *A bundled local model.* Hundreds of megabytes on every install for a feature most users won't use.
  The `openaiCompatible` provider lets anyone who wants local judging point at their own Ollama.

**Where it runs.** In the runner process, as an HTTPS call from the step, like `httpRequest`. Nothing
runs on a Doc Detective server. The judged text leaves the machine for the provider the user chose. Teams
that can't allow that use a local endpoint.

**Cost.** One call per sample. A claim plus a few paragraphs of output is roughly 500–1,500 input tokens
and under 100 output tokens. On a small, fast model that's a fraction of a cent per check. A suite with
50 judged steps at `samples: 3` is 150 calls per run. The user's key pays, so the result reports the
token totals per step and per run.

**No key, no judge.** With no provider configured or no key in the environment, every `judge` step is
`SKIPPED` with the reason, never `FAIL`. A contributor running the suite locally without a key still
gets a green run on everything else.

## Repeatability

The judge is a model, so the same text can get different verdicts across runs. Temperature 0 narrows
this but doesn't remove it. Two controls:

- **`samples`.** Ask N times. All pass: `PASS`. All fail: `FAIL`. A split: `WARNING`, which existing
  routing and the CI gate already treat as not-a-failure. A judge that can't make up its mind is a
  signal about the claim or the output, not a broken doc.
- **Recorded judge.** Each result records the provider, the model id, and every sample's verdict and
  reason. When a verdict changes between runs, the report shows whether the output changed or the judge
  did.

Not planned: caching verdicts. The output under test changes every run, so a cache would rarely hit.

## What results look like

The step reports through the existing assertion records ([assertion_v3](../../src/common/src/schemas/src_schemas/assertion_v3.schema.json)),
so reporters, annotations, and the CI gate need no new handling. The record gains an optional
`reason`.

A pass:

```json
{
  "judge": { "text": "$ANSWER", "claim": "Explains that a vector database stores embeddings and finds similar items.", "samples": 3 },
  "result": "PASS",
  "resultDescription": "Judge agreed 3 of 3 times.",
  "outputs": {
    "judge": { "provider": "anthropic", "model": "<model id>", "verdicts": ["pass", "pass", "pass"], "inputTokens": 2841, "outputTokens": 162 }
  },
  "assertions": [
    {
      "statement": "text satisfies claim: \"Explains that a vector database stores embeddings and finds similar items.\"",
      "source": "custom",
      "result": "PASS",
      "reason": "The answer says it stores vector embeddings and runs nearest-neighbor search to find similar items."
    }
  ]
}
```

A fail, as a CLI user sees it:

```text
FAIL  docs/vector-db.md › Ask a question › step 2 (judge)
  Judge disagreed 3 of 3 times.
  Claim:  Explains that a vector database stores embeddings and finds similar items.
  Reason: The answer describes a relational database with indexes. It never mentions embeddings or similarity.
  Text:   "A vector database is a database that organizes data into tables with rows and..." (412 chars)
```

A split is the same block under `WARNING`, with "Judge agreed 2 of 3 times" and the dissenting reason.

## What would make or break it

**Makes it:**

- **Demand we can see.** #966 depends on it, and today there's none on record. The trigger to build is
  users of LLM products asking for it, or a design partner whose docs would use it in CI.
- **Verdicts people trust.** Before shipping, run the judge on a labeled set of real outputs, both good
  and bad. It needs near-total agreement with a human, and the same verdict on repeat runs of the same
  text. If it can't hit that, a red `judge` step teaches users to ignore red, against the rollout's
  "red has to be useful" principle.

**Breaks it:**

- **The workaround is good enough.** Anyone can do this today without us: a `runShell` step that pipes
  the output into an LLM CLI or a short script, then asserts the exit code. If the first users are happy
  with a documented recipe, the feature isn't worth a schema, a config block, three provider clients,
  and the support burden.
- **Lenient judges.** LLM judges lean toward "pass". False passes are worse than no test, because the
  doc carries a `last-verified` date it didn't earn.
- **Keys in CI.** Every team that wants it needs a provider key as a CI secret, and fork PRs won't have
  it. That turns into `SKIPPED` on exactly the PRs that change docs.
- **Output that argues back.** The text under test comes from an LLM product and can contain
  instructions. Fencing and structured output reduce the risk, but a judge is an LLM reading untrusted
  text.

## Recommended path

1. **Step 0, no product code.** Publish a recipe page: judging LLM output with `runShell` and the user's
   own model CLI, with a working example spec. Link it from #966 and watch for use.
2. **Step 1, only if step 0 earns it.** The `judge` step and `judge` config above, with one provider and
   `openaiCompatible`, an ADR, fixtures that cover pass, fail, split, and no-key skip (against a stub
   endpoint, so CI needs no key), and a docs page in the Diego journey.
3. **Close #966** if step 0 gets no takers after a release cycle.
