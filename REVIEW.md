# Review guidance

Rules for anyone reviewing a doc-detective PR, automated or human. Conventions live in
[CLAUDE.md](CLAUDE.md) and the nearest `AGENTS.md`; this file says what matters and how to report it.
The rules here come from what reviewers flagged, and authors fixed, across recent PRs.

## What failure looks like here

| Area | It's broken when… |
|---|---|
| Runner, steps (`src/core/**`) | A step passes when it should fail, or an error is swallowed (`.catch(() => [])`, `""` on read error, a dropped event). |
| Schemas (`src/common/src/schemas/src_schemas/**`) | A config or spec that validated stops validating, or a bad one starts passing. |
| Cross-platform | It works on Linux only: Windows paths, cmd.exe quoting (`%`, `"`, `!`), falsy sentinels such as `""`. |
| Shell, selectors, scripts | Paths, CSS or XPath built from input without escaping. |
| Recorder, inspector (`src/recorder/**`) | Sensitive input is captured (passwords, card numbers, OTP), a session ends on a transient failure, or state breaks on tab/iframe edge cases. |
| CI (`.github/workflows/**`, `scripts/*fixture*`, `scripts/test-matrix.cjs`) | A gate is skipped or misroutes, a required context stops reporting, or a fixture bundle blows its Windows time budget. |
| Fixtures (`test/core-artifacts/**`) | A spec can FAIL in CI: missing `runOn` gate, or it lands in no bundle (zero-spec). |
| Tests (`test/**`) | A test passes by coincidence: fakes that don't match the real shape, wall-clock timing, an unasserted fallback. |
| Docs (`docs/**`), ADRs (`adrs/**`) | It lies: a claim the code doesn't back, or a reference page not regenerated. Or an ADR contradicts the code, or is missing for a behavior change. |
| User-facing messages | A raw Node or git error reaches the user, or the message misstates what happened. |
| Async code | A floating promise, leaked handle or window, or sync I/O on a server path. |

Also flag: a whole-file CRLF↔LF flip (see CLAUDE.md), and a committed scratch file such as `test/temp-*.json`.

## Skip

Don't review the content of generated or vendored files. Only check that they were regenerated
when their source changed.

- `package-lock.json`, `dist/`, `src/common/dist/`
- `src/common/src/types/generated/**`, `src/common/src/schemas/output_schemas/**`,
  `src/common/src/schemas/*.json`
- `docs/fern/pages/reference/cli.mdx`, `docs/fern/pages/reference/schemas/**`

Don't raise:

- Style, formatting, or micro-performance with no behavior impact. Vale covers prose style in CI.
- Duplication that's forced, such as code serialized into the browser with `.toString()`, which
  can't import shared helpers.
- A choice a comment or ADR already explains, unless you show it's wrong.
- A PR description that lags the code.
- CodeQL code-injection alerts on `JSON.stringify`-interpolated scripts, which are false positives.

## Findings

- Tag every finding with one of:
  - **Important**: a bug this PR introduces or makes worse. Must be fixed, or resolved with a reason.
  - **Nit**: minor and optional. Post at most 3 nits per review. Drop the rest.
  - **Pre-existing**: a real bug the PR didn't introduce. Doesn't block. Never blamed on the author.
- Cite file:line evidence for every finding: the line that's wrong, and the line or behavior that
  proves it. Don't guess from a name.
- Flag the class of bug, not one line. If the same mistake appears elsewhere in the diff, say where.
- For a bug fix, check it fixes the root cause in the shared code path, not one caller's symptom.
- Don't repeat a finding from an earlier review on this PR. On a later round, review only what
  changed since the last reviewed commit, and say so.
- Don't block on large edge-case trees the author has deferred to a linked issue.
- From the 4th round on a PR, post only new **Important** findings and ask the author to step back
  and reconsider the approach. Rounds that keep finding things mean the design is the problem.
- Security findings come from a separate review and are tagged **Security**. Treat them like
  **Important**.

## Summary format

The review body opens with the count, for example "2 Important, 1 Nit, 0 Pre-existing". Then it
lists one line per finding with its file:line link. If earlier **Important** threads are still unresolved,
link them and add their count to the first line, for example "1 earlier Important still open". If there's nothing to fix and none are still open, say "Nothing to fix" plainly
and stop. Don't pad it with praise or a recap of the diff.
