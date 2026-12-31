---
status: accepted
date: 2026-12-18
decision-makers: doc-detective maintainers
---

# Hosted runs upload their results and artifacts

Amends [ADR 00163](00163-doc-detective-platform-runner-entrypoint.md). Supersedes the configuration-level override in
[ADR 01196](01196-hosted-runs-turn-automatic-capture-off.md).

## Context and Problem Statement

Online runs the CLI on hosted machines through `bin/runner-entrypoint.js`. The entrypoint finalizes every run with an
empty artifact list, so a hosted run leaves only its log. A local or CI run of the same specs leaves `testResults.json`,
the run folder, any reporter output, and the screenshots and videos the run captured. Online's parity plan (P1) asks for
the same results and artifacts from a hosted run.

ADR 01196 also forced `autoScreenshot` and `autoRecord` to `false` over the project's own config. The maintainers then
decided (Online decision D1) that automatic capture stays off by default in hosted runs. A project whose config sets
either key keeps its value.

What does a hosted run upload, how much, and what does it report to Online?

## Decision Drivers

- A hosted run produces the same files a local run of the same config would.
- Online can place each file in its results tree without guessing.
- One bad file, or a run that writes thousands, can't block or bloat the finalize.
- The run token and the signed upload URLs never reach a log.
- A hosted run still captures no customer pages unless the project asks.

## Considered Options

- **A. The entrypoint uploads the output folder after the CLI exits, then finalizes with the list.**
- **B. The CLI uploads each file as it writes it.**
- **C. Online pulls the files from the machine after the run.**

## Decision Outcome

Chosen option: **A**.

### Configuration the runner sends

`buildEffectiveConfig` changes two things. Everything else in ADR 00163, 01146, and 01196 stands.

The project config is Online's project config when it sets the key. Otherwise, for a GitHub source, it's the
repository's committed config. That's the first of `.doc-detective.json`, `.yaml`, and `.yml` in the run's working
directory, where the CLI finds it. The runner's config overlays the repository's, and arrays replace (ADR 01165). So the
runner starts `reporters` from the repository's list, or a repository's `["html", "junit"]` would be lost.

| Key | Before | After |
|---|---|---|
| `reporters` | The project's value, or the CLI default | The project's value, or the CLI default (`["terminal", "runFolder"]`), plus `json` and `runFolder` when missing. Order is kept, new entries go last. |
| `autoScreenshot` | Always `false` | The project config's value when it's a boolean, else `false` |
| `autoRecord` | Always `false` | The project config's value when it's a boolean, else `false` |

For example, a project config of `{ "reporters": ["html"], "autoRecord": true }` runs with
`{ "reporters": ["html", "json", "runFolder"], "autoScreenshot": false, "autoRecord": true }`.

| Where `autoScreenshot` or `autoRecord` is set | Hosted run |
|---|---|
| Nowhere | No automatic capture |
| Project config, `true` | Captures |
| Project config, `false` | No automatic capture |
| A spec or test | That value wins, since core resolves `test ?? spec ?? config` |

### Output folder

Before the CLI starts, the runner empties `<workspace>/output`, so a repository that commits an `output/` folder can't
upload stale files as this run's artifacts. The folder is the runner's, as `outputDir` already was, so a repository
can't keep specs or fixtures there. When the run's working directory (`path_prefix`) is inside `output/`, the
runner leaves the folder alone rather than delete the specs.

### Upload

After the CLI exits, and unless the run was canceled, the runner walks `<workspace>/output` recursively. It skips
symbolic links. The run can rewrite the folder, so the runner uploads nothing when the folder itself is a link. Right
before each upload it checks that the file is still a regular file, not a link. It picks each file's kind by extension:

| Extension | `kind` |
|---|---|
| `.json`, `.html`, `.htm`, `.xml`, `.md` | `report` |
| `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif` | `screenshot` |
| `.mp4`, `.webm`, `.mov`, `.mkv` | `video` |
| Anything else | not uploaded |

