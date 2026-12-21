---
status: accepted
date: 2026-12-11
decision-makers: doc-detective maintainers
---

# Shard CI's own suites with `--shard` and `merge`

> Status note (2026-12-17): `general` now runs as two shards in the release gate too, not only on a
> pull request. See the status note in [ADR 01249](01249-general-fixture-bundle-timeout-45-min.md).

## Context and Problem Statement

Doc Detective 5.14.0 can split a run across machines (`--shard <index>/<total>`,
[ADR 01275](01275-shard-a-run-across-machines.md)). It can also combine the pieces into one
report and one exit code (`doc-detective merge`, [ADR 01276](01276-merge-sharded-results.md)). The GitHub
Action gained `shard`, `merge_shards`, and `shard_group` in v2.5.0 (github-action ADR 01002).

This repo's CI still splits its two big suites by hand:

* **Fixtures.** `scripts/select-fixture-bundles.cjs` splits `recording` into `recording` and
  `recording-2` through a hand-balanced list of claimed spec files (`shardOf`,
  [ADR 01126](01126-split-the-longest-fixture-jobs.md)). On a pull request it splits `general`
  into `general` and `general-2` by packing its 17 group dirs into halves by file count
  (`splitGeneral`, [ADR 01269](01269-linux-first-pr-gate.md)). Each half is its own job with its
  own verdict. Nothing checks that the halves together ran the whole bundle.
* **Docs as tests.** `docs/.scripts/checkDocsAsTests.js --shard <i>/<n>` deals example
  *folders* round-robin to six jobs per OS, then runs each config group in batches of 60
  inputs (the Windows command-line cap). Each job has its own verdict.

The repo ships sharding but doesn't use it. Every hand-made split is code that has to be kept
balanced, and none of them ends in one verdict per suite.

## Decision Drivers

* Dogfood the shipped feature: CI uses `--shard` and `merge` the way a user would.
* Each sharded suite ends in one verdict per OS that proves every shard ran: the merge checks.
* Keep every fixture result PASS/SKIPPED/WARNING as today, keep OS sets apart, and keep the
  required contexts untouched.
* Don't lengthen the gate. Size shard counts from measured run times, not guesses.
* Delete hand-made splitting code where `--shard` replaces it.

## Measurements

Times are the "Run … fixtures" / "Run the docs-as-tests examples" step, from recent runs.

**Fixtures, release gate** (runs 48821145040 and 48798128445, `main`):

| Leg | Ubuntu | Windows | macOS |
|---|---|---|---|
| `recording` | 206–280 s | 451–497 s | 563–650 s |
| `recording-2` | 211–218 s | 371–379 s | 493–556 s |
| `general` (unsplit) | 745–980 s | 1205–1405 s | 1721–1731 s |

**Fixtures, pull request** (runs 48805176743, 48802715311, 48716339170, Ubuntu):
`general` took 433–564 s against 310–334 s for `general-2`. The larger half's share is 58–64 %.
`recording` took 225–286 s, and `recording-2` 220–265 s.

**Spec-count balance of `--shard`.** This table deals run 48821145040's specs round-robin by
`specId`, as `--shard` does, and sums each slice's spec durations. Sums are a proxy: concurrent
specs overlap, so they exceed wall time.

| Suite (OS) | Today's split | `x/2` | `x/3` |
|---|---|---|---|
| `recording` (macOS) | 858 / 517 (62 %) | 483 / 892 (65 %) | 502 / 445 / 428 |
| `recording` (Windows) | 537 / 346 (61 %) | 307 / 576 (65 %) | 335 / 257 / 291 |
| `general` (macOS) | none | 2003 / 1363 (59 %) | 1273 / 911 / 1181 |
| `general` (Windows) | none | 1414 / 977 (59 %) | 874 / 627 / 889 |

So two shards balance about as well as today's hand splits.

**Docs as tests** (runs 48805176658 and 48802715353, six shards per OS): an Ubuntu shard took
261–393 s, 1924 s in all. A Windows shard took 397–661 s, 3002–3171 s in all. Jobs took 5.6–8.3 min on Ubuntu
and 8.7–13.1 min on Windows. In Windows shard 5/6, the shared-config runs took 530 s of 661 s;
its 14 own-config runs took 117 s.

**Docs as tests through the Action.** `doc-detective run --dry-run` over
`docs/docs-as-tests/examples` with the shared config plus `"fileTypes": ["markdown"]` resolves
3,028 specs: each example's `standalone.spec.json` and `.yaml`, `inline.md` and `.mdx`,
`detected.md` and `.mdx`, and `prose.md` and `.mdx` where present. The script runs about 915
(one standalone, one detected, and `inline.txt` per example), so the folder costs about 3.3x
today's work. `fileTypes` can't narrow to `.md` alone: `extends` merges the base type's
extensions. Inputs take paths, not globs.

