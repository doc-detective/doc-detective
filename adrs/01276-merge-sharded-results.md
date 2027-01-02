---
status: accepted
date: 2026-12-10
decision-makers: doc-detective maintainers
---

# Merge a shard set into one result with `doc-detective merge`

## Context and Problem Statement

[ADR 01275](01275-shard-a-run-across-machines.md) splits a run across machines with
`--shard <index>/<total>`. Each shard writes its own results file and sets its own exit code. CI can
gate on "every shard job passed", but that isn't a whole-run assessment:

* there's no single report for reporters (HTML, JUnit), the GitHub Action's PR comment and issue,
  or Doc Detective Online to consume;
* nothing notices a shard that never ran, crashed before writing results, or ran a different
  checkout. A green matrix with a missing leg looks complete.

How do N shard results become one result that is provably the whole run?

## Decision Drivers

* The merged result must be the same shape as an unsharded run's, so every consumer works unchanged.
* Merging must refuse an incomplete or inconsistent shard set rather than report a partial run as whole.
* The merged exit code follows the run contract ([ADR 01146](01146-cli-v5-contract.md)).
* Works the same on Windows, where the shell doesn't expand `results/*.json`.
* Reuses the run's reporters and output flags rather than inventing parallel ones.

## Considered Options

* **A. A `merge` subcommand that validates completeness from each shard's `shard` object** (chosen).
* **B. Leave merging to CI: JUnit globbing and job status.**
* **C. A coordinator process that shards collect into over the network.**

## Decision Outcome

Chosen option: **A**. Each shard already records `index`, `total`, its own spec count, and the whole
run's spec count (`runSpecs`). That's exactly what a completeness check needs, with no service.
B gives a test table but no Doc Detective report and no completeness check. C needs infrastructure
and a network path between CI jobs.

### Behavior

1. **Inputs.** Each argument is a results file, or a folder whose `*.json` files (not recursive) are
   all read. Arguments combine. Order doesn't matter: shards are ordered by `shard.index`.
   In a folder, results that are already merged (`shards`, no `shard`) are skipped with a `debug`
   log line, so a merge can run again after its own output lands in that folder. A merged file named
   directly fails the first check below.
2. **Checks, all before writing anything.** They use the run-set identity in each shard's results
   (ADR 01275): `shard.specKeys`, `shard.specDigests`, and `shard.runKey`, plus `shard.configKey`
   (below). Any failure is exit `2` with nothing written.
   * Every file is a sharded result. Its `shard` has whole-number `index`, `total`, `specs`, and
     `runSpecs`. It has `specKeys` and `specDigests` arrays of strings, of the same length, and a
     string `runKey` and `configKey`. Its `specs` is an array, which can be empty. A file without one of these isn't a
     sharded result.
   * Each file's `index` is from 1 to its `total`, and `total` is at least 1. An empty shard
     (`specs: 0`) is valid.
   * Every `summary` count, and every `comparison.summary` count, is a whole number of 0 or more. A
     missing or `null` count is 0.
   * Each file's `specs` holds at least as many specs as its `shard.specKeys` names. Setup and
     teardown specs can make it longer, never shorter. Its `shard.specs` equals that key count.
   * All files agree on `total`, and on `runKey`, so they come from one run. `runKey` covers the
     run's main specs, by source and `specId`, and each spec file's content.
   * Each index 1 to `total` appears exactly once.
   * No `specKeys` entry appears in two shards. Setup and teardown specs have no keys, so they're
     never taken for an overlap. Two specs that share a `specId` but come from different files are
     different specs.
   * The hash of all the shards' `[key, digest]` pairs, sorted, equals `runKey`. So together the
     shards ran exactly the run's main specs, with the same content.
   * Every file's `shard.runSpecs` equals the shards' combined key count, which the merged
     `runSpecs` reports.

   * All files agree on `configKey`, so every shard ran with the same config.

   **`shard.configKey`.** A sharded run's `shard` object also carries `configKey`: the hex SHA-256 of
   the run's settled config, as JSON with its keys sorted. Some keys differ by shard or machine
   without changing what a spec does, so it leaves them out. They're `shard`, `output`, `outputDir`,
   `reporters`, `compareTo`, `failOn`, `exitOnFail`, `dryRun`, `logLevel`, `debug`, `telemetry`,
   `hints`, `autoUpdate`, `cacheDir`, `concurrentRunners`, `configId`, `configPath`, `environment`,
   and internal keys that start with `_`. A path at or under the working directory is written
   relative to it, with `/`, so checkouts at different paths agree. Any other difference changes the
   key, such as `retries`, `runOn`, an `origin`, or a `beforeAll` spec.
