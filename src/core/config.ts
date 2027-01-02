import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { validate } from "../common/src/validate.js";
import { defaultFileTypes } from "../common/src/fileTypes.js";
import { log, spawnCommand, loadEnvs, replaceEnvs, configErrorMessage, allSchemas, locationForOutput, warnIfV2 } from "./utils.js";
import { checkDeprecatedEnv, clearPendingEnvWarnings, isCI, setEnvWarningSink } from "../envFlag.js";
import { spawn as spawnChild } from "node:child_process";
import { loadHeavyDep, resolveHeavyDepPath } from "../runtime/loader.js";
import { getBrowsersDir, readInstalledRecord } from "../runtime/cacheDir.js";
import { packageRoot, ownVersion } from "../runtime/heavyDeps.js";
import { verifyDriverBinary, geckodriverBinaryInCache } from "../runtime/browsers.js";
import { setAppiumHome } from "./appium.js";
import { loadDescription } from "./openapi.js";

export { setConfig, applyCiAutoRecordDefault, renameDeprecatedConfigKeys, getAvailableApps, getBrowserDiagnostics, getEnvironment, resolveConcurrentRunners, clearAppCache, patchAppCache, verifyAppDrivers, detectInstalledBrowserDrivers, selectInstalledBuild, fileTypeObject };

// Rename deprecated config keys in place, in each config source before they're
// merged, so a later source wins whichever name either one uses (ADR 01169).
// Setting both names in one source is an error. It also drops the deprecated
// `debug` key, which does nothing (ADR 01308). Calls `warn` at most once per
// deprecated key across all the sources. Callers should capture the messages
// and log them after they merge the sources, so the merged `logLevel` applies.
// The deprecated `debug` values the schema accepts, after Ajv's type coercion.
const DEBUG_VALUES = new Set<unknown>([true, false, "stepThrough", "true", "false", 1, 0]);

function renameDeprecatedConfigKeys(
  sources: (Record<string, any> | null | undefined)[],
  warn: (message: string) => void
) {
  let renamed = false;
  let debugSet = false;
  for (const config of sources) {
    // A removal, not a rename: nothing replaces `debug`. 6.0 deletes the key (#888).
    // Only values the schema allows are dropped, so a bad one still fails validation.
    // Validation coerces "true", "false", 1, and 0 to booleans, so they count too.
    if (config?.debug === null) delete config.debug;
    if (config && DEBUG_VALUES.has(config.debug)) {
      debugSet = true;
      delete config.debug;
    }
    // null means absent, so drop it: left in, it would meet another source's
    // beforeAll in the merge and read as both set.
    if (config?.beforeAny === null) delete config.beforeAny;
    if (config?.beforeAny === undefined) continue;
    // The same goes for beforeAll: only a non-null value conflicts.
    if (config.beforeAll != null) {
      // The schema's own message; config-coverage's "ends the both-set error"
      // test keeps the two aligned. No fallback on purpose: if the schema moves
      // the message, that test should fail, so no stale text ever ships.
      throw new Error(`Couldn't load the config: ${allSchemas().config_v3.errorMessage.not}`);
    }
    config.beforeAll = config.beforeAny;
    delete config.beforeAny;
    renamed = true;
  }
  if (renamed) warn("`beforeAny` is deprecated. Rename it to `beforeAll`.");
  if (debugSet) warn("`debug` is deprecated and does nothing. Remove it.");
}

/**
 * A candidate browser app plus the driver binary that must be functional for
 * it to be offered. `driverPath`/`driverName` may be absent when the binary
 * can't be located cheaply — in that case the app passes through and the
 * runtime session attempt (plus cross-browser fallback) is the safety net.
 */
interface AppDriverDescriptor {
  app: any;
  driverName?: string;
  driverPath?: string;
}

/**
 * Layer 2 of the driver-resilience strategy: gate each candidate browser on
 * its driver *executing*, not merely existing on disk. A present-but-broken
 * driver (e.g. a partially downloaded geckodriver on Windows) is excluded so
 * the runner never builds a doomed session for it; the default-browser picker
 * then moves to the next available engine. Drivers without a resolvable path
 * pass through unchecked. Pure and injectable so it unit-tests without real
 * binaries.
 */
async function verifyAppDrivers(
  descriptors: AppDriverDescriptor[],
  {
    verify,
    logger,
  }: {
    verify: (
      driverName: string,
      driverPath: string
    ) => Promise<{ ok: boolean; error?: string }>;
    logger?: (msg: string, level?: string) => void;
  }
): Promise<any[]> {
  const out: any[] = [];
  for (const d of descriptors) {
    if (!d.driverName || !d.driverPath) {
      out.push(d.app);
      continue;
    }
    const res = await verify(d.driverName, d.driverPath);
    if (res.ok) {
      out.push(d.app);
    } else if (logger) {
      logger(
        `Excluding ${
          d.app?.name ?? d.driverName
        } from available browsers: its ${d.driverName} driver is present but did not validate (${
          res.error ?? "no error reported"
        }). Possible causes include a partial or corrupt download, a permissions issue, or a missing dependency.`,
        "warning"
      );
    }
  }
  return out;
}

