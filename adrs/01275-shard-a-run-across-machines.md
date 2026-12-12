---
status: accepted
date: 2026-12-10
decision-makers: doc-detective maintainers
---

# Shard a run across machines with `--shard <index>/<total>`

## Context and Problem Statement

`concurrentRunners` parallelizes a run inside one process on one machine. Past a point, one machine
runs out of CPU, memory, browser instances, or display surfaces, and more runners stop helping.
Test tools such as Vitest and Playwright solve the next step with sharding. N CI jobs each take a
fixed, non-overlapping slice of the same suite, chosen by `--shard <index>/<total>`.

Doc Detective has no such option. This repo works around it by hand: the fixture workflow splits
`test/core-artifacts/` into directory bundles, one job per bundle
([ADR 01022](01022-parallel-feature-fixture-jobs.md), [ADR 01048](01048-reduce-pr-gate-latency.md)).
That split is static and uneven. It has to be maintained by editing workflow YAML whenever a
directory is added. Users with large doc sets (CUJ P3, "Orchestrate distributed runs") have the same
problem. They can't solve it without restructuring their docs into folders.

How should one suite be divided across several machines? Each shard should run a deterministic,
disjoint slice, and together the shards should run everything exactly once.

## Decision Drivers

* Every shard must compute the same partition independently, with no coordination between jobs.
* The union of all shards must equal the unsharded run: no spec run twice, no spec dropped.
* Setup and teardown (`beforeAll`, `afterAll`, test `before`/`after`) must keep working on each
  machine, because each shard is its own environment.
* A CI matrix with a fixed shard count must not fail just because one shard got nothing.
* A run with no `shard` set is byte-identical to today.
* Same name and values on every surface: CLI, config, the GitHub Action, and Online
  ([Plans and interfaces rule 1](../CLAUDE.md#plans-and-interfaces-required)).
* Composes with `concurrentRunners` and with `--spec`/`--test` filters.

## Considered Options

* **A. Spec-level round-robin over specs sorted by `specId`** (chosen).
* **B. Test-level sharding.**
* **C. Hash each `specId` into a shard.**
* **D. Duration-weighted partition from a previous run's results.**
* **E. Status quo: split inputs by directory in CI.**

## Decision Outcome

Chosen option: **A**. It's deterministic from the checkout alone, and it balances spec counts to
within one. It also keeps a spec's tests, contexts, and shared state together on one machine. B splits
specs whose tests depend on each other. C balances worse at small counts. D needs a timing store
and can be layered on later without changing the interface. E is what this decision replaces.

### Behavior

1. **Selection order.** Detection resolves specs as today, then `specFilter`/`testFilter` narrow
   them, then sharding picks this shard's slice. Filters are applied before sharding, so every
   shard sees the same filtered list.
2. **Partition.** Only main-phase specs (those from `input`) are sharded. They're sorted by
   `specId`, with ties broken by the spec file's absolute path and then by its position in that
   file. The spec file is the one the spec came from, even when its `contentPath` names another page. A spec downloaded from a URL is read from a copy in a random per-run folder. Its tie
   breaks on its download's file name instead, which every shard computes the same. A downloaded spec
   with no `specId` gets one generated from its URL, not its download path, which holds the
   machine's temp folder. Only the URL's origin and path appear in that ID. A URL with a query or
   fragment adds `~` and the first 12 hex characters of the SHA-256 of the URL without its
   credentials. So `?variant=a` and `?variant=b` stay apart when their content differs, while
   credentials and query values never appear in the ID. A download's file is named by its content
   hash and its URL's file name. So two URLs with the same file name that return identical content
   share one file. The run keeps only the first, as it did before sharding. Every shard drops the
   same one, so the partition still agrees. Spec *i*
   (0-based) in that order goes to shard `(i mod total) + 1`. `specId` defaults to a
   value derived from the file path ([detectTests.ts](../src/core/detectTests.ts)), so the order
   doesn't depend on directory-listing order, which differs by OS.
3. **Setup and teardown.** `beforeAll` and `afterAll` specs run on **every** shard, around that
   shard's slice, with the phase barriers of [ADR 01000](01000-gate-advanced-ordering-under-concurrent-runners.md).
   This changes their meaning from "once per run" to "once per shard" when sharding is on. Test-level
   `before` and `after` steps travel with their test, so they're unaffected.
4. **Provisioning and concurrency.** Sharding happens once, right after resolution and filtering,
   before browser detection, the runtime preflight (npm packages and browser installs), and the
   worker pool. A shard installs only what its own slice needs, and an empty shard installs nothing.
   `concurrentRunners`, warm-up, recording and native-app serialization, and Appium pool sizing all
   apply to the shard's slice only. N shards × M runners run at most N × M contexts at once, M per machine.
5. **Empty shard.** If the filtered run has specs but this shard's slice is empty (more shards than
   specs), the shard runs nothing, not even `beforeAll` or `afterAll`. It prints a skip notice and
   exits `0`. If the filtered run has no specs before sharding, the existing contract holds: exit
   `2` ([ADR 01146](01146-cli-v5-contract.md)). A typo in `--input` therefore still fails every
   shard, while a matrix wider than the suite doesn't.
6. **Every path shards.** The local runner, a run sent to the Doc Detective API
   (`integrations.docDetectiveApi`), and `--dry-run` all apply the same slice. A dry run with
   `--shard` reports the `shard` object. A CI planning step can read the run's spec count from
   `shard.runSpecs` before choosing how many shards to start.
7. **Same checkout, same platform.** A shard set assumes every shard sees the same files and the same
   resolved config. A matrix that also varies OS runs one full shard set per OS, so `runOn` gating
   behaves the same within a set.
8. **Merging is a separate decision.** Each shard writes its own results, carrying the `shard`
   object. ADR 01276 defines `doc-detective merge`, which combines a shard set into one report and
   one exit code and checks that no shard is missing.

### Interface

#### Config

Before: no key.

After:

```json
{
  "shard": "2/4"
}
```

| Key | Type | Default | Required | Effect |
|---|---|---|---|---|
| `shard` | string matching `^[1-9][0-9]*/[1-9][0-9]*$` | unset (no sharding) | no | Runs only this shard's slice of the main-phase specs. `"<index>/<total>"`, 1-based. `"1/1"` is a valid no-op. |

Schema description: ``Runs one slice of the specs, as `<index>/<total>`, for splitting a run across machines. Specs are sorted by `specId` and dealt out in turn, so each shard runs a different slice and all shards together run every spec once. `beforeAll` and `afterAll` run on every shard that gets specs. A shard that gets none runs neither.``

The schema can't compare index to total, so `index > total` is checked when the run starts (see
messages).

