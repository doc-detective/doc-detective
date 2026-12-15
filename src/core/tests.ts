import kill from "tree-kill";
import { noteContextDone } from "./progress.js";
import { maskDeep, registerExport } from "./masking.js";
import { envFlag } from "../envFlag.js";
import { diag } from "../cliOutput.js";
import { CITATIONS_DOCS, CITE_COMMAND, deriveStepIds, findChanges, loadCitations, pagesOf, referencedFiles, selectAffected, type CitationsFor, uncitedSpecs } from "./affected.js";
import { createInterruptHandler } from "./signals.js";
import fs from "node:fs";
// webdriverio is loaded lazily via loadHeavyDep at the driverStart() call
// site so the shim's CLI startup doesn't pay its ~50MB load cost when the
// user is only running e.g. install-agents or install status. The type
// reference uses a minimal LOCAL declaration (WdioModule from ./tests/wdioTypes)
// rather than `typeof import('webdriverio')`, so `tsc` does not require the
// optional package on disk — webdriverio is an optionalDependency that npm may
// skip on a CI runner, and a hard compile-time type reference would otherwise
// turn that skipped install into an intermittent build failure.
import { loadHeavyDep, prefetchHeavyDep, resolveHeavyDepPath, type Logger } from "../runtime/loader.js";
import { requiresToolchain, resolveToolchain } from "../runtime/toolchains.js";
import { resolveTheme } from "./annotations/model.js";
import { annotate, pruneExpired, renderLayer } from "./tests/annotate.js";
import type { WdioModule } from "./tests/wdioTypes.js";
import {
  requiredBrowserAssets,
  ensureBrowserInstalled,
  type BrowserAssetName,
} from "../runtime/browsers.js";
// Single source of truth for browser/driver-requiring step keys.
import {
  BROWSER_STEP_KEYS as driverActions,
  SURFACE_SENSITIVE_STEP_KEYS,
  startSurfaceDescriptors,
  stepOpensBrowserSurface,
  stepTargetsProcessSurface,
  stepIsSurfacelessInteraction,
  testHasNonBrowserSurfaceSignal,
} from "../runtime/browserStepKeys.js";
import os from "node:os";
import {
  log,
  logLevelEnabled,
  replaceEnvs,
  selectSpecsForRun,
  phaseOf,
  parseShard,
  selectShard,
  shardRunKey,
  shardConfigKey,
  type ShardResult,
  findFreePort,
  runConcurrent,
  runResourceAware,
  createResourceRegistry,
  rollUpResults,
  createAppiumPool,
  getRunOutputDir,
  runArchivesArtifacts,
  stepsCheckDownloads,
  sanitizeFilesystemName,
  hasVariable,
  evaluateContextRequirements,
  commandOnPath,
  isRetryableSessionError,
  classifyStepFailure,
  classifyContextRetry,
  goToTargetOf,
  guardBlankDocumentNavigation,
  applyBrowserSize,
  BIDI_BROWSERS,
  hasBidi,
  emulationCapabilities,
  keepEmulationCapabilities,
  unsupportedEmulation,
  emulationOpenError,
  applyEmulation,
  isViewportFloored,
  loadAxios,
  sessionVersions,
} from "./utils.js";
import { instantiateCursor } from "./tests/moveTo.js";
import { validate } from "../common/src/validate.js";
import { normalize } from "../common/src/normalize/index.js";
import type { AutomaticRecording } from "../common/src/types/generated/report_v3.js";
import { goTo } from "./tests/goTo.js";
import { findElement } from "./tests/findElement.js";
import { runShell } from "./tests/runShell.js";
import { checkLink } from "./tests/checkLink.js";
import { typeKeys } from "./tests/typeKeys.js";
import { swipeSurface } from "./tests/swipe.js";
import { wait } from "./tests/wait.js";
import { saveScreenshot } from "./tests/saveScreenshot.js";
import {
  capPathSegment,
  stepArtifactFileName,
  resolveCheckpointsConfig,
  captureRecordingCheckpoints,
} from "./tests/recordingCheckpoints.js";
import { startRecording, NO_SESSION_SKIP } from "./tests/startRecording.js";
import { stopRecording, defaultedStopSkip } from "./tests/stopRecording.js";
import {
  browserCaptureTitle,
  jobIsFfmpegRecording,
  isFfmpegRecordingForScheduling,
  computeEffectiveConcurrency,
  jobExclusiveResources,
  checkSystemBinary,
  startFreeXvfb,
  XVFB_SCREEN_SIZE,
  isRecordingActive,
  recordStepName,
  selectRecordingToStop,
  detectRecordingNameConflict,
  getFfmpegPath,
  ffmpegPathEnv,
  resolveRecordPlan,
  planRecordingPreflight,
  createRecordingProbes,
  preflightKey,
  type RecordingPreflightResult,
} from "./tests/ffmpegRecorder.js";
import { loadVariables } from "./tests/loadVariables.js";
import { saveCookie } from "./tests/saveCookie.js";
import { loadCookie } from "./tests/loadCookie.js";
import { mockRequest, restoreMocks } from "./tests/mockRequest.js";
import { checkFile } from "./tests/checkFile.js";
import { saveState } from "./tests/saveState.js";
import { upload } from "./tests/upload.js";
import { loadState } from "./tests/loadState.js";
import { httpRequest } from "./tests/httpRequest.js";
import { clickElement } from "./tests/click.js";
import { runCode } from "./tests/runCode.js";
import { closeSurface } from "./tests/closeSurface.js";
import {
  createAppSessionState,
  appSurfacePreflight,
  isAppDriverRequired,
  stepTargetsAppSurface,
  teardownAppSession,
  createAppServerPool,
  APP_DRIVER_PLATFORMS,
  probeIosToolchain,
  probeMacScreenRecording,
  type AppSessionState,
  type AppServerPool,
} from "./tests/appSurface.js";
import { startSurfaceStep } from "./tests/startSurface.js";
import {
  createActiveSurfaceTracker,
  resolveTargetSurface,
  type ActiveSurfaceTracker,
} from "./tests/activeSurface.js";
import { isMobileTargetPlatform } from "./tests/mobilePlatform.js";
import {
  GECKODRIVER_EXECUTABLE_ARGS,
  applyDriverOptions,
} from "./tests/geckoDriver.js";
import {
  mobileBrowserGate,
  buildMobileBrowserCapabilities,
  CHROMEDRIVER_AUTODOWNLOAD_ARGS,
} from "./tests/mobileBrowser.js";
import {
  planWarmTasks,
  executeWarmTasks,
  raceBootInitiation,
  wrapInitiationEffects,
  RUNTIME_INSTALL_RESOURCE,
  type WarmPlanDeps,
  type WarmTask,
  type WarmOutcome,
} from "./warmPhase.js";
import { locateManagedWda } from "../runtime/wdaProducts.js";
import { getCacheDir } from "../runtime/cacheDir.js";
import { packageRoot } from "../runtime/heavyDeps.js";
import { detectAndroidSdk } from "../runtime/androidSdk.js";
import {
  hostAbi,
  listInstalledSystemImages,
  installAndroid,
} from "../runtime/androidInstaller.js";
import { ensureManagedWda, stopWdaBuilds } from "../runtime/iosInstaller.js";
import {
  buildAcquireDeviceDeps,
  findUia2Helpers,
  checkEmulatorAcceleration,
  hostHasKvm,
  planDeviceAcquisition,
  planAndroidToolchain,
  normalizeDeviceDescriptor,
  acquireDevice,
  createDeviceRegistry,
  teardownDeviceRegistry,
  shutdownEmulator,
  type DeviceRegistry,
} from "./tests/androidEmulator.js";
import {
  buildAcquireSimulatorDeps,
  planSimulatorAcquisition,
  acquireSimulator,
  createSimulatorRegistry,
  teardownSimulatorRegistry,
  iosMajorOfRuntime,
  type SimulatorRegistry,
} from "./tests/iosSimulator.js";
import { runBrowserScript } from "./tests/runBrowserScript.js";
import { dragAndDropElement } from "./tests/dragAndDrop.js";
import {
  createSessionRegistry,
  registerSession,
  activeDriver,
  findSession,
  sweepSessions,
  type BrowserSessionRegistry,
  type BrowserOpenOverrides,
} from "./tests/browserSessions.js";
import { parseSurfaceRef, reinterpretForSessions } from "./tests/browserSurface.js";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  setAppiumHome,
  appiumHomeForDriverPath,
  useDriversArgs,
  browserPoolDriverPackages,
} from "./appium.js";
import {
  reuseAppiumEnabled,
  appiumServerKey,
  createServerCache,
  takeServer,
  handBackServer,
  probeStatus,
  listSessions,
  allowSessionDiscovery,
  APPIUM_WATCHDOG_IMPORT,
} from "./appiumReuse.js";
import type { Server as AppiumServer } from "./appiumReuse.js";
import { resolveExpression, resolveExpressionOrThrow } from "./expressions.js";
import {
  evaluateCustomAssertions,
  evaluateGuard,
  guardReferencesSteps,
  guardReferencesEnv,
  customAssertionsReferenceSteps,
  resolveStepRouting,
  resolveTestRouting,
  computeRetryDelay,
  buildConditionContext,
} from "./routing.js";
import type { RoutingDecision, StepRoutingStatus } from "./routing.js";
import {
  getEnvironment,
  getAvailableApps,
  clearAppCache,
  resolveConcurrentRunners,
} from "./config.js";
import { uploadChangedFiles } from "./integrations/index.js";
import http from "node:http";
import https from "node:https";

// Idle browser-pool Appium servers kept between runs in this process, only
// when DOC_DETECTIVE_REUSE_APPIUM is set (ADR 01125). Empty otherwise.
// killTree is a hoisted function declaration, called only when a server dies.
// Background kill failures log at debug under the last reusing run's config.
// Used only for that log line, so last-writer-wins across concurrent runs is fine.
// Only logLevel is read (by log()).
let lastReuseConfig: { logLevel?: string } | undefined;
const appiumServerCache = createServerCache({
  kill: (server) => killTree(server.process?.pid),
  onKillError: (server, err) =>
    log(
      lastReuseConfig ?? {},
      "debug",
      `Failed to close idle Appium server on port ${server.port}: ${(err as Error)?.message ?? err}`
    ),
  idleMs: 60000,
  maxIdle: 4,
});

// The runner's appiumIsReady call sites poll at this interval. A refused
// /status on loopback fails in about a millisecond, so a tighter poll costs
// nothing and trims the lag between Appium coming up and the run noticing
// (ADR 01124). appiumIsReady's own 250ms default stays for callers that don't
// pass `pollMs`.
const APPIUM_READY_POLL_MS = 50;

export {
  runSpecs,
  runViaApi,
  androidContextPreflight,
  iosContextPreflight,
  shardSpecs,
  affectedSpecs,
  emptyReport,
  getRunner,
  useEffectiveStep,
  placeCapturePaths,
  ensureChromeAvailable,
  ensureContextBrowserInstalled,
  combinationKey,
  warmUpDecision,
  selectWarmUpTargets,
  getDriverCapabilities,
  withDriverPort,
  getDefaultBrowser,
  buildFallbackCandidates,
  driverSkipDiagnostic,
  resolveBrowserFallbackPolicy,
  resolveRetryPolicy,
  runContextWithRetries,
  shouldRepairBeforeFallback,
  isSupportedContext,
  contextRequirementsSkipMessage,
  resolveContextRequirements,
  resolveAutoScreenshot,
  resolveAutoRecord,
  buildAutoRecordStep,
  prepareContextSlot,
  forcedHeadedMessage,
  autoScreenshotSurface,
  cleanupBlockedByStuckNavigation,
  autoScreenshotsOn,
  installAutoScreenshotPackages,
  isSyntheticAutoRecordStart,
  mergeAutoRecording,
  contextResultSources,
  runContext,
  runStep,
  stopAllRecordings,
  specIsRouted,
  killTree,
  appiumServerCache,
  jobDisplayResources,
  buildWarmPlanDeps,
  warmBrowserInstall,
  prefetchMobileChromedriver,
  appiumIsReady,
  APPIUM_READY_POLL_MS,
  driverStart,
  BIDI_BROWSERS,
  hasBidi,
};

// Browser names getDriverCapabilities knows how to build caps for. `safari` is
// rewritten to `webkit` during context resolution, so both appear here.
const KNOWN_BROWSERS = ["firefox", "chrome", "safari", "webkit"];

// Tree-kill a pid and resolve only once the target process is actually gone.
// `tree-kill` is asynchronous (it shells out to `taskkill /T /F` on Windows,
// or walks `ps`/sends signals on POSIX) — callers that fire it without
// awaiting can move on (and the process can exit) before the tree is
// actually gone, orphaning a still-running browser that the pid's Appium
// server owned via its chromedriver/geckodriver child. Every place that
// tears down an Appium server process must await this instead of calling
// `kill()` bare.
//
// tree-kill's own completion callback isn't sufficient on its own: on
// Windows it fires after `taskkill /T /F` (a forceful, synchronous
// termination) exits, so the pid really is gone by then. On POSIX it fires
// once the SIGTERM signal has been *sent* to every pid in the tree, not once
// the OS has actually reaped them — a process can take a moment to exit
// after receiving SIGTERM. So after tree-kill's callback, poll
// `process.kill(pid, 0)` (which throws ESRCH once the pid no longer exists)
// with a bounded timeout, rather than trusting the callback alone.
function killTree(pid?: number, timeoutMs: number = 5000): Promise<void> {
  return new Promise<void>((resolve) => {
    if (!pid) return resolve();
    const waitForExit = async () => {
      const start = Date.now();
      while (isPidAlive(pid) && Date.now() - start < timeoutMs) {
        await new Promise((r) => setTimeout(r, 50));
      }
      // SIGTERM didn't finish the job within the timeout (e.g. a browser
      // ignoring/slow to handle it) — escalate to SIGKILL as a last resort
      // rather than silently giving up and reporting a false "torn down".
      if (isPidAlive(pid)) {
        try {
          kill(pid, "SIGKILL", () => resolve());
          return;
        } catch {
          // fall through to resolve below
        }
      }
      resolve();
    };
    try {
      // Guard waitForExit(): it's async, so any future edit that lets it
      // reject would otherwise become an unhandled rejection and leave the
      // outer Promise pending forever, hanging teardown. Catch and resolve.
      kill(pid, "SIGTERM", () => {
        waitForExit().catch(() => resolve());
      });
    } catch {
      resolve();
    }
  });
}

// Whether `pid` still refers to a live process. `process.kill(pid, 0)` sends
// no signal — it just probes. It throws ESRCH once the pid no longer exists;
// any other error (e.g. EPERM — the process exists but we lack permission to
// signal it) means the process is still alive, just unsignalable, so treat
// only ESRCH as "dead".
function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error: any) {
    return error?.code !== "ESRCH";
  }
}

/**
 * Stable identity for a "context combination" — the platform + browser pairing
 * that determines whether a driver session can be created. The runner memoizes
 * warm-up outcomes by this key so a combination that fails to start once isn't
 * re-attempted (with its slow driverStart backoff) for every later context.
 * headless is intentionally excluded: headed/headless are two attempts at the
 * same combination (the loop retries headless on failure), not distinct ones.
 * `webkit` is normalized to `safari` so the key matches getAvailableApps naming.
 */
function combinationKey(context: any): string {
  const rawName = context?.browser?.name;
  const name = rawName === "webkit" ? "safari" : rawName || "<none>";
  return `${context?.platform}::${name}`;
}

/**
 * Decide whether a context combination should be attempted or skipped, given
 * its prior warm-up outcome in this run. Pure so the memoization branching is
 * unit-testable without spinning up Appium. A previously-failed combination is
 * skipped outright; everything else is attempted (and its outcome recorded by
 * the caller).
 */
function warmUpDecision(prev: "ok" | "failed" | undefined): "attempt" | "skip" {
  return prev === "failed" ? "skip" : "attempt";
}

/**
 * Bind the real selection predicates for the warm-phase planner
 * (planWarmTasks in warmPhase.ts). The planner takes these as an injected
 * bag because most of them live in this module — importing them from
 * warmPhase.ts would create a tests.ts ⇄ warmPhase.ts cycle — and because
 * the bag keeps the planner hermetically unit-testable. Exported so planner
 * tests exercise production selection logic, not stand-ins.
 */
function buildWarmPlanDeps(): WarmPlanDeps {
  return {
    isBrowserRequired,
    isAppDriverRequired,
    isMobileTargetPlatform,
    getDefaultBrowser,
    requiredBrowserAssets,
    collectDeviceDescriptors,
    normalizeDeviceDescriptor,
    mobileBrowserGate,
    contextRequirementsSkipMessage,
    appDriverPlatforms: APP_DRIVER_PLATFORMS,
  };
}

// Get Appium driver capabilities and apply options.
function getDriverCapabilities({ runnerDetails, name, options }: { runnerDetails: any; name: any; options: any }): any {
  let capabilities: any = {};
  let args: string[] = [];
  // Page emulation launch options (ADR 01223), from the context's browser.
  const emulation = emulationCapabilities(options.emulation);

  // Fail loudly on an unknown or missing browser name instead of silently
  // returning empty capabilities. Empty caps used to surface downstream as the
  // cryptic "Failed to start context 'undefined'" driver error, hiding the real
  // problem (no browser was ever resolved for the context).
  if (!name || !KNOWN_BROWSERS.includes(name)) {
    throw new Error(
      `Cannot build driver capabilities: unknown or missing browser name '${name}'. ` +
        `Expected one of: ${KNOWN_BROWSERS.join(", ")}.`
    );
  }

  // Set Firefox capabilities
  switch (name) {
    case "firefox": {
      const firefox = runnerDetails.availableApps.find(
        (app: any) => app.name === "firefox"
      );
      if (!firefox) break;
      // Set args
      // Reference: https://wiki.mozilla.org/Firefox/CommandLineOptions
      if (options.headless) args.push("--headless");
      // Set capabilities
      capabilities = {
        platformName: runnerDetails.environment.platform,
        "appium:automationName": "Gecko",
        "appium:newCommandTimeout": 600, // 10 minutes
        browserName: "MozillaFirefox",
        "wdio:enforceWebDriverClassic": !hasBidi(name), // ADR 01219
        ...(hasBidi(name)
          ? { webSocketUrl: true }
          : {}),
        // Pin the geckodriver Doc Detective manages. appium-geckodriver
        // resolves its binary from this capability or `which geckodriver` and
        // nothing else, so without it the managed install in the browsers cache
        // (version-suffixed, off PATH) can never be used — Firefox then only
        // works where some other geckodriver happens to be on PATH, which is
        // why containers fail and GitHub-hosted runners don't. The pool's
        // servers always carry GECKODRIVER_EXECUTABLE_ARGS, which is what makes
        // this insecure-gated capability legal to send. Omitted when no path
        // was resolved, leaving the PATH lookup as the Layer 4 fallback.
        ...(firefox.driver
          ? { "appium:geckodriverExecutable": firefox.driver }
          : {}),
        "moz:firefoxOptions": {
          // Reference: https://developer.mozilla.org/en-US/docs/Web/WebDriver/Capabilities/firefoxOptions
          args,
          // If recording, make bottom corners pointed
          profile:
            "UEsDBBQAAAAIAKm6lldWzDiRbgAAAKUAAAAlAAAAZmlyZWZveF9wcm9maWxlL2Nocm9tZS91c2VyQ2hyb21lLmNzc3XMQQrCMBBG4X1O8Yu7QqhrPYOHiGbaDpqZMBmJIN7dgu6K28fHC+OAc7oRLuquBVc1IWvQCb6s1bQ3MnSWrB1VWZwyhjHsS2KJv/4KWAeWyeL3E+80ebSU+dGOONQndlyqmifx0wYbz8t//Q4fUEsBAhQDFAAAAAgAqbqWV1bMOJFuAAAApQAAACUAAAAAAAAAAAAAAKSBAAAAAGZpcmVmb3hfcHJvZmlsZS9jaHJvbWUvdXNlckNocm9tZS5jc3NQSwUGAAAAAAEAAQBTAAAAsQAAAAAA",
          prefs: {
            "toolkit.legacyUserProfileCustomizations.stylesheets": true, // Enable userChrome.css and userContent.css
            // Save downloads, with no prompt, to the context's download
            // folder (ADR 01231).
            ...(options.downloadDir
              ? {
                  "browser.download.folderList": 2,
                  "browser.download.dir": options.downloadDir,
                  "browser.download.useDownloadDir": true,
                  "browser.download.always_ask_before_handling_new_types": false,
                }
              : {}),
            ...emulation.prefs,
          },
          binary: firefox.path,
        },
      };
      break;
    }
    case "safari":
    // `safari` is rewritten to `webkit` during context resolution, so the
    // runtime browser name is usually `webkit`. Both map to Safari.
    case "webkit":
      // Set Safari capabilities
      if (runnerDetails.availableApps.find((app: any) => app.name === "safari")) {
        let safari = runnerDetails.availableApps.find(
          (app: any) => app.name === "safari"
        );
        if (!safari) break;
        // Set capabilities
        capabilities = {
          platformName: "Mac",
          "appium:automationName": "Safari",
          "appium:newCommandTimeout": 600, // 10 minutes
          browserName: "Safari",
          "wdio:enforceWebDriverClassic": !hasBidi(name), // ADR 01219
          ...(hasBidi(name)
            ? { webSocketUrl: true }
            : {}),
        };
      }
      break;
    case "chrome":
      // Set Chrome(ium) capabilities
      if (runnerDetails.availableApps.find((app: any) => app.name === name)) {
        const chromium = runnerDetails.availableApps.find(
          (app: any) => app.name === name
        );
        if (!chromium) break;
        // Set args
        args.push(`--enable-chrome-browser-cloud-management`);
        // Auto-select the getDisplayMedia capture source by window title. A
        // per-context title (set on document.title in startRecording) makes
        // concurrent Chrome recordings safe: each browser process auto-selects
        // only its own window. Falls back to the shared default for callers
        // (warm-up, non-record contexts) that don't supply one.
        args.push(
          `--auto-select-desktop-capture-source=${
            options.captureSourceTitle || "RECORD_ME"
          }`
        );
        if (options.headless) {
          args.push("--headless", "--disable-gpu");
          // Headless Chrome has no window to capture, so the browser engine
          // records the tab with the same title instead (ADR 01176).
          args.push(
            `--auto-select-tab-capture-source-by-title=${
              options.captureSourceTitle || "RECORD_ME"
            }`
          );
        }
        if (process.platform === "linux") {
          args.push("--no-sandbox");
          // Chrome writes shared memory to /dev/shm, which is only ~64MB on
          // many Linux/CI hosts. A single browser fits, but several launched
          // at once under concurrentRunners exhaust it and ChromeDriver
          // "crashed during startup". Redirect that allocation to /tmp so
          // parallel browser contexts start reliably.
          args.push("--disable-dev-shm-usage");
        }
        args.push(...emulation.args);
        // Set capabilities
        capabilities = {
          platformName: runnerDetails.environment.platform,
          "appium:automationName": "Chromium",
          "appium:newCommandTimeout": 600, // 10 minutes
          "appium:executable": chromium.driver,
          browserName: "chrome",
          // A browser in BIDI_BROWSERS runs fully on BiDi; any other stays
          // classic with no socket (ADR 01219).
          "wdio:enforceWebDriverClassic": !hasBidi(name),
          ...(hasBidi(name)
            ? { webSocketUrl: true }
            : {}),
          "goog:chromeOptions": {
            // Reference: https://chromedriver.chromium.org/capabilities#h.p_ID_102
            args,
            prefs: {
              // Save downloads, with no prompt, to the context's download
              // folder (ADR 01231).
              ...(options.downloadDir
                ? { "download.default_directory": options.downloadDir }
                : {}),
              "download.prompt_for_download": false,
              "download.directory_upgrade": true,
              ...emulation.prefs,
            },
            binary: chromium.path,
          },
        };
      }
      break;
    default:
      break;
  }

  return capabilities;
}

// Bind a Chromium (chromedriver-backed) session to a specific chromedriver
// port. appium-chromium-driver hands `chromedriverPort` straight to
// appium-chromedriver; when it is undefined, appium-chromedriver falls back to
// its fixed DEFAULT_PORT (9515). Two concurrent browser contexts (own Appium
// server each, from the pool) then both spawn chromedriver on 9515 — one binds,
// the other's connection is REFUSED, surfacing later as a mid-session
// `ECONNREFUSED 127.0.0.1:9515` when a command proxies to the wrong/dead
// chromedriver (ADR 01039). Assigning a unique free port per session removes the
// collision. Gecko races the same way, just less often: appium-geckodriver
// picks the lowest free port in 5200..5300 for `systemPort` but only reserves
// it once geckodriver binds, so two concurrent Appium servers can both pick
// 5200 and one proxies into the other's geckodriver session ("Got unexpected
// session id"; ADR 01105). Safari has no such port, so its caps (and every
// other engine's) stay byte-identical. An explicit port capability (a caller
// opting into a fixed port) is preserved.
const DRIVER_PORT_CAPABILITY: Record<string, string> = {
  Chromium: "appium:chromedriverPort",
  Gecko: "appium:systemPort",
};

// The port capability these caps still need, or undefined when the engine has
// none or the caller already pinned one.
function driverPortCapability(capabilities: any): string | undefined {
  const key = DRIVER_PORT_CAPABILITY[capabilities?.["appium:automationName"]];
  return key && capabilities[key] === undefined ? key : undefined;
}

function withDriverPort(capabilities: any, port: number): any {
  const key = driverPortCapability(capabilities);
  return key ? { ...capabilities, [key]: port } : capabilities;
}


function isDriverRequired({ test }: { test: any }) {
  let driverRequired = false;
  // The resolved shape doesn't guarantee `steps` — treat a stepless test or
  // context as needing no driver instead of throwing.
  (test.steps || []).forEach((step: any) => {
    // Check if test includes actions that require a driver.
    driverActions.forEach((action) => {
      if (typeof step[action] !== "undefined") driverRequired = true;
    });
    // A startSurface browser descriptor opens a WebDriver session (Phase 6);
    // app/process descriptors provision their own runtimes and don't count.
    if (stepOpensBrowserSurface(step)) driverRequired = true;
  });
  return driverRequired;
}

// Non-android platforms whose native app surface is driven by a shared,
// per-host Appium driver server (macOS Mac2, Windows NovaWindows, iOS/xcuitest
// simulator). Two concurrent sessions against one of these clobber the shared
// server, so app-driver contexts on these platforms serialize on the
// "native-app-driver" resource. Mirrors the non-android keys of
// APP_DRIVER_PLATFORMS in tests/appSurface.ts; android is excluded because it
// already has its own "android-emulator" bound.
const NATIVE_APP_DRIVER_PLATFORMS = ["mac", "windows", "ios"];

// The exclusive resources a context job must hold to run safely under
// concurrency. A shared-display ffmpeg recording holds "display" exclusively
// (jobExclusiveResources). And once ANY such recording is in the run
// (`runHasDisplayRecording`), every OTHER driver/browser context also
// serializes on "display": a recording's ffmpeg capture would otherwise include
// their windows and starve them on the shared display. Non-driver jobs
// (HTTP/shell) never take the display, so they stay parallel. On Linux+Xvfb the
// recordings get isolated displays, so `runHasDisplayRecording` is false there
// and nothing is promoted — driver work runs fully parallel.
function jobDisplayResources(
  job: any,
  ctx: {
    platform: string;
    xvfbAvailable: boolean;
    allowOverlappingCaptures?: boolean;
    runHasDisplayRecording: boolean;
  }
): string[] {
  const base = jobExclusiveResources(job, ctx);
  // Android emulator contexts (phase A3b) serialize against each other: each
  // emulator is GBs of RAM, so bound their concurrency to one at a time. This
  // is exclusivity-as-bound on a single resource name (a counted semaphore is
  // future work); it composes with any recording "display" resource above.
  // Only android contexts that will actually attempt the emulator take it.
  // Native app contexts always do; a mobile-web context (phase A5) does when
  // its browser gate proceeds — a context the gate deterministically SKIPs or
  // FAILs (unsupported browser, mixed app+web, device-fixed config) never
  // boots anything, so it must not needlessly serialize other jobs.
  const attemptsEmulator =
    job.context?.platform === "android" &&
    mobileBrowserGate({
      platform: "android",
      browser: job.context?.browser,
      hasBrowserStep: isBrowserRequired({ test: job.context }),
      hasAppStep: isAppDriverRequired({ test: job.context }),
    }).action === "proceed";
  // Non-android native app-driver contexts share a per-host driver stack that
  // two concurrent sessions clobber (a proxied step fails because the driver
  // "process is not running (probably crashed)" / "Session does not exist" /
  // ECONNREFUSED to WebDriverAgent on :8100). Serialize them against each other
  // on one exclusive resource — the non-android sibling of the android-emulator
  // bound (extending ADR 01001 the way ADR 01025 did for emulators). Android
  // already has its own bound above, so it's excluded here (never double-tagged).
  //
  // Which contexts contend depends on the platform:
  //   - macOS Mac2 / Windows: only contexts that drive a NATIVE APP contend —
  //     the driver launches the app under test, but a plain desktop browser
  //     (firefox/chrome) uses a separate browser session and must STILL
  //     parallelize. So these require isAppDriverRequired.
  //   - iOS: the single per-host iOS simulator + WebDriverAgent is shared by
  //     BOTH native-app (xcuitest) AND mobile-web (Safari-on-sim) contexts, so
  //     two of EITHER kind clobber each other. So an ios context contends
  //     whether or not it has an app step (mobile-web-ios failed the same way
  //     apps-ios did under concurrency).
  // As with attemptsEmulator, the context must also clear the mobile browser
  // gate, so a context that deterministically SKIPs/FAILs (mixed app+web on
  // mobile, unsupported browser, device-fixed config) boots nothing and never
  // needlessly serializes other jobs.
  const platform = job.context?.platform;
  const contendsForNativeDriver =
    platform === "ios"
      ? true // any ios context boots the shared simulator (app OR web)
      : isAppDriverRequired({ test: job.context }); // mac/windows: app only
  // The mobileBrowserGate check only makes sense on MOBILE targets (ios/android):
  // it SKIPs a context that deterministically won't boot the shared driver
  // (mixed native-app + device-browser, unsupported/misconfigured mobile
  // browser). On DESKTOP (mac/windows) there is no device browser to mix with, so
  // the gate must NOT run: a desktop app context that also RECORDS carries
  // `record`/`stopRecord` steps (BROWSER_STEP_KEYS) whose non-object payloads
  // aren't app-targeting, so isBrowserRequired reports a "browser step" and the
  // gate would wrongly SKIP — dropping the native-app-driver bound and letting a
  // recording app context run concurrently with another native app context,
  // clobbering the single per-host Mac2 / NovaWindows driver. Desktop app
  // contexts always boot that driver, so they always contend. (ADR 01040.)
  const isMobileTarget = platform === "ios" || platform === "android";
  const gateProceeds =
    !isMobileTarget ||
    mobileBrowserGate({
      platform,
      browser: job.context?.browser,
      hasBrowserStep: isBrowserRequired({ test: job.context }),
      hasAppStep: isAppDriverRequired({ test: job.context }),
    }).action === "proceed";
  const attemptsNativeAppDriver =
    platform !== "android" &&
    NATIVE_APP_DRIVER_PLATFORMS.includes(platform) &&
    contendsForNativeDriver &&
    gateProceeds;
  const extra = [
    ...(attemptsEmulator ? ["android-emulator"] : []),
    ...(attemptsNativeAppDriver ? ["native-app-driver"] : []),
  ];
  // A run-wide shared-display recording promotes every driver context onto the
  // "display" resource so its ffmpeg capture doesn't include their windows.
  // This composes with the native-app-driver bound above — a native app
  // context in such a run holds BOTH (e.g. ["native-app-driver","display"]).
  // Android emulator contexts are exempt: an emulator renders off the host
  // display, so it neither pollutes a screen capture nor needs the display
  // mutex (it stays on "android-emulator" only, as before).
  const displayPromotion =
    !attemptsEmulator &&
    ctx.runHasDisplayRecording &&
    isDriverRequired({ test: { steps: job.context?.steps } })
      ? ["display"]
      : [];
  // Order the union driver-bound first (native-app-driver / android-emulator),
  // then the display resource — whether "display" arrived via `base` (this job's
  // own ffmpeg recording) or `displayPromotion` (a recording elsewhere in the
  // run). This keeps the canonical `["native-app-driver", "display"]` shape
  // stable regardless of which path added the display bound.
  return [...new Set([...extra, ...base, ...displayPromotion])];
}

// Check if context is supported by current platform and available apps
function isSupportedContext({ context, apps, platform }: { context: any; apps: any[]; platform: any }) {
  // Check browsers
  let isSupportedApp: any = true;
  // Check platform
  const isSupportedPlatform = context.platform === platform;
  if (context?.browser?.name) {
    // `safari` is normalized to `webkit` during context resolution, but
    // getAvailableApps reports Safari as `safari`. Map it back so a Safari
    // context isn't wrongly treated as unsupported (which would skip it before
    // getDriverCapabilities could apply the same alias).
    const appName =
      context.browser.name === "webkit" ? "safari" : context.browser.name;
    isSupportedApp = apps.find((app: any) => app.name === appName);
  } else if (Array.isArray(context?.steps) && isDriverRequired({ test: context })) {
    // A context that needs a browser driver but has no resolvable browser name
    // can't run. Treat it as unsupported so it's cleanly skipped rather than
    // failing later with "Failed to start context 'undefined'". The
    // Array.isArray(steps) guard keeps isDriverRequired (which iterates steps)
    // from throwing on a steps-less context; such a context does no driver work
    // anyway, so leaving it supported here is harmless.
    isSupportedApp = false;
  }
  // Return boolean
  return Boolean(isSupportedApp && isSupportedPlatform);
}

// Like isDriverRequired, but only counts driver steps that need a BROWSER: a
// step whose payload targets an app or process surface (object form) is
// driven by the app session / process registry instead, and the synthetic
// autoRecord capture is an ffmpeg screen grab — none may force a default
// browser into existence (in a browser test the authored steps already
// require one, so excluding the synthetic step never changes the outcome
// there). Uniform routing (ADR 01081) adds one more exclusion: a
// surface-less interaction step in a test that opens or targets a
// non-browser surface routes to the active surface at runtime, so it doesn't
// force a browser either — a test with no such signal keeps the browser
// default unchanged.
function isBrowserRequired({ test }: { test: any }): boolean {
  if (!Array.isArray(test?.steps)) return false;
  const hasNonBrowserSignal = testHasNonBrowserSurfaceSignal(test.steps);
  return test.steps.some(
    (step: any) =>
      !step?.__autoRecord &&
      ((driverActions.some((action) => typeof step[action] !== "undefined") &&
        !stepTargetsAppSurface(step) &&
        !stepTargetsProcessSurface(step) &&
        !(hasNonBrowserSignal && stepIsSurfacelessInteraction(step))) ||
        // Phase 6: `startSurface: { browser: … }` opens a browser session
        // (the goTo-opener sibling); app/process descriptors don't.
        stepOpensBrowserSurface(step))
  );
}

// Whether any context in `specs` could read the available-apps list: it names a
// browser, targets a mobile platform, or has a step that drives a browser or
// opens/closes a surface. A deliberate superset of every availableApps reader in
// this file, so a run where it's false never consults the list and can skip
// detection (ADR 01133). Falls back to the test's steps only when a context has
// no steps array; an explicit `steps: []` is a context with nothing to run.
export function runNeedsAvailableApps(specs: any[]): boolean {
  const list = (v: any) => (Array.isArray(v) ? v : []);
  const stepNeedsApps = (step: any) =>
    Boolean(step) &&
    typeof step === "object" &&
    (step.startSurface !== undefined ||
      step.closeSurface !== undefined ||
      driverActions.some((key) => step[key] !== undefined));
  return list(specs).some((spec: any) =>
    list(spec?.tests).some((test: any) =>
      list(test?.contexts).some(
        (context: any) =>
          Boolean(context?.browser) ||
          isMobileTargetPlatform(context?.platform) ||
          list(Array.isArray(context?.steps) ? context.steps : test?.steps).some(stepNeedsApps)
      )
    )
  );
}

// Size the browser Appium server pool: the number of concurrent runner jobs
// that will actually create a BROWSER session. App-only jobs are excluded —
// they provision their own per-context Appium server (homed where the native
// driver resolves), so counting them here would start an idle browser server
// (and, on Linux, an unused Xvfb display). Using isBrowserRequired keeps this
// count in lockstep with the per-context acquire predicate. Exported for a
// focused unit test; the deep pool wiring is exercised end-to-end by CI.
export function browserJobCount(jobs: any[]): number {
  if (!Array.isArray(jobs)) return 0;
  return jobs.filter((job: any) => isBrowserRequired({ test: job?.context }))
    .length;
}

// Whether a job's context has a screenshot step: gates the sharp prefetch
// during Appium's boot (ADR 01135).
export function jobTakesScreenshot(job: any): boolean {
  const steps = job?.context?.steps;
  return Array.isArray(steps) && steps.some((s: any) => s?.screenshot !== undefined);
}

// Evaluate a context's `requires` capability gate. Returns null when the gate
// is absent or fully met; otherwise a skip message naming every unmet
// requirement, so the context lands as SKIPPED (the same non-failing outcome
// as a `platforms` mismatch). `deps` is passed through to
// evaluateContextRequirements for hermetic tests.
function contextRequirementsSkipMessage({
  context,
  deps,
}: {
  context: any;
  deps?: any;
}): string | null {
  if (context?.requires === undefined || context?.requires === null)
    return null;
  const { met, missing } = evaluateContextRequirements({
    requires: context.requires,
    deps,
  });
  if (met) return null;
  return `Skipped: unmet requirements: ${missing.join(", ")}.`;
}