// Map of Node-detected platforms to common-term equivalents
const platformMap: any = {
  darwin: "mac",
  linux: "linux",
  win32: "windows",
};

/**
 * Sets up and validates the configuration object for Doc Detective
 * @async
 * @param {Object} config - The configuration object to process
 * @param {boolean} [detectApps=true] - Populate `environment.apps`. runTests
 *   passes false and detects after resolution, only when the run needs it.
 * @returns {Promise<Object>} The processed and validated configuration object
 * @throws Will exit process with code 1 if configuration is invalid
 */
// A fileType entry as an object: a built-in name becomes a copy of its
// definition, and an object passes through. The schema already limits names;
// this throws a named error if the schema and the table ever drift apart.
function fileTypeObject(fileType: any) {
  if (typeof fileType === "object") return fileType;
  if (!defaultFileTypes[fileType]) {
    throw new Error(`Unknown fileType "${fileType}". Use one of: ${Object.keys(defaultFileTypes).join(", ")}.`);
  }
  return structuredClone(defaultFileTypes[fileType]);
}

// Unset autoRecord means off in CI (ADR 01251): a recorded context runs
// serially (ADR 01001), so recording by default throws away concurrency
// where nobody watches the videos. Set at the config level, so a spec- or
// test-level `autoRecord` still wins, and every reader agrees. setConfig and
// runTests' pre-resolved path (which skips setConfig) both call it.
function applyCiAutoRecordDefault(config: any) {
  if (config && config.autoRecord === undefined && isCI()) config.autoRecord = false;
}

