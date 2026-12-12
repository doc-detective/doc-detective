---
status: proposed
date: 2026-12-11
decision-makers: doc-detective maintainers
---

# Glob patterns in inputs, and an `ignore` config key

## Context and Problem Statement

`input`, `beforeAll`, and `afterAll` take files, folders, URLs, and `heretto:<name>` references. A
folder is walked, and the walk goes recursive when `recursive` is `true`. There's no way to say
"every `.md` under `docs/` except `docs/drafts/`":

* A glob such as `docs/**/*.md` isn't a path, so `qualifyFiles` can't stat it. It warns
  ``Cannot access path`` and runs nothing.
* The only exclusions are hard-coded: any path containing `node_modules` (a substring match, so
  `my-node_modules-notes.md` is skipped too) and `.doc-detective` folders.

Users work around this by listing files one at a time, or by moving drafts out of the docs tree.

How should users select inputs by pattern and leave some out?

## Decision Drivers

* One pattern syntax for both selecting and excluding.
* Patterns resolve like every other config path, per `relativePathBase` (ADR 01192).
* No new dependency: Node 24, the engine floor, has `fs.globSync` and `path.matchesGlob`.
* Existing inputs behave exactly as before. A path that exists is never read as a pattern.
* The CLI flag follows the list-flag contract (ADR 01166).

## Considered Options

* **A. Glob patterns in the existing input keys, plus an `ignore` key** (chosen).
* **B. Separate `include` and `exclude` keys beside `input`.**
* **C. Honor `.gitignore` (or a `.doc-detective-ignore` file) instead of a config key.**

## Decision Outcome

Chosen option: **A**. Users already put sources in `input`, so a pattern goes there too. One new key
covers exclusion. B splits one concept across two keys and raises precedence questions with `input`.
C ties test selection to version-control rules that exist for other reasons, and a separate ignore
file is one more file to find.

### Behavior

1. **When a source is a pattern.** A source in `input`, `beforeAll`, or `afterAll` is a glob when it
   isn't a URL or `heretto:` reference, doesn't exist on disk, and contains `*`, `?`, `[`, or `{`. A
   path that exists is always a path, even if its name contains those characters.
2. **Resolution.** A pattern resolves like any other path in its key: against the config file's
   folder, or against the working directory with `relativePathBase: "cwd"`. Patterns from `--input`
   and positional inputs resolve against the working directory. Before matching, `\` separators are
   turned into `/`, so patterns written for Windows work as globs. As a result, `\` can't escape a
   glob character. Use a character class such as `[*]` instead.
3. **Expansion.** The pattern expands with `fs.globSync`. Its matches are sorted by path, so the run
   order is the same on every machine. They're processed in place of the pattern, in the same phase
   (`beforeAll`, main, or `afterAll`). A matched file goes through the usual file-type check and
   de-duplication. A matched folder is walked as if it had been listed, so `recursive` applies to it.
   The pattern itself sets how deep it searches, so `recursive` doesn't limit `**`.
4. **No matches.** A pattern that matches nothing logs a warning and the run continues, as it does
   for a missing path today:
   ``Skipped: no files match `<absolute pattern>`.``
5. **`ignore`.** `ignore` is an array of glob patterns. It resolves the same way as `input`. A local
   file or folder that matches any `ignore` pattern is left out. That applies wherever the path comes
   from: a path listed directly, a pattern's match, or a folder walk. An ignored folder isn't
   walked. URLs and `heretto:` references are never matched. Leaving out a path logs at `debug`:
   ``Skipped: `<absolute path>` matches `ignore` pattern `<absolute pattern>`.``
   Because a path listed directly is ignored too, `ignore` always wins over `input`.
6. **Built-in exclusions.** Folder walks and pattern matches always leave out `node_modules` and
   `.doc-detective` folders. These aren't part of `ignore`'s default, so setting `ignore` doesn't
   bring them back. The `node_modules` check now matches a whole path segment rather than a
   substring.
7. **Scope.** `ignore` applies to `input`, `beforeAll`, and `afterAll` alike.

### Interface

#### Config

Before:

```json
{
  "input": ["docs/getting-started.md", "docs/guides"],
  "recursive": true
}
```

After:

```json
{
  "input": ["docs/**/*.md", "specs"],
  "ignore": ["docs/drafts/**", "**/*.draft.md"],
  "beforeAll": "setup/*.spec.json",
  "recursive": true
}
```

| Key | Type | Default | Required | Effect |
|---|---|---|---|---|
| `input` | string or array of strings | `"."` | no | Unchanged, except that an entry can be a glob pattern. |
| `beforeAll`, `afterAll` | string or array of strings | none | no | Unchanged, except that an entry can be a glob pattern. |
| `ignore` | array of strings, each at least one non-whitespace character | none | no | Glob patterns for local files and folders to leave out of `input`, `beforeAll`, and `afterAll`. Resolves per `relativePathBase`. |

Schema description for `ignore`:

> Glob patterns for files and folders to leave out of `input`, `beforeAll`, and `afterAll`, even when
> they're listed directly. Patterns resolve like other paths in the config, per `relativePathBase`.
> An ignored folder isn't searched. `node_modules` and `.doc-detective` folders are always left out.

The `input` description gains: ``An entry can be a glob pattern, such as `docs/**/*.md`.``

#### Flags

| Flag | Effect |
|---|---|
| `--ignore <patterns>` | Sets `ignore`, comma-separated, given once (ADR 01166). Replaces config `ignore`. Patterns resolve against the working directory. |

`--input` and positional `[inputs...]` accept patterns with no new flag. Quote patterns so the shell
passes them through. `--input` and `--ignore` split on commas, so a brace list with commas, such as
`{a,b}`, works only in config or as a positional input.

#### Messages

| When | Level | Text | Exit |
|---|---|---|---|
| A pattern matches nothing | warning | ``Skipped: no files match `<absolute pattern>`.`` | unchanged |
| A path matches `ignore` | debug | ``Skipped: `<absolute path>` matches `ignore` pattern `<absolute pattern>`.`` | unchanged |
| `ignore` holds an empty or whitespace-only entry | error | ``Error: Invalid config in <file>:`` then ``ignore[0]: must NOT have fewer than 1 characters.`` / ``ignore[0]: must match pattern "\S".`` | `2` |
| `--ignore` given twice | error | ``error: option '--ignore <patterns>' argument 'b' is invalid. Give it once, as a comma-separated list: a,b.`` | `2` |

If every input is ignored or matches nothing, the run finds no tests and ends as any run with no
tests does today.

#### Output

No output shape changes. Resolved config (for example, `--dry-run`) shows `ignore` with absolute
patterns.

#### CLI ladder

```console
# 1. Minimal: test every Markdown file under docs.
$ doc-detective --input "docs/**/*.md"