That covers `testResults.json`, the run folder's `testResults.json`, and the HTML, JUnit, Markdown, and Cucumber reports.
It also covers the run folder's `screenshots/` and `recordings/`, and the files authored `screenshot` and `record` steps
write there when they set no `path`. A step whose `path` points elsewhere in the repository writes outside the output folder, so its file
isn't uploaded.

The runner orders the files by kind (`report`, then `screenshot`, then `video`), then by path, and applies the limits in
that order:

| Limit | Value | Why |
|---|---|---|
| Size of one file | 100 MB | Online's sign endpoint rejects larger files. |
| Files per run | 500 | Online's finalize accepts at most 500 artifacts. |
| Bytes per run | 500 MB | Bounds upload time and storage per run. |

Each file then goes through two calls, one at a time:

1. `POST {api}/api/runs/{id}/artifacts/sign` with the run token and
   `{ "kind", "filename", "mime", "bytes" }`. `filename` is the file's base name with every character outside
   `[A-Za-z0-9._-]` replaced by `-`. Online answers `{ "artifact_id", "storage_path", "upload_url", "upload_token" }`.
2. `PUT upload_url` with the file's bytes, streamed from disk, `content-type` set to `mime`, and `x-upsert: false`. The
   run token isn't sent.

A failure on one file is logged and the runner moves on. The finalize goes out after the uploads, while the run token is
still valid.

The uploads stop early in two cases, and the finalize still goes out:

- **Timeout.** No upload starts, and none runs, past the run's timeout minus 15 seconds. Each request's time limit is
  measured when it starts. It also covers reading the response, so a slow sign can't push its PUT past that point.
  Without this, the self-kill timer could fire mid-upload and the run would never finalize. The log flush stops waiting 10 seconds before the self-kill, so a
  hung `/logs` request still leaves the finalize its time.
- **Cancel.** A `SIGTERM` during the uploads stops them, and the finalize reports `canceled` with reason `sigterm`.
  The finalize still lists the files already uploaded, so they aren't left in storage with no run.

The walk of the output folder also stops at that deadline, and then nothing is uploaded.

### Finalize body

`artifacts` holds one entry per uploaded file:

```json
{
  "status": "succeeded",
  "exit_code": 1,
  "summary": { "reason": "tests_failed" },
  "artifacts": [
    {
      "kind": "report",
      "storage_path": "runs/<run id>/<artifact id>/testResults.json",
      "mime": "application/json",
      "bytes": 18234,
      "relative_path": "testResults.json"
    },
    {
      "kind": "screenshot",
      "storage_path": "runs/<run id>/<artifact id>/01-goTo-s4f2a91c.png",
      "mime": "image/png",
      "bytes": 51233,
      "relative_path": ".doc-detective/runs/<runId>/specs/<specId>/tests/<testId>/contexts/<contextId>/screenshots/01-goTo-s4f2a91c.png"
    }
  ]
}
```

`relative_path` is the file's POSIX path relative to the output folder. Online derives the spec, test, context, and step
from it. A run with nothing to upload, and every early-exit finalize (spec fetch, provisioning, spawn, cancel), keeps
`artifacts` absent.

### Messages

The runner writes these to the run's log on stderr. Paths are the file's absolute path on the runner.