**Setup.** An Ubuntu job reaches a linked build in about 1 min. Checkout takes 10 s, the
cache 6 s, `npm ci` 9 s, and `build:ci` 29 s. That's what a merge job adds after the last shard.

## Considered Options

* **A. The Action everywhere** (chosen). Fixtures and docs as tests both run through the
  Action (v2.5.0, `version: ''`), the way the docs tell users to run Doc Detective in CI. That
  means `shard` legs, then a `merge_shards` leg. Docs-as-tests examples with their own config run as
  one Action step per config.
* **B. Action for fixtures, the docs-as-tests script for docs as tests.** The script would
  pass `--shard` to the shared-config run and keep driving the CLI itself.
* **C. Linked CLI everywhere.** Jobs would call `doc-detective --shard` directly and upload and
  download artifacts by hand.
* **D. The Action's reusable `sharded.yml`.** It runs one suite on one OS, with its own setup.
  It can't build and link the PR, so it can't test the change under review.
* **E. Keep the hand splits.**

## Decision Outcome

Chosen option: **A**. CI should run Doc Detective the way a user does. A wrapper that picks
files and checks skips on its own isn't how a user runs it. The fixtures already run through
the Action, so their shards do too. CI then exercises the Action's shard upload, its
matrix-label pairing, and its merge download. B keeps a script between Doc Detective and the
docs. C rebuilds the Action's artifact handling in YAML. D can't test the PR's build. E leaves
the shipped feature undogfooded and the halves unchecked.

### Fixtures

1. **Bundles.** `recording` runs as two shards on every OS. `general` runs as two shards when
   `split` is on (a pull request, as in ADR 01269) and as one unsharded leg otherwise (the
   release gate, unchanged). Every shard's `input` is the bundle's whole input: the
   `recording` dir, or all 17 `general` dirs. `--shard` picks the slice.
2. **Deleted.** The `recording-2` bundle and its `shardOf`/`specs` claim list,
   `listedEntries`, the claimed-spec branch of `inputPaths`, and `splitGeneral` with its
   `GENERAL_PINNED` packing. ADR 01126's managed-boot Android legs aren't spec splitting and
   stay.
3. **Matrix.** `BUNDLES` gains a `shards` count (`recording: 2`; `general: 2` under `--split`).
   The selector emits four leg lists: `--legs-ios` (unchanged), `--legs-rest` (unsharded
   non-iOS legs), `--legs-shards` (`{os, bundle, shard: "<i>/<n>"}`, one per shard), and
   `--legs-merges` (`{os, bundle}`, one per sharded bundle and OS). A merge leg's `bundle`
   equals its shards' `bundle`, so the Action pairs them: it labels a shard's artifact from the
   matrix without `shard`.
4. **Jobs.** A new `fixtures-sharded` job runs the shard legs with the same steps as `fixtures`
   (the YAML anchor). It's separate so the merge waits only for its own shards, not for every
   fixture leg. A new `fixtures-merge` job (`needs: fixtures-sharded`, `if: always()`) runs one
   leg per sharded bundle and OS. It runs on `ubuntu-latest` whatever its `os` label, since
   merging reads JSON only. It checks out, installs, builds, links, runs the Action with
   `merge_shards: true`, and gates the merged results.
5. **Action pin.** The fixture steps move from v2.2.0 to v2.5.0, with `compare_to: 'false'`.
   Fixtures assert outcomes, not trends. Without it, every leg would save results to the
   Actions cache. With `pull-requests: read`, the Action's results comment is skipped with an
   info line. The Android action leg keeps v2.2.0: it tests the lazy KVM path, not sharding.
6. **Gating** (`scripts/check-fixture-results.cjs`).
   * A shard leg gates its own results for `FAIL`, so a failing spec still turns its shard
     red. A shard whose slice is empty passes when its run had specs (`shard.runSpecs > 0`)
     and prints ``Skipped: shard `2/2` got no specs, because the run has 1 spec.`` A sharded
     run with `runSpecs: 0` fails like any empty run.
   * `DD_FIXTURES_REQUIRE_PASS` and `DD_FIXTURES_REQUIRE_PASS_SPECS` apply to unsharded legs
     and merge legs only, since a named spec sits in one shard. The runCode list moves to the
     `general` merge leg on a pull request and stays on the unsharded leg in the release gate.
   * The merge leg gates the merged results: no `FAIL`, at least one spec, and the
     require-pass rules. The merge itself already refused a missing, duplicate, or mixed shard
     with exit 2, which fails the step.