// The toolchain env a context's `requires` downloads brought in, for every
// step in that context: runStep passes it to runShell and runCode (ADR 01260).
const contextToolchainEnv = new WeakMap<object, Record<string, string>>();

// The `requires` gate, downloading the pinned toolchain for a missing command
// that one ships, unless `codeToolchains` is `installed` (ADR 01260). Returns
// the skip message (null when met) and, after a download, the env that puts
// the toolchains first on PATH. A failed download keeps the skip and adds the
// reason to that command.
async function resolveContextRequirements({
  context,
  config,
  deps = {},
}: {
  context: any;
  config: any;
  deps?: { requirements?: any; resolveToolchain?: typeof resolveToolchain };
}): Promise<{ skip: string | null; env?: Record<string, string> }> {
  const skip = contextRequirementsSkipMessage({ context, deps: deps.requirements });
  if (!skip || (config?.codeToolchains ?? "auto") === "installed") return { skip };
  const { missing } = evaluateContextRequirements({ requires: context.requires, deps: deps.requirements });
  const resolve = deps.resolveToolchain ?? resolveToolchain;
  const binDirs: string[] = [];
  const vars: Record<string, string> = {};
  const failures = new Map<string, string>();
  const tried = new Set<string>();
  for (const entry of missing) {
    const command = /^command `(.+)`$/.exec(entry)?.[1];
    const tool = command ? requiresToolchain(command) : undefined;
    if (!tool || tried.has(tool)) continue;
    tried.add(tool);
    try {
      const toolchain = await resolve(tool, {
        cacheDir: config?.cacheDir,
        command,
        deps: { logger: (message: string, level?: any) => log(config, level ?? "info", message) },
      });
      binDirs.push(...toolchain.binDirs);
      Object.assign(vars, toolchain.env);
    } catch (error: any) {
      failures.set(tool, error?.reason ?? String(error?.message ?? error));
    }
  }
  const existsSync = deps.requirements?.existsSync ?? fs.existsSync;
  const still = missing.flatMap((entry) => {
    const command = /^command `(.+)`$/.exec(entry)?.[1];
    const tool = command ? requiresToolchain(command) : undefined;
    if (!tool) return [entry];
    if (failures.has(tool)) return [`${entry} (${failures.get(tool)})`];
    return commandOnPath(command!, { PATH: binDirs.join(path.delimiter), PATHEXT: process.env.PATHEXT }, existsSync) ? [] : [entry];
  });
  // Only the toolchain folders: every spawn merges `env` through
  // mergeSpawnEnv(), which puts this PATH in front of the system PATH.
  const env = binDirs.length ? { ...vars, PATH: binDirs.join(path.delimiter) } : undefined;
  return {
    skip: still.length ? `Skipped: unmet requirements: ${still.join(", ")}.` : null,
    ...(env && !still.length ? { env } : {}),
  };
}

// The device descriptors a test needs: each APP startSurface descriptor's
// `device` (undefined when it omits one — the context default / auto device),
// across both the object form and the Phase 6 parallel array form. Browser /
// process descriptors boot no device and contribute nothing. At least one
// entry so a test with no explicit device still validates the default device.
// Exported for a focused unit test.
export function collectDeviceDescriptors(context: any): any[] {
  const out: any[] = [];
  for (const step of context?.steps ?? []) {
    for (const d of startSurfaceDescriptors(step)) {
      if (d && typeof d === "object" && typeof d.app === "string")
        out.push(d.device);
    }
  }
  return out.length ? out : [undefined];
}

// The osVersions a test's device descriptors request (undefined = "newest"),
// used to decide which system image the lazy toolchain install must fetch.
function requiredAndroidOsVersions(context: any): (string | undefined)[] {
  return collectDeviceDescriptors(context).map(
    (stepDevice) =>
      normalizeDeviceDescriptor({
        contextDevice: context.device,
        stepDevice,
        platform: "android",
      }).osVersion
  );
}

// Android context preflight (native app phase A3b): host-capability probe →
// lazy toolchain install (when the run needs it) → per-device resolvability →
// UiAutomator2 driver install. Every environment gap is a gating SKIP (never
// FAIL); the one FAIL is authored device-fixed browser config (phase A5 gate),
// which is a contradiction to surface loudly, not a missing capability. The
// toolchain (SDK + system image) is NOT installed by default, but IS lazily
// installed — with a loud warning surfaced to the terminal AND the output
// report — when a run that reaches a capable host actually needs it. On ok,
// returns the Appium entry/home, SDK root, injected device-effect bundle, and
// any warnings to attach to the context report.
async function androidContextPreflight({
  config,
  context,
  clog,
}: {
  config: any;
  context: any;
  clog: (level: string, msg: string) => void;
}): Promise<
  | {
      ok: true;
      appiumEntry: string;
      appiumHome: string;
      sdkRoot: string;
      deviceDeps: any;
      warnings: string[];
      // The device browser to open a session for (phase A5), or null for a
      // native-app-only context.
      mobileWebBrowserName: string | null;
    }
  | { ok: false; level: "warning" | "info"; reason: string; fail?: boolean }
> {
  // Mobile-web gate (phase A5) — before ANY toolchain work, so unsupported
  // browsers, mixed app+web contexts, and device-fixed browser config land
  // deterministically on every host without touching the SDK.
  const gate = mobileBrowserGate({
    platform: "android",
    browser: context.browser,
    hasBrowserStep: isBrowserRequired({ test: context }),
    hasAppStep: isAppDriverRequired({ test: context }),
  });
  if (gate.action === "skip") {
    return { ok: false, level: gate.level, reason: gate.reason };
  }
  if (gate.action === "fail") {
    return { ok: false, level: "warning", reason: gate.reason, fail: true };
  }
  /* c8 ignore start */
  // The rest is effectful (SDK detect/install, emulator probes) so it's
  // exercised on the CI emulator legs + dev boxes, not the unit suite — which
  // covers the decision logic (planAndroidToolchain, planDeviceAcquisition,
  // capabilities) in its own module and the skip paths via core-core.test.js.
  // Wrapped so a misconfigured toolchain (adb/emulator that throw when probed)
  // gates as a SKIP — "every gap is a gating SKIP" — instead of crashing the run.
  try {
  const abi = hostAbi();
  let sdk = detectAndroidSdk({ cacheDir: config.cacheDir });

  // Host capability: with an SDK, probe acceleration (or reuse a running
  // emulator). Without one, we can't run `emulator -accel-check`, so on Linux
  // fall back to the cheap /dev/kvm proxy (avoids a multi-GB install on a host
  // that couldn't run the emulator anyway). On macOS/Windows there's no cheap
  // proxy — HVF/WHPX can only be probed via the emulator binary — so we can't
  // claim "no acceleration"; point at the SDK instead of dead-ending.
  let capable: boolean;
  if (sdk?.emulator) {
    const probeDeps = buildAcquireDeviceDeps(sdk, abi);
    const running = await probeDeps.listRunning();
    capable =
      running.length > 0 || (await checkEmulatorAcceleration(sdk.emulator));
  } else if (process.platform === "linux") {
    capable = await hostHasKvm();
  } else {
    const hostName = process.platform === "darwin" ? "macOS" : "Windows";
    const accel = process.platform === "darwin" ? "HVF" : "WHPX";
    return {
      ok: false,
      level: "warning",
      reason: `Skipped: the Android SDK isn't installed, so emulator support can't be verified on this ${hostName} host. Install it with \`doc-detective install android\` — a machine with hardware virtualization (${accel}) can then run Android tests.`,
    };
  }

  const requiredOsVersions = requiredAndroidOsVersions(context);
  const warnings: string[] = [];
  const toolchain = planAndroidToolchain({
    capable,
    sdkPresent: sdk !== null,
    emulatorPresent: Boolean(sdk?.emulator),
    requiredOsVersions,
    installedImages: sdk ? listInstalledSystemImages(sdk.sdkRoot) : [],
    abi,
  });
  if (toolchain.action === "skip") {
    return { ok: false, level: "warning", reason: toolchain.reason };
  }
  if (toolchain.action === "install") {
    // Escape hatch: DOC_DETECTIVE_NO_ANDROID_AUTOINSTALL=1 turns the lazy
    // install back into a SKIP with the manual-install pointer, for
    // environments that must never trigger a surprise multi-GB download (CI
    // legs that only assert the skip paths, air-gapped hosts, etc.).
    if (envFlag("DOC_DETECTIVE_NO_ANDROID_AUTOINSTALL")) {
      return {
        ok: false,
        level: "warning",
        reason: `Skipped: the Android toolchain isn't fully installed, and \`DOC_DETECTIVE_NO_ANDROID_AUTOINSTALL\` turns off auto-install. Install it with \`doc-detective install android\`.`,
      };
    }
    // Loud warning to the terminal AND the report, then run the installer.
    clog("warning", toolchain.reason);
    warnings.push(toolchain.reason);
    let reports: any[] = [];
    try {
      reports = await installAndroid({
        yes: true,
        osVersion: toolchain.osVersion,
        toolsOnly: toolchain.toolsOnly,
        ctx: { cacheDir: config.cacheDir },
        deps: { logger: (m: string) => clog("debug", m) },
      });
    } catch (error: any) {
      return {
        ok: false,
        level: "warning",
        reason: `Skipped: the Android toolchain install failed (${error?.message ?? error}). Install it manually with \`doc-detective install android\`.`,
      };
    }
    // installAndroid reports terminal conditions by RETURN, not by throwing
    // (no Java, a failed download, a blocked image). Surface the actionable
    // reason instead of falling through to the generic "still incomplete".
    const terminal = reports.find((r) =>
      ["missing", "failed", "blocked", "declined"].includes(r.action)
    );
    if (terminal) {
      const detail =
        terminal.assetId === "java"
          ? "a Java runtime (JRE 17+) is required for the Android SDK tools — install one and rerun"
          : terminal.action === "blocked"
            ? `no matching Android system image is available (${terminal.assetId})`
            : `the '${terminal.assetId}' step ${terminal.action}`;
      return {
        ok: false,
        level: "warning",
        reason: `Skipped: the Android toolchain couldn't be installed: ${detail}. See \`doc-detective install android\`.`,
      };
    }
    sdk = detectAndroidSdk({ cacheDir: config.cacheDir });
    const recheck = planAndroidToolchain({
      capable: true,
      sdkPresent: sdk !== null,
      emulatorPresent: Boolean(sdk?.emulator),
      requiredOsVersions,
      installedImages: sdk ? listInstalledSystemImages(sdk.sdkRoot) : [],
      abi,
    });
    if (recheck.action !== "ready") {
      return {
        ok: false,
        level: "warning",
        reason: `Skipped: the Android toolchain is still incomplete after an install attempt. Install it manually with \`doc-detective install android\`.`,
      };
    }
  }

  const deviceDeps = buildAcquireDeviceDeps(
    sdk!,
    abi,
    (m: string) => clog("debug", m),
    uia2HelpersResolver(config)
  );

  // Device plan: every device the test needs must resolve (reuse an existing
  // AVD/emulator, or create one from an installed image + Java). A gap SKIPs.
  const running = await deviceDeps.listRunning();
  const avds = await deviceDeps.listAvds();
  const installedImages = deviceDeps.installedImages();
  const javaPresent = deviceDeps.javaPresent();
  for (const stepDevice of collectDeviceDescriptors(context)) {
    const desc = normalizeDeviceDescriptor({
      contextDevice: context.device,
      stepDevice,
      platform: "android",
    });
    const plan = planDeviceAcquisition(desc, {
      running,
      avds,
      installedImages,
      abi,
      javaPresent,
    });
    if (plan.action === "skip") {
      return { ok: false, level: "warning", reason: plan.reason };
    }
  }

  // Driver install (uiautomator2) + Appium home, via the shared app preflight.
  const pre = await appSurfacePreflight({ config, platform: "android" });
  if (!pre.ok) return { ok: false, level: "warning", reason: pre.reason };
  return {
    ok: true,
    appiumEntry: pre.appiumEntry,
    appiumHome: pre.appiumHome,
    sdkRoot: sdk!.sdkRoot,
    deviceDeps,
    warnings,
    mobileWebBrowserName: gate.browserName,
  };
  } catch (error: any) {
    return {
      ok: false,
      level: "warning",
      reason: `Skipped: couldn't probe the Android environment (${error?.message ?? error}). Check the SDK / adb / emulator installation, or run \`doc-detective install android\`.`,
    };
  }
  /* c8 ignore stop */
}

// iOS context preflight (native app phase A4 + mobile web phase A5): the
// mobile-browser gate decides first (support matrix / device-fixed config /
// mixed-context deferral — all pure, all pre-toolchain); then host
// capability/toolchain probes via appSurfacePreflight, then validation that
// the context's default simulator can be resolved (booted/created) via
// simctl. On success return the appium entry/home, the injected simctl effect
// bundle for the run's acquireSimulator closure, the device browser (if
// any) to open a session for, and any warnings for the context report.
async function iosContextPreflight({
  config,
  context,
  clog,
}: {
  config: any;
  context: any;
  clog: (level: string, msg: string) => void;
}): Promise<
  | {
      ok: true;
      appiumEntry: string;
      appiumHome: string;
      simulatorDeps: any;
      warnings: string[];
      mobileWebBrowserName: string | null;
    }
  | { ok: false; level: "warning" | "info"; reason: string; fail?: boolean }
> {
  const hasAppStep = isAppDriverRequired({ test: context });
  const gate = mobileBrowserGate({
    platform: "ios",
    browser: context.browser,
    hasBrowserStep: isBrowserRequired({ test: context }),
    hasAppStep,
  });
  if (gate.action === "skip") {
    return { ok: false, level: gate.level, reason: gate.reason };
  }
  if (gate.action === "fail") {
    return { ok: false, level: "warning", reason: gate.reason, fail: true };
  }
  const pre = await appSurfacePreflight({ config, platform: "ios" });
  if (!pre.ok) return { ok: false, level: "info", reason: pre.reason };
  /* c8 ignore start */
  // The ok path only runs on a capable macOS host (appSurfacePreflight's
  // probeIosToolchain passed), so the simctl probes below are macOS-only and
  // never execute in the cross-platform unit suite.
  const simulatorDeps = buildAcquireSimulatorDeps((m: string) =>
    log(config, "debug", m)
  );
  try {
    const desc = normalizeDeviceDescriptor({
      contextDevice: context.device,
      platform: "ios",
    });
    const [devices, runtimes, deviceTypes] = await Promise.all([
      simulatorDeps.listDevices(),
      simulatorDeps.listRuntimes(),
      simulatorDeps.listDeviceTypes(),
    ]);
    const plan = planSimulatorAcquisition(desc, {
      devices,
      runtimes,
      deviceTypes,
    });
    if (plan.action === "skip") {
      return { ok: false, level: "info", reason: plan.reason };
    }
  } catch (error: any) {
    return {
      ok: false,
      level: "info",
      reason: `Skipped: couldn't probe the iOS simulator environment (${error?.message ?? error}). Check Xcode / simctl, or run \`doc-detective install ios --yes\`.`,
    };
  }
  // First use (ADR 01214): a context about to open a session builds the
  // managed WebDriverAgent when the cache has none, as the Android preflight
  // installs its toolchain. App and mobile-web sessions both pass through
  // here, and both then find the build with locateManagedWda. `config` is the
  // run's one config object, so the run builds at most once.
  const warnings =
    hasAppStep || gate.browserName
      ? await ensureManagedWda({
          scope: config,
          ctx: { cacheDir: config?.cacheDir },
          warn: (m) => clog("warning", m),
          deps: { logger: (m: string) => clog("debug", m) },
        })
      : [];
  // The run was interrupted. The interrupt's cleanup has closed the run's
  // Appium servers, so a session opened now would start one that outlives it.
  if (!warnings) {
    return {
      ok: false,
      level: "info",
      reason: "Skipped: the run was interrupted.",
    };
  }
  return {
    ok: true,
    appiumEntry: pre.appiumEntry,
    appiumHome: pre.appiumHome,
    simulatorDeps,
    warnings,
    mobileWebBrowserName: gate.browserName,
  };
  /* c8 ignore stop */
}

// The browser a context gets when it names none, and the order fallbacks try
// (ADR 01176). Chrome leads because headless Chrome can record its tab.
const DEFAULT_BROWSER_ORDER = ["chrome", "firefox", "safari"];

function getDefaultBrowser({ runnerDetails }: { runnerDetails: any }) {
  let browser: any = {};
  for (const name of DEFAULT_BROWSER_ORDER) {
    if (runnerDetails.availableApps.find((app: any) => app.name === name)) {
      browser = { name };
      break;
    }
  }
  return browser;
}

// A context's browser as prepareContextSlot settles it: its own, or the
// default when it drives a desktop browser. plannedRecordingEngines reads the
// same answer before any context is prepared (ADR 01177).
function contextBrowser(context: any, runnerDetails: any) {
  if (context?.browser) return context.browser;
  return isBrowserRequired({ test: context }) && !isMobileTargetPlatform(context?.platform)
    ? getDefaultBrowser({ runnerDetails })
    : undefined;
}

// `webkit` is the runtime alias for Safari (context resolution rewrites it),
// while getAvailableApps reports the engine as `safari`. Normalize so the two
// names compare and dedupe as one engine.
function normalizeBrowserName(name: string | undefined): string {
  return name === "webkit" ? "safari" : name ?? "";
}

/**
 * Build the ordered list of browser engines to attempt for a context — the
 * heart of the any-browser → any-available-browser fallback. The requested
 * engine is tried first (when it's actually available); then, when the
 * `browserFallback` policy permits, every *other* available engine follows in
 * a stable preference order. Every returned name maps to an available engine —
 * the requested name is preserved as authored (so `webkit` can be returned even
 * though `availableApps` lists it as `safari`), while fallback names come
 * straight from `availableApps`; `webkit` is normalized to `safari` only for
 * the availability lookup and dedupe. getDriverCapabilities accepts both
 * aliases, so either resolves to real binary/driver paths.
 *
 * Policy:
 *  - "auto"     → fall back for both auto-selected and explicitly pinned browsers.
 *  - "explicit" → fall back only when the browser was auto-selected (not pinned).
 *  - "off"      → never fall back; only the requested engine (if available).
 *
 * Pure and exported so the precedence is unit-testable without a driver.
 */
function buildFallbackCandidates({
  requestedName,
  explicit,
  policy,
  availableApps,
}: {
  requestedName: string;
  explicit: boolean;
  policy: string;
  availableApps: any[];
}): string[] {
  const available = new Set(
    (availableApps || []).map((a: any) => a.name)
  );
  const requestedNorm = normalizeBrowserName(requestedName);
  const candidates: string[] = [];

  // Requested engine first — only if it's actually available (has a working
  // driver). If it isn't, we go straight to fallbacks (or skip).
  if (available.has(requestedNorm)) candidates.push(requestedName);

  const fallbackAllowed =
    policy === "auto" || (policy === "explicit" && !explicit);
  if (fallbackAllowed) {
    for (const name of DEFAULT_BROWSER_ORDER) {
      if (name === requestedNorm) continue;
      if (available.has(name)) candidates.push(name);
    }
  }
  return candidates;
}

/**
 * Resolve the effective `browserFallback` policy for a context. A context-level
 * value (authored on the `runOn` entry) overrides the config-level value, which
 * itself defaults to `auto`. Pure and exported so the precedence is testable.
 */
function resolveBrowserFallbackPolicy({
  context,
  config,
}: {
  context: any;
  config: any;
}): string {
  return context?.browserFallback || config?.browserFallback || "auto";
}

// Resolve the mid-run session-death context-retry budget (the `retries` policy):
// how many times to re-run a whole context on a fresh session when its session
// dies mid-run. Context overrides config; default 1. Uses `??` (NOT `||`) so an
// explicit `retries: 0` (disable) is preserved instead of falling through to the
// default the way a falsy `||` would. Pure and exported for unit testing.
function resolveRetryPolicy({
  context,
  config,
}: {
  context: any;
  config: any;
}): number {
  return context?.retries ?? config?.retries ?? 1;
}

/**
 * Whether to attempt a driver repair before falling back away from a browser
 * whose session just failed to start. We only repair the *requested* engine
 * (so a fallback substitute that fails isn't itself repaired), only when it has
 * installable driver assets (Safari ships with the OS — nothing to repair), and
 * only once per browser per run (a prior attempt already recorded an outcome in
 * `installAttempts`). This is what keeps a present-but-broken driver from
 * causing an unnecessary fallback when a reinstall would have fixed it. Pure
 * and exported so the decision is unit-testable.
 */
function shouldRepairBeforeFallback({
  candidateName,
  requestedName,
  installAttempts,
}: {
  candidateName: string;
  requestedName: string;
  installAttempts: Map<string, "installed" | "failed" | "notInstallable">;
}): boolean {
  if (normalizeBrowserName(candidateName) !== normalizeBrowserName(requestedName)) {
    return false;
  }
  if (requiredBrowserAssets(candidateName).length === 0) return false;
  return !installAttempts.has((candidateName ?? "<none>").toLowerCase());
}

/**
 * The diagnostic message recorded when no engine could start a session. Names
 * the requested engine and whether a cross-engine fallback was even attempted,
 * so a present-but-broken driver reads as actionable rather than a generic
 * "Failed to start context" skip.
 */
function driverSkipDiagnostic({
  requestedName,
  platform,
  platformMatches,
  attemptedFallback,
  lastError,
  targetPlatform,
}: {
  requestedName: string;
  platform: string;
  platformMatches: boolean;
  attemptedFallback: boolean;
  lastError?: string;
  // The context's platform, for the mismatch message. `platform` is the host's.
  targetPlatform?: string;
}): string {
  if (!platformMatches) {
    return targetPlatform
      ? `Skipped: this context targets \`${targetPlatform}\`, not this host.`
      : "Skipped: this context targets another platform, not this host.";
  }
  // Name the driver for the actual requested engine so the hint doesn't always
  // point users at geckodriver when Chrome or Safari is the broken one.
  const driverHint =
    normalizeBrowserName(requestedName) === "firefox"
      ? "geckodriver"
      : normalizeBrowserName(requestedName) === "chrome"
        ? "chromedriver"
        : normalizeBrowserName(requestedName) === "safari"
          ? "safaridriver"
          : "driver";
  let msg = `Skipped: couldn't start a browser session for \`${requestedName}\` on \`${platform}\``;
  msg += attemptedFallback
    ? `, and no other available browser could start either.`
    : `, and cross-browser fallback is off or unavailable.`;
  msg += ` A present-but-broken driver, such as a partially downloaded ${driverHint}, can cause this. Reinstall the driver or its browser.`;
  if (lastError) msg += ` Last error: ${String(lastError).replace(/\.?\s*$/, ".")}`;
  return msg;
}

// Only config turns on unsafe steps. The Docker images set it in their user
// config, the lowest layer, so a project can still turn it off (ADR 01165).
async function allowUnsafeSteps({ config }: { config: any }) {
  return config.allowUnsafeSteps === true;
}

// A run's `affected` object in its results (ADR 01295).
export type AffectedInfo = {
  base: string | null;
  mergeBase: string | null;
  changedFiles: string[];
  relatedFiles: string[];
  all: null | "config" | "setup" | "no-base" | "no-citations";
  specs: number;
  runSpecs: number;
  // Specs `changed` can't see code changes for: they reach your app or run
  // commands, from pages with no citation. `changed` marks the ones this
  // change touched, so CI can require citations on new tests.
  uncited?: { specId: string; page: string; reaches: string[]; changed: boolean }[];
};
export type AffectedResult = { specs: any[]; affected: AffectedInfo; empty: boolean };

// The specs `changed` or `related` select from already-filtered specs (ADR
// 01295), or undefined when neither is set. `empty` means the run has specs
// but the change reaches none of them.
async function affectedSpecs(specs: any[], config: any, { configFiles = [] }: { configFiles?: string[] } = {}): Promise<AffectedResult | undefined> {
  const changed = config?.changed === true || typeof config?.changed === "string";
  if (!changed && config?.related !== true && !Array.isArray(config?.related)) return undefined;
  const found = findChanges(config);
  const runSpecs = specs.filter((spec) => phaseOf(spec) === "main").length;
  const n = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;
  const affected: AffectedInfo = {
    base: found.fallback ? null : found.base,
    mergeBase: found.fallback ? null : found.mergeBase,
    changedFiles: found.changedFiles,
    relatedFiles: found.relatedFiles,
    all: null,
    specs: runSpecs,
    runSpecs,
  };
  // Fail open: no base means every spec runs (behavior 7).
  if (found.fallback) {
    const key = changed ? "changed" : "related";
    log(
      config,
      "warning",
      found.fallback === "no-git"
        ? `\`${key}\` needs a git repository, and this isn't one. Running all specs.`
        : found.fallback === "no-diff"
        ? `Couldn't list the changed files, because ${found.error}. Running all specs.`
        : `Couldn't find \`${found.base}\` to compare against. Fetch it, for example with \`fetch-depth: 0\`, to run only affected specs. Running all specs.`
    );
    return { specs, affected: { ...affected, all: "no-base" }, empty: false };
  }
  if (found.wholeFiles) {
    log(
      config,
      "warning",
      `Couldn't read the changed lines, because ${found.wholeFiles}. A citation matches any change to its file, so more specs may run than the change needs.`
    );
  }
  let citationsFor: CitationsFor;
  try {
    citationsFor = await loadCitations(specs.flatMap(pagesOf), { cacheDir: config?.cacheDir });
  } catch (error: any) {
    // Without citations, a skip could be wrong: every spec runs.
    log(config, "warning", `Couldn't read citations with manni: ${String(error?.message ?? error).replace(/\.$/, "")}. Running all specs.`);
    return { specs, affected: { ...affected, all: "no-citations" }, empty: false };
  }
  const failed: string[] = (config?._failedDescriptions ?? []).filter((file: string) => !/^https?:/i.test(file));
  const selection = selectAffected(specs, {
    changed: found.files,
    // A description that didn't load has no spec to belong to, so a change to
    // it, or to a file it refers to, runs everything.
    configPaths: [...configFiles, ...[...new Set<string>(failed.map((file) => path.resolve(file)))].flatMap(referencedFiles)],
    setupPaths: [config?.beforeAll, config?.afterAll]
      .flat()
      .filter((file): file is string => typeof file === "string" && file !== "" && !/^https?:/i.test(file))
      .map((file) => path.resolve(file)),
    citationsFor,
    outputDir: config?.outputDir,
    baseText: found.baseText,
  });
  affected.all = selection.all;
  affected.specs = selection.mainCount;
  const relative = (file: string) => path.relative(process.cwd(), file).split(path.sep).join("/");
  const uncited = uncitedSpecs(specs, { citationsFor, origin: config?.origin, changed: found.files, outputDir: config?.outputDir });
  affected.uncited = uncited.map((u) => ({ ...u, page: relative(u.page), changed: u.changed === true }));
  if (uncited.length > 0) {
    const pages = [...new Set(affected.uncited.map((u) => u.page))].sort();
    const shown = pages.slice(0, 5).join(", ") + (pages.length > 5 ? `, and ${pages.length - 5} more` : "");
    const specsWord =
      uncited.length === 1
        ? "1 spec runs commands or reaches your app from a page that cites no source code, so `changed` runs it"
        : `${uncited.length} specs run commands or reach your app from pages that cite no source code, so \`changed\` runs them`;
    log(
      config,
      "warning",
      `${specsWord} on every change: ${shown}. ` +
        `Cite the code each one exercises, for example with \`${CITE_COMMAND}\`, so \`changed\` can skip it when that code didn't change. See ${CITATIONS_DOCS}.`
    );
  }
  // When every spec runs anyway, the encrypted pages need no warning.
  if (selection.encryptedPages > 0 && !selection.all) {
    const pages = selection.encryptedPages === 1 ? "1 page cites encrypted sources, so its specs" : `${selection.encryptedPages} pages cite encrypted sources, so their specs`;
    log(config, "warning", `${pages} always run.`);
  }
  if (selection.repoPages > 0 && !selection.all) {
    const pages = selection.repoPages === 1 ? "1 page cites sources in another repository, so its specs" : `${selection.repoPages} pages cite sources in another repository, so their specs`;
    log(config, "warning", `${pages} always run.`);
  }
  const since = found.base ? ` since \`${found.base}\`` : "";
  const reasons = [
    found.base !== null ? `${n(found.changedFiles.length, "changed file")}${since}` : "",
    found.relatedFiles.length > 0 ? n(found.relatedFiles.length, "related file") : "",
  ].filter(Boolean);
  const empty = selection.mainCount === 0 && runSpecs > 0;
  // Not logLevelEnabled: the skip lines survive `-q`, like a verdict.
  const skip = (text: string) => config.logLevel !== "silent" && diag(text);
  if (selection.all) {
    const file = path.relative(process.cwd(), selection.allFile ?? "").split(path.sep).join("/");
    log(config, "info", `Affected: running all ${n(runSpecs, "spec")}, because \`${file}\` ${selection.unmatchedSetup === "encrypted" ? "cites an encrypted source" : selection.unmatchedSetup === "repo" ? "cites a source in another repository" : "changed"}.`);
  } else if (empty && found.files.size === 0 && found.base !== null) {
    skip(`Skipped: no files changed${since}.`);
  } else if (empty) {
    skip(`Skipped: no specs are affected by ${reasons.join(" and ")}.`);
  } else if (runSpecs > 0) {
    log(config, "info", `Affected: running ${selection.mainCount} of ${n(runSpecs, "spec")}, for ${reasons.join(" and ")}.`);
  }
  return { specs: selection.specs, affected, empty };
}

// A run that tested nothing still returns a report (ADR 01152), with the
// metadata every report has (ADR 01186).
function emptyReport(runStart = Date.now()) {
  const zero = () => ({ pass: 0, fail: 0, warning: 0, skipped: 0 });
  return {
    summary: { specs: zero(), tests: zero(), contexts: zero(), steps: zero() },
    startedAt: new Date(runStart).toISOString(),
    environment: getEnvironment(),
    durationMs: Date.now() - runStart,
    specs: [],
  };
}

// A sharded run's results always carry `shard` (ADR 01275), even when the
// filters left no specs to deal out. Both counts are then 0, so it exits 2.
function filteredOutShard(config: any, presharded?: ShardResult) {
  if (presharded?.shard) return { shard: presharded.shard };
  if (!config?.shard) return {};
  return { shard: { ...parseShard(config.shard), specs: 0, runSpecs: 0, specKeys: [], specDigests: [], runKey: shardRunKey([]), configKey: shardConfigKey(config) } };
}

// This shard's slice of already-filtered specs (ADR 01275). Unsharded, the
// specs pass through and `shard` is undefined. An empty slice of a non-empty
// run prints its skip line here, so it survives -q like a verdict.
function shardSpecs(specs: any[], config: any): ShardResult {
  if (!config?.shard) return { specs };
  const { index, total } = parseShard(config.shard);
  const selected = selectShard(specs, { index, total }, config._remoteFiles);
  const shard = {
    index,
    total,
    specs: selected.mainCount,
    runSpecs: selected.runSpecs,
    specKeys: selected.specKeys,
    specDigests: selected.specDigests,
    runKey: selected.runKey,
    configKey: shardConfigKey(config),
  };
  const n = (count: number) => `${count} spec${count === 1 ? "" : "s"}`;
  if (shard.specs === 0 && shard.runSpecs > 0) {
    // Not logLevelEnabled: this line survives `-q`, like a verdict.
    if (config.logLevel !== "silent") {
      diag(`Skipped: shard \`${index}/${total}\` got no specs, because the run has ${n(shard.runSpecs)} for ${total} shards.`);
    }
    return { specs: [], shard, empty: true };
  }
  // A run with no main specs, such as one the filters left only setup in,
  // gets no line: "running 0 of 0" says nothing.
  if (shard.runSpecs > 0) log(config, "info", `Shard \`${index}/${total}\`: running ${shard.specs} of ${n(shard.runSpecs)}.`);
  return { specs: selected.specs, shard };
}

// Run specifications via API. `sharded` is runTests' shardSpecs result, so the
// slice isn't computed, or announced, twice.
async function runViaApi({ resolvedTests, apiKey, config = {}, sharded: presharded }: { resolvedTests: any; apiKey: any; config?: any; sharded?: ShardResult }): Promise<any> {
  const axios = await loadAxios();
  // Apply specFilter / testFilter before sending. Without this the API run
  // path silently ignores --test / --spec, since the orchestration server
  // sees the full unfiltered payload.
  const runConfig = resolvedTests?.config ?? config;
  const filtersActive =
    (Array.isArray(runConfig?.specFilter) && runConfig.specFilter.length > 0) ||
    (Array.isArray(runConfig?.testFilter) && runConfig.testFilter.length > 0);
  if (presharded?.empty) return { ...emptyReport(), shard: presharded.shard };
  if (filtersActive) {
    // A presharded slice is already filtered; filtering it again could only
    // mislead. It's empty here only when the filters matched nothing.
    const filteredSpecs = presharded ? presharded.specs : selectSpecsForRun(resolvedTests?.specs ?? [], runConfig);
    if (filteredSpecs.length === 0) {
      log(
        runConfig,
        "warning",
        "No specs or tests matched the configured filters. Nothing was sent to the Doc Detective API."
      );
      return { ...emptyReport(), ...filteredOutShard(runConfig, presharded) };
    }
    resolvedTests = { ...resolvedTests, specs: filteredSpecs };
  }
  const sharded = presharded ?? shardSpecs(resolvedTests?.specs ?? [], runConfig);
  if (sharded.empty) return { ...emptyReport(), shard: sharded.shard };
  if (sharded.shard) resolvedTests = { ...resolvedTests, specs: sharded.specs };

  const baseUrl =
    process.env.DOC_DETECTIVE_API_URL || "https://api.doc-detective.com";
  // Make an API request to create a test run
  const apiUrl = `${baseUrl}/runs`;

  // Configure axios with proper timeout and connection handling
  const axiosConfig = {
    headers: {
      "X-API-Key": apiKey,
      "Content-Type": "application/json",
    },
    // Prevent connection reuse issues with keep-alive
    httpAgent: new http.Agent({ keepAlive: false }),
    httpsAgent: new https.Agent({ keepAlive: false }),
  };

  // A failure throws (ADR 01186): a `{status, error}` object would reach the
  // reporters as if it were a report.
  const apiError = (cause: string) => new Error(`Couldn't run tests through the Doc Detective API: ${cause}.`);
  const request = async (what: string, expected: number, send: () => Promise<any>) => {
    let response: any;
    try {
      response = await send();
    } catch (error: any) {
      response = error.response;
      if (!response) throw apiError(`couldn't reach it (${error.code ?? "no response"})`);
    }
    if (response.status !== expected) {
      const detail = typeof response.data?.error === "string" ? ` (${response.data.error})` : "";
      throw apiError(`${what} returned HTTP ${response.status}${detail}`);
    }
    return response;
  };

  // Create run
  const createResponse = await request("creating the run", 201, () => axios.post(apiUrl, resolvedTests, axiosConfig));
  const runId = createResponse.data.run.runId;

  // TODO: Add file uploads, if any

  // Start run
  await request("starting the run", 200, () => axios.post(`${apiUrl}/${runId}/start`, {}, axiosConfig));

  // Poll for results
  const pollInterval = 5000; // 5 seconds in milliseconds
  const pollIntervalVariance = 2000; // +/- 2 seconds
  const maxWaitTime = (config.apiMaxWaitTime || 600) * 1000; // Default 600 seconds (10 minutes), converted to milliseconds
  const startTime = Date.now();

  let response: any;
  while (true) {
    // Check if we've exceeded the max wait time
    if (Date.now() - startTime > maxWaitTime) {
      throw apiError(`the run didn't finish in ${maxWaitTime / 1000} seconds`);
    }

    // Poll for results
    response = await request("checking the run", 200, () => axios.get(`${apiUrl}/${runId}`, axiosConfig));

    // Check if the test run is complete
    if (response.data.status === "completed") {
      break;
    }

    // Wait before polling again (with variance)
    const variance =
      Math.random() * pollIntervalVariance * 2 - pollIntervalVariance;
    const waitTime = pollInterval + variance;
    await new Promise((resolve) => setTimeout(resolve, waitTime));
  }

  // TODO: Handle file downloads/placement, if any

  let report: any;
  try {
    report = JSON.parse(response.data.report);
  } catch {
    throw apiError("its report isn't valid JSON");
  }
  if (sharded.shard && report && typeof report === "object") report.shard = sharded.shard;
  return report;
}

/**
 * Orchestrates execution of resolved test specifications and returns a hierarchical run report.
 *
 * Flattens every context across all specs and tests into one job list and runs it through a
 * worker pool sized by config.concurrentRunners (default 1 = sequential). Conditionally starts
 * Appium and browser drivers, applies viewport/window sizing, handles unsafe-step policies and
 * recording, then rolls per-step, per-context, per-test, and per-spec results up in a
 * deterministic post-pass. Report order always matches input order.
 *
 * @param {Object} resolvedTests - Resolved test bundle containing configuration and specs to run.
 * @param {Object} resolvedTests.config - Runner configuration used during execution.
 * @param {Array<Object>} resolvedTests.specs - Array of spec objects to execute.
 * @returns {Object} A report object summarizing results with structure:
 *  {
 *    summary: { specs: {...}, tests: {...}, contexts: {...}, steps: {...} },
 *    specs: [ { specId, description, contentPath, result, tests: [ { testId, description, contentPath, result, contexts: [ { platform, browser, result, steps: [...] } ] } ] } ]
 *  }
 */