| When | Message |
|---|---|
| A file is over 100 MB | ``Skipped: artifact `<path>` is over the 100 MB limit for one file.`` |
| The file limit drops files | ``Skipped: <n> artifacts after the run reached its 500-file limit.`` |
| The byte limit drops files | ``Skipped: <n> artifacts after the run reached its 500 MB limit.`` |
| The sign call fails | ``Couldn't upload artifact `<path>`: Online didn't sign the upload (status <code>).`` |
| The sign response has no URL | ``Couldn't upload artifact `<path>`: Online's sign response had no upload URL.`` |
| The upload fails | ``Couldn't upload artifact `<path>`: the upload returned status <code>.`` |
| A network error or timeout | ``Couldn't upload artifact `<path>`: the request didn't complete.`` |
| The timeout stops the uploads | ``Skipped: <n> artifacts because the run's timeout left no time to upload them.`` |
| A cancel stops the uploads | ``Skipped: <n> artifacts because the run was canceled.`` |
| The output folder is a link | ``Skipped: all artifacts because the output folder `<path>` is a link.`` |
| The walk runs out of time | ``Skipped: all artifacts because the run's timeout left no time to read the output folder.`` |
| A file became a link | ``Couldn't upload artifact `<path>`: it's no longer a regular file.`` |
| A file changed size after the walk | ``Couldn't upload artifact `<path>`: it changed size after the runner listed it.`` |
| After the uploads | ``runner: uploaded <n> artifacts (<size>).`` |

None of these change the run's status or exit code. No message includes the run token or an upload URL.

### Consequences

- Good: a hosted run leaves the results and files a local run leaves, and Online can tree them by `relative_path`.
- Good: a project can opt in to automatic capture from its config, as it would locally.
- Good: the limits match what Online accepts, so a large run can't fail its finalize.
- Bad: uploads run one at a time after the CLI exits, so a run with many large videos finishes later. The self-kill timer
  still bounds the whole run.
- Bad: files past a limit are lost from the hosted run. The log names how many.
- Neutral: a run canceled before the uploads uploads nothing, so the machine can stop promptly.
- Bad: a file can reach storage and still go unlisted, when the finalize fails or a cancel lands mid-PUT. Online owns
  cleaning up storage objects no run lists.
- Neutral: the link checks run before each upload, and the file is opened again by name to send it. A process the run
  left behind could still swap a link in between. That gives it nothing new: the run's own code can already read any
  file the runner can and print it to the log.
- Neutral: when `path_prefix` is inside `output/`, the folder isn't emptied, so matching files committed there are
  uploaded with the run's.
- Bad: HTML reports are uploaded as `text/html`. Online must serve them so their scripts can't run with an Online
  session, for example as a download or from a separate origin.

### Confirmation

`test/runner-entrypoint.test.js` covers:

- the kind for each extension, and that unknown extensions and symbolic links are skipped;
- that an output folder replaced by a link, or a file replaced by one or resized after the walk, isn't uploaded;
- that the walk stops at the deadline;
- that a cancel mid-upload finalizes `canceled` with the files already uploaded;
- the limits: one file over 100 MB, the 500-file limit, and the byte limit, each with its message;
- that the uploads happen before `/finalize`, and that the finalize carries `kind`, `storage_path`, `mime`, `bytes`, and
  `relative_path`;
- that a failed sign or PUT, or a sign response without a URL, logs and moves on;
- that a passed deadline and a cancel each stop the uploads with their message;
- that a slow sign, or a sign response whose body stalls, can't push the uploads past the deadline;
- that the log flush stops waiting for a hung `/logs` request;
- the `reporters` merge, with and without a project value, and from the repository's committed config;
- reading the repository's `.doc-detective.json`, `.yaml`, or `.yml`, in the CLI's order;
- `autoScreenshot` and `autoRecord`: unset gives `false`, a project `true` or `false` is kept;
- that provisioning empties a committed `output/` folder, unless the run's working directory is inside it.

## Pros and Cons of the Options

### A. The entrypoint uploads after the CLI exits

- Good: the CLI stays unaware of Online; all platform code stays in the entrypoint.
- Good: the full output exists, so the limits can prefer reports over videos.
- Bad: no files reach Online until the run ends.

### B. The CLI uploads each file as it writes it

- Good: files appear while the run is going.
- Bad: every writer in core would need an upload hook and Online's credentials.

### C. Online pulls the files from the machine

- Good: the runner stays simple.
- Bad: the machine stops after the run, so Online would have to keep it alive and reach into it.