7. **runCode toolchains.** Both `general` shards set up Go, .NET, and PHP, because round-robin
   can deal any runCode spec to either. On Ubuntu those steps take 0–5 s; on a macOS pull
   request leg (opt-in only), `brew install php` adds about a minute to the second shard.
8. **Artifacts.** The Action uploads each shard's results as
   `doc-detective-shard-<i>-of-<n>-<label>`. The `fixture-output-<bundle>-<os>` upload runs on
   unsharded and merge legs; a merge leg uploads the merged results under that name.
9. **Debug.** `fixtures-debug.yml` runs a sharded bundle whole and unsharded, with the full
   gate. One shard alone can't meet the require-pass rules.

### Docs as tests

1. **Two folders.** The 85 examples with their own `doc-detective.json` move from
   `docs/docs-as-tests/examples/<name>/` to `docs/docs-as-tests/config-examples/<name>/`. The
   depth is the same, so their configs' relative `beforeAll`, `afterAll`, and `outputDir` paths
   don't change. The Fern pages keep their paths
   (`docs/fern/pages/reference/docs-as-tests/examples/<name>/`): the snippet builder and the
   coverage script read both folders.
2. **Prose doesn't run.** A `prose.*` file is the docs as a reader sees them, with no test
   statements: the reference pages define it that way. It isn't a test. Plain prose often
   can't pass with detection on. Detection can't infer every step, such as typing a value or
   opening a page named without a link. The detected and inline variants exist to add
   those steps. So CI runs every entry of an example folder except `prose.*`, the way a user
   points Doc Detective at the pages meant as tests. The dry-run check that prose resolves to
   no tests with detection off stays.
3. **Shared config, sharded.** `docs/docs-as-tests/examples/.doc-detective.json` gains
   `"fileTypes": ["markdown"]` and an `input` list: every examples/ folder's entries but
   `prose.*`, 4,784 paths that resolve to 2,094 specs. That's too long for a command line, so
   the config holds it, and `npm run docs:build-docs-as-tests` writes it. A `docs-as-tests`
   job runs the Action with `config` and `shard: <i>/<n>`, and no `input`.
4. **Merge.** A `docs-as-tests-merge` job, one leg per OS on `ubuntu-latest`, runs the Action
   with the same `config` and `merge_shards: true`. Its exit is the shared suite's
   verdict. The shard matrix is `{os, shard}` and the merge matrix `{os}`, so the Action pairs
   them by `os`.
5. **Own configs, one step each.** A `docs-as-tests-config` job runs one Action step per
   example in `config-examples/`, with `config: <folder>/doc-detective.json`. Its `input`
   lists the folder's entries but `prose.*` and the config. The steps are dealt round-robin,
   in folder order, to 2 parts, one leg per part and OS. Step `i` runs when
   `!cancelled() && matrix.part == (i mod 2) + 1`, so a failing
   step doesn't hide the rest. The 42 own configs that don't set `fileTypes` gain
   `"fileTypes": ["markdown"]`, like the shared one. No shard and no merge: each config is its
   own run. A leg fails when any of its steps fails.
6. **Action settings.** Every docs-as-tests Action step sets `version: ''` (the linked PR
   build), `compare_to: 'false'` (no results cache per step), and `android: 'false'`. On
   Windows the job keeps `DOC_DETECTIVE_NO_ANDROID_AUTOINSTALL=1` and the `dd-cache` action.
   The workflow token stays read-only, so the Action logs an info line instead of commenting.
7. **Shard counts.** 8 shards on Ubuntu and 10 on Windows, and 2 own-config parts per OS.
   This PR's run 48922846185 still ran prose. In it, 12 Ubuntu shard jobs took 421–580 s,
   6,224 s in all. 20 Windows ones took 427–676 s, 11,042 s in all. Each merge job took about
   85 s. Setup takes about 2 min a job on Ubuntu and 4 on Windows. Leaving out prose drops 673
   of about 2,767 shared-run files, about a quarter of the work. That leaves about 3,600 s of
   tests on Ubuntu and 4,700 s on Windows. So 8 and 10 shards give legs near 8 min. All 85
   own-config steps in one leg took 2,327 s on Ubuntu with their prose. The Windows leg hit its
   45 min timeout. Prose was 430 of their 724 Markdown files, so 2 parts give legs near
   10 min. A later run's job times can move these counts.
