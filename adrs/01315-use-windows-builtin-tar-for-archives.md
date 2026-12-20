---
status: accepted
date: 2026-12-20
decision-makers: hawkeyexl
---

# Use Windows' built-in tar to extract runtime archives

## Context and Problem Statement

The runtime installers extract downloaded archives with `tar`. On Windows, `extractZip()` in
`src/runtime/archiveUtils.ts` spawned a bare `tar`, expecting System32 bsdtar. On most dev machines
and on GitHub `windows-latest` runners, Git for Windows' GNU tar comes first on `PATH`. GNU tar reads
the `C:` in an absolute archive path as an rsh `host:path` remote and fails with
`Cannot connect to C: resolve failed`. The PowerShell `Expand-Archive` fallback hid the failure, so
the fast path never ran, and any new caller without a fallback broke outright (issue #591).
`toolchains.ts` already named System32 tar inline, with no fallback when that file is missing.

## Decision Drivers

- Extraction must not depend on `PATH` order on Windows.
- Older or stripped Windows images may lack `System32\tar.exe`; don't fail harder there than before.
- One resolution rule for every tar spawn in `src/runtime/`.

## Considered Options

1. A shared `tarBinary()` helper: `%SystemRoot%\System32\tar.exe` on Windows when it exists, else `tar`.
2. Pass `shell: true` or reorder `PATH` for the spawn.
3. Drop tar on Windows and always use `Expand-Archive`.

## Decision Outcome

Chosen option: 1. `tarBinary()` lives in `archiveUtils.ts`. `extractZip()` (through
`zipExtractors()`) and `toolchains.ts`'s `extractArchive()` both call it. `SystemRoot` defaults to
`C:\Windows`. Off Windows it returns `tar` without touching the filesystem.

### Consequences

- Good: the bsdtar fast path now runs for zips on Windows boxes with Git installed.
- Good: `.tar.gz` keeps System32 tar, and now falls back to `PATH` tar instead of failing with
  ENOENT when System32 tar is missing. Zips fall back to `PATH` tar, then `Expand-Archive`.
- Good: each extractor attempt is killed after a time limit, as `toolchains.ts`'s `runCommand`
  already did, so a hung tar can't hold the toolchains lock forever. tar and unzip get 120 seconds.
  `Expand-Archive`, the slow last resort, gets 10 minutes.
- Bad: on a slow Windows box, a large zip can take tar more than 120 seconds. It's then retried
  with `Expand-Archive`, so a failing install can take more than 12 minutes to give up.
- Neutral: one `existsSync` per extraction on Windows.

### Confirmation

`test/runtime-archive-utils.test.js` covers the helper with injected platform, env, and existence,
and checks that `zipExtractors()` puts the resolved tar first on Windows and after `unzip` on POSIX.

## Pros and Cons of the Options

### 1. Shared `tarBinary()` helper

- Good: explicit, testable, and one place to change.
- Bad: hard-codes the System32 location (stable since Windows 10 1803).

### 2. `shell: true` or `PATH` reorder

- Bad: `shell: true` resolves the same `tar`. Rewriting `PATH` for a child is fragile and surprising.

### 3. Always `Expand-Archive`

- Bad: much slower, can't read `.tar.gz`, and fails where PowerShell is constrained.
