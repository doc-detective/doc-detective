import path from "node:path";
import { setConfig, applyCiAutoRecordDefault, getAvailableApps } from "./config.js";
import { detectTests, startRunDefaults, endRunDefaults } from "./detectTests.js";
import { resolveTests } from "./resolveTests.js";
import {
  log,
  cleanTemp,
  applyVerifiedMarkers,
  applyBadgeAnchoredTests,
  deepMerge,
  replaceEnvs,
  parseShard,
  selectSpecsForRun,
  type ShardResult,
} from "./utils.js";
import { beginRunMasking, looksSecret, maskDeep, maskedVariableNames, registerEnvValue, setPublicVariables } from "./masking.js";
import {
  runSpecs,
  runViaApi,
  shardSpecs,
  affectedSpecs,
  type AffectedResult,
  emptyReport,
  getRunner,
  runNeedsAvailableApps,
  installAutoScreenshotPackages,
} from "./tests.js";
import {
  telemetryAllowed,
  telemetryNotice,
  prewarmTelemetry,
  abortTelemetryWarmup,
  loadTelemetry,
  sendRunTelemetry as sendTelemetry,
  flushRunTelemetry as awaitTelemetryFlush,
} from "./telemLite.js";
import { readFile, resolvePaths } from "./files.js";
import { compareWithEarlierRun } from "./compareRuns.js";
import { displayPath } from "../cliOutput.js";
import { apiEnvSet } from "../envFlag.js";
import { checkChangedRef, configDependencies } from "./affected.js";

export { runTests, getRunner, detectTests, detectAndResolveTests, resolveTests, readFile, resolvePaths, awaitTelemetryFlush };


/**
 * Detects and resolves tests based on the provided configuration.
 * Chains setConfig -> detectTests -> resolveTests.
 *
 * @async
 * @param {Object} options
 * @param {Object} options.config - The configuration object
 * @returns {Promise<Object|null>} Resolved tests object or null if none found
 */
async function detectAndResolveTests({ config, detectApps = true }: any) {
  return detectAndResolveFromConfig(await setConfig({ config, detectApps }));
}

// detectTests -> resolveTests for a config setConfig already produced.
async function detectAndResolveFromConfig(config: any, { strictSpecs = false, run }: { strictSpecs?: boolean; run?: object } = {}) {
  // Non-enumerable, so it stays out of serialized payloads.
  Object.defineProperty(config, "_strictSpecs", { value: strictSpecs, enumerable: false, configurable: true });
  // The run that owns the input defaults detection sets (ADR 01298).
  Object.defineProperty(config, "_run", { value: run, enumerable: false, configurable: true });
  const detectedTests = await detectTests({ config });
  rejectInvalidSpecs(config, strictSpecs);
  if (!detectedTests || detectedTests.length === 0) {
    log(config, "warning", "Couldn't find any tests in the input.");
    return null;
  }
  const resolvedTests = await resolveTests({ config, detectedTests });
  // Resolving can find more, such as a `matrix` mistake (ADR 01240).
  rejectInvalidSpecs(config, strictSpecs);
  // Carry the full qualified input set forward so the verification
  // write-back can reach prose-only files that produced no spec (see
  // qualifyFiles' `config._qualifiedFiles`).
  // Non-enumerable, so it stays out of serialized payloads (see qualifyFiles).
  if (resolvedTests) {
    Object.defineProperty(resolvedTests, "_qualifiedFiles", {
      value: config._qualifiedFiles || [],
      configurable: true,
      writable: true,
    });
  }
  return resolvedTests;
}

function rejectInvalidSpecs(config: any, strictSpecs: boolean) {
  if (strictSpecs && config._invalidSpecs?.length) {
    throw new Error(
      `Couldn't run tests: these test specifications aren't valid:\n${config._invalidSpecs
        .map(({ path, reason }: { path: string; reason: string }) => `${displayPath(path)}\n${reason}`)
        .join("\n")}\nFix them, or skip them with \`--no-exit-on-fail\` or \`exitOnFail: false\`.`
    );
  }
}