async function runSpecs({ resolvedTests, sharded: presharded }: { resolvedTests: any; sharded?: ShardResult }) {
  const config: any = resolvedTests.config;
  // Run-level wall clock, scoped to the EXECUTION phase — detection,
  // resolution, and JIT dependency installs happen in runTests before this
  // point and are deliberately excluded (see ADR 01083). Started before the
  // filter short-circuit so a zero-spec run reports a real (tiny) duration
  // rather than omitting the field. Unlike the spec/test sums, this IS elapsed
  // time — so under concurrency it can be LESS than the sum of the per-spec
  // durations.
  const runStart = Date.now();
  // Narrow the spec set to what specFilter / testFilter allow before running.
  // Filtered-out specs / tests do not appear in the report (true filter, not
  // skip). Pass-through when neither filter is set.
  const filtersActive =
    (Array.isArray(config?.specFilter) && config.specFilter.length > 0) ||
    (Array.isArray(config?.testFilter) && config.testFilter.length > 0);
  // runTests' presharded slice is already filtered.
  const filtered = presharded ? presharded.specs : selectSpecsForRun(resolvedTests.specs, config);
  if (presharded?.empty) return { ...emptyReport(runStart), shard: presharded.shard };
  if (filtersActive && filtered.length === 0) {
    log(
      config,
      "warning",
      "No specs or tests matched the configured filters. Nothing was run."
    );
    // Short-circuit: skip environment / app discovery and the spec-iteration
    // loop entirely. Without this, a fully-filtered run still spins up
    // getAvailableApps and friends — wasted work, plus an avoidable error
    // path if discovery fails on the host. Mirrors the runViaApi early
    // return so both run paths behave the same way.
    return { ...emptyReport(runStart), ...filteredOutShard(config, presharded) };
  }
  // Shard after filtering (ADR 01275), before anything sizes the run, so the
  // worker pool, warm-up, and Appium pool see only this shard's slice.
  // runTests passes the slice it already took for its preflight.
  const sharded = presharded ?? shardSpecs(filtered, config);
  if (sharded.empty) return { ...emptyReport(runStart), shard: sharded.shard };
  const specs = sharded.specs;

  // Get runner details. Browser detection is skipped when no context can use
  // its result (ADR 01133); APPIUM_HOME is still set, as detection would have.
  const needsApps = runNeedsAvailableApps(specs);
  if (!needsApps) {
    log(config, "debug", "No context in this run uses a browser; skipping browser detection.");
    setAppiumHome({ cacheDir: config?.cacheDir });
  }
  const runnerDetails = {
    environment: getEnvironment(),
    availableApps: needsApps ? await getAvailableApps({ config }) : [],
    allowUnsafeSteps: await allowUnsafeSteps({ config }),
  };

  // Set initial shorthand values
  const platform = runnerDetails.environment.platform;
  // `let`, not `const`: an on-demand browser install during the context loop
  // re-detects available apps and reassigns this snapshot (see the support
  // gate below).
  let availableApps = runnerDetails.availableApps;
  const metaValues: any = { specs: {} };
  // Per-run memoization, shared across the concurrent context pool below.
  // installAttempts keeps a browser's on-demand install from being retried for
  // every context that uses it; warmUpResults keeps a context combination that
  // can't start a driver from being re-attempted (with its slow driverStart
  // backoff) for the rest of the run.
  const installAttempts = new Map<
    string,
    "installed" | "failed" | "notInstallable"
  >();
  const warmUpResults = new Map<string, "ok" | "failed">();
  // Per-run artifact folder and ID, stamped on the report so the runFolder
  // reporter archives results beside any auto screenshots from the same run,
  // and so consumers can correlate results over time. Created after the
  // filter short-circuit above so a run that matched nothing leaves no folder.
  // Only create the folder when something will actually write into it (the
  // runFolder reporter, or autoScreenshot at any of config/spec/test level) —
  // otherwise just resolve the path for the report stamp and leave no empty
  // `.doc-detective/runs/<id>/` behind. Pass the selected specs so per-spec/test
  // autoScreenshot reserves the folder atomically up front rather than via the
  // non-atomic memoized branch when the first screenshot fires.
  const runDir = getRunOutputDir(config, {
    create: runArchivesArtifacts(config, specs),
  });
  // The run folder name IS the runId under the `runs/<id>` layout — no prefix
  // to strip.
  const runId = path.basename(runDir);
  const report: any = {
    runId,
    runDir,
    // Run metadata (ADR 01163): when execution started and the host that ran
    // it, so a consumer can tell product drift from environment drift.
    startedAt: new Date(runStart).toISOString(),
    environment: runnerDetails.environment,
    // Only a sharded run carries it (ADR 01275).
    ...(sharded.shard && { shard: sharded.shard }),
    summary: {
      specs: {
        pass: 0,
        fail: 0,
        warning: 0,
        skipped: 0,
      },
      tests: {
        pass: 0,
        fail: 0,
        warning: 0,
        skipped: 0,
      },
      contexts: {
        pass: 0,
        fail: 0,
        warning: 0,
        skipped: 0,
      },
      steps: {
        pass: 0,
        fail: 0,
        warning: 0,
        skipped: 0,
      },
    },
    specs: [],
    // Inline warm phase results (docs/design/warm-phase.md). Present on the
    // skeleton so a run that plans nothing (or whose planning fails —
    // best-effort) still reports the structural empty block; the phase
    // overwrites it with real task results below.
    warm: { durationMs: 0, tasks: [] },
  };

  // Resolve concurrency up front (defensive re-resolve: API callers can hand
  // runSpecs a config that never went through core setConfig, leaving
  // concurrentRunners as `true`). Drives both the worker pool and how many
  // Appium servers to start. Mutable: recording constraints may cap it below.
  let limit = resolveConcurrentRunners(config);

  // Phase 1: pre-build the report skeleton and a flat list of context jobs
  // across all specs and tests. Slots are pre-assigned so report order always
  // matches input order, no matter what order concurrent contexts finish in.
  log(config, "info", "Running test specs.");
  const jobs: any[] = [];
  // ROUTED specs (any test carries a non-empty test-level routing handler) are
  // executed by the sequential `runRoutedSpec` sequencer AFTER the flat pool,
  // not via `jobs[]`. They are collected here in input order with their already
  // pushed (empty) specReport and resolved spec-guard skip flag. NON-routed
  // specs (every spec today) take the unchanged flat-pool path below, byte for
  // byte. `routedSizingJobs` holds job-shaped descriptors for every routed
  // context — used ONLY to size the Appium pool / recording concurrency / warm
  // up alongside the flat jobs; the sequencer re-prepares each context at
  // execution time and never runs these descriptors.
  const routedSpecs: Array<{ spec: any; specReport: any; specGuardSkip: boolean }> =
    [];
  const routedSizingJobs: any[] = [];
  // Set when at least one context gets a synthetic autoRecord (ffmpeg) step.
  // It opts the run into overlapping ffmpeg captures (parallel anyway) rather
  // than the safe-serial default reserved for explicit-only ffmpeg recordings.
  // A holder object so the shared prepareContextSlot helper can flip it from
  // either path.
  const autoRecordFlag = { injected: false };
  const markAutoRecord = () => {
    autoRecordFlag.injected = true;
  };
  // Recording preflight (ADR 01177, DA3): once per run, before any test, for
  // the engines the run will record with — none, and no probe runs.
  const plannedRecordings = plannedRecordingEngines({
    config,
    specs,
    runnerDetails,
  });
  const recordingPreflight = await planRecordingPreflight({
    platform: process.platform,
    plans: plannedRecordings.plans,
    deps: createRecordingProbes({
      cacheDir: config?.cacheDir,
      macScreenRecording: probeMacScreenRecording,
    }),
  });
  // An unset autoRecord whose check failed records nothing there, with one
  // warning per distinct cause.
  const warnedCauses = new Set<string>();
  for (const engine of plannedRecordings.unset) {
    const check = recordingPreflight[engine];
    if (!check || check.ok || warnedCauses.has(check.reason)) continue;
    warnedCauses.add(check.reason);
    log(
      config,
      "warning",
      `Not recording automatically: ${check.reason}. To record, ${check.fix}, or set \`autoRecord: false\` to stop checking.`
    );
  }
  // Headless Firefox contexts autoRecord runs headed (DA1a), counted once.
  const forcedHeaded = new Set<any>();
  for (const spec of specs) {
    log(config, "debug", `SPEC: ${spec.specId}`);
    // Create-if-missing: specIds (and testIds) aren't guaranteed unique
    // across the run, and all registration now happens up front — an
    // overwrite here would wipe an earlier spec's registered tests.
    metaValues.specs[spec.specId] ??= { tests: {} };
    // Spec-level guard `if`: evaluated once against the host platform. Tests
    // aren't sequenced relative to each other, so cross-test `$$outputs`/
    // `$$steps` are not meaningful here — only `$$platform` (plus any meta
    // `buildConditionContext` exposes). Fails CLOSED (unresolvable -> false).
    // When false, every test/context in this spec is recorded SKIPPED below and
    // no job is enqueued. Fully gated on `spec.if` presence: a spec with no
    // `if` is byte-identical (no evaluation, `specGuardSkip` stays false).
    let specGuardSkip = false;
    if (spec.if) {
      if (guardReferencesSteps(spec.if)) {
        log(
          config,
          "warning",
          `Spec '${spec.specId}': 'if' references '$$steps.*', which is not available at spec scope — the guard will always fail closed (the spec is always skipped). Use '$$steps.*' only in step-level 'if'.`
        );
      }
      const guardPassed = await evaluateGuard(
        spec.if,
        buildConditionContext({ platform })
      );
      specGuardSkip = !guardPassed;
    }
    const specReport: any = {
      specId: spec.specId,
      description: spec.description,
      contentPath: spec.contentPath,
      tests: [],
    };
    report.specs.push(specReport);

    const routed = specIsRouted(spec);
    if (routed) {
      // ROUTED spec: defer test execution to the sequencer. Phase-1 only
      // registers the spec (order-preserving specReport pushed above) and sizes
      // its contexts. The sequencer (runRoutedSpec) builds the per-test
      // testReports, applies the same per-test/per-context preflight via the
      // shared helpers, runs the contexts, and evaluates test-level routing
      // between tests. specGuardSkip is carried so the sequencer can record
      // spec-guard SKIPPED contexts without entering the routing loop.
      routedSpecs.push({ spec, specReport, specGuardSkip });
      // Sizing only: prepare each context (idempotent — the sequencer re-runs
      // the identical helper at execution time) so the Appium pool, recording
      // concurrency, and warm-up account for routed driver contexts too.
      for (const test of spec.tests) {
        const { testGuardSkip, recordingNameConflict, usedContextIds } =
          await prepareTestPreflight({
            config,
            spec,
            test,
            specGuardSkip,
            platform,
            // A variable guard can turn true after beforeAll, so size for it.
            deferEnvGuard: true,
          });
        test.contexts.forEach((context: any, slot: number) => {
          const result = prepareContextSlot({
            config,
            spec,
            test,
            context,
            slot,
            usedContextIds,
            specGuardSkip,
            testGuardSkip,
            recordingNameConflict,
            runnerDetails,
            contexts: new Array(test.contexts.length),
            onAutoRecord: markAutoRecord,
            onForcedHeaded: () => forcedHeaded.add(context),
            recordingPreflight,
          });
          if (result.kind === "job") routedSizingJobs.push(result.job);
        });
      }
      continue;
    }

    // NON-ROUTED spec: the unchanged flat-pool path. Builds testReports, runs
    // the same per-test/per-context preflight via the shared helpers, and pushes
    // runnable contexts to the flat `jobs[]`. Output is byte-identical to the
    // pre-routing runner.
    for (const test of spec.tests) {
      log(config, "debug", `TEST: ${test.testId}`);
      metaValues.specs[spec.specId].tests[test.testId] ??= { contexts: {} };
      const testReport: any = {
        testId: test.testId,
        description: test.description,
        contentPath: test.contentPath,
        detectSteps: test.detectSteps,
        // Resolved by position via applyBadgeAnchoredTests (ADR 01141), not by name.
        badge: test.badge,
        location: test.location,
        contexts: new Array(test.contexts.length),
      };
      specReport.tests.push(testReport);
      const { testGuardSkip, deferredGuard, recordingNameConflict, usedContextIds } =
        await prepareTestPreflight({
          config,
          spec,
          test,
          specGuardSkip,
          platform,
          deferEnvGuard: true,
        });
      test.contexts.forEach((context: any, slot: number) => {
        const result = prepareContextSlot({
          config,
          spec,
          test,
          context,
          slot,
          usedContextIds,
          specGuardSkip,
          testGuardSkip,
          recordingNameConflict,
          runnerDetails,
          contexts: testReport.contexts,
          onAutoRecord: markAutoRecord,
          onForcedHeaded: () => forcedHeaded.add(context),
          recordingPreflight,
        });
        if (result.kind === "skipped") {
          testReport.contexts[slot] = result.contextReport;

          noteContextDone(specReport.specId, testReport.testId, result.contextReport);
        } else {
          if (deferredGuard) result.job.deferredGuard = true;
          jobs.push(result.job);
        }
      });
    }
  }
  if (forcedHeaded.size > 0) {
    log(config, "info", forcedHeadedMessage(forcedHeaded.size));
  }

  // Recording concurrency. The browser (Chrome getDisplayMedia) engine is
  // concurrency-safe via per-context capture titles, but the ffmpeg engine
  // grabs the whole physical display and must own it — so concurrent ffmpeg
  // recordings are only safe on Linux with per-runner Xvfb displays. The
  // recording preflight already probed Xvfb when an ffmpeg recording was
  // planned; probe here only for one it couldn't foresee (a second browser
  // recording that falls back to ffmpeg). Then let computeEffectiveConcurrency
  // decide the effective limit.
  // Contexts already carry their default browser (prepareContextSlot), so
  // resolveRecordPlan reflects the engine that will actually run.
  // Sizing view: the flat (non-routed) jobs PLUS every routed context. Routed
  // contexts execute in the sequencer, not the flat pool, but they still need
  // the Appium pool / recording concurrency / warm-up to account for them.
  // Execution stays split; only sizing reads this combined list.
  const sizingJobs = jobs.concat(routedSizingJobs);
  const anyFfmpegRecording = sizingJobs.some(jobIsFfmpegRecording);
  let xvfbAvailable = false;
  if (anyFfmpegRecording && process.platform === "linux") {
    const check = recordingPreflight.ffmpeg;
    xvfbAvailable =
      check?.ok === true && typeof check.xvfb === "boolean"
        ? check.xvfb
        : await checkSystemBinary("Xvfb");
  }
  // "Parallel anyway" is an autoRecord-only opt-in: only bypass the forced-serial
  // safeguard when every ffmpeg recording in the run is a synthetic autoRecord
  // capture. If any explicit (author-written) record step would run as ffmpeg,
  // keep the safe serial default so those recordings aren't silently
  // parallelized (which would clobber each other on a shared display).
  const hasExplicitFfmpegRecording = sizingJobs.some((job: any) =>
    jobIsFfmpegRecording({
      context: {
        ...job.context,
        steps: Array.isArray(job.context?.steps)
          ? job.context.steps.filter((s: any) => !s?.__autoRecord)
          : [],
      },
    })
  );
  const concurrency = computeEffectiveConcurrency({
    requestedLimit: limit,
    jobs: sizingJobs,
    platform: process.platform,
    xvfbAvailable,
    allowOverlappingCaptures:
      autoRecordFlag.injected && !hasExplicitFfmpegRecording,
  });
  // Inputs for tagging a job with the exclusive resources it must hold under
  // concurrency. Mirrors what computeEffectiveConcurrency used, so the tag and
  // the Xvfb/overlap decision stay in lock-step.
  const exclusivityBase = {
    platform: process.platform,
    xvfbAvailable,
    allowOverlappingCaptures:
      autoRecordFlag.injected && !hasExplicitFfmpegRecording,
  };
  // Does the run contain a shared-display ffmpeg recording? If so, every driver
  // context (not just the recordings) serializes on "display" — see
  // jobDisplayResources. Computed over the full sizing view (flat + routed) so a
  // recording in any spec gates driver work everywhere.
  const runHasDisplayRecording =
    limit > 1 &&
    sizingJobs.some((j: any) =>
      jobExclusiveResources(j, exclusivityBase).includes("display")
    );
  // Reused by the routed sequencer below.
  const exclusivityCtx = { ...exclusivityBase, runHasDisplayRecording };
  // We no longer collapse `limit` to 1 for shared-display recordings. Instead,
  // at limit>1, tag each flat job and let the resource-aware pool serialize the
  // display-bound work (recordings + every driver context while a recording is
  // present) while non-driver jobs stay parallel. computeEffectiveConcurrency
  // still drives Xvfb isolation (xvfbContexts) and the autoRecord-overlap
  // warning. At limit===1 the single worker is already serial, so the old path
  // is left byte-identical.
  if (limit > 1) {
    for (const job of jobs)
      job.exclusiveResources = jobDisplayResources(job, exclusivityCtx);
  }
  // Report/warn off `runHasDisplayRecording`, which spans the full sizing view
  // (flat + routed) — a routed-only run with a recording still serializes (the
  // routed sequencer tags its own contexts) and must report so too.
  if (runHasDisplayRecording) {
    log(
      config,
      "warning",
      "ffmpeg recordings are serialized to protect the shared display; non-driver work still runs in parallel. To record concurrently, use the Chrome browser engine (record: { engine: \"browser\" })."
    );
    report.recordingSerialized = true;
  } else if (concurrency.overlappingCaptures && limit > 1) {
    log(
      config,
      "warning",
      "autoRecord is running ffmpeg recordings concurrently on a shared display, so the captured videos will overlap (each context records the whole screen). For isolated concurrent recordings, run on Linux with Xvfb installed."
    );
  }

  // Start one Appium server per concurrent runner that will actually create a
  // BROWSER session (capped at the number of browser contexts). Each server
  // owns a distinct port, so parallel contexts never create sessions on the
  // same server — that contention crashed ChromeDriver when every context
  // shared one server. App-only contexts run on their own per-context server
  // (see startAppSurface) and are excluded here, so an app-only run starts no
  // browser server. Non-driver runs start none.
  const browserPoolJobCount = browserJobCount(sizingJobs);
  let appiumServers: AppiumServer[] = [];
  let appiumPool:
    | { acquire(): Promise<number>; release(port: number): void }
    | undefined;
  // Per-server virtual displays (Linux Xvfb) for concurrent ffmpeg recording,
  // and the port→display map so a context that acquires a server records the
  // same display its browser renders on.
  const xvfbProcesses: any[] = [];
  const xvfbDisplaysTaken = new Set<string>();
  const useXvfbDisplays = concurrency.xvfbContexts.length > 0;
  let portToDisplay: Map<number, string> | undefined;
  // Set only when this run takes and hands back idle servers (ADR 01125).
  // Xvfb runs never reuse: their displays die with the run.
  let reuseKey: string | undefined;

  if (browserPoolJobCount > 0) {
    setAppiumHome({ cacheDir: config?.cacheDir });
    // Resolve appium's actual JS entrypoint via `require.resolve` (always
    // from the runtime cache, the shared APPIUM_HOME — ADR 01111) and invoke
    // it with `node <entry>`. This sidesteps every shell-injection trap at
    // once: no `.cmd` shim, so no Windows-requires-shell:true; no `npx`, so no
    // PATH lookup; no user-controlled paths in a shell-interpreted string.
    const appiumEntry = resolveHeavyDepPath("appium", {
      cacheDir: config?.cacheDir,
    });
    if (!appiumEntry) {
      throw new Error(
        "appium is not installed. The runtime pre-flight should have installed it; check DOC_DETECTIVE_CACHE_DIR / config.cacheDir or run `doc-detective install runtime appium`."
      );
    }
    const serverCount = Math.min(limit, browserPoolJobCount);
    log(config, "debug", `Starting ${serverCount} Appium server(s).`);
    // Start servers one at a time rather than all at once: concurrent
    // findFreePort() calls share a close-to-rebind window (two could hand out
    // the same port), and spawning every Appium at once spikes CPU during
    // startup. Sequential startup is a one-time per-run cost (serverCount <= 4)
    // that removes the port race and fails fast on the first server that can't
    // come up, tearing down any already started so they don't leak.
    try {
      // Spawn servers one at a time (serial spawn keeps the findFreePort race
      // protection + avoids a CPU spike), but collect their readiness polls and
      // await them together so the waits OVERLAP — total ≈ max(readiness)
      // instead of the sum of serial waits.
      const readinessWaits: Promise<boolean>[] = [];
      // Load only the desktop browser drivers (ADR 01117): the shared home
      // also holds the mobile drivers, which roughly doubled startup.
      const poolDriverPackages = browserPoolDriverPackages(process.platform);
      const useDrivers = useDriversArgs(process.env.APPIUM_HOME!, poolDriverPackages);
      // Every desktop pool server allows the geckodriver-path insecure
      // feature, not just the ones a Firefox context lands on: these servers
      // are shared across contexts and cross-browser fallback can route a
      // chrome-authored context to Firefox mid-run, so gating the flag on the
      // run's authored browsers would leave the capability illegal exactly
      // when the fallback needs it. See GECKODRIVER_EXECUTABLE_ARGS.
      let serverArgs = [...GECKODRIVER_EXECUTABLE_ARGS, ...useDrivers];
      if (reuseAppiumEnabled() && !useXvfbDisplays) {
        // Hand-back must be able to list leftover sessions.
        serverArgs = allowSessionDiscovery(serverArgs);
        lastReuseConfig = config;
        reuseKey = appiumServerKey({
          entry: appiumEntry,
          args: serverArgs,
          env: process.env,
          appiumHome: process.env.APPIUM_HOME!,
          packages: ["appium", ...poolDriverPackages],
        });
      }
      for (let i = 0; i < serverCount; i++) {
        const reused = reuseKey
          ? await takeServer(appiumServerCache, reuseKey, { isReady: probeStatus })
          : undefined;
        if (reused) {
          log(config, "debug", `Reusing idle Appium server on port ${reused.port}.`);
          // A spawn would prefetch webdriverio (ADR 01135); a reused server
          // skips the spawn, so start the import here instead.
          prefetchHeavyDep("webdriverio", { cacheDir: config?.cacheDir });
          appiumServers.push(reused);
          continue;
        }
        let display: string | undefined;
        if (useXvfbDisplays) {
          const started = await startFreeXvfb({ index: i, taken: xvfbDisplaysTaken });
          display = started.display;
          xvfbProcesses.push(started.proc);
          log(config, "debug", `Started Xvfb on ${display} for recording.`);
        }
        // A reusable server exits once this process dies (ADR 01125).
        const server = await spawnAppiumServer(
          appiumEntry,
          config,
          display,
          undefined,
          serverArgs,
          reuseKey ? ["--import", APPIUM_WATCHDOG_IMPORT] : undefined
        );
        appiumServerCache.resetPort(server.port);
        appiumServers.push(server);
        const wait = appiumIsReady(server.port, undefined, {
          pollMs: APPIUM_READY_POLL_MS,
        });
        // Attach a no-op catch so that once Promise.all rejects on the FIRST
        // failing server, the other still-pending readiness rejections don't
        // surface as unhandled promise rejections. Promise.all still sees the
        // original `wait`, so it fails fast on the first error; the catch
        // block below tears down every spawned server (ready or not).
        wait.catch(() => {});
        readinessWaits.push(wait);
      }
      if (sizingJobs.some(jobTakesScreenshot))
        prefetchHeavyDep("sharp", { cacheDir: config?.cacheDir });
      await Promise.all(readinessWaits);
      for (const server of appiumServers) {
        log(config, "debug", `Appium is ready on port ${server.port}.`);
      }
    } catch (error) {
      await Promise.all(
        appiumServers.map((server) => {
          log(
            config,
            "debug",
            `Closing Appium server on port ${server.port} after startup failure`
          );
          return killTree(server.process?.pid);
        })
      );
      for (const xvfb of xvfbProcesses) {
        try {
          xvfb.kill();
        } catch {
          // best-effort
        }
      }
      throw error;
    }
    appiumPool = createAppiumPool(appiumServers.map((s) => s.port));
    if (useXvfbDisplays) {
      portToDisplay = new Map(
        appiumServers
          .filter((s) => s.display)
          .map((s) => [s.port, s.display as string])
      );
    }
  }

  // Registry of long-running background processes started by `background`
  // runShell/runCode steps. Owned by this run (not per-context) so processes
  // survive across specs/tests and are torn down once — by a closeSurface step
  // or the run-end sweep in the `finally` below.
  const processRegistry = new Map<string, any>();

  // Run-level device registry (native app phase A3b): booted/reused Android
  // emulators keyed by device name, shared across specs/tests so two contexts
  // wanting the same device converge on one boot. Swept in the `finally` below —
  // only devices Doc Detective booted are killed (launch-ownership).
  const deviceRegistry: DeviceRegistry = createDeviceRegistry();

  // Run-level simulator registry (native app phase A4): booted/created iOS
  // simulators keyed by resolved name, the simctl analogue of deviceRegistry.
  // Swept in the `finally` below — only simulators Doc Detective booted are
  // shut down (launch-ownership).
  const simulatorRegistry: SimulatorRegistry = createSimulatorRegistry();

  // Run-level pool of iOS app Appium servers (ADR 01115): sequential iOS
  // contexts reuse one server instead of starting and killing their own.
  // Drained in the `finally` below.
  const appServerPool: AppServerPool = createAppServerPool();

  // One resource registry per run, shared by the warm phase, every phase's
  // flat pool, AND the routed sequencer — so warm's cache-mutating tasks,
  // flat-pool recordings, and routed-spec recordings all contend on the same
  // named mutexes. Warm is awaited before Phase 2 dispatch and
  // runResourceAware releases every tag in a `finally`, so the pools always
  // start with an empty registry. Only consulted where items carry tags
  // (warm tasks always do; jobs only at limit>1 — at limit===1 the pools
  // stay on the byte-identical runConcurrent path).
  const resourceRegistry = createResourceRegistry();

  // Kill every still-registered background process (and its child tree) and
  // remove any deferred temp scripts. Awaits the kills so the process tree is
  // actually gone before the run returns. Idempotent: closeSurface already
  // removes the entries it handles.
  const killAllRegistered = async () => {
    const entries = [...processRegistry.entries()];
    processRegistry.clear();
    await Promise.all(
      entries.map(async ([, entry]) => {
        // PTY-backed handles own their termination via `kill()`; pipe-backed
        // ones tree-kill the process tree by pid.
        if (entry?.bg?.kill) {
          await entry.bg.kill();
        } else {
          await killTree(entry?.bg?.pid);
        }
        if (entry?.tempPath) {
          try {
            fs.rmSync(entry.tempPath, { recursive: true, force: true });
          } catch {
            // best-effort
          }
        }
      })
    );
  };

  // Tear down background processes, Appium servers, and Xvfb on Ctrl-C /
  // termination, then exit. Registered here and removed in the `finally` so
  // repeated programmatic runSpecs calls don't accumulate listeners. Without
  // this, an interrupt mid-run leaked Appium and any background process. The
  // handler awaits the tree-kills before exiting so children don't outlive it.
  const onSignal = createInterruptHandler({
    cleanup: async () => {
      // A first-use WebDriverAgent build (ADR 01214) runs `xcodebuild` in its
      // own process group, which a terminal's Ctrl-C doesn't reach.
      const wdaBuildsStopped = stopWdaBuilds();
      await killAllRegistered();
      await Promise.all(
        [...appiumServers, ...appServerPool.drain()].map((server) =>
          killTree(server.process?.pid)
        )
      );
      for (const xvfb of xvfbProcesses) {
        try {
          xvfb.kill();
        } catch {
          // best-effort
        }
      }
      await wdaBuildsStopped;
    },
  });
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  // Everything that uses the Appium servers runs inside this try so the
  // shutdown in `finally` always reaches them — otherwise a throw in
  // warmUpContexts (e.g. getAvailableApps failing during the re-detect) would
  // leak the started servers, leaving orphaned processes bound to their ports.
  try {
    // Inline warm phase (docs/design/warm-phase.md): always-on, best-effort
    // provisioning between resolution and execution. The planner derives
    // every task the run's contexts would JIT-provision anyway (browser and
    // app-driver installs, device boots, the WDA availability check, the
    // mobile chromedriver prefetch, the folded-in session probe) and the
    // executor overlaps them under the run's resource registry — so boot ∥
    // npm install ∥ browser download overlap each other even for a serial
    // test run. A failed task is a warning; the per-context paths retry or
    // skip with exactly the semantics they have today. The historical
    // `limit > 1 && appiumPool` gate now guards only the session-probe TASK
    // (inside planWarmTasks), preserving #338's natural
    // first-context-warms-up behavior for serial runs, whose memo state is
    // byte-identical by the warmBrowserInstall mirror contract. Device
    // boots resolve at initiation; only the chromedriver prefetch awaits
    // readiness (and only runs with android mobile-web contexts pay it —
    // they'd pay the same boot + session at their first mobile context).
    // The never-gates contract covers the whole phase, planning included: a
    // throw from the planner or its bound predicates must degrade to a
    // warning + the skeleton's empty warm block, never abort the run
    // (executeWarmTasks already isolates per-task failures internally).
    try {
      const warmTasks = planWarmTasks({
        sizingJobs,
        runnerDetails,
        limit,
        hasAppiumPool: !!appiumPool,
        deps: buildWarmPlanDeps(),
      });
      if (warmTasks.length > 0) {
        log(config, "debug", `Warm phase: ${warmTasks.length} task(s).`);
        report.warm = await executeWarmTasks({
          tasks: warmTasks,
          registry: resourceRegistry,
          runTask: buildWarmTaskRunner({
            config,
            runnerDetails,
            sizingJobs,
            appiumPool,
            installAttempts,
            warmUpResults,
            deviceRegistry,
            simulatorRegistry,
            resourceRegistry,
          }),
          log: (level, message) => log(config, level, message),
        });
      }
    } catch (error: any) {
      log(
        config,
        "warning",
        `Warm phase skipped (planning failed; the run proceeds with on-demand provisioning): ${error?.message ?? error}`
      );
    }

    // Phase 2: run context jobs through the worker pool, gated into three
    // sequential phases. Config-level `beforeAll` specs all finish before any
    // `main` test starts, and `afterAll` specs run only after every `main` test
    // finishes. Within a phase, jobs still run concurrently up to `limit`.
    // Warm-up / recording-concurrency / Appium-pool sizing above intentionally
    // stay computed over the full `jobs[]`. Untagged jobs (programmatic callers
    // that bypass detection) default to "main". With limit===1 this is identical
    // ordering to a single pool over input-ordered jobs.
    // A test guard that reads `$VAR` is checked when the test's first context
    // starts, once per test so every context agrees (ADR 01264).
    const deferredGuards = new Map<any, Promise<boolean>>();
    const runJob = async (job: any) => {
      try {
        if (job.deferredGuard) {
          if (!deferredGuards.has(job.test)) {
            deferredGuards.set(
              job.test,
              evaluateGuard(job.test.if, buildConditionContext({ platform }))
            );
          }
          if (!(await deferredGuards.get(job.test))) {
            const { context } = job;
            job.contexts[job.slot] = {
              contextId: context.contextId,
              platform: context.platform,
              browser: context.browser,
              ...(context.matrix && { matrix: context.matrix }),
              result: "SKIPPED",
              resultDescription: "Skipped: test guard `if` condition not met.",
              steps: [],
            };
            return;
          }
        }
        job.contexts[job.slot] = await runContextWithRetries({
          config,
          spec: job.spec,
          test: job.test,
          context: job.context,
          runnerDetails,
          appiumPool,
          portToDisplay,
          metaValues,
          installAttempts,
          warmUpResults,
          processRegistry,
          deviceRegistry,
          simulatorRegistry,
          appServerPool,
          logPrefix:
            limit > 1 ? `[${job.test.testId}/${job.context.contextId}]` : "",
        });
      } catch (error: any) {
        // Error isolation: one crashing context must not abort sibling jobs.
        // Guard against non-Error throws (a thrown string/object has no
        // .message) so the real failure detail survives in logs and report.
        const detail = error?.message ?? String(error);
        log(
          config,
          "error",
          `Context '${job.context.contextId}' crashed: ${detail}`
        );
        job.contexts[job.slot] = {
          contextId: job.context.contextId,
          platform: job.context.platform,
          browser: job.context.browser,
          ...(job.context.matrix && { matrix: job.context.matrix }),
          result: "FAIL",
          resultDescription: `Unexpected error: ${detail}`,
          steps: [],
        };
      } finally {
        noteContextDone(job.spec.specId, job.test.testId, job.contexts[job.slot]);
      }
    };

    const PHASES = ["beforeAll", "main", "afterAll"];
    // phaseOf constrains to the known set before indexing: a programmatic caller
    // could set `_phase` to a prototype key (e.g. "__proto__" / "toString")
    // where jobsByPhase[phase] is truthy-but-not-an-array and .push would throw.
    const jobsByPhase: { [phase: string]: any[] } = {
      beforeAll: [],
      main: [],
      afterAll: [],
    };
    for (const job of jobs) {
      jobsByPhase[phaseOf(job.spec)].push(job);
    }
    // Routed specs are conceptually main-phase work too, so bucket them by the
    // same `_phase` and run each phase's routed specs right after that phase's
    // flat jobs. This keeps #377's ordering guarantee intact under routing: all
    // `beforeAll` work (flat + routed) finishes before any `main` test, and all
    // `afterAll` work runs after every `main` test — a routed main spec can't
    // slip past the teardown. Within a phase, routed specs still run
    // sequentially AFTER the flat jobs (unchanged relative order), reusing the
    // same appiumPool / portToDisplay / metaValues / memo maps inside this same
    // try/finally so teardown always reaches the servers. Each spec's tests run
    // in order with test-level routing evaluated between them; the sequencer
    // only pushes onto the already-registered specReport — it never touches the
    // summary (Phase-3 below remains the sole tally site). With no
    // beforeAll/afterAll specs (the common case) this is identical to running
    // the main flat pool and then every routed spec.
    const routedByPhase: { [phase: string]: typeof routedSpecs } = {
      beforeAll: [],
      main: [],
      afterAll: [],
    };
    for (const entry of routedSpecs) {
      routedByPhase[phaseOf(entry.spec)].push(entry);
    }
    for (const phase of PHASES) {
      if (limit > 1) {
        await runResourceAware(
          jobsByPhase[phase],
          limit,
          resourceRegistry,
          runJob
        );
      } else {
        await runConcurrent(jobsByPhase[phase], limit, runJob);
      }
      for (const { spec, specReport, specGuardSkip } of routedByPhase[phase]) {
        await runRoutedSpec({
          spec,
          specReport,
          specGuardSkip,
          config,
          runnerDetails,
          appiumPool,
          portToDisplay,
          metaValues,
          installAttempts,
          warmUpResults,
          processRegistry,
          deviceRegistry,
          simulatorRegistry,
          appServerPool,
          platform,
          markAutoRecord,
          limit,
          resourceRegistry,
          exclusivityCtx,
        });
      }
    }

    // Phase 3: roll results up the tree and count the summary in one
    // deterministic pass after all contexts have finished.
    for (const specReport of report.specs) {
      let specDurationMs = 0;
      for (const testReport of specReport.tests) {
        let testDurationMs = 0;
        for (const contextReport of testReport.contexts) {
          // Every slot is assigned by the pool callback (even on crash), so
          // this guard should never fire — it documents the invariant and
          // keeps a future gap from surfacing as a cryptic undefined read.
          if (!contextReport) continue;
          for (const stepReport of contextReport.steps) {
            report.summary.steps[stepReport.result.toLowerCase()]++;
            // Default here rather than at each construction site: this pass is
            // the only place that sees EVERY node from both execution paths
            // (flat pool and routed sequencer), real and synthetic alike. A
            // node that never ran — a guard-skipped context, a routing marker
            // — has no clock, and a future synthetic site can't forget the
            // field. Nodes that ran keep their measured value (ADR 01083).
            stepReport.durationMs ??= 0;
          }
          report.summary.contexts[contextReport.result.toLowerCase()]++;
          contextReport.durationMs ??= 0;
          testDurationMs += contextReport.durationMs;
        }
        testReport.result = rollUpResults(testReport.contexts.filter(Boolean));
        // Test and spec durations are SUMS of their children, not wall-clock
        // spans: contexts from every test and spec share one concurrent pool,
        // so a span would count idle time while unrelated specs ran. The sum
        // is total work — what slow-test triage and JUnit's `<testsuite time>`
        // both want. See ADR 01083.
        testReport.durationMs = testDurationMs;
        specDurationMs += testDurationMs;
        report.summary.tests[testReport.result.toLowerCase()]++;
      }
      specReport.result = rollUpResults(specReport.tests);
      specReport.durationMs = specDurationMs;
      report.summary.specs[specReport.result.toLowerCase()]++;
    }
  } finally {
    // Run-end teardown: kill any background processes the run didn't explicitly
    // stop (via closeSurface) so they don't leak. Awaited so the trees are gone
    // before runSpecs returns.
    await killAllRegistered();
    // Close every Appium server we started. Awaited (via killTree) so each
    // server's chromedriver/geckodriver child — and the browser it in turn
    // owns — is actually gone before runSpecs returns. tree-kill is async
    // (shells out to `taskkill /T /F` on Windows); firing it without
    // awaiting let the run finish before the browser was really dead,
    // orphaning it.
    // With reuse on (ADR 01125), a server with no sessions left goes back to
    // the cache instead; one that still has a session is killed the same way.
    await Promise.all(
      appiumServers.map(async (server) => {
        if (reuseKey) {
          const outcome = await handBackServer(appiumServerCache, reuseKey, server, {
            listSessions,
          });
          log(
            config,
            "debug",
            outcome === "parked"
              ? `Keeping idle Appium server on port ${server.port} for reuse.`
              : `Closed Appium server on port ${server.port}`
          );
          return;
        }
        log(config, "debug", `Closing Appium server on port ${server.port}`);
        return killTree(server.process?.pid);
      })
    );
    // Close the pooled iOS app servers (ADR 01115) through the same teardown a
    // per-context server gets, so the Windows orphan sweep still applies.
    for (const server of appServerPool.drain()) {
      log(config, "debug", `Closing app Appium server on port ${server.port}`);
      // A fresh state with no `release` sends teardown down the kill path.
      const owner = createAppSessionState();
      owner.server = { port: server.port, process: server.process };
      try {
        await teardownAppSession(owner, (pid) => killTree(pid));
      } catch (error: any) {
        log(config, "debug", `Couldn't close app Appium server: ${error?.message ?? error}`);
      }
    }
    // Tear down any Xvfb virtual displays started for recording.
    for (const xvfb of xvfbProcesses) {
      try {
        xvfb.kill();
      } catch {
        // Process may already be terminated
      }
    }
    // Sweep the Android device registry (native app phase A3b): kill only the
    // emulators Doc Detective booted (they carry a `process`), leaving
    // pre-existing ones (bootedByUs=false, no process) running. tree-kill the
    // emulator process the same way Appium servers are swept above.
    /* c8 ignore start */
    if (deviceRegistry.size > 0) {
      await teardownDeviceRegistry(deviceRegistry, async (entry) => {
        log(config, "debug", `Shutting down emulator "${entry.name}" (${entry.udid}).`);
        // Graceful, not a tree-kill: a hard kill can leave the AVD's disk
        // images (and the clean boot snapshot inside them) inconsistent.
        await shutdownEmulator(entry);
      });
    }
    // Sweep the iOS simulator registry (native app phase A4): shut down only the
    // simulators Doc Detective booted (bootedByUs), leaving pre-existing booted
    // ones running. `simctl shutdown` via the injected effect bundle.
    if (simulatorRegistry.size > 0) {
      const simDeps = buildAcquireSimulatorDeps();
      await teardownSimulatorRegistry(simulatorRegistry, async (entry) => {
        log(config, "debug", `Shutting down simulator "${entry.name}" (${entry.udid}).`);
        await simDeps.shutdown(entry);
      });
    }
    /* c8 ignore stop */
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }

  // An absent `report.uploadResults` means no integration opted in, so no
  // upload was attempted.
  const uploadResults = await uploadChangedFilesIfEnabled({ config, report, log });
  if (uploadResults) report.uploadResults = uploadResults;

  // Stamped last, after teardown and any Heretto upload, so the number matches
  // the elapsed time a user actually observes.
  report.durationMs = Date.now() - runStart;
  return report;
}

