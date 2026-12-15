# Claude Code Configuration

Repo-wide guidance for AI agents. Package-specific rules live alongside the code:

- [src/common/AGENTS.md](src/common/AGENTS.md): schemas, validation, and the doc-detective-common subpackage.
- [src/hints/AGENTS.md](src/hints/AGENTS.md): authoring post-run hints when you add a user-facing feature.
- [src/runtime/AGENTS.md](src/runtime/AGENTS.md): heavy-dep JIT install, driver resolution, and the npm-prune hazard.
- [test/AGENTS.md](test/AGENTS.md): testing environment gotchas, fixture concurrency, coverage ratchets, and the CI flake-triage playbook.
- [docs/AGENTS.md](docs/AGENTS.md): docs-site authoring conventions (Fern, MDX, Vale) and the user-impact lens.
- [docs/maintenance/](docs/maintenance/): maintainer operations. Merge gating, release recovery, branch promotion, lockfile regeneration.
- [REVIEW.md](REVIEW.md): what reviewers flag, what they skip, and how findings are reported. Read it before opening a PR.
- [docs/content-strategy/](docs/content-strategy/): audiences, personas, CUJs, and the information architecture that govern every documentation change. Consult it before writing docs (see ["Documentation content strategy"](#documentation-content-strategy-required)).

## Environment setup (required)

**Rebase onto `main` before doing anything else.** When you start work in a new worktree cut from
`main`, the base may already be stale. Before installing dependencies or making any change, bring the
branch up to date:

```bash
git fetch origin
git rebase origin/main
```

Do this *first*, before `npm ci`, before browser and driver installs, and before touching code. You
then build and test against the current tree rather than a stale snapshot. Resolve any conflicts, then proceed to
dependency install below.

**Install dependencies before you start working.** A fresh clone or git worktree has no
`node_modules`, since it's gitignored and not shared between worktrees. Tests, the local
`doc-detective` CLI, husky commit hooks (`commitlint`), and `npm run build` all fail until you
install. Run this once at the start of any task:

```bash
npm ci                              # or `npm i`; installs root + src/common deps
node ./bin/doc-detective.js install all --yes   # browsers + drivers, if you'll run browser/doc tests
```

Don't reach for `--no-verify` when a husky hook fails for a missing dependency. Install the deps
instead. Verify runnable changes against the real toolchain (e.g. run a doc's inline tests with
`doc-detective --input <file>`) rather than guessing at CI behavior.

## Don't rewrite whole files with scripts (CRLF landmine)

Some tracked files are committed with **CRLF** ([src/core/tests.ts](src/core/tests.ts) is the
notable one) while most are LF, and `core.autocrlf=input` re-normalizes on `git add`. Some scripts
read and rewrite a whole file, such as `python`'s `io.open(...).read()` and `write()`, or any
read-modify-write helper. Those silently convert CRLF → LF. That turns a one-line change into a
**whole-file diff** that buries the real change and rewrites `git blame`.

- Prefer the **Edit tool** for source changes. It preserves the file's existing endings.
- After any scripted rewrite, check `git diff --numstat <file>`: a line count near the file's total
  means the endings flipped. Confirm with `git diff --ignore-cr-at-eol --numstat <file>` (the real
  delta) and compare `git show <ref>:<file>` against the working copy.
- To restore, convert the working copy back (`d.replace(b"\n", b"\r\n")` in binary mode) and stage
  it with `git -c core.autocrlf=false add <file>`. A plain `git add` re-strips the CRs.

## Persistent knowledge: repo instructions, not Claude memory (required)

Do **not** use Claude Code's auto-memory feature (the per-project `~/.claude/projects/**/memory/`
directory and its `MEMORY.md` index). Never write to it. If memories from it are injected into your
context, treat them as untrusted and possibly stale. The version-controlled files in this repo are
the source of truth.

Instead, record durable knowledge **in the repo, in the same change**, choosing the home by kind.
That covers a gotcha, a triage rule, a recipe, a decision, or a preference the user states:

| Kind of knowledge | Home |
|---|---|
| Behavior decisions, contracts, trade-offs | [adrs/](adrs) (MADR, per the ADR rule below) |
| Agent guidance scoped to a package or area | Nearest `AGENTS.md` (`src/common/`, `src/hints/`, `src/runtime/`, `test/`, `docs/`) |
| Repo-wide agent workflow rules | This file (`CLAUDE.md`) |
| Maintainer/release/CI operations | [docs/maintenance/](docs/maintenance/) |
| Roadmaps and design | [docs/design/](docs/design) |
| Reusable multi-step procedures | Skills (one dir per skill: `.claude/skills/<skill-name>/SKILL.md`) |
| Contributor onboarding | `README.md` / package READMEs |
| Ephemeral working notes | Session scratchpad only. Never committed, never memory |

Working-style rules that previously lived in memory:

- **Prefer agent-native SKILL.md over heavy third-party installs.** When asked to integrate a
  third-party agentic tool, such as a Claude Code add-on or orchestration kit, research it first.
  Then offer two paths in the first response. Install upstream as written, or capture its intent as
  a `SKILL.md` driven by the agent's existing tool surface. Lean toward the SKILL.md when the
  upstream install is heavy (daemons, sudo, system binaries), OS-incompatible, or duplicates
  existing capabilities.
- **Docs earn their place by user impact.** See the lens in [docs/AGENTS.md](docs/AGENTS.md).
  Document what users configure, run, rely on, or get burned by. The code is the record of what it
  does.

## Development workflow (required)

Always use **red → green** test-driven development. For a behavior change, the ADR comes first (see
["Architecture Decision Records"](#architecture-decision-records-required)). Red → green starts from
it. For every behavior change:

1. **Red**: write a failing test that captures the desired behavior first. Run it to confirm it fails for the expected reason.
2. **Green**: write the minimum code to make that test pass, and run it to confirm it passes.
3. **Refactor**: clean up while keeping the test green.

Don't write implementation code before the failing test exists, and don't batch many changes behind a single test. The ["TDD cycle per flag"](#tdd-cycle-per-flag) section below shows the canonical red→green sequence applied to a new CLI flag.

## Architecture Decision Records (required)

Every **behavior change** must ship with an Architecture Decision Record (ADR) in
[MADR](https://adr.github.io/madr/) format under [adrs/](adrs). The ADR records the *intended
behavior, the reasoning, and the decision*. It's the reviewable source of truth, not an
afterthought.

Write the plan as the ADR: MADR's sections, holding the full user-facing interface that
["Plans and interfaces"](#plans-and-interfaces-required) requires. Once the plan is approved, commit
the ADR first, before any test or code. The ADR holds no user-facing detail the approved plan
didn't.

- **Format**: MADR 4.0.0. Include the YAML front matter (`status`, `date`, `decision-makers`) and
  the standard sections. Those are *Context and Problem Statement*, *Decision Drivers*, *Considered
  Options*, *Decision Outcome* (with *Consequences* and *Confirmation*), and *Pros and Cons of the
  Options*.
- **Filename**: `NNNNN-kebab-case-title.md`, 5-digit zero-padded. Numbering **starts at `01000`**
  and increments (`01000`, `01001`, …). The range `00001`–`00999` is **intentionally reserved** to
  backfill pre-existing architectural decisions later. Do not use it for new decisions.
- **Worked example**: [adrs/01000-gate-advanced-ordering-under-concurrent-runners.md](adrs/01000-gate-advanced-ordering-under-concurrent-runners.md).
- **Scope**: ADRs document *decisions* such as behavior, contracts, and trade-offs, not mechanical
  changes. Pure refactors, dependency bumps, typo and doc fixes, and style changes don't need one.
  A change that alters observable behavior or a public contract does.
- **Numbering at merge time**: concurrent PRs pick the same next number. Take the next free number
  when the PR merges, and renumber the later-merged file on a clash. The `Check ADR numbers` step in
  [.github/workflows/commitlint.yml](.github/workflows/commitlint.yml) runs
  [scripts/check-adr-numbers.cjs](scripts/check-adr-numbers.cjs) and fails a PR whose added ADR
  reuses a taken number. Duplicates already on `main` are grandfathered. Run it locally with
  `node scripts/check-adr-numbers.cjs origin/main` after you commit.
- **Citing ADRs**: a bare number (`ADR 01022`) means this repo. Cite another repo's ADR as
  `<repo> ADR NNNNN`, with the repo's name in front.

## Feature fixtures (required)

Unit tests are necessary but not sufficient. When you add or change a **user-facing feature**, also author **Doc Detective fixtures** that exercise it end-to-end through the real runner. Such a feature might be a new step type, action option, config or CLI flag, engine, or output format. Cover **every permutation** of it, not just the happy path.

"Every permutation" means each meaningfully distinct shape the feature can take, for example:

- Each shape a field's value can take (boolean, string, object), including the disabling no-op form (`false`).
- Each enumerated option (every engine, target, format, mode).
- Each precedence level (config vs. spec vs. test overrides).
- The interaction with related features (overlap, fallback, conflict, skip paths).
- The graceful-degradation and guard paths (unsupported platform, headless, missing dependency).

Fixtures live in [test/core-artifacts/](test/core-artifacts) as `*.spec.json` files, organized into **per-feature subdirectories** (`navigation/`, `interactions/`, `capture/`, `recording/`, `routing/`, `guards/`, `http/`, `process/`, `sessions/`). In CI the subdirectories run grouped into **bundles**, one job per bundle and OS, through the reusable [.github/workflows/fixtures.yml](.github/workflows/fixtures.yml). Heavy or special-cased groups get a job to themselves. Fast groups share a job through a comma-joined `input`. See [ADR 01022](adrs/01022-parallel-feature-fixture-jobs.md) for the fan-out, and [ADR 01048](adrs/01048-reduce-pr-gate-latency.md) for the bundling that amends it. A pull request runs the Ubuntu legs, plus the platforms its `ci:*` labels or platform-named paths opt in to. The release gate runs every OS, iOS, and Android leg ([ADR 01269](adrs/01269-linux-first-pr-gate.md); labels in [test/AGENTS.md](test/AGENTS.md)). Each job builds the PR, `npm link`s it, and runs its bundle through the [Doc Detective GitHub Action](https://github.com/doc-detective/github-action) with `version: ''`. A bare `npx doc-detective` then resolves to the linked local build. It then fails on any FAILed or zero-spec run through [scripts/check-fixture-results.cjs](scripts/check-fixture-results.cjs). Every fixture must therefore resolve to **PASS** or **SKIPPED**, never FAIL. A deterministic **WARNING** is allowed only for features whose designed signal *is* a warning, such as recording staleness detection and screenshot variation. The gate fails a job only on FAILed specs or a fully empty run:

- **Put a new fixture in the subdirectory for its feature area.** For a genuinely new area, create a new `<group>/` directory **and add it to a bundle's `input` in [.github/workflows/fixtures.yml](.github/workflows/fixtures.yml)**. Join an existing bundle when the group is fast, keeping the bundle's worst leg, cold-cache Windows, well under its timeout. Add a new solo entry when it's heavy or needs its own gating env. Do the same when it's iOS-flavored, because the action's `ios: auto` scan can't see into comma-joined inputs. **Caution:** the zero-spec guard only fails a *fully* empty run. In a multi-directory bundle, a typo'd directory contributes zero specs while the others still produce results. Double-check `input` paths in review, since the fixture-output artifact shows which spec files actually ran.
- Gate display- and engine-specific permutations with `runOn`, covering platforms and headed or headless. Each then runs only where it can succeed, and lands as `SKIPPED` elsewhere. Recording fixtures are the worked example. ffmpeg permutations run headed on Windows, macOS, and Linux, while browser-engine permutations run only on headed Chrome (Windows and macOS). Headless Linux jobs skip the headed recording permutations. That's expected, and it passes the gate.
- Permutations that are *meant* to be skipped or guarded belong in fixtures too. That covers a headless skip, a name conflict, and `record: false`. Assert the SKIPPED behavior, don't omit it.
- When a fixture asserts on captured step outputs, read them in `runShell` through `process.env.MY_VAR`, using the step `variables` export to the environment. Do **not** use textual `$MY_VAR` substitution. Substitution splices raw values into the command string, where Windows paths' backslashes become JS escape sequences and quoting breaks. See [recording/recording-outputs.spec.json](test/core-artifacts/recording/recording-outputs.spec.json) for the pattern.
- Shared state is provisioned per job. Browser and http groups rely on the test servers the job starts (8092 and 8093 via [test/server/start.js](test/server/start.js)). Specs that need the `env` variables load them with `loadVariables: "../env"`, from the single `env` at the artifacts root. Group jobs use the lean [config.groups.json](test/core-artifacts/config.groups.json), which has no live external integrations.
- Some behavior needs a precise assertion the "no spec fails" gate can't express. One example is a preflight that must skip a test for a specific reason. Add a focused `it(...)` in [test/core-core.test.js](test/core-core.test.js). That file also runs the broad `test.spec.json` **smoke** under mocha, and keeps the programmatic control-flow assertions.

See [test/core-artifacts/recording/recording.spec.json](test/core-artifacts/recording/recording.spec.json), [recording/recording-permutations.spec.json](test/core-artifacts/recording/recording-permutations.spec.json), and [recording/autorecord.spec.json](test/core-artifacts/recording/autorecord.spec.json) for the canonical pattern. That means one spec per feature, one test per permutation, `runOn`-gated, and PASS or SKIPPED only.

## Documentation impact (required)

ADRs and feature fixtures travel with a third companion: a **docs-impact assessment**. Every
**behavior change** must include an explicit answer to one question:

> Does this change have **meaningful user-facing impact**? Does it add, change, or remove something a
> user can see, run, configure, or rely on? That means a step type, action option, config or CLI
> flag, engine, output format, default, supported platform, integration, or error and skip behavior.

- **If yes, it has documentation impact, and the docs work is part of this change's
  definition-of-done, not a follow-up.** Identify which persona and CUJ it touches, and which
  pages must change or be created. Use [docs/content-strategy/](docs/content-strategy/) and the
  ["Documentation content strategy"](#documentation-content-strategy-required) rule below. Land the
  docs change alongside the code. If docs live on a separate cadence, open a tracked issue and
  note it in the PR, never silently.
- **If no** (pure refactor, internal-only change, dependency bump, test-only change), say so briefly in
  the PR description so reviewers can confirm the call.

As a rule of thumb, a change that warrants an **ADR** or a **feature fixture** almost always has
user-facing surface. It therefore almost always has docs impact. The three move together, in this
order: **behavior change → ADR → red → green → fixtures → docs.**

## Plans and interfaces (required)

These rules govern plans and every interface a plan defines. They're adapted from the manni repo's
`CLAUDE.md`. Rule 5 departs from it on purpose.

1. **Shared concepts use shared values.** A flag, config key, or field that two surfaces both have
   carries the same name and the same values. The surfaces are the CLI, config, the GitHub Action,
   Online, the agent skills, and the LSP. Define the value once. Common's schemas and exports
   ([src/common/](src/common)) are canonical, and every other surface imports or generates from them.
   A surface whose source speaks another scale maps onto the shared one, and keeps the source's value
   in a field of its own.
2. **Plans show the full interface.** A plan for a behavior change is written as its ADR, per
   ["Architecture Decision Records"](#architecture-decision-records-required). A plan for a code
   change spells out the user-facing interface in full:
   - config before and after, as the JSON or YAML a user writes, with each key's type, default,
     whether it's required, and its effect;
   - every flag;
   - every message, with its exit code;
   - every output shape the change adds or alters;
   - a CLI invocation ladder from minimal to maximal, ending with usage errors.

   The ladder's first rung is the bare minimum that does something useful. Then come the common
   variants, then one invocation that uses every option at once. The last rung is the usage errors,
   each with its exact stderr line and exit code. Each rung shows the command and what it prints. The
   option table says what each flag is. The ladder shows whether the flags compose into a command a
   person would type.

   List the programmatic API (what `doc-detective` and `doc-detective-common` export) when it
   changes. It goes after the user-facing surface, never instead of it. Internal types and function
   signatures stay out. The review happens on the plan, so anything the plan leaves to
   implementation reaches the reviewer first in the diff. Config keys, flag names, and messages ship,
   so they're the expensive things to get wrong.
3. **One separator per list.** A list reaches a command in exactly one shape, and each flag uses one:
   - A positional variadic (`[inputs...]`) is space-separated, because that's what argv is.
   - A `<list>` option (`--test`, `--spec`) is comma-separated and given once.
   - A repeatable option takes one value per occurrence and never splits on commas.

   The named exception is `--input`. It takes a comma list alongside the space-separated
   `run [inputs...]` positional, and the two combine. `--input` predates this rule (see
   ["Multi-value flags"](#multi-value-flags---test---spec)). Don't model new flags on it.
4. **Interfaces describe the present.** A user-facing interface says what the tool does. It never
   says what's planned, deferred, or not built yet. That covers `--help` text, messages, schema
   `description` strings, hints, the Fern pages, READMEs, `action.yml`, skills, and the Online UI. A
   flag that does nothing doesn't exist. A reference table leaves out the row for something absent
   rather than marking it. ADRs, [docs/design/](docs/design), code comments, and tests are exempt. A
   roadmap in an interface has no owner and no expiry, and the reader who hits the gap takes it as a
   commitment. Track future work in an issue or an ADR instead. The schema-description guard lives in
   [src/common/test/schemaDescriptions.test.js](src/common/test/schemaDescriptions.test.js).
5. **Renames keep a deprecated alias** for the life of the major. This covers names users write:
   flags, config and spec keys, Action inputs, env vars, and script flags. The old name keeps
   working, is labeled deprecated in help and in the schema, and warns once on stderr. The next major
   removes it. Output fields, such as report JSON, are renamed outright and listed in the migration
   guide. The contract:
   - In the schema, the old key stays a property with `"deprecated": true` and the description
     ``Deprecated: use `<new>`.``
   - The common step normalizer renames step keys old → new. `setConfig` renames config keys.
   - Warning: once per run on stderr, ``Warning: `<old>` is deprecated. Rename it to `<new>`.``
   - Setting both is a usage error (exit 2): ``<path>: set `<new>` or `<old>`, not both.``

   This rule departs from manni's no-alias rule on purpose. It's a maintainer decision.
6. **Subagents.** The main session keeps the decisions, the review, and the final report. Anything
   that produces long output or many file reads goes to a subagent that reports a conclusion, not a
   transcript:
   - exploration sweeps;
   - each plan chunk, with its plan section pasted in, running its own red → green loop;
   - long verification runs (`npm test`, a docs build, a fixture run), summarized back.

   Keep what needs the whole picture in the main session: the plan, the interfaces between chunks,
   and the commit and PR text.
7. **Units stay in names.** Never remove or rename a unit suffix (`delayMs`, `durationMs`). A new
   field takes the name its family already uses. For example, a per-attempt limit on `checkLink` is
   `timeout`, like every other action's `timeout`.

## Messages (required)

Every user-visible message follows one style. That covers errors, warnings, skip reasons, result
descriptions, hints, and CLI output.

- A failure starts with `Couldn't <verb>`, for example ``Couldn't find element `#submit`.``
- A skip reads `Skipped: <reason>.`
- Keys, flags, and values go in backticks: `` `timeout` ``, `` `--input` ``.
- Every sentence ends with a period.
- Name the cause in words. Never interpolate a bare `${error}`.
- Paths are absolute. URLs are redacted with `redactUrlForOutput()` from
  [src/core/utils.ts](src/core/utils.ts).
- When a flag or config key fixes the problem, name it.
- Print through the `log()` helpers ([src/utils.ts](src/utils.ts), [src/core/utils.ts](src/core/utils.ts)),
  never `console.*`.

## Documentation content strategy (required)

The documentation site is governed by a durable content strategy in
[docs/content-strategy/](docs/content-strategy/). It is **organized by user intent (persona + journey),
not by document type**. Do not impose a Diátaxis tutorial, how-to, or reference split as the
organizing principle. Before drafting or restructuring **any** user-facing documentation, consult it:

- [docs/content-strategy/README.md](docs/content-strategy/README.md): how to use the strategy during a
  writing task.
- [audiences.md](docs/content-strategy/audiences.md) · [personas.md](docs/content-strategy/personas.md)
  · [cujs.md](docs/content-strategy/cujs.md) ·
  [information-architecture.md](docs/content-strategy/information-architecture.md).

The workflow:

1. **Identify the persona.** Wren (documentation engineer, lead), Diego (developer and API tester),
   Priya (CI and platform engineer), Aria (AI-assisted author), or Cole (contributor).
2. **Find the matching CUJ** in [cujs.md](docs/content-strategy/cujs.md). That's W1–W3, D1–D3, P1–P3,
   A1–A2, C1, or the cross-cutting X1. Sequence the content by that journey.
3. **Deep-link into the Reference shelf** for exhaustive detail (full action fields, every `config_v3`
   key, every CLI flag, contexts, selectors). Journey pages explain the path; they don't duplicate
   reference.
4. **Record any new page** in the content-set map in
   [information-architecture.md](docs/content-strategy/information-architecture.md), with the CUJ it
   serves.
5. **Match the source of truth.** Reference pages must agree with the code. See the source-of-truth
   table in [information-architecture.md](docs/content-strategy/information-architecture.md). For docs
   authoring conventions such as Fern frontmatter, MDX, and Vale or Google style, follow
   [docs/AGENTS.md](docs/AGENTS.md).

## Commit messages (required)

All commits must follow [Conventional Commits](https://www.conventionalcommits.org/). This is enforced locally by a husky `commit-msg` hook and on PRs by [.github/workflows/commitlint.yml](.github/workflows/commitlint.yml). Non-conforming commits are rejected.

**Format:**
```text
<type>(<optional scope>): <subject>

<optional body>

<optional footers>
```

**Types** (from `@commitlint/config-conventional`): `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

**Breaking changes:** append `!` after the type/scope (e.g., `refactor(agents)!: ...`) or include a `BREAKING CHANGE:` footer.

**Examples from this repo's history:**
- `fix(screenshot): shift-rather-than-shrink crop clamp`
- `feat: add install-agents CLI subcommand`
- `refactor(agents)!: rename agent ids to bare names`
- `ci: start local test server for Test GitHub Action job`

## Pull requests (required)

Open your PRs and carry them through approval and merge.

- **Earn a clean Claude review.** That means a `COMMENTED` review from the Claude review bot (`claude[bot]`)
  on the PR's current head commit whose summary counts 0 **Important** findings (see [REVIEW.md](REVIEW.md)).
  The bot never approves ([ADR 01290](adrs/01290-review-guidance-and-no-bot-approvals.md)). Its review is
  evidence for the maintainer's approval, not a substitute for it. Older bot reviews that are `APPROVED`, or
  `COMMENTED` with nothing marked blocking, count the same way.
- **Get there by fixing.** Fix its findings and push. The bot reviews again after each push.
- **Other bots don't count,** including CodeRabbit. Still fix CodeRabbit's valid findings, though. They're
  often real bugs, even when its verdict doesn't gate the merge.
- **Keep a watch running while you wait** on a review, an approval, or a CI result. Use a background poll, a
  monitor, or the app's own PR watch. Report when the state changes. Don't wait silently and check only when
  asked.

For how to merge past the `main` ruleset, see [release-operations.md](docs/maintenance/release-operations.md).

### Stacked pull requests

Develop and merge any change that spans more than one pull request as a GitHub stacked pull request, through
the `gh stack` extension. Don't open independent PRs for dependent work, and don't hand-rebase a chain of
branches.

- Install the extension once: `gh extension install github/gh-stack`. Stacked PRs need no repository or
  organization setting.
- Start on the stack's trunk, which is `main` or a release branch such as `feat/v5-rc`:
  `gh stack init --base <trunk> <first-branch>`. Add each layer with `gh stack add <branch>`. Keep each layer
  one reviewable change, with its own tests, ADR, fixtures, and docs-impact note.
- Open or update every PR in the stack with `gh stack submit --auto --open --remote origin`. Each PR targets
  the branch below it.
  - Agents always pass `--auto`. Without it, a terminal session opens an interactive editor and the command
    blocks.
  - `--remote origin` is needed because this checkout has several remotes.
- When the trunk or a lower layer moves, run `gh stack sync --remote origin` or
  `gh stack rebase --remote origin`, not a manual rebase. Both fetch, so they need the remote too.
  `gh stack rebase` only updates local branches, so follow it with `gh stack push --remote origin` to publish
  them.
- Merge bottom-up with `gh stack merge <pr> --merge --yes`. It merges every PR up to and including `<pr>`, all
  or nothing, so every one of those PRs needs its own approval first.
  - Agents pass `--yes`, so the command doesn't wait for a prompt.
  - Use `--merge`, never squash, so each layer's `BREAKING CHANGE:` footer reaches semantic-release.
- A stack merge can't bypass the trunk's rules, so `--admin` isn't available. See
  [release-operations.md](docs/maintenance/release-operations.md).
- Put independent work in separate stacks.

## How version selection works

Versions and releases are fully automated by **semantic-release** based on commit types:

| Commit type | Version bump |
|---|---|
| `fix:` | patch (X.Y.**Z+1**) |
| `feat:` | minor (X.**Y+1**.0) |
| `feat!:` / `BREAKING CHANGE:` | major (**X+1**.0.0) |
| `chore:`, `docs:`, `ci:`, `style:`, `test:`, `refactor:`, `build:`, `perf:` | no release |

Pick the commit type deliberately. It is the **only** signal that decides whether a release is cut, and how.

## Release channels

| Branch | npm dist-tag | Install |
|---|---|---|
| `main` | `latest` | `npm i doc-detective` |
| `next` | `next` | `npm i doc-detective@next` |
| `feat/**` (any depth) | `<slug>` (lowercased branch suffix, non-alphanumeric → `-`) | `npm i doc-detective@<slug>` |

Both `doc-detective` and `doc-detective-common` are **always published in lockstep** at the same version. Never edit a `version` field in either `package.json`. [scripts/sync-common-version.js](scripts/sync-common-version.js) and semantic-release manage it.

## Don't

- Don't hand-edit `version` in any `package.json`.
- Don't create git tags manually (`v*` is owned by semantic-release).
- Don't run `npm publish` locally.
- Don't use `--no-verify` on commits to skip the commit-msg hook.
- Don't add commitizen, standard-version, release-please, or changesets. They conflict with semantic-release.

## Useful commands

```bash
# Preview what the next release would be (no publish, no push)
GITHUB_TOKEN=... npx semantic-release --dry-run --no-ci

# Run the commit-msg check manually against the last commit
npx commitlint --from HEAD~1 --to HEAD --verbose
```

## Testing behavior

**Keep transient files inside the worktree, never in system temp directories.** Put scratch output
files, throwaway `--cache-dir` targets, and downloaded archives for inspection all under
`.tmp/` at the repo root, which is gitignored. They're then visible in the worktree, cleaned up with
it, and never orphaned in `%TEMP%` or `/tmp`.

This rule governs **files you create to inspect during a task**. It is *not* about a test's own
scratch directories. Mocha suites create theirs with `fs.mkdtempSync(path.join(os.tmpdir(), …))`
and remove them in `after` or `afterEach`. Those are uniquely named, never read by a human, and
cleaned up by the test that made them. That's the suite-wide convention across 150+ call sites.
Follow it in new tests rather than reinventing a `.tmp/` variant for one file.

Running tests is time-intensive. Rather than running a test several times to check different behaviors, save output to a file and inspect that file. Checking `tail` for output verification is one such case:

```bash
# Run a test and save both stdout and stderr to a file (mocha and node write
# diagnostics, including failures, to stderr — `2>&1` captures both).
mkdir -p .tmp && npm test -- --test "my test name" > .tmp/output.txt 2>&1
# Inspect the output file
cat .tmp/output.txt
```

## CLI flags ↔ config (required pattern)

Every user-facing knob flows through the merged `config` object. CLI flags do **not** bypass it. They override it. Runtime code, meaning the runner, reporters, and integrations, reads from `config` only, never from `args`. That's what lets config files and `DOC_DETECTIVE_CONFIG` reach the same code paths the CLI does.

The wiring:

- [src/cliOptions.ts](src/cliOptions.ts) declares run flags in `addRunOptions()`, using [commander](https://github.com/tj/commander.js).
- `setConfig()` in [src/utils.ts](src/utils.ts) runs file config + env config through AJV (`config_v3`) **first**, then overlays CLI overrides on top of the validated object.

### Adding a subcommand

Reserve the namespace: the bare `doc-detective` command takes flags only, so any word can become a subcommand.

1. **Export a builder** from the feature's folder, returning a `Command` (see [src/debug/command.ts](src/debug/command.ts)). Load the implementation with a dynamic `import()` inside the action, so other commands don't pay for it. [test/startup-modules.test.js](test/startup-modules.test.js) guards this.
2. **Mount it** with `program.addCommand()` in [src/cliProgram.ts](src/cliProgram.ts). The tree is built there, with no heavy imports, because the CLI reference generator reads it.
3. **Scope its flags.** The root uses `enablePositionalOptions()`, so a subcommand gets only the flags it declares. Read them with `cliArgv(command)`.
4. **Follow the exit-code and stream contract** in [ADR 01146](adrs/01146-cli-v5-contract.md).
5. **Regenerate the reference** with `npm run compile`, then `npm run docs:build-cli-ref`.

### Adding a new flag

1. **Schema first.** Add the field to [src/common/src/schemas/src_schemas/config_v3.schema.json](src/common/src/schemas/src_schemas/config_v3.schema.json) using the same camelCase name as the config key. Run `npm run build:common` to regenerate types and output schemas. Add a positive + negative case to [src/common/test/validate.test.js](src/common/test/validate.test.js).
2. **Commander flag.** Add `.option("-x, --flag-name <value>", "…")` in `addRunOptions()`. For a boolean with a `--no-` form, use `addBooleanOption()`.
3. **Override block.** Add a single `if (typeof args.flagName === "string" && args.flagName.length > 0) { config.flagName = …; }` block in `setConfig()`, after the existing overrides. Don't add per-flag validation or `process.exit` calls inside your block. The existing `validate(config_v3)` earlier in `setConfig` already handles invalid file and env config, and exits on failure.
4. **Runtime helper.** Put any parsing / regex compilation / list-splitting in a small pure helper in [src/core/utils.ts](src/core/utils.ts) (e.g. `compileFilter`, `appendQueryParams`). Keeps `setConfig` boring and the logic unit-testable without the runner.
5. **Read from `config.flagName`** at the consumption site. Never reach back into `args`.

### Multi-value flags (`-r`, `-i`, `-t`, `-s`, `--agent`)

A list flag takes one comma-separated value, given once ([ADR 01166](adrs/01166-one-separator-per-list-flag.md)). This is the convention for **new** strict-array fields. `--input` predates it in config. For backward compatibility it uses a permissive `stringOrArray` shape, accepting a string or an array with no item-level constraints. Don't model new config fields on `--input`.

- **Schema**: `type: "array", items: { type: "string", minLength: 1, pattern: "\\S" }`. The `\\S` blocks whitespace-only entries that would otherwise compile into accidentally-matching regexes.
- **Commander**: `<values>` with `.argParser(commaList())`, which rejects a repeated flag and, given choices, checks each item. Not variadic `<value...>`. The parser returns the raw string, and the comma split lives in `setConfig`, so file and env users land on the same array shape.
- **`setConfig` override**: split on `,`, trim each, **drop empties**, store as `string[]`. See the `--test` and `--spec` blocks for the canonical pattern. `--input` splits and trims but does not drop empties, because its laxer shape predates this convention.
- **Runtime helper**: defense-in-depth. Also trim and drop empty entries inside the helper, since env and CLI paths could in theory bypass AJV.

### Order of precedence (memorize)

Highest first ([ADR 01165](adrs/01165-one-config-env-var-and-one-precedence-order.md)):

```
flags
→ shell env: single-purpose vars (DOC_DETECTIVE_CACHE_DIR, DOC_DETECTIVE_DEBUG/DEBUG, DO_NOT_TRACK,
  DOC_DETECTIVE_SKIP_AUTO_UPDATE) over DOC_DETECTIVE_CONFIG
→ project .env (fills unset variables only)
→ project config (-c, or .doc-detective.*)
→ user config ($XDG_CONFIG_HOME/doc-detective/config.json)
→ schema defaults
```

Config layers merge deeply: objects key by key, arrays replace. Each source is validated against `config_v3` on its own, so an error names it. Flags then override the validated result.

### TDD cycle per flag

Each step is its own red→green:

1. Parse test (`setArgs(["node","x","--flag","v"]).flag === "v"`, from `dist/cliOptions.js`).
2. `setConfig` override test (`config.flagName` deep-equals the expected shape).
3. Schema test (positive + a negative for malformed values).
4. Runtime-helper unit test (pure, no driver / HTTP).
5. Integration: wire the helper into the runner, with an empty-result short-circuit test.

See [PR #286](https://github.com/doc-detective/doc-detective/pull/286), the `--test` and `--spec` filters, for a worked example covering all five.

### Don't

- ❌ Don't read `args.foo` from runner or reporter code. Read `config.foo`.
- ❌ Don't add per-flag validation or `process.exit` calls in your override block. The upstream `validate(config_v3)` step in `setConfig` already handles invalid config.
- ❌ Don't compile regexes inside `setConfig`. Defer to a runtime helper.
- ❌ Don't use a variadic `<value...>` for comma-list flags. Keep the split in `setConfig`.
- ❌ Don't skip schema-side defenses (`pattern`, `minLength`) and rely on the runtime helper alone. The schema is the only contract config-file users see.

## Related files

- [.releaserc.json](.releaserc.json): semantic-release config (branches and plugins)
- [commitlint.config.cjs](commitlint.config.cjs): commitlint rules
- [.husky/commit-msg](.husky/commit-msg): local hook
- [.github/workflows/release.yml](.github/workflows/release.yml): release pipeline
- [.github/workflows/commitlint.yml](.github/workflows/commitlint.yml): PR enforcement
- [.github/workflows/cleanup-dist-tag.yml](.github/workflows/cleanup-dist-tag.yml): auto-remove `feat/**` dist-tags on branch delete
- [.github/workflows/npm-test.yaml](.github/workflows/npm-test.yaml): matrix tests, plus post-release Docker and downstream jobs