async function setConfig({ config, detectApps = true }: any) {
  // An earlier run that failed before it had a sink left its warnings queued.
  clearPendingEnvWarnings();

  // Set environment variables from file. A missing file would leave every
  // $VAR unset with no sign of why, so say which file it was.
  if (config.loadVariables) {
    const loaded = await loadEnvs(config.loadVariables, { override: false });
    if (loaded.status === "FAIL") {
      log(
        config,
        "warning",
        `Couldn't load variables from ${path.resolve(config.loadVariables)} (config \`loadVariables\`): ${loaded.description}`
      );
    }
  }

  // Load environment variables for `config`. replaceEnvs rewrites in place, so
  // work on a copy: the caller's object stays unchanged across runs. JSON, not
  // structuredClone, to match the clone validate() applies just below.
  config = replaceEnvs(JSON.parse(JSON.stringify(config)));

  // Rename deprecated keys. The runner reads only the config it's given (ADR
  // 01152), so that's the one source. The callback only captures the warning,
  // and the rename rejects both names; config_v3's `not: {required}` is the
  // backstop for callers that skip the rename.
  const deprecations: string[] = [];
  renameDeprecatedConfigKeys([config], (message) => deprecations.push(message));
  for (const message of deprecations) log(config, "warning", message);

  // Validate inbound `config`. Thrown, not logged: the caller prints it once.
  const validityCheck = validate({ schemaKey: "config_v3", object: config, structuredErrors: true });
  if (!validityCheck.valid) {
    throw new Error(configErrorMessage("", validityCheck.errorObjects, config), { cause: validityCheck.errors });
  }
  config = validityCheck.object;
  applyCiAutoRecordDefault(config);
  // Environment warnings print at this config's level, for JS API callers too.
  const logged = config;
  setEnvWarningSink((message) => log(logged, "warning", message));
  checkDeprecatedEnv();
  // After the sink, so a repeat JS API run warns at its own level.
  warnIfV2(validityCheck);

  // Replace fileType strings with objects. The schema limits the strings to the
  // built-in names. Copy the default: the normalizing below mutates entries in
  // place, and common's table is shared by every run.
  config.fileTypes = config.fileTypes.map(fileTypeObject);

  // Standardize value formats
  if (typeof config.input === "string") config.input = [config.input];
  if (typeof config.beforeAll === "string") {
    if (config.beforeAll === "") {
      config.beforeAll = [];
    } else {
      config.beforeAll = [config.beforeAll];
    }
  }
  if (typeof config.afterAll === "string") {
    if (config.afterAll === "") {
      config.afterAll = [];
    } else {
      config.afterAll = [config.afterAll];
    }
  }
  config.fileTypes = config.fileTypes.map((fileType: any) => {
    if (fileType.inlineStatements) {
      if (typeof fileType.inlineStatements.testStart === "string")
        fileType.inlineStatements.testStart = [
          fileType.inlineStatements.testStart,
        ];
      if (typeof fileType.inlineStatements.testEnd === "string")
        fileType.inlineStatements.testEnd = [fileType.inlineStatements.testEnd];
      if (typeof fileType.inlineStatements.ignoreStart === "string")
        fileType.inlineStatements.ignoreStart = [
          fileType.inlineStatements.ignoreStart,
        ];
      if (typeof fileType.inlineStatements.ignoreEnd === "string")
        fileType.inlineStatements.ignoreEnd = [
          fileType.inlineStatements.ignoreEnd,
        ];
      if (typeof fileType.inlineStatements.step === "string")
        fileType.inlineStatements.step = [fileType.inlineStatements.step];
    }
    if (typeof fileType.extensions === "string") fileType.extensions = [fileType.extensions];
    if (typeof fileType.includeStatements === "string") fileType.includeStatements = [fileType.includeStatements];
    if (fileType.markup) {
      fileType.markup = fileType.markup.map((markup: any) => {
        if (typeof markup?.regex === "string") markup.regex = [markup.regex];
        return markup;
      });
    }
    if (fileType.extends) {
      // If fileType extends another, merge the properties. The schema limits
      // `extends` to the built-in names, so the lookup always finds one.
      const extendedFileTypeRaw = defaultFileTypes[fileType.extends];
      const extendedFileType = JSON.parse(JSON.stringify(extendedFileTypeRaw));
      if (extendedFileType) {
        if (!fileType.name) {
          fileType.name = extendedFileType.name;
        }
        // Merge extensions
        if (extendedFileType?.extensions) {
          fileType.extensions = [
            ...new Set([
              ...(extendedFileType.extensions || []),
              ...(fileType.extensions || []),
            ]),
          ];
        }
        // Merge inlineStatements
        if (extendedFileType?.inlineStatements) {
          if (fileType.inlineStatements === undefined) {
            fileType.inlineStatements = {};
          }
          const keys = [
            "in",
            "testStart",
            "testEnd",
            "ignoreStart",
            "ignoreEnd",
            "step",
          ];
          for (const key of keys) {
            if (
              extendedFileType?.inlineStatements?.[key] ||
              fileType?.inlineStatements?.[key]
            ) {
              // Set drops repeated strings. A repeated `in` object stays, and
              // collection drops the duplicate statements it finds.
              fileType.inlineStatements[key] = [
                ...new Set([
                  ...(extendedFileType?.inlineStatements?.[key] || []),
                  ...(fileType?.inlineStatements?.[key] || []),
                ]),
              ];
            }
          }
        }
        // Merge markup array
        if (extendedFileType?.markup) {
          fileType.markup = fileType.markup || [];
          extendedFileType.markup.forEach((extendedMarkup: any) => {
            const existingMarkupIndex = fileType.markup.findIndex(
              (markup: any) => markup.name === extendedMarkup.name
            );
            if (existingMarkupIndex === -1) {
              fileType.markup.push(extendedMarkup);
            }
          });
        }
      }
    }

    return fileType;
  });

  // Detect current environment.
  config.environment = getEnvironment();
  // Dry runs return the resolved-tests preview without ever executing.
  // `environment.apps` is only surfaced in the resolved-config output here —
  // the runner paths in tests.ts re-discover apps themselves via
  // getAvailableApps rather than reading this field back — so skipping the
  // detection on a dry run avoids the @puppeteer/browsers load, the
  // browser-cache scan, and the driver-presence probing (the work that pushes
  // dryRun.test.js past its mocha timeout on a starved windows+node22 runner)
  // with no effect on resolved output or execution.
  // `detectApps: false` defers the same detection to runTests, which runs it
  // only when a resolved context can use it (ADR 01133).
  config.environment.apps =
    config.dryRun || !detectApps ? [] : await getAvailableApps({ config });

  // Resolve concurrent runners configuration
  config.concurrentRunners = resolveConcurrentRunners(config);

  // TODO: Revise loadDescriptions() so it doesn't mutate the input but instead returns an updated object
  await loadDescriptions(config);

  return config;
}

/**
 * Resolves the concurrentRunners configuration value from various input formats
 * to a concrete positive integer for the core execution engine. Always returns
 * an integer >= 1: the CLI/config path is already schema-validated, but API
 * callers can hand core a pre-resolved config that skipped validation, so an
 * invalid value (0, NaN, a string, undefined) must not propagate — it would
 * size the worker pool and the Appium server pool to 0 and hang driver
 * contexts on an empty pool.
 *
 * @param {Object} config - The configuration object
 * @returns {number} The resolved concurrent runners value (integer >= 1)
 */
function resolveConcurrentRunners(config: any) {
  if (config.concurrentRunners === true || config.concurrentRunners === "auto") {
    // Cap at 4 for the boolean convenience option; floor at 1 in case
    // os.cpus() reports 0 (some restricted containers) so the pool is never
    // sized to 0.
    return Math.max(1, Math.min(os.cpus().length, 4));
  }
  // Coerce to a positive integer; fall back to 1 for anything invalid.
  const runners = Math.floor(Number(config.concurrentRunners));
  return Number.isFinite(runners) && runners >= 1 ? runners : 1;
}