/**
 * Upload changed files back to their source integrations (best-effort). Opt-in:
 * runs only when some integration, of any type, sets `uploadOnChange: true`
 * (schema default false); uploadChangedFiles then skips files from
 * integrations that didn't. Returns undefined when nothing opted in. A thrown
 * upload still returns the success shape, with empty `details` and `error`.
 * `upload` is injectable for tests.
 */
export async function uploadChangedFilesIfEnabled({
  config,
  report,
  log: logFn,
  upload = uploadChangedFiles,
}: {
  config: any;
  report: any;
  log: any;
  upload?: typeof uploadChangedFiles;
}): Promise<any> {
  const integrationEntries = Object.values(config?.integrations ?? {}).flatMap(
    (entries: any) => (Array.isArray(entries) ? entries : [])
  );
  if (!integrationEntries.some((entry: any) => entry?.uploadOnChange === true)) {
    return undefined;
  }
  try {
    return await upload({ config, report, log: logFn });
  } catch (error: any) {
    logFn(config, "warning", `Failed to upload changed files: ${error.message}`);
    return {
      total: 0,
      successful: 0,
      failed: 0,
      skipped: 0,
      details: [],
      error: error.message,
    };
  }
}

/**
 * Sequencer for a single ROUTED spec (one whose `specIsRouted` is true). Runs
 * the spec's tests in input order, evaluating test-level routing between them.
 *
 * The flat pool can't do this: tests there are flattened into one concurrent
 * context pool with no ordering or between-test decision point. So a routed spec
 * is pulled out and run here, sequentially, reusing the SAME appiumPool /
 * portToDisplay / metaValues / memo maps and the SAME `runContext` (verbatim) —
 * only the per-spec test loop and the routing decision are new.
 *
 * Per test it:
 *   - builds a fresh testReport (appended to specReport.tests so report order
 *     matches input order), then registers the test's metaValues slot;
 *   - runs the SAME per-test/per-context preflight as the flat path (via
 *     prepareTestPreflight + prepareContextSlot) so SKIPPED wordings, contextId
 *     derivation, autoRecord injection, and browser coercion are identical;
 *   - runs the runnable contexts via the same runConcurrent + crash-isolation
 *     shape as the flat pool;
 *   - rolls the contexts up to the test result (rollUpResults — flow != verdict,
 *     never altered by routing) and resolves test-level routing.
 *
 * Test-scope `stop` semantics (what makes the FAIL default byte-identical):
 *   - `stop:test`  -> NO-OP: the test already finished; just continue to the
 *     next test. This is the FAIL default, so a FAILing test with no handler
 *     does NOT stop its siblings — exactly like the flat pool.
 *   - `stop:spec`  -> stop the spec's remaining tests (recorded SKIPPED).
 *
 * goToTest jumps the cursor to the target test within this spec (first-occurrence
 * wins). An unknown target emits a FAIL marker and stops; a runaway cycle is
 * bounded by a per-spec visit cap (also a FAIL marker). A re-run test's report
 * is appended (append-per-visit) with an additive `visit` number. The sequencer
 * NEVER touches the summary — Phase-3 in runSpecs remains the sole tally site;
 * here we only push reports.
 */
async function runRoutedSpec({
  spec,
  specReport,
  specGuardSkip,
  config,
  runnerDetails,
  appiumPool,
  portToDisplay,
  metaValues,
  installAttempts,
  warmUpResults,
  processRegistry,
  deviceRegistry,
  simulatorRegistry,
  appServerPool,
  platform,
  markAutoRecord,
  limit,
  resourceRegistry,
  exclusivityCtx,
}: {
  spec: any;
  specReport: any;
  specGuardSkip: boolean;
  config: any;
  runnerDetails: any;
  appiumPool:
    | { acquire(): Promise<number>; release(port: number): void }
    | undefined;
  portToDisplay?: Map<number, string>;
  metaValues: any;
  installAttempts: Map<string, "installed" | "failed" | "notInstallable">;
  warmUpResults: Map<string, "ok" | "failed">;
  processRegistry?: Map<string, any>;
  deviceRegistry?: DeviceRegistry;
  simulatorRegistry?: SimulatorRegistry;
  appServerPool?: AppServerPool;
  platform: string | undefined;
  markAutoRecord: () => void;
  limit: number;
  resourceRegistry: ReturnType<typeof createResourceRegistry>;
  exclusivityCtx: {
    platform: string;
    xvfbAvailable: boolean;
    allowOverlappingCaptures?: boolean;
    runHasDisplayRecording: boolean;
  };
}): Promise<void> {
  // Set once a `stop:spec` decision halts the spec; the remaining tests are
  // recorded SKIPPED with the stop reason and not executed.
  let stopRest = false;
  // Map testId -> first index within this spec, for `goToTest` jumps.
  // First-occurrence wins (testIds aren't guaranteed unique within a spec),
  // mirroring the step loop's `indexByStepId`.
  const indexByTestId = new Map<string, number>();
  spec.tests.forEach((t: any, idx: number) => {
    if (t?.testId && !indexByTestId.has(t.testId)) {
      indexByTestId.set(t.testId, idx);
    }
  });
  // Per-spec visit cap: a `goToTest` cycle is bounded so a self-referential jump
  // stops with a FAIL marker instead of hanging. Tests are heavier than steps,
  // so a smaller multiplier than the step-loop cap.
  let totalTestVisits = 0;
  const MAX_TEST_VISITS = spec.tests.length * 100 + 100;
  // Times each test INDEX (cursor position) has been executed, so a test re-run
  // by a backward `goToTest` jump can stamp its visit number. Keyed by index,
  // NOT testId: testIds aren't guaranteed unique within a spec, so two distinct
  // tests sharing an id must not be conflated into a single visit count (only a
  // true re-execution of the same test instance — a jump back to the same index
  // — should be stamped). Additive, like the step-level `visit`.
  const testVisitByIndex = new Map<number, number>();

  let i = 0;
  while (i < spec.tests.length) {
    const test = spec.tests[i];
    // Cycle guard: a runaway goToTest loop stops with a FAIL marker (so it
    // can't silently report green) rather than hanging. Checked before any work.
    // Unlike the unknown-target path (which sets `stopRest` so remaining tests
    // are recorded SKIPPED), the cap `break`s — a runaway cycle is a total
    // abort, so the not-yet-reached tests are simply absent from the report.
    totalTestVisits++;
    if (totalTestVisits > MAX_TEST_VISITS) {
      log(
        config,
        "error",
        `Routing exceeded ${MAX_TEST_VISITS} test executions in spec '${spec.specId}'; stopping (possible goToTest loop).`
      );
      // The marker carries a synthetic FAIL CONTEXT (not just a top-level
      // result): Phase-3 re-derives testReport.result via
      // rollUpResults(contexts), and rollUpResults([]) is SKIPPED — so an
      // empty-contexts marker would be downgraded to SKIPPED. The FAIL context
      // makes the rollup (and the spec verdict) FAIL.
      const capReason = `Routing exceeded the maximum of ${MAX_TEST_VISITS} test executions in this spec (possible goToTest loop).`;
      specReport.tests.push({
        testId: test.testId,
        result: "FAIL",
        resultDescription: capReason,
        contexts: [
          { contextId: "routing", result: "FAIL", resultDescription: capReason, steps: [] },
        ],
      });
      break;
    }
    log(config, "debug", `TEST: ${test.testId}`);
    metaValues.specs[spec.specId].tests[test.testId] ??= { contexts: {} };
    const testReport: any = {
      testId: test.testId,
      description: test.description,
      contentPath: test.contentPath,
      detectSteps: test.detectSteps,
      badge: test.badge,
      location: test.location,
      contexts: new Array(test.contexts.length),
    };
    // Stamp the visit number when a backward goToTest re-ran this test (additive
    // — the first visit omits `visit`, so an unrouted/once-run report is
    // byte-identical, mirroring the step-level `visit`).
    const visitN = (testVisitByIndex.get(i) ?? 0) + 1;
    testVisitByIndex.set(i, visitN);
    if (visitN > 1) testReport.visit = visitN;
    specReport.tests.push(testReport);

    // A prior test stopped the spec: record every context SKIPPED with the
    // routing reason and move on without running anything.
    if (stopRest) {
      // Mirror prepareContextSlot's contextId derivation INCLUDING the
      // collision-suffix loop, so two contexts with the same base ("linux",
      // no browser) don't get duplicate ids. (In practice the sizing pass has
      // already assigned every contextId via prepareContextSlot, so the
      // `if (!context.contextId)` guard rarely fires — but keep it consistent.)
      const usedContextIds = new Set<string>(
        test.contexts.map((c: any) => c.contextId).filter(Boolean)
      );
      test.contexts.forEach((context: any, slot: number) => {
        if (!context.contextId) {
          const base =
            [context.platform, context.browser?.name].filter(Boolean).join("-") ||
            "default";
          let id = base;
          let suffix = 2;
          while (usedContextIds.has(id)) {
            id = `${base}-${suffix++}`;
          }
          usedContextIds.add(id);
          context.contextId = id;
        }
        testReport.contexts[slot] = {
          contextId: context.contextId,
          platform: context.platform,
          browser: context.browser,
          ...(context.matrix && { matrix: context.matrix }),
          result: "SKIPPED",
          resultDescription:
            "Skipped: a prior test stopped the spec (routing).",
          steps: [],
        };
      });
      i++;
      continue;
    }

    // Same per-test/per-context preflight as the flat path.
    const { testGuardSkip, recordingNameConflict, usedContextIds } =
      await prepareTestPreflight({
        config,
        spec,
        test,
        specGuardSkip,
        platform,
      });

    const contextJobs: any[] = [];
    test.contexts.forEach((context: any, slot: number) => {
      const result = prepareContextSlot({
        config,
        spec,
        test,
        context,
        slot,
        usedContextIds,
        specGuardSkip,
        testGuardSkip,
        recordingNameConflict,
        runnerDetails,
        contexts: testReport.contexts,
        onAutoRecord: markAutoRecord,
      });
      if (result.kind === "skipped") {
        testReport.contexts[slot] = result.contextReport;

        noteContextDone(specReport.specId, testReport.testId, result.contextReport);
      } else {
        contextJobs.push(result.job);
      }
    });

    // Tag the routed contexts with their display resources (recordings, plus
    // every driver context when the run has a recording) so they queue on the
    // SAME run-wide registry as the flat pool — a routed recording never
    // overlaps a flat-pool recording or driver context. Only at limit>1; serial
    // runs ignore the tags.
    if (limit > 1) {
      for (const job of contextJobs)
        job.exclusiveResources = jobDisplayResources(job, exclusivityCtx);
    }

    // Run the runnable contexts with the same crash-isolation shape as the flat
    // pool. runContext is reused verbatim. At limit>1 use the resource-aware
    // pool so display recordings serialize while the rest run in parallel; at
    // limit===1 keep the byte-identical runConcurrent path.
    const runRoutedJob = async (job: any) => {
      try {
        job.contexts[job.slot] = await runContextWithRetries({
          config,
          spec: job.spec,
          test: job.test,
          context: job.context,
          runnerDetails,
          appiumPool,
          portToDisplay,
          metaValues,
          installAttempts,
          warmUpResults,
          processRegistry,
          deviceRegistry,
          simulatorRegistry,
          appServerPool,
          logPrefix:
            limit > 1 ? `[${job.test.testId}/${job.context.contextId}]` : "",
        });
      } catch (error: any) {
        const detail = error?.message ?? String(error);
        log(
          config,
          "error",
          `Context '${job.context.contextId}' crashed: ${detail}`
        );
        job.contexts[job.slot] = {
          contextId: job.context.contextId,
          platform: job.context.platform,
          browser: job.context.browser,
          ...(job.context.matrix && { matrix: job.context.matrix }),
          result: "FAIL",
          resultDescription: `Unexpected error: ${detail}`,
          steps: [],
        };
      } finally {
        noteContextDone(job.spec.specId, job.test.testId, job.contexts[job.slot]);
      }
    };
    if (limit > 1) {
      await runResourceAware(
        contextJobs,
        limit,
        resourceRegistry,
        runRoutedJob
      );
    } else {
      await runConcurrent(contextJobs, limit, runRoutedJob);
    }

    // Roll the test up (flow != verdict: this result is final and never altered
    // by routing). Phase-3 re-derives this identical value when tallying; we set
    // it here so test-level routing can read the verdict. Only `$$platform` is
    // meaningful at test scope (tests aren't sequenced relative to each other).
    const testResult = rollUpResults(testReport.contexts.filter(Boolean));
    testReport.result = testResult;
    // Spec-guard skip SUBSUMES routing: a spec whose `if` was false never ran,
    // so its tests are SKIPPED with the spec-guard reason and their onSkip
    // handlers must NOT change flow (no stopRest).
    // Only evaluate test-level routing for a reached spec.
    if (!specGuardSkip) {
      const decision = await resolveTestRouting({
        // rollUpResults returns a plain string; resolveTestRouting handles an
        // unknown status defensively (-> continue), so the narrowing cast is safe.
        status: testResult as StepRoutingStatus,
        test,
        context: buildConditionContext({ platform }),
      });

      if (decision.action === "stop") {
        if (decision.scope === "spec") {
          stopRest = true;
        }
        // scope === "test": no-op — the test already finished; continue to the
        // next test (this is the FAIL default, byte-identical to the flat path).
      } else if (decision.action === "goToTest") {
        const target = indexByTestId.get(decision.testId);
        if (target === undefined) {
          // Unknown target is a routing misconfiguration (e.g. a typo'd
          // testId). Surface a FAIL marker so it can't silently report green,
          // then stop the spec's remaining tests. (Cross-spec jumps are not
          // supported — targets resolve within this spec only.)
          log(
            config,
            "error",
            `Routing goToTest target '${decision.testId}' not found in spec '${spec.specId}'; stopping.`
          );
          // Synthetic FAIL context so Phase-3's rollUpResults(contexts) yields
          // FAIL (an empty-contexts marker would roll up to SKIPPED).
          const unknownReason = `Routing goToTest target '${decision.testId}' does not exist.`;
          specReport.tests.push({
            testId: decision.testId,
            result: "FAIL",
            resultDescription: unknownReason,
            contexts: [
              { contextId: "routing", result: "FAIL", resultDescription: unknownReason, steps: [] },
            ],
          });
          stopRest = true;
        } else {
          // JUMP: move the cursor to the target test and re-enter the loop
          // without advancing (flow != verdict — no stepExecutionFailed-style
          // state; the visited test's verdict already stands).
          i = target;
          continue;
        }
      }
      // continue (and a stop:test no-op) just advance to the next test.
    }
    i++;
  }
}

/**
 * Pick which contexts warmUpContexts should warm up: one representative per
 * unique platform::browser combination among the driver-required jobs. Applies
 * the same platform default and default-browser resolution runContext uses, so
 * the combination keys it produces match the ones runContext looks up in the
 * pool. Non-driver and browserless contexts are excluded. Mutates
 * context.platform / context.browser in place — idempotent, since runContext
 * applies the identical defaults. Pure (no I/O) so the selection + de-dup +
 * normalization logic is unit-testable without Appium.
 */
function selectWarmUpTargets(
  jobs: any[],
  runnerDetails: any
): Array<{ context: any; combo: string }> {
  const platform = runnerDetails.environment.platform;
  const seen = new Set<string>();
  const targets: Array<{ context: any; combo: string }> = [];
  for (const job of jobs) {
    const context = job.context;
    if (!context.steps) context.steps = [];
    // Default platform to the runner's, matching runContext. Without this a
    // resolved context of `{}` (no runOn — the common case) keys as
    // `undefined::<browser>`, fails the support check, and is skipped — which
    // would defeat the warm-up/install de-racing the pre-pass exists for.
    if (!context.platform) context.platform = platform;
    // Mobile contexts (android/ios targets) never warm up a desktop engine:
    // their browser runs ON the device through the per-context app Appium
    // server (phase A5), so a desktop warm-up would launch the wrong browser
    // on the wrong machine — and must not write a desktop default browser
    // onto the context (runContext's mobile branch resolves the device
    // browser itself).
    if (isMobileTargetPlatform(context.platform)) continue;
    // Size and target the warm-up by isBrowserRequired (not isDriverRequired):
    // app-only contexts run on their own per-context Appium server, so they
    // must not pull a browser into the pre-pass or get a default browser
    // written onto their context. Mirrors the browser pool sizing.
    if (!context.browser && isBrowserRequired({ test: context })) {
      context.browser = getDefaultBrowser({ runnerDetails });
    }
    if (!isBrowserRequired({ test: context })) continue;
    // No resolvable browser — runContext skips these per-context with its own
    // message; nothing to warm up.
    if (!context.browser?.name) continue;
    const combo = combinationKey(context);
    if (seen.has(combo)) continue;
    seen.add(combo);
    targets.push({ context, combo });
  }
  return targets;
}

/**
 * Serial pre-pass for concurrent runs. For each unique driver combination
 * (platform::browser) among the jobs, resolves a missing browser dependency on
 * demand and then warms up a driver once, recording the outcome. Runs before
 * the worker pool so:
 *   - on-demand installs never race (they mutate the shared app cache), and
 *   - a combination that can't start a driver is recorded once, so every
 *     parallel context sharing it is skipped instantly by runContext's warm-up
 *     gate instead of each re-paying driverStart's retry/backoff.
 * Mirrors the install + driver-start logic in runContext so the memoization
 * state (installAttempts / warmUpResults / runnerDetails.availableApps) is
 * identical to what the first same-combo context would have produced serially.
 */
async function warmUpContexts({
  jobs,
  config,
  runnerDetails,
  appiumPool,
  installAttempts,
  warmUpResults,
}: {
  jobs: any[];
  config: any;
  runnerDetails: any;
  appiumPool: { acquire(): Promise<number>; release(port: number): void };
  installAttempts: Map<string, "installed" | "failed" | "notInstallable">;
  warmUpResults: Map<string, "ok" | "failed">;
}): Promise<void> {
  const platform = runnerDetails.environment.platform;
  // Which unique combinations to warm up (with the same platform/browser
  // normalization runContext applies) is extracted into selectWarmUpTargets so
  // it can be unit-tested without spinning up Appium.
  for (const { context } of selectWarmUpTargets(jobs, runnerDetails)) {
    const combo = combinationKey(context);

    // On-demand install + re-detect (serial), mirroring runContext's gate.
    let supported = isSupportedContext({
      context,
      apps: runnerDetails.availableApps,
      platform,
    });
    if (
      !supported &&
      context.platform === platform &&
      Array.isArray(context?.steps) &&
      requiredBrowserAssets(context.browser?.name).length > 0
    ) {
      // Extracted install + first-attempt re-detect (shared with the warm
      // phase's browser-install task) — the memo state it leaves is exactly
      // what this loop produced inline before.
      await warmBrowserInstall({
        browserName: context.browser?.name,
        config,
        runnerDetails,
        installAttempts,
      });
      supported = isSupportedContext({
        context,
        apps: runnerDetails.availableApps,
        platform,
      });
    }
    // Unsupported combinations are left unmarked; runContext skips each with the
    // appropriate per-context reason (install-but-undetected vs unsupported).
    if (!supported) continue;

    // Warm-up probe: start a driver once to prove the combination works.
    // driverStart's own transient retry absorbs concurrent-launch flakiness;
    // a headless fallback (on a throwaway caps object, so the real contexts
    // keep their configured headedness) matches runContext so a headed-only
    // failure on a headless-capable box doesn't poison the combination.
    const port = await appiumPool.acquire();
    let warmDriver: any;
    try {
      const options = {
        width: context.browser?.window?.width || 1200,
        height: context.browser?.window?.height || 800,
        headless: context.browser?.headless !== false,
      };
      try {
        warmDriver = await driverStart(
          getDriverCapabilities({
            runnerDetails,
            name: context.browser.name,
            options,
          }),
          port,
          4,
          { cacheDir: config?.cacheDir }
        );
      } catch {
        log(
          config,
          "warning",
          `Warm-up for ${combo} failed headed; retrying headless.`
        );
        warmDriver = await driverStart(
          getDriverCapabilities({
            runnerDetails,
            name: context.browser.name,
            options: { ...options, headless: true },
          }),
          port,
          4,
          { cacheDir: config?.cacheDir }
        );
      }
      warmUpResults.set(combo, "ok");
      log(config, "debug", `Warm-up succeeded for ${combo}.`);
    } catch (error: any) {
      warmUpResults.set(combo, "failed");
      log(
        config,
        "warning",
        `Warm-up failed for ${combo}; contexts using it will be skipped: ${error?.message ?? String(error)}`
      );
    } finally {
      if (warmDriver) {
        try {
          await warmDriver.deleteSession();
        } catch {
          // best-effort teardown of the warm-up session
        }
      }
      appiumPool.release(port);
    }
  }
}

/**
 * On-demand browser install + first-attempt re-detect — the install half of
 * warmUpContexts, extracted so the warm phase's browser-install task and the
 * session-probe loop share ONE implementation of the mirror contract: the
 * `installAttempts` / `runnerDetails.availableApps` state left behind is
 * exactly what the first same-browser consuming context would have produced
 * serially (no more, no less), so every later gate collapses to a cache hit.
 * Deps are injected for hermetic tests; production callers use the defaults.
 */
async function warmBrowserInstall({
  browserName,
  config,
  runnerDetails,
  installAttempts,
  deps = {},
}: {
  browserName: string | undefined;
  config: any;
  runnerDetails: any;
  installAttempts: Map<string, "installed" | "failed" | "notInstallable">;
  deps?: {
    ensureBrowser?: (asset: any, options: any) => Promise<any>;
    clearAppCache?: (config: any) => void;
    getAvailableApps?: (args: { config: any }) => Promise<any[]>;
  };
}): Promise<{ outcome: WarmOutcome; note?: string }> {
  // Already-detected engines need no install — and, mirroring the serial
  // path (which only reaches the install when the support gate failed),
  // no memo entry either.
  const appName = normalizeBrowserName(browserName);
  if (
    runnerDetails.availableApps?.find((app: any) => app.name === appName)
  ) {
    return {
      outcome: "skipped",
      note: `'${browserName}' is already available`,
    };
  }
  const firstAttempt = !installAttempts.has(
    (browserName ?? "<none>").toLowerCase()
  );
  const outcome = await ensureContextBrowserInstalled({
    browserName,
    config,
    installAttempts,
    deps: {
      ensureBrowser:
        deps.ensureBrowser ??
        ((asset, options) => ensureBrowserInstalled(asset, options)),
      log,
    },
    // Repair a present-but-broken driver, not just install-if-missing.
    repair: true,
  });
  // Re-detect only after a FIRST install attempt (installed or failed):
  // the app cache is stale either way, and later gates must read the
  // refreshed list or they'd misread the memo as installed-but-undetected.
  if (firstAttempt && (outcome === "installed" || outcome === "failed")) {
    (deps.clearAppCache ?? clearAppCache)(config);
    runnerDetails.availableApps = await (deps.getAvailableApps ??
      getAvailableApps)({ config });
  }
  if (outcome === "installed") return { outcome: "warmed" };
  if (outcome === "failed") {
    return { outcome: "failed", note: `couldn't install '${browserName}'` };
  }
  return {
    outcome: "skipped",
    note: `'${browserName}' has no installable assets`,
  };
}

// Resolves the UiAutomator2 driver's helper APKs (and its version) from
// wherever the driver is installed, for baking into clean snapshots (ADR
// 01108). Lazy: the warm-phase boot can start before the driver install ends.
function uia2HelpersResolver(config: any) {
  return () => {
    const entry = resolveHeavyDepPath("appium-uiautomator2-driver", {
      cacheDir: config?.cacheDir,
    });
    const home = entry ? appiumHomeForDriverPath(entry) : null;
    return home
      ? findUia2Helpers(path.join(home, "node_modules", "appium-uiautomator2-driver"))
      : null;
  };
}

/**
 * Light per-run Android environment probe for warm tasks: SDK + emulator
 * binary + acceleration (or a running emulator). Null means "not ready" —
 * the warm task reports skipped and the consuming context performs the full
 * androidContextPreflight (including the loud lazy toolchain install, which
 * warm deliberately never triggers — that decision and its warning belong on
 * the context report).
 */
/* c8 ignore start — real SDK/emulator probes; exercised on the CI emulator
   legs and dev boxes. Unit coverage targets the pure planner/executor. */
async function resolveAndroidWarmEnv(
  config: any
): Promise<{ sdkRoot: string; deviceDeps: any } | null> {
  try {
    const abi = hostAbi();
    const sdk = detectAndroidSdk({ cacheDir: config?.cacheDir });
    if (!sdk?.emulator) return null;
    const deviceDeps = buildAcquireDeviceDeps(
      sdk,
      abi,
      (m: string) => log(config, "debug", m),
      uia2HelpersResolver(config)
    );
    const running = await deviceDeps.listRunning();
    const capable =
      running.length > 0 || (await checkEmulatorAcceleration(sdk.emulator));
    if (!capable) return null;
    return { sdkRoot: sdk.sdkRoot, deviceDeps };
  } catch {
    return null;
  }
}
/* c8 ignore stop */

/**
 * Async twin of probeIosToolchain for the warm executor: the sync probe's
 * spawnSync (up to 120s on a cold CoreSimulator service) would block the
 * event loop and stall every "concurrent" warm task. Pre-run both probe
 * commands with async spawns (in parallel), then hand the collected results
 * to the real probe via its injected runner — the decision logic and every
 * skip message stay in ONE place.
 */
/* c8 ignore start — real xcode-select/xcrun spawns; the decision logic is
   probeIosToolchain's and is unit-tested there. */
async function probeIosToolchainWarm(): Promise<
  ReturnType<typeof probeIosToolchain>
> {
  if (process.platform !== "darwin") return probeIosToolchain();
  const runAsync = (
    command: string,
    args: string[],
    timeout: number
  ): Promise<{ status: number | null; stdout: string; stderr: string }> =>
    new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      try {
        const child = spawn(command, args, { windowsHide: true, timeout });
        child.stdout?.on("data", (d: any) => (stdout += String(d)));
        child.stderr?.on("data", (d: any) => (stderr += String(d)));
        child.on("error", () => resolve({ status: null, stdout, stderr }));
        child.on("close", (status: number | null) =>
          resolve({ status, stdout, stderr })
        );
      } catch {
        resolve({ status: null, stdout, stderr });
      }
    });
  const [xcodeSelect, simctl] = await Promise.all([
    runAsync("xcode-select", ["-p"], 15000),
    // Same generous ceiling as the sync probe's xcrun spawn: the first cold
    // simctl call launches CoreSimulatorService.
    runAsync("xcrun", ["simctl", "list", "devices", "available"], 120000),
  ]);
  return probeIosToolchain({
    run: (command: string) => (command === "xcrun" ? simctl : xcodeSelect),
  });
}
/* c8 ignore stop */

/**
 * Bind the effectful per-kind warm task bodies to the run's state. Every
 * body upholds the warm contract: best-effort (a throw is caught by the
 * executor and recorded as failed), and memo effects identical to what the
 * first consuming context would have produced serially. Device boots resolve
 * at boot initiation (raceBootInitiation); the chromedriver prefetch is the
 * one task that awaits device readiness (it needs a live session).
 */
/* c8 ignore start — thin dispatch over injected/imported effects; the pure
   pieces (planner, executor, raceBootInitiation, warmBrowserInstall) carry
   the unit coverage, and the wiring is exercised end-to-end by the fixture
   matrix + core-core.test.js. */
function buildWarmTaskRunner({
  config,
  runnerDetails,
  sizingJobs,
  appiumPool,
  installAttempts,
  warmUpResults,
  deviceRegistry,
  simulatorRegistry,
  resourceRegistry,
}: {
  config: any;
  runnerDetails: any;
  sizingJobs: any[];
  appiumPool?: { acquire(): Promise<number>; release(port: number): void };
  installAttempts: Map<string, "installed" | "failed" | "notInstallable">;
  warmUpResults: Map<string, "ok" | "failed">;
  deviceRegistry: DeviceRegistry;
  simulatorRegistry: SimulatorRegistry;
  resourceRegistry: ReturnType<typeof createResourceRegistry>;
}): (task: WarmTask) => Promise<{ outcome: WarmOutcome; note?: string }> {
  // One Android env probe per run, shared by device boots and the
  // chromedriver prefetch.
  let androidEnv:
    | Promise<{ sdkRoot: string; deviceDeps: any } | null>
    | undefined;
  const getAndroidEnv = () => (androidEnv ??= resolveAndroidWarmEnv(config));
  // One iOS toolchain probe per run, async so the (potentially slow) xcrun
  // spawn never blocks the executor's event loop; device boots and the
  // driver install share the single result.
  let iosToolchain: Promise<ReturnType<typeof probeIosToolchain>> | undefined;
  const getIosToolchain = () => (iosToolchain ??= probeIosToolchainWarm());
  // Manual leases on the run's resource registry, for work that must
  // serialize on a named mutex but can't express its hold window as a task
  // tag (runResourceAware releases tags at task RESOLUTION, and warm tasks
  // deliberately resolve before their background work finishes). The
  // returned release is idempotent.
  const acquireLease = async (names: string[]): Promise<() => void> => {
    while (!resourceRegistry.tryAcquire(names)) {
      await resourceRegistry.waitForFree();
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      resourceRegistry.release(names);
    };
  };
  const withRuntimeInstallLock = async <T>(fn: () => Promise<T>): Promise<T> => {
    const release = await acquireLease([RUNTIME_INSTALL_RESOURCE]);
    try {
      return await fn();
    } finally {
      release();
    }
  };
  // One android app preflight (driver install + Appium co-homing) per run,
  // always performed under the install lease.
  let androidPreflight:
    | ReturnType<typeof appSurfacePreflight>
    | undefined;
  const getAndroidPreflight = () =>
    (androidPreflight ??= withRuntimeInstallLock(() =>
      appSurfacePreflight({ config, platform: "android" })
    ));

  return async (task: WarmTask) => {
    switch (task.kind) {
      case "browser-install":
        return warmBrowserInstall({
          browserName: task.payload.browserName,
          config,
          runnerDetails,
          installAttempts,
        });

      case "driver-install": {
        // Mirror the per-context preflights' host-capability gates BEFORE
        // installing: they probe the environment first and skip without
        // installing on hosts that can never run the platform, and warm
        // must not install what those gates would refuse.
        if (task.payload.platform === "android") {
          const env = await getAndroidEnv();
          if (!env) {
            return {
              outcome: "skipped",
              note: "Android toolchain not ready; the driver install stays with the consuming context",
            };
          }
        }
        if (task.payload.platform === "ios") {
          const toolchain = await getIosToolchain();
          if (!toolchain.ok) {
            return { outcome: "skipped", note: toolchain.reason };
          }
        }
        // Same lazy-loaded install path appSurfacePreflight uses; it skips
        // packages already resolvable, so the later per-context preflight
        // finds the driver present and pays only Appium co-homing.
        const { ensureRuntimeInstalled } = await import(
          "../runtime/loader.js"
        );
        await ensureRuntimeInstalled([task.payload.driverPackage], {
          ctx: { cacheDir: config?.cacheDir },
          deps: { logger: (m: string) => log(config, "debug", m) },
        });
        return { outcome: "warmed" };
      }

      case "device-boot": {
        const desc = task.payload.desc;
        const onError = (error: unknown) =>
          log(
            config,
            "warning",
            `Warm boot of '${task.name}' failed (a consuming context will retry): ${
              (error as any)?.message ?? String(error)
            }`
          );
        if (task.payload.platform === "android") {
          const env = await getAndroidEnv();
          if (!env) {
            return {
              outcome: "skipped",
              note: "Android toolchain not ready; device setup stays with the consuming context",
            };
          }
          // Hold the run's "android-emulator" mutex from before initiation
          // until the boot settles — in the BACKGROUND, past this task's
          // resolution — so warm's boot and any Phase-2 job's boot (which
          // tag the same name) can never run two emulators at once: on a
          // small CI runner concurrent boots starve each other and the
          // sessions that follow. Released via the acquire promise's settle
          // chain (both branches handled — no unhandled rejection), not a
          // finally, precisely because the task resolves first.
          const releaseEmulatorLease = await acquireLease([
            "android-emulator",
          ]);
          return raceBootInitiation({
            onError,
            startAcquire: (signalInitiated) => {
              const acquiring = acquireDevice({
                desc,
                registry: deviceRegistry,
                sdkRoot: env.sdkRoot,
                deps: wrapInitiationEffects(
                  env.deviceDeps,
                  ["createAvd", "boot"],
                  signalInitiated
                ),
              });
              acquiring.then(
                () => releaseEmulatorLease(),
                () => releaseEmulatorLease()
              );
              return acquiring;
            },
          });
        }
        const toolchain = await getIosToolchain();
        if (!toolchain.ok) {
          return { outcome: "skipped", note: toolchain.reason };
        }
        const simDeps = buildAcquireSimulatorDeps((m: string) =>
          log(config, "debug", m)
        );
        return raceBootInitiation({
          onError,
          startAcquire: (signalInitiated) =>
            acquireSimulator({
              desc,
              registry: simulatorRegistry,
              deps: wrapInitiationEffects(
                simDeps,
                ["create", "boot"],
                signalInitiated
              ),
            }),
        });
      }

      case "wda-check": {
        const hit = locateManagedWda({ ctx: { cacheDir: config?.cacheDir } });
        if (hit) {
          return {
            outcome: "warmed",
            note: `prebuilt WebDriverAgent available (${hit.key})`,
          };
        }
        return {
          outcome: "skipped",
          note: "no prebuilt WebDriverAgent for the current toolchain — `doc-detective install ios` prebuilds it",
        };
      }

      case "session-probe": {
        if (!appiumPool) {
          return { outcome: "skipped", note: "no browser Appium pool" };
        }
        await warmUpContexts({
          jobs: sizingJobs,
          config,
          runnerDetails,
          appiumPool,
          installAttempts,
          warmUpResults,
        });
        const ok = [...warmUpResults.values()].filter(
          (v) => v === "ok"
        ).length;
        const failed = warmUpResults.size - ok;
        // Failed combinations are a warm-level note, not a task failure:
        // they already have per-context recorded-skip semantics downstream.
        return {
          outcome: "warmed",
          note: `${ok} combination${ok === 1 ? "" : "s"} ok${
            failed ? `, ${failed} failed` : ""
          }`,
        };
      }

      case "chromedriver-prefetch":
        return prefetchMobileChromedriver({
          config,
          desc: task.payload.desc,
          deviceRegistry,
          getAndroidEnv,
          deps: {
            // The cache-mutating half (driver install + Appium co-homing)
            // runs once per run under the manual runtime-install lease, so
            // the prefetch task itself only holds its device tag while it
            // awaits readiness and runs the throwaway session.
            appSurfacePreflight: () => getAndroidPreflight(),
            acquireEmulatorLease: () => acquireLease(["android-emulator"]),
          },
        });
    }
  };
}
/* c8 ignore stop */