# 2. The same, as a positional input.
$ doc-detective run "docs/**/*.md"

# 3. Leave drafts out.
$ doc-detective run "docs/**/*.md" --ignore "docs/drafts/**"

# 4. Ignore within a plain folder input.
$ doc-detective --input docs --ignore "**/*.draft.md,docs/legacy/**"

# 5. Everything at once.
$ doc-detective run "docs/**/*.{md,mdx}" specs --input "api/*.spec.json" \
    --ignore "docs/drafts/**,**/*.draft.md" -c ci.json

# 6. A pattern that matches nothing.
$ doc-detective --input "dosc/**/*.md"
Skipped: no files match `C:\work\dosc/**/*.md`.          # stderr, warning
# exit as for a run with no tests

# 7. Usage errors.
$ doc-detective --ignore a --ignore b
error: option '--ignore <patterns>' argument 'b' is invalid. Give it once, as a comma-separated list: a,b.
# exit 2
$ doc-detective -c bad.json                              # "ignore": [""]
Error: Invalid config in bad.json:
ignore[0]: must NOT have fewer than 1 characters.
ignore[0]: must match pattern "\S".
See https://docs.doc-detective.com/reference/schemas/config
# exit 2
```

#### Programmatic API

`runTests(config)` and `detectTests` read `config.ignore` and expand patterns in `config.input`,
`beforeAll`, and `afterAll`. Nothing new is exported. `doc-detective-common`'s generated `Config`
type gains `ignore?: string[]`.

### Consequences

* Good: users select and exclude docs by pattern, with no file-by-file lists.
* Good: no new dependency. Pattern syntax is Node's own (`*`, `**`, `?`, `[...]`, `{a,b}`).
* Good: the `node_modules` check stops catching files that only have the word in their name.
* Bad: `\` can't escape glob characters, because it's a path separator on Windows.
* Bad: brace lists with commas don't work in `--input` or `--ignore`, because those flags split on
  commas.
* Neutral: a source that doesn't exist and contains a glob character now warns
  ``Skipped: no files match …`` instead of ``Cannot access path…``.

### Confirmation

* Schema, `src/common/test/validate.test.js`: `ignore` accepts an array of patterns and rejects an
  empty or whitespace-only entry and a non-array.
* CLI parse, `--ignore a,b` sets `args.ignore`. A repeated `--ignore` exits `2` with the message above.
* `setConfig`: `--ignore` splits, trims, drops empties, and replaces config `ignore`. Config `ignore`
  resolves per `relativePathBase`.
* A pure helper in `src/core/utils.ts` decides whether a path matches `ignore`, and whether a source
  is a pattern. Unit-test it: `/` and `\` patterns, a path that exists with `[` in its name, and the
  built-in `node_modules` segment match.
* `qualifyFiles`, in `test/core-detectTests.test.js`: a pattern expands in sorted order. It keeps its
  phase in `beforeAll` and `afterAll`. A matched folder is walked. A no-match pattern warns. `ignore`
  removes a listed file, a pattern's match, and a walked file, and stops a walk from entering an
  ignored folder.
* The run prints no `ExperimentalWarning` from `fs.globSync` or `path.matchesGlob` on the engine
  floor.
* Fixtures, `test/core-artifacts/cli/glob-inputs.spec.json`, run through the real CLI in the
  existing `cli` group:
  * a glob `input`, and a positional pattern;
  * globs in `beforeAll` and `afterAll`;
  * `ignore` on a listed file, on a folder, and on a glob match, and in `beforeAll` and `afterAll`;
  * `--ignore` replacing config `ignore`;
  * `ignore` with `relativePathBase: "cwd"`;
  * a pattern with no matches (the run still passes on its other inputs);
  * a repeated `--ignore`.

### Documentation impact

Yes. Personas Wren (W1, stand up doc testing) and Priya (P1, add doc testing to CI). The page that explains
inputs gains patterns and `ignore`. The generated config and CLI references gain `ignore` and
`--ignore`. The GitHub Action's `input` description can mention patterns once a release ships this.

## Pros and Cons of the Options

### A. Patterns in the input keys, plus `ignore`

* Good: one place to list sources, one key to exclude them.
* Good: works for `beforeAll` and `afterAll` with no extra keys.
* Bad: a source that doesn't exist is read as a pattern if it contains a glob character.

### B. Separate `include` and `exclude` keys

* Good: patterns and paths never mix.
* Bad: two keys overlap with `input`, so each needs a precedence rule against it.

### C. Honor `.gitignore` or an ignore file

* Good: no config to write for repos that already ignore drafts.
* Bad: version-control rules aren't test selection. A build output that's gitignored can be exactly
  what users want to test.
* Bad: one more file to discover and document.