/**
 * Loads OpenAPI descriptions for all configured OpenAPI integrations.
 *
 * @async
 * @param {Object} config - The configuration object.
 * @returns {Promise<void>} - A promise that resolves when all descriptions are loaded.
 *
 * @remarks
 * This function modifies the input config object by:
 * 1. Adding a 'definition' property to each OpenAPI configuration with the loaded description.
 * 2. Removing any OpenAPI configurations where the description failed to load.
 */
async function loadDescriptions(config: any) {
  if (config?.integrations?.openApi) {
    const failed: any[] = [];
    for (const openApiConfig of config.integrations.openApi) {
      try {
        openApiConfig.definition = await loadDescription(
          openApiConfig.descriptionPath,
          config.origin
        );
      } catch (error: any) {
        log(
          config,
          "error",
          `Couldn't load the OpenAPI description from ${locationForOutput(openApiConfig.descriptionPath)}: ${error.message}`
        );
        failed.push(openApiConfig);
        // Affected selection still needs the path (ADR 01295).
        (config._failedDescriptions ??= []).push(openApiConfig.descriptionPath);
      }
    }
    // Remove failed configurations after iteration
    if (failed.length > 0) {
      config.integrations.openApi = config.integrations.openApi.filter(
        (item: any) => !failed.includes(item)
      );
    }
  }
}

// Detect aspects of the environment running Doc Detective.
function getEnvironment() {
  const environment: any = {};
  // Detect system architecture
  environment.arch = os.arch();
  // Detect system platform
  environment.platform = platformMap[process.platform];
  // Versions that fingerprint a run in its report (ADR 01163). An unknown own
  // version leaves the optional field out rather than present but undefined.
  const version = ownVersion();
  if (version) environment.docDetectiveVersion = version;
  environment.nodeVersion = process.versions.node;
  environment.osRelease = os.release();
  return environment;
}

// Module-level cache for available apps detection, keyed by the
// resolved browsers-cache directory. The lookup is cache-dir-sensitive
// (the same process might detect different browsers depending on
// config.cacheDir or DOC_DETECTIVE_CACHE_DIR), and lazy-install can
// materialize new browsers between calls — so a single process-global
// slot would (a) cross-contaminate different cacheDir values and (b)
// return stale "no browsers" results after a JIT pre-flight install (which now
// patches this cache in place — see patchAppCache — rather than clearing it).
// Avoids redundant browser-cache scans and driver-presence probing for repeat
// lookups against the same cache dir.
const cachedAppsByDir: Map<string, any[]> = new Map();

function cacheKeyFor(config: any): string {
  // Reuse `getBrowsersDir` so the key respects every override the rest
  // of the runtime honors (env var > config.cacheDir > default cache).
  return getBrowsersDir({ cacheDir: config?.cacheDir });
}

function clearAppCache(config?: any) {
  if (config === undefined) {
    cachedAppsByDir.clear();
    return;
  }
  cachedAppsByDir.delete(cacheKeyFor(config));
}

/**
 * A browser the JIT preflight just installed, described by the paths/versions
 * `ensureBrowserInstalled` already resolved. Enough to rebuild the same app
 * descriptor `getAvailableApps` would, without re-scanning the browsers cache.
 */
interface InstalledBrowserDescriptor {
  name: string; // "chrome" | "firefox"
  version?: string;
  path?: string;
  driverPath?: string; // chromedriver / geckodriver binary
}

/**
 * Patch the module-level available-apps cache for `config`'s cache dir with the
 * browsers a JIT preflight just installed, so the *next* `getAvailableApps`
 * call is a cache HIT and skips a full re-probe (browser scan + driver-presence
 * + `verifyDriverBinary`) — replacing the previous `clearAppCache` +
 * lazy-re-probe.
 *
 * Correctness: driver *presence* discovery (which appium-*-driver packages are
 * on disk) did not change across the install — only the browser binary arrived
 * — so each descriptor is rebuilt from the install results and gated on the
 * SAME two checks `getAvailableApps` uses: the matching appium-*-driver package
 * present (presence) AND `verifyDriverBinary` (Layer 2, functional). A browser
 * that fails either gate is left out — matching `getAvailableApps`, which would
 * also exclude it — so a later cache hit reports exactly what a fresh probe
 * would.
 *
 * Fail-open: on any error, or when there is nothing to add, we DELETE the cache
 * entry so the next `getAvailableApps` re-probes from scratch — never a stale
 * or partial hit. `verify`/`detectDrivers` are injectable for hermetic tests.
 */