/**
 * Pre-pay the on-device chromedriver download for android mobile-web: the
 * UiAutomator2 server only fetches a chromedriver matching the device's
 * Chrome at SESSION creation, so this task awaits the device (the one warm
 * task that blocks on readiness), opens a disposable mobile-web session on a
 * dedicated short-lived Appium server with the scoped autodownload feature —
 * the exact shape runContext's mobile-web branch uses — and tears both down.
 * The downloaded chromedriver lands in the shared cache, so the first real
 * session skips the download. Because the warm phase is awaited before
 * Phase 2 dispatch, this throwaway session can never overlap the first real
 * session on the same device. A throw is the executor's problem (recorded
 * as failed, run proceeds). Effects are injected for hermetic tests.
 */
async function prefetchMobileChromedriver({
  config,
  desc,
  deviceRegistry,
  getAndroidEnv,
  deps = {},
}: {
  config: any;
  desc: any;
  deviceRegistry: DeviceRegistry;
  getAndroidEnv: () => Promise<{ sdkRoot: string; deviceDeps: any } | null>;
  deps?: {
    appSurfacePreflight?: typeof appSurfacePreflight;
    acquireDevice?: typeof acquireDevice;
    startAppiumServer?: typeof startAppiumServer;
    driverStart?: typeof driverStart;
    killTree?: typeof killTree;
    // Serializes any boot this task's acquire performs with every other
    // emulator boot in the run (warm's and Phase 2's).
    acquireEmulatorLease?: () => Promise<() => void>;
  };
}): Promise<{ outcome: WarmOutcome; note?: string }> {
  const preflight = deps.appSurfacePreflight ?? appSurfacePreflight;
  const acquire = deps.acquireDevice ?? acquireDevice;
  const startServer = deps.startAppiumServer ?? startAppiumServer;
  const startDriver = deps.driverStart ?? driverStart;
  const kill = deps.killTree ?? killTree;

  const env = await getAndroidEnv();
  if (!env) {
    return {
      outcome: "skipped",
      note: "Android toolchain not ready; the first mobile-web session downloads chromedriver as needed",
    };
  }
  // Driver install + Appium co-homing, idempotent: usually a no-op after
  // the driver-install task (the shared runtime-install exclusivity tag
  // keeps the two from ever mutating the cache concurrently), and android
  // has no platform probes, so this is exactly the install half.
  const pre = await preflight({ config, platform: "android" });
  if (!pre.ok) return { outcome: "skipped", note: pre.reason };
  // Await the device. If the device-boot task already initiated this boot,
  // this acquire converges on the same registry entry and awaits its
  // in-flight `ready`; otherwise it performs the full acquire itself —
  // under the shared emulator lease, so a boot this task performs never
  // overlaps another emulator boot in the run.
  const releaseLease = deps.acquireEmulatorLease
    ? await deps.acquireEmulatorLease()
    : undefined;
  let acquired;
  try {
    acquired = await acquire({
      desc,
      registry: deviceRegistry,
      sdkRoot: env.sdkRoot,
      deps: env.deviceDeps,
    });
  } finally {
    releaseLease?.();
  }
  if ("skip" in acquired) return { outcome: "skipped", note: acquired.skip };

  let server: any;
  let driver: any;
  try {
    server = await startServer(
      pre.appiumEntry,
      config,
      undefined,
      {
        APPIUM_HOME: pre.appiumHome,
        ANDROID_HOME: env.sdkRoot,
        ANDROID_SDK_ROOT: env.sdkRoot,
      },
      [
        ...CHROMEDRIVER_AUTODOWNLOAD_ARGS,
        // Load only UiAutomator2 (ADR 01117).
        ...useDriversArgs(pre.appiumHome, [
          APP_DRIVER_PLATFORMS.android.driverPackage,
        ]),
      ]
    );
    driver = await startDriver(
      buildMobileBrowserCapabilities({
        platform: "android",
        udid: acquired.entry.udid,
        cacheDir: getCacheDir({ cacheDir: config?.cacheDir }),
      }),
      server.port,
      2,
      { cacheDir: config?.cacheDir }
    );
    return {
      outcome: "warmed",
      note: `chromedriver ready for device '${acquired.entry.name}'`,
    };
  } finally {
    if (driver) {
      try {
        await driver.deleteSession();
      } catch {
        // best-effort teardown of the throwaway session
      }
    }
    if (server) {
      await kill(server.process?.pid);
    }
  }
}

/**
 * Pure predicate: does this spec carry TEST-level routing? True iff ANY of its
 * tests has a non-empty `onPass`/`onFail`/`onWarning`/`onSkip` array. This is
 * the switch between the runner's two execution paths:
 *   - false (every spec today) -> the unchanged flat concurrent job pool; the
 *     report is byte-identical to the pre-routing runner.
 *   - true -> the sequential `runRoutedSpec` sequencer, which evaluates
 *     test-level routing between tests.
 *
 * Step-level handlers (a step's own on*) and a guard `if` do NOT count — those
 * are orthogonal features handled inside `runContext` and the guard preflight.
 * An empty handler array (`onFail: []`) is "no routing" and stays on the flat
 * path. Defensive against a missing/empty `tests` array.
 */
function specIsRouted(spec: any): boolean {
  if (!spec || !Array.isArray(spec.tests)) return false;
  const keys = ["onPass", "onFail", "onWarning", "onSkip"] as const;
  return spec.tests.some((test: any) =>
    keys.some((key) => Array.isArray(test?.[key]) && test[key].length > 0)
  );
}

/**
 * Per-test preflight shared by both paths: evaluates the test-level guard `if`
 * (only when not already spec-guard-skipped), scans for a recording-name
 * conflict, and builds the `usedContextIds` set for deterministic contextId
 * derivation. A faithful extraction of the original inline per-test block, so
 * the non-routed path stays byte-identical (same warnings, same precedence).
 */
async function prepareTestPreflight({
  config,
  spec,
  test,
  specGuardSkip,
  platform,
  deferEnvGuard = false,
}: {
  config: any;
  spec: any;
  test: any;
  specGuardSkip: boolean;
  platform: string | undefined;
  deferEnvGuard?: boolean;
}): Promise<{
  testGuardSkip: boolean;
  deferredGuard: boolean;
  recordingNameConflict: string | null;
  usedContextIds: Set<string>;
}> {
  // Test-level guard `if`: evaluated once against the host platform, same
  // semantics as the spec-level guard (only `$$platform`/meta meaningful; fails
  // CLOSED). When false, every context of this test is recorded SKIPPED and no
  // job is enqueued. Skipped entirely when the spec guard already skips this
  // spec (a spec-guard skip subsumes all its tests). Fully gated on `test.if`
  // presence: a test with no `if` is byte-identical (no evaluation,
  // `testGuardSkip` stays false).
  let testGuardSkip = false;
  let deferredGuard = false;
  if (!specGuardSkip && test.if) {
    if (guardReferencesSteps(test.if)) {
      log(
        config,
        "warning",
        `Test '${test.testId}': 'if' references '$$steps.*', which is not available at test scope — the guard will always fail closed (the test is always skipped). Use '$$steps.*' only in step-level 'if'.`
      );
    }
    // A guard that reads `$VAR` waits for the test to start (the flat pool's
    // runJob), so it sees variables earlier phases set (ADR 01264).
    if (deferEnvGuard && guardReferencesEnv(test.if)) {
      deferredGuard = true;
    } else {
      const guardPassed = await evaluateGuard(
        test.if,
        buildConditionContext({ platform })
      );
      testGuardSkip = !guardPassed;
    }
  }
  // Preflight: a `record` step that reuses a recording `name` while one is still
  // active makes a later `stopRecord: "<name>"` ambiguous. Catch it statically
  // and skip the whole test (across all its contexts) with a warning, rather
  // than failing mid-run. Scan every context's authored steps (runOn overrides
  // can differ) and skip if any conflicts. Skip the scan when a guard already
  // skips this test/spec — the test won't run, and the guard skip takes
  // precedence over the conflict skip (so we also suppress the conflict warning
  // for a guarded-out test).
  let recordingNameConflict: string | null = null;
  if (!specGuardSkip && !testGuardSkip) {
    for (const c of test.contexts) {
      const conflict = detectRecordingNameConflict(c?.steps);
      if (conflict) {
        recordingNameConflict = conflict;
        break;
      }
    }
  }
  if (recordingNameConflict) {
    log(
      config,
      "warning",
      `Skipped: test \`${test.testId}\` reuses recording name \`${recordingNameConflict}\` while a recording with that name is still active. Names must be unique among recordings that overlap in time.`
    );
  }
  // Track contextIds within this test so the deterministic fallback can suffix
  // collisions, mirroring resolveTests' deriveContextId.
  const usedContextIds = new Set<string>(
    test.contexts.map((c: any) => c.contextId).filter(Boolean)
  );
  return { testGuardSkip, deferredGuard, recordingNameConflict, usedContextIds };
}

/**
 * The outcome of preparing one context slot: either a SKIPPED contextReport the
 * caller writes into `testReport.contexts[slot]` (no job runs), or a runnable
 * job descriptor the caller either pushes to the flat pool (non-routed) or runs
 * in the sequencer (routed).
 */
type ContextSlotResult =
  | { kind: "skipped"; contextReport: any }
  | { kind: "job"; job: any };

/**
 * Per-context preflight shared by BOTH execution paths (flat pool + routed
 * sequencer). It is a faithful extraction of the original per-context body in
 * runSpecs' Phase-1 loop, so the non-routed path stays byte-identical:
 *   1. Derive a stable `contextId` when unset (deterministic collision suffix).
 *   2. Apply the three skip precedences (spec guard > test guard >
 *      recording-name conflict), returning a SKIPPED contextReport with the
 *      exact same wording as before.
 *   3. Otherwise give a context that names no browser the default browser,
 *      run headless Firefox headed when autoRecord can record it, inject the
 *      synthetic autoRecord step (idempotent), then return a runnable job
 *      descriptor.
 *
 * Mutates `context` in place (contextId, steps, browser) exactly as the original
 * inline code did — idempotent, so the routed sequencer can call it per visit.
 * `onAutoRecord` is invoked when a synthetic autoRecord step is injected (the
 * caller uses it — via `markAutoRecord` — to set the run-level
 * `autoRecordFlag.injected` used for ffmpeg-overlap sizing).
 */
function prepareContextSlot({
  config,
  spec,
  test,
  context,
  slot,
  usedContextIds,
  specGuardSkip,
  testGuardSkip,
  recordingNameConflict,
  runnerDetails,
  contexts,
  onAutoRecord,
  onForcedHeaded,
  recordingPreflight,
}: {
  config: any;
  spec: any;
  test: any;
  context: any;
  slot: number;
  usedContextIds: Set<string>;
  specGuardSkip: boolean;
  testGuardSkip: boolean;
  recordingNameConflict: string | null;
  runnerDetails: any;
  contexts: any[];
  onAutoRecord: () => void;
  // Called when autoRecord runs a headless Firefox context headed (DA1a).
  onForcedHeaded?: () => void;
  // The run's recording preflight, by engine (ADR 01177).
  recordingPreflight?: Record<string, RecordingPreflightResult>;
}): ContextSlotResult {
  // Derive a stable contextId from platform/browser when unset (the resolver
  // normally assigns one) so the same context keeps the same ID across runs for
  // comparison — `default` when neither is known, with an ordinal suffix on
  // collision. No randomness, so two otherwise-identical runs produce identical
  // reports. Normalized onto the context so runContext's metaValues keys and the
  // report all read the same value.
  if (!context.contextId) {
    const base =
      [context.platform, context.browser?.name].filter(Boolean).join("-") ||
      "default";
    let id = base;
    let suffix = 2;
    while (usedContextIds.has(id)) {
      id = `${base}-${suffix++}`;
    }
    usedContextIds.add(id);
    context.contextId = id;
  }
  // Spec-level guard skip: record a SKIPPED context and don't enqueue a job.
  // Highest precedence — a false spec guard subsumes test guards and the
  // recording-name preflight (no test in the spec runs).
  if (specGuardSkip) {
    return {
      kind: "skipped",
      contextReport: {
        contextId: context.contextId,
        platform: context.platform,
        browser: context.browser,
        ...(context.matrix && { matrix: context.matrix }),
        result: "SKIPPED",
        resultDescription: "Skipped: spec guard `if` condition not met.",
        steps: [],
      },
    };
  }
  // Test-level guard skip: record a SKIPPED context and don't enqueue a job.
  // Takes precedence over the recording-name preflight (the test is skipped
  // wholesale regardless of its step contents).
  if (testGuardSkip) {
    return {
      kind: "skipped",
      contextReport: {
        contextId: context.contextId,
        platform: context.platform,
        browser: context.browser,
        ...(context.matrix && { matrix: context.matrix }),
        result: "SKIPPED",
        resultDescription: "Skipped: test guard `if` condition not met.",
        steps: [],
      },
    };
  }
  // Preflight conflict: record a SKIPPED context and don't enqueue a job.
  if (recordingNameConflict) {
    return {
      kind: "skipped",
      contextReport: {
        contextId: context.contextId,
        platform: context.platform,
        browser: context.browser,
        ...(context.matrix && { matrix: context.matrix }),
        result: "SKIPPED",
        resultDescription: `Skipped: recording name \`${recordingNameConflict}\` is reused while a recording with that name is still active. Names must be unique among recordings that overlap in time.`,
        steps: [],
      },
    };
  }
  // The run's recording preflight travels with the context, so startRecording
  // can SKIP a recording whose engine failed it (ADR 01177, DA4), and so the
  // routed sequencer's re-preparation sees the same result.
  if (recordingPreflight && Object.keys(recordingPreflight).length > 0) {
    context.__recordingPreflight = recordingPreflight;
  }
  recordingPreflight = context.__recordingPreflight;
  // A context that names no browser gets the default one here, before the
  // concurrency calc, so a record step's engine resolves to what will run:
  // headless Chrome records its tab with no display (ADR 01176). runContext
  // applies the same default.
  const browser = contextBrowser(context, runnerDetails);
  if (browser) context.browser = browser;
  // autoRecord (on unless `false`): prepend a synthetic full-context recording
  // step (even when the author also has explicit record steps — overlapping
  // is intended). Done before the concurrency calc so a synthetic ffmpeg
  // recording is counted by jobIsFfmpegRecording.
  if (resolveAutoRecord({ config, spec, test }) !== false) {
    // DA1a: headless Firefox draws nothing ffmpeg can capture, so run it
    // headed — on Linux, on the context's Xvfb display — when the preflight
    // says the host can capture. Before the browser launches; `browser` is in
    // RUN_CONTEXT_MUTATED_KEYS, so a retry re-resolves it.
    if (
      context.browser?.name === "firefox" &&
      context.browser.headless !== false &&
      recordingPreflight?.ffmpeg?.ok === true &&
      runsOnHost(context, runnerDetails) &&
      isDriverRequired({ test: context })
    ) {
      context.browser = { ...context.browser, headless: false };
      onForcedHeaded?.();
    }
    const autoStep = buildAutoRecordStep({
      config,
      spec,
      test,
      context,
      preflight: recordingPreflight,
    });
    if (autoStep) {
      // Idempotent: strip any prior synthetic step before prepending, so a
      // resolved context that's reused (e.g. runSpecs invoked twice) can't
      // accumulate duplicate autoRecord captures targeting the same file.
      const authored = Array.isArray(context.steps)
        ? context.steps.filter((s: any) => !s?.__autoRecord)
        : [];
      context.steps = [autoStep, ...authored];
      // Only an explicit `autoRecord: true` opts the run into overlapping
      // ffmpeg captures; a defaulted one keeps the safe serial display.
      if (!autoStep.__autoRecordDefaulted) onAutoRecord();
    }
  }
  return { kind: "job", job: { spec, test, context, contexts, slot } };
}

// Effective autoScreenshot setting for a test: the test level wins over the
// spec level, which wins over the global config. Levels left unset defer
// down the chain. Unset everywhere returns undefined, which callers treat as
// on (ADR 01177); only `false` turns it off.
function resolveAutoScreenshot({
  config,
  spec,
  test,
}: {
  config: any;
  spec: any;
  test: any;
}): boolean | undefined {
  return test?.autoScreenshot ?? spec?.autoScreenshot ?? config?.autoScreenshot;
}

/**
 * Resolve the `onSkip` routing decision for a REACHED-but-skipped step
 * (unsafe-blocked or guard-`if`-false). Default onSkip is continue, so an
 * unrouted step resolves to `{ action: "continue" }` — keeping today's behavior.
 * The selector context has no own `$$outputs.*` (the step didn't run) but can
 * read prior steps via `$$steps.<id>.outputs.*`.
 *
 * `stop` and `goToStep` are the meaningful decisions for a skipped step; the
 * caller applies them. `continue` is the no-op default, and `retry` is
 * meaningless for a step that never ran (there is nothing to re-run) — both
 * leave execution flowing. (A step whose action returned SKIPPED — e.g.
 * `wait: false` — goes through the normal retry loop, where its onSkip `retry`
 * re-runs it.) `skipRetry` is passed so a `retry` entry is
 * treated as a non-match and a later `goToStep`/`stop` entry can apply.
 */
async function resolveStepSkipRouting(
  step: any,
  platform: string | undefined,
  stepOutputsById: Record<string, any>
): Promise<RoutingDecision> {
  return await resolveStepRouting({
    status: "SKIPPED",
    step,
    context: buildConditionContext({ platform, steps: stepOutputsById }),
    skipRetry: true,
  });
}

// Effective autoRecord setting for a test: same precedence as autoScreenshot
// (test > spec > config; unset levels defer down the chain). undefined means
// unset, which records what the host can (ADR 01177); `true` is strict.
function resolveAutoRecord({
  config,
  spec,
  test,
}: {
  config: any;
  spec: any;
  test: any;
}): boolean | undefined {
  return test?.autoRecord ?? spec?.autoRecord ?? config?.autoRecord;
}

// The engine autoRecord's synthetic step uses in a context (ADR 01177, DA2),
// or null when the context gets none: "device" on Android and iOS, the
// browser engine for headless Chrome (whose tab it captures), and ffmpeg for
// everything else on a desktop. Headless Chrome with an authored `record`
// gets none — the browser engine allows one recording per context, and the
// author's wins. So does a macOS context with an authored screen recording:
// only the first of two screen captures there gets frames, and the automatic
// one starts first (ADR 01253). `context.browser` is already the default
// browser when the context names none (prepareContextSlot).
function autoRecordEngine(context: any): "device" | "browser" | "ffmpeg" | null {
  if (isMobileTargetPlatform(context?.platform)) return "device";
  const browser = context?.browser;
  const authored = (Array.isArray(context?.steps) ? context.steps : []).filter(
    (s: any) => !s?.__autoRecord
  );
  if (browser?.name === "chrome" && browser.headless !== false) {
    return authored.some((s: any) => s?.record !== undefined && s.record !== false)
      ? null
      : "browser";
  }
  const onMac = context?.platform
    ? context.platform === "mac"
    : process.platform === "darwin";
  return onMac && isFfmpegRecordingForScheduling({ context: { ...context, steps: authored } })
    ? null
    : "ffmpeg";
}

// Build the synthetic full-context recording step for an autoRecord run, or
// null when the context shouldn't be recorded: no driver-required authored
// steps, no engine (autoRecordEngine), or — when autoRecord is unset — a
// failed preflight for that engine (ADR 01177). A deterministic path under the
// run's artifact folder follows the REST resource tree
// (specs/<specId>/tests/<testId>/contexts/<contextId>/recordings/<contextId>.mp4)
// so the same context lands on the same relative path every run for comparison.
// The `__autoRecord` marker tags the started handle as synthetic so an
// untargeted user `stopRecord` won't end it (only end-of-context cleanup does).
// `__autoRecordDefaulted` marks a step autoRecord added while unset, so
// startRecording turns its start failure into SKIPPED.
function buildAutoRecordStep({
  config,
  spec,
  test,
  context,
  preflight,
}: {
  config: any;
  spec: any;
  test: any;
  context: any;
  preflight?: Record<string, RecordingPreflightResult>;
}): any | null {
  if (!isDriverRequired({ test: context })) return null;
  const engine = autoRecordEngine(context);
  if (!engine) return null;
  const defaulted = resolveAutoRecord({ config, spec, test }) === undefined;
  const key = preflightKey(engine, context?.platform);
  if (defaulted && key && preflight?.[key]?.ok === false) return null;
  // Compute the path only — runSpecs reserves the run folder up front when
  // runArchivesArtifacts is true (autoRecord counts), so creating it here would
  // be redundant. (startRecording also mkdirs the recording's target dir up
  // front, so an enabled autoRecord run reserves the folder regardless — same as
  // autoScreenshot.)
  const runDir = getRunOutputDir(config, { create: false });
  const contextSegment = capPathSegment(
    sanitizeFilesystemName(String(context.contextId ?? ""), "context")
  );
  const recordPath = path.join(
    runDir,
    "specs",
    capPathSegment(sanitizeFilesystemName(String(spec.specId ?? ""), "spec")),
    "tests",
    capPathSegment(sanitizeFilesystemName(String(test.testId ?? ""), "test")),
    "contexts",
    contextSegment,
    "recordings",
    `${contextSegment}.mp4`
  );
  return {
    // Mobile-target contexts record the device screen through the app driver
    // (the internal device plan, resolved from the platform) — pinning ffmpeg
    // there would host-capture the emulator window, or nothing when headless.
    record: {
      path: recordPath,
      overwrite: "true",
      ...(engine === "device" ? {} : { engine }),
    },
    description: "Automatic full-context recording",
    stepId: `${sanitizeFilesystemName(String(test.testId ?? ""), "test")}~autorecord`,
    // Internal marker — the runStep record dispatch flags the started handle as
    // synthetic so it survives untargeted stopRecord and is swept by cleanup.
    __autoRecord: true,
    ...(defaulted ? { __autoRecordDefaulted: true } : {}),
  };
}

// Whether a desktop context runs on this host: it names no platform, or the
// host's. Mobile contexts run against a device from any host, and other
// desktop platforms are SKIPPED by runContext. With no known host platform it
// says yes, so the preflight may check an engine a SKIPPED context needed.
function runsOnHost(context: any, runnerDetails: any): boolean {
  const host = runnerDetails?.environment?.platform;
  return (
    !context?.platform ||
    !host ||
    context.platform === host ||
    Boolean(isMobileTargetPlatform(context.platform))
  );
}

// The info line for headless Firefox contexts autoRecord runs headed (DA1a).
function forcedHeadedMessage(count: number): string {
  return count === 1
    ? "Running 1 headless Firefox context headed so autoRecord can record it. Set `autoRecord: false` to keep it headless."
    : `Running ${count} headless Firefox contexts headed so autoRecord can record them. Set \`autoRecord: false\` to keep them headless.`;
}

// The recording engines a run will use, found before any context is prepared
// so the recording preflight can run once (ADR 01177, DA3): each authored
// `record` step's engine, plus autoRecord's per context. `unset` holds the
// engines contexts with autoRecord unset would use, for the one warning a
// failed check prints. It reads each context's browser through contextBrowser,
// as prepareContextSlot does, without writing it.
function plannedRecordingEngines({
  config,
  specs,
  runnerDetails,
}: {
  config: any;
  specs: any[];
  runnerDetails: any;
}): { plans: Set<string>; unset: Set<string> } {
  const plans = new Set<string>();
  const unset = new Set<string>();
  for (const spec of specs ?? []) {
    for (const test of spec?.tests ?? []) {
      for (const raw of test?.contexts ?? []) {
        if (!runsOnHost(raw, runnerDetails)) continue;
        const context = { ...raw, browser: contextBrowser(raw, runnerDetails) };
        for (const step of Array.isArray(context.steps) ? context.steps : []) {
          if (step?.__autoRecord || !step?.record) continue;
          const key = preflightKey(resolveRecordPlan({ step, context }).name, context.platform);
          if (key) plans.add(key);
        }
        const setting = resolveAutoRecord({ config, spec, test });
        if (setting === false || !isDriverRequired({ test: context })) continue;
        const engine = autoRecordEngine(context);
        if (!engine) continue;
        const key = preflightKey(engine, context.platform);
        if (!key) continue;
        plans.add(key);
        if (setting === undefined) unset.add(key);
      }
    }
  }
  return { plans, unset };
}

// A context's `screenshots/` folder in the run folder, which creates the run
// folder. Auto screenshots and URL-reference captures (ADR 01173) land here.
function contextScreenshotsDir(ids: { config: any; spec: any; test: any; context: any }) {
  return contextArtifactDir(ids, "screenshots");
}

// A context's `downloads/` folder in the run folder (ADR 01231). Resolving it
// doesn't create the run folder: the browser creates the folder when it saves
// a file, and a run with a `checkFile` `download` step reserves the run folder
// up front (runArchivesArtifacts).
function contextDownloadsDir(ids: { config: any; spec: any; test: any; context: any }) {
  return contextArtifactDir(ids, "downloads", { create: false });
}

function contextArtifactDir(
  { config, spec, test, context }: { config: any; spec: any; test: any; context: any },
  leaf: string,
  { create = true }: { create?: boolean } = {}
) {
  return path.join(
    getRunOutputDir(config, { create }),
    "specs",
    capPathSegment(sanitizeFilesystemName(String(spec.specId ?? ""), "spec")),
    "tests",
    capPathSegment(sanitizeFilesystemName(String(test.testId ?? ""), "test")),
    "contexts",
    capPathSegment(sanitizeFilesystemName(String(context.contextId ?? ""), "context")),
    leaf
  );
}

// The surface a step drove, for its automatic screenshot (ADR 01177, DA1b):
// the step's own `surface`, or the context's active surface — the same
// resolution the handler used — when that's a browser or an app (desktop app,
// device app, or device browser). null for a step that drives no UI (runShell,
// httpRequest, wait), a background process, a surface that doesn't resolve,
// an authored screenshot (it already produced an image), and the synthetic
// autoRecord step.
function autoScreenshotSurface({
  step,
  driver,
  appSession,
  processRegistry,
  surfaceTracker,
}: {
  step: any;
  driver?: any;
  appSession?: any;
  processRegistry?: Map<string, any>;
  surfaceTracker?: ActiveSurfaceTracker;
}): { kind: "browser" | "app"; surface?: any } | null {
  if (!step || typeof step !== "object" || isSyntheticAutoRecordStart(step)) return null;
  if (typeof step.screenshot !== "undefined") return null;
  // The capture would queue behind a stuck navigate command (ADR 01252).
  if (driver?.state?.navigationTimedOut) return null;
  return stepDrivenSurface({ step, driver, appSession, processRegistry, surfaceTracker });
}

// Whether a cleanup step would drive a browser session whose navigation
// outlived its `timeout` (ADR 01252). It would queue behind that navigation,
// so the runner skips it. Resolves the session the step targets: a named
// session, or the active one.
function cleanupBlockedByStuckNavigation({
  step,
  registry,
  driver,
  appSession,
  processRegistry,
  surfaceTracker,
}: {
  step: any;
  registry?: BrowserSessionRegistry;
  driver?: any;
  appSession?: any;
  processRegistry?: Map<string, any>;
  surfaceTracker?: ActiveSurfaceTracker;
}): boolean {
  const active = activeDriver(registry) ?? driver;
  const target = stepDrivenSurface({ step, driver: active, appSession, processRegistry, surfaceTracker });
  if (target?.kind !== "browser") return false;
  // Match the reference the way the browser path does: a name, or a unique
  // session of an engine. No match, or a conflict, falls back to the active one.
  const ref = reinterpretForSessions(active, parseSurfaceRef(target.surface));
  const found = ref.kind === "browser" && registry ? findSession(registry, ref) : undefined;
  const session = found?.ok ? found.entry?.driver : undefined;
  return Boolean((session ?? active)?.state?.navigationTimedOut);
}

// The surface a step drives: its own `surface`, or the context's active
// surface when it follows it. null for a step that drives no UI, a background
// process, or a surface that doesn't resolve.
function stepDrivenSurface({
  step,
  driver,
  appSession,
  processRegistry,
  surfaceTracker,
}: {
  step: any;
  driver?: any;
  appSession?: any;
  processRegistry?: Map<string, any>;
  surfaceTracker?: ActiveSurfaceTracker;
}): { kind: "browser" | "app"; surface?: any } | null {
  const drivesUi =
    driverActions.some((action) => typeof step[action] !== "undefined") ||
    startSurfaceDescriptors(step).some(
      (d: any) =>
        d && typeof d === "object" && (typeof d.app === "string" || typeof d.browser === "string")
    );
  if (!drivesUi) return null;
  const surface = Object.values(step).find(
    (payload: any) =>
      payload && typeof payload === "object" && !Array.isArray(payload) && payload.surface !== undefined
  ) as any;
  // Only steps whose handler resolves surfaces — the surface-sensitive
  // actions, startSurface, or a step that names `surface` — follow the active
  // surface. goTo, runBrowserScript, and the other browser-only actions always
  // drive the browser, so that's what they capture.
  const followsActiveSurface =
    surface !== undefined ||
    SURFACE_SENSITIVE_STEP_KEYS.some((key) => typeof step[key] !== "undefined") ||
    typeof step.startSurface !== "undefined";
  if (!followsActiveSurface) return driver ? { kind: "browser", surface: undefined } : null;
  const target = resolveTargetSurface({
    surface: surface?.surface,
    tracker: surfaceTracker,
    driver,
    appSession,
    processRegistry,
  });
  if (target.kind === "app") return { kind: "app", surface: surface?.surface };
  if (target.kind === "browser" && driver) return { kind: "browser", surface: surface?.surface };
  return null;
}

// Whether a test takes automatic screenshots: on unless `false` (test > spec >
// config), and off for the whole run when their packages couldn't install
// (ADR 01177).
function autoScreenshotsOn({
  config,
  spec,
  test,
}: {
  config: any;
  spec: any;
  test: any;
}): boolean {
  return (
    resolveAutoScreenshot({ config, spec, test }) !== false &&
    !config?._autoScreenshotsUnavailable
  );
}

// Install the packages only automatic screenshots need (sharp, pngjs,
// pixelmatch) on their own, so a failure turns automatic screenshots off for
// the run, with one warning, instead of failing it (ADR 01177). `config` must
// be the config runSpecs reads (resolvedTests.config), not the caller's copy.
async function installAutoScreenshotPackages({
  config,
  packages,
  install,
}: {
  config: any;
  packages: string[];
  install: (packages: string[]) => Promise<unknown>;
}): Promise<void> {
  if (packages.length === 0) return;
  try {
    await install(packages);
  } catch (error: any) {
    config._autoScreenshotsUnavailable = true;
    log(
      config,
      "warning",
      `Not taking automatic screenshots: couldn't install sharp (${error?.message ?? error}). Run \`doc-detective install runtime sharp pngjs pixelmatch\`, or set \`autoScreenshot: false\`.`
    );
  }
}

// The synthetic autoRecord start (`<testId>~autorecord`) in `context.steps`. It
// runs through the step loop but reports as the context's `autoRecording`, not
// a step (ADR 01179). The runner's marker decides, so an authored step with a
// stepId like it still counts.
function isSyntheticAutoRecordStart(step: any): boolean {
  return Boolean(step?.__autoRecord);
}

// What a context's result rolls up from: its steps, and its automatic recording
// when that's a FAIL or WARNING. A PASS or SKIPPED recording doesn't count, so an
// all-SKIPPED context stays SKIPPED (ADR 01179, DR1).
function contextResultSources(contextReport: any): Array<{ result?: string }> {
  const recording = contextReport.autoRecording;
  const counts = recording?.result === "FAIL" || recording?.result === "WARNING";
  return [...contextReport.steps, ...(counts ? [recording] : [])];
}

// SKIPPED ranks above PASS: a start that passed and a stop that skipped saved no
// video.
const AUTO_RECORDING_RANK: Record<string, number> = { PASS: 0, SKIPPED: 1, WARNING: 2, FAIL: 3 };

// Merge the automatic recording's start or stop into the context's
// `autoRecording`: `fields` always land, and the worse result wins with its
// description (ADR 01179). The merged field is masked like a step report
// (ADR 01178).
function mergeAutoRecording(
  contextReport: { autoRecording?: AutomaticRecording },
  { result, resultDescription, ...fields }: AutomaticRecording
): void {
  const current = contextReport.autoRecording;
  const worse = !current || AUTO_RECORDING_RANK[result] > AUTO_RECORDING_RANK[current.result];
  // A worse result replaces the description, so it can't keep a milder result's.
  // The failure fields are recomputed from what wins (ADR 01194).
  const { resultDescription: previous, resultCode, resultHint, ...kept } = current ?? ({ result } as AutomaticRecording);
  const description = worse ? (result !== "PASS" ? resultDescription : undefined) : previous;
  const merged = {
    ...kept,
    ...(worse ? { result } : {}),
    ...(description ? { resultDescription: description } : {}),
    ...fields,
  };
  contextReport.autoRecording = maskDeep({ ...merged, ...classifyStepFailure(merged) });
}

// A file's path relative to the run folder, with forward slashes, so the same
// artifact has the same report value in every run. Consumers resolve it against
// the report's `runDir`.
function runRelativePath(config: any, file: string): string {
  return path.relative(getRunOutputDir(config), file).split(path.sep).join("/");
}

// Capture a post-step screenshot for `autoScreenshot` runs. The relative
// path follows the REST resource tree — stable IDs (spec/test/context) as
// nested collections plus the step's order, action, and ID (e.g.
// specs/docs_guide.md/tests/docs_guide.md~3f9a2c1b/contexts/windows-chrome/
// screenshots/01-goTo-s4f2a91c.png), so the same step lands on the same
// relative path inside every run's folder — that's what makes run-over-run
// image comparison possible. Failures are logged as warnings, never thrown: a
// missed capture must not fail the step it documents.
async function captureAutoScreenshot({
  config,
  driver,
  spec,
  test,
  context,
  step,
  stepIndex,
  stepCount,
  surface,
  appSession,
  processRegistry,
  surfaceTracker,
}: {
  config: any;
  driver: any;
  spec: any;
  test: any;
  context: any;
  step: any;
  stepIndex: number;
  stepCount: number;
  // The surface the step drove (autoScreenshotSurface), so an app or device
  // step's shot comes from its app driver, not the browser (ADR 01177).
  surface?: any;
  appSession?: any;
  processRegistry?: Map<string, any>;
  surfaceTracker?: ActiveSurfaceTracker;
}): Promise<string | null> {
  try {
    const dir = contextScreenshotsDir({ config, spec, test, context });
    const fileName = stepArtifactFileName({
      step,
      stepIndex,
      stepCount,
      testId: test.testId,
    });
    const screenshotStep = {
      stepId: `${step.stepId}_auto`,
      description: "Automatic post-step screenshot",
      screenshot: {
        path: path.join(dir, fileName),
        overwrite: "true",
        ...(surface !== undefined ? { surface } : {}),
      },
    };
    const captureResult = await saveScreenshot({
      config,
      step: screenshotStep,
      driver,
      appSession,
      processRegistry,
      surfaceTracker,
    });
    if (captureResult.status !== "PASS") {
      log(
        config,
        "warning",
        `Auto screenshot failed after step ${step.stepId}: ${captureResult.description}`
      );
      return null;
    }
    // Relative, so the same step produces an identical report value in every
    // run — absolute, timestamped paths would defeat run-over-run diffing.
    return runRelativePath(config, screenshotStep.screenshot.path);
  } catch (error: any) {
    log(
      config,
      "warning",
      `Auto screenshot failed after step ${step.stepId}: ${
        error?.message ?? error
      }`
    );
    return null;
  }
}

/**
 * Runs a single resolved context to completion and returns its finished
 * contextReport (steps array + rolled-up result). Never touches the shared
 * report or summary counters — the caller owns aggregation, which keeps this
 * function safe to run concurrently with sibling contexts.
 */
