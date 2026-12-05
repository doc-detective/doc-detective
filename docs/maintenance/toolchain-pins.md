# Toolchain pins

`runCode` and `requires` download a missing language toolchain from a pinned
build ([ADR 01260](../../adrs/01260-download-missing-runcode-toolchains.md)).
The pins live in [`src/runtime/toolchainPins.json`](../../src/runtime/toolchainPins.json).
Each pin names a version and, per platform, every asset's URL, sha256, and size.
Doc Detective refuses a download whose sha256 doesn't match.

## The weekly workflow

[`Toolchain pins`](../../.github/workflows/toolchain-pins.yml) runs every Monday.
It runs `node scripts/pin-toolchain.cjs --check --json` to find the pins with a
newer release in their line. It then re-pins those tools and opens one PR,
`chore(toolchains): update pins`, on the `bot/toolchain-pins` branch. A later
run force-pushes that branch and updates the same PR.

The PR is opened with the `DD_DEP_UPDATE_TOKEN` secret. A PR that `GITHUB_TOKEN`
opens triggers no workflows, so it would get no CI.

To re-pin one tool now, run the workflow by hand and set `tool`:

```bash
gh workflow run toolchain-pins.yml -f tool=go
```

## How a pin update is verified

The PR's own CI verifies it. Merge it once that CI is green.

- The pins file sits outside every fixture group, so the full fixture matrix
  runs.
- The `toolchains` fixture bundle caches `<cacheDir>/tools` under a key that
  includes the pins file's hash. A new pin misses that cache. So every leg
  downloads the new build, checks its sha256, and runs code on it. The legs
  cover Windows, macOS, and Linux.

## Running the script by hand

```bash
node scripts/pin-toolchain.cjs --check         # list stale pins
node scripts/pin-toolchain.cjs --check --json  # the same, as JSON
node scripts/pin-toolchain.cjs go              # newest Go in its line
node scripts/pin-toolchain.cjs go 1.27.4       # an exact version
node scripts/pin-toolchain.cjs                 # every tool
```

The script downloads every platform's asset into `.tmp/pins/` and checks the
vendor's checksum where the vendor publishes one. Set `GITHUB_TOKEN` or
`GH_TOKEN` to avoid GitHub's anonymous rate limit. Re-pinning every tool
downloads several GB.

## Major-line bumps are manual

Each tool follows a release line, set in `LINES` at the top of
[`scripts/pin-toolchain.cjs`](../../scripts/pin-toolchain.cjs), such as Python
`3.13` or Java `21`. The workflow only moves a pin within its line. To move to a
new line:

1. Change the tool's entry in `LINES`.
2. If the tool has a mise fallback, change its entry in `MISE_FALLBACKS` in
   [`src/runtime/toolchains.ts`](../../src/runtime/toolchains.ts) to match.
3. Run `node scripts/pin-toolchain.cjs <tool>`.
4. Check the runCode fixtures and docs for anything the new line breaks or
   changes, such as a language feature or a minimum version.
5. Open the PR as a `feat` or `fix`, not a `chore`. A new line changes what
   users run, so it needs a release.
