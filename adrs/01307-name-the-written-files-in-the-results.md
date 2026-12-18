---
status: accepted
date: 2026-12-18
decision-makers: hawkeyexl
---

# Name the written files in the results

Amends [ADR 01180](01180-report-the-same-results-in-every-reporter.md) (DR9) and
[ADR 01149](01149-declare-the-report-contract.md).

## Context and Problem Statement

A run writes up to ten files: the run folder's `testResults.json`, `.html`, and `.md`, the `--output` file, and one
file per standalone reporter. ADR 01180 (DR9) names each one only in an info-level stderr line, such as
`Run summary: <abs>`. `-l warning` and quieter hide those lines, and a script that wants a path has to parse log
text, which is free to change.

The GitHub Action needs `results_path` and `summary_path` outputs (github-action#86). It could derive them, as it
derives the summary from `runDir` today. But GitLab, Azure Pipelines, Jenkins, and plain scripts would each derive
them again. The rules they'd copy aren't a contract: the run folder's file names, which reporters ran, and whether a
write failed.

How should the CLI tell any caller which files it wrote?

## Decision Drivers

- Every CI system reads it the same way, at every log level.
- Only files that exist get named. A path a caller derives can point at a write that failed.
- `--json` stdout stays one JSON document (ADR 01191).
- No new flags or config keys.
- Shard results that a merge reads mustn't leak a shard machine's paths into the merged report.

## Considered Options

- **A. A `files` object in the results, filled from what each reporter returns.**
- **B. Document the path rules, and let callers derive them from `runDir`.**
- **C. A separate manifest file, or a `--files-json` flag.**

## Decision Outcome

Chosen option: **A**.

### `files`

The results gain a top-level `files` object of absolute paths. A key is present only when its file was written in
this run:

| Key | File | Written by |
|---|---|---|
| `runDir` | The run folder | `runFolder` |
| `runResults` | `<runDir>/testResults.json` | `runFolder` |
| `runReport` | `<runDir>/testResults.html` | `runFolder` |
| `runSummary` | `<runDir>/testResults.md` | `runFolder` |
| `output` | The `--output` or `output` file | the CLI |
| `json`, `html`, `junit`, `markdown`, `cucumber` | Each standalone reporter's file | that reporter |

The keys follow DR9's announcement names. No files, no `files` key.

### When it's filled in

`outputResults` runs the file reporters and collects the path each one returns. `writeReport` returns `null` on a
failed write. The `runFolder` reporter records each of its three writes on its own, so a failed JSON write doesn't
hide the HTML and Markdown beside it.

`outputResults` then writes the `--output` file, with `output` named in it, and sets `files` on the results. If that
write fails, `output` comes out of `files`. Then it runs the stdout reporters, `--json` and `--plain`. So `files`
appears in the `--output` file and in `--json` stdout, and names only files that exist.

When `--output` names a reporter's file, such as `junit.xml`, the results JSON replaces it, so `files` names only
`output` for it. The check compares the files on disk, so another letter case or a link to the file counts too. A
failed `--output` write reads `Couldn't write the results to <path>: <cause>. Check --output.`

`files` is masked like the rest of the results (ADR 01178). A secret in a path never reaches stdout or the `--output`
file.

The run folder's `testResults.json` and the `json` reporter's file are written before `files` exists, so they don't
carry it. Only the `--output` file and `--json` stdout do.

A file reporter that rejects, or an `--output` write that fails, doesn't stop `--json` or `--plain`. The stdout
reporters run first. Then the error is rethrown, so the run still fails.

### Merge

`merge` builds its report from named fields, so a shard's `files` never reaches it. The merged run's own reporters
fill in `files` for the merged run, the same as for a run.

### Schema

`report_v3` declares `files` as a closed object of string paths, read-only and system-populated, so every results
file still validates (ADR 01186).

### Consequences

- Good: one field, read the same way by the GitHub Action, any other CI system, and a script, at any log level.
- Good: a failed write leaves its key out, so a caller never uploads a path that isn't there.
- Good: the GitHub Action's `results_path` and `summary_path` come from the CLI, not from rules it copies.
- Neutral: `--json` stdout now prints after the file reporters settle, not alongside them, and still prints when one fails.
- Bad: the `--output` file and the run folder's `testResults.json` differ by `files`. Nothing compares them byte for
  byte.

### Confirmation

- CLI contract, `test/cli-contract.test.js`:
  - A default run with `-o` names `runDir`, `runResults`, `runReport`, `runSummary`, and `output`, each existing, and
    the results validate against `report_v3`.
  - `-r json,html,junit,markdown,cucumber -o` names each standalone report, and no `json`, which `--output` replaces.
  - `--json -l silent` prints `files` on stdout.
  - A merge names the merged run folder's files, not a shard's.
  - `outputResults` writes `--output` before `--json` prints, and leaves `output` out when that write fails.
  - A failed run-folder JSON write still names `runReport` and `runSummary`.
  - `--output` at a reporter's path drops that reporter's key, and a secret in a path is masked.
  - A failing file reporter still lets `--json` print, then rejects.

### Documentation impact

Yes. Persona Priya, CUJ P1. "Find each report" on the Reporters and artifacts page shows `files`, and "Rely on these
fields" lists it. The GitHub Action README documents `results_path` and `summary_path`.

## Pros and Cons of the Options

### A. `files` in the results

- Good: travels with the results every caller already reads.
- Good: reflects what was written, not what should have been.
- Bad: the run folder's JSON and the `json` reporter's file are written too early to carry it.

### B. Document the path rules

- Good: no code.
- Bad: every caller reimplements the rules, and a failed write still looks like a path.

### C. A manifest file or flag

- Good: the run folder's JSON could stay as it is.
- Bad: one more file or flag to learn, and the caller still has to find the manifest.