async function runContext({
  config,
  spec,
  test,
  context,
  runnerDetails,
  appiumPool,
  portToDisplay,
  metaValues,
  installAttempts,
  warmUpResults,
  processRegistry,
  deviceRegistry,
  simulatorRegistry,
  appServerPool,
  logPrefix = "",
}: {
  config: any;
  spec: any;
  test: any;
  context: any;
  runnerDetails: any;
  appiumPool:
    | { acquire(): Promise<number>; release(port: number): void }
    | undefined;
  portToDisplay?: Map<number, string>;
  metaValues: any;
  installAttempts: Map<string, "installed" | "failed" | "notInstallable">;
  warmUpResults: Map<string, "ok" | "failed">;
  processRegistry?: Map<string, any>;
  deviceRegistry?: DeviceRegistry;
  simulatorRegistry?: SimulatorRegistry;
  appServerPool?: AppServerPool;
  logPrefix?: string;
}): Promise<any> {
  const platform = runnerDetails.environment.platform;
  // `let`, not `const`: an on-demand browser install below re-detects available
  // apps and reassigns this snapshot.
  let availableApps = runnerDetails.availableApps;
  // Context-scoped log: prefixed only when contexts run concurrently, so
  // sequential output stays unchanged.
  const clog = (level: string, message: any) =>
    log(
      config,
      level,
      logPrefix && typeof message === "string"
        ? `${logPrefix} ${message}`
        : message
    );

  // Ensure context contains a 'steps' property before anything walks it —
  // isDriverRequired iterates context.steps and the resolved shape doesn't
  // guarantee the field.
  if (!context.steps) {
    context.steps = [];
  }

  // If "platform" is not defined, set it to the current platform
  if (!context.platform)
    context.platform = runnerDetails.environment.platform;

  // Attach OpenAPI definitions to context
  if (config.integrations?.openApi) {
    context.openApi = [
      ...(context.openApi || []),
      ...config.integrations.openApi,
    ];
  }

  // If "browser" isn't defined but is required by the test, set it to the
  // first available browser in the sequence of Chrome, Firefox, Safari.
  // App-targeted steps don't count: they run on the app session, so an
  // app-only test never boots a browser it won't use. Mobile contexts don't
  // count either: their browser is the device's (chrome/safari), resolved by
  // the mobile branch below — a desktop default here would be wrong on both
  // the engine and the machine.
  if (
    !context.browser &&
    isBrowserRequired({ test: context }) &&
    !isMobileTargetPlatform(context.platform)
  ) {
    context.browser = getDefaultBrowser({ runnerDetails });
  }

  // Set context report
  const contextReport: any = {
    contextId: context.contextId,
    platform: context.platform,
    browser: context.browser,
    ...(context.matrix && { matrix: context.matrix }),
    steps: [],
  };
  // Set meta values (create-if-missing — ids aren't guaranteed unique)
  metaValues.specs[spec.specId].tests[test.testId].contexts[
    context.contextId
  ] ??= { steps: {} };

  // Mobile target platforms (native app phase A3): `android`/`ios` name the
  // TARGET a context runs against, gated by host *capability* rather than host
  // identity (host != target for mobile). As of A3b an android native app
  // context can PASS (androidContextPreflight sets up the emulator + app session
  // and the branch falls through to shared step execution); iOS (A4) and
  // android+browser (A5) still resolve SKIPPED with an actionable, roadmap-
  // shaped reason. `requires` still applies (it's a host fact) and is evaluated
  // here on whatever capable host the context reached, because the desktop
  // `requires` gate below is scoped to host == target and never fires for a
  // mobile context. The branch owns mobile contexts fully — none of the desktop
  // engine/platform skips run for them.
  // App session — created for desktop app contexts below, and for an android
  // context that passes its preflight (phase A3b). Declared here so the mobile
  // branch can set it and fall through to the shared step-execution path.
  let appSession: AppSessionState | undefined;
  // Cross-kind active-surface tracker (ADR 01081): one MRU per context,
  // shared by the browser session registry, the app session, and the process
  // lanes, so surface-less steps route to the most recently active surface
  // regardless of kind.
  const surfaceTracker = createActiveSurfaceTracker();
  // Mobile web (phase A5): set when the mobile preflight resolved a device
  // browser for this context. The try block below then opens the browser
  // session on the device (through the app session's Appium server) instead
  // of the desktop engine path.
  let mobileWebBrowserName: string | undefined;

  const mobileTarget = isMobileTargetPlatform(context.platform);
  // Page emulation the browser can't do skips the context rather than run it
  // unemulated (ADR 01223). Only for a context that runs here and opens a
  // browser; another platform keeps its platform-mismatch reason.
  if (
    (context.platform === platform || mobileTarget) &&
    Array.isArray(context.steps) &&
    isBrowserRequired({ test: context })
  ) {
    const emulationSkip = unsupportedEmulation(
      context.browser,
      mobileTarget || platform
    );
    if (emulationSkip) {
      clog("warning", emulationSkip);
      contextReport.result = "SKIPPED";
      contextReport.resultDescription = emulationSkip;
      return contextReport;
    }
  }
  if (mobileTarget) {
    const requirements = await resolveContextRequirements({ context, config });
    if (requirements.env) contextToolchainEnv.set(context, requirements.env);
    const requirementsSkip = requirements.skip;
    if (requirementsSkip) {
      clog("warning", requirementsSkip);
      contextReport.result = "SKIPPED";
      contextReport.resultDescription = requirementsSkip;
      return contextReport;
    }
    // Both preflights run the mobile-browser gate first (support matrix,
    // device-fixed config, mixed app+web) — `fail: true` marks an authored
    // contradiction (FAIL loudly); everything else lands SKIPPED. Applied via
    // this shared closure so the two typed branches below stay narrowed to
    // their platform's ok-shape (no cross-platform union casts).
    const gateOutcome = (pre: {
      level: "warning" | "info";
      reason: string;
      fail?: boolean;
    }) => {
      clog(pre.fail ? "error" : pre.level, pre.reason);
      contextReport.result = pre.fail ? "FAIL" : "SKIPPED";
      contextReport.resultDescription = pre.reason;
      return contextReport;
    };
    let gateBrowserName: string | null;
    if (mobileTarget === "android") {
      // Android (phase A3b): SDK detection is lazy (probed only here, only
      // for android contexts), so a run that never targets android pays
      // nothing. On ok, prime the app session with the device layer and FALL
      // THROUGH to run the steps.
      const pre = await androidContextPreflight({ config, context, clog });
      if (!pre.ok) return gateOutcome(pre);
      /* c8 ignore start */
      // The ok path only runs on a host with a real SDK + emulator (CI legs).
      appSession = createAppSessionState();
      appSession.appiumEntry = pre.appiumEntry;
      appSession.appiumHome = pre.appiumHome;
      appSession.androidSdkRoot = pre.sdkRoot;
      appSession.androidDeviceRegistry = deviceRegistry;
      appSession.androidDeviceDeps = pre.deviceDeps;
      // Surface any preflight warnings (e.g. a lazy toolchain install) in the
      // output report — not just the terminal — so a run that quietly
      // downloaded the multi-GB SDK is auditable after the fact.
      if (pre.warnings.length) contextReport.warnings = pre.warnings;
      gateBrowserName = pre.mobileWebBrowserName;
      /* c8 ignore stop */
    } else {
      // iOS (phase A4): on ok, prime the app session with the simulator layer.
      const pre = await iosContextPreflight({ config, context, clog });
      if (!pre.ok) return gateOutcome(pre);
      /* c8 ignore start */
      // The ok path only runs on a capable macOS host (CI fixture legs).
      appSession = createAppSessionState();
      appSession.appiumEntry = pre.appiumEntry;
      appSession.appiumHome = pre.appiumHome;
      appSession.iosSimulatorRegistry = simulatorRegistry;
      appSession.iosSimulatorDeps = pre.simulatorDeps;
      appSession.appServerPool = appServerPool;
      // A first-use WebDriverAgent build goes in the report too (ADR 01214).
      // Contexts that waited on one build share its array, so copy it.
      if (pre.warnings.length) contextReport.warnings = [...pre.warnings];
      gateBrowserName = pre.mobileWebBrowserName;
      /* c8 ignore stop */
    }
    /* c8 ignore start */
    appSession.defaultDevice = context.device;
    // resolved device (name) joins the context report the way resolved
    // browser versions do; the concrete udid is known once a device boots.
    contextReport.device = context.device ?? { platform: mobileTarget };
    if (gateBrowserName) {
      // Mobile web: pin the context's browser to the device browser the gate
      // resolved (the authored one, or the platform default) so the report
      // and the session capabilities agree.
      mobileWebBrowserName = gateBrowserName;
      context.browser = { ...(context.browser ?? {}), name: mobileWebBrowserName };
      contextReport.browser = context.browser;
    }
    /* c8 ignore stop */
  }

  // `requires` capability gate: any unmet requirement skips the context with a
  // message naming what's missing. Evaluated only on the platform the context
  // targets — a different-platform context keeps its platform skip reason, and
  // requirements are host facts that would be meaningless to probe elsewhere.
  if (context.platform === platform) {
    const requirements = await resolveContextRequirements({ context, config });
    if (requirements.env) contextToolchainEnv.set(context, requirements.env);
    const requirementsSkip = requirements.skip;
    if (requirementsSkip) {
      clog("warning", requirementsSkip);
      contextReport.result = "SKIPPED";
      contextReport.resultDescription = requirementsSkip;
      return contextReport;
    }
  }

  // App-surface preflight (native app phase A1): when the test provisions or
  // targets app surfaces, verify the platform supports them and the native
  // driver is (or can be) installed. Unmet -> SKIPPED with the reason, same
  // gating semantics as `requires`. On success, the context gets an app
  // session primed with the resolved Appium entry/home for the app server.
  // Scoped to the current platform like the `requires` gate above: a context
  // targeting another platform must skip with the platform-mismatch reason,
  // not pay (or misreport) a driver-install attempt on this host. (An android
  // context already set up its app session in the mobile branch above.)
  if (context.platform === platform && isAppDriverRequired({ test: context })) {
    const preflight = await appSurfacePreflight({ config, platform });
    if (!preflight.ok) {
      clog("warning", preflight.reason);
      contextReport.result = "SKIPPED";
      contextReport.resultDescription = preflight.reason;
      return contextReport;
    }
    appSession = createAppSessionState();
    appSession.appiumEntry = preflight.appiumEntry;
    appSession.appiumHome = preflight.appiumHome;
  }
  // Whichever branch created the app session (android/ios/desktop), it shares
  // the context's active-surface tracker with the browser registry below.
  if (appSession) appSession.tracker = surfaceTracker;

  // If a driver is required but no browser could be resolved (e.g.
  // getDefaultBrowser found nothing installed, or the context supplied a
  // browser object with no name), skip with an explicit reason instead of
  // letting it fail later as "Failed to start context 'undefined'".
  if (isBrowserRequired({ test: context }) && !context.browser?.name) {
    const errorMessage = `Skipped: no supported browser is available on \`${context.platform}\`.`;
    clog("warning", errorMessage);
    contextReport.result = "SKIPPED";
    contextReport.resultDescription = errorMessage;
    return contextReport;
  }

  // Check if current environment supports given contexts
  let supportedContext = isSupportedContext({
    context: context,
    apps: availableApps,
    platform: platform,
  });

  // If the context needs a browser that isn't available yet, try to resolve
  // the missing dependency on demand before giving up — e.g. Firefox declared
  // but geckodriver absent because the pre-flight was skipped or its install
  // failed. Memoized per browser (installAttempts) so a failed/no-op install
  // isn't retried for every later context. The install + re-detect mutate the
  // shared runnerDetails.availableApps; under concurrency that's racy, but it
  // only fires for a genuinely-missing browser (rare) and the app list only
  // grows, so a sibling reading a slightly stale snapshot still re-detects.
  let freshInstallRedetected = false;
  // The actual on-demand outcome, so the skip message can distinguish "repaired
  // but still undetected" from "repair failed" instead of always claiming the
  // dependency was installed.
  let freshInstallOutcome: "installed" | "failed" | undefined;
  if (
    !supportedContext &&
    context.platform === platform &&
    // Mirror isSupportedContext's own guard: isDriverRequired iterates
    // context.steps, so a malformed context without a steps array would
    // otherwise crash here instead of skipping cleanly.
    Array.isArray(context?.steps) &&
    isDriverRequired({ test: context }) &&
    requiredBrowserAssets(context.browser?.name).length > 0
  ) {
    // Whether this browser was already attempted earlier this run; a cached
    // outcome installed nothing new, so there's no point paying for a re-detect.
    const firstAttempt = !installAttempts.has(
      (context.browser?.name ?? "<none>").toLowerCase()
    );
    const outcome = await ensureContextBrowserInstalled({
      browserName: context.browser?.name,
      config,
      installAttempts,
      deps: {
        ensureBrowser: (asset, options) =>
          ensureBrowserInstalled(asset, options),
        log,
      },
      // The browser is unavailable here — possibly because its driver is
      // present-but-broken — so repair (force a clean driver reinstall +
      // re-validation), not just install-if-missing.
      repair: true,
    });
    // Re-detect after a real attempt regardless of outcome: a "failed" install
    // can still have materialized assets before it threw, so a stale snapshot
    // could wrongly skip a now-usable browser.
    if (firstAttempt && (outcome === "installed" || outcome === "failed")) {
      freshInstallRedetected = true;
      freshInstallOutcome = outcome;
      clearAppCache(config);
      availableApps = await getAvailableApps({ config });
      runnerDetails.availableApps = availableApps;
      supportedContext = isSupportedContext({
        context: context,
        apps: availableApps,
        platform: platform,
      });
    }
  }

  // Resolve which engine(s) this context can actually run on. Platform is an
  // absolute gate (a context authored for another OS never runs and never
  // falls back); engine availability is not — a broken or unavailable browser
  // falls back to any other available engine when the `browserFallback` policy
  // permits. `supportedContext` (computed above for the requested browser) is
  // now just one input: even when it's false, a fallback engine may carry the run.
  const platformMatches = context.platform === platform;
  const requestedBrowserName = context.browser?.name;
  const explicitlyRequested = context.browser?.explicit === true;
  // Context-level browserFallback (authored on the runOn entry) overrides the
  // config-level policy; config defaults to "auto".
  const fallbackPolicy = resolveBrowserFallbackPolicy({ context, config });
  // Browser-required (not app): app-targeted steps run on the app session.
  const driverRequired = isBrowserRequired({ test: context });

  const candidateEngines =
    platformMatches && driverRequired
      ? buildFallbackCandidates({
          requestedName: requestedBrowserName,
          explicit: explicitlyRequested,
          policy: fallbackPolicy,
          availableApps,
        }).filter(
          // A fallback engine must set the same page emulation (ADR 01223).
          (name: string) =>
            !unsupportedEmulation({ ...context.browser, name }, platform)
        )
      : [];

  // A driver context with no startable engine is skipped with a diagnostic that
  // names the requested engine and the partial-download cause. Mobile-web
  // contexts don't participate: their browser lives on the device, not in the
  // host's engine list (their session path is the mobile block below).
  if (driverRequired && !mobileWebBrowserName && candidateEngines.length === 0) {
    const errorMessage = freshInstallRedetected
      ? freshInstallOutcome === "installed"
        ? `Skipped: Doc Detective installed \`${requestedBrowserName}\`'s missing browser dependency, but still couldn't detect it.`
        : `Skipped: couldn't install or repair \`${requestedBrowserName}\`'s browser dependency.`
      : driverSkipDiagnostic({
          requestedName: requestedBrowserName ?? "<none>",
          // driverSkipDiagnostic treats `platform` as the *current* runner
          // platform (as in the !startedName path), so pass that — not the
          // context's target platform — or the mismatch message mislabels it.
          platform,
          platformMatches,
          attemptedFallback: false,
          targetPlatform: context.platform,
        });
    clog(platformMatches ? "warning" : "info", errorMessage);
    contextReport.result = "SKIPPED";
    contextReport.resultDescription = errorMessage;
    return contextReport;
  }
  // A non-driver context that targets a different platform has nothing to run —
  // UNLESS it's an android app context, which legitimately targets a platform
  // (android) different from the host and already primed its app session in the
  // mobile branch above.
  if (!driverRequired && !platformMatches && !appSession) {
    const errorMessage = `Skipped: this system can't run a \`${context.platform}\` context.`;
    clog("info", errorMessage);
    contextReport.result = "SKIPPED";
    contextReport.resultDescription = errorMessage;
    return contextReport;
  }
  if (logLevelEnabled(config, "debug")) clog("debug", `CONTEXT:\n${JSON.stringify(context, null, 2)}`);

  let driver: any;
  let appiumPort: number | undefined;
  // Multi-surface Phase 4 (ADR 01019): the context's browser-session registry.
  // Holds every live session keyed by surface name (the default session
  // registers under its engine name) plus the active-surface pointer. Created
  // once the default driver starts; swept in the finally below.
  let browserSessions: BrowserSessionRegistry | undefined;
  // Layer 5 bookkeeping: set when the context ran on a different engine than
  // requested, so the final result can be annotated — and downgraded PASS →
  // WARNING when an explicitly pinned engine was substituted.
  let fellBackNote = "";
  let fellBackPinned = false;
  // Set by the post-loop liveness probe: true when the context failed AND its
  // session was found dead mid-run. The caller (runContextWithRetries) reads
  // this off the returned report to decide whether to retry on a fresh session.
  let sessionDiedMidRun = false;
  // The goTo targets of the step reports, read before masking, for the retry
  // probe (ADR 01233).
  const goToTargets: string[] = [];
  const recordGoToTarget = (rep: any) => {
    const target = goToTargetOf(rep);
    if (target !== null) goToTargets.push(target);
  };
  // Every step report goes through this. The step loop below replaces it with
  // the full version; this one serves the cleanup sweep in `finally` when the
  // context threw before the loop began.
  let pushStepReport = (rep: any) => {
    recordGoToTarget(rep);
    contextReport.steps.push(maskDeep(rep));
  };
  if (driverRequired && !appiumPool) {
    throw new Error(
      "Browser driver requested but no Appium server pool was created; " +
        "the pool sizing (browserJobCount) and this context's isBrowserRequired " +
        "predicate disagreed; this is a bug."
    );
  }

  try {
    /* c8 ignore start */
    // Mobile web (phase A5): only reachable on a capable host (the mobile
    // preflight gates everything else), so it's exercised by the
    // mobile-web fixture legs, not the unit suite.
    if (driverRequired && mobileWebBrowserName) {
      // The browser session lives ON the managed device, through the app
      // session's Appium server (homed where the mobile driver lives) — not
      // the desktop engine pool. Acquire/boot the context's default device,
      // then open one webdriver session with browserName set so Appium starts
      // it in a web context; goTo/find/click/screenshot then behave exactly
      // as on desktop.
      const env: Record<string, string> = {
        APPIUM_HOME: appSession!.appiumHome!,
      };
      if (appSession!.androidSdkRoot) {
        env.ANDROID_HOME = appSession!.androidSdkRoot;
        env.ANDROID_SDK_ROOT = appSession!.androidSdkRoot;
      }
      // Chromedriver autodownload is an Appium insecure feature; opt in
      // scoped to the uiautomator2 driver on this run-owned server so it can
      // fetch the chromedriver matching the device's Chrome.
      const extraArgs = [
        ...(mobileTarget === "android" ? CHROMEDRIVER_AUTODOWNLOAD_ARGS : []),
        // Load only the device's driver (ADR 01117).
        ...useDriversArgs(appSession!.appiumHome!, [
          (mobileTarget === "android"
            ? APP_DRIVER_PLATFORMS.android
            : APP_DRIVER_PLATFORMS.ios
          ).driverPackage,
        ]),
      ];
      // Server start + device boot are environment work: any failure there
      // (port pressure, an emulator that can't finish booting on this host,
      // simctl trouble) is a gating SKIP with the reason named — never a
      // FAIL — matching the mobile rule that every environment gap SKIPs.
      let acquired: any;
      try {
        const start = async () =>
          startAppiumServer(
            appSession!.appiumEntry!,
            config,
            undefined,
            env,
            extraArgs
          );
        // iOS shares the run's pooled server for this launch environment
        // (ADR 01115); `release` hands it back at context teardown.
        const pool = appSession!.appServerPool;
        const server: { port: number; process: any; release?: () => void } =
          pool
            ? await pool.acquire(
                JSON.stringify({ appiumEntry: appSession!.appiumEntry, env, extraArgs }),
                start
              )
            : await start();
        appSession!.server = {
          port: server.port,
          process: server.process,
          release: server.release,
        };
        const desc = normalizeDeviceDescriptor({
          contextDevice: context.device,
          platform: mobileTarget as "android" | "ios",
        });
        acquired =
          mobileTarget === "android"
            ? await acquireDevice({
                desc,
                registry: appSession!.androidDeviceRegistry!,
                sdkRoot: appSession!.androidSdkRoot!,
                deps: appSession!.androidDeviceDeps,
              })
            : await acquireSimulator({
                desc,
                registry: appSession!.iosSimulatorRegistry!,
                deps: appSession!.iosSimulatorDeps,
              });
      } catch (error: any) {
        const errorMessage = `Skipped: couldn't prepare the \`${mobileTarget}\` device for the ${mobileWebBrowserName} session (${error?.message ?? error}). Check the emulator or simulator toolchain with \`doc-detective install ${mobileTarget}\`.`;
        clog("warning", errorMessage);
        contextReport.result = "SKIPPED";
        contextReport.resultDescription = errorMessage;
        return contextReport;
      }
      if ("skip" in acquired) {
        clog("warning", acquired.skip);
        contextReport.result = "SKIPPED";
        contextReport.resultDescription = acquired.skip;
        return contextReport;
      }
      // The resolved device joins the context report the way resolved
      // browser versions do.
      contextReport.device = {
        ...(typeof contextReport.device === "object"
          ? contextReport.device
          : {}),
        platform: mobileTarget,
        name: acquired.entry.name,
      };
      const capabilities = buildMobileBrowserCapabilities({
        platform: mobileTarget as "android" | "ios",
        udid: acquired.entry.udid,
        // The resolved cache root (not the raw config field, which is
        // usually unset) — the chromedriver autodownload dir lives here.
        cacheDir: getCacheDir({ cacheDir: config?.cacheDir }),
        // iOS: the simulator's version picks the WDA launch mode (ADR 01110).
        iosMajor: iosMajorOfRuntime(acquired.entry.runtime),
      });
      try {
        driver = await driverStart(capabilities, appSession!.server.port, 2, {
          cacheDir: config?.cacheDir,
          log: (m) => clog("warning", m),
        });
      } catch (error: any) {
        // A client-side timeout can abort while the server is still creating
        // the session, so keep a pooled server out of reuse (ADR 01115).
        appSession!.sessionLeftOpen = true;
        // A capable host that can't open the device browser is an
        // environment gap (the absent-browser precedent): SKIP with the
        // likely cause named, never FAIL.
        const hint =
          mobileTarget === "android"
            ? " Chrome may not be present on this emulator image — managed Android mobile-web needs a `google_apis` system image (see `doc-detective install android`)."
            : " Check that the simulator runtime includes Safari and that WebDriverAgent can build (see `doc-detective install ios`).";
        const errorMessage = `Skipped: couldn't start the ${mobileWebBrowserName} session on the \`${mobileTarget}\` device \`${acquired.entry.name}\` (${error?.message ?? error}).${hint}`;
        clog("warning", errorMessage);
        contextReport.result = "SKIPPED";
        contextReport.resultDescription = errorMessage;
        return contextReport;
      }
      // Register the device browser as the context's one browser surface so
      // surface-targeted steps resolve it by engine name, same as desktop.
      // No additional sessions: one device, one browser.
      browserSessions = createSessionRegistry({
        open: async () => {
          throw new Error(
            "Additional browser sessions aren't supported on a managed device; the device browser is the context's only browser surface."
          );
        },
        isNameTaken: (name: string) => !!processRegistry?.has(name),
        tracker: surfaceTracker,
      });
      registerSession(browserSessions, {
        name: String(mobileWebBrowserName).toLowerCase(),
        engine: String(mobileWebBrowserName).toLowerCase(),
        driver,
      });
      // Device browser versions, as far as the session reports them (ADR
      // 01163); there's no desktop app entry to fall back on.
      const versions = sessionVersions({ capabilities: driver?.capabilities });
      if (versions.browserVersion)
        contextReport.browser = {
          ...contextReport.browser,
          version: versions.browserVersion,
        };
      if (versions.driver) contextReport.driver = versions.driver;
      /* c8 ignore stop */
    } else if (driverRequired) {
      // Check out a server for this context's lifetime — released in the
      // finally so the next queued context can reuse it.
      appiumPort = await appiumPool!.acquire();
      // If this server runs on a dedicated Xvfb display, record it on the
      // context so the ffmpeg recorder captures the same display the browser
      // renders on.
      if (portToDisplay) {
        const display = portToDisplay.get(appiumPort);
        if (display) {
          context.__display = display;
          // The Xvfb displays are created at a known fixed size; record it so
          // x11grab captures the full display (its default grabs only 640x480).
          context.__displaySize = XVFB_SCREEN_SIZE;
        }
      }

      // Per-context recording title, so concurrent Chrome recordings
      // auto-select their own window, and the context's download folder
      // (ADR 01231). A context that checks a download gets the folder up
      // front; otherwise the browser creates it when it saves a file.
      const downloadDir = contextDownloadsDir({ config, spec, test, context });
      if (stepsCheckDownloads(context.steps)) fs.mkdirSync(downloadDir, { recursive: true });
      const recordOptions = {
        captureSourceTitle: browserCaptureTitle(context.contextId),
        downloadDir,
      };

      // Start a session for one engine, headed first then (on failure) headless.
      // `overrides` carries a startSurface browser descriptor's launch knobs
      // (Phase 6): explicit headless wins over the context setting, `size`
      // wins over the context window dimensions, and `driverOptions` merges
      // into the computed capabilities last (the app branch's escape-hatch
      // precedent).
      const startDriverForBrowser = async (
        browserName: string,
        overrides?: BrowserOpenOverrides
      ): Promise<
        | { ok: true; driver: any; headless: boolean }
        | { ok: false; error: string }
      > => {
        const wantHeadless =
          overrides?.headless !== undefined
            ? overrides.headless
            : context.browser?.headless !== false;
        const buildCaps = (headless: boolean) => {
          const caps = getDriverCapabilities({
            runnerDetails,
            name: browserName,
            options: {
              headless,
              ...recordOptions,
              // Every session in the context gets its page emulation.
              emulation: { ...context.browser, name: browserName },
            },
          });
          // Merge the authored escape hatch, minus the capabilities that are
          // only legal because we opted the server in to an insecure feature.
          // A plain Object.assign here would let a spec-authored
          // `appium:geckodriverExecutable` overwrite the managed path and have
          // Appium spawn any local binary. See PROTECTED_CAPABILITIES.
          if (overrides?.driverOptions) {
            applyDriverOptions(caps, overrides.driverOptions, (message) =>
              log(config, "warning", message)
            );
            // Authored browser options replace the computed ones; put the
            // context's emulation args and prefs back (ADR 01223).
            keepEmulationCapabilities(caps, {
              ...context.browser,
              name: browserName,
            });
          }
          return caps;
        };
        const startFailure = () => {
          let error = `Failed to start context '${browserName}' on '${platform}'.`;
          if (browserName === "safari" || browserName === "webkit") {
            error +=
              " Make sure you've run `safaridriver --enable` in a terminal and enabled 'Allow Remote Automation' in Safari's Develop menu.";
          }
          return { ok: false as const, error };
        };
        try {
          const d = await driverStart(buildCaps(wantHeadless), appiumPort!, 4, {
            cacheDir: config?.cacheDir,
          });
          return { ok: true, driver: d, headless: wantHeadless };
        } catch {
          // The headed→headless retry only changes inputs when the first
          // attempt was headed. If it was already headless, a second identical
          // attempt would just pay driverStart's backoff again — fail fast.
          if (wantHeadless) return startFailure();
          try {
            clog(
              "warning",
              `Failed to start context '${browserName}' on '${platform}'. Retrying as headless.`
            );
            const d = await driverStart(buildCaps(true), appiumPort!, 4, {
              cacheDir: config?.cacheDir,
            });
            return { ok: true, driver: d, headless: true };
          } catch {
            return startFailure();
          }
        }
      };

      // Try the requested engine first, then fall back across every other
      // available engine (policy permitting). The warm-up memo lets a known-bad
      // combination be skipped without paying driverStart's backoff again.
      let startedName: string | undefined;
      let startedHeadless = false;
      let lastError = "";
      for (const candidateName of candidateEngines) {
        const candidateCombo = combinationKey({
          platform: context.platform,
          browser: { name: candidateName },
        });
        if (warmUpDecision(warmUpResults.get(candidateCombo)) === "skip") {
          lastError = `context combination '${candidateName}' on '${platform}' could not start a driver earlier in this run.`;
          continue;
        }
        let res = await startDriverForBrowser(candidateName);
        // The requested engine's session failed — its driver may be present but
        // broken (e.g. a partial download Layer 2 couldn't pre-validate). Repair
        // it once and retry before falling back to a different browser, so we
        // don't substitute engines unnecessarily.
        if (
          !res.ok &&
          shouldRepairBeforeFallback({
            candidateName,
            requestedName: requestedBrowserName,
            installAttempts,
          })
        ) {
          const outcome = await ensureContextBrowserInstalled({
            browserName: candidateName,
            config,
            installAttempts,
            deps: {
              ensureBrowser: (asset, options) =>
                ensureBrowserInstalled(asset, options),
              log,
            },
            repair: true,
          });
          if (outcome === "installed") {
            clog(
              "info",
              `Repaired '${candidateName}' driver after a start failure; retrying before falling back.`
            );
            res = await startDriverForBrowser(candidateName);
          }
        }
        if (res.ok) {
          driver = res.driver;
          startedName = candidateName;
          startedHeadless = res.headless;
          if (!warmUpResults.has(candidateCombo))
            warmUpResults.set(candidateCombo, "ok");
          break;
        }
        clog("error", res.error);
        // Record the combination as failed so every later context that shares
        // it is skipped instantly (see the warm-up check above).
        if (!warmUpResults.has(candidateCombo))
          warmUpResults.set(candidateCombo, "failed");
        lastError = res.error;
      }

      if (!startedName) {
        const errorMessage = driverSkipDiagnostic({
          requestedName: requestedBrowserName ?? "<none>",
          platform,
          platformMatches: true,
          attemptedFallback: candidateEngines.length > 1,
          lastError,
        });
        clog("error", errorMessage);
        contextReport.result = "SKIPPED";
        contextReport.resultDescription = errorMessage;
        return contextReport;
      }

      // Reflect a headless fallback on the context so downstream logic and the
      // report agree with what actually launched. Replacing context.browser
      // makes a new object, so re-point contextReport.browser (set earlier to
      // the original) at it or the report keeps stale headless metadata.
      if (startedHeadless) {
        context.browser = { ...context.browser, headless: true };
        contextReport.browser = context.browser;
      }
      // Cross-engine fallback: re-point the context at the engine that ran so
      // recording, capabilities, and the report all reflect reality, and stash
      // the Layer 5 note applied to the context result below.
      if (
        normalizeBrowserName(startedName) !==
        normalizeBrowserName(requestedBrowserName)
      ) {
        fellBackNote = `${requestedBrowserName} unavailable; ran on ${startedName}.`;
        fellBackPinned = explicitlyRequested;
        context.browser = { ...context.browser, name: startedName };
        contextReport.browser = context.browser;
        contextReport.fallback = {
          requested: requestedBrowserName,
          used: startedName,
        };
        clog("warning", fellBackNote);
      }
      // The browser and driver that actually ran, for the report (ADR 01163).
      // A copy, so the version never feeds back into the context's settings.
      const versions = sessionVersions({
        capabilities: driver?.capabilities,
        app: availableApps.find(
          (app: any) => app.name === normalizeBrowserName(startedName)
        ),
      });
      if (versions.browserVersion)
        contextReport.browser = {
          ...contextReport.browser,
          version: versions.browserVersion,
        };
      if (versions.driver) contextReport.driver = versions.driver;

      // Multi-surface Phase 4 (ADR 01019): register the default session in the
      // context's session registry under its engine name, so it resolves like
      // any named surface. The launcher closure lets goTo open ADDITIONAL
      // sessions on this context's already-acquired Appium port, with the same
      // capability path (and headed→headless fallback) the default used —
      // exactly the requested engine, no cross-engine fallback: the author
      // named it, so substituting silently would be wrong. registerSession
      // stamps driver.state.engine and back-links driver.state.sessionRegistry.
      if (driver) {
        browserSessions = createSessionRegistry({
          open: async (engine: string, overrides?: BrowserOpenOverrides) => {
            // A later session gets the context's page emulation too, so an
            // engine that can't set a key fails rather than run unemulated.
            const emulationError = emulationOpenError(
              engine,
              context.browser,
              platform
            );
            if (emulationError) throw new Error(emulationError);
            const res = await startDriverForBrowser(engine, overrides);
            if (!res.ok) throw new Error(res.error);
            // A later session takes the context's size unless its
            // startSurface descriptor sets `size`. A sizing failure leaves
            // the session usable at its default size, so warn, don't fail.
            try {
              await applyBrowserSize(
                res.driver,
                Number(overrides?.size?.width) > 0 ||
                  Number(overrides?.size?.height) > 0
                  ? { window: overrides!.size }
                  : context.browser,
                config,
                `browser session for ${engine}`
              );
            } catch (error: any) {
              log(
                config,
                "warning",
                `Couldn't size the new ${engine} session: ${error?.message ?? error}`
              );
            }
            try {
              await applyEmulation(res.driver, {
                ...context.browser,
                name: engine,
              });
            } catch (error) {
              await res.driver.deleteSession().catch(() => {});
              throw error;
            }
            return res.driver;
          },
          isNameTaken: (name: string) => !!processRegistry?.has(name),
          tracker: surfaceTracker,
        });
        registerSession(browserSessions, {
          name: String(startedName).toLowerCase(),
          engine: String(startedName).toLowerCase(),
          driver,
        });
      }

      // Size the session: the authored viewport, else the authored window,
      // else the default viewport (ADR 01144). The label attributes a floor
      // warning to this context in a multi-context run.
      const sizing = await applyBrowserSize(
        driver,
        context.browser,
        config,
        `viewport for ${context.browser?.name ?? "browser"} on ${
          context.platform ?? "host"
        }`
      );
      // Stamp the context REPORT (not the context object — the report is a
      // curated copy) when the browser floored an authored viewport. A
      // context-level viewport has no step output to carry the realized size,
      // so this is the only signal the post-run `useMobilePlatforms` hint can
      // read.
      if (
        sizing.target.kind === "viewport" &&
        isViewportFloored(sizing.target, sizing.realized)
      ) {
        contextReport.viewportFloored = true;
      }
      // Page emulation that needs BiDi: timezone and clock (ADR 01223). A
      // rejected command fails the context rather than run unemulated.
      try {
        await applyEmulation(driver, context.browser);
      } catch (error: any) {
        clog("error", error.message);
        contextReport.result = "FAIL";
        contextReport.resultDescription = error.message;
        return contextReport;
      }
    }

    // Effective autoScreenshot for this context (test > spec > config); on
    // unless `false` (ADR 01177), and off for the run when its packages
    // couldn't install.
    const autoScreenshotEnabled = autoScreenshotsOn({ config, spec, test });

    // Effective annotation theme for this context, same precedence. Resolved
    // here because spec/test are only in scope at this level; steps get it
    // through `options` since runStep has no view of the spec or test.
    const annotationTheme = resolveTheme([
      config?.annotationDefaults,
      spec?.annotationDefaults,
      test?.annotationDefaults,
    ]);

    // Iterates steps
    let stepExecutionFailed = false;
    // The reason recorded on steps skipped after execution stopped. Defaults to
    // the failure wording (the only way execution stopped before routing); a
    // non-failure routing `stop` (e.g. onPass/onSkip stop) overwrites it with an
    // accurate message so a passing step's stop isn't mislabeled as a failure.
    let stopReason = "Skipped: a prior step failed.";
    // Pre-assign stepIds for every step BEFORE the loop. `goToStep` routing
    // needs a stepId -> index map up front so a jump can target a not-yet-run
    // step. Safe because the same derivation + order-preserving de-dup is used
    // as the (previous) in-loop assignment, and `contentHash` excludes `stepId`
    // (stepId is in detectTests' HASH_EXCLUDED_KEYS) — so existing specs get
    // byte-identical ids. Affected selection derives the same IDs, to find the
    // default files of captures (ADR 01295).
    const stepIds = deriveStepIds(context.steps, test.testId);
    for (const [index, step] of (context.steps as any[]).entries()) {
      step.stepId = stepIds[index];
      // After the ID, which hashes the authored step: steps that never run
      // still report their effective form (ADR 01167).
      useEffectiveStep(step);
      placeCapturePaths(step, config);
    }
    // Map each stepId to its index for `goToStep` jumps (first occurrence wins,
    // so a duplicated stepId routes to the earliest one).
    const indexByStepId = new Map<string, number>();
    context.steps.forEach((s: any, idx: number) => {
      if (s.stepId && !indexByStepId.has(s.stepId)) {
        indexByStepId.set(s.stepId, idx);
      }
    });
    // Tracks how many times each stepId's report has been produced, so a step
    // re-run by a backward `goToStep` jump can record its visit number.
    const visitCountById = new Map<string, number>();
    // Push a step report, stamping `visit` (1-based count of times this stepId
    // has been recorded) once a goToStep loop produces more than one. Additive:
    // a single-visit report omits `visit` and stays byte-identical (mirrors
    // `attempts`). Used for EVERY step-report push — ran, skipped, routing
    // failures, and the end-of-context recording stops — so re-visited steps
    // are stamped consistently.
    pushStepReport = (rep: any) => {
      // The automatic recording isn't a step: its start reports on the context
      // (ADR 01179), and stopAllRecordings merges its stop there.
      if (rep.__autoRecord) {
        mergeAutoRecording(contextReport, {
          result: rep.result,
          resultDescription: rep.resultDescription,
          // The step loop stamps every step's `startedAt`, so keep it only when the
          // recording started: a start that failed or skipped has no start time.
          ...(rep.result === "PASS" && rep.startedAt ? { startedAt: rep.startedAt } : {}),
        });
        return;
      }
      if (rep.stepId) {
        const n = (visitCountById.get(rep.stepId) ?? 0) + 1;
        visitCountById.set(rep.stepId, n);
        if (n > 1) rep.visit = n;
      }
      // The internal cleanup marker (`_fromAfter`) is non-enumerable, so a
      // `{...step}` report spread already drops it; delete defensively here so
      // it can never leak into a report through any push site.
      delete rep._fromAfter;
      // A FAIL gets its `resultCode` and, from near matches, its `resultHint`
      // (ADR 01194). Before the mask, so the hint is masked like the rest.
      Object.assign(rep, classifyStepFailure(rep));
      // The report gets a masked copy; routing, `$$`, and `variables` keep
      // reading the real outputs (ADR 01178).
      recordGoToTarget(rep);
      contextReport.steps.push(maskDeep(rep));
    };
    // A routing failure belongs to the step that routed (ADR 01186). Its report
    // goes FAIL, keeps any reason it already had, and gains this one. It goes
    // back through pushStepReport, so whatever that does to a report applies to
    // the merged one too. A separate marker step would fail report_v3 (no
    // action) and count in `summary.steps`.
    const failRoutedStep = (reason: string) => {
      clog("error", reason);
      const last = contextReport.steps.pop();
      if (!last) return;
      if (last.stepId) visitCountById.set(last.stepId, (visitCountById.get(last.stepId) ?? 1) - 1);
      pushStepReport({
        ...last,
        result: "FAIL",
        resultDescription: [last.resultDescription, reason].filter(Boolean).join(" "),
      });
    };
    const missingStepReason = (stepId: string) =>
      `Couldn't route to step \`${stepId}\`: no step has that \`stepId\`.`;
    // Per-step outputs accumulator: maps each completed step's stepId to its
    // computed `outputs` bag, so later steps' guard `if` conditions can read a
    // prior step's outputs via `$$steps.<stepId>.outputs.*`. Additive
    // bookkeeping local to this context — it does not change any existing path.
    const stepOutputsById: Record<string, any> = {};
    // Apply an onSkip routing decision for a reached-but-skipped step (unsafe or
    // guard-`if` false). Returns true when it JUMPED (goToStep moved the cursor)
    // so the caller `continue`s without `i++`; returns false otherwise (the
    // caller advances normally). `stop` and an unknown-target `goToStep` both
    // fail-safe to stopping execution.
    const applySkipRouting = (decision: RoutingDecision): boolean => {
      if (decision.action === "stop") {
        stepExecutionFailed = true;
        stopReason =
          "Skipped: a prior step stopped execution (routing).";
        return false;
      }
      if (decision.action === "goToStep") {
        const target = indexByStepId.get(decision.stepId);
        if (target === undefined) {
          // An unknown target is a routing misconfiguration. Fail the skipped
          // step that routed, so the verdict reflects it — mirrors the run-path.
          failRoutedStep(missingStepReason(decision.stepId));
          stepExecutionFailed = true;
          stopReason = `Skipped: routing \`goToStep\` target \`${decision.stepId}\` doesn't exist.`;
          return false;
        }
        i = target; // JUMP (no stepExecutionFailed — flow != verdict)
        return true;
      }
      // continue / retry (no-op for a never-run step): advance normally.
      return false;
    };
    // Indexed loop (not for…of) so `goToStep` routing can move the cursor.
    // `totalVisits` + `MAX_TOTAL_VISITS` is a fail-safe against a goToStep loop:
    // linear execution can never reach the cap, but a backward jump that never
    // makes progress would, and we stop rather than hang.
    let i = 0;
    let totalVisits = 0;
    const MAX_TOTAL_VISITS = context.steps.length * 1000 + 1000;
    while (i < context.steps.length) {
      const stepIndex = i; // keep this name (autoScreenshot reads it)
      const step = context.steps[i];

      totalVisits++;
      if (totalVisits > MAX_TOTAL_VISITS) {
        // Surface the runaway as a FAIL so the verdict reflects the abnormal
        // termination — a force-terminated goToStep cycle must not report green.
        failRoutedStep(
          `Couldn't finish the context: routing ran more than ${MAX_TOTAL_VISITS} steps. Check \`goToStep\` for a loop.`
        );
        stepExecutionFailed = true;
        break;
      }

      if (logLevelEnabled(config, "debug")) clog("debug", `STEP:\n${JSON.stringify(step, null, 2)}`);

      if (step.unsafe && runnerDetails.allowUnsafeSteps === false) {
        clog(
          "warning",
          `Skipped: unsafe step \`${step.stepId}\` in test \`${test.testId}\`, context \`${context.contextId}\`.`
        );
        // Mark as skipped
        const stepReport = {
          ...step,
          result: "SKIPPED",
          resultDescription: "Skipped: unsafe steps aren't allowed. Pass `--allow-unsafe` to run them.",
        };
        pushStepReport(stepReport);
        // onSkip fires only for a REACHED step. The unsafe check precedes the
        // `stepExecutionFailed` gate below, so an unsafe step DOWNSTREAM of a
        // prior stop reaches here too — but it is not reached, so its onSkip
        // must NOT fire (the `!stepExecutionFailed` guard). For a genuinely
        // reached unsafe-skip, onSkip runs (default continue; `stop` halts the
        // test; `goToStep` jumps). The unsafe gate also precedes the cleanup
        // (`_fromAfter`) exception below, so an unsafe cleanup step is still
        // skipped — the safety gate wins over the hard-route.
        if (!stepExecutionFailed) {
          const decision = await resolveStepSkipRouting(
            step,
            context.platform,
            stepOutputsById
          );
          const jumped = applySkipRouting(decision);
          if (jumped) continue; // goToStep moved the cursor — don't i++
        }
        i++;
        continue;
      }

      // Skip remaining steps once execution has stopped (downstream of a prior
      // failure or a routing `stop`). These steps are NOT reached, so no routing
      // fires for them, and the reason reflects why execution stopped.
      // EXCEPTION: cleanup (`_fromAfter`) steps are hard-routed — they run after
      // the test no matter what stopped execution, so they're not skipped here.
      if (stepExecutionFailed && !step._fromAfter) {
        const stepReport = {
          ...step,
          result: "SKIPPED",
          resultDescription: stopReason,
        };
        pushStepReport(stepReport);
        i++;
        continue;
      }
      // A cleanup step that drives the stuck browser would queue behind its
      // navigation (ADR 01252). Cleanup on a process, an app, or a healthy
      // session still runs.
      const navigationStuck = () =>
        sessionDrivers(browserSessions, driver).some((d: any) => d?.state?.navigationTimedOut);
      if (
        step._fromAfter &&
        navigationStuck() &&
        cleanupBlockedByStuckNavigation({
          step,
          registry: browserSessions,
          driver,
          appSession,
          processRegistry,
          surfaceTracker,
        })
      ) {
        pushStepReport({
          ...step,
          result: "SKIPPED",
          resultDescription: "Skipped: the browser is stuck on a navigation that outlived `timeout`.",
        });
        i++;
        continue;
      }

      // Step-level guard `if`: evaluated BEFORE the action runs. The guard sees
      // `$$platform` and prior steps' outputs via `$$steps.<stepId>.outputs.*`
      // (the current step's own `$$outputs.*` is NOT available — it hasn't run
      // yet). `if` is `string | string[]` (array = AND, all must be truthy) and
      // fails CLOSED (an unresolvable `$$` -> false). When the guard is not all
      // true the step is SKIPPED: the action is NOT run, and this does NOT trip
      // `stepExecutionFailed`, so later steps still run.
      if (step.if) {
        const guardContext = buildConditionContext({
          platform: context.platform,
          steps: stepOutputsById,
        });
        const guardPassed = await evaluateGuard(step.if, guardContext);
        if (!guardPassed) {
          const stepReport = {
            ...step,
            result: "SKIPPED",
            resultDescription: "Skipped: guard `if` condition not met.",
          };
          pushStepReport(stepReport);
          // Reached-but-skipped: the onSkip handler fires (default continue;
          // `stop` halts; `goToStep` jumps). This branch is already past the
          // `stepExecutionFailed` gate above, so it is unreachable when stopped;
          // the `!stepExecutionFailed` guard keeps the "not reached -> no
          // routing" invariant explicit and robust if the branch order ever
          // changes.
          if (!stepExecutionFailed) {
            const decision = await resolveStepSkipRouting(
              step,
              context.platform,
              stepOutputsById
            );
            const jumped = applySkipRouting(decision);
            if (jumped) continue; // goToStep moved the cursor — don't i++
          }
          i++;
          continue;
        }
      }

      // Set meta values
      metaValues.specs[spec.specId].tests[test.testId].contexts[
        context.contextId
      ].steps[step.stepId] = {};

      // Run the step once: execute it, normalize the result, and build the
      // step report. Used by the initial run and each retry attempt.
      // Surface-less steps act on the ACTIVE browser surface (Phase 4) —
      // re-resolved per attempt, since a step can change the active session.
      // The `?? driver` fallback matters when every session has been explicitly
      // closed: `driver` is then deleted, but it still carries
      // `state.sessionRegistry`, so a later goTo can re-open a browser through
      // it. Surface-less browser steps in that (pathological) state fail on the
      // dead session — acceptable; the run closed its own browser mid-test.
      const runStepOnce = async () => {
        const stepStart = Date.now();
        const r = await runStep({
          config: config,
          context: context,
          step: step,
          driver: activeDriver(browserSessions) ?? driver,
          metaValues: metaValues,
          options: {
            openApiDefinitions: context.openApi || [],
            annotationTheme,
            screenshotsDir: () => contextScreenshotsDir({ config, spec, test, context }),
            downloadsDir: () => contextDownloadsDir({ config, spec, test, context }),
          },
          processRegistry: processRegistry,
          appSession: appSession,
          surfaceTracker: surfaceTracker,
        });
        if (logLevelEnabled(config, "debug")) clog(
          "debug",
          `RESULT: ${r.status}\n${JSON.stringify(r, null, 2)}`
        );
        r.result = r.status;
        r.resultDescription = r.description;
        delete r.status;
        delete r.description;
        // Stamp AFTER the spread: `step` may carry an authored `duration`
        // input (a click's press duration, an annotation's display duration),
        // and `r` is the runStep result — neither may clobber the timing.
        // On retry the loop below discards this report wholesale, so the
        // surviving value is the FINAL attempt's, per ADR 01083.
        return {
          ...step,
          ...r,
          startedAt: new Date(stepStart).toISOString(),
          durationMs: Date.now() - stepStart,
        } as any;
      };

      // Run the step, then resolve routing. A `retry` decision re-runs the step
      // (up to `limit` retries — so `limit + 1` total runs — waiting `delay`
      // with `fixed`/`exponential`
      // backoff) until the result no longer routes `retry` or the limit is hit;
      // once exhausted, routing is re-resolved with retry entries skipped to get
      // the terminal action (so `onFail:[{retry},{continue}]` = "retry then
      // continue"; `onFail:[{retry}]` = "retry then the default stop"). Each
      // attempt re-runs the whole step (assertions included), so a transient
      // failure can recover to PASS. flow != verdict: routing only chooses flow;
      // the step's reported result is the final attempt's.
      let stepReport = await runStepOnce();
      let attempts = 1;
      let routingDecision: RoutingDecision;
      while (true) {
        // Record this attempt's outputs so the routing selector can read the
        // step's own `$$steps.<id>.outputs.*` (and so the FINAL value lands in
        // the accumulator for later steps). Reached only for steps that ran.
        if (step.stepId) {
          stepOutputsById[step.stepId] = { outputs: stepReport.outputs ?? {} };
        }
        const routingContext = buildConditionContext({
          platform: context.platform,
          outputs: stepReport.outputs,
          steps: stepOutputsById,
        });
        routingDecision = await resolveStepRouting({
          status: stepReport.result,
          step,
          context: routingContext,
        });
        if (routingDecision.action !== "retry" || navigationStuck()) break;
        if (attempts > routingDecision.limit) {
          // Retries exhausted: re-resolve ignoring retry entries to get the
          // terminal action (a later entry, or the status default).
          routingDecision = await resolveStepRouting({
            status: stepReport.result,
            step,
            context: routingContext,
            skipRetry: true,
          });
          break;
        }
        const waitMs = computeRetryDelay(
          routingDecision.delay,
          routingDecision.backoff,
          attempts - 1
        );
        if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
        clog(
          "debug",
          `Retrying step (attempt ${attempts + 1}, limit ${routingDecision.limit})`
        );
        attempts++;
        stepReport = await runStepOnce();
      }
      // Record the total run count when the step was retried (additive — absent
      // for an un-retried step, so its report is byte-identical).
      if (attempts > 1) stepReport.attempts = attempts;
      // A navigation that outlived its `timeout` leaves the session stuck, and
      // any later step would queue behind it (ADR 01252). Stop the test
      // whatever the routing said, so the context retries on a fresh session.
      if (navigationStuck()) routingDecision = { action: "stop", scope: "test" };

      // Capture a post-step screenshot for autoScreenshot runs (final attempt
      // only). Applies to every step that drove a browser, native app, or
      // device, from the surface it drove (ADR 01177, DA1b; explicit
      // `screenshot` steps already produce an image); failed steps are
      // captured too — the failure frame is often the most useful. A capture
      // failure logs a warning, never fails.
      // Note: the filename derives from `stepIndex`, so a backward `goToStep`
      // re-visit of the same step overwrites the prior visit's image
      // (latest-visit-wins) — acceptable; the report's `visit` marks re-runs.
      // The synthetic autoRecord step isn't counted, so the first authored
      // step is `01-…`.
      const autoScreenshotDriver = activeDriver(browserSessions) ?? driver;
      const shotSurface = autoScreenshotEnabled
        ? autoScreenshotSurface({
            step,
            driver: autoScreenshotDriver,
            appSession,
            processRegistry,
            surfaceTracker,
          })
        : null;
      if (shotSurface) {
        const synthetic = context.steps.filter(isSyntheticAutoRecordStart).length;
        const capturedPath = await captureAutoScreenshot({
          config,
          driver: autoScreenshotDriver,
          spec,
          test,
          context,
          step,
          stepIndex: stepIndex - synthetic,
          stepCount: context.steps.length - synthetic,
          surface: shotSurface.surface,
          appSession,
          processRegistry,
          surfaceTracker,
        });
        if (capturedPath) stepReport.autoScreenshotPath = capturedPath;
      }

      // Recording checkpoints (ADR 01075): while a checkpoint-enabled
      // recording is active, capture a compare-only screenshot per handle
      // after every step (final attempt only, same placement rationale as
      // autoScreenshot — retry frames would poison the staged captures).
      // The record step's own post-step capture is the opening bookend.
      // The host is the ACTIVE session's driver — the same driver runStep
      // pushed the handle onto — falling back to the app session's host for
      // app-only contexts (which skip capture inside the helper: no browser
      // driver to capture with).
      // Recordings live per SESSION, so sweep every live session driver the
      // way stopAllRecordings does — not just the active one. A span started
      // on a second browser surface keeps its handle on that session's
      // driver; checking only the active session would silently capture
      // nothing for it. Each driver is both the host (whose recordings we
      // read) and the capture source, so a checkpoint always photographs the
      // surface its own recording is filming.
      for (const checkpointDriver of sessionDrivers(browserSessions, driver)) {
        await captureRecordingCheckpoints({
          config,
          driver: checkpointDriver,
          recordingHost: checkpointDriver,
          step,
          stepStatus: stepReport.result,
          stepIndex,
          stepCount: context.steps.length,
          testId: test.testId,
          appSession,
        });
      }

      pushStepReport(stepReport);

      // Apply the terminal routing decision. `continue` runs the next step; a
      // `stop` halts the remaining steps in this context (the step schema
      // allows only `stop: "test"`, ADR 01168);
      // `goToStep` jumps the cursor to the target step. flow != verdict: a
      // FAILed step routed `continue`/`goToStep` still leaves the test FAILed
      // via rollUpResults. EXCEPTION: a cleanup (`_fromAfter`) step never stops
      // execution — cleanup is best-effort and must not cascade-skip later
      // cleanup steps; its FAIL still counts in the rollup so failures surface.
      if (routingDecision.action === "stop" && !step._fromAfter) {
        stepExecutionFailed = true;
        // Name the failure when a FAIL stops the test (the
        // default onFail:stop); otherwise record that routing stopped it.
        stopReason =
          stepReport.result === "FAIL"
            ? "Skipped: a prior step failed."
            : "Skipped: a prior step stopped execution (routing).";
        i++;
      } else if (routingDecision.action === "goToStep") {
        const target = indexByStepId.get(routingDecision.stepId);
        if (target === undefined) {
          // An unknown target is a routing misconfiguration (e.g. a typo'd
          // stepId). Fail the step that routed so it can't silently report
          // green, then stop the rest of the context.
          failRoutedStep(missingStepReason(routingDecision.stepId));
          stepExecutionFailed = true;
          stopReason = `Skipped: routing \`goToStep\` target \`${routingDecision.stepId}\` doesn't exist.`;
          i++;
        } else {
          i = target; // JUMP (no stepExecutionFailed — flow != verdict)
        }
      } else {
        i++; // continue
      }
    }

    // Stop every recording still active at the end of the context (the
    // synthetic autoRecord capture plus any explicit record steps the author
    // didn't stop). An authored one's stop is an ordered stopRecord step
    // report; the synthetic one's merges into the context's autoRecording.
    // Recordings live per session, so sweep every registered driver — and the
    // app session's recordingHost, which holds app-only-context recordings.
    for (const d of sessionDrivers(browserSessions, driver)) {
      await stopAllRecordings({ config, context, driver: d, contextReport, pushStepReport });
    }
    if (appSession?.recordingHost.state.recordings.length) {
      await stopAllRecordings({
        config,
        context,
        driver: appSession.recordingHost,
        contextReport,
        pushStepReport,
      });
    }

    // Mid-run session-death detection for the `retries` context-retry policy.
    // A dead session's step FAIL is indistinguishable from a real assertion FAIL
    // at the result level (handlers catch driver errors and return FAIL), so if
    // any step failed we probe the session directly here — while it is still
    // registered, before the finally tears it down. A dead session means the
    // FAIL is spurious and the whole context can be retried on a fresh session; a
    // live session means the FAIL is real and stands. Recording sweeps already
    // ran above, so the probe never races an in-flight capture. A failed
    // automatic stop counts: its report is the context's autoRecording.
    if (contextResultSources(contextReport).some((s) => s.result === "FAIL")) {
      // Collect EVERY session the context holds — a multi-surface browser
      // context plus an app session — not just the first, so a dead app/native
      // session behind a live browser (or vice versa) is still caught. Which of
      // these each check applies to differs, and classifyContextRetry owns that
      // distinction. Primary session first (Map values() is insertion-ordered).
      const probeDrivers = sessionDrivers(browserSessions, driver);
      if (appSession?.recordingHost) probeDrivers.push(appSession.recordingHost);
      // Which sessions each probe applies to, and how they rank, lives in
      // classifyContextRetry so it can be unit tested without a real context.
      // A dead session is the silent case: it needs no explanation beyond the
      // retry warning the wrapper already logs. The alive-but-unusable cases do,
      // because "the session responded and we retried anyway" is otherwise
      // surprising in a log.
      const retryReason = await classifyContextRetry(probeDrivers, {
        navigated: goToTargets.length > 0,
        aboutBlankIsInitial: !goToTargets.includes("about:blank"),
      });
      if (retryReason) {
        sessionDiedMidRun = true;
        if (retryReason === "page-broken") {
          clog(
            "debug",
            "Context session is alive but on a browser error page; treating it as a broken context for retry."
          );
        } else if (retryReason === "navigation-timed-out") {
          clog(
            "debug",
            "Context navigation outlived its goTo `timeout`; retrying on a fresh session."
          );
        } else if (retryReason === "unnavigated") {
          clog(
            "debug",
            "Context session is alive but still on its initial blank document (never navigated); treating it as a broken context for retry."
          );
        }
      }
      if (
        !sessionDiedMidRun &&
        probeDrivers.length > 0 &&
        logLevelEnabled(config, "debug") &&
        typeof probeDrivers[0].getUrl === "function"
      ) {
        // Diagnostic for whatever live-session modes remain uncovered: log the
        // page URL of a live-session FAIL that was NOT retried. This is how the
        // long-running `windows-chrome` flake was characterized — every
        // occurrence, across both the recording and nav-capture bundles, logged
        // `url=data:,`, which ADR 01084 now retries. What's left for it to catch
        // is the same-URL-blank mode (page blanks without changing URL), which
        // stays unretried because it can't be told apart from a genuine
        // element-not-found on a correctly-loaded page.
        try {
          clog(
            "debug",
            `Context FAILed on a live, non-error-page session (url=${await probeDrivers[0].getUrl()}); not retried.`
          );
        } catch {
          /* best-effort diagnostic */
        }
      }
    }
  } finally {
    // Safety net: if the context threw before the normal sweep above, recordings
    // are still active. Stop them now — while the driver session is still alive
    // (the deleteSession below would otherwise kill the browser/ffmpeg capture
    // and leak the process). On the normal path the set is already empty, so
    // this is a no-op. Best-effort: a stop failure here must not mask the
    // original error.
    try {
      // On the normal path the step loop above already drained every recording,
      // so this is a no-op; it only does work when the context threw before the
      // in-loop sweep, finalizing recordings before deleteSession kills them.
      for (const d of sessionDrivers(browserSessions, driver)) {
        await stopAllRecordings({ config, context, driver: d, contextReport, pushStepReport });
      }
      if (appSession?.recordingHost.state.recordings.length) {
        await stopAllRecordings({
          config,
          context,
          driver: appSession.recordingHost,
          contextReport,
          pushStepReport,
        });
      }
    } catch (error: any) {
      clog("error", `Failed to stop recordings during cleanup: ${error?.message ?? error}`);
    }
    // The test is over: restore its request mocks (ADR 01225). Best-effort.
    for (const d of sessionDrivers(browserSessions, driver)) await restoreMocks(d);
    // Close every session still registered (the default driver registers at
    // start, so the sweep covers it; sessions a closeSurface step already
    // ended are gone from the registry). In a finally so an unexpected throw
    // can't leak sessions while sibling contexts keep running.
    // A session left open (a failed delete) must keep a pooled iOS app server
    // from being reused: the mobile-web session runs on it (ADR 01115).
    let sessionsClosed = true;
    if (browserSessions) {
      sessionsClosed = await sweepSessions(browserSessions);
    } else if (driver) {
      // Registry creation is unconditional after a driver starts, so this
      // fallback only runs if the start path threw between the two.
      try {
        await driver.deleteSession();
      } catch (error: any) {
        sessionsClosed = false;
        clog("error", `Failed to delete driver session: ${error.message}`);
      }
    }
    if (appSession && !sessionsClosed) appSession.sessionLeftOpen = true;
    // Tear down app surfaces: close every remaining app session (the driver
    // terminates apps it launched) and stop the app Appium server. Tree-kill
    // in callback form so the server process is actually gone before the
    // context returns (mirrors the run-level killTree closure in runSpecs).
    if (appSession) {
      try {
        await teardownAppSession(
          appSession,
          (pid) =>
            new Promise<void>((resolve) => {
              if (!pid) return resolve();
              try {
                kill(pid, "SIGTERM", () => resolve());
              } catch {
                resolve();
              }
            })
        );
      } catch (error: any) {
        clog("error", `Failed to tear down app surfaces: ${error?.message ?? error}`);
      }
    }
    // Return the Appium server to the pool for the next queued context. Always
    // runs (even on the driver-start-failure early return) so a port can't
    // leak out of the pool and starve later contexts.
    if (appiumPort !== undefined && appiumPool) {
      appiumPool.release(appiumPort);
    }
  }

  contextReport.result = rollUpResults(contextResultSources(contextReport));
  // Layer 5: a context that ran on a fallback engine is annotated so the
  // substitution is never silent. When the requested engine was explicitly
  // pinned and the run otherwise passed, downgrade PASS → WARNING so a degraded
  // run isn't reported as a clean success. An auto-selected browser keeps PASS.
  if (fellBackNote) {
    if (fellBackPinned && contextReport.result === "PASS") {
      contextReport.result = "WARNING";
    }
    contextReport.resultDescription = contextReport.resultDescription
      ? `${fellBackNote} ${contextReport.resultDescription}`
      : fellBackNote;
  }
  // Internal hint for runContextWithRetries — a FAIL whose session died mid-run
  // is retryable. Non-enumerable so it never leaks into the serialized report,
  // and only set on the retryable case so the wrapper's check is a plain read.
  if (contextReport.result === "FAIL" && sessionDiedMidRun) {
    Object.defineProperty(contextReport, "_sessionDied", {
      value: true,
      enumerable: false,
      configurable: true,
    });
  }
  return contextReport;
}

