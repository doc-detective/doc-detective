---
status: accepted
date: 2026-12-11
decision-makers: doc-detective maintainers
---

# Run only the tests a change affects, with `--changed` and `--related`

## Context and Problem Statement

A pull request that edits one page still runs every spec in the suite. For a large doc set that's
minutes of browser time per push, most of it re-proving pages nobody touched. Code test runners
solve this with change-based selection. Vitest has `--changed [ref]`, and Jest has `--changedSince`
and `--findRelatedTests <files>`. They diff against a base, walk the import graph backward from the
changed files, and run only the tests that reach them. The general technique is called test impact
analysis.

Doc Detective has filters (`--spec`, `--test`, [ADR 00160](00160-test-spec-regex-filters.md)) and
sharding ([ADR 01275](01275-shard-a-run-across-machines.md)), but nothing that selects by change.
This repo approximates it in CI with path filters on fixture bundles
([ADR 01055](01055-path-filtered-fixture-bundles.md)). Users can't do even that without
restructuring their docs into folders that match their code.

Doc Detective tests have no import graph to walk. A test is linked to files in two ways:

* **By reference.** Detection already resolves every file a spec reads. That's the spec file and the
  page it tests, plus `before` and `after` files and `loadVariables` env files. It's also OpenAPI
  descriptions, screenshot reference images, and `includeSteps` files.
* **By claim.** A page documents product code that the test exercises through a URL, an API, or a
  shell command. Nothing in the test names that code, so the link can't be inferred.

The second link is the one that matters when a code PR silently breaks a procedure. manni's citation
vocabulary (`manni:citations`, manni proposal 0044) already records it. A citation pins a claim on a
page to a source file and a line range. Doc Detective already reads and writes manni's statement
format ([ADR 01140](01140-last-verified-on-marker-writeback.md)).

How should a run pick only the specs a change affects? It must work both when docs change and when
the code they describe changes. And it must never silently skip a spec that should have run.

## Decision Drivers

* **Never under-select silently.** Running too much costs minutes. Skipping an affected spec ships a
  broken doc as green. Every uncertain case runs more, and says so.
* Zero configuration for the common case. In a PR, `--changed` with no value must find the base on
  its own.
* Use links the author already maintains. Prefer manni citations over a new Doc Detective-only key.
* Deterministic from the checkout and the base ref alone, so every shard of a run selects the same
  specs.