8. **The script shrinks.** `checkDocsAsTests.js` keeps its dry-run equivalence check, run in
   `test-docs.yml` as today, over both folders. Inline variants must equal the standalone
   spec, detected variants must agree, and prose must have no tests with detection off. Its
   `--run`, `--shard`, and `--require-platform` modes go, with `selectRunFiles`,
   `shardExamples`, `parseShard`, and `findPlatformContexts`. The dry run keeps its batches of
   60 inputs: it passes about 8,000 files, past the Windows command-line cap. It widens a
   Markdown-only `fileTypes` to the defaults, so it still compares every format's variant.

### Interface

Everything here is CI and the docs repo layout. No CLI flag, config key, schema, or output a
user sees changes.

#### Check names

The ruleset's required contexts are `lint`, `test / Test (ubuntu-latest, node 24, shard 1)`
through `shard 4`, and `test / Coverage ratchet (src/common)`. None changes. Fixture and docs
checks aren't required.

| Before | After |
|---|---|
| `fixtures / recording (<os>)` | `fixtures / recording (<os>, shard 1/2)` |
| `fixtures / recording-2 (<os>)` | `fixtures / recording (<os>, shard 2/2)` |
| none | `fixtures / recording (<os>, merged)` |
| `fixtures / general (ubuntu-latest)` on a PR | `fixtures / general (ubuntu-latest, shard 1/2)` |
| `fixtures / general-2 (ubuntu-latest)` on a PR | `fixtures / general (ubuntu-latest, shard 2/2)` |
| none | `fixtures / general (ubuntu-latest, merged)` on a PR |
| `fixtures / general (<os>)` in the release gate | unchanged |
| `Docs as tests (<os>, shard <i>/6)` | `Docs as tests (<os>, shard <i>/<n>)`, `n` per OS |
| none | `Docs as tests (<os>, merged)` |
| none | `Docs as tests (<os>, own configs <part>/2)` |

#### Selector (`scripts/select-fixture-bundles.cjs`)

| Mode | Output |
|---|---|
| `--legs-ios` | `{"include":[{os, bundle}]}`, the macOS legs of `prebootIos` bundles. Unchanged. |
| `--legs-rest` | The other unsharded legs. Now can be empty when narrowing selects only sharded bundles. |
| `--legs-shards` | `{"include":[{os, bundle, shard}]}`, `shard` as `"<i>/<n>"`. |
| `--legs-merges` | `{"include":[{os, bundle}]}`, one per sharded bundle and OS. |

`--oses`, `--no-ios`, and `--split` keep their meaning. The `select` job falls back to the full
matrix when `rest` and `shards` are both empty (today: when `rest` is empty).

#### Docs-as-tests script (`docs/.scripts/checkDocsAsTests.js`)

| Before | After |
|---|---|
| `npm run docs:check-docs-as-tests` | unchanged: the dry-run equivalence check, over both folders |
| `… -- --run [--shard <i>/<n>] [--require-platform <p>]` | removed; CI runs the Action |

Running the examples locally is the user's command:

```console
$ npx doc-detective -c docs/docs-as-tests/examples/.doc-detective.json -i docs/docs-as-tests/examples --shard 2/8
$ npx doc-detective -c docs/docs-as-tests/config-examples/capture-autorecord-config-true/doc-detective.json -i docs/docs-as-tests/config-examples/capture-autorecord-config-true
```

#### Gate (`scripts/check-fixture-results.cjs`, fixtures only)

| When | Stream | Text | Exit |
|---|---|---|---|
| Sharded results, empty slice, run had specs | stdout | ``Skipped: shard `2/2` got no specs, because the run has 1 spec.`` | `0` |
| Sharded results, run had no specs | stderr | the existing "No specs ran" line | `1` |

Every other message is unchanged. Docs as tests uses no gate script: the Action's exit is the
verdict, as for a user.

#### Merge legs

| | Fixtures (`fixtures-merge`) | Docs as tests (`docs-as-tests-merge`) |
|---|---|---|
| Matrix | `--legs-merges` | `os: [ubuntu-latest, windows-latest]` |
| Runner | `ubuntu-latest` | `ubuntu-latest` |
| Needs | `fixtures-sharded`, `if: always()` | `docs-as-tests`, `if: always()` |
| Action inputs | `version: ''`, `config: test/core-artifacts/config.groups.json`, `input: <bundle input>`, `merge_shards: true`, `compare_to: 'false'`, `exit_on_fail: false` | `version: ''`, `config` and `input` as the shards, `merge_shards: true`, `compare_to: 'false'` |
| Output | merged JSON at `$RUNNER_TEMP/doc-detective-output.json`, uploaded as `fixture-output-<bundle>-<os>` | the Action's `results` output and its merged run folder |
| Fails on | a refused merge (exit 2), then the gate's FAIL, empty, and require-pass rules | a refused merge (exit 2) or a failed spec (exit 1) |