// Context fields runContext mutates non-idempotently: `openApi` appends the
// config's definitions, and `browser` narrows to a fallback engine/headless
// mode. A retry re-invokes runContext, so these are snapshotted and restored
// before each attempt (`__display`/`__displaySize` too, so a retry re-resolves
// them rather than reusing a stale display) — everything else runContext derives
// fresh (contextReport is rebuilt each call; step IDs assign idempotently).
const RUN_CONTEXT_MUTATED_KEYS = ["openApi", "browser", "__display", "__displaySize"];

// SHALLOW clone — one level. Sufficient for the current RUN_CONTEXT_MUTATED_KEYS
// (`openApi` entries are appended, never mutated in place; `browser`/`__display*`
// are flat). If a future mutated field nests a value that runContext mutates *in
// place*, the snapshot and the live context would share that nested reference and
// restore wouldn't protect it — deepen this (or that key's snapshot) then.
function cloneMutable(value: any): any {
  if (Array.isArray(value)) return [...value];
  if (value && typeof value === "object") return { ...value };
  return value;
}

// Runs a context and retries the WHOLE context on a fresh session when its
// session dies mid-run — an early step passes, then a later step fails on a
// now-dead session (WebDriver ECONNREFUSED / invalid session id, or an element
// that can't be found because the DOM is dead). Bounded by the resolved
// `retries` policy (config/context, default 1). Detection is runContext's active
// liveness probe, surfaced as the non-enumerable `_sessionDied` flag on a FAIL
// report, so a live-session assertion FAIL is NEVER retried — a real bug still
// fails all attempts. Retrying re-invokes runContext, which re-runs setup,
// re-provisions every session, and restarts recordings cleanly; the job keeps
// its concurrency slot and any exclusive resource (display / native-app-driver /
// android-emulator), so only the Appium pool port churns. `runContextFn` is
// injectable for unit testing. Exported for that test.
async function runContextWithRetries(
  args: any,
  runContextFn: (a: any) => Promise<any> = runContext,
  // Backoff before each retry. Injectable so unit tests pass `() => 0` instead
  // of paying the real 500ms-per-attempt sleep.
  delayMs: (attempt: number) => number = (attempt) => 500 * (attempt + 1)
): Promise<any> {
  const { context, config } = args;
  // Time each attempt here rather than inside runContext: runContext has a
  // dozen exits (eleven early `requires`/preflight SKIPPED returns plus the
  // normal one), and this wrapper is its only caller, so one clock here stamps
  // every one of them. A retried context keeps the FINAL attempt's elapsed
  // time — the attempt the reported `result` describes (ADR 01083).
  const timedRunContext = async (a: any) => {
    const start = Date.now();
    const report = await runContextFn(a);
    if (report && typeof report === "object") {
      report.startedAt = new Date(start).toISOString();
      report.durationMs = Date.now() - start;
    }
    return report;
  };
  const retries = resolveRetryPolicy({ context, config });
  if (!(retries > 0)) return timedRunContext(args);

  // Snapshot the non-idempotent context fields so each retry starts from the
  // originally-requested state instead of the prior attempt's narrowed one.
  const had: Record<string, boolean> = {};
  const snapshot: Record<string, any> = {};
  for (const key of RUN_CONTEXT_MUTATED_KEYS) {
    had[key] = key in context;
    if (had[key]) snapshot[key] = cloneMutable(context[key]);
  }
  const restore = () => {
    for (const key of RUN_CONTEXT_MUTATED_KEYS) {
      if (!had[key]) delete context[key];
      else context[key] = cloneMutable(snapshot[key]);
    }
  };

  let report: any;
  let attempt = 0;
  // Preflight warnings from the attempts so far. A retry's preflight finds
  // what an earlier attempt installed or built (the Android toolchain,
  // WebDriverAgent), so it warns about nothing. The report keeps them.
  let warnings: string[] = [];
  for (; ; attempt++) {
    report = await timedRunContext(args);
    if (report && typeof report === "object") {
      warnings = [...new Set([...warnings, ...(report.warnings ?? [])])];
      if (warnings.length) report.warnings = warnings;
    }
    const retryable = report?.result === "FAIL" && report?._sessionDied === true;
    if (!retryable || attempt >= retries) break;
    log(
      config,
      "warning",
      `Context '${context?.contextId}' session died mid-run; retrying on a fresh session (attempt ${attempt + 2} of ${retries + 1}).`
    );
    restore();
    // Linear backoff (mirrors driverStart's session-creation retry) so a
    // transient runner blip has a moment to clear before the fresh session.
    await new Promise((resolve) => setTimeout(resolve, delayMs(attempt)));
  }
  // Surface how many retries were spent, so a report consumer can tell a clean
  // PASS from one recovered after a mid-run session death (the warning log alone
  // isn't machine-readable). Stamped only when a retry actually happened.
  if (attempt > 0 && report && typeof report === "object") {
    report.retries = attempt;
  }
  return report;
}

// Every live session driver in the context, falling back to the lone default
// driver when no registry exists (driver-start throw, or a driverless
// context). Recording sweeps iterate this — recordings live per session.
function sessionDrivers(
  registry: BrowserSessionRegistry | undefined,
  fallback: any
): any[] {
  // A live registry is the source of truth: its sessions are exactly the open
  // drivers. An EMPTY-but-present registry means every session was explicitly
  // closed (closeSurface, which refuses while a recording is active), so the
  // default driver is already deleted AND no recording can be pending — return
  // nothing rather than sweep a dead session. The fallback is only for a
  // context that never built a registry (driverless, or a driver-start throw).
  if (registry) {
    return [...registry.sessions.values()].map((s) => s.driver);
  }
  return fallback ? [fallback] : [];
}

// Stop every recording still active on the driver, pushing an ordered
// stopRecord step report for each, except the synthetic autoRecord recording,
// whose stop merges into the context's autoRecording (ADR 01179). Drains the
// per-context stack (LIFO) by
// synthesizing `{ stopRecord: true, __stopAny: true }` steps — `__stopAny`
// lets the generic stop also end the synthetic autoRecord recording (a plain
// user `stopRecord: true` deliberately skips it). Each stop removes its handle
// even on failure, so the loop always makes progress; an explicit iteration
// cap is a belt-and-suspenders guard against a handle that somehow refuses to
// drop. Each synthesized stop is isolated so one failure doesn't abort the
// rest. Safe to call when nothing is active (no-op).
async function stopAllRecordings({
  config,
  context,
  driver,
  contextReport,
  pushStepReport = (rep: any) => contextReport.steps.push(maskDeep(rep)),
}: {
  config: any;
  context: any;
  driver: any;
  contextReport: any;
  pushStepReport?: (rep: any) => void;
}): Promise<void> {
  if (!Array.isArray(driver?.state?.recordings)) return;
  let guard = driver.state.recordings.length + 1;
  while (driver.state.recordings.length > 0 && guard-- > 0) {
    const next = selectRecordingToStop(driver.state.recordings, true, {
      includeSynthetic: true,
    });
    const stopRecordStep: any = {
      stopRecord: true,
      __stopAny: true,
      description: "Stopping recording",
      stepId: randomUUID(),
    };
    // These sweep steps really execute, so they carry a measured duration
    // rather than the Phase-3 zero default. Timed in both the success and the
    // failure path, so a stop that hangs before throwing still shows its cost.
    const stopStart = Date.now();
    try {
      const stepResult = await runStep({
        config,
        context,
        step: stopRecordStep,
        driver,
        options: { openApiDefinitions: context.openApi || [] },
      });
      stepResult.result = stepResult.status;
      stepResult.resultDescription = stepResult.description;
      delete stepResult.status;
      delete stepResult.description;
      // Don't leak the internal routing marker into the report.
      delete stopRecordStep.__stopAny;
      if (next?.synthetic) {
        const { result, resultDescription, outputs = {} } = stepResult;
        const metadata = ["format", "duration", "width", "height", "fps"].filter((key) => outputs[key] !== undefined);
        mergeAutoRecording(contextReport, {
          result,
          resultDescription,
          ...(outputs.recordingPath ? { recordingPath: runRelativePath(config, outputs.recordingPath) } : {}),
          ...Object.fromEntries(metadata.map((key) => [key, outputs[key]])),
        });
        continue;
      }
      pushStepReport({
        ...stopRecordStep,
        ...stepResult,
        startedAt: new Date(stopStart).toISOString(),
        durationMs: Date.now() - stopStart,
      });
    } catch (error: any) {
      // A throw from runStep would otherwise strand the remaining handles.
      // Drop the top handle so the loop can't spin, and record the failure.
      delete stopRecordStep.__stopAny;
      driver.state.recordings.pop();
      const failure = `Couldn't stop recording. ${error?.message ?? error}`;
      if (next?.synthetic) {
        // A defaulted recording never fails a test, even when its stop throws.
        mergeAutoRecording(
          contextReport,
          next.defaulted
            ? { result: "SKIPPED", resultDescription: defaultedStopSkip(failure) }
            : { result: "FAIL", resultDescription: failure }
        );
        continue;
      }
      pushStepReport({
        ...stopRecordStep,
        result: "FAIL",
        resultDescription: failure,
        startedAt: new Date(stopStart).toISOString(),
        durationMs: Date.now() - stopStart,
      });
    }
  }
}

// Make a step its effective form, the one validate() returns: shorthand
// expanded and defaults filled (ADR 01167). In place, so the report that spreads
// this step echoes it and the runner's markers (`__autoRecord`, the hidden
// `_fromAfter`) survive. An invalid step stays as it is; its handler says why.
// validate() leaves a whole-variable action, such as `"goTo": "$NAV"`, as
// authored, because the variable can hold the whole action object. After
// substitution, `substituted` normalizes one that's left, an unset variable, as
// text. That second, literal pass is on purpose. A variable that resolved was
// normalized by the first pass, and every pass is idempotent, so the second
// changes only an unset variable's text.
function useEffectiveStep(step: any, { substituted = false } = {}) {
  const authored = Object.fromEntries(Object.entries(step).filter(([key]) => !key.startsWith("__")));
  const validation = validate({ schemaKey: "step_v3", object: authored });
  if (!validation.valid) return;
  if (substituted) normalize("step_v3", validation.object, { literal: true });
  Object.assign(step, validation.object);
}