async function patchAppCache(
  config: any,
  installed: InstalledBrowserDescriptor[],
  deps: {
    verify?: (
      driverName: string,
      driverPath: string
    ) => Promise<{ ok: boolean; error?: string }>;
    detectDrivers?: (config: any) => {
      chromium: boolean;
      gecko: boolean;
      safari: boolean;
    };
  } = {}
): Promise<void> {
  const key = cacheKeyFor(config);
  try {
    const verify = deps.verify ?? verifyDriverBinary;
    const drivers = (deps.detectDrivers ?? detectInstalledBrowserDrivers)(
      config
    );
    const descriptors: AppDriverDescriptor[] = [];
    for (const b of installed ?? []) {
      if (b.name === "chrome" && b.path && b.driverPath && drivers.chromium) {
        descriptors.push({
          app: {
            name: "chrome",
            version: b.version,
            path: b.path,
            driver: b.driverPath,
          },
          driverName: "chromedriver",
          driverPath: b.driverPath,
        });
      } else if (b.name === "firefox" && b.path && drivers.gecko) {
        // Mirror getAvailableApps: firefox passes through even without a
        // resolvable driver path (Layer 4 runtime fallback), but verifies it
        // when present.
        descriptors.push({
          // `driver` mirrors chrome: getDriverCapabilities reads it to pin the
          // managed geckodriver via `appium:geckodriverExecutable`. Absent when
          // the binary couldn't be located, which leaves the session on the
          // PATH lookup appium-geckodriver falls back to.
          app: {
            name: "firefox",
            version: b.version,
            path: b.path,
            ...(b.driverPath ? { driver: b.driverPath } : {}),
          },
          driverName: b.driverPath ? "geckodriver" : undefined,
          driverPath: b.driverPath,
        });
      }
    }
    if (descriptors.length === 0) {
      // Nothing rebuildable — invalidate so the next call re-probes.
      cachedAppsByDir.delete(key);
      return;
    }
    const verifiedApps = await verifyAppDrivers(descriptors, {
      verify: (driverName, driverPath) => verify(driverName, driverPath),
      logger: (msg, level) => log(config, level ?? "warning", msg),
    });
    const existing = cachedAppsByDir.get(key) ?? [];
    const existingNames = new Set(existing.map((a: any) => a?.name));
    const additions = verifiedApps.filter(
      (a: any) => !existingNames.has(a?.name)
    );
    cachedAppsByDir.set(key, [...existing, ...additions]);
  } catch {
    // Fail-open: never leave a stale/incorrect hit behind.
    cachedAppsByDir.delete(key);
  }
}

/**
 * Which managed Appium browser drivers are present on disk, by package name.
 *
 * Presence discovery is a filesystem question — the same `resolveHeavyDepPath`
 * check `getBrowserDiagnostics` (and `ensureRuntimeInstalled`) already use — so
 * we no longer spawn `node <appium> driver list` (~17s by its own comment) to
 * learn what a package lookup answers instantly. Each key maps to exactly the
 * driver the old `appium driver list` table-regex recognized:
 *   chromium → appium-chromium-driver  (was /chromium.*installed \(npm\)/)
 *   gecko    → appium-geckodriver      (was /gecko.*installed \(npm\)/)
 *   safari   → appium-safari-driver    (was /safari.*installed \(npm\)/)
 *
 * IMPORTANT: presence (package on disk) is necessary but NOT sufficient. The
 * functional Layer 2 gate (`verifyDriverBinary`, run inside `verifyAppDrivers`)
 * still executes each driver's binary before a browser is reported available —
 * only the *presence-discovery* mechanism changed here, never the functional
 * check. `isInstalled` is injectable so this maps hermetically in unit tests.
 */
function detectInstalledBrowserDrivers(
  config: any,
  isInstalled: (name: string) => boolean = (name) =>
    Boolean(resolveHeavyDepPath(name, { cacheDir: config?.cacheDir }))
): { chromium: boolean; gecko: boolean; safari: boolean } {
  return {
    chromium: isInstalled("appium-chromium-driver"),
    gecko: isInstalled("appium-geckodriver"),
    safari: isInstalled("appium-safari-driver"),
  };
}