// Run tests defined in specifications and documentation source files. Returns
// the report, or the resolved test plan for a dry run. Prints nothing to stdout.
async function runTests(config: any, options: any = {}) {
  let results: any;
  const run = {};
  startRunDefaults(run, Boolean(options.resolvedTests));
  try {
    results = await runTestsAndReport(config, options, run);
    return results ?? emptyReport();
  } finally {
    endRunDefaults(run);
    // Every path that returns results has sent telemetry, and that send owns
    // the warm-up. Any other exit (no tests found, a throw) sends nothing, and
    // a programmatic caller may never call awaitTelemetryFlush, so cancel the
    // warm-up here (ADR 01132).
    if (!results) abortTelemetryWarmup();
  }
}

// A shallow copy of resolved tests that keeps non-enumerable bookkeeping, such
// as `_qualifiedFiles`.
const copyPlan = (plan: any) => Object.defineProperties({}, Object.getOwnPropertyDescriptors(plan));

async function runTestsAndReport(config: any, options: any, run: object) {
  let resolvedTests: any;
  let results: any;
  // The config file the caller loaded, read before any merge drops it: a
  // change to it runs every spec (ADR 01295).
  const configFile: string | undefined = config?._configFile;
  const envFile: string | undefined = config?._envFile;
  // An earlier run's public list and hint names don't carry over (ADR 01178).
  beginRunMasking();

  if (options.resolvedTests) {
    // TODO(ADR 01168): validate DOC_DETECTIVE_API payloads against the schema; API runs are post-v5.
    // A copy, so this run's config and selection don't change the caller's plan.
    resolvedTests = copyPlan(options.resolvedTests);
    // Caller-provided config wins over the embedded resolved-tests config
    // so CLI overrides like --dry-run / --logLevel are preserved when tests
    // come pre-resolved (DOC_DETECTIVE_API path). Without this merge, a
    // user running `--dry-run` against an orchestration-supplied resolved
    // payload would silently execute tests. Objects merge and arrays
    // replace, as in every config layer (ADR 01165), so an embedded nested
    // key the caller doesn't set survives.
    //
    // Note: the `resolvedTests.config || {}` fallback is covered (see
    // test/cli-index-adapters-coverage.test.js — a resolvedTests payload
    // with no embedded config). The second fallback, `config || {}`,
    // requires the caller to pass a falsy `config` (e.g. `runTests(undefined,
    // {resolvedTests})`); that shape currently proceeds into the runner with
    // no dryRun/logLevel signal and hits a pre-existing, unrelated defect (a
    // pre-resolved context missing platform info local resolution normally
    // adds — see the follow-up task spawned for that bug), so it isn't
    // exercised here. Left un-ignored since most of this line IS covered;
    // the residual branch is a known, tracked gap, not annotated dead code.
    const remoteFiles = resolvedTests.config?._remoteFiles;
    config = deepMerge(resolvedTests.config || {}, config || {});
    // deepMerge copies enumerable keys only. Tests resolved in this process
    // keep their download map, which sharding's tie-break reads (ADR 01275).
    if (remoteFiles) Object.defineProperty(config, "_remoteFiles", { value: remoteFiles, configurable: true, writable: true });
    // Pre-resolved tests skip setConfig, so apply its CI default here too.
    applyCiAutoRecordDefault(config);
    resolvedTests.config = config;
  }

  // Dry-run requires clean stdout so the JSON dump can be piped through
  // `jq` / `JSON.parse`. Force silent log level (which gates info logs from
  // detectAndResolveTests below) and skip the telemetry notice — both would
  // otherwise corrupt stdout at the default logLevel.
  if (config.dryRun) {
    config.logLevel = "silent";
    if (resolvedTests) resolvedTests.config = config;
  } else {
    telemetryNotice(config);
  }

  // Telemetry may contact PostHog only when both the caller's config and the
  // effective config allow it. The effective config is what setConfig makes of
  // the caller's, such as `$VAR` values it fills in, so nothing starts until
  // it's known (ADR 01132). Once it is, load the client and warm its
  // connection while the run works, so the end-of-run send pays for neither.
  // A dry run skips the warm-up: it returns early, and a programmatic caller
  // may never call awaitTelemetryFlush to cancel one left in flight.
  let telemetryOn = false;
  const startTelemetry = (effectiveConfig: any) => {
    telemetryOn = telemetryAllowed(config) && telemetryAllowed(effectiveConfig);
    if (!telemetryOn) return;
    if (!config.dryRun) prewarmTelemetry(effectiveConfig);
    loadTelemetry();
  };
  // The config every run decision below reads. Pre-resolved tests skip
  // setConfig, so the merged config above is already effective; otherwise it's
  // setConfig's output.
  let effectiveConfig = config;
  // Whether the orchestration API runs this (tests execute remotely). Read from
  // the effective config, so an API key that only arrives through setConfig
  // still counts; both deferred browser detection and the dispatch below
  // depend on it. A plan handed in from the API setting runs here. The file form
  // counts only with that plan: a stray setting mustn't move a run (ADR 01319).
  // Read at each call, after setConfig, whose loadVariables can set it.
  const planFromApi = () =>
    process.env.DOC_DETECTIVE_API?.trim() || (options.resolvedTests && apiEnvSet());
  const runsViaApi = (c: any) =>
    Boolean(!planFromApi() && c?.integrations?.docDetectiveApi?.apiKey);
  let willRunViaApi = false;

  // The schema checks `shard`'s shape; index ≤ total is checked here, before
  // detection, so a bad value fails fast (ADR 01275).
  if (resolvedTests) {
    // Fails fast only; shardSpecs parses the value again when it deals.
    if (effectiveConfig.shard) parseShard(effectiveConfig.shard);
    checkChangedRef(effectiveConfig);
    startTelemetry(effectiveConfig);
    willRunViaApi = runsViaApi(effectiveConfig);
  } else {
    effectiveConfig = await setConfig({ config, detectApps: false });
    // Fails fast, before detection; shardSpecs parses the value again later.
    if (effectiveConfig.shard) parseShard(effectiveConfig.shard);
    checkChangedRef(effectiveConfig);
    startTelemetry(effectiveConfig);
    willRunViaApi = runsViaApi(effectiveConfig);
    resolvedTests = await detectAndResolveFromConfig(effectiveConfig, {
      // Invalid specs reject unless `exitOnFail: false` (ADR 01199).
      strictSpecs: options.strictSpecs ?? effectiveConfig.exitOnFail !== false,
      run,
    });
    if (!resolvedTests || resolvedTests.specs.length === 0) {
      // log() in src/core/utils.ts recognizes "warning", not "warn" —
      // see the matching note in the JIT pre-flight catch below.
      log(config, "warning", "Couldn't resolve any tests.");
      return null;
    }
  }

  // Affected selection narrows the filtered specs before sharding, so every
  // shard deals from the same list (ADR 01295). A change to the config file,
  // to the project `.env` the CLI loaded, or to the env file its
  // `loadVariables` names, or to the config's pronunciation file, runs everything.
  const runConfig = resolvedTests.config;
  const configFiles = [
    configFile,
    envFile,
    typeof runConfig?.loadVariables === "string" ? path.resolve(runConfig.loadVariables) : undefined,
    ...configDependencies(runConfig),
  ];
  const affected: AffectedResult | undefined = await affectedSpecs(
    selectSpecsForRun(resolvedTests.specs, runConfig),
    runConfig,
    { configFiles: configFiles.filter((file): file is string => typeof file === "string") }
  );
  if (affected) {
    resolvedTests = copyPlan(resolvedTests);
    resolvedTests.specs = affected.specs;
  }

  // Shard once, after the filters and before anything provisions the run, so
  // browser detection, the plan, and the runtime preflight see only this
  // shard's slice (ADR 01275). The runners reuse this result. The copy keeps
  // non-enumerable bookkeeping such as `_qualifiedFiles`.

  let sharded: ShardResult | undefined;
  if (resolvedTests.config?.shard) {
    sharded = shardSpecs(selectSpecsForRun(resolvedTests.specs, resolvedTests.config), resolvedTests.config);
    resolvedTests = copyPlan(resolvedTests);
    resolvedTests.specs = sharded.specs;
  }

  // An empty shard runs and sends nothing, so it skips detection too.
  if (!options.resolvedTests && !sharded?.empty && !affected?.empty) {
    // Browser detection, deferred from setConfig so a run whose contexts
    // can't use it skips it (ADR 01133). Any run that can still gets the same
    // environment.apps, as do API-dispatched runs, which send the resolved
    // config to the API.
    const resolvedConfig = resolvedTests.config;
    if (
      !resolvedConfig.dryRun &&
      (willRunViaApi || runNeedsAvailableApps(resolvedTests.specs))
    ) {
      resolvedConfig.environment.apps = await getAvailableApps({ config: resolvedConfig });
    }
  }

  prepareMasking(resolvedTests, config);

  // Join the self-update check the CLI started concurrently with detection /
  // resolution (which execute no tests). If a newer version was found,
  // `options.updateJoin` re-execs the process here — BEFORE any test runs or
  // any dry-run output is emitted — preserving the "update before the run"
  // guarantee while the registry latency was hidden behind resolution. A no-op
  // (undefined) for the programmatic API and whenever auto-update is gated off.
  if (typeof options.updateJoin === "function") {
    await options.updateJoin();
  }

  // The CLI prints the plan. A library leaves stdout alone.
  if (config.dryRun) {
    cleanTemp();
    if (telemetryOn) {
      await sendTelemetry(config, "runTests:dryRun", {
        specs: resolvedTests.specs.length,
      });
    }
    // The plan matches resolvedTests_v3 (ADR 01186), so the runner's own
    // `_`-prefixed bookkeeping on the config and specs stays out of it. Users
    // can't write such keys there: both objects reject unknown keys.
    const publicKeys = (node: any) => Object.fromEntries(Object.entries(node ?? {}).filter(([key]) => !key.startsWith("_")));
    // A sharded plan holds this shard's slice of the filtered specs, as the
    // run would (ADR 01275). An unsharded plan is unchanged.
    return withRawShard(
      maskDeep({
        ...resolvedTests,
        config: publicKeys(resolvedTests.config),
        specs: resolvedTests.specs.map(publicKeys),
        ...(affected && { affected: affected.affected }),
      }),
      sharded?.shard
    );
  }

  // Just-in-time install: inspect the resolved specs to learn which heavy
  // npm packages and which browser binaries this run will actually use, then
  // install them in one batched step before any test executes. The lazy
  // resolver in src/runtime/loader.js is still defensive for any code path
  // this inference might miss, but the steady-state expectation is that
  // every loadHeavyDep() call below hits the warm-cache fast path.
  //
  // Browser installs are gated by `getAvailableApps()` — if the requested
  // browser is already detectable, we skip the install entirely.
  //
  // Skipped entirely for API-backed runs (willRunViaApi, above): the
  // orchestration API executes tests remotely, so installing browsers/runtime
  // locally would burn network and disk for nothing.
  if (willRunViaApi || affected?.empty) {
    log(
      config,
      "debug",
      affected?.empty
        ? "Skipping runtime pre-flight install — the change affects no specs."
        : "Skipping runtime pre-flight install — run is dispatched via Doc Detective Orchestration API."
    );
  } else try {
    const { inferRuntimeNeeds, SCREENSHOT_PACKAGES } = await import("../runtime/inferRuntimeNeeds.js");
    const { ensureRuntimeInstalled } = await import("../runtime/loader.js");
    // The config runSpecs reads, always set by now (the dryRun check above
    // reads it). setConfig deep-clones the caller's config, so auto-capture
    // settings come from here, and the auto-screenshot flag below lands here,
    // never on the caller's object (ADR 01177).
    const runConfig = resolvedTests.config;
    const needs = inferRuntimeNeeds(resolvedTests, {
      configShell: config.shell,
      autoScreenshot: runConfig.autoScreenshot,
      autoRecord: runConfig.autoRecord,
    });
    const ctx = { cacheDir: config.cacheDir };
    // Bridge the runtime modules' logger contract to core/utils.ts:log()
    // so config.logLevel filters npm install stdout/stderr (which the
    // runtime logs at "debug") and prevents flooded output during a
    // routine `doc-detective` run. Both use the level "warning".
    // c8 ignore justification (preflightLogger through the matching `if
    // (needs.browsers.size > 0)` block below, per ADR 01017): the outer
    // shell above (willRunViaApi dispatch, the try/inferRuntimeNeeds setup)
    // is exercised offline in test/cli-index-adapters-coverage.test.js with
    // `wait`-only specs, whose inferred needs are empty
    // (npmPackages.size === 0, browsers.size === 0) — proving the shell runs
    // without proving this logger or either preflight body does.
    // `preflightLogger` is only ever CALLED from inside these bodies (passed
    // as `deps.logger` to ensureRuntimeInstalled/ensureBrowserInstalled), so
    // it's defined-but-never-invoked for every offline spec. Actually
    // entering either `if` body requires a resolved spec whose steps need a
    // heavy npm package (e.g. pngjs for screenshot diffing) or an
    // uninstalled browser, and `ensureRuntimeInstalled`/
    // `ensureBrowserInstalled` are called from HERE with only `deps.logger`
    // bridged — not `deps.spawn` — so there is no injectable seam at this
    // exact call site to fake the real npm install / browser download those
    // functions perform (their own spawn/fetch seams are exercised directly
    // in test/runtime-helpers-coverage.test.js,
    // test/runtime-infer-needs.test.js, and test/runtime-loader.test.js).
    // Forcing this block in a unit test would mean either a real network
    // install (slow, flaky, mutates the shared cache dir) or re-stubbing the
    // same seam its own module tests already prove — the latter wouldn't be
    // testing core/index.ts's orchestration, just re-asserting loader.ts's
    // contract.
    /* c8 ignore start */
    const preflightLogger = (msg: string, level: string = "info") => log(config, level, msg);
    /* c8 ignore stop */
    // `options.installRuntime` is a test seam for the npm install.
    const install: (packages: string[]) => Promise<unknown> =
      options.installRuntime ??
      ((packages: string[]) =>
        ensureRuntimeInstalled(packages, { ctx, deps: { logger: preflightLogger } }));
    // Packages needed only by automatic screenshots install on their own, so
    // a failure turns those off for the run instead of failing it (ADR 01177).
    const autoShotPackages = needs.autoScreenshotOnly ? [...SCREENSHOT_PACKAGES] : [];
    const corePackages = [...needs.npmPackages].filter(
      (name) => !autoShotPackages.includes(name)
    );
    if (corePackages.length > 0) await install(corePackages);
    await installAutoScreenshotPackages({
      config: runConfig,
      packages: autoShotPackages,
      install,
    });
    /* c8 ignore start */
    if (needs.browsers.size > 0) {
      try {
        const { getAvailableApps, patchAppCache, clearAppCache } = await import("./config.js");
        const {
          ensureBrowserInstalled,
          requiredBrowserAssets,
          browserRefreshDue,
          getInstalledBrowsers,
        } =
          await import("../runtime/browsers.js");
        const available = await getAvailableApps({ config });
        const availableNames = new Set(available.map((a: any) => a.name));
        const installedDescriptors: {
          name: string;
          version?: string;
          path?: string;
          driverPath?: string;
        }[] = [];
        let refreshed = false;
        const installedBefore = getInstalledBrowsers(ctx);
        for (const browser of needs.browsers) {
          if (availableNames.has(browser)) {
            // Replace an outdated cached build once its daily check is due
            // (ADR 01209). Checking installed.json first keeps this offline
            // and free on most runs.
            for (const asset of requiredBrowserAssets(browser)) {
              if (!browserRefreshDue(asset, ctx)) continue;
              const before = installedBefore.find((b) => b.name === asset)?.installedVersion;
              const result = await ensureBrowserInstalled(asset, {
                ctx,
                deps: { logger: preflightLogger },
              });
              if (result.version !== before) {
                // The old build is gone. Drop the cached app paths now, so a
                // later failure in this loop can't leave them pointing at it.
                refreshed = true;
                clearAppCache(config);
              }
            }
            continue;
          }
          // requiredBrowserAssets returns [] for safari (ships with the OS)
          // and any unknown name, so the loop body simply no-ops for those.
          const assets = requiredBrowserAssets(browser);
          // `path` is optional: an asset can be recorded as installed while
          // its binary can't be located, in which case patchAppCache builds a
          // descriptor with no driverPath and the app falls through to the
          // runtime fallback rather than carrying a bogus path.
          const assetResults: Record<
            string,
            { path?: string; version: string }
          > = {};
          for (const asset of assets) {
            assetResults[asset] = await ensureBrowserInstalled(asset, {
              ctx,
              deps: { logger: preflightLogger },
            });
          }
          if (assets.length === 0) continue;
          // Capture the paths/versions ensureBrowserInstalled just resolved so
          // patchAppCache can rebuild this browser's descriptor without a
          // second full probe.
          if (browser === "chrome") {
            installedDescriptors.push({
              name: "chrome",
              version: assetResults.chrome?.version,
              path: assetResults.chrome?.path,
              driverPath: assetResults.chromedriver?.path,
            });
          } else if (browser === "firefox") {
            installedDescriptors.push({
              name: "firefox",
              version: assetResults.firefox?.version,
              path: assetResults.firefox?.path,
              driverPath: assetResults.geckodriver?.path,
            });
          }
        }
        // Patch the available-apps cache with what the preflight just
        // materialized so a subsequent runSpecs/getRunner call is a cache HIT
        // and skips a redundant full re-probe. Driver *presence* did not change
        // across the install — only the browser binary arrived — so patchAppCache
        // rebuilds each descriptor from the install results and still runs the
        // functional verifyDriverBinary gate. Fail-open: it invalidates the
        // entry on any error, so a downstream re-probe is still the safety net.
        // After a replacement the cache was dropped: let the next lookup
        // re-probe rather than patch a partial entry.
        if (!refreshed && installedDescriptors.length > 0) {
          await patchAppCache(config, installedDescriptors);
        }
      } catch (browserErr: any) {
        log(
          config,
          "debug",
          `Browser pre-flight check skipped: ${browserErr?.message ?? browserErr}`
        );
      }
    }
    // Git Bash preflight: when shell-based steps resolve to `bash` on
    // Windows, materialize Git Bash up front (existing Git for Windows, or a
    // one-time MinGit download). Failure degrades to on-demand resolution —
    // runShell retries the same resolver and FAILs the step with an
    // actionable message if bash still can't be provisioned.
    if (needs.windowsBash && process.platform === "win32") {
      try {
        const { resolveWindowsBash } = await import(
          "../runtime/windowsBash.js"
        );
        await resolveWindowsBash({
          cacheDir: config.cacheDir,
          deps: { logger: preflightLogger },
        });
      } catch (bashErr: any) {
        log(
          config,
          "warning",
          `Couldn't install Git Bash before the run: ${bashErr?.message ?? bashErr}. \`runShell\` steps that use \`bash\` try the install again when they run.`
        );
      }
    }
    /* c8 ignore stop */
  } catch (err: any) {
    /* c8 ignore start - this catch's only practical trigger today is a
     * throw from inside the c8-ignored preflight block above (a real npm
     * install / browser download failure); inferRuntimeNeeds() is
     * documented pure/non-throwing (degrades to "no need" on malformed
     * input — see runtime/inferRuntimeNeeds.ts) so it cannot reach this
     * catch on its own. No hermetic path to this line without the same
     * un-injectable network/spawn dependency as the block it guards. */
    // log() in src/core/utils.ts recognizes "warning", not "warn" — using
    // the wrong key would make this branch silent at every log level.
    log(
      config,
      "warning",
      `Couldn't install runtime dependencies before the run: ${err?.message ?? err}. Doc Detective installs each one when a step needs it.`
    );
  }
  /* c8 ignore stop */

  // If the effective config carries an API key, run tests via API instead of locally
  if (affected?.empty) {
    // Nothing affected: the run runs nothing, setup included (ADR 01295).
    results = { ...emptyReport(), ...(sharded?.shard && { shard: sharded.shard }) };
  } else if (willRunViaApi) {
    // Run test specs via API
    results = await runViaApi({
      resolvedTests,
      apiKey: effectiveConfig.integrations.docDetectiveApi.apiKey,
      sharded,
    });
  } else {
    // Run test specs locally
    results = await runSpecs({ resolvedTests, sharded });
  }
  if (affected && results && typeof results === "object") results.affected = affected.affected;
  // Compare with an earlier run before any reporter reads the results (ADR
  // 01244). A run that matched nothing has no runId and nothing to compare.
  if (results?.runId) compareWithEarlierRun(resolvedTests.config ?? config, results);
  // The full results tree is a debug-only dump — the reporters (terminal
  // summary, json/runFolder files) already render results for the user, and at
  // the default `info` level this pretty-printed tree floods the terminal with
  // a duplicate of what the reporters write. Keep it available under `debug`.
  log(config, "debug", "RESULTS:");
  log(config, "debug", results);
  log(config, "info", "Cleaning up and finishing post-processing.");

  // Clean up
  cleanTemp();

  // `verification.write` (ADR 01140): "existing" (the default) fills what pages
  // declare, true also declares it on passing pages and tests, false writes
  // nothing back. Read from the effective config, so the CLI's --verification
  // reaches it.
  const write = effectiveConfig?.verification?.write ?? "existing";

  // Badge-anchored write-back — see ADR 01141. Runs before the verification
  // write-back, which pins the block a `meta` statement anchors: a badge
  // inserted inside that block afterwards would leave the pin stale. It also
  // inserts the statements `write: true` declares, for the same reason.
  try {
    if (write !== false) applyBadgeAnchoredTests({ config, results, init: write === true });
  } catch (err: any) {
    log(config, "warning", `Couldn't write badge-anchored tests back to the source files: ${err?.message ?? err}`);
  }

  // Verification write-back: fill Doc Detective's `verified-by` entries in the
  // source docs where the named test/spec passed. No-op when no page names a
  // check; never throws (warns and continues on per-file errors).
  if (write !== false) {
    try {
      // resolvedTests is always set here (runTests returns early otherwise), so the
      // only fallback needed is for the pre-resolved (DOC_DETECTIVE_API) path, which
      // never populates _qualifiedFiles — there, the write-back is limited to the
      // report's content paths and can't reach prose-only pages.
      const qualifiedFiles = resolvedTests._qualifiedFiles || [];
      if (options.resolvedTests && qualifiedFiles.length === 0) {
        log(
          config,
          "debug",
          "Verified write-back: pre-resolved run has no qualified-file list; only report content paths are scanned (prose-only pages skipped)."
        );
      }
      applyVerifiedMarkers({ config, results, files: qualifiedFiles, init: write === true });
    } catch (err: any) {
      log(config, "warning", `Couldn't write \`verified-by\` entries back to the source files: ${err?.message ?? err}`);
    }
  }

  // Send telemetry
  if (telemetryOn) await sendTelemetry(config, "runTests", results);

  // Every reporter, `-o`, `--json`, and the JS API return read this (ADR 01178).
  return withRawShard(maskDeep(results), results?.shard);
}

