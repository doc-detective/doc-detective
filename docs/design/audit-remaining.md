# Design: The rest of `doc-detective audit`

Status: **proposed** (2026-12-18). Plans what's left of item 5.3 in [v5-rollout.md](v5-rollout.md) and tracks
[#959](https://github.com/doc-detective/doc-detective/issues/959). It builds on [coverage.md](coverage.md) and
[ADR 01213](../../adrs/01213-static-coverage-audit.md). Persona: Wren (W1), with Priya (P1) for the run and CI parts.

## Recommended order and decisions needed

| Order | Piece | Size | Why here |
|---|---|---|---|
| 1 | [Broken links](#1-broken-links), offline file checks first, then `--check-links` | S, then M | Independent, smallest, and the most-asked check. The offline half needs no network and stays deterministic |
| 2 | [Coverage from run results](#2-coverage-from-run-results) | L | The foundation. Verification and the rot ranking read its output |
| 3 | [Coverage in verification](#3-coverage-in-verification) | S | Small once piece 2 exists. It also finishes rollout item 0.4, which hasn't shipped |
| 4 | [Rot ranking](#4-rot-ranking) | M | Consumes every other signal, so it goes last |

Pieces 1 and 2 don't depend on each other and can run in parallel. Each piece ships with its own ADR, red-to-green
tests, fixtures under `test/core-artifacts/audit/`, and a docs change. Pick each ADR number at merge time.

Decisions I need from you:

1. **Rot ranking without a score.** [coverage.md](coverage.md) rules out a combined score. Recommended: rank by
   ordered tiers (broken, then drifted, then stale), each page showing its reasons, with no number. The alternative
   is a weighted score, which contradicts that rule.
2. **Network link checks.** Recommended: opt-in through `--check-links` and `audit.checkLinks`. Offline file checks
   are on by default. The alternative is checking by default, which breaks ADR 01213's "nothing runs" promise and
   makes `audit` slow and flaky.
3. **Exit code for broken links.** Recommended: unchanged, so `audit` still exits 0 whenever it prints a report.
   A gate would come later as a ratchet, as coverage.md proposes. The alternative is exiting 1 when a link is
   broken.
4. **Run coverage on by default.** Recommended: on for any run that has doc inputs, with `coverage: false` to turn it
   off. It costs about 300 ms and loads the tagger. The alternative is opt-in, which hides it from the Action's job
   summary.
5. **Coverage in the `verified-by` entry.** Recommended: first gate `verification.write: true` on run coverage
   (item 0.4), with no new keys. Then propose a `coverage` key to manni's shared vocabulary. Writing an
   unregistered key now would fork that vocabulary.
6. **Fragment links (`page.md#heading`).** Recommended: out of the first version, because each site generator slugs
   headings differently. The alternative is GitHub-style slugs, configurable.

## Where things stand

5.10.0 and 5.11.0 shipped the static view. `audit` reports untested procedure steps and images no `screenshot` step
produces. It also counts code-block, link, and page coverage, with guidance and `--json`. The code is in `src/audit/`:

| File | Role |
|---|---|
| `index.ts` | `runAudit`: detection, the cross-file `CoverageIndex`, the summary, text and JSON output, citations |
| `coverage.ts` | `computeCoverage`: one file's items and states, read from detected steps only |
| `procedures.ts`, `tagger.ts` | Procedure lists, by tier |
| `guidance.ts` | Per-syntax fix-it templates |

Facts this plan relies on:

- `computeCoverage` decides every state in `stateOf`, from `running(own)`. That's the one place a step result has to
  enter for run coverage.
- A link item is testable only when it's absolute, or relative with `origin` set. On this repository's docs, 32 of
  750 links are testable. Most of the rest are relative links to other pages, which nothing checks.
- `checkLink` is a portable action (`src/core/portable/actions/checkLink.ts`). It takes `{ config, step, host }` and
  already handles redirects, retries, `Retry-After`, bot protection, and status codes
  (ADRs 00142, 00151, 00152, 01121).
- Report steps keep `location` and `result` per context, and `report_v3` validates at runtime
  (ADRs 01149, 01186).
- Run history exists. Each run writes `<outputDir>/.doc-detective/runs/<runId>/testResults.json`, and ADR 01244
  finds the previous one.
- Citations exist. `loadCitations` and `findChanges` in `src/core/affected.ts` know which source files a page cites
  (ADR 01295).
- Item 0.4 of the rollout plan hasn't shipped. `applyVerifiedMarkers` declares a page under `write: true` when its
  spec passes, so a page whose only step is a passing `checkLink` still gets `verified-by`.

## 1. Broken links

### Design

Two checks, each an additive field on link items. A link's coverage `state` doesn't change. Whether it works is a
separate fact.

**Offline file checks, on by default.** A relative link with no scheme, and no `origin` set, is read as a file
path:

1. Drop the query and fragment, then decode it.
2. Resolve it against the linking file's folder. A root-relative link (`/docs/x`) has no folder to resolve against,
   so it stays unchecked. See open question 2.
3. Try the path as written, then with each extension of the file's own `fileType`, then as a folder with an
   `index.<ext>` file.
4. If nothing exists, the link is broken: `target not found`.

This is deterministic and needs no network, so it keeps ADR 01213's contract. It turns most of the 718 untestable
links on this repository into checked ones.

**Network checks, opt-in.** With `--check-links` (config: `audit.checkLinks: true`), every testable http(s) link is
checked once:

- Links are de-duplicated by `canonicalUrl`, so 40 links to one page make one request.
- Each request calls the portable `checkLink` with a synthesized `{ checkLink: { url } }` step and the run's config.
  Status codes, timeouts, headers, and backoff all match a real `checkLink` step. No second link checker.
- At most 8 requests run at once, and requests to one host run one at a time. That keeps `audit` polite to docs
  hosts that rate-limit, which ADR 00152 already deals with.
- Links inside `test ignore` regions aren't checked. A link a `checkLink` step covers is still checked, since
  `audit` runs no steps.

### CLI and schema surface

- `audit --check-links`, overriding a new `audit.checkLinks` boolean in `config_v3` (default `false`). It follows the
  flag-to-config pattern in [CLAUDE.md](../../CLAUDE.md). The `audit` object is new, and it gives later audit knobs a
  home.
- JSON, additive. A link item gains `check: { status: "ok" | "broken" | "unchecked", reason?, statusCode? }`.
  `summary.links` gains `checked` and `broken`.
- Text. The links row gains `, N broken`. A "Broken links" section lists `path:line  url  reason`, before the
  guidance block.
- Exit codes don't change (decision 3).

### Fit with existing ADRs

- **01213.** The offline check is static, like the rest of `audit`. The network check amends the "nothing runs"
  promise, so it's opt-in, and the new ADR says so.
- **00142, 00151, 00152, 01121.** Reused through the portable action, not copied.
- **01146.** `--json` changes only by adding fields.

### Effort

- Offline: S, about 2 to 3 days. A resolver in `src/audit/links.ts`, unit tests per format, and fixtures with good and
  broken relative links in Markdown, MDX, AsciiDoc, HTML, and DITA.
- Network: M, about 3 to 5 days. The queue, the config key, and fixtures against the local test server on port 8092:
  a 200, a 404, a redirect, and a slow route.

### Risks

- **Site routes aren't files.** A docs site can serve `get-started/first-test` from
  `pages/docs/get-started/first-test.mdx`, or rewrite paths in its config. The extension and `index` tries cover
  common cases. When the link really is a route, the fix is to set `origin` and use `--check-links`.
- **Flaky external sites.** A 403 from a bot wall reads as broken. The retry and user-agent handling from ADR 00152
  helps, and the reason text shows the status, so a writer can judge.
- **Secrets in URLs.** Output is already masked. Request URLs aren't logged above `debug`.

### Open questions

1. Should the offline check also read a link's fragment? See decision 6.
2. Should root-relative links resolve against a configurable docs root, such as `audit.linkRoot`? Proposed: not
   until a user asks. `origin` plus `--check-links` covers them now.

## 2. Coverage from run results

### Design

After a run, the same calculation uses step results, so "has a step" becomes "covered" or "failed".

**One engine.** `computeCoverage` gains an optional `resultOf(step)` input. Without it, states are the static ones
`audit` reports today. With it, `stateOf` reads the results, checking states in this order:

| State | Meaning |
|---|---|
| `failed` | A counting step in the item failed in any context |
| `covered` | Its counting steps passed or warned in every context that ran them |
| `ignored` | As today |
| `inTest` | Inside a test region whose test passed in every context |
| `skipped` | Its steps were all skipped, which includes unsafe steps and steps after an earlier failure |
| `untested` | No step belongs to it |

`navigationOnly` keeps its meaning. The cross-file `CoverageIndex` is built from result steps. So a standalone spec's
passing `checkLink` credits a link on a page, as it does statically.

**Where it runs.** In core, after results are final and before reporters and verification write-back. Each
qualified doc file is read once more. That's the same read `audit` does, and it happens before write-back edits the
file. Results group steps by file and `location.startIndex` across contexts.

**Filtered runs.** `--test`, `--spec`, and `--changed` run part of the docs. Coverage then covers only files that had
a spec in the run, and says so with `scope: "filtered"`. It never reports an unrun file as untested.

**Shards.** A file's inline tests form one spec, so one shard owns each file. Each shard computes coverage for its
own files. `doc-detective merge` concatenates `files` and recomputes `summary`. Cross-shard credit is lost: a
standalone spec in shard 1 can't credit a link on a page in shard 2. The merged report says which shards it combined
(ADR 01276). If this matters in practice, merge can recompute from the merged results when it can read the sources.

### CLI and schema surface

- **Config.** `coverage: boolean` in `config_v3`, default `true` (decision 4). No CLI flag at first. A config key
  reaches the same code, and `DOC_DETECTIVE_CONFIG` sets it for one run.
- **`report_v3`.** An optional, additive `coverage` object:
  `{ scope: "full" | "filtered", summary, files: [{ path, fileType, measured, items }] }`. `summary` uses the
  `audit --json` shape, with `covered` and `failed` in place of `hasStep`. The schema defines it once under
  `$defs/coverage`, and `audit --json` validates against the same definition, so `audit` output gains a schema.
- **Reporters**, all through `src/reporters/model.ts` (ADR 01180):
  - Terminal: one line before the verdict, such as
    `Coverage: 8 of 42 procedure steps covered, 2 failed, 6 inside a passing test.`
  - Markdown, which feeds the Action's job summary, gets a "Coverage" table by kind. Failed and untested procedure
    steps follow, capped at 50, with a count of the rest.
  - HTML: the same table and lists.
  - JUnit and Cucumber: nothing. Neither format has a place for it.
- **Docs.** A "Coverage after a run" section on the audit page, and the `coverage` object in the report reference.

### Fit with existing ADRs

- **00035 and 00103.** One engine: detection and `computeCoverage`, nothing parallel.
- **01149 and 01186.** Additive and optional, and every report still validates.
- **01180.** Reporters read one model.
- **01275 and 01276.** Shard and merge rules as above.
- **01299.** Coverage stays out of the portable core and the widget, because the tagger stays out of browsers.

### Effort

L, about 1.5 to 2 weeks:

- The `resultOf` refactor, with golden tests on the create-your-first-test example from coverage.md.
- The schema and the generated types.
- Three reporters.
- Filtered-run and merge handling.
- Fixtures, plus focused `it(...)` cases in `test/core-core.test.js` for the report object, since a fixture can't read
  its own report.

### Risks

- **Report size.** Every link and code block becomes an item. A 750-link site adds roughly 100 KB of JSON. That's
  acceptable, but the markdown reporter must cap its lists so the job summary stays under GitHub's limit.
- **Run time.** Loading the tagger and parsing each file again adds a few hundred milliseconds. Measure it on this
  repository's docs, and keep it lazy so spec-only runs pay nothing.
- **Location drift.** If a step's `startIndex` doesn't match the file read afterward, credit lands on the wrong item.
  Read before write-back, and test that offsets match, as `audit-coverage.test.js` already does for tests.

### Open questions

1. Should `inTest` survive a failed test as `untested`, or become `failed`? Proposed: `untested`. The failing step
   already shows as `failed` on its own item, and blaming its neighbors overclaims.
2. Should run coverage compare with the previous run, such as "covered dropped by 3"? Proposed: not yet. It's the
   first step toward the ratchet coverage.md defers.

## 3. Coverage in verification

### Design

Two steps, in order.

**Step A: honest declarations (rollout item 0.4).** Under `verification.write: true`, a page is declared only when
run coverage shows a `covered` item that isn't `navigationOnly`. A page whose only passing steps are `goTo` or
`checkLink` isn't declared, and the log says why at `info`. Pages that declare their own entry keep working, since
the author made that claim. This needs no new keys.

**Step B: coverage on the entry.** Once manni's shared vocabulary has a key for it, the writer fills it next to
`passed`, for example `coverage: "8/10 procedure steps"`. The value counts procedure steps on that page from the same
run. It changes only when coverage changes, so it doesn't add write-back churn.

Rejected: putting coverage in the badge text. A badge that changes with each run rewrites the page and opens a PR,
which is the churn the rollout plan already warns about.

### CLI and schema surface

- Step A: no new surface. The `verification.write` description in `config_v3` gains one sentence.
- Step B: no Doc Detective schema change. The key belongs to manni's vocabulary, and pages are free text.
- Docs: the "Last verified on" page explains what a declaration now requires.

### Fit with existing ADRs

- **01140 and 01141.** Step A narrows when `write: true` declares. A new ADR amends 01140's rule 1. Badges
  (01141) are unchanged, because an author opts each one in.
- **manni vocabulary.** Step B waits on a manni proposal. The port in `src/core/verification.ts` follows manni's
  rules, so the key has to land there first.

### Effort

- Step A: S, about 2 days. Temp-file tests, the pattern ADR 01140 uses.
- Step B: S on this side, after the manni proposal is accepted.

### Risks

- Step A changes behavior for `write: true` users. Pages that used to be declared aren't. The change is a `fix`
  commit, and the info log names each skipped page.

### Open questions

1. Should step A require more than one covered item, such as every procedure step covered? Proposed: no. That's a
   coverage gate, which coverage.md defers. One real check is the honest minimum.

## 4. Rot ranking

### Design

A list of the pages most likely to be out of date, with the reason for each. No score (decision 1).

**Signals.** Each is deterministic for a given checkout and run folder:

| Signal | Source |
|---|---|
| A test on the page failed in the last run | The newest `testResults.json`, found as in ADR 01244, or `--results <path>` |
| A link on the page is broken | Piece 1 |
| A source file the page cites changed after the page was last verified, or last changed when it was never verified | Citations (ADR 01295) and `git log` |
| Days since `last-verified`, or since the page's last commit when it has none | Front matter (ADR 01140) and `git log` |
| Untested procedure steps | Coverage, from the last run when there is one, else static |

**Tiers.** A page's tier is the first that matches:

1. **Broken:** a failed test or a broken link.
2. **Drifted:** cited code changed after the page's last verification or change.
3. **Unverified:** untested procedure steps and no `last-verified` date.
4. **Stale:** everything else, oldest first.

Within a tier, pages sort by age, oldest first, then by untested steps, then by path. The order is stable, and
every input is visible, so a writer can see why one page outranks another.

**Git.** One `git log --name-only` walk collects the last commit date per file, rather than one call per page. A
shallow clone has wrong dates, so `audit` checks `git rev-parse --is-shallow-repository`. When it's shallow, `audit`
drops the age signals and warns, and the docs tell CI users to fetch full history. Without git, the age signals are
dropped and the other tiers still apply.

### CLI and schema surface

- Text: a "Most likely out of date" section, the top 10 pages, each with its tier and reasons. `--rot <n>` sets the
  count. `--rot 0` hides it.
- JSON: a top-level `rot` array of
  `{ path, tier, reasons: [{ kind, detail }], lastVerified?, lastChanged?, untested }`, sorted, with every page in it.
- `--results <path>` picks the run to read, as `--compare-to` resolves paths. The default is the previous run, if any.
- Config: `audit.rot` for the count. There's no config key for `--results`, because it names one run's file.

### Fit with existing ADRs

- **coverage.md "no combined score".** Kept. Tiers are an order of named reasons, not weights.
- **01213.** Still static and deterministic: git and the run folder are local inputs. Exit codes don't change.
- **01244.** Reuses its resolution of the previous run.
- **01295.** Reuses `loadCitations`. When manni isn't available, the drift tier is empty and the warning says so, as
  the citations row does today.

### Effort

M, about 1 week. Signal gathering behind injectable `git` and file readers (as `affected.ts` already does), unit tests
on synthetic histories, and fixtures that assert shape, not order. Real git dates in CI aren't stable, so the
ordering lives in unit tests.

### Risks

- **Shallow CI clones**, handled above.
- **Front matter only.** `last-verified` comes from front matter and `meta` statements, so a format with neither only
  ever gets git dates.
- **Big repositories.** One `git log` walk over years of history can take seconds. Limit it to the audited paths.

### Open questions

1. Should a page with no tests and no citations rank at all, or sit in a separate "not tracked" count? Proposed: it
   ranks in Stale by git age, because an untouched, untested page is exactly what rot means.
2. Should the ranking read more than one past run, such as "failed 3 of the last 5"? Proposed: not yet. One run
   keeps the inputs obvious.

## Not in this plan

- **A coverage gate,** for the reasons in coverage.md.
- **More procedure sources,** coverage.md rollout step 4.
- **Serving coverage over MCP and `llms.txt`,** the verified-answers bet. It reads the `report_v3` object from
  piece 2.
- **The v2 schema `runCoverage` leftovers,** which #888 removes in 6.0.