// Live browser/driver probing for `getAvailableApps` — the runtime gate
// that decides whether a real run can launch a browser right now.
//
// Returns the raw `@puppeteer/browsers` install list and the set of managed
// Appium browser drivers present on disk (chromium/gecko/safari), plus a
// `browserDetectionFailed` flag set only on an *unexpected* failure (the dep is
// present but fails to load/scan) so callers can skip caching. A simply-absent
// dep (lean install) is the normal "nothing installed" case, not a failure.
//
// Note: the diagnostic dump uses `getBrowserDiagnostics` instead, which
// reads doc-detective's `installed.json` record so it reports the same
// values as `doc-detective install` / `install status`.
async function probeBrowserEnvironment({
  config,
  browsersDir,
}: any): Promise<{
  installedBrowsers: any[];
  installedDrivers: { chromium: boolean; gecko: boolean; safari: boolean };
  browserDetectionFailed: boolean;
}> {
  setAppiumHome({ cacheDir: config?.cacheDir });
  const cwd = process.cwd();
  process.chdir(packageRoot() ?? cwd);
  let installedBrowsers: any[] = [];
  let browserDetectionFailed = false;
  let installedDrivers = { chromium: false, gecko: false, safari: false };
  try {
    // Detect installed browsers read-only: autoInstall=false so config
    // resolution never triggers a heavy @puppeteer/browsers install (which
    // would defeat DOC_DETECTIVE_AUTOINSTALL=0 and the lazy-install contract).
    // Provisioning is the JIT pre-flight's job (core/index.ts) when a run
    // actually needs a browser. Gate the load on a non-installing presence
    // check so a missing dep (lean install) is a normal empty result rather
    // than a thrown error; only a present-but-broken dep counts as a failure.
    const browsersInstalled = resolveHeavyDepPath("@puppeteer/browsers", {
      cacheDir: config?.cacheDir,
    });
    if (browsersInstalled) {
      try {
        const browsers = await loadHeavyDep<any>("@puppeteer/browsers", {
          ctx: { cacheDir: config?.cacheDir },
          autoInstall: false,
        });
        installedBrowsers = await browsers.getInstalledBrowsers({
          cacheDir: browsersDir,
        });
      } catch (err: any) {
        // Present but failed to load/scan (corrupt cache, API change, etc.):
        // non-fatal for detection, but surface the reason and don't cache it.
        browserDetectionFailed = true;
        log(
          config,
          "warning",
          `Browser detection failed; continuing without detected browsers: ${err?.message ?? err}`
        );
        installedBrowsers = [];
      }
    }
    // Managed Appium browser-driver presence, resolved directly from disk
    // (no child process). This replaces the old `node <appium> driver list`
    // spawn + table-regex parse: the drivers are npm packages, so a
    // `resolveHeavyDepPath` lookup answers "installed?" instantly and offline.
    installedDrivers = detectInstalledBrowserDrivers(config);
  } finally {
    // Always restore the original working directory
    process.chdir(cwd);
  }

  return { installedBrowsers, installedDrivers, browserDetectionFailed };
}

// Pick one scanned build of `name`. Several can coexist in the cache (an old
// build the installer failed to prune), and the scan lists them in directory
// order, which put the stale one first. Prefer the build installed.json records,
// the one the installer validated and that repair refreshes (ADR 01118).
interface ScannedBuild {
  browser: string;
  buildId: string;
  executablePath: string;
}

function selectInstalledBuild<T extends ScannedBuild>(
  installedBrowsers: T[],
  name: string,
  recordedBuildId: string | undefined
): T | undefined {
  const builds = installedBrowsers.filter((b) => b.browser === name);
  return builds.find((b) => b.buildId === recordedBuildId) ?? builds[0];
}