// `shard` stays unmasked: `merge` rehashes its keys against `runKey`, so a
// masked path would fail the check (ADR 01275). It holds only spec paths,
// specIds, counts, and hashes.
function withRawShard(masked: any, shard: any) {
  return shard ? { ...masked, shard } : masked;
}

// Masking's run-start pass (ADR 01178), once the run's specs are resolved and
// before anything they hold prints: the run's public names, every
// secret-looking variable, and every `$NAME` the specs will substitute.
function prepareMasking(resolvedTests: any, config: any) {
  const lists = [resolvedTests.config?.publicVariables, config.publicVariables];
  for (const spec of resolvedTests.specs ?? []) {
    lists.push(spec.publicVariables);
    for (const test of spec.tests ?? []) lists.push(test.publicVariables);
  }
  setPublicVariables(lists.flatMap((list) => (Array.isArray(list) ? list : [])));
  for (const [name, value] of Object.entries(process.env)) {
    if (looksSecret(name)) registerEnvValue(name, value);
  }
  // replaceEnvs registers each value it substitutes. The specs must stay
  // unsubstituted until each step runs, so this visits a clone's strings and
  // throws the results away. JSON is enough: resolved specs are plain JSON,
  // parsed from spec files and inline statements.
  JSON.parse(JSON.stringify(resolvedTests.specs ?? []), (_key, value) => {
    try {
      if (typeof value === "string") replaceEnvs(value);
    } catch {
      // A variable that refers to itself fails the step that uses it, not the run.
    }
    return value;
  });
  const names = maskedVariableNames();
  if (names.length > 0) {
    const noun = names.length === 1 ? "value of 1 variable" : `values of ${names.length} variables`;
    log(config, "debug", `Masking the ${noun}: ${names.join(", ")}.`);
  }
}
