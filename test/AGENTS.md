# Testing & CI triage guide

Hard-won knowledge about running this repo's test suites locally and diagnosing CI failures.
Repo-wide rules (TDD, fixtures, commit conventions) live in [../CLAUDE.md](../CLAUDE.md).

## Local environment gotchas

- **The suite reuses Appium servers.** [hooks.js](hooks.js) sets `DOC_DETECTIVE_REUSE_APPIUM=true` unless it's already set, so browser runs share idle browser-pool servers ([ADR 01125](../adrs/01125-opt-in-appium-server-reuse-across-runs.md)). The variable is test-only. To run on the user default path, set `DOC_DETECTIVE_REUSE_APPIUM=false`.
- **`npm run test:parallel` runs the suite as two concurrent shards** (ADR 01120). It uses the CI
  partition from `scripts/run-test-shard.cjs` and prefixes every line with `[shard i/N]`. It starts
  the 8092 and 8093 servers once, so neither shard's teardown stops them under the other. Use
  `npm test` when you need one serial transcript. Both shards share your desktop, so a headed browser
  in one shard can take focus from a native-app or recording test in the other. If a focus-sensitive
  test fails only under `test:parallel`, rerun that file alone before you debug it.
- **Port 8092 collisions.** The mocha hooks ([hooks.js](hooks.js)) start the test servers via
  `createTestServers()`, whose ports are hardcoded in [server/instances.js](server/instances.js)
  (8092 main, 8093 API). On `EADDRINUSE` the hooks log `Test server (<name>) already running` and
  continue against the existing listener, so watch for that line when debugging. There are two
  failure modes: parallel worktree sessions running mocha at the same time, and orphaned servers
  left behind by a killed run. Either way, dynamically-seeded fixtures 404, such as
  `url-reference-fixture.png` in core-screenshot tests. Browser sessions can also die with "invalid
  session id". Before trusting failures in the core-screenshot or core-core suites, find the
  listener. Use `Get-NetTCPConnection -LocalPort 8092 -State Listen` on Windows, or
  `ss -ltnp 'sport = :8092'` or `lsof -iTCP:8092 -sTCP:LISTEN` on Linux and macOS. Then inspect the
  owning process's command line. It may be mocha from a sibling `.claude/worktrees/*` checkout, or a
  days-old orphan. Wait or kill only orphaned listeners, then rerun.
- **Don't `spawnSync` a CLI run that browses a server in the mocha process.** The 8092 and 8093
  servers live in mocha's own process, and `spawnSync` blocks its event loop. A spawned
  `doc-detective` run that loads one of their pages never gets an answer, so the test hangs and holds
  the ports for every other session. Spawn asynchronously, with a kill timer, and serve from your
  own server on port `0`. The effective-step test in [cli-contract.test.js](cli-contract.test.js)
  shows the pattern.
- **Browserless worktrees fail the browser-dependent tests.** Consider a worktree with no Chrome,
  Firefox, or Appium installed, and no network to lazy-provision them. Browser-dependent tests fail
  with "Couldn't find Chrome", or with step-count assertions (`0 !== 1`,
  `undefined (reading 'result')`), because browser contexts skip. These are environmental, not regressions. Verify three things.
  First, the failing test files are browser- or driver-dependent and untouched by your change.
  Second, the core fixture pass ("All core specs pass under concurrentRunners=2") still passes.
  Third, if unsure, run `git stash push -- src test`, `npm run compile`, and re-run one failing
  test. It fails identically on base.
- **Firefox-pinned tests fail locally with `firefox unavailable; ran on chrome`.** Check the log
  for `Process unexpectedly closed with status 0` and list `<cacheDir>/browsers/firefox/`. More
  than one build there used to mean the runner launched the oldest one, even after repair
  ([ADR 01118](../adrs/01118-detect-the-recorded-browser-build.md)). It now launches the build
  `installed.json` records. If that build itself won't start, run
  `doc-detective install browsers firefox --force`.
- **Don't trust a browser-engine recording failure seen while another run was live.** Two
  doc-detective processes can run on one machine. That's the CLI while `npm test` runs, or parallel
  worktree sessions. They used to share the Chrome capture title and the download path whenever
  their context ids matched. The common ids were `default` and `windows-chrome`. That surfaced as `Recording download
  timed out`, a truncated `.webm` (`Read error at pos. 37`), or, worst, two runs silently producing
  byte-identical videos. Both keys are now per-process (ADR 01076). If you see these symptoms
  anyway, check for a concurrent run *before* suspecting Chrome. Reproduce with nothing else
  running, and compare against the `fixtures / recording (windows-latest|macos-latest, shard 1/2)`
  and `shard 2/2` CI jobs, which exercise the browser engine headed on the same managed Chrome
  build. `--shard` deals the group's specs between them, and the `merged` job holds the whole
  run's results (ADR 01277).
- **Killed runs leave debris.** Killing mocha mid-flight orphans its test server and can leave
  stray artifacts: modified root `image.png`/`reference.png` baselines, `screenshot-boolean.png`,
  `rec-perm-*.gif`, and scratch files under `test/core-artifacts/`. Scope-check and restore these
  (`git checkout -- image.png` and so on) before committing. Subagents are especially prone to
  leaving them behind.