#### Flag

| Flag | Value | Effect |
|---|---|---|
| `--shard <index/total>` | `<index>/<total>`, positive whole numbers, `index ≤ total` | Overrides `shard` from config. Help text: `Run one slice of the specs, like 2/4, to split a run across machines`. |

`DOC_DETECTIVE_CONFIG='{"shard":"2/4"}'` sets it from the environment, under the usual precedence
([ADR 01165](01165-one-config-env-var-and-one-precedence-order.md)). There's no dedicated env var.

GitHub Action: a `shard` input with the same name and value, passed through as `--shard`. Online, if
it fans a project run out, uses the same `"<index>/<total>"` value. Those changes land in their own
repos.

#### Messages

| When | Stream | Text | Exit |
|---|---|---|---|
| Sharding is on and the run has main specs | stderr | ``Shard `2/4`: running 7 of 27 specs.`` | per results |
| The slice is empty but the run isn't | stderr | ``Skipped: shard `4/4` got no specs, because the run has 3 specs for 4 shards.`` | `0` |
| `--shard` isn't `<index>/<total>` | stderr | ``error: option '--shard <index/total>' argument '2-4' is invalid. Expected `<index>/<total>`, like `2/4`.`` | `2` |
| `--shard` index is 0 or above total | stderr | ``error: option '--shard <index/total>' argument '5/4' is invalid. Expected an index from 1 to 4.`` | `2` |
| `--shard` index or total above 9007199254740991 | stderr | ``error: option '--shard <index/total>' argument '1/9007199254740992' is invalid. Expected whole numbers up to 9007199254740991.`` | `2` |
| Config `shard` index or total above 9007199254740991 | stderr | ``Couldn't start the run: `shard` must use whole numbers up to 9007199254740991, not `1/9007199254740992`.`` | `2` |
| Config `shard` index above total | stderr | ``Couldn't start the run: `shard` index 5 is above its total, 4. Set `shard` to a value from `1/4` to `4/4`.`` | `2` |
| Config `shard` malformed | stderr | The existing config-validation error for a `pattern` mismatch on `shard`. | `2` |

With `-q` or `-l silent`, the info line is suppressed like other notices. The skip line still prints
under `-q`, as verdicts do.

#### Output

When `shard` is set, the results JSON gains a top-level object. Unsharded results don't have it.