3. **Combining.**
   * `specs`: each shard's specs in index order. Each spec gains `shardIndex`. `beforeAll` and
     `afterAll` specs stay once per shard, because they ran once per shard, and count toward the
     verdict like any spec.
   * `summary`: every count summed.
   * `startedAt`: the earliest shard's. `durationMs`: the longest shard's, since shards run side by
     side.
   * `environment`: shard 1's. `runId` and `runDir`: new, for the merged run. The run folder is
     reserved once the checks pass, exclusively, as a run reserves its own. A merge in the same
     millisecond takes the next suffix, such as `-2`. Capture paths and the run folder reporter
     both use the reserved folder.
   * Capture paths: a step's `autoScreenshotPath` and a context's `autoRecording.recordingPath` are
     relative to their shard's `runDir`. Each is rewritten relative to the merged `runDir`, from
     that shard's `runDir`, with `/` separators, so the HTML reporter finds the files. An absent
     or absolute path is left alone. So is every path from a shard whose `runDir` isn't absolute on
     the merging machine, such as a Windows shard's `C:/…` merged on Linux. These are the report's only `runDir`-relative fields.
   * `shard` is replaced by `shards: { total, merged, runSpecs }`, where `merged` lists the indexes
     and `runSpecs` counts the run's main specs.
   * `comparison`: when every shard compared against the same earlier run, the summaries are summed
     and `previous` kept. "Same" means one non-empty `comparison.previous.runId` that every shard
     shares. Otherwise it's left out, with a warning. Comparing per shard is mostly correct, because a
     comparison only looks at the contexts the current report holds. The exception is a key that
     runs on every shard, such as a setup spec's: one shard can count it `fixed` while another
     fails it. As `compareRuns` does within one run, a key that failed anywhere isn't fixed. Its
     `failureStatus` is cleared, and the merged `fixed` count drops by one for each.
   * `warm` is left out. It describes each machine's provisioning, not the run.
4. **Output and exit.** The merged report goes through the same steps as a finished run: the
   configured reporters, `--output`, the verdict line, and `runExitCode`. Reporters name its files
   as a run's, so the run folder holds `testResults.json`, which `--compare-to <folder>` and
   `--compare-to previous` read. So `0` when nothing failed
   and something ran, `1` when something failed, `2` when nothing was tested. `--fail-on new` and
   `--no-exit-on-fail` behave as in a run.

### Interface

#### Command

```
doc-detective merge <paths...> [options]
```

| Argument or flag | Effect |
|---|---|
| `<paths...>` | Results files or folders, space-separated. Required. |
| `-o, --output <file>` | Write the merged JSON results here. `-` is stdout. |
| `--output-dir <dir>` | Where file reporters write, as in a run. |
| `-r, --reporters <names>` | Reporters to run on the merged result, comma-separated, as in a run. |
| `--fail-on <when>` | `any` or `new`, as in a run. |
| `--no-exit-on-fail` | As in a run. |
| `--json`, `-q`, `-l, --log-level <level>`, `--no-color` | The global output flags, as in a run. |

There's no config key: merging is a command, not a run setting. `merge` reads the same config file as
a run, so `reporters`, `outputDir` and `failOn` from config apply.

#### Messages