* A run without `changed` or `related` is byte-identical to today.
* Same names and values on every surface: CLI, config, the GitHub Action, and Online
  ([Plans and interfaces rule 1](../CLAUDE.md#plans-and-interfaces-required)).
* Composes with `--spec`/`--test` filters and with `--shard`.

## Considered Options

Selection model:

* **A. File references plus manni citations, matched at page level** (chosen).
* **B. A `dependsOn` glob list on specs and tests.**
* **C. Coverage-traced impact.** Record what each test touched in a full run (URLs, files,
  commands), store the map, and select from it on later runs.
* **D. Status quo.** Path filters in CI.

Flag shape:

* **E. `--changed [ref]` owns detection, `--related <files>` takes an explicit list.**
* **F. Both flags auto-detect when given bare** (chosen).

Citation precision:

* **G. Diff-hunk overlap with the citation's source lines** (chosen).
* **H. manni's `classifyCitation`,** where only CHANGED or MISSING citations count.

Reading citations:

* **K. Read manni's config, manifests, and pins with Doc Detective's own code.**
* **L. Call manni's published functions** (chosen).

Uncited specs:

* **I. Select an uncited spec only when a file it reads changed,** and warn that code changes
  can't reach it.
* **J. Always run an uncited spec** (chosen). Only a citation lets a spec be skipped.

## Decision Outcome

Chosen options: **A**, **F**, **G**, **J**, and **L**.

**A** covers both links with data that already exists. References come from detection, and claims
come from citations the author already pins for manni's drift check. **B** duplicates citations
with a weaker, Doc Detective-only key. Its one advantage is globs, which can be added later as a
key of its own if citations prove too fine. **C** is the only option that needs no declarations, but
it needs a persisted map, staleness rules, and route-level granularity. It can be layered on later
without changing this interface. **D** is what this decision replaces for users.

**F** lets either flag work in a pull request with no value, which is what users reach for first:
`--changed` from Vitest, `--related` from Jest's `--findRelatedTests`. Bare, the two flags mean the
same thing, and help text says so. Given files, `--related` is the escape hatch for runs without
git, and for CI that already computes its own file list. **E** gives each flag exactly one meaning,
but makes a bare `--related` a usage error that a Jest user hits first.

**G** asks whether this change touched the cited lines. **H** asks whether the lines still match
their pin, whichever change broke them. That's the wrong question here. A pin that drifted last month
would count on every pull request. A pin updated in the same change as its code would never count.
G still uses manni's pins, to find cited lines that an earlier commit moved.

**L** keeps one implementation of manni's rules. The first version of this feature took **K**, and its
copy drifted before it shipped. It read pages outside a manifest's collection, and it accepted configs
that manni refuses. L costs about 100 MB installed. So Doc Detective installs it on first use. Only a
project with a `manni.config.yaml`, or with a page that mentions `citations`, needs it.

**J** skips a spec only when its citations say the change can't reach it. A spec with no citation
gives no such evidence, so it runs. Under **I**, an uncited spec that drives your app is skipped by
any code change. That's the silent under-selection the first driver rules out, softened only by a
warning. J's cost is speed: `--changed` saves time only as pages gain citations. That pulls in the
same direction as the rollout this feature aims at, where new tests carry citations.

### Behavior

1. **Selection order.** Detection resolves specs. `specFilter`/`testFilter` narrow them. Affected
   selection narrows them further. Sharding then deals out what's left. Because every shard of a run
   diffs against the same base, every shard selects the same specs and the partition still agrees.

2. **The changed set.** The changed set is the union of two sources:
   * **`changed`.** Files that differ between the base's merge-base and the working tree. That
     includes committed, staged, and unstaged changes, and untracked files that aren't ignored. A
     rename counts as both its old and new path. A deleted file counts. The paths come from
     `git diff --name-status`, so a file with no hunks counts too. A submodule is one path, and a
     change to it counts as a change to every file in it. That covers a pure rename, a
     mode change, or an empty file. Each file then carries its changed line ranges, read from
     `git diff -U0` on the new side. A pure deletion marks the lines on either side of where it
     was. A hunk that only adds lines also keeps the gap it filled between two old lines, which
     matches a citation that holds both.
     A hunk that removes lines also keeps its old-side lines. A citation still pinned to them
     then matches, even after an earlier insertion moved them. If git can't return the patch, for
     example because it's too large, every changed file matches whole. Untracked files in `.doc-detective/` folders are left out,
     since they hold a run's own output. A tracked file there counts, because a step can read it.
   * **`related`.** The listed files, resolved relative to the working directory. They carry no line
     ranges, so they match at file level, even when git also changed some of their lines.
     `related: true` means the same as `changed: true`.

3. **Finding the base.** With `changed: true`, `related: true`, or either flag given bare, the first
   of these that applies wins:
   1. GitHub Actions on a pull request (`GITHUB_BASE_REF` is set): `origin/$GITHUB_BASE_REF`.
   2. GitLab merge request pipelines (`CI_MERGE_REQUEST_DIFF_BASE_SHA` is set): that commit.
   3. Otherwise: the remote's default branch, from `refs/remotes/origin/HEAD`. If that branch
      isn't fetched, the base is missing, as for a pull request's base.
   4. Otherwise, with no default branch to find: `HEAD`, so only uncommitted changes count.

   With `changed: "<ref>"`, that ref is the base, and nothing is detected.

4. **A spec's dependencies.** A spec is affected when any of these is in the changed set:
   * the spec file, and the page it tests (`contentPath`);
   * the `before` and `after` files of any of its tests;
   * its `loadVariables` env files;
   * its OpenAPI `descriptionPath` files, and the local files their `$ref`s lead to;
   * the `bodyPath` and `harPath` files its `mockRequest` steps serve;
   * reference images that its screenshot steps compare against, and `elementImage` files its
     steps find elements by;
   * every file in its `includeSteps` chain, outer files as well as inner ones;
   * the files its `loadState` and `loadCookie` steps load, and the `{ file }` sources of its
     `matrix` values. A relative state file with no `directory` resolves against `outputDir`, as
     the run reads it;
   * the file a `checkFile` step checks. When the step's `path` is a glob, any changed file the
     glob matches counts;
   * the files an `upload` step sends;
   * the saved output that a `runShell`, `runCode`, `httpRequest`, or `runBrowserScript` step
     compares against, at its `path`;
   * the folder of baselines that a recording's checkpoints compare against. A screenshot or
     recording with no `path` is named for its step, with the same ID the run derives;
   * the `app` and `install` files of a `startSurface` step, from the working directory;
   * a page a `goTo` step opens with a `file://` URL, and the files `requires` names.

   A dependency that's a folder, such as a `.app` bundle, counts when any file in it changed. A
   file that only a command names isn't tracked, so a citation has to cover it. A test walks the
   schemas and fails on a field that names a file and is neither tracked nor exempt with a reason.

   Paths that are URLs, or that are built from variables at run time, aren't tracked. Steps that
   reach them run when the spec runs for another reason.

5. **Citations.** A spec is always affected when any page it tests carries no citation, so it runs
   on every change. Only a citation lets a spec be skipped. A spec file with no page can carry citations in
   a manni manifest keyed by its own path. A spec that tests a page takes its citations from the
   page alone. A cited spec is also affected when its page carries a
   citation whose source is affected. A source is affected when `source.file` is in the changed set. Its `source.lines` must also
   overlap one of that file's changed line ranges, unless there's nothing to compare. That covers a bare
   pin with no lines, a file from `related`, or a deleted file.
   * manni reads the citations. Doc Detective calls the functions that `@hawkeyexl/manni` exports
     under `cite`. They find the config, decide which collection a page belongs to, and read its
     frontmatter or manifest. So a page cites what `manni cite check` says it cites. That includes
     manni's refusals, such as a collection with two manifests for `citations`.
   * manni has no format for a spec file, so Doc Detective has it read one as Markdown. The spec file
     has to be in a collection's `paths`, like any page. `manni cite check` can't load spec files on
     its own, and it refuses a manifest entry for a page it didn't load. So the docs put spec files in
     a collection of their own, and name the page collections to `--collection`.
   * `source.file` resolves from the root that manni finds. That's `cite.root`, else the git root, else
     the working directory.
   * A pin's line numbers can be older than the base. manni finds a pin's lines by its
     `source.integrity` hash in the merge-base's copy of the file. Every place they appear then matches,
     because a copy at the old line numbers doesn't prove they never moved. A pin added
     along with its code is found in the working tree. If the lines are in neither, any change to the
     file matches. The same goes for a pin with no hash, since nothing says
     whether its line numbers still hold. manni always writes a hash.
   * A cited page is affected when `manni.config.yaml` changes, or a manifest its citations can come
     from. Either change can add or remove a pin. Entries aren't compared, so a change to a shared
     manifest affects every page it serves. A `{page}` manifest affects only its own page.
     Deleting the config or a manifest counts. A setup page that had a citation and lost it this way runs
     everything.
   * An encrypted source (`~…`) can't be matched without the family key, and a source with a `repo` is in another
     repository. Either way, the page's specs always run, and the run warns once.
   * Selection is per page. One affected citation selects every spec that tests that page. A
     citation's claim lines aren't mapped to individual tests.

6. **Run everything instead.** Any of these makes the run select every spec, and say why:
   * the config file the run loaded is in the changed set, or the env file its `loadVariables`
     names;
   * the project `.env` the CLI loads changed. Deleting it counts;
   * an OpenAPI description that didn't load changed, or a local file it refers to did. Deleting
     either counts. The failed description is gone from the resolved specs, so there's no telling
     which of them needed it;
   * a `beforeAll` or `afterAll` spec is affected, through a file or a citation on its page,
     since setup reaches every test. An encrypted citation on a setup page counts as affected,
     as it does on a main page;
   * a file that `beforeAll` or `afterAll` names changed, so deleting one counts. Its spec is gone
     from the resolved specs.

   A setup spec with no citation doesn't run everything. Setup exists to serve the main specs, and
   most suites have uncited setup. Running everything for it would turn `--changed` off for them.
   To make a code change reach setup, cite that code from the setup page or spec file.

7. **Fail open when the base can't be read.** The directory might not be a git repository, or git
   might not be installed. Or an auto-detected base might not be in the clone, as in a shallow CI
   checkout. Git might fail to list the changed files. Or manni might fail to install, or refuse
   the project's config or manifests. In each case the run selects every spec and warns. An explicit `changed: "<ref>"` that doesn't resolve is different. The user
   named something that isn't there, so it's a usage error.

8. **Nothing affected.** If the filtered run has specs but none is affected, the run runs nothing,
   not even `beforeAll` or `afterAll`. It prints a skip notice and exits `0`. This is the same
   exception that sharding makes to [ADR 01146](01146-cli-v5-contract.md)'s exit `2`. A run with no
   specs before selection still exits `2`.

9. **Every path selects.** The local runner, a run sent to the Doc Detective API, and `--dry-run`
   all apply the same selection. A dry run reports the `affected` object, so a CI planning step can
   read `affected.specs` before choosing a shard count.

10. **Point out the specs that always run.** Uncited specs run on every change (behavior 5), and
    citing them is how a run gets faster. A spec is reported as *uncited* when its page carries no
    citation, yet it runs a command (`runShell`, `runCode`, `startSurface`) or opens one of your
    app's URLs (`goTo`, `httpRequest`, `checkLink`). A URL is your app's when it's relative, on
    `localhost`, on the config's `origin`, or built from a variable. An `httpRequest` that takes
    its URL from an OpenAPI description counts too. An outside site isn't code you can cite, so
    it doesn't count. Two places report uncited specs, and both name the fix and
    link to the citations page:
    * A run with `changed` or `related` warns once and lists them in `affected.uncited`. Each entry
      says whether this change touched the spec, so CI can require citations on new tests while
      existing ones only warn.
    * `doc-detective audit` counts them in a **Citations** summary row and lists them under
      **Specs without citations**, before its coverage guidance. With `--json`, they're in
      `citations`. If manni can't read them, the report leaves them out and warns. This adds to [ADR 01213](01213-static-coverage-audit.md)'s report. It
      still never exits `1`.

    The goal is a workflow where new tests carry citations, pull requests run with `--changed`,
    and a nightly full run catches what citations miss. Agents read these messages, so each one
    names the command that fixes it: `manni cite add <page>:<line> <file>:<lines>`.

### Interface

#### Config

Before: no keys.

After:

```json
{
  "changed": true,
  "related": ["src/routes/users.ts", "docs/install.md"]
}
```

| Key | Type | Default | Required | Effect |
|---|---|---|---|---|
| `changed` | `true` or a non-empty string (a git ref) | unset | no | Runs only specs affected by files changed since a base. `true` finds the base on its own. A string names the base. `false` is the same as unset. |
| `related` | `true`, or an array of strings, each `minLength: 1`, pattern `\S` | unset | no | Runs only specs affected by these files, matched at file level. `true` means the same as `changed: true`. A list combines with `changed` as a union. |

Schema descriptions:

* `changed`: ``Runs only the specs affected by files changed since a git base. `true` finds the base: the pull request's target branch in GitHub Actions or GitLab, else the remote's default branch. A string names the base, like `origin/main`. A spec is affected when a file it reads changed, or when its page cites source lines that changed.``
* `related`: ``Runs only the specs affected by these files, as if they had changed. Paths are relative to the working directory. `true` finds the changed files as `changed: true` does. Combines with `changed`.``

#### Flags

| Flag | Value | Effect |
|---|---|---|
| `--changed [ref]` | optional git ref | Sets `changed`: `true` when bare, else the ref. Help text: `Run only specs affected by changes since a git ref, or the pull request's base when no ref is given`. |
| `--related [files]` | optional comma-separated paths, given once | Sets `related`: `true` when bare, else the list, split on `,`, trimmed, empties dropped. Help text: `Run only specs affected by these files, or by the pull request's changes when no files are given`. |

`DOC_DETECTIVE_CONFIG='{"changed":true}'` sets it from the environment, under the usual precedence
([ADR 01165](01165-one-config-env-var-and-one-precedence-order.md)). There's no dedicated env var.

GitHub Action: `changed` and `related` inputs with the same names and values, passed through as
flags. The Action's docs say `actions/checkout` needs `fetch-depth: 0`, or a fetch of the base
branch, for `changed` to find its base. Online uses the same keys if it adds change-based runs.
Those changes land in their own repos.

#### Messages

| When | Stream | Text | Exit |
|---|---|---|---|
| Selection narrowed the run | stderr | ``Affected: running 4 of 27 specs, for 6 changed files since `origin/main`.`` | per results |
| Only `related` is set | stderr | ``Affected: running 4 of 27 specs, for 2 related files.`` | per results |
| A config file or setup spec changed | stderr | ``Affected: running all 27 specs, because `.doc-detective.json` changed.`` | per results |
| A setup page cites an encrypted source | stderr | ``Affected: running all 27 specs, because `docs/setup.md` cites an encrypted source.`` | per results |
| No file changed | stderr | ``Skipped: no files changed since `origin/main`.`` | `0` |
| Files changed, none affects a spec | stderr | ``Skipped: no specs are affected by 6 changed files since `origin/main`.`` | `0` |
| Not a git repository, or git missing | stderr | ``Warning: `changed` needs a git repository, and this isn't one. Running all specs.`` | per results |
| Auto-detected base not in the clone | stderr | ``Warning: couldn't find `origin/main` to compare against. Fetch it, for example with `fetch-depth: 0`, to run only affected specs. Running all specs.`` | per results |
| git can't list the changed files | stderr | ``Warning: Couldn't list the changed files, because git failed. Running all specs.`` | per results |
| manni can't load, or refuses the config or a manifest | stderr | ``Warning: Couldn't read citations with manni: manni.config.yaml: "collections" must be a list. Running all specs.`` | per results |
| A source in another repository | stderr | ``Warning: 1 page cites sources in another repository, so its specs always run.`` | per results |
| git can't return the patch | stderr | ``Warning: Couldn't read the changed lines, because git's output is too large. A citation matches any change to its file, so more specs may run than the change needs.`` | per results |
| Encrypted citation sources | stderr | ``Warning: 2 pages cite encrypted sources, so their specs always run.`` | per results |
| Uncited specs | stderr | ``Warning: 2 specs run commands or reach your app from pages that cite no source code, so `changed` runs them on every change: docs/install.md, docs/signup.md. Cite the code each one exercises, for example with `manni cite add <page>:<line> <file>:<lines>`, so `changed` can skip it when that code didn't change. See https://docs.doc-detective.com/docs/ci/citations.`` Lists five pages, then `and N more`. | per results |
| A named ref, from the flag or config, doesn't resolve | stderr | ``Error: Couldn't start the run: `changed` is `nosuchref`, which isn't a commit, branch, or tag in this repository.`` | `2` |
| Config `changed` or `related` malformed | stderr | The existing config-validation error. | `2` |

With `-q` or `-l silent`, the `Affected:` and `Warning:` lines are suppressed like other notices.
The `Skipped:` lines still print under `-q`, as verdicts do. Sometimes nothing ran because nothing was
affected. Then the terminal summary's `No tests were run.` line is followed by `This is because the
change affected none of the specs.` instead of the advice to check the input paths. The first-run
`No tests found here` hint doesn't print.

The ref is checked when the run starts, not when the flag is parsed, because it needs git. It's checked
before detection, so a bad ref fails even when there are no specs. One
consequence of an optional value: `--changed` takes the next argument as its ref when that argument
doesn't start with `-`. `doc-detective --changed docs` names a ref `docs`, which fails with the
error above. Put `--changed` last, or name the inputs with `-i`.

#### Output

When `changed` or `related` is set, the results JSON gains a top-level object. Other runs don't have
it.

```json
{
  "affected": {
    "base": "origin/main",
    "mergeBase": "3f9c2a1e7b0d4c5a6f8e9d0b1a2c3d4e5f607182",
    "changedFiles": ["docs/install.md", "src/routes/users.ts"],
    "relatedFiles": [],
    "all": null,
    "specs": 4,
    "runSpecs": 27
  },
  "summary": { "...": "unchanged, counting only the selected specs" },
  "specs": [ "...only the selected specs, plus beforeAll/afterAll" ]
}
```

| Field | Meaning |
|---|---|
| `affected.base` | The base as resolved, like `origin/main`. `null` when only a `related` list is set, or when git couldn't find the base or list the changes. It stays set when only the citations couldn't be read. |
| `affected.mergeBase` | The commit the diff ran from. `null` when `base` is. |
| `affected.changedFiles` | Changed paths, relative to the git root, with `/` separators, sorted. |
| `affected.relatedFiles` | `related` paths, relative to the working directory, with `/` separators, sorted. |
| `affected.all` | Why every spec ran, or `null` when selection narrowed the run. One of `"config"`, `"setup"`, `"no-base"`, or `"no-citations"`. |
| `affected.specs` | Main-phase specs selected. |
| `affected.runSpecs` | Main-phase specs in the filtered run before selection. |
| `affected.uncited` | Uncited specs (behavior 10). Each has `specId`, `page` (relative to the working directory, with `/` separators), `reaches` (the step types), and `changed` (whether this change touched the spec or a file it reads). Absent when the base or the citations couldn't be read. |

With `--shard`, the `shard` object counts the selected specs. `shard.runKey` covers only the selected
specs, not the base. Shards whose bases select different specs produce different keys, and
`doc-detective merge` rejects the mix. Shards whose bases differ but select the same specs merge,
because their reports cover the same run. The merged report keeps the shards' `affected` object when
they agree on its counts. So a merge of shards that all skipped exits `0`, as each of them did.

#### CLI ladder

```console
# 1. Minimal: in a pull request job, run only what the PR affects.
$ doc-detective --changed
Affected: running 4 of 27 specs, for 6 changed files since `origin/main`.   # stderr
...results for 4 specs...                                                     # stdout
# exit 0 (or 1 if a spec failed)

# 2. An explicit base.
$ doc-detective --changed origin/release-5

# 3. Locally, before pushing: compares against the default branch, uncommitted work included.
$ doc-detective --changed

# 4. Jest's spelling of rung 1.
$ doc-detective --related
Affected: running 4 of 27 specs, for 6 changed files since `origin/main`.

# 5. No git, or CI already knows the files.
$ doc-detective --related src/routes/users.ts,docs/install.md
Affected: running 2 of 27 specs, for 2 related files.

# 6. Both: the union.
$ doc-detective --changed --related src/generated/schema.json

# 7. With filters and shards: filter, then select, then shard.
$ doc-detective --spec api --changed --shard 2/3

# 8. Everything at once.
$ doc-detective --input docs,guides --config ci.json --spec api --test smoke \
    --changed origin/main --related src/schema.json --shard 1/2 \
    --concurrent-runners auto --reporters terminal,junit --json
{ "affected": { "base": "origin/main", "specs": 3, "runSpecs": 18, ... }, "shard": { ... }, ... }

# 9. Nothing affected.
$ doc-detective --changed            # the PR only touched README.md, which no spec reads
Skipped: no specs are affected by 1 changed file since `origin/main`.
# exit 0

# 10. A shallow clone: fails open.
$ doc-detective --changed
Warning: couldn't find `origin/main` to compare against. Fetch it, for example with `fetch-depth: 0`, to run only affected specs. Running all specs.

# 11. Usage errors.
$ doc-detective --changed nosuchref
Error: Couldn't start the run: `changed` is `nosuchref`, which isn't a commit, branch, or tag in this repository.
# exit 2
$ doc-detective --input nothing-here --changed
# the existing no-specs error, exit 2: the run is empty before selection
```

#### Programmatic API

`runTests(config)` honors `config.changed` and `config.related` like every other config key.
`doc-detective-common`'s `config_v3` schema and generated types gain both keys, and `report_v3`
gains the optional `affected` object. No new exports.

### Consequences

* Good: a docs PR runs only the pages it touched, with one flag and no configuration.
* Good: a code PR runs the procedures whose pages cite the changed lines. Authors get that by
  maintaining citations they already keep for manni's drift check.
* Good: every uncertain case (no git, shallow clone, encrypted source, config or setup change) runs
  more, and says why.
* Good: runs without `changed` or `related` are unchanged.
* Good: an uncited spec is never skipped. A missing citation costs time, not coverage.
* Bad: a cited procedure that also depends on code its page doesn't cite isn't selected when only
  that code changes. The docs must say plainly that change-based runs are a fast PR gate, not a replacement for
  full runs on the default branch.
* Bad: `--changed` saves time only as pages gain citations. A doc set with none runs every spec.
* Bad: CI checkouts are shallow by default. Until a workflow fetches its base, `--changed` runs
  everything and warns.
* Bad: selection is per page. A long page with one changed citation re-runs all its specs.
* Neutral: line-overlap matching re-runs specs when cited code only moved. Option H can tighten this
  later.
* Neutral: `beforeAll` and `afterAll` skip when nothing is affected, as with an empty shard.

### Confirmation

* Unit, `test/affected.test.js`, for the pure helpers in `src/core/affected.ts`:
  * Base resolution, for each environment-variable combination and an explicit ref.
  * Hunk parsing of `git diff -U0`, including renames, deletions, and pure-deletion hunks.
  * Line-range overlap against citation `lines`, in single-line and range forms.
  * Selection from a changed set over fake specs, for each dependency kind in Behavior 4, each
    run-everything trigger, encrypted sources, and an empty result. An uncited spec runs on a
    change that doesn't reach it, and a spec file cited through a manifest can skip.
* Unit, `test/affected.test.js`: every file field in the step, test, and spec schemas is tracked or
  listed as exempt.
* Stress, `test/affected-stress.test.js`: seeded random edits to a real git repository with 300
  specs. The edits insert, delete, replace, move, and rename, and leave the change uncommitted,
  staged, or committed. No spec may be skipped when its cited lines or files changed, and none may
  run when they didn't. A second test bounds the time to select from 5,000 citations.
* Unit, `setConfig`: bare `--changed` and bare `--related` set `true`, a `--changed` value sets the
  string, and a `--related` value splits, trims, and drops empties.
* Schema, `src/common/test/validate.test.js`: `changed` accepts `true`, `false`, and a ref, and
  rejects `""` and numbers. `related` accepts `true` and a list, and rejects `false`, `[]`, and whitespace-only items.
* Integration, `test/affected.test.js`: build a temporary git repository with a base commit and a
  change, then call `runTests` and the CLI. Assert the selected spec IDs, the `affected` object, and the
  dry-run plan. Assert the `Skipped:` exit `0` and its terminal summary, the config-change
  run-everything line, and the explicit-ref usage error. `findChanges` is checked against a real repository for
  committed, unstaged, and untracked changes, the `.doc-detective/` exclusion, and the no-git and
  no-base fallbacks.
* Fixtures, [test/core-artifacts/cli/affected.spec.json](../test/core-artifacts/cli/affected.spec.json)
  in the existing `cli` group, which the general bundle already runs. Each test runs one case of
  `affected.cjs`, which builds its own git repository under `.tmp/fixture-affected/`, changes files on
  a branch, and runs the real CLI there. That keeps each case deterministic and independent of the
  pull request's own diff. Permutations:
  * a spec file;
  * a tested page;
  * a `before` file;
  * an env file;
  * a cited source, with lines that changed and lines that didn't;
  * a bare pin with no `lines`;
  * a sidecar-held citation;
  * an uncited spec, which runs on a change that doesn't reach it;
  * an encrypted source, in every case;
  * the config file;
  * a setup spec, and one that cites an encrypted source;
  * a changed citation manifest;
  * a manni config that manni refuses;
  * nothing affected;
  * `--related` with files outside git, and bare;
  * a changed reference image, in a dry run;
  * a missing pull request base, and no git repository;
  * a named ref that doesn't exist;
  * `--changed` with `--shard`;
  * `--dry-run`.

  A `runTests` unit test covers a nested `includeSteps` chain through real files.

### Docs impact

Yes. This adds two config keys, two flags, an Action input pair, and a results object.

* Persona and journey: Priya, P1 (*Add doc testing to our CI*), as the PR-gate recipe. W2 (*Stop my
  procedures and screenshots from rotting*) links to it for citation-driven selection.
* Pages: a P1 section on running only affected tests in pull requests, including the
  `fetch-depth: 0` requirement and the "full runs on the default branch" caveat. Reference rows
  for `changed` and `related` in the config reference, and for both flags in the CLI reference.
  A citations page, `docs/ci/citations`. It covers where citations live, what to cite, and how
  `--changed` and `audit` report uncited specs. It also shows the rollout: `--changed` on pull
  requests, a citation check on new tests, and a nightly full run. The audit page links to it.

## Pros and Cons of the Options

### A. File references plus manni citations, at page level

* Good: no new authoring. References exist already, and citations are maintained for drift.
* Good: covers both docs changes and code changes.
* Good: shares one vocabulary with manni, so one pin serves drift checks and test selection.
* Bad: code changes select only cited procedures.
* Bad: page-level selection over-runs long pages.

### B. `dependsOn` globs

* Good: globs cover broad dependencies in one line.
* Bad: a second, Doc Detective-only way to say what a citation already says.
* Bad: no line precision, and globs drift as code moves.

### C. Coverage-traced impact

* Good: needs no declarations.
* Bad: needs a stored map from a previous full run, with rules for when it's stale.
* Bad: mapping a touched URL back to source files needs per-framework route knowledge.

### D. Status quo: CI path filters

* Good: nothing to build.
* Bad: coarse, hand-maintained, and needs docs organized to match code.

### E. `--changed [ref]` detects, `--related <files>` lists

* Good: each flag has one meaning.
* Bad: a bare `--related`, the Jest habit, is a usage error.

### F. Both flags auto-detect when bare

* Good: either flag works in a PR with no value, whichever tool the user comes from.
* Good: `--related` with files still works without git.
* Bad: two names for one behavior when bare, and help text that has to explain the overlap.

### G. Diff-hunk overlap

* Good: answers what this change touched, from `git diff` alone.
* Bad: code that only moved triggers a run.

### H. manni `classifyCitation`

* Good: code that only moved doesn't trigger a run.
* Bad: reports drift since the pin was written, not what this change touched.
* Bad: classification reads git history per citation, which is slower on large doc sets.

### K. Doc Detective's own reader

* Good: nothing to install.
* Bad: a second implementation of rules that manni owns and changes.
* Bad: where the two differ, a spec can be skipped that manni would say is cited, or the reverse.

### L. manni's published functions

* Good: one set of rules, so `--changed` and `manni cite check` agree.
* Good: picks up new manni features, such as sources in another repository.
* Bad: the first run that needs it installs about 100 MB, which took 12 seconds here.
* Bad: a manni major version can change the functions, so Doc Detective pins the version it calls.

### I. Select an uncited spec only when its files changed

* Good: `--changed` is fast from day one, with no citations.
* Bad: a code change skips every uncited spec that drives your app, with only a warning.

### J. Always run an uncited spec

* Good: a missing citation never costs coverage.
* Good: each citation an author adds makes runs faster, which rewards the rollout.
* Bad: no speed-up until pages carry citations.