```json
{
  "shard": {
    "index": 2,
    "total": 4,
    "specs": 7,
    "runSpecs": 27,
    "specKeys": ["docs/install.md#install", "..."],
    "specDigests": ["9b71...64 hex digits", "..."],
    "runKey": "3f2a...64 hex digits"
  },
  "summary": { "...": "unchanged, counting only this shard" },
  "specs": [ "...only this shard's specs, plus beforeAll/afterAll" ]
}
```

| Field | Meaning |
|---|---|
| `shard.index`, `shard.total` | The parsed `shard` value. |
| `shard.specs` | Main-phase specs this shard ran. |
| `shard.runSpecs` | Main-phase specs in the whole filtered run, across all shards. |
| `shard.specKeys` | One key per main-phase spec this shard ran, as `<source>#<specId>`. For a local spec, `<source>` is the spec file's path relative to the working directory, with `/` separators. For a downloaded spec, it's the download's file name, which the tie-break also uses. It names the spec's own file, not a page its `contentPath` points at. It's empty for a spec with no file. Every machine gives a spec the same key. |
| `shard.specDigests` | Each `specKeys` entry's content digest, in the same order. It's the hex SHA-256 of the spec file's text, as the run parsed it. A later edit to the file doesn't change it. A leading byte-order mark is dropped and CRLF reads as LF, so Windows and Linux checkouts agree. It's empty for a spec with no file, or one whose file couldn't be read, which the run logs at debug level. Its key still names that file, so `runKey` still differs from a readable copy's. |
| `shard.runKey` | The whole filtered run's identity. It's the full hex SHA-256 of `JSON.stringify` of the run's `[key, digest]` pairs, sorted by code unit. It covers which main specs the run has, by source and `specId`, and each spec file's content. Every shard of one run reports the same value. It doesn't cover the config. A run the filters emptied has empty lists and the hash of `[]`. |

`specKeys` and `runKey` let a consumer, such as `doc-detective merge`, tell one run's shards from a
mix of runs. They don't trust `specId` to be unique.

Output masking ([ADR 01178](01178-mask-environment-variable-values-in-every-output-by-default.md)) skips the `shard` object.
`merge` rehashes `specKeys` against `runKey`, so a variable whose value appears in a spec's path
would otherwise break every merge of that run. The object holds only paths, specIds, counts, and
hashes.

Detection stamps each spec with its file's absolute path and digest, as internal `_specFile` and
`_specDigest` keys beside `_phase`. Reports and plans drop `_` keys, so neither reaches the results.
A step a spec pulls in from another file with `includeSteps` isn't in the digest.

`--plain`, `--json`, and the other reporters show only this shard's specs. The terminal reporter's
final verdict line reads `Shard 2/4:` before its usual counts.

#### CLI ladder

```console
# 1. Minimal: one slice of four.
$ doc-detective --shard 2/4
Shard `2/4`: running 7 of 27 specs.            # stderr
...results for 7 specs...                       # stdout
# exit 0 (or 1 if a spec failed)

# 2. Common: a CI matrix, one job per index.
$ doc-detective --input docs --shard ${{ matrix.shard }}/4

# 3. With filters: filter first, then shard the 9 matching specs.
$ doc-detective --spec auth --shard 1/3
Shard `1/3`: running 3 of 9 specs.

# 4. Sharding plus local concurrency: 4 machines × 2 runners each.
$ doc-detective --shard 3/4 --concurrent-runners 2

# 5. From config (.doc-detective.json: { "shard": "2/4" }), overridden by the flag.
$ doc-detective --shard 1/4

# 6. Everything at once.
$ doc-detective --input docs,guides --config ci.json --spec api --test smoke \
    --shard 2/4 --concurrent-runners auto --reporters terminal,junit \
    --output-dir results/shard-2 --json
{ "shard": { "index": 2, "total": 4, "specs": 5, "runSpecs": 18, "specKeys": [...], "runKey": "..." }, ... }

# 7. More shards than specs.
$ doc-detective --shard 4/4                     # run has 3 specs
Skipped: shard `4/4` got no specs, because the run has 3 specs for 4 shards.
# exit 0

# 8. Usage errors.
$ doc-detective --shard 2-4
error: option '--shard <index/total>' argument '2-4' is invalid. Expected `<index>/<total>`, like `2/4`.
# exit 2
$ doc-detective --shard 5/4
error: option '--shard <index/total>' argument '5/4' is invalid. Expected an index from 1 to 4.
# exit 2
$ doc-detective --shard 0/4
error: option '--shard <index/total>' argument '0/4' is invalid. Expected an index from 1 to 4.
# exit 2
$ doc-detective --input nothing-here --shard 1/4
# the existing no-specs error, exit 2: the run is empty before sharding
```