async function getAvailableApps({ config }: any) {
  // Resolve the browsers cache dir *before* chdir-ing, so a relative cacheDir
  // resolves against the user's original CWD. Reusing the same resolved path
  // for both the cache key and the
  // `getInstalledBrowsers` call below keeps `cachedAppsByDir` consistent
  // with the directory actually scanned.
  const browsersDir = getBrowsersDir({ cacheDir: config?.cacheDir });
  const key = browsersDir;
  const hit = cachedAppsByDir.get(key);
  if (hit) return hit;

  const { installedBrowsers, installedDrivers, browserDetectionFailed } =
    await probeBrowserEnvironment({ config, browsersDir });

  // Note: Edge/Microsoft Edge detection is intentionally excluded
  // Only Chrome, Firefox, and Safari are supported browsers.
  //
  // Build candidate apps with the driver binary each needs, then gate them on
  // the driver actually executing (Layer 2). Presence in `installed.json` /
  // the appium-*-driver package on disk is necessary but not sufficient — a
  // partially downloaded driver passes presence checks yet can't start a
  // session.
  const descriptors: AppDriverDescriptor[] = [];
  let recorded: Record<string, any> = {};
  try {
    recorded = readInstalledRecord({ cacheDir: config?.cacheDir }).browsers || {};
  } catch {
    // No usable record: fall back to scan order.
  }
  const pick = (name: string) =>
    selectInstalledBuild(installedBrowsers, name, recorded[name]?.installedVersion);

  // Detect Chrome
  const chrome = pick("chrome");
  const chromeVersion = chrome?.buildId;
  const chromedriver = pick("chromedriver");
  const appiumChromium = installedDrivers.chromium;

  if (chrome && chromedriver && appiumChromium) {
    descriptors.push({
      app: {
        name: "chrome",
        version: chromeVersion,
        path: chrome.executablePath,
        driver: chromedriver.executablePath,
      },
      driverName: "chromedriver",
      driverPath: chromedriver.executablePath,
    });
  }

  // Detect Firefox
  const firefox = pick("firefox");
  const appiumFirefox = installedDrivers.gecko;

  if (firefox && appiumFirefox) {
    // Resolve the geckodriver binary so Layer 2 can execute it. Best-effort:
    // if it can't be located cheaply, the descriptor carries no driverPath
    // and the app passes through to the runtime fallback (Layer 4).
    const geckodriverPath = resolveGeckodriverBinaryPath(config, browsersDir);
    descriptors.push({
      app: {
        name: "firefox",
        version: firefox.buildId,
        path: firefox.executablePath,
        // Pin the managed driver on the app so the session can pass it as
        // `appium:geckodriverExecutable`; omitted when unresolved, leaving the
        // PATH fallback in place.
        ...(geckodriverPath ? { driver: geckodriverPath } : {}),
      },
      driverName: geckodriverPath ? "geckodriver" : undefined,
      driverPath: geckodriverPath,
    });
  }

  // Detect Safari
  // config.environment may be absent for a pre-resolved DOC_DETECTIVE_API
  // config, which skips setConfig() — see ADR 01018.
  const currentPlatform = config?.environment?.platform ?? getEnvironment().platform;
  if (currentPlatform === "mac") {
    const safariVersion = await spawnCommand(
      "defaults read /Applications/Safari.app/Contents/Info.plist CFBundleShortVersionString"
    );
    const appiumSafari = installedDrivers.safari;

    if (safariVersion.exitCode === 0 && appiumSafari) {
      // safaridriver ships with macOS at a fixed path; verifying it executes
      // confirms the binary runs. Note this does NOT prove "Allow Remote
      // Automation" is enabled — that can still be off and only surface at
      // session start, where the cross-browser fallback then takes over.
      descriptors.push({
        app: { name: "safari", version: safariVersion.stdout.trim(), path: "" },
        driverName: "safaridriver",
        driverPath: "/usr/bin/safaridriver",
      });
    }
  }

  // TODO
  // Detect Android Studio
  // Detect iOS Simulator

  const apps = await verifyAppDrivers(descriptors, {
    verify: (driverName, driverPath) =>
      verifyDriverBinary(driverName, driverPath),
    logger: (msg, level) => log(config, level ?? "warning", msg),
  });

  // Don't cache a result built on a failed browser detection — a transient
  // failure must not suppress later successful detection in this process.
  if (!browserDetectionFailed) cachedAppsByDir.set(key, apps);
  return apps;
}

/**
 * Best-effort resolution of the geckodriver binary path for Layer 2's
 * functional check. Probes the browsers cache directly for the extracted
 * `geckodriver(.exe)` binary (root + one level deep) rather than loading the
 * geckodriver module and mutating the process-wide `GECKODRIVER_CACHE_DIR` —
 * that env dance would race across concurrent `getAvailableApps()` calls for
 * different cache dirs. Gated on the geckodriver package being resolvable (so a
 * lean install without it returns undefined), and returns undefined when the
 * binary can't be located so Firefox detection degrades to the runtime fallback.
 */
function resolveGeckodriverBinaryPath(
  config: any,
  browsersDir: string
): string | undefined {
  const installed = resolveHeavyDepPath("geckodriver", {
    cacheDir: config?.cacheDir,
  });
  if (!installed) return undefined;
  // Use the caller's already-resolved browsersDir — getAvailableApps resolves
  // it before probeBrowserEnvironment may chdir, so recomputing here could
  // point at a different cache tree than installedBrowsers and the cache key.
  return geckodriverBinaryInCache(browsersDir);
}

interface BrowserComponent {
  // What this component is, e.g. "chrome browser", "chromedriver",
  // "appium-chromium-driver".
  label: string;
  installed: boolean;
  // Version and/or path when known.
  detail?: string;
}

interface BrowserDiagnostic {
  name: "chrome" | "firefox" | "safari";
  // false when the browser can't run on this platform at all (Safari off macOS).
  supported: boolean;
  // true when every component Doc Detective gates on for a real run is present
  // (mirrors `getAvailableApps`).
  available: boolean;
  components: BrowserComponent[];
  note?: string;
}

// Bounded, killable Safari version probe for diagnostics. `spawnCommand`
// has no timeout and the debug-side `Promise.race` doesn't cancel the
// child, so a hung `defaults` could keep the process alive past the cap.
// Spawn it directly (no shell) with a hard kill-on-timeout. Returns the
// version string, or null if Safari is absent / the probe times out / errors.
function probeSafariVersion(timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawnChild>;
    try {
      child = spawnChild(
        "defaults",
        [
          "read",
          "/Applications/Safari.app/Contents/Info.plist",
          "CFBundleShortVersionString",
        ],
        { stdio: ["ignore", "pipe", "ignore"] }
      );
    } catch {
      resolve(null);
      return;
    }
    let stdout = "";
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // Best-effort.
      }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    timer.unref?.();
    child.stdout?.on("data", (c: Buffer | string) => {
      stdout += typeof c === "string" ? c : c.toString("utf8");
    });
    child.on("error", () => finish(null));
    child.on("close", (code: number | null) =>
      finish(code === 0 ? stdout.trim() : null)
    );
  });
}