Errors go through the CLI's top-level handler, so stderr shows them with its `Error: ` prefix, as it
does for ``Couldn't start the run``.

| When | Stream | Text | Exit |
|---|---|---|---|
| Success | stderr | ``Merged 4 of 4 shards: 27 specs, 25 passed, 2 failed.`` | per results |
| No paths | stderr | commander's missing-argument error for `<paths...>` | `2` |
| A path doesn't exist or isn't JSON | stderr | ``Couldn't read `<abs path>`: it doesn't exist.`` / ``…: it isn't valid JSON.`` | `2` |
| A file can't be read | stderr | ``Couldn't read `<abs path>`: <cause>.`` The cause is in words: ``it's a folder, not a file``, ``permission was denied``, ``too many files are open``, or ``the file system refused to read it``. Only a parse failure says ``it isn't valid JSON``. | `2` |
| A folder holds no `.json` files | stderr | ``Couldn't merge results: `<abs dir>` has no `.json` files.`` | `2` |
| A folder holds only merged results | stderr | ``Couldn't merge results: `<abs dir>` has only results that are already merged.`` | `2` |
| A file isn't sharded results | stderr | ``Couldn't merge results: `<abs path>` isn't a sharded results file. Run with `--shard` to make one.`` | `2` |
| An index or total is out of range | stderr | ``Couldn't merge results: `<abs path>` reports shard `5/4`, but a shard's index runs from 1 to its total, and the total is at least 1.`` | `2` |
| A count isn't a whole number | stderr | ``Couldn't merge results: `<abs path>` has a `summary.specs.pass` of `"1"`, not a whole number.`` | `2` |
| Totals differ | stderr | ``Couldn't merge results: `<abs path>` is from a 3-shard run, but the others are from a 4-shard run.`` | `2` |
| An index repeats | stderr | ``Couldn't merge results: shard `2/4` appears twice, in `<abs a>` and `<abs b>`.`` | `2` |
| An index is missing | stderr | ``Couldn't merge results: shard `3/4` is missing.`` | `2` |
| `runKey` differs | stderr | ``Couldn't merge results: `<abs a>` and `<abs b>` come from different runs (different specs or checkout).`` | `2` |
| `configKey` differs | stderr | ``Couldn't merge results: `<abs a>` and `<abs b>` ran with different configs. Run every shard with the same config.`` | `2` |
| A spec in two shards | stderr | ``Couldn't merge results: spec `<source>#<specId>` ran in shards 1 and 3.`` The key names the spec's `specId` and its file. | `2` |
| Specs don't add up to the run | stderr | ``Couldn't merge results: the shards' specs don't add up to their run. Merge every shard's results from the same run.`` | `2` |
| A file holds fewer specs than its keys | stderr | ``Couldn't merge results: `<abs path>` holds 1 spec, but its `shard.specKeys` names 2.`` | `2` |
| `shard.specs` isn't the key count | stderr | ``Couldn't merge results: `<abs path>` reports `shard.specs` of 3, but its `shard.specKeys` has 2.`` | `2` |
| `shard.runSpecs` isn't the run's key count | stderr | ``Couldn't merge results: `<abs path>` reports `shard.runSpecs` of 6, but the shards' `shard.specKeys` add up to 5.`` | `2` |
| Comparisons differ, or some shards didn't compare | stderr | ``Warning: the shards' comparisons can't be combined, because they compared against different earlier runs or none, so the merged results have no comparison.`` Shown at `-l error` too, because under `--fail-on new` it explains the gate. | per results |

#### Output

The merged report is a `report_v3` result. Changes from an unsharded run:

```json
{
  "runId": "…new…",
  "shards": { "total": 4, "merged": [1, 2, 3, 4], "runSpecs": 27 },
  "summary": { "…": "summed" },
  "specs": [ { "specId": "…", "shardIndex": 1, "…": "…" } ]
}
```

`report_v3` gains optional `shards` (object) and, on each spec, optional `shardIndex` (integer).

#### CLI ladder