#### Programmatic API

`runTests(config)` honors `config.shard` like every other config key. `doc-detective-common`'s
`config_v3` schema and generated types gain `shard`, and `report_v3` gains the optional `shard`
object. No new exports.

### Consequences

* Good: large suites scale across machines with one flag and a CI matrix, no folder restructuring.
* Good: the fixture workflow can replace hand-maintained directory bundles with N even shards.
* Good: no coordination service; each shard is a plain run.
* Good: unsharded runs are unchanged.
* Bad: `beforeAll`/`afterAll` run once per shard. Setup that must happen exactly once, such as
  seeding a shared database, has to move into a CI job that runs before the matrix.
  The docs must say this plainly.
* Bad: balance is by spec count, not duration. One very long spec still makes its shard the slowest.
* Neutral: a shard on its own is a partial result. A whole-run verdict needs `doc-detective merge`
  (ADR 01276).
* Neutral: a spec with many tests still runs on one machine. Splitting it means splitting the spec.

### Confirmation

* Unit: the partition helper in `src/core/utils.ts`, for a list of specs and every `total` from 1 to
  the list length + 2. The shards are disjoint, and their union is the input. Their sizes differ by
  at most 1, and the result doesn't depend on input order.
* Unit: each shard's `specKeys` use the spec file's working-directory-relative path, or a
  download's name. Every shard of a run reports the same `runKey`. A changed digest changes it.
* Unit: `--shard` parsing and the `setConfig` override, per the
  [TDD cycle per flag](../CLAUDE.md#tdd-cycle-per-flag); schema positive and negative cases in
  `src/common/test/validate.test.js`.
* Integration in `test/core-core.test.js`:
  * `beforeAll`/`afterAll` run on every shard, and filters apply before sharding.
  * The shards' `specKeys` together cover the run once and share one `runKey`.
  * Two spec files that share a `specId` and a `contentPath` page get different keys.
  * Two independent resolutions of one file give the same digest, with LF or CRLF endings. A
    changed step keeps the key but changes `runKey`.
  * The empty-shard path exits `0` with the skip line and the run's `runKey`.
  * An empty run still exits `2`, with `specKeys: []`.
* CLI contract in `test/cli-contract.test.js`: each usage error's stderr line and exit code.
* Fixture: `test/core-artifacts/cli/shard.spec.json`, in the existing `cli` group. It writes a small
  suite with a `beforeAll` spec and runs every shard of it through the real CLI. It checks that each
  spec ran exactly once and that setup ran on every shard. It also checks the empty-shard exit `0` and
  the out-of-range exit `2`.

### Documentation impact

Yes. Persona Priya, CUJ P3 ("Orchestrate distributed runs"), and P2 where it tunes
`concurrentRunners`.

* New section in [docs/fern/pages/docs/ci/github-action.mdx](../docs/fern/pages/docs/ci/github-action.mdx):
  sharding with a matrix, and the once-per-shard `beforeAll`/`afterAll` caveat.
* Generated CLI and config reference pick up `--shard` and `shard` from the source.
* Record any new page in
  [information-architecture.md](../docs/content-strategy/information-architecture.md).

## Pros and Cons of the Options

### A. Spec-level round-robin over specs sorted by `specId`

* Good: deterministic from the checkout; sizes within one of each other.
* Good: a spec's tests, contexts, and variables stay on one machine.
* Bad: adding one spec early in sort order shifts later specs to other shards. Harmless, because
  shards hold no state between runs.
* Bad: balances count, not time.

### B. Test-level sharding

* Good: finer balance for suites with a few large specs.
* Bad: tests in a spec can depend on earlier tests (shared variables, a browser left on a page), and
  would break when split.
* Bad: spec-level setup would run on every shard that got one of the spec's tests.

### C. Hash each `specId` into a shard

* Good: a spec stays on the same shard as others are added.
* Bad: at the spec counts typical for docs (tens), hashing leaves shards noticeably uneven, and
  some empty. Nothing needs stable assignment, since shards are stateless.

### D. Duration-weighted partition from previous results

* Good: best wall-clock balance.
* Bad: needs a timing file every shard can read, and a fallback when it's missing or stale.
* Neutral: can be added later behind the same `--shard` interface, using A as the fallback.

### E. Status quo: split inputs by directory in CI

* Good: no code change.
* Bad: static, uneven, and maintained by hand in workflow YAML; ties the doc layout to CI capacity.