A refused merge prints one of ADR 01276's ``Couldn't merge results: …`` lines, such as
``Couldn't merge results: shard `2/2` is missing.`` When no shard uploaded results, the
Action's merge fails with ``Couldn't merge results: no shard results were uploaded in this
workflow run. …``

### Consequences

* Good: CI runs Doc Detective on its own docs examples exactly as the docs tell users to. It
  runs the shipped `--shard`, `merge`, and the Action's shard mode on every PR that touches
  recording, general, or the examples.
* Good: each sharded suite ends in one verdict per OS that checks completeness, the run
  identity (`runKey`), and the config (`configKey`).
* Good: about 120 lines of hand-split selector code and the script's run, shard, batch, and
  platform-check code go.
* Bad: the examples run about 2.3x the specs, because every Markdown, MDX, and YAML variant but
  the prose runs. More shards cover it: about 18 more jobs per docs-as-tests run.
* Bad: the `--require-platform windows` check goes. A Windows runner regression that skips
  every Windows context reads as SKIPPED, not FAIL, the same as for a user.
* Neutral: prose doesn't run. In a run with prose, 51 example folders failed on prose alone,
  by design.
* Bad: each own-config step pays the Action's own setup. Each of the 2 legs per OS also pays
  a job's setup, about 1 min on Ubuntu and 2 on Windows.
* Bad: `docs-as-tests.yml` lists 85 steps per OS. A unit test keeps that list equal to the
  folders in `config-examples/`.
* Bad: one merge job per sharded bundle and OS, each about 1 min of Ubuntu setup after its last
  shard.
* Bad: round-robin balances by spec count. `recording`'s split moves from 61–62 % to 65 % on its
  heavier shard. Three shards would balance it (36 %) at one more job per OS on the capped
  macOS pool, which this ADR doesn't spend.
* Bad: both `general` shards set up the runCode toolchains.
* Neutral: the fixture Action pin moves to v2.5.0 for every leg but the Android action leg.

### Confirmation

* `test/select-fixture-bundles-shards.test.js`, rewritten. `recording` yields two shard legs
  and one merge leg per OS. Each shard's `bundle` equals its merge leg's `bundle`, and its
  input is the whole dir. `general` shards only under `--split`. No bundle has `shardOf`.
* `test/select-fixture-platforms.test.js`: `--split` yields `general` shard legs, not
  `general-2`.
* `test/check-fixture-results.test.js`: an empty slice of a non-empty run passes with the skip
  line; a sharded run with `runSpecs: 0` fails; unsharded empty results still fail.
* `test/docs-as-tests-*.test.js`. Every folder with a `doc-detective.json` sits in
  `config-examples/`, none in `examples/`. `docs-as-tests.yml` has one own-config step per
  `config-examples/` folder on each OS. The equivalence check and the snippet builder cover
  both folders.
* `test/select-fixture-bundles.test.js`: `fixtures-debug.yml`'s steps still match the anchor.
* In CI on this PR, the fixture shard and merge legs pass on Ubuntu. The docs-as-tests shards,
  merges, and own-config jobs pass on both OSes. The measured step times set the shard counts.

### Documentation impact

No user-facing impact: only this repo's CI and the examples' folder layout change, and the
published Fern pages keep their paths. `docs/AGENTS.md` (or the docs-as-tests contributor
note) says where an example with its own config goes and that it needs a step in
`docs-as-tests.yml`. `test/AGENTS.md`'s note on comparing `recording` and `recording-2`
timings is updated to the shard legs. ADR 01126's `recording` split and ADR 01269's
`general-2` split are superseded by this ADR; each gets a status note.

## Pros and Cons of the Options

### A: The Action everywhere

* Good: CI runs Doc Detective the way users do, and covers the Action's sharding on two
  suites.
* Bad: more specs run, and the own-config steps are a long list.

### B: Action for fixtures, the script for docs as tests

* Good: runs about 915 specs, not 3,028.
* Bad: a wrapper picks files and batches inputs, so CI doesn't run the examples as a user
  would.

### C: Linked CLI everywhere

* Good: one mechanism without the Action.
* Bad: fixtures stop running through the Action, against the fixture contract, and the
  workflow reimplements artifact naming and download.

### D: reusable `sharded.yml`

* Good: least YAML.
* Bad: can't build and link the PR, and has no OS matrix.

### E: keep the hand splits

* Good: no change.
* Bad: no dogfooding, no completeness check, and a claim list to rebalance.