```console
# 1. Minimal: a folder of shard results.
$ doc-detective merge results
Merged 4 of 4 shards: 27 specs, 27 passed.              # stderr
PASS  27 specs, 81 tests passed.                        # stdout verdict
# exit 0

# 2. Explicit files, written to one results file.
$ doc-detective merge results/shard-1.json results/shard-2.json --output results.json

# 3. With reporters for the whole run.
$ doc-detective merge results -r terminal,html,junit --output-dir report

# 4. Gate only on new failures, using each shard's comparison.
$ doc-detective merge results --fail-on new

# 5. Everything at once.
$ doc-detective merge results extra/shard-4.json -r junit --output-dir report \
    --output merged.json --fail-on new --json -c ci.json
{ "shards": { "total": 4, "merged": [1,2,3,4], "runSpecs": 27 }, … }

# 6. Usage errors.
$ doc-detective merge
error: missing required argument 'paths'
# exit 2
$ doc-detective merge results                           # shard 3's job crashed
Couldn't merge results: shard `3/4` is missing.
# exit 2
$ doc-detective merge old-run.json
Couldn't merge results: `C:\work\old-run.json` isn't a sharded results file. Run with `--shard` to make one.
# exit 2
```

#### Programmatic API

`doc-detective` exports `mergeShardResults(reports, { paths, warn })`, which returns the merged
report or throws an `Error` whose message is one of the `Couldn't merge results: …` lines. `paths`
names each report in those messages, falling back to `report N`. `warn` receives the comparison
warning. An empty `reports` throws ``Couldn't merge results: there are no results to merge.`` File
reading, `runId` and `runDir` stay in the command.

### Consequences

* Good: a sharded run ends in one report, one exit code, and proof that every shard ran.
* Good: every existing consumer (reporters, the Action's comment and issue, Online) works unchanged.
* Good: the GitHub Action can run it in a final job (github-action ADR 01002).
* Bad: `beforeAll`/`afterAll` appear once per shard in the merged report. That's accurate, but
  readers may expect one.
* Neutral: `warm` is per machine and isn't merged.
* Bad: a key added to the config later is part of `configKey` unless it joins the left-out list. A
  new per-machine key can refuse a merge until it does. That errs toward refusing a mixed set.

### Confirmation

* Unit, `test/merge.test.js`:
  * Each check's message, summing, ordering by index, and `shardIndex` labeling.
  * Comparison summing and the mismatch warning.
  * A main spec in every shard caught by its key, and same-`specId` specs from different files kept
    apart.
  * A changed spec's digest caught by the `runKey` check.
  * A shard run with a different config caught by the `configKey` check.
* Unit, `test/utils.test.js`: `configKey` ignores the per-shard keys and the checkout's path, and
  changes with any other key.
  * Capture paths rebased onto the merged `runDir`.
* CLI contract, `test/cli-contract.test.js`:
  * Each usage error's stderr and exit `2`, and exit `0` and `1` from merged results.
  * The merged run folder holds `testResults.json`. A later run's `--compare-to` that folder compares
    against it.
* Startup, `test/startup-modules.test.js`: `merge` loads its implementation lazily.
* Fixture: `test/core-artifacts/cli/shard.spec.json` merges its shard set, then checks a missing shard
  exits `2` and a failing spec makes the merge exit `1`.

### Documentation impact

Yes. Persona Priya, CUJ P3. The sharding section on the GitHub Action CI page gains the merge job; the
generated CLI reference gains `merge`.

## Pros and Cons of the Options

### A. `merge` subcommand validating completeness

* Good: provably complete result, no infrastructure, same report shape.
* Bad: one more command to learn; CI needs an artifact round-trip between jobs.

### B. Leave merging to CI

* Good: nothing to build.
* Bad: no Doc Detective report, no completeness check; each consumer reimplements aggregation.

### C. Coordinator process

* Good: could balance work dynamically.
* Bad: needs a reachable service between CI jobs, auth, and failure handling. Out of proportion.
