import { validate } from "../../common/src/validate.js";
import { log, hasVariable, invalidStepMessage, holdViewportUnderSharingBar } from "../utils.js";
import { maskString } from "../masking.js";
import { instantiateCursor } from "./moveTo.js";
import {
  switchToSurface,
  registerOpenedHandle,
  seedWindowLead,
  deregisterHandle,
} from "./browserSurface.js";
import {
  resolveRecordPlan,
  safeContextId,
  browserCaptureTitle,
  browserDownloadDir,
  buildCaptureArgs,
  resolveCropGeometry,
  parseCaptureFrameSize,
  getFfmpegPath,
  detectMacScreenIndex,
  preflightKey,
  recordingFailureCause,
  detectX11ScreenSize,
} from "./ffmpegRecorder.js";
import { resolveAppSurfaceRef, ensureAppForeground } from "./appSurface.js";
import {
  resolveAppWindow,
  activeAppWindow,
  appWindowRect,
} from "./appWindows.js";
import { isMobileTargetPlatform } from "./mobilePlatform.js";
import { recordingCheckpointsEnabled } from "./recordingCheckpoints.js";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { FIRST_FRAME_TIMEOUT_MS, RECORDER_SETTLE_MS } from "./timing.js";

const NO_SESSION_SKIP =
  "Skipped: the context has no browser, app, or device session to record. Set `autoRecord: false` to turn off automatic recording.";

export { startRecording, NO_SESSION_SKIP };

// A thrown error's message, trimmed and without its final period, to quote
// inside a sentence.
function errorCause(error: any): string {
  return String(error?.message ?? error).trim().replace(/\.\s*$/, "");
}

// The cleanup for a start attempt in progress, set by the engine that needs one.
type Attempt = { abandon?: () => Promise<void> };

// How a headless browser's name reads in a message. Safari has no headless
// mode, so it never needs one.
const BROWSER_DISPLAY_NAMES: Record<string, string> = {
  chrome: "Chrome",
  firefox: "Firefox",
};

// `recordingHost` is where this context's recordings are tracked: the browser
// driver's state when one exists, or the app session's recordingHost in
// app-only contexts. It is ONLY a state holder — `driver` remains the browser
// session used for crop geometry, cursor instantiation, and the browser
// engine, and stays undefined in app-only contexts so those paths skip.
// `appSession` resolves app-surface record targets (phase A7). `deps` is a
// test seam for the ffmpeg spawn path (same pattern as startAppSurface's
// serverDeps); production callers omit it.
async function startRecording(args: Parameters<typeof beginRecording>[0]) {
  // An engine throws only for a runtime fault: the user's input comes back as
  // a FAIL result, which isn't retried. So a throw gets one more clean start,
  // then fails this step, not the whole context (ADR 01262).
  // A failed attempt undoes what it changed before the next one, or before
  // the step fails: the browser engine sets `attempt.abandon` while it works.
  const attempt: Attempt = {};
  const tryStart = async () => {
    try {
      return await beginRecording({ ...args, attempt });
    } catch (error) {
      await attempt.abandon?.();
      attempt.abandon = undefined;
      throw error;
    }
  };
  let result: any;
  try {
    result = await tryStart();
  } catch (error: any) {
    log(
      args.config,
      "warning",
      `Couldn't start the recording, so it starts again. The recorder returned an error: ${errorCause(error)}.`
    );
    try {
      result = await tryStart();
    } catch (retryError: any) {
      const cause = errorCause(retryError);
      result = {
        status: "FAIL",
        description: `Couldn't start the recording. The recorder returned an error on both attempts: ${cause}.`,
      };
      log(args.config, "error", result.description);
    }
  }
  if (!args.step?.__autoRecordDefaulted) return result;
  // A recording autoRecord added while unset never fails a test: a start
  // failure after a passing preflight is SKIPPED, naming the off switch
  // (ADR 01177). An explicit `autoRecord: true` keeps the FAIL. The handle
  // remembers, so stopping it can't FAIL either (stopRecording).
  if (result.status === "FAIL") {
    result.status = "SKIPPED";
    result.description = `Skipped: couldn't start the automatic recording: ${recordingFailureCause(
      result.description
    )}. Set \`autoRecord: false\` to turn it off.`;
  } else if (result.recording) {
    result.recording.defaulted = true;
  }
  return result;
}