// Per-browser, per-component status for the diagnostic dump. Always reports
// all supported browsers (Chrome, Firefox, Safari) whether or not they're
// usable, so a user can see exactly which piece is missing.
//
// Reads from the same `<cacheDir>/installed.json` record that
// `doc-detective install` / `install status` use (`readInstalledRecord`),
// NOT live `@puppeteer/browsers` / `appium driver list` probing — so the
// dump reports the SAME values as the installer (e.g. the appium-*-driver
// npm packages and the geckodriver binary that live probing misses). A
// browser is `available` when its browser binary, its webdriver, and its
// Appium driver are all recorded as installed.
async function getBrowserDiagnostics({ config }: any): Promise<{
  browsers: BrowserDiagnostic[];
  detectionFailed: boolean;
}> {
  // Track unexpected failures so the caller can warn that component status
  // may be incomplete. Reading the record is normally defensive (returns an
  // empty record on a bad/missing file), but guard it anyway, and flag a
  // throwing Safari probe below.
  let detectionFailed = false;
  let record: ReturnType<typeof readInstalledRecord>;
  try {
    record = readInstalledRecord({ cacheDir: config?.cacheDir });
  } catch {
    detectionFailed = true;
    record = { npmPackages: {}, browsers: {} };
  }
  const browsersRec = record.browsers || {};
  const platform = config?.environment?.platform;

  // Browser binaries are tracked in installed.json (matches the `@version`
  // shown by `install`/`install status`).
  const brow = (name: string) => browsersRec[name];
  // Heavy npm packages (the appium-*-driver wrappers) count as installed
  // when resolvable from the shim's node_modules OR the runtime cache —
  // the same presence check `ensureRuntimeInstalled` uses to decide
  // "already-up-to-date". The cache record alone would miss packages that
  // resolve from node_modules (e.g. a dev checkout or pre-installed deps).
  const npmInstalled = (name: string) =>
    Boolean(resolveHeavyDepPath(name, { cacheDir: config?.cacheDir }));
  const browsers: BrowserDiagnostic[] = [];

  // Chrome: browser binary + chromedriver + appium-chromium-driver.
  const chrome = brow("chrome");
  const chromedriver = brow("chromedriver");
  const appiumChromium = npmInstalled("appium-chromium-driver");
  browsers.push({
    name: "chrome",
    supported: true,
    available: Boolean(chrome && chromedriver && appiumChromium),
    components: [
      { label: "chrome browser", installed: Boolean(chrome), detail: chrome?.installedVersion },
      { label: "chromedriver", installed: Boolean(chromedriver), detail: chromedriver?.installedVersion },
      { label: "appium-chromium-driver", installed: appiumChromium },
    ],
  });

  // Firefox: browser binary + geckodriver + appium-geckodriver.
  const firefox = brow("firefox");
  const geckodriver = brow("geckodriver");
  const appiumGecko = npmInstalled("appium-geckodriver");
  browsers.push({
    name: "firefox",
    supported: true,
    available: Boolean(firefox && geckodriver && appiumGecko),
    components: [
      { label: "firefox browser", installed: Boolean(firefox), detail: firefox?.installedVersion },
      { label: "geckodriver", installed: Boolean(geckodriver), detail: geckodriver?.installedVersion },
      { label: "appium-geckodriver", installed: appiumGecko },
    ],
  });

  // Safari (macOS only): the OS-provided app + safaridriver, plus the
  // appium-safari-driver npm package. The app/driver are OS-provided (not
  // tracked in installed.json), so they're probed directly.
  const isMac = platform === "mac";
  const appiumSafari = npmInstalled("appium-safari-driver");
  let safariApp = false;
  let safariVersion: string | undefined;
  let safaridriver = false;
  if (isMac) {
    try {
      const version = await probeSafariVersion(4000);
      safariApp = version !== null;
      safariVersion = version ?? undefined;
      // safaridriver ships with macOS; it still needs `safaridriver --enable`
      // and "Allow Remote Automation" before a run can use it.
      safaridriver = fs.existsSync("/usr/bin/safaridriver");
    } catch {
      // An unexpected probe failure (not just "Safari absent") — flag it so
      // the caller can note the component status may be incomplete.
      detectionFailed = true;
    }
  }
  browsers.push({
    name: "safari",
    supported: isMac,
    available: Boolean(isMac && safariApp && safaridriver && appiumSafari),
    components: [
      { label: "Safari app", installed: safariApp, detail: safariVersion },
      {
        label: "safaridriver",
        installed: safaridriver,
        detail: safaridriver ? "/usr/bin/safaridriver" : undefined,
      },
      { label: "appium-safari-driver", installed: appiumSafari },
    ],
    note: isMac ? undefined : "Safari is only available on macOS",
  });

  return { browsers, detectionFailed };
}
