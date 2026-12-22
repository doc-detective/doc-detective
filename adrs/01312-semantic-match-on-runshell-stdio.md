---
status: proposed
date: 2026-12-20
decision-makers: hawkeyexl
---

# Semantic matching on `runShell.stdio`, judged by a decision model

Plans step 1 of the semantic-assertions design in [PR #1286](https://github.com/doc-detective/doc-detective/pull/1286)
(issue [#966](https://github.com/doc-detective/doc-detective/issues/966)).
This ADR is the first layer: the config, the engine, and `runShell.stdio`. `httpRequest.response.semanticMatch`
and `elementText` are later layers of the same stack, each with its own ADR.

## Context and Problem Statement

Docs for LLM products show a command and its output, and the output changes on every run. `runShell.stdio`
matches a substring or a `/regex/`, and neither can say "the output explains that a vector database stores
embeddings". So these docs go untested, or only their exit code is.

How does an author check that output *means* what the doc says, repeatably, without a paid key?

## Decision Drivers

- The check lives in the field the author already fills. No new step.
- Literal and `/regex/` values keep working exactly as they do.
- The default runs locally with no key and no server, and gives the same verdict every run.
- A verdict comes from a decision model, never a generating LLM or an embedding (the design doc's research, PR #1286).
- Fixtures can't download a 5.2 GB model in every CI job.

## Considered Options

- **A. `stdio` takes `{ "semanticMatch": "<statement>" }`, judged by `@hawkeyexl/inference`'s `decision`
  provider, configured under `integrations.inference`.**
- B. A new `assertMeaning` step that names a previous step's output.
- C. A marker inside the string, such as `~statement~`.

## Decision Outcome

Chosen option: **A**.

### What the author writes

```json
{
  "runShell": {
    "command": "acme-ai ask \"What is a vector database?\"",
    "stdio": { "semanticMatch": "Explains that a vector database stores embeddings and finds similar items." }
  }
}
```

| `runShell.stdio` | Type | Effect |
|---|---|---|
| a string | string | Unchanged: substring, or `/regex/` when wrapped in slashes. |
| `{ "semanticMatch": "<statement>" }` | object, one required key, `minLength: 1` | stdout or stderr must entail the statement. |

Any other key in the object is a schema error.

### Config

Before: nothing. After, optionally:

```json
{
  "integrations": {
    "inference": [
      {
        "name": "gpu-box",
        "provider": "decision",
        "baseUrl": "http://gpu-box:8080",
        "models": { "decision": "nemotron-3.5-decision-8b" }
      }
    ]
  }
}
```

| Key | Type | Required | Default | Effect |
|---|---|---|---|---|
| `integrations.inference` | array of objects | no | none | Inference connections. |
| `[].name` | string, `minLength: 1` | yes | none | Names the entry in the loading log line, and in results as `outputs.semanticMatch.integration`. |
| `[].provider` | `"decision"` | yes | none | The `@hawkeyexl/inference` provider. `decision` runs a decision model in process, or calls `baseUrl`. |
| `[].baseUrl` | string, `minLength: 1` | no | none | A System One decision server to call. Without it, the model runs in process. |
| `[].models.decision` | string, `minLength: 1` | no | `nemotron-3.5-decision-8b` in process; `nemotron-3.5-decision:8b-gguf-nvfp4` with `baseUrl` | In process, a catalog alias, an `hf:` URI, or a `.gguf` path, resolved against the config file's folder. With `baseUrl`, the model name sent to the server, as written. |

Semantic matching uses the first entry whose `provider` is `"decision"`. Without `models.decision`, an entry
with `baseUrl` sends `nemotron-3.5-decision:8b-gguf-nvfp4`, the name the library fills in. llama-server answers
with whatever model it loaded. Ollama, vLLM, and SGLang need the name to match a model they serve. An entry
without `baseUrl` runs `nemotron-3.5-decision-8b` in process. With no entry, it runs `nemotron-3.5-decision-8b` in process. Keyed providers (`jev`) aren't
accepted, because the library reads keys only from a named environment variable, and Doc Detective keeps keys
out of the environment.

### How a match is judged

- The library's `decide()` gets the output as the `state`, and one question per stream: `instructions` is the
  statement, and the criteria are `entailment` ("The text says this."), `neutral` ("The text doesn't say this
  either way."), and `contradiction` ("The text says the opposite.").
- stdout and stderr are asked separately, and either can satisfy the check, as with a substring. An empty stream
  isn't asked. When both are empty, the verdict is `neutral` before any provider is built, so nothing loads,
  installs, or downloads.
- When an earlier check, such as the exit code, already failed, the model isn't asked. The check is `SKIPPED` by
  the usual short-circuit, and `outputs.semanticMatch` is absent.
- A stream longer than the provider's `stateLimit()` is split into windows of whole lines, each asked on its own.
  A single line longer than a window is cut into window-sized pieces, so no window exceeds the limit.
- Verdict, across every window of both streams, with the threshold `0.8`:
  1. `PASS` if any window's `entailment` is at least `0.8`.
  2. Else `FAIL`, `contradiction`, if any window's `contradiction` is at least `0.8`.
  3. Else `FAIL`, `neutral`, if any window's `neutral` is at least `0.8`.
  4. Else `WARNING`: the model can't tell.
- The threshold is a constant. The design doc's screen (PR #1286) measured it on 2026-12-20. Nemotron gave 6% false passes
  on 200 ANLI round-3 test pairs, and none on 24 pairs shaped like LLM output.

### Results

The check stays one implicit assertion, `$$outputs.stdioMatches == true`. It's recorded `PASS`, `FAIL`, or
`WARNING` (severity `warning` when the verdict is `WARNING`), or `SKIPPED` when this machine can't run a model
at all. A `SKIPPED` check beside a passing exit code rolls up to `PASS`. Any other error from the model is the
author's to fix, and FAILs the check. An error that isn't the library's, a bug, FAILs it too.

A check skipped because this machine can't run a model is marked `"unavailable": true` in its assertion record.
A short-circuit skip isn't. A test or spec with an unavailable check isn't evidence for a verification write-back
([ADR 01140](01140-last-verified-on-marker-writeback.md)). Its `verified-by` entry and `last-verified` date stay
as they were.

New output, `outputs.semanticMatch`:

```json
{
  "verdict": "entailment",
  "stream": "stdout",
  "probabilities": { "entailment": 0.96, "neutral": 0.03, "contradiction": 0.01 },
  "provider": "decision",
  "model": "nemotron-3.5-decision-8b",
  "durationMs": 640,
  "integration": "gpu-box"
}
```

`verdict` is `entailment`, `neutral`, `contradiction`, or `unsure`. `stream` and `probabilities` describe the
window that decided it. `model` is the model that answered, or for empty output the one that would have.
`integration` is the `name` of the `integrations.inference` entry used, and is absent with no entry. Every
shape carries it. When the check is skipped, `outputs.semanticMatch` is `{ "skipped": "<cause>" }`. When
the model couldn't answer, it's `{ "failed": "<cause>" }`.
`outputs.stdioMatches` is `true` only on `PASS`.

### Messages

Step descriptions, by verdict:

- `PASS`: ``stdout entails `semanticMatch` (entailment 0.96).``
- `FAIL`, `contradiction`: ``Couldn't match `semanticMatch`: stdout says the opposite (contradiction 0.94).``
- `FAIL`, `neutral`: ``Couldn't match `semanticMatch`: neither stdout nor stderr says it (neutral 0.91).``
- `WARNING`: ``Couldn't tell whether stdout entails `semanticMatch`: no verdict reached 0.8 (entailment 0.62).``
- `SKIPPED`, when this machine can't run a model: ``Skipped: couldn't run the decision model, because <cause>.``
  The cause is one of these:
  - `@hawkeyexl/inference` couldn't be installed;
  - `node-llama-cpp` couldn't be installed;
  - the model couldn't be downloaded;
  - the decision server at `<baseUrl>` didn't answer (connection refused, DNS failure, or timeout);
  - this host can't run one.
- `FAIL`, when the model couldn't answer and the author can fix it: ``Couldn't match `semanticMatch`: <cause>.``
  The cause is one of these:
  - the decision server at `<baseUrl>` rejected the request as invalid (HTTP 400 or 422);
  - the decision server at `<baseUrl>` refused the request; it needs a key (HTTP 401 or 403);
  - the decision server at `<baseUrl>` doesn't serve the model, or isn't a decision server (HTTP 404);
  - the decision server at `<baseUrl>` failed (any other HTTP error, such as a 5xx);
  - the decision server at `<baseUrl>` returned a response Doc Detective can't read;
  - the model isn't a decision model (HTTP 501, or in process);
  - the model isn't a local model; set `baseUrl` to call a decision server (a server's model name without
    `baseUrl`);
  - the `@hawkeyexl/inference` that loaded can't run a decision model; it needs version 0.8.0 or later.
    The install worked, but the copy it left can't serve. npm doesn't repair a damaged package that's
    already at the pinned version, so the fix is to delete `<cacheDir>/runtime`;
  - the installed `@hawkeyexl/inference` couldn't be loaded. The install worked, but importing the copy failed, such as
    for a missing file. The same fix applies, and the debug log has the import error;
  - the decision model couldn't answer (any other library error);
  - an unexpected error stopped the check (an error that isn't the library's; the debug log has it).

`<baseUrl>` is redacted. Causes are named in words, never the raw error. The library raises one error class,
`InferenceError`, and its worker and `node-llama-cpp` raise plain errors. So the message text tells the causes
apart, and a unit test pins each one.

A malformed `integrations.inference` fails config validation like any other key. The first in-process check of a
run logs at `info`: ``Loading the decision model `<model>`. The first run downloads it into `<path>`.`` With an
entry, it names it: ``Loading the decision model `<model>` for `integrations.inference` entry `<name>`. The first
run downloads it into `<path>`.``

The output and the statement reach the model as reports show them, in process and on a server alike. Registered
values are masked first ([ADR 01178](01178-mask-environment-variable-values-in-every-output-by-default.md)).
A variable substituted into the statement is a registered value too. Masking only the output would send that value
to the model, and leave the statement naming a value the output shows as a placeholder. With both sides masked, the
placeholders match.

The library prints its own lines to stderr while it installs `node-llama-cpp` and loads a model. They bypass
Doc Detective's log levels.

### Storage

Everything goes under Doc Detective's cache directory (`getCacheDir()`):

| What | Where | How |
|---|---|---|
| `@hawkeyexl/inference` 0.8.0 | Doc Detective's managed runtime | `ddRuntimeDependencies`, loaded as narration loads it. A cached copy that can't serve or can't be imported is reinstalled. The loader imports each installed copy under its own URL, from its version and its file's change time. So Node's module cache can't hand back the old copy, or the error it threw. The load fails if the new copy still can't serve |
| `node-llama-cpp`, which the library installs on first use | `<cacheDir>/inference/runtime` | `INFERENCE_RUNTIME_DIR`, set on the first in-process check unless the user set it. 0.8.0 takes the directory only from the environment, so it's process-wide: child processes inherit it, and the first run's `cacheDir` wins |
| model weights | `<cacheDir>/inference/models` | the provider spec's `llamaCpp.modelsDirectory` |

The library's own runtime is a separate npm prefix from Doc Detective's managed runtime. So the prune hazard in
[src/runtime/AGENTS.md](../src/runtime/AGENTS.md) can't reach it.

### Programmatic API

None. The portable `Host` gains an optional `semanticMatch` capability, which the Node host implements. A host
without it records the check `SKIPPED`.

### Consequences

- Good, because an author checks meaning in the field they already fill, and nothing else changes.
- Good, because the default needs no key and no server, and its verdicts repeat.
- Bad, because the default downloads 5.2 GB on first use and takes about 1.7 s a check on a CPU.
- Bad, because keyed providers aren't available until the library takes a key directly.

### Confirmation

- Unit tests pin the verdict rule, the windowing, the config resolution, secret masking, and each skip and fail
  cause, over a fake decision provider. Others pin the loader's reinstall, with two real package versions in a temp
  runtime cache. Others pin the write-back's renew and don't-renew cases.
- A docs-as-tests example (`http-shell-stdio-semanticmatch`) shows the object form against the test server.
- `test/core-artifacts/semantic/` fixtures run the whole path against a System One decision endpoint on the test
  server (`POST /v1/systemone`, port 8092). That exercises config, the library, HTTP, and the verdict without
  weights. They cover entailment, the unreachable-server skip, and literal and regex `stdio` unchanged. A runner
  that can't install the library skips the semantic checks, and the fixtures accept that skip. `contradiction`,
  `neutral`, `WARNING`, and a server's 404 FAIL are asserted in `test/core-core.test.js`, since fixtures resolve
  `PASS` or `SKIPPED` only.
- A live test gated on `DOC_DETECTIVE_LIVE_SEMANTIC` runs real Nemotron weights, and is run by hand before merge.

## Pros and Cons of the Options

### A. A third form of `stdio`

- Good, because no new step, and the field reads as what the output must say.
- Bad, because the field's type widens from a string to a string or an object.

### B. An `assertMeaning` step

- Good, because no existing field changes type.
- Bad, because the author repeats which output to check, and the design rejected a judge step.

### C. A marker inside the string

- Good, because the type stays a string.
- Bad, because an existing literal that starts and ends with the marker silently changes meaning, and a string
  has no room for options.