// The skip for a recording whose engine failed the run's preflight
// (ADR 01177, DA4), or null when it passed or never ran. Android device
// recordings answer to no check (preflightKey).
function preflightSkip(context: any, engine: string): string | null {
  const key = preflightKey(engine, context?.platform);
  const check = key ? context?.__recordingPreflight?.[key] : undefined;
  return check && check.ok === false
    ? `Skipped: ${check.reason}. To record, ${check.fix}, and rerun.`
    : null;
}

// Whether a screen capture is running in this context, on the recording's own
// session or on another browser session of the context. Only ffmpeg recordings
// count: the `browser` engine doesn't use the macOS screen-capture device.
function hasActiveScreenCapture(host: any): boolean {
  const sessions = [...(host?.state?.sessionRegistry?.sessions?.values?.() ?? [])];
  return [host, ...sessions.map((entry: any) => entry?.driver)].some(
    (owner: any) =>
      Array.isArray(owner?.state?.recordings) &&
      owner.state.recordings.some((r: any) => r?.type === "ffmpeg")
  );
}

async function beginRecording({
  config,
  context,
  step,
  driver,
  recordingHost,
  appSession,
  deps = {},
  attempt = {},
}: {
  config: any;
  context: any;
  step: any;
  driver: any;
  recordingHost?: any;
  appSession?: any;
  deps?: {
    spawn?: typeof spawn;
    getFfmpegPath?: (ctx: { cacheDir?: string }) => Promise<string>;
    platform?: string;
    firstFrameTimeoutMs?: number;
  };
  attempt?: Attempt;
}) {
  let result: any = {
    status: "PASS",
    description: "Started recording.",
  };

  const autoRecordStep = Boolean(step?.__autoRecord);
  // Validate step payload
  // `__autoRecord` and `__autoRecordDefaulted` are the runner's own markers,
  // and step_v3 rejects unknown keys.
  const authoredStep = Object.fromEntries(
    Object.entries(step).filter(([key]) => !key.startsWith("__"))
  );
  const isValidStep = validate({ schemaKey: "step_v3", object: authoredStep });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(authoredStep);
    return result;
  }
  // The effective step (ADR 01167): an object with its defaults filled, and a
  // `path` (ADR 01173). `false` is the one other value, and it disables the step.
  step = isValidStep.object;
  if (step.record === false) {
    result.status = "SKIPPED";
    result.description = "Skipped: `record` is `false`.";
    return result;
  }

  // Multi-surface Phase 3/4 + app surfaces (A7): focus the session +
  // window/tab to record. An app reference ({ app: … }) resolves against the
  // app session and brings that app to the foreground; a browser reference
  // resolves to that session's driver — the recording (and its recorder tab)
  // then lives entirely in that session.
  let appRef: { entry?: any; window?: any; error?: string } | null = null;
  let appWindowTarget: any = null;
  // `step.record` is always an object here: validate() normalized it, and the
  // `false` guard above returned.
  if (step.record.surface !== undefined) {
    appRef = resolveAppSurfaceRef(step.record.surface, appSession);
    if (appRef) {
      if (appRef.error) {
        result.status = "FAIL";
        result.description = appRef.error;
        return result;
      }
      // Window selectors (ADR 01036): resolve to a real window — the crop
      // then targets THAT window's rect. Selector-less recordings use the
      // sticky/default window. Mobile selectors FAIL single-window (was a
      // SKIP in A7 — ADR-noted behavior change).
      if (appRef.window !== undefined) {
        const resolvedWindow = await resolveAppWindow({
          entry: appRef.entry!,
          selector: appRef.window,
          timeoutMs: 5000,
        });
        if (!resolvedWindow.ok) {
          result.status = "FAIL";
          result.description = resolvedWindow.message;
          return result;
        }
        appWindowTarget = resolvedWindow.target;
      } else {
        appWindowTarget = await activeAppWindow(appRef.entry!);
      }
      const switchedApp = await ensureAppForeground(appRef.entry!, appSession);
      if (switchedApp.error) {
        result.status = "FAIL";
        result.description = switchedApp.error;
        return result;
      }
    } else {
      const switched = await switchToSurface(driver, step.record.surface);
      if (!switched.ok) {
        result.status = "FAIL";
        result.description = switched.message;
        return result;
      }
      driver = switched.driver ?? driver;
    }
  }

  // The normalizer names a recording for its step, so only a step with no
  // `stepId` (a getRunner() caller's) can arrive without a path.
  if (step.record.path === undefined) {
    result.status = "FAIL";
    result.description = "Couldn't name the recording. Set `path`, or set the step's `stepId`.";
    return result;
  }
  // Substitution already ran, so a `$VAR` left in the path or directory is a
  // variable that isn't set.
  const unset = ["path", "directory"].find((key) => hasVariable(step.record[key]));
  if (unset) {
    result.status = "FAIL";
    result.description = `Couldn't start the recording. \`${unset}\` (\`${step.record[unset]}\`) has a variable that isn't set.`;
    return result;
  }
  // The runner placed the path under outputDir (ADR 01173).
  let filePath = step.record.path;
  const baseName = path.basename(filePath, path.extname(filePath));

  // Set path directory
  const dir = path.dirname(filePath);
  // If `dir` doesn't exist, create it
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // A recording that's skipped — because the target already exists, or because
  // the engine can't capture headless — still tracks a compare-only "phantom"
  // span when checkpoints are on (or aboveVariation, which implies them), per
  // ADR 01079: the post-step hook captures checkpoints against the committed
  // baselines and stopRecord reports staleness read-only — no video, no writes.
  // `skipReason` travels to stopRecord so a stale verdict can name the right
  // remedy: a headless skip needs a headed re-run, an existing target needs
  // `overwrite` (or the file removed), and a screen in use needs the other
  // recording stopped. That last one always leaves a handle, or the author's
  // untargeted `stopRecord` would end the other recording early.
  const phantomRecordingResult = (
    skipDescription: string,
    skipReason: "headless" | "targetExists" | "screenInUse" = "headless"
  ) => {
    result.status = "SKIPPED";
    if (recordingCheckpointsEnabled(step.record)) {
      result.description = `${skipDescription} Running checkpoint comparisons only, to detect whether the recording is stale.`;
      result.recording = { type: "phantom", targetPath: filePath, skipReason };
    } else {
      result.description = skipDescription;
      if (skipReason === "screenInUse") {
        result.recording = { type: "phantom", targetPath: filePath, skipReason };
      }
    }
    return result;
  };

  // Check if file already exists. Skipping the video doesn't skip the
  // checkpoints: without the phantom span, `checkpoints: true` (which leaves
  // overwrite at its "false" default) would seed baselines on the first run and
  // then never compare again, silently retiring the drift detection it promises.
  if (fs.existsSync(filePath) && step.record.overwrite == "false") {
    return phantomRecordingResult(
      `Skipped: file already exists at \`${filePath}\`. Set \`overwrite\` to \`true\` to replace it.`,
      "targetExists"
    );
  }

  // With overlapping recordings, two could target the same output before
  // either file exists (the existsSync check above can't catch that). Refuse to
  // start a recording whose target is already claimed by an active one.
  // Case-fold on case-insensitive filesystems (Windows/macOS) so `out.mp4` and
  // `Out.mp4` — which resolve to the same file — are caught by this guard.
  const normalizeActiveTarget = (p: string) => {
    const resolved = path.resolve(p);
    return process.platform === "win32" || process.platform === "darwin"
      ? resolved.toLowerCase()
      : resolved;
  };
  const normalizedTarget = normalizeActiveTarget(filePath);
  const stateHolder = recordingHost ?? driver;
  if (
    Array.isArray(stateHolder?.state?.recordings) &&
    stateHolder.state.recordings.some(
      (r: any) =>
        typeof r?.targetPath === "string" &&
        normalizeActiveTarget(r.targetPath) === normalizedTarget
    )
  ) {
    result.status = "SKIPPED";
    result.description = `Skipped: recording target \`${filePath}\` is already in use by an active recording.`;
    return result;
  }

  // Resolve which engine to use. The runner already gave a context that names
  // no browser the default one, so this is a pure read.
  let plan = resolveRecordPlan({ step, context });

  const mobileTarget = isMobileTargetPlatform(context?.platform);

  // Mobile-target contexts record the device screen through the app driver
  // (the internal "device" plan). An explicit desktop engine there has
  // nothing to capture on the host — SKIP with the fix named, mirroring the
  // explicit-browser-engine-on-incapable-context behavior below.
  if (mobileTarget && plan.name !== "device") {
    result.status = "SKIPPED";
    result.description = `Skipped: recordings on \`${context.platform}\` contexts capture the device screen through the app driver, so the \`${plan.name}\` engine doesn't apply. Omit \`engine\`.`;
    return result;
  }

  // App-surface guards (desktop): the browser engine records a Chrome tab and
  // the viewport target is the browser content area — neither exists for a
  // native app window.
  if (appRef && plan.name === "browser") {
    result.status = "SKIPPED";
    result.description =
      "Skipped: the `browser` engine records a Chrome tab and can't capture a native app window. Omit `engine` to record an app surface (ffmpeg, cropped to the app window).";
    return result;
  }
  if (appRef && plan.name === "ffmpeg" && plan.target === "viewport") {
    result.status = "SKIPPED";
    result.description =
      "Skipped: the `viewport` target is the browser content area and doesn't apply to app surfaces. Use `window` (the default) or `display`.";
    return result;
  }

  // Device engine: record the device screen via the Appium driver
  // (adb screenrecord on Android, simctl-backed on iOS). No host display is
  // involved, so device recordings run concurrently — they never join the
  // ffmpeg display mutex. The video arrives base64 on stopRecordingScreen;
  // stopRecording writes/transcodes it to the target path.
  if (plan.name === "device") {
    const skipped = preflightSkip(context, "device");
    if (skipped) {
      result.status = "SKIPPED";
      result.description = skipped;
      return result;
    }
    // Recording driver: the targeted app surface's driver, the device browser
    // session (mobile web), the ACTIVE app surface's session (omit surface =>
    // act on the active surface — with several devices open, "first device
    // session" would record the wrong device), or any live device session.
    // None yet (autoRecord starts before the first startSurface) -> a pending
    // handle that startAppSurface late-starts once the device session exists.
    let recordingDriver = appRef?.entry?.driver ?? driver;
    if (!recordingDriver && appSession) {
      const activeEntry = appSession.activeApp
        ? appSession.surfaces?.get?.(appSession.activeApp)
        : undefined;
      recordingDriver = activeEntry?.driver;
      if (!recordingDriver && appSession.deviceSessions?.size > 0) {
        recordingDriver =
          appSession.deviceSessions.values().next().value?.driver;
      }
    }
    if (!recordingDriver) {
      result.recording = { type: "appium-pending", targetPath: filePath };
      result.description =
        "Device recording pending: it starts when the first app surface opens a device session.";
      return result;
    }
    // The device recorder is single-instance per session (a second
    // startRecordingScreen restarts or rejects the first) — one recording per
    // device at a time.
    const hasActiveDeviceRecording =
      Array.isArray(stateHolder?.state?.recordings) &&
      stateHolder.state.recordings.some(
        (r: any) => r?.type === "appium" && r.driver === recordingDriver
      );
    if (hasActiveDeviceRecording) {
      result.status = "SKIPPED";
      result.description =
        "Skipped: a device recording is already running on this device, and only one can run at a time. Stop it with `stopRecord` before starting another.";
      return result;
    }
    const platform = appRef?.entry?.platform ?? context?.platform;
    // timeLimit raises the drivers' short defaults (180 s on UiAutomator2) to
    // their supported maximum; recordings longer than 30 minutes truncate.
    const options =
      platform === "ios"
        ? { videoType: "h264", timeLimit: 1800 }
        : { timeLimit: 1800 };
    try {
      await recordingDriver.startRecordingScreen(options);
    } catch (error: any) {
      const message = String(error?.message ?? error);
      // The XCUITest driver shells out to a host ffmpeg for encoding. A
      // missing binary is an environment gap, not a test failure — SKIP with
      // the fix named (install-impossible convention). The runner injects the
      // bundled ffmpeg onto the app server's PATH, so this is a backstop.
      if (/ffmpeg.*not found/i.test(message)) {
        result.status = "SKIPPED";
        result.description = `Skipped: the device recording needs an \`ffmpeg\` binary on the Appium server's \`PATH\`, and none was found. ${message.replace(/\.\s*$/, "")}.`;
        return result;
      }
      result.status = "FAIL";
      result.description = `Couldn't start the device recording: ${message}`;
      log(config, "error", result.description);
      return result;
    }
    result.recording = {
      type: "appium",
      driver: recordingDriver,
      targetPath: filePath,
    };
    return result;
  }

  // The browser engine owns a dedicated recorder tab and switches the active
  // window, so only one browser-engine recording can run per context. If one
  // is already active and this would be a second, don't fail — fall back to
  // the ffmpeg engine with a `viewport` target (cropped to the browser content
  // area, approximating the browser-engine capture) and warn.
  const hasActiveBrowserRecording =
    Array.isArray(stateHolder?.state?.recordings) &&
    stateHolder.state.recordings.some((r: any) => r?.type === "MediaRecorder");
  if (plan.name === "browser" && hasActiveBrowserRecording) {
    log(
      config,
      "warning",
      "A browser-engine recording is already active in this context; recording this one with the ffmpeg engine (viewport target) instead, since only one browser-engine recording can run at a time."
    );
    plan = { name: "ffmpeg", target: "viewport", fps: plan.fps };
  }

  const skipped = preflightSkip(context, plan.name);
  if (skipped) {
    result.status = "SKIPPED";
    result.description = skipped;
    return result;
  }

  // A context that drives only shell and process surfaces has no session to
  // own the capture. Unset or `true`, autoRecord can't record it, so SKIP
  // before spawning: a capture started and then killed can linger and hold
  // the screen (ADR 01177).
  if (autoRecordStep && !stateHolder) {
    result.status = "SKIPPED";
    result.description = NO_SESSION_SKIP;
    return result;
  }

  if (plan.name === "browser") {
    // Browser engine: capture the Chrome viewport via getDisplayMedia +
    // MediaRecorder. Concurrency-safe — each context auto-selects its own
    // window (headed) or tab (headless, ADR 01176) by a unique title.
    if (context.browser?.name !== "chrome") {
      result.status = "SKIPPED";
      result.description = `Skipped: the \`browser\` recording engine requires Chrome. Use the \`ffmpeg\` engine for \`${context.browser?.name}\`.`;
      return result;
    }

    const captureTitle = browserCaptureTitle(context.contextId);
    const downloadDir = browserDownloadDir(context.contextId);
    if (!fs.existsSync(downloadDir)) {
      fs.mkdirSync(downloadDir, { recursive: true });
    }
    const downloadPath = path.join(downloadDir, `${baseName}.webm`);
    // Remove any stale copy from a previous crashed run. stopRecording writes
    // the recording here before transcoding it.
    if (fs.existsSync(downloadPath)) {
      try {
        fs.unlinkSync(downloadPath);
      } catch {
        /* best-effort */
      }
    }

    // Get document title
    const documentTitle = await driver.getTitle();
    const originalTab = await driver.getWindowHandle();
    // Undo this attempt, each step best-effort: close the recorder tab by its
    // handle, which also ends a capture already running there, then give the
    // page back its tab and title (ADR 01262).
    let recorderTab: any;
    const abandonAttempt = async () => {
      if (recorderTab) {
        // WebDriver closes the current tab, so close only once the switch to
        // the recorder tab worked: otherwise it would close the page's.
        try {
          await driver.switchToWindow(recorderTab.handle);
          await driver.closeWindow();
        } catch {
          /* best-effort */
        }
        // Drop the closed tab from the window/tab registry so it never carries
        // a dead handle.
        deregisterHandle(driver, recorderTab.handle);
      }
      await driver.switchToWindow(originalTab).catch(() => undefined);
      await driver
        .execute((title: any) => {
          document.title = title;
        }, documentTitle)
        .catch(() => undefined);
    };
    attempt.abandon = abandonAttempt;
    // Tab capture defaults to 800x600, so ask for the viewport's size in device
    // pixels. Without an answer, getDisplayMedia picks its own size.
    const readViewport = () => ({
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio,
    });
    const viewport = await driver.execute(readViewport).catch(() => undefined);
    const viewportSize = viewport && {
      width: Math.round(viewport.width * viewport.dpr),
      height: Math.round(viewport.height * viewport.dpr),
    };
    // Set document title to the per-context capture title so the launch flag
    // --auto-select-desktop-capture-source (headed) or
    // --auto-select-tab-capture-source-by-title (headless) picks this tab.
    await driver.execute((title: any) => (document.title = title), captureTitle);
    // Instantiate cursor
    await instantiateCursor(driver, { position: "center" });
    // Create new tab
    recorderTab = await driver.createWindow("tab");
    // Seed the content tab as the window lead FIRST so that, when `record` is
    // the first surface-touching step, the internal recorder tab isn't
    // mistaken for the lead (which would break `window` selectors). Then
    // register the recorder tab as INTERNAL so window/tab selectors (index,
    // -1/newest, criteria) never see it (multi-surface Phase 3).
    seedWindowLead(driver, originalTab);
    registerOpenedHandle(driver, { handle: recorderTab.handle, internal: true });
    // Switch to new tab
    await driver.switchToWindow(recorderTab.handle);
    await driver.url("chrome://new-tab-page");
    await driver.execute(() => (document.title = "RECORDER"));

    // Start recording. An `async` function runs through Execute Async Script
    // (webdriverio 10 removed executeAsync); the promise settles once the
    // recorder starts, while the capture keeps running in the page.
    const recorderStarted = await driver.execute(async (size: any) => new Promise((resolve: any) => {
      let doneCalled = false;
      const safeDone = (value: boolean) => {
        if (!doneCalled) {
          doneCalled = true;
          resolve(value);
        }
      };
      let stream: any;
      const displayMediaOptions = {
        video: {
          displaySurface: "browser",
          ...(size?.width && size?.height
            ? { width: { ideal: size.width }, height: { ideal: size.height } }
            : {}),
        },
        audio: {
          suppressLocalAudioPlayback: false,
        },
        preferCurrentTab: false,
        selfBrowserSurface: "exclude",
        systemAudio: "include",
        surfaceSwitching: "include",
        monitorTypeSurfaces: "include",
      };
      async function startCapture(displayMediaOptions: any) {
        try {
          const captureStream = await navigator.mediaDevices.getDisplayMedia(
            displayMediaOptions
          );
          return captureStream;
        } catch (err) {
          console.error(`Error: ${err}`);
          return null;
        }
      }
      async function captureAndRecord() {
        try {
          stream = await startCapture(displayMediaOptions);
          if (!stream) {
            safeDone(false);
            return null;
          }
          await recordStream(stream);
        } catch (err) {
          console.error(`Error: ${err}`);
          safeDone(false);
        }
        return stream;
      }
      async function recordStream(stream: any) {
        (window as any).recorder = new MediaRecorder(stream, { mimeType: "video/webm" }); // or 'video/mp4'
        const data: any[] = [];

        (window as any).recorder.ondataavailable = (event: any) => data.push(event.data);
        (window as any).recorder.start();
        safeDone(true);

        let stopped = new Promise((resolve, reject) => {
          (window as any).recorder.onstop = resolve;
          (window as any).recorder.onerror = (event: any) => reject(event.name);
        });

        await stopped;

        // stopRecording copies this out of the page (saveBrowserRecording).
        (window as any).__ddRecording = new Blob(data, { type: "video/webm" });
      }
      captureAndRecord();
    }), viewportSize);

    // Handle recording failure
    if (!recorderStarted) {
      result.status = "FAIL";
      result.description =
        "Failed to start recording. getDisplayMedia may have been rejected. " +
        "On macOS, ensure Chrome has screen recording permission in " +
        "System Preferences > Privacy & Security > Screen Recording.";
      log(config, "error", result.description);
      await abandonAttempt();
      attempt.abandon = undefined;
      return result;
    }

    // Switch to original tab
    await driver.switchToWindow(originalTab);
    // Set document title back to original
    await driver.execute((documentTitle: any) => {
      document.title = documentTitle;
    }, documentTitle);
    // Chrome's sharing bar now shortens the page. Grow the window by its
    // height, so the page and the video keep the viewport's size. stopRecord
    // puts the window back.
    const restoreWindow = await holdViewportUnderSharingBar(
      driver,
      viewport && { width: viewport.width, height: viewport.height },
      config
    ).catch(() => undefined);
    // The page's size under the bar, which is short of `viewport` when the
    // display couldn't grow the window enough. stopRecord waits for it to change.
    // If the read fails, the requested viewport is the likeliest held size.
    const held =
      restoreWindow &&
      ((await driver.execute(readViewport).catch(() => undefined)) ?? viewport);
    // Set recorder
    result.recording = {
      type: "MediaRecorder",
      restoreWindow,
      heldViewport: held && { width: held.width, height: held.height },
      tab: recorderTab.handle,
      downloadPath, // Where the recording will be downloaded.
      targetPath: filePath, // Where the recording will be saved.
    };
    attempt.abandon = undefined;
    return result;
  }

  // ffmpeg engine: capture the screen with ffmpeg. Works for any application.
  // window/viewport targets capture the full display and are cropped during
  // stopRecording's transcode.

  // A headless browser has no on-screen content to capture, not even on a
  // virtual display (Linux Xvfb, threaded in as context.__display): it never
  // draws a window there, so the capture would be blank (ADR 01176). An
  // app-targeted recording captures a native window, which exists (headed)
  // regardless of any browser's headless mode, so the guard doesn't apply.
  // A browser launches headless unless `headless` is false (runContext), so an
  // omitted `headless` counts. Safari has no headless mode.
  const name = String(context.browser?.name ?? "").toLowerCase();
  const headless =
    Boolean(context.browser?.name) &&
    context.browser.headless !== false &&
    name !== "safari" &&
    name !== "webkit";
  if (!appRef && headless) {
    const browser = BROWSER_DISPLAY_NAMES[name] ?? "browser";
    // Headless Chrome lands here only with an explicit `engine: "ffmpeg"`.
    const alternative =
      name === "chrome"
        ? "use the `browser` engine, which records headless Chrome"
        : "use Chrome, which records headless";
    return phantomRecordingResult(
      `Skipped: a headless ${browser} can't be screen-recorded. Set the context's \`headless\` to \`false\`, or ${alternative}.`
    );
  }

  // Crop geometry. Browser-driver crops (viewport, window) resolve through
  // the DOM devicePixelRatio probe and are stored ready-to-apply in physical
  // pixels. App-window crops come from the native driver's getWindowRect in
  // driver units and are stored UNSCALED with a pending-scale marker — native
  // drivers can't answer a DOM probe, so stopRecording derives the scale from
  // the capture frame size instead (phase A7).
  let crop: any = null;
  let appCropRect: any = null;
  if (appRef && plan.target === "window") {
    try {
      // Platform-aware (ADR 01036): Windows uses the current root's rect;
      // macOS uses the selected/default window ELEMENT's rect — Mac2's
      // getWindowRect is the whole main screen, so the element rect is the
      // only real window rect.
      appCropRect = await appWindowRect(appRef.entry!, appWindowTarget);
      if (!appCropRect) {
        log(
          config,
          "warning",
          "Couldn't resolve the app window geometry for recording (malformed window rect); capturing the full display."
        );
      }
    } catch (err) {
      log(
        config,
        "warning",
        `Couldn't resolve the app window geometry for recording; capturing the full display. ${err}`
      );
    }
  } else if (!appRef && driver && plan.target !== "display") {
    try {
      crop = await resolveCropGeometry({ driver, target: plan.target });
    } catch (err) {
      log(
        config,
        "warning",
        `Couldn't resolve ${plan.target} geometry for recording; capturing the full display. ${err}`
      );
    }
  }

  // Show the synthetic cursor in the page so automated actions are visible
  // (WebDriver doesn't move the OS pointer). Browser sessions only — app
  // surfaces have a real OS pointer and no page to inject into.
  if (driver && !appRef) {
    try {
      await instantiateCursor(driver, { position: "center" });
    } catch {
      /* non-fatal */
    }
  }

  const tempDir = path.join(os.tmpdir(), "doc-detective", "recordings");
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
  // A short unique suffix keeps two same-context recordings that share a
  // baseName (e.g. overlapping ffmpeg captures) from writing/transcoding/
  // deleting the same intermediate .mkv.
  const tempPath = path.join(
    tempDir,
    `${safeContextId(context.contextId)}-${baseName}-${randomUUID().slice(0, 8)}.mkv`
  );

  let ffmpegPath: string;
  try {
    ffmpegPath = await (deps.getFfmpegPath ?? getFfmpegPath)({
      cacheDir: config?.cacheDir,
    });
  } catch (err) {
    result.status = "FAIL";
    result.description = `Couldn't start recording: ${err}`;
    log(config, "error", result.description);
    return result;
  }

  // On macOS the avfoundation screen device index isn't fixed (it shifts with
  // attached cameras), so detect it rather than guessing.
  let screenIndex: string | undefined;
  if (process.platform === "darwin") {
    screenIndex = (await detectMacScreenIndex(ffmpegPath)) ?? undefined;
  }

  const displayEnv = context.__display || process.env.DISPLAY;
  // On Linux, x11grab must be told the screen size or the bundled ffmpeg only
  // grabs a 640x480 corner. Use the known Xvfb size when threaded, else detect
  // the real display's size.
  let screenSize: string | undefined;
  if (process.platform === "linux") {
    screenSize =
      context.__displaySize ||
      (await detectX11ScreenSize(displayEnv)) ||
      undefined;
  }

  const args = buildCaptureArgs({
    platform: process.platform,
    fps: plan.fps,
    // Honor a per-context virtual display (Linux Xvfb) when threaded through.
    displayEnv,
    outputPath: tempPath,
    screenIndex,
    screenSize,
  });
  log(
    config,
    "debug",
    `ffmpeg recording: platform=${process.platform} target=${plan.target}${
      screenIndex !== undefined ? ` screen=${screenIndex}` : ""
    }${context.__display ? ` display=${context.__display}` : ""} -> ${tempPath}`
  );

  const proc = (deps.spawn ?? spawn)(ffmpegPath, args, {
    stdio: ["pipe", "ignore", "pipe"],
  });
  let spawnError: any = null;
  // Drain ffmpeg's stderr into a bounded tail: it both prevents the unread
  // pipe from filling and blocking ffmpeg, and surfaces the real reason on a
  // start failure (wrong device index, denied screen-recording permission…).
  // The capture frame size is parsed EAGERLY from a bounded head buffer (the
  // input stream line prints once, early, and would scroll out of a tail):
  // stopRecording derives the pending-scale crop factor from it (phase A7).
  let stderrTail = "";
  const captureInfo: {
    frameSize: { w: number; h: number } | null;
    head: string;
  } = { frameSize: null, head: "" };
  proc.stderr?.on("data", (d) => {
    const text = d.toString();
    // Masked before each cut, so no fragment of a secret is left (ADR 01178).
    stderrTail = maskString(stderrTail + text).slice(-2000);
    if (!captureInfo.frameSize && captureInfo.head.length < 8192) {
      // Unmasked on purpose: only parseCaptureFrameSize reads it, and only the
      // frame size leaves this handle. A mask could break the parse.
      captureInfo.head = (captureInfo.head + text).slice(0, 8192);
      captureInfo.frameSize = parseCaptureFrameSize(captureInfo.head);
    }
  });
  proc.on("error", (err) => {
    spawnError = err;
  });

  // Give ffmpeg a moment to initialize, then make sure it didn't immediately
  // fail (e.g. missing display, permission denied).
  await new Promise((r) => setTimeout(r, RECORDER_SETTLE_MS));
  // macOS can give frames to the first of two screen captures only, and the
  // other never gets one, even after the first stops (ADR 01253). ffmpeg
  // creates the file with its first frame, so wait for it.
  let starved = false;
  if (
    (deps.platform ?? process.platform) === "darwin" &&
    hasActiveScreenCapture(stateHolder)
  ) {
    const deadline = Date.now() + (deps.firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS);
    const running = () => !spawnError && proc.exitCode === null;
    while (running() && !fs.existsSync(tempPath) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    starved = running() && !fs.existsSync(tempPath);
  }
  if (starved) {
    // It ignores "q" too, so kill it.
    proc.kill("SIGKILL");
    return phantomRecordingResult(
      "Skipped: macOS gave this recording no frames, because another screen recording is running in this context. Stop that one with `stopRecord` first.",
      "screenInUse"
    );
  }
  if (spawnError || proc.exitCode !== null) {
    result.status = "FAIL";
    result.description = `Couldn't start ffmpeg recording.${
      spawnError ? ` ${spawnError}` : ` ffmpeg exited with code ${proc.exitCode}.`
    } On macOS, grant screen recording permission; on Linux, ensure a display (or Xvfb) is available.${
      stderrTail ? ` ffmpeg: ${stderrTail.trim().slice(-500)}` : ""
    }`;
    log(config, "error", result.description);
    return result;
  }

  result.recording = {
    type: "ffmpeg",
    process: proc,
    tempPath,
    targetPath: filePath,
    crop,
    captureInfo,
    ...(appCropRect ? { cropRect: appCropRect, cropPendingScale: true } : {}),
  };
  return result;
}