- **Running a fixture through the CLI pollutes `npm test`.** `doc-detective` writes its
  per-run reports to a `.doc-detective/` directory in the current directory. Running a fixture from
  `test/core-artifacts/` leaves `test/core-artifacts/.doc-detective/`. Then
  [select-fixture-bundles.test.js](select-fixture-bundles.test.js) fails with `bundle dirs
  must match on-disk group dirs exactly`, where actual gains `'.doc-detective'`. It enumerates the
  group directories *on disk* and can't tell your run output from a new fixture group. It's local
  pollution, not a regression. Remove the directory and re-run:

  ```bash
  rm -rf test/core-artifacts/.doc-detective                                    # bash
  Remove-Item -Recurse -Force test/core-artifacts/.doc-detective              # PowerShell
  ```

  To avoid it, point `--output-dir` somewhere under `.tmp/`, or clean up before the full
  suite. Fixture artifacts themselves (`*.mp4`, `*.checkpoints/`) are gitignored and harmless to
  leave, but the run directory is not harmless.
- **Nested `npm run` fails at deep worktree paths on Windows.** Each nested `npm run` adds
  `node_modules/.bin` directories to `PATH`. At deep `.claude/worktrees/*` paths that overflows
  cmd.exe's `PATH`, and the step fails with `'node' is not recognized as an internal or external
  command`. `npm run build` nests three levels deep. Run the steps of the `build` scripts in
  [package.json](../package.json) and [src/common/package.json](../src/common/package.json) with
  `node` directly instead, for example `node ./src/schemas/dereferenceSchemas.cjs` from
  `src/common/` and `node node_modules/typescript/bin/tsc` from the root.

- **`--dry-run` prints no warnings.** A dry run forces the log level to `silent`, so stdout holds only
  the test plan. A fixture that checks a warning has to run its steps instead. The detection fixtures
  in [core-artifacts/detection/](core-artifacts/detection) use `runShell` steps, which need no browser.

- **Results mask environment variable values** ([ADR 01178](../adrs/01178-mask-environment-variable-values-in-every-output-by-default.md)).
  A run shows every value it substitutes or loads, and every secret-looking variable, as `***NAME***` in
  its results and logs. A test that reads a substituted value back from the results sees
  the mask. Read the real value from the runtime instead, such as a `variables` export or a file the
  step wrote. Or list the variable in `publicVariables` on the spec. Steps compare real values, so
  fixtures that assert through steps are unaffected. A spec that references `$HOME` masks every path
  under it in the whole run's report. The registry is process-wide, so [hooks.js](hooks.js) resets it
  before each test.

## Fixture concurrency & the resource-aware scheduler

The combined core fixture suite ([core-core.test.js](core-core.test.js), driven by
[core-artifacts/config.json](core-artifacts/config.json)) runs in one `concurrentRunners: 2` pass;
the runner's resource-aware scheduler (ADR 01001 area, `createResourceRegistry`/`runResourceAware`
in `src/core/utils.ts`) keeps it safe:

- **Recordings serialize on a `"display"` mutex on every platform.** Per-context Xvfb displays do
  NOT make concurrent recordings safe. Driver sessions still clobber each other, giving "invalid
  session id". While any recording is present in a run, all driver contexts serialize. Only
  non-driver HTTP and shell work stays parallel. The runner sets `report.recordingSerialized =
  true`, surfaced to consumers such as hints as `results.recordingSerialized`.
- **A nested `doc-detective` run has its own `"display"` mutex.** A `runShell` test that starts one takes
  no display in the outer run, so two of them can capture the screen at once. If the nested run records
  the screen, give the test a browser step first, such as a `goTo`. The outer scheduler then serializes
  it, as long as the outer run has a screen recording of its own. CI's `recording` bundle does. Run
  alone, the spec can still overlap. [autorecord-defaults.spec.json](core-artifacts/recording/autorecord-defaults.spec.json) is the
  example.
- **Never set `concurrentRunners` in the shared `core-artifacts/config.json`.** Other suites load
  the same file, such as `appium-port-conflict.test.js`, which probes single-Appium port-conflict
  behavior. A leaked `concurrentRunners: 2` starts a second Appium server while port 4723 is held.
  That cascades into hundreds of unrelated browser failures. Set it on the specific concurrent pass
  only.

## What a pull request runs (ADR 01269)

The PR gate runs a Linux-first slice. The release gate (`release.yml`) runs everything before it
publishes: every OS, every test file, every fixture leg, and both coverage ratchets. See
[ADR 01269](../adrs/01269-linux-first-pr-gate.md).

- **Fixtures wait for `ci:full` or an approval** ([ADR 01323](../adrs/01323-run-the-fixture-fan-out-on-approval-or-ci-full.md)).
  A PR's mocha matrix runs on every push. Its fixture fan-out runs only once the PR is approved or labeled
  `ci:full`. Until then, a code PR's `all-checks` fails fast, saying the fixtures haven't run.
- **Platforms.** Ubuntu always. Add a platform with a PR label. Once fixtures run, the labels also choose
  their platforms. Adding or removing one re-runs the gate:

  | Label | Adds |
  |---|---|
  | `ci:full` | the fixture fan-out, before approval. Add it only to a PR that's about to merge |
  | `ci:windows` | Windows mocha cells and fixture legs |
  | `ci:macos` | macOS mocha cells and fixture legs |
  | `ci:ios` | macOS, plus the iOS fixture legs |
  | `ci:android` | the Android KVM fixture legs |
  | `ci:all-os` | all of the above |

  A changed path whose name contains a platform word opts in on its own, for example
  `appWindows.ts`, `iosSimulator.ts`, `apps-android/`, or a `.ps1` file. The words are in
  `PLATFORMS` in [scripts/select-test-matrix.cjs](../scripts/select-test-matrix.cjs). If you know
  your change affects a platform and the path doesn't say so, add the label. Otherwise the
  regression surfaces in the release run after merge and blocks the publish.
- **Test files.** [scripts/select-tests.cjs](../scripts/select-tests.cjs) runs the `test/*.test.js`
  files that import a changed `src/**/*.ts`, followed through `dist/`. It adds every test that
  spawns the CLI or names a `dist` file. A change anywhere else (helpers, servers, fixtures,
  `src/common`, JSON, scripts, workflows, package files) runs every test. So does a change that
  reaches `test/hooks.js`, which most core files do. A new test that reaches product code through a
  path string, not an import, is invisible to it. Give the string a `dist/…` path, or accept that
  the release run catches it.
- **Shards and legs.** Ubuntu node 24 runs 4 mocha shards on a PR (2 at release). The `general`
  fixture bundle runs as two legs, on a PR and at release.
- **A full run on demand.** Add `ci:full` to run the PR's fixtures, on the platforms its other labels pick.
  For every OS and leg, run the `Test` workflow by `workflow_dispatch` on your branch.

## Coverage ratchets

- **The root ratchet runs in the release gate only** ([ADR 01269](../adrs/01269-linux-first-pr-gate.md)).
  A PR runs Linux-only, selected tests without coverage, so it can't produce the union. A coverage
  drop therefore fails the release run after merge. It blocks every release on that branch until
  it's fixed. To fix it, read the `root-coverage` artifact of the failed release run. Add
  tests for the uncovered lines, or re-baseline per the rules below, and land the fix as a new PR.
- **Root coverage gates on the cross-platform union** of the full matrix, not a single OS. That matrix
  is 3 OS on node 24, plus ubuntu on node 26. Each matrix cell uploads pruned raw V8 coverage; a `coverage-merge` job merges and
  reports (see `.github/workflows/test.yml`, `scripts/prune-coverage.cjs`,
  `scripts/merge-coverage.cjs`, `scripts/check-coverage-ratchet.cjs`).
  - `tsconfig.json` pins `newLine: "lf"`. Raw V8 coverage encodes character offsets into the
    emitted `dist/**/*.js`, so dist must be byte-identical across OS. **Do not revert.**
  - **The union wobbles ~0.4pp run-to-run** (flaky E2E cells cover slightly different
    browser/driver functions). When re-baselining `coverage-thresholds.json`, set each value BELOW
    the lowest observed run and keep `tolerance` ≈ 0.4. Never set thresholds to a single run's
    peak.
  - **Downward re-baselines are allowed with justification** for code exercised only
    out-of-process. The fixture jobs run through the GitHub Action, so their runtime is invisible
    to in-process mocha V8 coverage. Cover what's hermetically coverable first, then re-baseline
    with the rationale in the commit message.
  - You can't measure the union locally, since it needs all matrix cells. Set thresholds at or
    below the observed CI union, so the floor (threshold − tolerance) clears it.
- **`src/common`'s ratchet baseline is a genuine 100%** on all four metrics. If the common ratchet
  fails, it's likely a real regression from your change. Run `npm run compile` in `src/common`
  first, though. Otherwise mocha can't import `dist/index.js` and c8 reports 0%.

## CI flake triage playbook

**Always read the actual job logs first**, before blaming a workflow or mocha timeout. Use
`gh run view --job <id> --log`, or `gh run view <run-id> --log-failed` to jump straight to the
failed steps. Pipe to `tail` for the end. Most of the entries below were misdiagnosable
from config alone.

**Check the PR head before you rerun an npm-test run.** [npm-test.yaml](../.github/workflows/npm-test.yaml)
puts every run of a branch in one concurrency group, `test-<head_ref>`, with
`cancel-in-progress: true`. Rerunning a run from an older head takes that group and cancels the
current head's run. Compare the run's `headSha` (`gh run view <runId> --json headSha`) with
`gh pr view <n> --json headRefOid` first. When they differ, rerun the current head's run instead.

Known flake signatures and dispositions:

| Signature | Diagnosis | Action |
|---|---|---|
| `All providers failed for firefox nightly_<buildId>` in the install step | A per-runner download blip, since firefox `latest` resolves to a Nightly on rotating mirrors. It's not a buildId-gone or code regression. Sibling matrix jobs install the same build fine | `gh run rerun --job <jobId>`, or `gh run rerun <runId> --failed` once the run completes. A `Couldn't validate` or `isn't a recognized driver binary path` driver error is code, not a flake |
| iOS leg fails with `POST /session ... aborted due to timeout` | Likely a cold WebDriverAgent build. The macOS runner pool serves mixed Xcode images with per-image WDA caches. A leg landing on the rarer image therefore pays a 10–25 min xcodebuild. The runner retries session timeouts when a slow-startup ceiling was declared (ADR 01033) | Check the WDA cache-restore line in the log, and whether the retry fired, before blaming the fixture |
| An iOS leg passes but runs ~15 min long, and the log shows `Session start attempt 1 of 2 failed (... aborted due to timeout); retrying.` | WebDriverAgent was launched from the prebuilt products (ADR 01110) but never came up. The session start waited out its ceiling (900 s for mobile web), and the retry succeeded. Seen once in ~60 measured legs; the cause isn't known yet | Not a fixture or product regression. If it recurs, capture Appium's server log for that leg to see why WDA didn't start |
| Any leg fails with `Appium server on port <n> failed to start within 120 seconds` (``Couldn't start Appium: …`` since [ADR 01305](../adrs/01305-recover-from-appium-startup-failures.md)) | Two causes reproduce on Windows: an abandoned `~/.cache/appium/locks/*.lock`, which blocks every later start, and an `EPERM` crash when servers start together. Doc Detective recovers from both | Read `Appium's last output` in the error. It names the cause. Don't assume a slow runner |
| Windows legs: DLL-init crash `0xC0000142`, or a one-off goTo timeout | Transient runner issues | Rerun failed jobs after the run completes |
| A `fixtures / recording (windows-latest)` shard fails one headed-Chrome test on its first `goTo` with ``the page didn't load within `timeout` (30000 ms)``, and the retry on a fresh session times out too | Chrome's own navigation to a local page hangs, before any `waitUntil` code runs. The cause isn't known. Seen in release runs 49859259001 (`annotate-transitions-and-duration`) and 50066020780 (`rec-perm-ffmpeg-uppercase-mp4`), and in none of about 20 earlier shards. The tests after it loaded the same pages | Rerun the failed job once the run completes. If it recurs, count it against the shards that passed, and capture Chrome's log before changing a timeout |
| `npm test` dies with exit code 124 | Historically the runner-entrypoint self-kill watchdog leaked a timer into mocha (fixed in #368). Exit 124 here can be a literal `process.exit(124)`, so don't assume a GNU `timeout(1)` wrapper | Read the log tail for what actually exited |
| TS2307 `Cannot find module 'webdriverio'` at compile | An optionalDependency install was silently skipped. Compile-time types must not reference optional packages through `typeof import(...)`. Local type stubs fixed this in #369, and `pngjs` is a latent twin | Fix the type coupling, don't chase npm |
| `mobile-web-ios (macos)` (or another iOS leg) fails in a `wda-check` step with `Error: No elements matched selector or text` (``Couldn't find element `…`.`` since 5.0) (log tail also shows `Terminate orphan process … (Simulator)`) | iOS-simulator/WebDriverAgent timing flake: the WebView content hadn't rendered when the `find` ran. Distinct from the session-timeout row above (the session started fine here). Sibling legs and reruns pass. **Not code** when the diff can't touch iOS/mobile-web rendering (e.g. an install-script or diagnostic-string change) | Confirm the change class can't affect iOS mobile-web, then `gh run rerun --job <jobId>` once the run completes |
| `mobile-web-ios (macos-latest)` fails `ios-safari-default-browser` on its first `goTo` with ``Couldn't open URL: the page didn't load within `timeout` (30000 ms).``, and the log shows `Context navigation outlived its goTo` after both attempts | The simulator's first Safari page load after a cold WebDriverAgent build took over 30 s, twice in a row. Seen once. The later tests in the same job loaded their pages in about 3 s | Not code when the diff can't touch `goTo` or the iOS surface. Rerun the failed job once the run completes. If it recurs, raise the first `goTo`'s `timeout` in that fixture or look at the retry (ADR 01252) |
| A bundled fixture leg (e.g. `general (ubuntu)`) fails on `guards/expression-embedded-failure` with ``Error: Couldn't match `exitCodes`: the command returned exit code 1, not one of [0].`` | A transient shell or runner blip on a `runShell` or `runCode` step. The spec passes on adjacent commits and on rerun. The `guards/` group rides inside the `general` bundle, so the failing leg name doesn't name the spec. Read the log for the actual `specId`. **Not a regression** when the diff can't touch shell execution | Verify it passed on an adjacent commit, then rerun the failed job after the run completes |
| `vale` job fails with `##[error]Vale and reviewdog exited with status code: 1` while the log shows `reviewdog: fail to get diff: GET https://api.github.com/repos/.../pulls/<n>: 503` | GitHub API outage collateral. reviewdog couldn't fetch the PR diff. Lint findings fail this job too, per [ADR 01101](../adrs/01101-vale-gates-the-whole-repo-and-fails-on-errors.md), so read the log before assuming infrastructure. Check [githubstatus.com](https://www.githubstatus.com/) | Wait for GitHub to recover, then `gh run rerun <runId> --failed`. Don't chase docs style. Run `vale --minAlertLevel=error` locally, from `docs/`, to confirm content is clean |
| `vale` fails with `reviewdog: fail to get diff: ... 422 Server Error: Sorry, this diff is taking too long to generate` | The PR's diff is too large for GitHub's API, usually because of regenerated schema output. [PR #785](https://github.com/doc-detective/doc-detective/pull/785) failed at 401,000 added lines and above. At 386,000 it passed on one commit and failed on the next, so that's about the limit. reviewdog stops before it reports, so CI linted nothing | Run Vale locally on the changed docs, and say so in the PR. `vale` isn't a required check, so it doesn't block the merge. Rerunning didn't help at either size. A much smaller diff is the only reliable fix. |
| A `fixtures / general (windows-latest)` leg fails `sessions/start-surface-parallel` (`start-surface-parallel-mixed`) with `Element not found within timeout` (``Couldn't find an element within `timeout` …`` since 5.0) on the `find` for `PAGE par1` against the parallel-opened `par-chrome` session | **Root-caused in [ADR 01088](../adrs/01088-goto-verifies-it-left-the-blank-document.md), tracked in [#696](https://github.com/doc-detective/doc-detective/issues/696).** A fresh Chromium session on `windows-latest` occasionally stays parked on `data:,`, its initial blank document ([ADR 01084](../adrs/01084-retry-unnavigated-context.md)). It's alive, not a crash page, simply never navigated. Every `goTo` wait condition passes trivially against that blank page. The navigation therefore reported success, and the failure surfaced later on a `find` that had nothing to find. 01084's retry probes the context's PRIMARY session only. `par-chrome` is a SECONDARY session from `startSurface`, so it was never covered. Two wrong diagnoses were burned first. A cold-session timeout was disproved, because a 30s find consumed the full 30s. A routing or activation bug was disproved by audit, then conclusively by the fixture's reordered firefox assertion PASSing | `goTo` now verifies it left `data:,`, re-issues once, and FAILs with a clear message otherwise. **If this signature reappears, the failing step should now be the `goTo`, not a later `find`.** If it is still a `find`, that is a NEW mode. Pull the `fixture-output-general-windows-latest` artifact and read which step failed first. Never reach for a bigger timeout here |
| `test / Test (windows-latest, node 24, shard 1)` fails a `getRunner()` title assertion because the title is empty. The assertion message ends with `(session at data:,)`, naming the blank document. Both `first runner should work` and `should work with custom config` hit it | **Root-caused in [ADR 01102](../adrs/01102-getrunner-verifies-it-left-the-blank-document.md).** This is the Chromium blank-document mode of [ADR 01088](../adrs/01088-goto-verifies-it-left-the-blank-document.md), at a call site 01088 never covered. `getRunner` hands out a raw WebdriverIO session, so `runner.url()` skipped `goTo`'s guard. The browser stayed on its unnavigated start page, whose title is empty. The suite's `this.retries(2)` could not heal it. Every attempt starts a fresh session that can park again. It reproduced on `main`, so it gated unrelated PRs. Measured at 4 of 48 suite runs, across 4 of 8 jobs, before the fix, and 0 of 48 after it. The probe reads `data:,` on about a fifth of fresh-session navigations, so most parkings never reached an assertion that would notice | `getRunner` now verifies the navigation left `data:,`, re-issues once, and throws otherwise. **If this reappears, the failure should name the navigation, not the title.** A message reporting `session at <a real URL>` is a DIFFERENT mode. Read the log for a `WebDriverError` instead. The `ECONNREFUSED when running "title"` seen from this block is session death, not this |
| A `fixtures / general (windows-latest)` leg fails an `http/mock-request*` test on the `goTo` after a `mockRequest` step: ``Couldn't open URL: the page didn't load within `timeout` (30000 ms).`` (before ADR 01252, ``Command browsingContext.navigate with id 19 timed out after 180000ms!``). The log shows ``Context navigation outlived its goTo `timeout`; retrying on a fresh session``, and the retry hangs the same way | **Fixed by [ADR 01257](../adrs/01257-intercept-only-mocked-urls-in-chrome.md).** A mock used to make Chrome pause every request, page loads included, and Chrome sometimes never continued one ([ADR 01233](../adrs/01233-retry-chrome-context-left-on-about-blank.md)). `mockRequest` now pauses only requests its URL can match. Seen before the fix in runs 46350240234, 46454070366 and 47239215653. **Seen once with the fix**, in run 47994043573 (about 1 in 16 Windows `general` jobs). Only `mock-request-document` hung, on all three attempts. It's the one test whose page load is itself mocked, and the 12 other mock tests passed. It doesn't reproduce locally (40 of 40), and the page is paused and answered once, so it isn't a double interception | Rebase a branch that lacks ADR 01257. Otherwise, rerun the job, then read the debug log for the hang. Every paused request logs `mockRequest paused <id> (<type>) on <session or the browser>: <url>`, then `mockRequest fulfilled\|continued <id> in <n> ms.` once Chrome acknowledges the answer. A failed answer logs `mockRequest couldn't answer <id>: <error>` instead, so check for that line first. With `Fetch.fulfillRequest timed out.`, Chrome didn't acknowledge the answer within 10 s. Any other error names its cause, which can be Chrome rejecting the answer, a closed DevTools connection, or the mock failing to build its response. An answer line followed by the goTo timeout means Chrome took the answer but never finished the navigation. Record which one in this row. No pause line for the page means the mock never paused it: check its URL against `cdpUrlPattern` in `src/core/tests/requestInterceptor.ts`, then the server and the session start. Don't raise the goTo `timeout` |
| A Windows unit leg fails `Timeout of <n>ms exceeded` on a test that normally takes milliseconds. It's a different innocent test each time, and the log timestamps around it jump by 15–52s | **Runner-side process freeze, [ADR 01105](../adrs/01105-windows-ci-freeze-allowance-for-mocha-timeouts.md).** Hosted `windows-latest` runners have days when the whole process stops for tens of seconds. It clusters by date, not by code, and Defender is ruled out (real-time protection is already off on these runners). Every enforced timeout on Windows CI now carries a 60s allowance, so a freeze shows up as a slow PASS instead | If it still fails, compare the timestamp gap with the reported `<n>`, which already includes the allowance. A gap past that is a freeze longer than any seen so far: raise `DD_TEST_FREEZE_ALLOWANCE_MS` rather than editing the test. A gap that stays under it means the test really hung, so treat it as code |
| `fixtures / recording (windows-latest)` fails a `cli/auto-capture.cjs` case (seen on `recording-autorecord-ci/ci-test-true-under-spec-false`). Its stderr shows `Context 'windows-chrome' crashed: script timeout: the script did not finish within 30000ms`, the nested heartbeat stops at `0 finished`, and the parent's own `Still running` lines stall for about 2 min, then flush within a second | **The same runner-side freeze, [ADR 01105](../adrs/01105-windows-ci-freeze-allowance-for-mocha-timeouts.md).** The browser recorder's start (`getDisplayMedia` inside `driver.execute`) hit WebDriver's 30s script timeout while the whole VM was stopped. Seen once in 51 runs. `auto-capture.cjs` now reruns a case once from a clean folder when the nested run reports `Context '…' crashed:`, so a freeze passes on the second try | If a case still fails, read its stderr. Both runs crashing with the same error is a real fault, so treat it as code. A different crash on the second run is a longer freeze: rerun the job once the run completes |
| An android leg fails fast (~6m vs its usual ~14m) with ``Couldn't boot emulator `dd-*`: it exited (code 1) before it finished booting``, and the emulator's own stderr ends in `FATAL \| Not enough space to create userdata partition. Available: <n> MB … need 7372.80 MB` | Runner disk pressure, not code. The AVD needs ~7.4 GB, and hosted ubuntu runners land just under it. One observation showed 7183 MB available, about 97% of need. It therefore tips on runner-image variation while sibling PRs pass. The emulator buries the reason. Read the `description` of the failing step in the results JSON, not just the summary line | Rerun once the run completes. `gh run rerun <runId> --failed` is refused while it's still queued or in progress. If it survives reruns, free runner disk in the workflow rather than touching the fixture |
| A macOS leg fails in about 6 min inside the `dd-cache` step with `The template is not valid ... hashFiles('package-lock.json') couldn't finish within 120 seconds`, and no `dd-output-*.json` artifact is uploaded | Runner-side I/O stall on the hosted macOS runner. `actions/cache` couldn't hash the lockfile in time, so the job died before any Doc Detective code ran. Seen once, on `apps-ios (macos-latest)`, while sibling legs on the same commit passed | Not code. Rerun the failed job once the run completes. If it recurs on several legs at once, check [githubstatus.com](https://www.githubstatus.com/) before touching `.github/actions/dd-cache` |
| `apps-ios (macos-latest)` fails `Gate on results` because `ios-record-mp4` reports ``Couldn't save the device recording, because it returned no data.`` (older versions: `The device recording returned no data; nothing was saved.`), while every other iOS step passed | The simulator's screen recording came back empty. Seen once, on a PR that only touched `audit`, which can't reach iOS recording. Sibling iOS legs on the same commit passed | Not code when the diff can't touch recording or the iOS surface. Rerun the failed job once the run completes. If it recurs, check the recording payload handling in the iOS recorder before blaming the runner |
| An `apps-android` leg fails `android-interactions` (or a sibling Settings spec) with `No element matched {"elementText":"System",...} on the app surface within 30000ms (... scrolled 1 time(s) ...)`, and a find for a top-of-list entry such as `Network & internet` fails the same way | The emulator's Settings app never rendered its list, so even the first row is missing. This is an emulator flake. App-surface finds go through `appSurface.ts`. The same job passed on sibling PRs and on reruns of the same commit | Rerun the failed job once the run completes. A run where only `System` fails and `Network & internet` is found is a DIFFERENT mode. There the auto-scroll didn't reach the row, so read the scroll attempts in the log |
| A manual `npm-test.yaml` dispatch fails 6 `Heretto Upload Integration` tests with `401` errors on every OS | The `HERETTO_*` repository secrets stopped authenticating, usually an expired or revoked `HERETTO_TOKEN`. Only a manual dispatch forwards them, so PR and release runs skip the suite. Release runs used to forward them too, so an expired token blocked releases. [ADR 01248](../adrs/01248-release-gate-skips-live-heretto-tests.md) took the suite out of the release gate | Not code. A maintainer rotates `HERETTO_TOKEN` in the repository's Actions secrets. Check that `HERETTO_USERNAME` is the account that issued the token, then dispatch again. Don't forward the secrets from `release.yml` again |
| A screenshot compare with a URL `path` fails `Couldn't decode PNG for comparison. The URL reference (...) may not be a valid PNG. Error: ENOENT ... <tmpdir>/doc-detective/<md5>_<name>.png` | **Root-caused, fixed.** Every run shares `<os.tmpdir()>/doc-detective/`, and each run's `cleanTemp()` sweeps it when it finishes. A concurrent run finishing between the download and the compare deleted the reference. In CI that was the nested run inside `capture/screenshot-paths.spec.json`, beside `screenshot-reference-local` in the `general` bundle. The compare now uses the downloaded bytes, never the temp file. Remote spec inputs (a Markdown input was silently dropped the same way) are copied into a folder from `makeRunTempDir()`, which only the owning run removes | If it reappears, find what else reads a path `fetchFile` returned after an `await`, and move it to the returned `data` or a `makeRunTempDir()` folder |
| An Android KVM leg logs `Couldn't download an Android SDK package (attempt 1/3), so Doc Detective is retrying. ... Error on ZipFile unknown archive` (older versions: `Transient Android SDK download error (attempt 1/3); retrying: ...`), the `install android` step ends milliseconds later as a success, and every `avdmanager create` then fails with `Package path is not valid. Valid system image paths are: null` | The system-image download hit a CDN blip, and the CLI exited mid-retry with code 0. The retry backoff's timer is `unref()`'d, so nothing kept the process alive during the 2 s sleep. The retry and the `isSystemImageComplete` integrity probe never ran, and the workflow's retry-once fallback didn't fire. Tracked in [#754](https://github.com/doc-detective/doc-detective/issues/754) | Rerun the failed job once the run completes. The rerun passes because the download succeeds. The real fix is the retry-timer bug in #754, not a fixture change. Confirm the signature by the gap between the warn line and the next step: milliseconds, not the 2 s backoff |
| `fixtures / recording (macos-latest)` fails `recording-autorecord-defaults/headless-firefox` with `its MP4 exists under runDir`, and the nested run's context passed | **Root-caused, fixed.** Two nested runs recorded the screen at once, each with its own `"display"` mutex. On GitHub's macOS runners, FFmpeg gets frames for at most one of two AVFoundation screen captures that overlap. The other never creates its `.mkv`, ignores `q`, and is killed after 15 s, so the automatic recording reports `SKIPPED` with `couldn't save the automatic recording` and `No such file or directory`. In a repro, one of the two was lost in 10 of 10 overlapping pairs, and none in 20 serial runs. When `headed-firefox` lost instead, its case accepted the skip and the job passed | The tests that record the screen now hold the outer run's `"display"`. If it returns, read the case's `autoRecording:` line, which names the result and the reason, and look for another screen recording in the same seconds |
| A `fixtures / general (windows-latest)` leg exits 1 with no results file. The log ends in `TypeError: Cannot set properties of undefined (setting 'readable') at WindowsPtyAgent._cleanUpProcess`, thrown from a timer. About 1 s earlier, a `tty` step SKIPPED with `PTY could not be created on this platform: Unsupported fd type: UNKNOWN` | node-pty's `WindowsPtyAgent` constructor threw before assigning `_inSocket`. Its conout worker still ran the process, and the orphan's deferred cleanup crashed the run. `guardOrphanedPtyAgentCleanup` in [src/core/ptyWatchdog.ts](../src/core/ptyWatchdog.ts) stubs the missing socket so that cleanup finishes | Should no longer recur. If it does, check that `spawnPtyBackgroundCommand` still guards the prototype, since the node-pty package layout may have changed. Then check whether the agent's cleanup reads another field the constructor sets late |
| A `fixtures / general` leg fails `sessions/totp` (`totp-shape-and-same-window`) with `bad codes: <a> <b>`: two different 6-digit codes | **Root-caused, fixed.** The `codes` step started with under 3 s left in the 30 s window, so `waitForFreshTotpWindow()` slept until the boundary. Timers run on a monotonic clock and `Date.now()` on the wall clock, so the timer woke a millisecond before the wall clock crossed. Code A came from the old window, and B waited again and came from the new one. Seen in release run 47475805597. The wait now loops until 3 s or more remain | If it reappears, compute which windows the two codes belong to (the secret is the public RFC 6238 one). Adjacent windows alone don't prove the wait returned early. A runner stall of 3 s or more between the two evaluations does the same. Compare the step's start time in the debug log with the window boundary. Suspect `waitForFreshTotpWindow()` in `src/core/totp.ts` only when the step started with under 3 s left and no stall shows. Don't loosen the fixture to accept adjacent codes |
| `fixtures / toolchains (windows-latest)` fails with `EPERM: operation not permitted, rename '...\dd-toolchains\tools\<tool>\<version>.tmp-<pid>-<ms>\a0\<tool>' -> '...\<tool>\<version>'`, a different toolchain (`go`, `php`, …) each time | **Fixed.** Windows briefly locks files a process just ran (antivirus, the indexer). The install's verify step runs the new binary just before the install moves the folder into place, and that move had no retry. `installToolchain` in [src/runtime/toolchains.ts](../src/runtime/toolchains.ts) now retries the move on `EPERM`, `EBUSY`, or `EACCES` for about 2 s, and the `rmSync` before it uses `maxRetries` | If it reappears, the lock outlasted the retry. Rerun the job once the run completes. If it recurs, lengthen `LOCK_RETRY_DELAYS_MS` rather than adding a sleep before the move |
| A Node 26 unit shard fails one test with `Uncaught TypeError: Cannot read properties of undefined (reading 'Symbol(client)')` at `Timeout.onHttp2SessionIdleTimeout` in `node:internal/deps/undici`. The named test may use no network | Node's own HTTP/2 client (seen on 26.13.1) throws from an idle timer after an earlier `fetch` in the process. Mocha blames whichever test is running | Rerun the failed job, then `all-checks`. A stack that includes a Doc Detective frame is code |

## CI environment reference

- **Hosted macOS runners pre-grant TCC permissions at image-build time** (Accessibility to
  Xcode-Helper/osascript/bash, ScreenCapture to bash, AppleEvents to osascript). This is why
  mac2/WDA app sessions and ffmpeg avfoundation recording fixtures work on `macos-latest` with no
  grant step. Runtime `sqlite3` inserts into TCC.db are unreliable on modern images, so don't add
  them. The apps×windows/macos fixture legs set `DD_FIXTURES_REQUIRE_PASS=1`
  ([../scripts/check-fixture-results.cjs](../scripts/check-fixture-results.cjs)) so an image
  regression fails loudly instead of reading as all-SKIPPED green.
- **The macOS `mobile-web-ios` leg starts with no WebDriverAgent build, on purpose**
  (`wdaFirstUse` in [../scripts/select-fixture-bundles.cjs](../scripts/select-fixture-bundles.cjs),
  ADR 01214). It skips the WebDriverAgent restore and `install ios`, and clears the build the weekly
  `dd-cache` entry may carry. Its run then builds WebDriverAgent before the first iOS session, which
  adds a few minutes. A context warning that starts `No WebDriverAgent build is cached` is expected
  there. `apps-ios` still restores and prebuilds (ADR 01116), so it covers a run that finds a build.
  The leg's gate sets `DD_FIXTURES_REQUIRE_PASS_SPECS=ios-wda-first-use`, so that spec must PASS. A
  skip of it fails the job, even when other specs in the bundle pass.
- **Agents use the Android emulator only, never a physical device.** The maintainer's phone may be
  plugged in. Target every `adb` command with `-s emulator-NNNN`, and leave any serial that isn't
  `emulator-*` alone: no shell, input, install, or settings changes.
- **Android AVD home must be pinned.** `avdmanager` and the `emulator` binary resolve the AVD
  directory from different env vars on hosted runners; the shared `androidAvdHome()` helper in
  `src/runtime/androidInstaller.ts` pins `ANDROID_AVD_HOME` for both. Symptom of a regression:
  emulator dies instantly with `Unknown AVD name`. That's visible only when the emulator's stdout AND
  stderr are both captured.
- **Non-skip Android runs happen only on Linux with KVM**; mac/win/no-KVM legs capability-SKIP by
  design.
- **The hosted `ubuntu-latest` SDK has `platform-tools` but no `emulator` package.** A cache step
  that restores `$ANDROID_HOME/system-images` alone leaves an SDK with images and no emulator. The
  Android preflight installs the package there (ADR 01215). Before that fix the context skipped with
  `avdmanager create exited 1: Error: "emulator" package must be installed!`.

## CodeQL false positives on managed-tool execution

CodeQL's `js/command-line-injection` flags places where the CLI runs its own managed toolchain
from a path derived from user config. One example is `verifyDriverBinary` running a cached
WebDriver's `--version` through `execFile`. This is a false-positive class: the "user-provided value" is the
user's own config, there's no shell, and the path is allowlisted. Code-level barriers (basename
sets, anchored regexes) do **not** satisfy the taint query, so don't burn time trying. Resolution is
to dismiss the alert:

```bash
gh api -X PATCH repos/<owner>/<repo>/code-scanning/alerts/<n> \
  -f state=dismissed -f dismissed_reason="false positive" -f dismissed_comment="..."
```

Dismissing a security alert requires explicit repo-owner authorization first. This matters because
CodeQL is the one merge-blocking check (see
[../docs/maintenance/release-operations.md](../docs/maintenance/release-operations.md)).