// Place a capture's relative path under its `directory`, else outputDir, in
// place (ADR 01173). That's a file the normalizer named for its step, or a path
// with no spec file behind it: a path written in a spec file is already
// absolute. A URL stays. A path or directory with a `$VAR` in it waits: the
// pass before substitution would bake the variable's name into an absolute
// path that the pass after it then skips. One still unset after substitution
// stays relative, and the handler reports it.
function placeCapturePaths(step: any, config: any) {
  for (const capture of [step.screenshot, step.record]) {
    const file = capture?.path;
    if (typeof file !== "string" || path.isAbsolute(file) || /^https?:\/\//i.test(file)) continue;
    if (hasVariable(file) || hasVariable(capture.directory)) continue;
    // A spec file's `directory` is already absolute (resolvePaths ran during
    // detection), so path.resolve drops outputDir and the file goes in that
    // directory. outputDir applies only when `directory` is unset or relative: a
    // runner-named capture, or a getRunner() step. An unset `directory` is an
    // empty segment, which path.resolve skips.
    capture.path = path.resolve(config?.outputDir ?? ".", capture.directory ?? "", file);
  }
}

// Run a specific step
async function runStep({
  config = {},
  context = {},
  step,
  driver,
  metaValues = {},
  options = {},
  processRegistry,
  appSession,
  surfaceTracker,
}: {
  config?: any;
  context?: any;
  step: any;
  driver: any;
  metaValues?: any;
  // The context's artifact folders, resolved lazily. Without `downloadsDir`,
  // a `checkFile` `download` step skips (ADR 01231).
  options?: {
    screenshotsDir?: () => string;
    downloadsDir?: () => string;
    [key: string]: any;
  };
  processRegistry?: Map<string, any>;
  appSession?: AppSessionState;
  surfaceTracker?: ActiveSurfaceTracker;
}): Promise<any> {
  let actionResult: any;
  // Load values from environment variables, except in conditions: the step's
  // `if` and `assertions`, and its routing entries' `if`. Those bind variables
  // as data when they're evaluated (ADR 01264); splicing a raw value in here
  // would let it run as code.
  const conditions: Array<[any, string, any]> = [];
  const holdCondition = (owner: any, key: string) => {
    // Detach the value, so `replaceEnvs` never walks it: it rewrites arrays in
    // place, and a self-referencing variable would recurse without end.
    if (owner && typeof owner === "object" && key in owner) {
      conditions.push([owner, key, owner[key]]);
      delete owner[key];
    }
  };
  holdCondition(step, "if");
  holdCondition(step, "assertions");
  for (const key of ["onPass", "onFail", "onWarning", "onSkip"]) {
    if (Array.isArray(step?.[key])) step[key].forEach((entry: any) => holdCondition(entry, "if"));
  }
  // A live shell expands its own variables (ADR 01265). replaceEnvs still
  // walks these fields, which registers what it substitutes for masking, and
  // then they get their authored text back.
  const liveShellFields: [any, string, any][] = [];
  for (const action of ["runShell", "runCode"]) {
    const payload = step?.[action];
    if (payload && typeof payload === "object" && payload.surface !== undefined) {
      for (const key of ["command", "args", "code"]) {
        if (key in payload) liveShellFields.push([payload, key, structuredClone(payload[key])]);
      }
    }
  }
  try {
    step = replaceEnvs(step);
  } finally {
    for (const [owner, key, condition] of conditions) owner[key] = condition;
    for (const [owner, key, authored] of liveShellFields) owner[key] = authored;
  }
  // Not a redundant re-validation. validate() leaves a whole-variable value such
  // as "goTo": "$URL" as authored, so this pass normalizes it now that it's
  // substituted. It also normalizes the authored steps getRunner() callers pass.
  useEffectiveStep(step, { substituted: true });
  placeCapturePaths(step, config);
  if (typeof step.click !== "undefined") {
    actionResult = await clickElement({
      config: config,
      step: step,
      driver: driver,
      appSession,
      processRegistry,
      surfaceTracker,
    });
  } else if (typeof step.dragAndDrop !== "undefined") {
    actionResult = await dragAndDropElement({
      config: config,
      step: step,
      driver: driver,
    });
  } else if (typeof step.checkLink !== "undefined") {
    actionResult = await checkLink({ config: config, step: step });
  } else if (typeof step.checkFile !== "undefined") {
    actionResult = await checkFile({
      config,
      step,
      driver,
      context,
      downloadsDir: options?.downloadsDir,
    });
  } else if (typeof step.find !== "undefined") {
    actionResult = await findElement({ config: config, step: step, driver, appSession, processRegistry, surfaceTracker });
  } else if (typeof step.stopRecord !== "undefined") {
    actionResult = await stopRecording({
      config: config,
      step: step,
      // App-only contexts keep recordings on the app session's host.
      driver: driver ?? appSession?.recordingHost,
    });
  } else if (typeof step.goTo !== "undefined") {
    actionResult = await goTo({ config: config, step: step, driver: driver });
  } else if (typeof step.loadVariables !== "undefined") {
    actionResult = await loadVariables({ step: step });
  } else if (typeof step.saveCookie !== "undefined") {
    actionResult = await saveCookie({
      config: config,
      step: step,
      driver: driver,
    });
  } else if (typeof step.loadCookie !== "undefined") {
    actionResult = await loadCookie({
      config: config,
      step: step,
      driver: driver,
    });
  } else if (typeof step.mockRequest !== "undefined") {
    actionResult = await mockRequest({
      config,
      step,
      driver,
      browserName: context?.browser?.name,
      hasBidi,
    });
  } else if (typeof step.upload !== "undefined") {
    actionResult = await upload({ config, step, driver, appSession, processRegistry, surfaceTracker });
  } else if (typeof step.saveState !== "undefined") {
    actionResult = await saveState({ config, step, driver });
  } else if (typeof step.loadState !== "undefined") {
    actionResult = await loadState({ config, step, driver });
  } else if (typeof step.httpRequest !== "undefined") {
    actionResult = await httpRequest({
      config: config,
      step: step,
      openApiDefinitions: options?.openApiDefinitions,
    });
  } else if (typeof step.record !== "undefined") {
    // App-only contexts have no browser driver: recordings live on the app
    // session's recordingHost (same `.state.recordings` shape) instead.
    // Threaded into startRecording too, so its already-recording dedupe
    // checks consult the same store this block pushes into.
    const recordingHost = driver ?? appSession?.recordingHost;
    actionResult = await startRecording({
      config: config,
      context: context,
      step: step,
      driver: driver,
      recordingHost,
      appSession,
    });
    // Push the started recording onto the per-context stack so several can
    // overlap. Carry the step's `id`/`name` so a later stopRecord can target
    // it (by name) and end-of-context cleanup can identify the synthetic one.
    if (actionResult.recording && !recordingHost) {
      // Defensive: no driver session AND no app session — nowhere to track
      // the handle, so the end-of-context sweep could never stop it. Kill
      // the capture now and FAIL loudly rather than leak the process.
      try {
        actionResult.recording.process?.kill?.();
      } catch {
        // best-effort
      }
      delete actionResult.recording;
      if (step.__autoRecord) {
        // Backstop for a handle startRecording returns without spawning (a
        // phantom span): with no session, the automatic recording is SKIPPED
        // (ADR 01177); an authored `record` still FAILs.
        actionResult.status = "SKIPPED";
        actionResult.description = NO_SESSION_SKIP;
      } else {
        actionResult.status = "FAIL";
        actionResult.description =
          "A recording started with no driver session or app session to own it; it was stopped. This context cannot record.";
      }
    } else if (actionResult.recording) {
      if (!Array.isArray(recordingHost.state.recordings))
        recordingHost.state.recordings = [];
      const handle = actionResult.recording;
      handle.id = handle.id ?? randomUUID();
      handle.name = handle.name ?? recordStepName(step.record);
      // Recording checkpoints (ADR 01075): resolve the step's `checkpoints`
      // field once, here, where the handle and its target path are both at
      // hand — the post-step hook and stopRecord read the resolved config
      // off the handle. resolveCheckpointsConfig returns null for every
      // record form without a checkpoints field (string/boolean included),
      // so `null` is the single "disabled" encoding. `overwrite` rides along
      // for stopRecord's aboveVariation staging/promote decision (ADR 01078).
      handle.overwrite = (step.record as any)?.overwrite;
      handle.verify = (step.record as any)?.verify;
      if (handle.targetPath) {
        handle.checkpoints = resolveCheckpointsConfig({
          record: step.record,
          targetPath: handle.targetPath,
          handleId: handle.id,
        });
      }
      if (step.__autoRecord) {
        handle.synthetic = true;
        // Desktop app-only context: no window exists yet to crop to. Mark the
        // handle so the first app surface to open late-binds its window rect
        // as the crop (startAppSurface), scoping the capture to the app under
        // test. Mobile contexts don't crop — their pending handles late-START
        // the device recording instead (appium-pending).
        if (
          !driver &&
          appSession &&
          !isMobileTargetPlatform(context?.platform)
        ) {
          handle.pendingAppWindowCrop = true;
        }
      }
      recordingHost.state.recordings.push(handle);
      // The host owns the live handle now. Take it off the result, which the
      // step loop logs as JSON and reports: a device handle holds its driver,
      // and on a mobile-web context that driver is this host, so the two
      // point at each other (issue #1007). Like `rawElement` below.
      delete actionResult.recording;
    }
  } else if (typeof step.runCode !== "undefined") {
    actionResult = await runCode({ config: config, step: step, driver, processRegistry, env: contextToolchainEnv.get(context) });
  } else if (typeof step.runBrowserScript !== "undefined") {
    actionResult = await runBrowserScript({
      config: config,
      step: step,
      driver: driver,
    });
  } else if (typeof step.runShell !== "undefined") {
    actionResult = await runShell({ config: config, step: step, driver, processRegistry, env: contextToolchainEnv.get(context) });
  } else if (typeof step.closeSurface !== "undefined") {
    actionResult = await closeSurface({ config: config, step: step, driver, processRegistry, appSession });
  } else if (typeof step.startSurface !== "undefined") {
    {
      // Multi-surface Phase 6: startSurfaceStep dispatches app / browser /
      // process descriptors (and the parallel array form). The app lane
      // FAILs per descriptor when no app session was preflighted; browser
      // descriptors ride the context's session registry via `driver`.
      actionResult = await startSurfaceStep({
        config: config,
        step: step,
        appSession,
        driver,
        processRegistry,
        surfaceTracker,
        env: contextToolchainEnv.get(context),
        platform: context?.platform ?? "",
        serverDeps: {
          startServer: async (appiumEntry: string, appiumHome: string) => {
            // APPIUM_HOME points the server at the node_modules that holds
            // the native driver (shim or runtime cache). The preflight has
            // already invalidated a stale extensions manifest there, so the
            // server's startup scan discovers the driver. On Android the
            // UiAutomator2 driver locates adb/emulator through ANDROID_HOME /
            // ANDROID_SDK_ROOT, so pass the resolved SDK root too.
            const env: Record<string, string> = { APPIUM_HOME: appiumHome };
            if (appSession?.androidSdkRoot) {
              env.ANDROID_HOME = appSession.androidSdkRoot;
              env.ANDROID_SDK_ROOT = appSession.androidSdkRoot;
            }
            // iOS device recording: the XCUITest driver's
            // startRecordingScreen shells out to a bare `ffmpeg` on the
            // server's PATH for encoding, and hosted runners don't reliably
            // ship one. Put the bundled @ffmpeg-installer binary's directory
            // first. Best-effort — the session must start even when the
            // ffmpeg install isn't available (recording then SKIPs with
            // guidance).
            if (isMobileTargetPlatform(context?.platform) === "ios") {
              try {
                const ffmpegPath = await getFfmpegPath({
                  cacheDir: config?.cacheDir,
                });
                Object.assign(env, ffmpegPathEnv(ffmpegPath));
              } catch {
                /* best-effort */
              }
            }
            // Load only this platform's app driver (ADR 01117).
            const driverPackage = context?.platform
              ? APP_DRIVER_PLATFORMS[context.platform]?.driverPackage
              : undefined;
            const extraArgs = driverPackage
              ? useDriversArgs(appiumHome, [driverPackage])
              : [];
            const start = async () => {
              const server = await startAppiumServer(
                appiumEntry,
                config,
                undefined,
                env,
                extraArgs
              );
              return { port: server.port, process: server.process };
            };
            // iOS contexts share the run's pooled server for this exact launch
            // environment and argument list (ADR 01115); teardown releases it
            // via `release`. Deliberately a different key from the mobile-web
            // site: app servers also carry the ffmpeg PATH, so the two never
            // share a server.
            const pool = appSession?.appServerPool;
            if (pool) {
              return pool.acquire(JSON.stringify({ appiumEntry, env, extraArgs }), start);
            }
            return start();
          },
          startDriver: (capabilities: any, port: number) =>
            driverStart(capabilities, port, 2, {
              cacheDir: config?.cacheDir,
              log: (m) => log(config, "warning", m),
            }),
          // Mobile device acquisition (boot/create-and-boot, or reuse), bound
          // to the run-level registry stashed on the app session. Android uses
          // the emulator layer; iOS uses the simctl simulator layer. Both
          // return the same { entry:{name,udid} } | { skip } shape, so
          // startAppSurface's mobile branch stays uniform. Only set for a
          // mobile app session (which only exists on a capable host).
          /* c8 ignore start */
          acquireDevice: appSession?.androidDeviceDeps
            ? (desc: any) =>
                acquireDevice({
                  desc,
                  registry: appSession!.androidDeviceRegistry,
                  sdkRoot: appSession!.androidSdkRoot!,
                  deps: appSession!.androidDeviceDeps,
                })
            : appSession?.iosSimulatorDeps
              ? (desc: any) =>
                  acquireSimulator({
                    desc,
                    registry: appSession!.iosSimulatorRegistry,
                    deps: appSession!.iosSimulatorDeps,
                  })
              : undefined,
          /* c8 ignore stop */
        },
      });
    }
  } else if (typeof step.screenshot !== "undefined") {
    actionResult = await saveScreenshot({
      config: config,
      step: step,
      driver: driver,
      appSession,
      processRegistry,
      surfaceTracker,
      annotationTheme: options?.annotationTheme,
      screenshotsDir: options?.screenshotsDir,
    });
  } else if (typeof step.annotate !== "undefined") {
    actionResult = await annotate({
      config: config,
      step: step,
      driver: driver,
      annotationTheme: options?.annotationTheme,
    });
  } else if (typeof step.swipe !== "undefined") {
    actionResult = await swipeSurface({
      config: config,
      step: step,
      driver: driver,
      appSession,
      processRegistry,
      surfaceTracker,
    });
  } else if (typeof step.type !== "undefined") {
    actionResult = await typeKeys({
      config: config,
      step: step,
      driver: driver,
      processRegistry,
      appSession,
      surfaceTracker,
    });
  } else if (typeof step.wait !== "undefined") {
    actionResult = await wait({ step: step, driver: driver });
  } else {
    actionResult = {
      status: "FAIL",
      description: `Unknown step action: ${JSON.stringify(step)}`,
    };
  }
  // Re-inject anything we've drawn into the page after a navigation wiped it.
  // A fresh document has neither the synthetic cursor nor the annotation
  // layer, so both are re-mounted here rather than in `goTo` — every step that
  // can navigate lands on this hook.
  //
  // The `getUrl` guard skips the dance when `driver` is the app session's
  // recordingHost (a bare state holder, not a browser session). The condition
  // is broader than the recording check it started as: persistent annotations
  // must survive navigation whether or not a recording is running, since a
  // screenshot taken after a `goTo` should still show them.
  const persistedAnnotations: any[] = Array.isArray(driver?.state?.annotations)
    ? driver.state.annotations
    : [];
  const recordingActive = isRecordingActive(driver);
  if (
    (recordingActive || persistedAnnotations.length > 0) &&
    typeof driver?.getUrl === "function" &&
    // `getUrl` would queue behind a stuck navigate command (ADR 01252).
    !driver.state?.navigationTimedOut
  ) {
    const currentUrl = await driver.getUrl();
    if (currentUrl !== driver.state.url) {
      driver.state.url = currentUrl;
      if (recordingActive) await instantiateCursor(driver);
      if (persistedAnnotations.length > 0) {
        const kept = pruneExpired(persistedAnnotations, Date.now());
        driver.state.annotations = kept;
        try {
          // Re-mounted annotations are not "new", so they don't replay their
          // enter transition — a fade-in on every navigation would read as a
          // glitch in the recording.
          await renderLayer({
            config,
            driver,
            entries: kept,
            annotationTheme: options?.annotationTheme,
          });
        } catch {
          // Best-effort: losing the overlay after a navigation shouldn't turn
          // an otherwise-passing step into a failure. The next annotate step
          // re-renders from the same state.
        }
      }
    }
  }
  // Clean up actionResult outputs
  if (actionResult?.outputs?.rawElement) {
    delete actionResult.outputs.rawElement;
  }

  // Evaluate author-written custom assertions (`step.assertions`). Strictly
  // additive: with no usable `assertions` field this is a no-op and the
  // actionResult is byte-identical. Folds custom records into
  // actionResult.assertions and re-rolls actionResult.status. See
  // evaluateCustomAssertions for the execution-error -> SKIPPED and
  // implicit-FAIL short-circuit semantics.
  if (step.assertions && actionResult) {
    // Custom assertions are evaluated with an empty `steps` map (cross-step
    // `$$steps.*` is deferred), so a `$$steps.*` reference always fails closed —
    // turning a passing step into a FAIL with no explanation. Warn the author
    // (parity with the spec/test-scope `guardReferencesSteps` warning) rather
    // than letting the misuse silently fail the step.
    if (customAssertionsReferenceSteps(step)) {
      log(
        config,
        "warning",
        `Step '${step.stepId || "(unnamed)"}': a custom assertion references '$$steps.*', which is not available to custom assertions yet — the assertion will always fail closed (the step fails). Remove the '$$steps.*' reference or assert on '$$outputs.*' instead.`
      );
    }
    await evaluateCustomAssertions({
      step,
      actionResult,
      platform: context?.platform,
    });
  }

  // If variables are defined, resolve and set them
  if (step.variables) {
    await Promise.all(
      Object.keys(step.variables).map(async (key: string) => {
        const expression = step.variables[key];
        // Missing values stay literal, but a failed evaluation fails the step,
        // so later steps don't run with expression text as a value.
        try {
          process.env[key] = await resolveExpressionOrThrow({
            expression: expression,
            context: { ...metaValues, ...actionResult.outputs },
          });
          // Masked from here on when the run references it (ADR 01178).
          registerExport(key, process.env[key]);
        } catch (error: any) {
          // An earlier failure is the one that matters to the reader.
          if (actionResult.status !== "FAIL") {
            actionResult.description = `Couldn't set variable ${key}: ${error.message}`;
          }
          actionResult.status = "FAIL";
        }
      })
    );
  }
  return actionResult;
}

// Start one Appium server on a free port and resolve once it answers /status.
// Each concurrent runner gets its own server (own port) so parallel contexts
// never create sessions on the same Appium instance.
// Spawn an Appium server process WITHOUT waiting for readiness. Split out from
// startAppiumServer so the browser-pool startup (below) can spawn servers
// SERIALLY — preserving the findFreePort close-to-rebind race protection and
// avoiding a startup CPU spike — while OVERLAPPING their readiness polls. A
// single-server caller uses startAppiumServer, which spawns then awaits.
async function spawnAppiumServer(
  appiumEntry: string,
  config: any,
  display?: string,
  extraEnv?: Record<string, string>,
  // Extra CLI args for the server, e.g. the scoped `--allow-insecure`
  // chromedriver-autodownload opt-in for android mobile-web sessions.
  extraArgs?: string[],
  // Node args placed before the entry, e.g. the reuse watchdog (ADR 01125).
  nodeArgs?: string[]
): Promise<AppiumServer> {
  const port = await findFreePort();
  log(config, "debug", `Starting Appium on port ${port}`);
  // When a virtual display is supplied (Linux Xvfb recording), launch the
  // server with DISPLAY set so the browser it spawns (via chromedriver)
  // renders on that display — which is what ffmpeg x11grab then captures.
  // `extraEnv` overrides (e.g. APPIUM_HOME for the app-surface server, which
  // must be homed where the lazily-installed native driver lives).
  const env =
    display || extraEnv
      ? {
          ...process.env,
          ...(display ? { DISPLAY: display } : {}),
          ...(extraEnv ?? {}),
        }
      : process.env;
  const proc = spawn(
    process.execPath,
    [
      ...(nodeArgs ?? []),
      appiumEntry,
      "-a",
      "127.0.0.1",
      "-p",
      String(port),
      ...(extraArgs ?? []),
    ],
    {
      windowsHide: true,
      // Appium finds its drivers through APPIUM_HOME and its own module paths,
      // so cwd is incidental. An unknown package root (undefined) makes spawn
      // use process.cwd(), which still runs; failing here would only add a failure.
      cwd: packageRoot(),
      env,
    }
  );
  proc.on("error", (err: any) => {
    log(
      config,
      "warning",
      `Appium process error: ${err?.stack ?? err?.message ?? String(err)}`
    );
  });
  proc.stdout.on("data", () => {});
  proc.stderr.on("data", () => {});
  // Overlap webdriverio's ~350 ms import with Appium's boot (ADR 01135).
  prefetchHeavyDep("webdriverio", { cacheDir: config?.cacheDir });
  return { port, process: proc, display };
}

async function startAppiumServer(
  appiumEntry: string,
  config: any,
  display?: string,
  extraEnv?: Record<string, string>,
  // Extra CLI args for the server, e.g. the scoped `--allow-insecure`
  // chromedriver-autodownload opt-in for android mobile-web sessions.
  extraArgs?: string[]
): Promise<AppiumServer> {
  const server = await spawnAppiumServer(
    appiumEntry,
    config,
    display,
    extraEnv,
    extraArgs
  );
  try {
    await appiumIsReady(server.port, undefined, {
      pollMs: APPIUM_READY_POLL_MS,
    });
  } catch (error) {
    // appiumIsReady threw or timed out — the spawned child is still alive and
    // would leak (orphan process, port still bound). Tear it down before
    // propagating so subsequent runs don't trip on the stale state. Awaited
    // so the process is confirmed gone before this function returns control
    // to the caller.
    await killTree(server.process?.pid);
    throw error;
  }
  log(config, "debug", `Appium is ready on port ${server.port}.`);
  return server;
}

// Per-probe HTTP timeout for the Appium `/status` check. Bounds a single
// hung request so the overall readiness timeout can still fire; a healthy
// server answers in milliseconds.
const STATUS_PROBE_TIMEOUT_MS = 10000;

// Delay execution until Appium server is available. Probe `/status`
// IMMEDIATELY, then poll on a short 250ms interval until ready or the overall
// timeout — a server that is already up returns in ~one round-trip instead of
// paying a fixed leading 1s sleep (the old loop slept before its first probe).
// `probe`/`sleep` are injectable for hermetic unit tests; the overall timeout
// cap (default 120s) is unchanged.
async function appiumIsReady(
  port: number,
  timeoutMs: number = 120000,
  deps: {
    probe?: (port: number) => Promise<boolean>;
    sleep?: (ms: number) => Promise<void>;
    pollMs?: number;
  } = {}
) {
  const pollMs = deps.pollMs ?? 250;
  const probe =
    deps.probe ??
    (async (p: number) => {
      try {
        // Bound each probe: without a per-request timeout a hung /status
        // response would block this await indefinitely, and the overall
        // `timeoutMs` guard (checked only between probes) could never fire.
        const resp = await (await loadAxios()).get(`http://127.0.0.1:${p}/status`, {
          timeout: STATUS_PROBE_TIMEOUT_MS,
        });
        return resp.status === 200;
      } catch {
        return false;
      }
    });
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const start = Date.now();
  while (true) {
    if (await probe(port)) return true;
    if (Date.now() - start > timeoutMs) {
      throw new Error(
        `Appium server on port ${port} failed to start within ${timeoutMs / 1000} seconds`
      );
    }
    await sleep(pollMs);
  }
}

// Start the Appium driver specified in `capabilities`.
async function driverStart(
  capabilities: any,
  port: number,
  maxAttempts: number = 4,
  ctx: {
    cacheDir?: string;
    // Reports each failed attempt that gets retried (a hung iOS launch
    // otherwise shows as a silent stall up to the startup ceiling).
    log?: (message: string) => void;
    // Test seam for the WebDriver client.
    remote?: (options: any) => Promise<any>;
  } = {}
) {
  // Retryable session-creation failures (transient races/contention, plus the
  // client-side timeout abort for slow-startup native sessions) are enumerated
  // by isRetryableSessionError in ./utils.js. Retry those with linear backoff;
  // any other error is a real session-creation failure and propagates
  // immediately.
  const wdio = await loadHeavyDep<WdioModule>("webdriverio", { ctx });
  // The wdio client aborts the POST /session request after connectionRetryTimeout.
  // A cold native session can take far longer to create than the 2-minute
  // default: the first XCUITest session builds WebDriverAgent via xcodebuild
  // (several minutes on a fresh macOS runner), and Mac2 builds WebDriverAgentMac
  // similarly. Derive the client timeout from whatever slow-startup ceiling the
  // capabilities declared (wdaLaunchTimeout / wdaConnectionTimeout /
  // serverStartupTimeout) so the client waits as long as the driver was told to,
  // never below the 2-minute floor. Browser/Windows/Android sessions carry none
  // of these caps and keep the 2-minute default unchanged.
  const startupCeiling = Math.max(
    120000,
    Number(capabilities?.["appium:wdaLaunchTimeout"]) || 0,
    Number(capabilities?.["appium:wdaConnectionTimeout"]) || 0,
    Number(capabilities?.["appium:serverStartupTimeout"]) || 0
  );
  let lastError: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      // Chromium and Gecko sessions get a unique free driver port so
      // concurrent browser contexts never collide on chromedriver's fixed
      // default (9515) or geckodriver's lowest-free-in-range pick; see
      // withDriverPort (ADR 01039, 01105). A FRESH port is allocated per
      // attempt so a retryable ECONNREFUSED — the very rebind-race the Appium
      // path already retries — moves to a new free port instead of re-racing
      // the same one. Engines without a driver port skip the allocation and
      // keep a byte-identical wdio.remote payload.
      const attemptCaps = driverPortCapability(capabilities)
        ? withDriverPort(capabilities, await findFreePort())
        : capabilities;
      // Every attempt is reported to the reuse cache: a failed or abandoned
      // start may still register a session on this server, so it must not be
      // handed to a later run (ADR 01125).
      const settle = appiumServerCache.sessionStarting(port);
      // Start from a resolved promise so a synchronous throw still settles.
      const driver: any = await Promise.resolve().then(() => (ctx.remote ?? wdio.remote)({
        protocol: "http",
        hostname: "127.0.0.1",
        port,
        path: "/",
        logLevel: "error",
        capabilities: attemptCaps,
        connectionRetryTimeout: startupCeiling,
        waitforTimeout: 120000, // 2 minutes
        // webdriverio 10's `$` throws when a selector matches several
        // elements. Keep the documented first-match behavior (ADR 01143).
        strictSelectors: false,
      })).then(
        (d: any) => {
          settle(true);
          return d;
        },
        (e: any) => {
          settle(false);
          throw e;
        }
      );
      // Per-context mutable state. `recordings` lives here (not on config)
      // so concurrent contexts can't clobber each other's recordings. It is a
      // stack of active recording handles (LIFO) so several can overlap within
      // one context (e.g. an autoRecord full-context capture plus an explicit
      // record/stopRecord sub-section).
      //
      // Non-enumerable: with a BiDi socket open, webdriverio deep-clones the
      // live Browser on every `$` (via `_bidiHandler.client`), and this graph
      // (session registry, recording handles) overflows the stack (ADR 01219).
      Object.defineProperty(driver, "state", {
        value: { url: "", x: null, y: null, recordings: [] },
        writable: true,
        configurable: true,
        enumerable: false,
      });
      return driver;
    } catch (err: any) {
      lastError = err;
      if (!isRetryableSessionError(String(err && err.message), startupCeiling))
        throw err;
      if (attempt < maxAttempts) {
        const reason = String(err?.message ?? err).split("\n")[0];
        ctx.log?.(
          `Session start attempt ${attempt} of ${maxAttempts} failed (${reason}); retrying.`
        );
        await new Promise((r) => setTimeout(r, 500 * attempt));
      }
    }
  }
  throw lastError;
}

/**
 * Creates and returns a Chrome WebDriver instance with an Appium server.
 * This function is designed for use by external libraries that need a Doc Detective runner.
 *
 * @param {Object} options - Configuration options for the runner.
 * @param {Object} [options.config={}] - Doc Detective configuration object for logging.
 * @param {number} [options.width=1200] - Browser window width in pixels.
 * @param {number} [options.height=800] - Browser window height in pixels.
 * @param {boolean} [options.headless=true] - Whether to run browser in headless mode.
 * @returns {Promise<Object>} Object containing:
 *   - runner: WebDriver instance for browser automation
 *   - appium: Appium server process (advanced use; prefer cleanup() for termination)
 *   - cleanup: Async function to properly cleanup driver and Appium server
 *   - runStep: Function to execute Doc Detective test steps
 * @throws {Error} If Chrome is not available or driver initialization fails
 *
 * @example
 * const { runner, cleanup } = await getRunner({ headless: false });
 * try {
 *   await runner.url('https://example.com');
 *   // ... perform automation tasks
 * } finally {
 *   await cleanup();
 * }
 */
/**
 * Lazy-install the heavy npm runtime + browser binaries needed to drive
 * Chrome into the doc-detective cache. Mirrors the npm/browser set that
 * inferRuntimeNeeds() derives for a chrome browser step, and the
 * ensureBrowserInstalled calls the runTests pre-flight makes. Heavy deps are
 * imported dynamically so a pure HTTP/CLI consumer never loads them.
 */
// Bridge runtime modules' (msg, level) logger to core/utils.ts#log. Typed as
// Logger: its LogLevel has no "warn", which log() would drop.
function chromeRuntimeLogger(config: any): Logger {
  return (msg, level = "info") => log(config, level, msg);
}

/**
 * Install the npm half of the Chrome runtime, or reinstall any cached package
 * whose version no longer matches its pin. A no-op when the cache is current.
 */
async function refreshChromeNpmRuntime(config: any): Promise<void> {
  const { ensureRuntimeInstalled } = await import("../runtime/loader.js");
  await ensureRuntimeInstalled(
    ["webdriverio", "appium", "@puppeteer/browsers", "appium-chromium-driver"],
    { ctx: { cacheDir: config?.cacheDir }, deps: { logger: chromeRuntimeLogger(config) } }
  );
}

async function provisionChromeRuntime(config: any): Promise<void> {
  const { ensureBrowserInstalled } = await import("../runtime/browsers.js");
  const ctx = { cacheDir: config?.cacheDir };
  const logger = chromeRuntimeLogger(config);
  await refreshChromeNpmRuntime(config);
  await ensureBrowserInstalled("chrome", { ctx, deps: { logger } });
  await ensureBrowserInstalled("chromedriver", { ctx, deps: { logger } });
}

/**
 * Resolve the available-apps list with Chrome guaranteed present, lazy-
 * installing the browser runtime on a miss before giving up. This is the
 * runtime counterpart to the runTests pre-flight: it runs regardless of
 * DOC_DETECTIVE_AUTOINSTALL (that env var only governs the *eager* postinstall
 * download — first use should still self-provision). A provisioning failure
 * (e.g. offline) is swallowed so the caller sees the clear "not available"
 * error rather than a raw npm/network stack. Deps are injected for testing.
 *
 * @returns the available-apps array, with a chrome entry present.
 * @throws if chrome is still unavailable after a provisioning attempt.
 */
async function ensureChromeAvailable(
  config: any,
  deps: {
    detect: (config: any) => Promise<any[]>;
    provision: (config: any) => Promise<void>;
    /** Bring cached npm packages up to their pins when Chrome is already present. */
    refresh?: (config: any) => Promise<void>;
    invalidate: (config: any) => void;
    log?: (config: any, level: string, msg: string) => void;
  }
): Promise<any[]> {
  let availableApps = await deps.detect(config);
  if (availableApps.some((app: any) => app.name === "chrome")) {
    try {
      await deps.refresh?.(config);
    } catch (err: any) {
      // Offline or a failed install: the cached versions still run.
      deps.log?.(
        config,
        "warning",
        `Couldn't update the cached browser runtime, so this run uses the cached versions: ${
          err?.message ?? err
        }`
      );
    }
    return availableApps;
  }
  // Chrome not detected — attempt to provision it, then re-detect.
  deps.log?.(
    config,
    "info",
    "Chrome not detected; installing browser runtime (note: DOC_DETECTIVE_AUTOINSTALL=0 only suppresses the eager postinstall, not this first-use install)…"
  );
  try {
    await deps.provision(config);
  } catch (err: any) {
    deps.log?.(
      config,
      "warning",
      `Browser runtime auto-install failed: ${err?.message ?? err}`
    );
  } finally {
    // Always drop the memoized "no chrome" entry so the re-detect below is a
    // real re-scan: provisioning installs several assets and may have
    // partially succeeded even if it ultimately threw, so the cached empty
    // snapshot can't be trusted on either path. In `finally` (not the try
    // body) so a bug in `invalidate` surfaces on its own rather than being
    // mislabeled as a provisioning failure.
    deps.invalidate(config);
  }
  availableApps = await deps.detect(config);
  if (!availableApps.some((app: any) => app.name === "chrome")) {
    throw new Error(
      "Chrome browser is not available. Please ensure Chrome is installed and accessible."
    );
  }
  return availableApps;
}

/**
 * On-demand, per-context browser/driver install used by the runner when a
 * context's browser isn't yet available (e.g. Firefox declared but geckodriver
 * missing). Attempts to install every asset the browser needs, memoizing the
 * outcome in `installAttempts` so a failed (or no-op) attempt isn't repeated
 * for every later context that shares the browser. Like ensureChromeAvailable,
 * this self-provisions regardless of DOC_DETECTIVE_AUTOINSTALL (that env var
 * only governs the eager postinstall). Deps are injected for testing.
 *
 * @returns "installed" when all assets installed, "failed" when an install
 *   threw, or "notInstallable" for browsers with no installable asset (safari).
 */
async function ensureContextBrowserInstalled({
  browserName,
  config,
  installAttempts,
  deps,
  repair = false,
}: {
  browserName: string | undefined;
  config: any;
  installAttempts: Map<string, "installed" | "failed" | "notInstallable">;
  deps: {
    ensureBrowser: (asset: BrowserAssetName, options: any) => Promise<any>;
    log?: (config: any, level: string, msg: string) => void;
  };
  // Layer 3 self-heal: when the browser is unavailable or its session failed —
  // because a component is missing OR didn't install correctly — force a clean
  // reinstall of *every* required asset (the browser binary AND its driver), so
  // a partial/corrupt component of either kind is replaced and re-validated.
  // Repair only fires when something is already wrong, so re-downloading a
  // healthy component is an acceptable cost for a guaranteed-clean state.
  repair?: boolean;
}): Promise<"installed" | "failed" | "notInstallable"> {
  const key = (browserName ?? "<none>").toLowerCase();
  const cached = installAttempts.get(key);
  if (cached) return cached;

  const assets = requiredBrowserAssets(browserName);
  if (assets.length === 0) {
    installAttempts.set(key, "notInstallable");
    return "notInstallable";
  }

  const ctx = { cacheDir: config?.cacheDir };
  // Bridge runtime modules' (msg, level) logger to core/utils.ts#log, typed as
  // Logger like the one above.
  const logger: Logger = (msg, level = "info") => deps.log?.(config, level, msg);
  try {
    deps.log?.(
      config,
      "info",
      `Browser '${browserName}' is not available; attempting on-demand ${
        repair ? "repair" : "install"
      } of: ${assets.join(", ")}.`
    );
    for (const asset of assets) {
      // On repair, force every component (browser binary + driver) so a
      // present-but-broken one is replaced, not just installed-if-missing.
      await deps.ensureBrowser(asset, {
        ctx,
        deps: { logger },
        force: !!repair,
      });
    }
    installAttempts.set(key, "installed");
    return "installed";
  } catch (err: any) {
    deps.log?.(
      config,
      "warning",
      `On-demand install for '${browserName}' failed: ${err?.message ?? err}`
    );
    installAttempts.set(key, "failed");
    return "failed";
  }
}

async function getRunner(options: any = {}) {
  const environment = getEnvironment();
  const config = { ...options.config, environment };
  const width = options.width || 1200;
  const height = options.height || 800;
  const headless = options.headless !== false;

  // Get runner details, self-provisioning Chrome on a miss (see
  // ensureChromeAvailable) so a runner started without a pre-warmed cache
  // installs what it needs instead of failing.
  const runnerDetails = {
    environment,
    availableApps: await ensureChromeAvailable(config, {
      detect: (c: any) => getAvailableApps({ config: c }),
      provision: provisionChromeRuntime,
      refresh: refreshChromeNpmRuntime,
      invalidate: clearAppCache,
      log,
    }),
  };

  // Set Appium home directory
  setAppiumHome({ cacheDir: config?.cacheDir });

  // Start Appium server on a free ephemeral port. Same `node <entry>`
  // pattern as the runSpecs spawn above — see comment there.
  const appiumPort = await findFreePort();
  const appiumEntry = resolveHeavyDepPath("appium", { cacheDir: config?.cacheDir });
  if (!appiumEntry) {
    throw new Error(
      "appium is not installed. Run `doc-detective install runtime appium` to install it."
    );
  }
  const appium = spawn(
    process.execPath,
    [
      appiumEntry,
      "-a",
      "127.0.0.1",
      "-p",
      String(appiumPort),
      // Load only the desktop browser drivers (ADR 01117).
      ...useDriversArgs(
        process.env.APPIUM_HOME!,
        browserPoolDriverPackages(process.platform)
      ),
    ],
    {
      windowsHide: true,
      // As in spawnAppiumServer: cwd is incidental to Appium, so an unknown
      // package root (undefined) lets spawn use process.cwd() rather than fail.
      cwd: packageRoot(),
    }
  );
  // Without a listener an "error" event from spawn (e.g. ENOENT, EACCES)
  // would crash the process before appiumIsReady's timeout could surface
  // a meaningful failure.
  appium.on("error", (err: any) => {
    log(config, "warning", `Appium process error: ${err?.stack ?? err?.message ?? String(err)}`);
  });
  // Appium logs every command. Unread, its output fills the pipe and Appium
  // stops answering, a hundred or so commands in.
  appium.stdout?.on("data", () => {});
  appium.stderr?.on("data", () => {});
  prefetchHeavyDep("webdriverio", { cacheDir: config?.cacheDir }); // ADR 01135

  // Wait for Appium to be ready. Same kill-on-throw guard as in
  // runSpecs above — without it, a startup timeout would leave an
  // orphan Appium child holding the ephemeral port.
  try {
    await appiumIsReady(appiumPort, undefined, {
      pollMs: APPIUM_READY_POLL_MS,
    });
  } catch (error) {
    try {
      if (appium && appium.pid) kill(appium.pid);
    } catch {
      // best-effort cleanup; the parent error is what matters
    }
    throw error;
  }
  log(config, "debug", `Appium is ready for external driver on port ${appiumPort}.`);

  // Get Chrome driver capabilities
  const caps: any = getDriverCapabilities({
    runnerDetails: runnerDetails,
    name: "chrome",
    options: {
      width,
      height,
      headless,
    },
  });

  // Start the runner
  let runner: any;
  try {
    runner = await driverStart(caps, appiumPort, 4, { cacheDir: config?.cacheDir });
  } catch (error: any) {
    // If runner fails, attempt to set headless and retry
    try {
      log(
        config,
        "warning",
        "Failed to start Chrome runner. Retrying as headless."
      );
      caps["goog:chromeOptions"].args.push("--headless", "--disable-gpu");
      runner = await driverStart(caps, appiumPort, 4, { cacheDir: config?.cacheDir });
    } catch (error: any) {
      // If runner fails, clean up Appium and rethrow
      kill(appium.pid!);
      throw new Error(`Failed to start Chrome runner: ${error.message}`);
    }
  }

  // A fresh Chromium session starts parked on its initial blank document
  // (`data:,`) and sometimes stays there even though `url()` resolved, so the
  // navigation silently didn't take (ADR 01084, ADR 01088). Steps run through
  // `runStep` are covered by goTo's guard, but the documented way to drive this
  // runner is `await runner.url(...)` straight through WebdriverIO, which was
  // not: the caller got a blank page, and the failure surfaced later as an empty
  // title or a missing element with nothing pointing at the navigation. Guard
  // the session's own `url` command so every caller gets the same verification.
  guardBlankDocumentNavigation(runner, config);

  // Set window size
  try {
    await runner.setWindowSize(width, height);
  } catch (error: any) {
    log(config, "warning", `Failed to set window size: ${error.message}`);
  }

  // Create cleanup function
  const cleanup = async () => {
    try {
      if (runner) {
        await runner.deleteSession();
      }
    } catch (error: any) {
      log(config, "error", `Failed to delete runner session: ${error.message}`);
    }
    if (appium) {
      kill(appium.pid!);
    }
  };

  return { runner, appium, cleanup, runStep };
}
