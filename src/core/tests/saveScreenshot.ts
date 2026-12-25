import { validate } from "../../common/src/validate.js";
import { findElement } from "./findElement.js";
import { switchToSurface } from "./browserSurface.js";
import { ensureAppForeground } from "./appSurface.js";
import {
  resolveTargetSurface,
  type ActiveSurfaceTracker,
} from "./activeSurface.js";
import {
  resolveAppWindow,
  appWindowScreenshot,
  appWindowRect,
} from "./appWindows.js";
import { resolveTheme, resolveAnnotation } from "../annotations/model.js";
import { annotationsToSvg } from "../annotations/svg.js";
import {
  computeScale,
  toCanvasRect,
  appWindowOrigin,
  resolveAnnotationRects,
} from "../annotations/geometry.js";
import { compositeAnnotations } from "../annotations/composite.js";
import { watchBlurRegions, readBlurRegions } from "../annotations/domAdapter.js";
import {
  log,
  fetchFile,
  getRunOutputDir,
  hasVariable,
  UrlGuardError,
  redactUrlForOutput,
  sanitizeFilesystemName,
  realizeViewport,
  viewportMismatchWarning,
  VIEWPORT_TOLERANCE_PX,
  type SizeTarget,
  invalidStepMessage,
} from "../utils.js";
import path from "node:path";
import fs from "node:fs";
import { loadHeavyDep } from "../../runtime/loader.js";
import { isRecordingActive } from "./ffmpegRecorder.js";
import { blurSecretsForCapture } from "./hideSecrets.js";
import {
  buildConditionContext,
  evaluateImplicitAssertions,
} from "../routing.js";
import type { ImplicitAssertionSpec } from "../routing.js";
import { RENDER_SETTLE_MS } from "./timing.js";
import { isVisualMatch, visualRect } from "./visualMatch.js";

// pngjs, sharp, and pixelmatch are all heavy runtime deps. Lazy-load each
// the first time a screenshot step needs it. Use `typeof import('…')`
// directly here so we never have a top-level type-only import whose
// `typeof` would refer to a non-runtime identifier (a TS-only construct
// that Copilot flagged as fragile). The sharp namespace isn't shaped as
// a default-export module, so the resolved value is typed as `any` and
// the runtime handles both CJS (`mod`) and ESM-wrapped (`mod.default`)
// import shapes — same coercion the pixelmatch path uses.
type PngModule = typeof import("pngjs");

let _pngjs: PngModule | null = null;
let _sharp: any = null;
let _pixelmatch: any = null;

// Each getter accepts an optional ctx so a user-overridden cacheDir is
// honored on the first call. Subsequent calls return the memoized module
// regardless of ctx — the cache dir should be stable within a run, and
// the JIT pre-flight in runTests() guarantees the install already
// matched config.cacheDir before any step executes.
async function getPng(ctx: { cacheDir?: string } = {}): Promise<PngModule["PNG"]> {
  if (!_pngjs) _pngjs = await loadHeavyDep<PngModule>("pngjs", { ctx });
  return _pngjs.PNG;
}

async function getSharp(ctx: { cacheDir?: string } = {}): Promise<any> {
  if (!_sharp) {
    const mod = await loadHeavyDep<any>("sharp", { ctx });
    _sharp = mod && (mod.default ?? mod);
  }
  return _sharp;
}

async function getPixelmatch(ctx: { cacheDir?: string } = {}) {
  if (!_pixelmatch) {
    const mod = await loadHeavyDep<any>("pixelmatch", { ctx });
    _pixelmatch = mod.default ?? mod;
  }
  return _pixelmatch;
}

export { saveScreenshot, clampCropRect, aspectRatiosMatch, referenceViewport, captureUntilStable };
// Page code, exported for tests that run it against stand-in pages.
export { freezeAnimations, thawAnimations };

type Rect = { x: number; y: number; width: number; height: number };

// Fill `rect` (in capture pixels, scaled by sx/sy) with opaque magenta in a raw
// RGBA buffer of width x height, clipped to the buffer (ADR 01218).
// A resampled image (sx/sy != 1) smears each edge outward, so the mask grows
// there to cover the bleed.
// ponytail: fixed 3px pad matches sharp's default lanczos3 kernel; derive it
// from the kernel if the resample ever changes.
function paintMask(data: Buffer, width: number, height: number, rect: Rect, sx: number, sy: number) {
  const pad = sx === 1 && sy === 1 ? 0 : 3;
  const x0 = Math.max(0, Math.floor(rect.x * sx) - pad);
  const y0 = Math.max(0, Math.floor(rect.y * sy) - pad);
  const x1 = Math.min(width, Math.ceil((rect.x + rect.width) * sx) + pad);
  const y1 = Math.min(height, Math.ceil((rect.y + rect.height) * sy) + pad);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      data[i] = 255;
      data[i + 1] = 0;
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  }
}

// Shift the rect into image bounds without shrinking. When the rect fits
// inside the image, output dimensions depend only on the requested rect,
// not on where it sits — so two crops of the same element with the same
// padding stay dimensionally stable even if the element's viewport
// position drifts by a few pixels between calls.
function clampCropRect(rect: Rect, imgW: number, imgH: number): Rect {
  let { x, y, width, height } = rect;
  if (width > imgW) {
    x = 0;
    width = imgW;
  } else {
    if (x < 0) x = 0;
    if (x + width > imgW) x = imgW - width;
  }
  if (height > imgH) {
    y = 0;
    height = imgH;
  } else {
    if (y < 0) y = 0;
    if (y + height > imgH) y = imgH - height;
  }
  return { x, y, width, height };
}

function aspectRatiosMatch(
  a: { width: number; height: number },
  b: { width: number; height: number },
): boolean {
  const ra = a.width / a.height;
  const rb = b.width / b.height;
  return Math.abs(ra - rb) / Math.max(ra, rb) <= 0.05;
}

type Size = { width: number; height: number };

// A fixed 5% guess at how far an authored window may move before a reference
// counts as out of date rather than drifted. A viewport is checked exactly and
// a default has nothing to protect, so only `window` needs it. Storing the
// authored size in the PNG would make it exact (ADR 01144, option 3).
const WINDOW_DRIFT_TOLERANCE = 0.05;

// The viewport (CSS px) to resize to so a retake matches the reference, or
// null to compare as captured. Null when the sizes already match, when they
// differ by a uniform scale (a devicePixelRatio difference, which the resample
// handles — resizing would change the layout instead), or when the reference
// doesn't show what the author asked for, so an intentional config change
// isn't reverted to match an out-of-date reference. See ADR 01144.
function referenceViewport({
  target,
  capture,
  reference,
  dpr,
  viewport,
  window,
}: {
  target: SizeTarget | undefined;
  capture: Size;
  reference: Size;
  dpr: number;
  viewport: Size;
  window: Size;
}): Size | null {
  if (!target) return null;
  if (capture.width === reference.width && capture.height === reference.height)
    return null;
  const scaleW = reference.width / capture.width;
  const scaleH = reference.height / capture.height;
  if (Math.abs(scaleW - scaleH) <= 0.01) return null;
  const ratio = dpr > 0 ? dpr : 1;
  const wanted = {
    width: Math.round(reference.width / ratio),
    height: Math.round(reference.height / ratio),
  };
  if (target.kind === "viewport") {
    if (viewportMismatchWarning(target, wanted, VIEWPORT_TOLERANCE_PX))
      return null;
  } else if (target.kind === "window") {
    for (const dim of ["width", "height"] as const) {
      const requested = Number(target[dim]);
      if (!(requested > 0)) continue;
      const neededWindow = window[dim] + wanted[dim] - viewport[dim];
      if (Math.abs(neededWindow - requested) > requested * WINDOW_DRIFT_TOLERANCE)
        return null;
    }
  }
  return wanted;
}

// `stable` (ADR 01221): capture until two captures in a row are byte-identical.
const STABLE_INTERVAL_MS = 100;
// ponytail: a fixed 5-second ceiling. Add a `stableTimeout` key if pages need longer.
const STABLE_TIMEOUT_MS = 5000;
const realClock = {
  now: () => Date.now(),
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};

async function captureUntilStable(
  capture: () => Promise<Buffer>,
  stable: boolean | undefined,
  clock = realClock
): Promise<{ buffer: Buffer; stable: boolean }> {
  let previous = await capture();
  if (!stable) return { buffer: previous, stable: true };
  const deadline = clock.now() + STABLE_TIMEOUT_MS;
  while (clock.now() < deadline) {
    await clock.sleep(STABLE_INTERVAL_MS);
    const next = await capture();
    if (next.equals(previous)) return { buffer: next, stable: true };
    previous = next;
  }
  return { buffer: previous, stable: false };
}

// Run in the page, so they're self-contained.
function addCaptureStyle(css: string) {
  const style = document.createElement("style");
  style.setAttribute("data-dd-capture", "");
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
}
function removeCaptureStyle() {
  document.querySelectorAll("style[data-dd-capture]").forEach((style) => style.remove());
}
// Web fonts that are still loading render in a fallback face, so wait for
// them, up to 2 seconds. A page that never settles is captured as it is.
function waitForFonts() {
  return Promise.race([
    (document as any).fonts?.ready,
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]).then(() => true);
}

// `animations: disabled` (ADR 01224): finite animations jump to their end,
// infinite ones stop, transitions and the caret go. Each animation's time and
// play state are kept on the page so `thawAnimations` can put them back. A
// second freeze before the thaw (a retake) adds only animations that started
// since, so the first freeze's saved states survive.
function freezeAnimations() {
  const kept: any[] = (window as any).__ddFrozenAnimations ?? [];
  const known = new Set(kept.map((saved) => saved.animation));
  const fresh = ((document as any).getAnimations?.() ?? []).filter((animation: any) => !known.has(animation));
  const frozen = fresh.map((animation: any) => {
    const saved = { animation, time: animation.currentTime, state: animation.playState };
    try {
      if (Number.isFinite(animation.effect?.getComputedTiming?.().endTime)) animation.finish();
      else animation.cancel();
    } catch {
      animation.cancel();
    }
    return saved;
  });
  (window as any).__ddFrozenAnimations = kept.concat(frozen);
  if (document.querySelector("style[data-dd-animations]")) return;
  const style = document.createElement("style");
  style.setAttribute("data-dd-animations", "");
  style.textContent = "*, *::before, *::after { transition: none !important; caret-color: transparent !important; }";
  (document.head || document.documentElement).appendChild(style);
}
function thawAnimations() {
  document.querySelectorAll("style[data-dd-animations]").forEach((style) => style.remove());
  for (const { animation, time, state } of (window as any).__ddFrozenAnimations ?? []) {
    try {
      animation.currentTime = time;
      // A finished animation runs again once its time moves back, so a
      // paused one is paused again.
      if (state === "running") animation.play();
      else if (state === "paused") animation.pause();
    } catch {
      // An animation whose element left the page has nothing to resume.
    }
  }
  delete (window as any).__ddFrozenAnimations;
}

// Where the page is scrolled and how big it is, for `fullPage`.
function readPageExtent() {
  return {
    x: window.scrollX,
    y: window.scrollY,
    height: document.documentElement.scrollHeight,
    width: document.documentElement.scrollWidth,
    viewportHeight: window.innerHeight,
    viewportWidth: window.innerWidth,
    // The largest window the screen allows, and the window's chrome.
    outerWidth: window.outerWidth,
    outerHeight: window.outerHeight,
    availWidth: window.screen?.availWidth,
    availHeight: window.screen?.availHeight,
  };
}
function scrollPageTo(x: number, y: number) {
  window.scrollTo(x, y);
}

// A capture that can't happen here, reported as SKIPPED rather than FAIL.
class CaptureSkipped extends Error {}

type FullPage = {
  // An image whose top-left is the document's, so element rects read with the
  // page scroll land on it.
  capture: () => Promise<Buffer>;
  restore: () => Promise<void>;
  // On the resize path: after the freeze, make sure the page still fits.
  // Gets the freeze, to run again after a further resize.
  settle?: (freeze: () => Promise<void>) => Promise<void>;
};

type CaptureOptions = {
  style?: string;
  stable?: boolean;
  fullPage?: boolean;
  animations?: string;
  config?: any;
  label?: string;
  // Takes the capture's cleanups (the `style` removal, then a grown window's
  // restore), so the caller can read element geometry first and run them in
  // its own `finally`. Without it, they run right after the capture.
  defer?: (cleanup: () => Promise<void>) => void;
};

// `fullPage` (ADR 01224). Firefox has a whole-page command and a BiDi session
// can capture the document. Anything else grows the window to the page's
// height and width, captures, and puts the window and scroll back.
async function fullPageCapture(driver: any, options: CaptureOptions): Promise<FullPage> {
  const page = await driver.execute(readPageExtent);
  const scroll = { x: Number(page?.x) || 0, y: Number(page?.y) || 0 };
  // Appium reports Firefox as `MozillaFirefox`.
  const reported = String(driver.capabilities?.browserName ?? "").toLowerCase();
  const browser = reported.includes("firefox") ? "firefox" : reported;
  // A whole-page command can leave the page scrolled elsewhere: Chrome on
  // macOS scrolls to the top for a BiDi document capture. Put it back.
  const kept = {
    restore: async () => {
      await driver.execute(scrollPageTo, scroll.x, scroll.y);
    },
  };
  const note = (how: string) => log(options.config ?? {}, "debug", `${options.label ?? "Screenshot"}: \`fullPage\` ${how}.`);
  if (browser === "firefox") {
    note("captures through geckodriver's whole-page command, with no resize");
    return { ...kept, capture: async () => Buffer.from(await driver.fullPageScreenshot(), "base64") };
  }
  if (driver.isBidi) {
    note("captures the document over BiDi, with no resize");
    const context = await driver.getWindowHandle();
    return {
      ...kept,
      capture: async () =>
        Buffer.from((await driver.browsingContextCaptureScreenshot({ context, origin: "document" })).data, "base64"),
    };
  }
  // A screenshot that fails once the window grew is a SKIP only with evidence
  // that the screen capped it: the viewport no longer fits the page, or the
  // screen can't hold it. Anything else, such as a lost session, FAILs.
  // Each capture checks the page still fits the viewport, so a page that grew
  // between `stable` captures SKIPs instead of saving a cropped image.
  const viewportCapture = async () => {
    let image: Buffer;
    try {
      image = Buffer.from(await driver.takeScreenshot(), "base64");
    } catch (error) {
      if (!original) throw error;
      let capped = false;
      try {
        const now = await driver.execute(readPageExtent);
        const shown = { width: Number(now?.viewportWidth) || 0, height: Number(now?.viewportHeight) || 0 };
        capped = !fits(now, shown) || !fits(now, limitOf(now));
      } catch {
        // A page that can't be read gives no evidence of a cap.
      }
      await restore().catch(() => {});
      throw capped ? tooLarge() : error;
    }
    const now = await driver.execute(readPageExtent);
    if (!fits(now, { width: Number(now?.viewportWidth) || 0, height: Number(now?.viewportHeight) || 0 })) {
      throw tooLarge();
    }
    return image;
  };
  const viewport = { width: Number(page?.viewportWidth) || 0, height: Number(page?.viewportHeight) || 0 };
  // A pixel of slack for rounding; any more would cut off the page's edge.
  const fits = (extent: any, within: { width: number; height: number }) =>
    within.height + 1 >= (Number(extent?.height) || 0) && within.width + 1 >= (Number(extent?.width) || 0);
  // Read on the first resize, so a page that never grows is never resized.
  let original: { width: number; height: number } | undefined;
  const restore = async () => {
    if (!original) return;
    await driver.setWindowSize(original.width, original.height);
    await driver.execute(scrollPageTo, scroll.x, scroll.y);
  };
  const tooLarge = () =>
    new CaptureSkipped(`Skipped: \`${browser || "this browser"}\` can't capture a page larger than the screen.`);
  // Grow the viewport to `extent`, then read the page again: a `vh` layout
  // grows with the viewport.
  let realized = viewport;
  // The largest viewport the screen allows: its available size less the
  // window's chrome. Checked before resizing, because safaridriver can refuse
  // the screenshot of a window grown past the screen. No limit when unreported.
  function limitOf(extent: any) {
    const axis = (avail: unknown, outer: unknown, inner: unknown) => {
      const max = Number(avail) - (Number(outer) - Number(inner));
      return Number.isFinite(max) && max > 0 ? max : Infinity;
    };
    return {
      width: axis(extent?.availWidth, extent?.outerWidth, extent?.viewportWidth),
      height: axis(extent?.availHeight, extent?.outerHeight, extent?.viewportHeight),
    };
  }
  const limit = limitOf(page);
  const grow = async (extent: any) => {
    const wanted = {
      width: Math.max(Number(extent?.width) || 0, realized.width),
      height: Math.max(Number(extent?.height) || 0, realized.height),
    };
    if (wanted.width > limit.width + 1 || wanted.height > limit.height + 1) throw tooLarge();
    note(`resizes the window to a ${wanted.width}×${wanted.height} viewport`);
    original ??= await driver.getWindowSize();
    realized = await realizeViewport(driver, wanted, options.config, options.label, "debug");
    return await driver.execute(readPageExtent);
  };
  const fitsAtFirst = fits(page, viewport);
  if (!fitsAtFirst) {
    let grown: any;
    try {
      grown = await grow(page);
    } catch (error) {
      await restore().catch(() => {});
      throw error;
    }
    if (!fits(grown, realized)) {
      await restore();
      throw tooLarge();
    }
  }
  // Finishing an animation can make the page bigger, even one that fit at
  // first. The caller restores the window whatever this throws.
  const settle = async (freeze: () => Promise<void>) => {
    const frozen = await driver.execute(readPageExtent);
    if (fits(frozen, realized)) return;
    // ponytail: one more resize and freeze; a page that keeps growing after
    // that is SKIPPED. Loop until it settles if real pages need more.
    await grow(frozen);
    await freeze();
    if (!fits(await driver.execute(readPageExtent), realized)) throw tooLarge();
  };
  // A viewport as big as the page can't scroll, so it starts at the document's
  // top-left.
  return { restore, capture: viewportCapture, settle };
}

// A browser capture with every element that shows a secret blurred, and the
// blur removed after (ADR 01178), and the live annotate blurs burned in. The
// step's `style` holds only for the capture, after web fonts load (ADR 01221).
async function takeBrowserScreenshot(
  driver: any,
  sharp: any,
  options: CaptureOptions = {}
): Promise<{ buffer: Buffer; stable: boolean; fullPage: boolean }> {
  const freeze = options.animations === "disabled";
  let captured: { buffer: Buffer; stable: boolean };
  let watching: any;
  let fullPage: FullPage | undefined;
  const removeStyle = async () => {
    try {
      await driver.execute(removeCaptureStyle);
    } catch {
      // A page that navigated away has no style left to remove.
    }
  };
  try {
    // Inside the try: the script can add the style and the command still
    // fail, so the cleanup must run either way.
    if (options.style) {
      options.defer?.(removeStyle);
      try {
        await driver.execute(addCaptureStyle, options.style);
      } catch (error: any) {
        throw new Error(`Couldn't add the \`style\` CSS to the page: ${error?.message ?? error}`);
      }
    }
    try {
      await driver.execute(waitForFonts);
    } catch {
      // A page that can't report its fonts is captured as it is.
    }
    if (options.fullPage) {
      fullPage = await fullPageCapture(driver, options);
      const restore = fullPage.restore;
      options.defer?.(() => restoreFullPage(restore, options.config));
    }
    try {
      // After the fonts and the resize, so an animation either starts is
      // frozen too. The caller thaws, once it has read where elements are.
      if (freeze) {
        const freezePage = async () => {
          try {
            await driver.execute(freezeAnimations);
          } catch (error: any) {
            throw new Error(`Couldn't stop the page's animations: ${error?.message ?? error}`);
          }
        };
        await freezePage();
        await fullPage?.settle?.(freezePage);
      }
      // A tracked blur can move during the capture, so the page notes every place
      // each blur is drawn from here until the read after it.
      watching = await liveBlurs(driver, watchBlurRegions);
      const unblur = await blurSecretsForCapture(driver);
      try {
        captured = await captureUntilStable(
          fullPage?.capture ?? (async () => Buffer.from(await driver.takeScreenshot(), "base64")),
          options.stable
        );
      } finally {
        await unblur();
      }
    } finally {
      if (!options.defer) await restoreFullPage(fullPage?.restore, options.config);
    }
  } finally {
    if (options.style && !options.defer) await removeStyle();
  }
  const buffer = captured!.buffer;
  const page = await liveBlurs(driver, readBlurRegions);
  // A watch that's gone means a new document, which can't say where the
  // captured frame's blurs were.
  if (watching && !page?.watched) {
    throw new Error("Couldn't read where the live `blur` annotations are on the page. The page changed during the screenshot.");
  }
  // A whole-page image is as wide as the document, so its scale is the pixel
  // density, as for annotations. Without one, the page's own default of 1.
  const dpr =
    fullPage && page?.regions?.length > 0 ? Number(await driver.execute(() => window.devicePixelRatio)) : NaN;
  return {
    buffer: await burnInLiveBlurs(sharp, buffer, page, fullPage ? (dpr > 0 ? dpr : 1) : undefined),
    stable: captured!.stable,
    fullPage: !!fullPage,
  };
}

async function restoreFullPage(restore: (() => Promise<void>) | undefined, config: any): Promise<void> {
  try {
    await restore?.();
  } catch (error: any) {
    log(config ?? {}, "warning", `Couldn't restore the window size and scroll after the \`fullPage\` screenshot: ${error?.message ?? error}`);
  }
}

async function liveBlurs(driver: any, call: (driver: any) => Promise<any>): Promise<any> {
  if (!(driver?.state?.annotations?.length > 0)) return undefined;
  try {
    return await call(driver);
  } catch (error: any) {
    throw new Error(`Couldn't read where the live \`blur\` annotations are on the page. ${error?.message ?? error}`);
  }
}

// The annotate layer draws its blurs with CSS `backdrop-filter`, which Firefox
// leaves out of WebDriver screenshots, so blur the same regions in the capture
// (ADR 01202). Chrome's capture already shows them, so there they're blurred
// twice: stronger, never weaker. Hiding the layer's blurs for the capture would
// avoid that, but a running recording would catch the page unblurred. Fails
// closed, like the secret blur: no capture beats an unredacted one.
// A whole-page capture (`pageScale` set) uses the blurs in document pixels,
// each frame with its own scroll.
async function burnInLiveBlurs(sharp: any, buffer: Buffer, page: any, pageScale?: number): Promise<Buffer> {
  const source = pageScale ? page?.documentRegions : page?.regions;
  // Weakest first: where blurs overlap, the last one composited is what shows.
  const regions: any[] = Array.isArray(source) ? [...source].sort((a, b) => a.intensity - b.intensity) : [];
  if (regions.length === 0) return buffer;
  const meta = await sharp(buffer).metadata();
  const scale = pageScale ?? computeScale(meta.width, page.viewportWidth);
  const { blurRegions } = annotationsToSvg(
    regions.map((region) => ({
      type: "blur",
      rect: toCanvasRect(region, scale),
      style: { intensity: region.intensity * scale },
    })) as any,
    { width: meta.width, height: meta.height }
  );
  return await compositeAnnotations({ sharp, buffer, svg: "", blurRegions });
}

// Resize the window so the viewport matches the reference and capture again.
// Returns null when no resize applies or the retake didn't match; the window is
// already back by then, so later work sees the page the first capture showed.
// On a match, the caller runs `restore` when the step ends.
async function retakeAtReferenceSize({
  driver,
  captureBuffer,
  referencePath,
  sharp,
  config,
  label,
  options,
}: {
  driver: any;
  captureBuffer: Buffer;
  referencePath: string | Buffer;
  sharp: any;
  config: any;
  label: string;
  options?: CaptureOptions;
}): Promise<{
  restore: () => Promise<void>;
  buffer: Buffer;
  stable: boolean;
  from: Size;
  to: Size;
} | null> {
  let capture: Size;
  let reference: Size;
  let wanted: Size | null;
  let originalWindow: Size;
  try {
    // A malformed image reads back without dimensions: both sides undefined
    // compare equal, so no resize, and the comparison reports the bad image.
    const captureMeta = await sharp(captureBuffer).metadata();
    const referenceMeta = await sharp(referencePath).metadata();
    capture = { width: captureMeta.width, height: captureMeta.height };
    reference = { width: referenceMeta.width, height: referenceMeta.height };
    const metrics = await driver.execute(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio,
    }));
    originalWindow = await driver.getWindowSize();
    const activeHandle = await driver.getWindowHandle?.();
    wanted = referenceViewport({
      target:
        driver.state?.sizeTargetHandle === activeHandle
          ? driver.state?.sizeTarget
          : undefined,
      capture,
      reference,
      dpr: Number(metrics?.dpr),
      viewport: { width: Number(metrics?.width), height: Number(metrics?.height) },
      window: originalWindow,
    });
  } catch {
    // An unreadable reference fails in the comparison, with its own message.
    return null;
  }
  if (!wanted) return null;
  const restore = async () => {
    await driver.setWindowSize(originalWindow.width, originalWindow.height);
  };
  let got: string;
  try {
    await realizeViewport(driver, wanted, config, label, "debug");
    const shot = await takeBrowserScreenshot(driver, sharp, options);
    const retaken = await sharp(shot.buffer).metadata();
    if (
      retaken.width === reference.width &&
      retaken.height === reference.height
    ) {
      return { restore, buffer: shot.buffer, stable: shot.stable, from: capture, to: reference };
    }
    got = `${retaken.width}×${retaken.height}`;
  } catch (error: any) {
    got = `an error: ${error?.message ?? error}`;
  }
  log(
    config,
    "warning",
    `${label}: couldn't render at the reference's ${reference.width}×${reference.height} (got ${got}), so comparing the capture as taken. A headed browser can't grow past the display, and a window can't shrink below the browser's minimum.`
  );
  // A session that can't take the screenshot may not resize back either; that
  // mustn't turn a fallback into a crashed step.
  try {
    await restore();
  } catch (error: any) {
    log(
      config,
      "warning",
      `${label}: couldn't restore the window size after the failed retake: ${error?.message ?? error}`
    );
  }
  return null;
}

// The first free `<name>[-N].diff.png`/`.previous.png` pair in `dir`. A taken
// name is an earlier run of the same step (a `goToStep` loop), so it's kept.
function diffArtifactPaths(dir: string, name: string): { diffPath: string; previousPath: string } {
  for (let n = 1; ; n++) {
    const stem = path.join(dir, n === 1 ? name : `${name}-${n}`);
    const diffPath = `${stem}.diff.png`;
    const previousPath = `${stem}.previous.png`;
    if (!fs.existsSync(diffPath) && !fs.existsSync(previousPath)) return { diffPath, previousPath };
  }
}

// Window restoration lives out here rather than in the body: annotations
// resolve against the live page after capture, so a resize for the reference
// must hold until the step is done, whichever return the body takes. So must
// the capture's `style`, a `fullPage` window grown to the page, and
// `animations: disabled`, so annotations and masks land where the capture
// shows the elements (ADR 01224). They undo in that order; each swallows its
// own failure, so every one runs.
type CaptureSession = {
  restoreWindow?: () => Promise<void>;
  cleanups: (() => Promise<void>)[];
  thaw?: () => Promise<void>;
};
async function saveScreenshot(
  args: Parameters<typeof captureScreenshot>[0]
) {
  const session: CaptureSession = { cleanups: [] };
  try {
    return await captureScreenshot(args, session);
  } finally {
    for (const cleanup of session.cleanups) await cleanup();
    try {
      await session.restoreWindow?.();
    } catch (error: any) {
      log(
        args.config,
        "warning",
        `Couldn't restore the window size after resizing for a screenshot reference: ${error?.message ?? error}`
      );
    }
    try {
      await session.thaw?.();
    } catch {
      // A page that navigated away has no animations left to resume.
    }
  }
}

// `internal` is a core-only seam (not a schema field): recording checkpoints
// run comparisons against persistent baselines that must never be written
// mid-span — baseline writes belong to stopRecord (ADR 01075). In compareOnly
// mode the fresh capture always persists to `capturePath` (staging) instead,
// and a missing reference reports `outputs.baselineMissing` rather than
// seeding the file.
async function captureScreenshot({
  config,
  step,
  driver,
  appSession,
  processRegistry,
  surfaceTracker,
  internal,
  annotationTheme,
  screenshotsDir,
}: {
  config: any;
  step: any;
  driver: any;
  appSession?: any;
  processRegistry?: Map<string, any>;
  surfaceTracker?: ActiveSurfaceTracker;
  internal?: { compareOnly: true; capturePath: string };
  // The resolved annotation theme (test > spec > config > built-in). The
  // runner resolves it where spec/test are in scope and passes it down; when
  // absent (direct callers, unit tests) we fall back to the config level so a
  // config-only theme still applies.
  annotationTheme?: any;
  // Where a URL reference's capture goes: the context's `screenshots/` folder
  // in the run folder, which the runner knows (ADR 01173). A function, so the
  // run folder is only created when a capture needs it. Direct callers fall
  // back to the run folder's own `screenshots/`.
  screenshotsDir?: () => string;
}, session: CaptureSession) {
  let result: any = {
    status: "PASS",
    description: "Saved screenshot.",
    outputs: {
      changed: false, // Indicates if screenshot was changed/replaced
    },
  };
  let element: any;

  // ---------------------------------------------------------------------------
  // Unified assertion model (mirrors runShell.ts / httpRequest.ts / findElement.ts).
  //
  // Each implicit VERIFICATION check is a `$$` runtime EXPRESSION evaluated by
  // the shared engine (`evaluateImplicitAssertions`). We do NOT compute
  // PASS/FAIL/WARNING inline. Instead we (1) compute the derived input the
  // expression references and EXPOSE it as an output, (2) push an APPLICABLE
  // spec onto `specs` IN ORDER, then (3) hand the ordered list to the shared
  // engine, which performs the in-order evaluation, the FAIL short-circuit
  // (later applicable checks become SKIPPED), and the
  // FAIL > WARNING > SKIPPED > PASS roll-up.
  //
  // Applicable verification specs, IN ORDER:
  //   (1) crop element found      `$$outputs.cropElementFound == true`      (fail)    — only when `crop` is set
  //   (2) element fits viewport   `$$outputs.fitsViewport == true`          (fail)    — only when `crop` is set
  //   (2b) page settled           `$$outputs.stable == true`                (warning) — only when `stable` is set
  //   (3) annotation targets found `$$outputs.annotationTargetsFound == true` (fail)   — only when `annotations` is set
  //   (4) annotations in bounds   `$$outputs.annotationsInBounds == true`   (warning) — only when `annotations` is set
  //   (5) aspect ratios match     `$$outputs.aspectRatioMatches == true`    (fail)    — only when comparing against an existing/URL reference
  //   (6) variation <= max        `$$outputs.variation <= <max>`            (warning) — only when comparing against an existing/URL reference
  //
  // EXECUTION errors (NOT assertions) still return FAIL with NO assertion
  // records, preserving the prior early returns + messages exactly:
  //   - can't load sharp/PNG/pixelmatch; invalid step; can't fetch the URL
  //     reference; path escapes the run folder; the underlying findElement call
  //     itself errors; can't capture; can't decode PNG; can't crop/extract.
  // SKIPPED is preserved when the file exists and overwrite is "false".
  //
  // ALL existing outputs (`screenshotPath`, `changed`, `referenceUrl`,
  // `sourceIntegration`, `element`) and every file write/overwrite/rename side
  // effect (including the URL-reference read-only path) are preserved exactly.
  // `evaluateApplicable()` is the single helper that runs the engine over the
  // specs gathered so far and stamps `result.assertions` + `result.status`; it
  // is called at every terminal point.
  const specs: ImplicitAssertionSpec[] = [];
  const evaluateApplicable = async () => {
    const ctx = buildConditionContext({ outputs: result.outputs });
    const { assertions, status } = await evaluateImplicitAssertions(specs, ctx);
    result.assertions = assertions;
    result.status = status;
    return result;
  };

  // Validate step payload
  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }
  // The effective step (ADR 01167): an object with its defaults filled, and a
  // `path` (ADR 01173). `false` is the one other value, and it disables the
  // step, before the image libraries load.
  step = isValidStep.object;
  if (step.screenshot === false) {
    result.status = "SKIPPED";
    result.description = "Skipped: `screenshot` is `false`.";
    return result;
  }
  // Run-wide override (ADR 01222); recording checkpoints keep theirs (ADR 01075).
  if (config?.overwriteScreenshots && !internal?.compareOnly) step.screenshot.overwrite = config.overwriteScreenshots;

  // Lazy-load heavy deps once per saveScreenshot invocation; ensureRuntime
  // already materialized them ahead of step execution. The ctx threads
  // through so a user-overridden cacheDir resolves from the same location
  // the JIT pre-flight installer used.
  //
  // Surface lazy-load failures as a step-level FAIL rather than letting
  // them escape and abort the whole run. A broken runtime cache (the
  // user wiped <cacheDir>/runtime by hand, or npm failed mid-install)
  // should produce a clean failed screenshot report, not a fatal.
  const loadCtx = { cacheDir: config?.cacheDir };
  let sharp: any;
  let PNG: any;
  try {
    sharp = await getSharp(loadCtx);
    PNG = await getPng(loadCtx);
  } catch (error: any) {
    result.status = "FAIL";
    result.description = `Couldn't load screenshot runtime dependencies. ${error?.message ?? error}`;
    return result;
  }

  // Multi-surface Phase 3/4 + native app surfaces (phase A1): focus the
  // session + window/tab to capture (a cross-session browser reference
  // resolves to that session's driver), or capture through the app session's
  // driver. The path/overwrite/URL-reference/pixel-comparison machinery below
  // is file-based and driver-agnostic, so app captures get it all for free;
  // only the capture call itself swaps drivers. Crop stays browser-only.
  let captureDriver = driver;
  let isAppCapture = false;
  let appEntry: any = null;
  let appWindowTarget: any = null;
  // Uniform surface routing (ADR 01081): classify the step's target — the
  // explicit `surface` reference, or the context's active surface — then
  // capture through that surface's driver.
  const target = resolveTargetSurface({
    surface: step.screenshot.surface,
    tracker: surfaceTracker,
    driver,
    appSession,
    processRegistry,
  });
  if (target.kind === "error") {
    result.status = "FAIL";
    result.description = target.message;
    return result;
  }
  if (target.kind === "process") {
    // A background process has no screen to capture — a capability gap, not
    // a reroute.
    result.status = "FAIL";
    result.description = `Couldn't take the screenshot: the resolved surface is the background process \`${target.name}\`, which doesn't support screenshot steps. Target a browser or app surface with \`surface\`.`;
    return result;
  }
  if (target.kind === "app") {
    const appRef = { entry: target.entry, window: target.window };
    // Window selectors (ADR 01036): resolve to a real window. Selector-less
    // app captures use the sticky/default window — on macOS that's the
    // window ELEMENT (Mac2's driver screenshot is the whole display).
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
    }
    if (step.screenshot.crop) {
      result.status = "FAIL";
      result.description =
        "Couldn't take the screenshot: `crop` isn't supported on app captures yet; it relies on browser viewport APIs. Capture the window and crop downstream, or omit `crop`.";
      return result;
    }
    // The schema rejects these with an `{ app }` surface; a bare name or the
    // active surface only resolves to an app here.
    if (step.screenshot.fullPage === true) {
      result.status = "FAIL";
      result.description =
        "Couldn't take the screenshot: `fullPage` isn't supported on app captures; it captures a scrollable web page. Omit `fullPage`.";
      return result;
    }
    if (step.screenshot.animations === "disabled") {
      result.status = "FAIL";
      result.description =
        "Couldn't take the screenshot: `animations` isn't supported on app captures; it stops a web page's animations. Omit `animations`.";
      return result;
    }
    const switchedApp = await ensureAppForeground(appRef.entry!, appSession);
    if (switchedApp.error) {
      result.status = "FAIL";
      result.description = switchedApp.error;
      return result;
    }
    captureDriver = appRef.entry!.driver;
    appEntry = appRef.entry!;
    isAppCapture = true;
  } else if (target.surface !== undefined) {
    const switched = await switchToSurface(driver, target.surface);
    if (!switched.ok) {
      result.status = "FAIL";
      result.description = switched.message;
      return result;
    }
    driver = switched.driver ?? driver;
    captureDriver = driver;
  }

  // Defense-in-depth: the resolver should never route here without a driver,
  // but a missing one must be a clean FAIL, not a TypeError. Checked BEFORE
  // the path/crop handling below, which dereferences `driver` for crop
  // geometry.
  if (!captureDriver) {
    result.status = "FAIL";
    result.description =
      "Couldn't find a surface to act on. Open one first with `startSurface` (or `goTo` for a browser), or name one with `surface`.";
    return result;
  }

  let filePath = step.screenshot.path;
  let existFilePath;
  // A URL reference's downloaded bytes. Read these, never the temp file: a
  // concurrent run's cleanTemp() can delete it before the comparison.
  let urlReferenceBytes: Buffer | undefined;
  let dir: string;
  // The normalizer names a capture for its step, so only a step with no
  // `stepId` (a getRunner() caller's) can arrive without a path.
  if (filePath === undefined) {
    result.status = "FAIL";
    result.description = "Couldn't name the screenshot. Set `path`, or set the step's `stepId`.";
    return result;
  }

  // Detect URL paths. A URL `path` is treated as a read-only reference:
  // we download it to a temp file for comparison, and write the new capture
  // to a local run-specific folder (URLs can't be written back to).
  const isUrlPath = /^https?:\/\//i.test(filePath);
  // Substitution already ran, so a `$VAR` left in the path or directory is a
  // variable that isn't set. Writing to a folder named after it helps no one.
  const unset = (isUrlPath ? ["directory"] : ["path", "directory"]).find((key) => hasVariable(step.screenshot[key]));
  if (unset) {
    result.status = "FAIL";
    result.description = `Couldn't save the screenshot. \`${unset}\` (\`${step.screenshot[unset]}\`) has a variable that isn't set.`;
    return result;
  }
  const originalUrlPath = isUrlPath ? filePath : undefined;
  // Safe form for logs/descriptions/outputs: strips query + fragment so
  // presigned-URL signatures/tokens don't leak into the report.
  const redactedUrl = isUrlPath ? redactUrlForOutput(filePath) : undefined;

  if (isUrlPath) {
    const fetched: any = await fetchFile(originalUrlPath!, { binary: true });
    if (fetched.result !== "success") {
      result.status = "FAIL";
      // A guard error's message is complete; don't wrap it.
      const msg = fetched.message?.message ?? String(fetched.message);
      result.description = fetched.message instanceof UrlGuardError
        ? msg
        : `Couldn't fetch remote reference image (${redactedUrl}): ${msg}`;
      return result;
    }
    existFilePath = fetched.path;
    urlReferenceBytes = fetched.data;

    // URL-derived names can contain path separators (`/`, `\`) or `..`
    // segments. `path.basename` on a slash-normalized string strips directory
    // components; we also sanitize any residual traversal and prepend stepId
    // so two URL screenshots with the same basename don't clobber each other.
    let urlPathname: string;
    try {
      urlPathname = new URL(originalUrlPath!).pathname;
    } catch {
      urlPathname = originalUrlPath!;
    }
    const rawBase = path.basename(
      urlPathname.split("?")[0].split("#")[0].replace(/\\/g, "/")
    );
    // Also strip characters that are invalid in filenames on Windows
    // (`< > : " | ? *` and control chars). Without this, a URL segment like
    // `img:v2.png` would build a path the Windows file system refuses to
    // create. Shared helper so the rule stays consistent with fetchFile.
    const safeBase = sanitizeFilesystemName(rawBase, `${step.stepId}.png`);

    dir = screenshotsDir?.() ?? path.join(getRunOutputDir(config), "screenshots");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    // Append a per-capture suffix so URL refs that share a basename (or a
    // future code path that reuses `stepId`) can't clobber each other.
    const captureId = `${step.stepId || "screenshot"}_${Date.now()}`;
    filePath = path.join(dir, `${captureId}_${safeBase}`);

    // Defense in depth: the resolved capture path must stay inside `dir`.
    const resolvedDir = path.resolve(dir);
    const resolvedFile = path.resolve(filePath);
    if (!resolvedFile.startsWith(resolvedDir + path.sep)) {
      result.status = "FAIL";
      result.description = `Couldn't save the screenshot, because ${resolvedFile} is outside the run folder.`;
      return result;
    }

    // Overwrite semantics can't apply to a URL. The comparison block below
    // gates every mutating branch on `!isUrlPath`, so we log the user's
    // original value and leave `step.screenshot.overwrite` untouched — the
    // reported step object continues to reflect what they actually specified.
    if (step.screenshot.overwrite !== "false") {
      log(
        config,
        "debug",
        `Screenshot path is a URL (${redactedUrl}); overwrite is ignored, running comparison only.`
      );
    }
  } else {
    // Set path directory
    dir = path.dirname(filePath);
    // If `dir` doesn't exist, create it. Compare-only callers never write
    // the target path, so creating its directory mid-span would litter an
    // empty baseline folder that seeding (stopRecord) owns.
    if (!internal?.compareOnly && !fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // Check if file already exists
    if (fs.existsSync(filePath)) {
      if (step.screenshot.overwrite == "false") {
        // File already exists
        result.status = "SKIPPED";
        result.description = `Skipped: file already exists at \`${filePath}\`. Set \`overwrite\` to \`true\` to replace it.`;
        // No verification specs were gathered (we short-circuit before capture
        // and comparison), but keep the `assertions` shape consistent with every
        // other return path — an empty array rather than undefined. The SKIPPED
        // status itself is unchanged.
        result.assertions = [];
        return result;
      } else {
        // Compare against (and possibly overwrite) the existing file in place.
        // No temp capture file is created — the capture stays in memory until
        // the single final write, so `filePath` remains the real target.
        existFilePath = filePath;
      }
    }
  }

  // A box crop (#106, ADR 01316) is a fixed region of the viewport, in CSS
  // pixels. There's no element to find or scroll to; it only has to fit.
  const cropBox = typeof step.screenshot.crop?.width === "number" ? step.screenshot.crop : null;
  // The viewport the box was checked against, to tell rounding from a resize later.
  let boxViewport: { width: number; height: number } | undefined;
  if (cropBox) {
    const viewport = await driver.execute(() => {
      return {
        width: window.innerWidth,
        height: window.innerHeight,
      };
    });
    const fitsViewport =
      cropBox.x + cropBox.width <= viewport.width &&
      cropBox.y + cropBox.height <= viewport.height;
    boxViewport = viewport;
    result.outputs.fitsViewport = fitsViewport;
    specs.push({
      statement: `$$outputs.fitsViewport == true`,
      severity: "fail",
    });
    if (!fitsViewport) {
      result.description = `Couldn't fit the box in the viewport: it ends at ${cropBox.x + cropBox.width}×${cropBox.y + cropBox.height} CSS pixels, but the viewport is ${viewport.width}×${viewport.height}.`;
      return await evaluateApplicable();
    }
  } else if (step.screenshot.crop) {
    let findStep;
    if (typeof step.screenshot.crop === "string") {
      findStep = {
        find: step.screenshot.crop,
      };
    } else {
      findStep = {
        find: {
          selector: step.screenshot.crop?.selector,
          elementText: step.screenshot.crop?.elementText,
          elementId: step.screenshot.crop?.elementId,
          elementTestId: step.screenshot.crop?.elementTestId,
          elementClass: step.screenshot.crop?.elementClass,
          elementAttribute: step.screenshot.crop?.elementAttribute,
          elementAria: step.screenshot.crop?.elementAria,
          elementImage: step.screenshot.crop?.elementImage,
          timeout: step.screenshot.crop?.timeout,
        },
      };
    }
    const findResult = await findElement({
      config,
      step: findStep,
      driver,
      nearMatches: false,
    });
    // (1) Crop element existence is a VERIFICATION ASSERTION. findElement FAILs
    // when no element matches, so `findResult.status === "FAIL"` (or a missing
    // rawElement) means the crop target wasn't found: expose
    // `outputs.cropElementFound = false`, push the spec, and evaluate -> FAIL.
    // This preserves the prior `Couldn't find element to crop.` FAIL status
    // (capture never runs). When the element IS found, the spec PASSes and we
    // continue to capture.
    element = findResult.outputs?.rawElement;
    if (findResult.status === "FAIL" || !element) {
      result.outputs.cropElementFound = false;
      specs.push({
        statement: `$$outputs.cropElementFound == true`,
        severity: "fail",
      });
      result.description = `Couldn't find the element to crop. ${findResult.description}`;
      return await evaluateApplicable();
    }
    result.outputs.cropElementFound = true;
    specs.push({
      statement: `$$outputs.cropElementFound == true`,
      severity: "fail",
    });
    if (element) result.outputs.element = findResult.outputs.element;
    // Determine if element bounding box + padding is within viewport
    const rect = {
      ...(await element.getLocation()),
      ...(await element.getSize()),
    };
    const viewport = await driver.execute(() => {
      return {
        width: window.innerWidth,
        height: window.innerHeight,
      };
    });

    // Calculate padding
    let padding = { top: 0, right: 0, bottom: 0, left: 0 };
    if (typeof step.screenshot.crop.padding === "number") {
      padding.top = step.screenshot.crop.padding;
      padding.right = step.screenshot.crop.padding;
      padding.bottom = step.screenshot.crop.padding;
      padding.left = step.screenshot.crop.padding;
    } else if (typeof step.screenshot.crop.padding === "object") {
      padding = step.screenshot.crop.padding;
    }

    // (2) Element fits the viewport is a VERIFICATION ASSERTION. Compute the
    // boolean with the existing logic, expose it as `outputs.fitsViewport`, and
    // push the spec. When it's false we evaluate immediately and return (capture
    // never runs), preserving the prior `Element can't fit in viewport.` FAIL.
    const fitsViewport =
      rect.width + padding.right + padding.left <= viewport.width &&
      rect.height + padding.top + padding.bottom <= viewport.height;
    result.outputs.fitsViewport = fitsViewport;
    specs.push({
      statement: `$$outputs.fitsViewport == true`,
      severity: "fail",
    });
    if (!fitsViewport) {
      result.description = `Couldn't crop to the element, because it can't fit in the viewport.`;
      return await evaluateApplicable();
    }

    // Scroll the element to the center of the viewport. At the top edge a
    // fixed or sticky header covers it, and the crop shows the header (#145).
    // The padded rect fits the viewport (checked above), so centered it's
    // fully in view. A match on screen is already in view, and scrolling would
    // move it away from its rect.
    // ponytail: a fixed header taller than half the viewport can still cover
    // a centered element; detect occlusion with elementFromPoint if that bites.
    if (!isVisualMatch(element)) {
      await driver.execute((el: any) => {
        el.scrollIntoView({
          block: "center",
          inline: "center",
          behavior: "instant",
        });
      }, element);

      // Wait for scroll to complete
      await driver.pause(RENDER_SETTLE_MS);
    }
  }

  // Hide the synthetic cursor during capture so it isn't baked into the image,
  // then always restore it in `finally` — otherwise a capture failure mid-way
  // would leave the pointer hidden for every later step in a recording.
  // App captures skip this: the synthetic cursor lives in the browser DOM,
  // which isn't in a native window's pixels (and `driver` may not even exist
  // in an app-only context).
  const recordingActive = !isAppCapture && isRecordingActive(driver);
  // Capture straight into an in-memory PNG buffer instead of round-tripping
  // through disk. Browser captures use WebDriver's `takeScreenshot()` (base64
  // PNG) — the exact command `saveScreenshot(path)` runs internally before it
  // writes the file, so the decoded bytes are IDENTICAL to what the old
  // `saveScreenshot(filePath)` would have persisted (byte-equivalence for the
  // no-crop path). App captures keep the file-based window-strategy capture
  // (its driver API is file-based here): we stage it in a short-lived scratch
  // file, read it back, and delete it so the rest of the pipeline is uniformly
  // buffer-based. Nothing is written to `filePath`/`existFilePath` yet — the
  // final PNG lands on disk exactly once, at the end.
  let captureBuffer: Buffer;
  let captureStable = true;
  const captureOptions: CaptureOptions = {
    style: step.screenshot.style,
    stable: step.screenshot.stable,
    fullPage: step.screenshot.fullPage === true,
    animations: step.screenshot.animations,
    config,
    label: `Screenshot ${step.stepId}`,
    // The `style` and a grown window stay until geometry is read, like the
    // freeze. The reference retake defers its own too.
    defer: (cleanup) => {
      session.cleanups.push(cleanup);
    },
  };
  // A whole-page capture: element rects are read relative to the document
  // (ADR 01224).
  let wholePage = false;
  let appScratchPath: string | undefined;
  try {
    if (recordingActive) {
      await driver.execute(() => {
        const pointer = document.querySelector("dd-mouse-pointer") as any;
        if (pointer) pointer.style.display = "none";
      });
    }
    // Capture: app captures go through the window strategy (window element on
    // macOS, current-root driver capture on Windows) into a scratch file we
    // immediately read into the buffer flow; browser captures use the session
    // driver's in-memory `takeScreenshot()`.
    if (isAppCapture) {
      appScratchPath = path.join(
        dir,
        `.appcapture_${step.stepId || "screenshot"}_${Date.now()}.png`
      );
      const scratch = appScratchPath;
      // `stable` only compares PNGs, so it works on app windows too.
      ({ buffer: captureBuffer, stable: captureStable } = await captureUntilStable(async () => {
        await appWindowScreenshot(appEntry, appWindowTarget, scratch);
        return fs.readFileSync(scratch);
      }, captureOptions.stable));
    } else {
      // The page stays frozen until the step ends, after annotation and mask
      // geometry is read; `saveScreenshot` thaws it, even on a failure.
      if (captureOptions.animations === "disabled") {
        session.thaw = async () => {
          await captureDriver.execute(thawAnimations);
        };
      }
      ({
        buffer: captureBuffer,
        stable: captureStable,
        fullPage: wholePage,
      } = await takeBrowserScreenshot(captureDriver, sharp, captureOptions));
    }
  } catch (error) {
    if (error instanceof CaptureSkipped) {
      result.status = "SKIPPED";
      result.description = error.message;
      result.assertions = [];
      return result;
    }
    // Couldn't capture screenshot
    result.status = "FAIL";
    result.description = `Couldn't take the screenshot: ${(error as any)?.message ?? error}`;
    return result;
  } finally {
    // Best-effort scratch cleanup (app captures only); a throw here must not
    // mask the result.
    if (appScratchPath && fs.existsSync(appScratchPath)) {
      try {
        fs.unlinkSync(appScratchPath);
      } catch {
        /* scratch cleanup is non-essential */
      }
    }
    if (recordingActive) {
      // Best-effort: a throw here (e.g. an unstable session) must not override a
      // successful screenshot result or mask the caught error above — exceptions
      // in `finally` take precedence over returns.
      try {
        await driver.execute(() => {
          const pointer = document.querySelector("dd-mouse-pointer") as any;
          if (pointer) pointer.style.display = "block";
        });
      } catch {
        /* cursor restore is non-essential */
      }
    }
  }

  // The reference's size wins over this environment's (#769, ADR 01144): when
  // they differ, resize the window to the reference's viewport and capture
  // again rather than resampling. Not for crops (their size is the element's),
  // app windows, an unconditional local overwrite (nothing to compare), or
  // recordings (the resize would show in the video). The automatic recording a
  // default run adds is an archive, so it doesn't cost that run the resize
  // (ADR 01177).
  const resizeShowsInVideo =
    recordingActive &&
    driver.state.recordings.some((recording: any) => !recording?.defaulted);
  if (
    !isAppCapture &&
    !step.screenshot.crop &&
    !wholePage &&
    existFilePath &&
    !(step.screenshot.overwrite === "true" && !isUrlPath) &&
    !internal?.compareOnly &&
    !resizeShowsInVideo
  ) {
    const retake = await retakeAtReferenceSize({
      driver: captureDriver,
      captureBuffer,
      referencePath: urlReferenceBytes ?? existFilePath,
      sharp,
      config,
      label: `Screenshot ${step.stepId}`,
      options: captureOptions,
    });
    if (retake) {
      session.restoreWindow = retake.restore;
      captureBuffer = retake.buffer;
      captureStable = retake.stable;
      result.outputs.resizedToReference = { from: retake.from, to: retake.to };
      result.description += ` Resized the window to match the reference's ${retake.to.width}×${retake.to.height} before comparing.`;
    }
  }

  // A page that never settled is still saved: a WARNING, not a FAIL.
  if (step.screenshot.stable) {
    result.outputs.stable = captureStable;
    specs.push({ statement: `$$outputs.stable == true`, severity: "warning" });
    if (!captureStable) {
      result.description += ` Page kept changing for ${STABLE_TIMEOUT_MS / 1000} seconds, so the screenshot may not be stable.`;
    }
  }

  // If crop is set, compute element bounds and crop the captured buffer in
  // memory (no temp file, no re-read, no rename). `finalBuffer` carries the
  // bytes we ultimately write.
  let finalBuffer: Buffer = captureBuffer;
  // Where the final canvas starts within the capture, in image pixels.
  // Annotations resolve against the capture (that's the space element rects
  // live in) but draw onto the cropped canvas, so their rects shift by this.
  let cropOrigin = { x: 0, y: 0 };
  if (step.screenshot.crop) {
    let padding = { top: 0, right: 0, bottom: 0, left: 0 };
    if (typeof step.screenshot.crop.padding === "number") {
      padding.top = step.screenshot.crop.padding;
      padding.right = step.screenshot.crop.padding;
      padding.bottom = step.screenshot.crop.padding;
      padding.left = step.screenshot.crop.padding;
    } else if (typeof step.screenshot.crop.padding === "object") {
      padding = step.screenshot.crop.padding;
    }

    // Get pixel density
    const pixelDensity = await driver.execute(() => window.devicePixelRatio);

    // Get the bounding rectangle of the element relative to the viewport after scroll
    const rect = cropBox
      ? { x: cropBox.x, y: cropBox.y, width: cropBox.width, height: cropBox.height }
      : isVisualMatch(element)
      ? { ...visualRect(element) }
      : await driver.execute((el: any) => {
          const bounds = el.getBoundingClientRect();
          return {
            x: bounds.left,
            y: bounds.top,
            width: bounds.width,
            height: bounds.height,
          };
        }, element);
    log(config, "debug", { rect });

    // Calculate the padding based on the provided padding values
    rect.x -= padding.left;
    rect.y -= padding.top;
    rect.width += padding.left + padding.right;
    rect.height += padding.top + padding.bottom;

    // Scale the values based on the pixel density
    rect.x *= pixelDensity;
    rect.y *= pixelDensity;
    rect.width *= pixelDensity;
    rect.height *= pixelDensity;

    // Round the values to integers
    rect.x = Math.round(rect.x);
    rect.y = Math.round(rect.y);
    rect.width = Math.round(rect.width);
    rect.height = Math.round(rect.height);

    // Clamp values to stay within image bounds (metadata read from the buffer)
    const imgMeta = await sharp(captureBuffer).metadata();
    if (cropBox) {
      // A box is never shifted (ADR 01316): if the window changed size after
      // the viewport check, the capture no longer holds it. Round the box's
      // edges, not its size, so a fractional pixel density can't push a box
      // flush with the edge past it. A sub-pixel box still keeps 1 image
      // pixel each way.
      const right = Math.round((cropBox.x + cropBox.width) * pixelDensity);
      const bottom = Math.round((cropBox.y + cropBox.height) * pixelDensity);
      // Whether the 1px minimum, not the box, set an edge, for the message below.
      const subPixel = right - rect.x < 1 || bottom - rect.y < 1;
      rect.width = Math.max(1, right - rect.x);
      rect.height = Math.max(1, bottom - rect.y);
      // The browser rounds innerWidth/innerHeight to whole CSS pixels, so at a
      // fractional density a box flush with the edge can scale past a capture
      // nothing resized, by up to half a CSS pixel: round(dpr / 2) image
      // pixels. Trim that much; more is a resize. A whole-number density
      // scales exactly, so there any overshoot is a real resize and fails.
      if (!Number.isInteger(pixelDensity)) {
        const allowance = Math.max(1, Math.round(pixelDensity / 2));
        const overX = rect.x + rect.width - imgMeta.width!;
        const overY = rect.y + rect.height - imgMeta.height!;
        // Only rounding if the capture is the checked viewport's size give or
        // take that allowance. A capture further off is a resize, and fails.
        const roundedX = Math.abs(Math.round(boxViewport!.width * pixelDensity) - imgMeta.width!) <= allowance;
        const roundedY = Math.abs(Math.round(boxViewport!.height * pixelDensity) - imgMeta.height!) <= allowance;
        if (roundedX && overX > 0 && overX <= allowance && rect.width > overX) rect.width -= overX;
        if (roundedY && overY > 0 && overY <= allowance && rect.height > overY) rect.height -= overY;
      }
      // Check the final rectangle, after the 1px minimum, so a sub-pixel box
      // at the edge can't slip past and then be shifted by the clamp.
      const endX = rect.x + rect.width;
      const endY = rect.y + rect.height;
      if (endX > imgMeta.width! || endY > imgMeta.height!) {
        result.status = "FAIL";
        // A sub-pixel box at the edge can't grow inward: that would shift it.
        result.description =
          subPixel && endX <= imgMeta.width! + 1 && endY <= imgMeta.height! + 1
            ? "Couldn't crop to the box: it's smaller than an image pixel at the edge of the capture, so the 1-pixel minimum would end past it. Make the box at least 1 pixel, or move it in from the edge."
            : `Couldn't crop to the box: it ends at ${endX}×${endY} image pixels, but the capture is ${imgMeta.width}×${imgMeta.height}. The window may have changed size after the viewport check.`;
        return result;
      }
    }
    const clamped = clampCropRect(rect, imgMeta.width!, imgMeta.height!);
    rect.x = clamped.x;
    rect.y = clamped.y;
    rect.width = clamped.width;
    rect.height = clamped.height;

    log(config, "debug", { padded_rect: rect });
    cropOrigin = { x: rect.x, y: rect.y };

    // Extract the cropped region straight to a PNG buffer. This matches the
    // prior sharp(...).extract(...).toFile("….png") encoding (PNG output),
    // just without the temp file + rename.
    try {
      finalBuffer = await sharp(captureBuffer)
        .extract({
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
        })
        .png()
        .toBuffer();
    } catch (error) {
      result.status = "FAIL";
      result.description = `Couldn't crop the image: ${(error as any)?.message ?? error}`;
      return result;
    }
  }

  // Burn annotations into the buffer, after any crop and before the single
  // write. Annotations are composited in image space rather than injected into
  // the page: that keeps the page under test untouched, works identically on
  // app surfaces, and can't flash into a recording that's running concurrently.
  // How element rects map onto the final canvas, shared by annotations and
  // masks (ADR 01218) so both land in the same place. Computed once, on first
  // use. Neither changes the canvas size, so it stays valid after annotating.
  let geometry:
    | { canvas: { width: number; height: number }; scale: number; windowOrigin: { x: number; y: number }; logicalWidth: unknown }
    | undefined;
  const captureGeometry = async () => {
    if (geometry) return geometry;
    // Without a crop these are the same buffer, so read metadata once.
    const captureMeta = await sharp(captureBuffer).metadata();
    const canvasMeta =
      finalBuffer === captureBuffer
        ? captureMeta
        : await sharp(finalBuffer).metadata();
    const canvas = { width: canvasMeta.width!, height: canvasMeta.height! };

    // Scale comes from the CAPTURE, not the cropped canvas: it relates the
    // capture's pixels to the logical units element rects are reported in,
    // and cropping changes the canvas but not that relationship.
    let logicalWidth: unknown;
    let windowOrigin = { x: 0, y: 0 };
    if (isAppCapture) {
      const windowRect = await appWindowRect(appEntry, appWindowTarget);
      if (windowRect) {
        logicalWidth = windowRect.w;
        // Whether native rects need rebasing onto the window is
        // platform-specific — see appWindowOrigin for the evidence.
        windowOrigin = appWindowOrigin(appEntry?.platform, windowRect);
      }
    } else {
      logicalWidth = await driver.execute(() => window.innerWidth);
    }
    let scale = computeScale(captureMeta.width!, logicalWidth);
    // A whole-page image is as wide as the document, not the viewport, so
    // the pixel density is the scale. Element rects add the page scroll they
    // were read with (`documentRelative` below).
    if (wholePage) {
      const dpr = Number(await driver.execute(() => window.devicePixelRatio));
      if (dpr > 0) scale = dpr;
    }
    geometry = { canvas, scale, windowOrigin, logicalWidth };
    return geometry;
  };

  const annotationSpecs = Array.isArray(step.screenshot.annotations)
    ? step.screenshot.annotations
    : [];
  if (annotationSpecs.length > 0) {
    try {
      const { canvas, scale, windowOrigin, logicalWidth } = await captureGeometry();

      const theme = annotationTheme ?? resolveTheme([config?.annotationDefaults]);
      const resolved = annotationSpecs.map((annotation: any) =>
        resolveAnnotation(annotation, theme)
      );
      const { placed, errors } = await resolveAnnotationRects({
        config,
        annotations: resolved,
        driver,
        surface: step.screenshot.surface,
        appSession,
        isAppCapture,
        appDriver: captureDriver,
        windowOrigin,
        canvas,
        scale,
        cropOrigin,
        documentRelative: wholePage,
      });

      // (3) Annotation targets resolved is a VERIFICATION ASSERTION, and a
      // FAILING one: an annotation that silently vanishes is a documentation
      // bug, and for `blur` it's a disclosure — the shot looks redacted but
      // isn't. Better a failed step than a false sense of safety.
      result.outputs.annotationTargetsFound = errors.length === 0;
      specs.push({
        statement: `$$outputs.annotationTargetsFound == true`,
        severity: "fail",
      });
      if (errors.length > 0) {
        result.description = `Couldn't resolve every annotation target. ${errors.join(" ")}`;
        return await evaluateApplicable();
      }

      log(config, "debug", {
        annotations: {
          canvas,
          scale,
          cropOrigin,
          windowOrigin,
          logicalWidth,
          placed: placed.map((item) => ({ type: item.type, rect: item.rect })),
        },
      });

      const { svg, blurRegions } = annotationsToSvg(placed, canvas);

      // (4) Annotations landing inside the canvas is a WARNING-level check: an
      // annotation cropped out of frame still produced a valid image, so don't
      // fail the run — but it's almost always a mistake worth surfacing.
      //
      // Two carve-outs:
      //   - Bounds are edge-INCLUSIVE. A position target like "top-right"
      //     resolves to exactly (width, 0); that's a legitimate placement the
      //     renderer slides back on-canvas, not an escape.
      //   - `all` annotations are exempt. Matching every element and finding
      //     some below the fold is expected, and nothing outside the frame is
      //     in the image to leak — only a TARGETED annotation missing the
      //     frame suggests a mistake.
      const inBounds = placed.every(
        (item) =>
          item.all ||
          (item.rect.x <= canvas.width &&
            item.rect.y <= canvas.height &&
            item.rect.x + item.rect.width >= 0 &&
            item.rect.y + item.rect.height >= 0)
      );
      result.outputs.annotationsInBounds = inBounds;
      specs.push({
        statement: `$$outputs.annotationsInBounds == true`,
        severity: "warning",
      });

      finalBuffer = await compositeAnnotations({
        sharp,
        buffer: finalBuffer,
        svg,
        blurRegions,
      });
    } catch (error) {
      // Compositing failures are EXECUTION errors, not assertions — same
      // contract as the crop extract above.
      result.status = "FAIL";
      result.description = `Couldn't annotate the image: ${(error as any)?.message ?? error}`;
      return result;
    }
  }

  // Record the saved image's actual pixel dimensions — the size the page really
  // rendered (or was cropped to), which can differ from the requested viewport
  // when the browser/OS floors it. Surfacing it here makes the report and any
  // caption reflect ground truth rather than the requested size. Best-effort:
  // never fail the step over a metadata read.
  //
  // Read AFTER annotating so this describes the bytes actually written. The
  // overlay composites at the canvas size and so shouldn't change dimensions,
  // but reporting the pre-annotation size would be a lie waiting to happen.
  try {
    const savedMeta = await sharp(finalBuffer).metadata();
    if (savedMeta.width && savedMeta.height) {
      result.outputs.width = savedMeta.width;
      result.outputs.height = savedMeta.height;
    }
  } catch {
    /* dimensions are best-effort metadata */
  }

  // Write the final (captured or cropped) PNG buffer to disk exactly once. On
  // failure, stamp a step-level FAIL (mirrors the prior capture-write failure)
  // and signal the caller to return.
  const writeFinalPng = (destination: string): boolean => {
    try {
      fs.writeFileSync(destination, finalBuffer);
      return true;
    } catch (error) {
      result.status = "FAIL";
      result.description = `Couldn't save the screenshot to ${path.resolve(destination)}: ${(error as any)?.message ?? error}`;
      return false;
    }
  };

  // URL references always keep the local capture in the run folder for
  // inspection — even on a comparison FAIL — matching the prior behavior where
  // the capture was written before comparison and never deleted on the URL
  // path. Persist it now, before the read-only comparison against the fetched
  // reference. This is the single write of the final PNG on the URL path.
  if (isUrlPath) {
    if (!writeFinalPng(filePath)) return result;
  }

  // Compare-only callers (recording checkpoints) always persist the fresh
  // capture to their staging path — whether a baseline exists or not, and
  // whatever the comparison says. The baseline decision happens later, at
  // stopRecord. This is the single write in compareOnly mode.
  if (internal?.compareOnly) {
    if (!writeFinalPng(internal.capturePath)) return result;
  }

  // If a reference already exists (local target or fetched URL temp):
  // - overwrite "true": replace it with the new capture.
  // - overwrite "aboveVariation": compare, replace only if variance exceeds
  //   the threshold.
  if (existFilePath) {
    // URL paths never take the "overwrite=true" fast path: existFilePath is a
    // temp download, not a user-owned reference, and the local capture is
    // kept in the run folder for inspection.
    if (step.screenshot.overwrite == "true" && !isUrlPath) {
      // Replace old file with the new capture (single write to the target).
      if (!writeFinalPng(existFilePath)) return result;
      result.description += ` Overwrote existing file.`;
      result.outputs.screenshotPath = existFilePath;
      result.outputs.changed = true;
      // Preserve sourceIntegration metadata
      if (step.screenshot.sourceIntegration) {
        result.outputs.sourceIntegration = step.screenshot.sourceIntegration;
      }
      // No comparison was performed (unconditional overwrite), so no comparison
      // assertion is applicable; evaluate whatever specs were gathered (only the
      // crop specs, which already PASSed) -> PASS, matching the prior behavior.
      return await evaluateApplicable();
    }
    let fractionalDiff;

    // Perform numerical pixel diff with pixelmatch
    if (step.screenshot.maxVariation != null) {
      let img1: any;
      let img2: any;
      // The reference as compared, kept so the archived previous image is
      // these bytes even if another step rewrites the file meanwhile.
      let referenceBytes: Buffer;
      try {
        // Decode the existing reference from disk and the freshly captured
        // (optionally cropped) buffer directly — no read-back of a file we
        // just wrote.
        referenceBytes = urlReferenceBytes ?? fs.readFileSync(existFilePath);
        img1 = PNG.sync.read(referenceBytes);
        img2 = PNG.sync.read(finalBuffer);
      } catch (error: any) {
        result.status = "FAIL";
        const cause = String(error?.message ?? error).replace(/\.$/, "");
        result.description = isUrlPath
          ? `Couldn't decode PNG for comparison. The URL reference (${redactedUrl}) may not be a valid PNG: ${cause}.`
          : `Couldn't decode PNG for comparison: ${cause}.`;
        return result;
      }

      // (3) Aspect ratios match is a VERIFICATION ASSERTION. Compute the boolean
      // with the existing helper, expose it as `outputs.aspectRatioMatches`, and
      // push the spec. On mismatch we evaluate immediately and return (the
      // variation spec is never pushed — the diff can't be computed across
      // mismatched ratios), preserving the prior FAIL status exactly.
      const aspectRatioMatches = aspectRatiosMatch(img1, img2);
      result.outputs.aspectRatioMatches = aspectRatioMatches;
      specs.push({
        statement: `$$outputs.aspectRatioMatches == true`,
        severity: "fail",
      });
      if (!aspectRatioMatches) {
        result.description = `Couldn't compare the images, because they have different aspect ratios.`;
        return await evaluateApplicable();
      }

      // Masks (ADR 01218): areas whose pixels don't count toward the
      // comparison. Resolved only here, where a comparison actually runs, in
      // the capture's canvas pixels; painted onto both images further down.
      const maskTargets = Array.isArray(step.screenshot.mask) ? step.screenshot.mask : [];
      let maskRects: { x: number; y: number; width: number; height: number }[] = [];
      // The final canvas (post-crop, post-annotation) the mask rects are in.
      const canvasSize = { width: img2.width, height: img2.height };
      if (maskTargets.length > 0) {
        const { canvas, scale, windowOrigin } = await captureGeometry();
        const { placed, errors } = await resolveAnnotationRects({
          config,
          verb: "mask",
          // An element object masks every match; a string, which could be a
          // selector or display text, masks the first. App finds resolve one
          // element, so they never ask for all.
          annotations: maskTargets.map((target: any) => ({
            target,
            all: typeof target === "object" && !isAppCapture,
          })) as any,
          driver,
          surface: step.screenshot.surface,
          appSession,
          isAppCapture,
          appDriver: captureDriver,
          windowOrigin,
          canvas,
          scale,
          cropOrigin,
          documentRelative: wholePage,
        });

        // A mask that can't be found FAILs: a comparison that quietly ignores
        // nothing is worse than one that stops.
        result.outputs.maskTargetsFound = errors.length === 0;
        specs.push({
          statement: `$$outputs.maskTargetsFound == true`,
          severity: "fail",
        });
        if (errors.length > 0) {
          result.description = `Couldn't find every mask target. ${errors.join(" ")}`;
          return await evaluateApplicable();
        }

        // Clip to the canvas. A targeted (string) mask that lands wholly
        // outside it masks nothing, which is a WARNING; every-match masks are
        // exempt, since matches below the fold are expected.
        const clipped = placed.map((item: any) => {
          const x = Math.max(0, Math.floor(item.rect.x));
          const y = Math.max(0, Math.floor(item.rect.y));
          const right = Math.min(canvas.width, Math.ceil(item.rect.x + item.rect.width));
          const bottom = Math.min(canvas.height, Math.ceil(item.rect.y + item.rect.height));
          return { all: item.all, rect: { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) } };
        });
        maskRects = clipped
          .map((item: any) => item.rect)
          .filter((rect: any) => rect.width > 0 && rect.height > 0);
        result.outputs.maskedRegions = maskRects.length;
        result.outputs.masksInBounds = clipped.every(
          (item: any) => item.all || (item.rect.width > 0 && item.rect.height > 0)
        );
        specs.push({
          statement: `$$outputs.masksInBounds == true`,
          severity: "warning",
        });
      }

      // Bring the images to a common size (ADR 01205). At the same scale (each
      // side within 5%, such as a viewport a pixel shorter) compare the common
      // top-left region: resampling would smear every row into false drift.
      // A larger uniform scale is a devicePixelRatio difference, so resample.
      const width = Math.min(img1.width, img2.width);
      const height = Math.min(img1.height, img2.height);
      const sameScale =
        width / Math.max(img1.width, img2.width) >= 0.95 &&
        height / Math.max(img1.height, img2.height) >= 0.95;
      if (sameScale) {
        for (const img of [img1, img2]) {
          if (img.width === width && img.height === height) continue;
          const cropped = Buffer.alloc(width * height * 4);
          for (let y = 0; y < height; y++)
            img.data.copy(cropped, y * width * 4, y * img.width * 4, (y * img.width + width) * 4);
          img.data = cropped;
        }
      } else {
        // Stay in sharp's raw pipeline (RGBA in → RGBA out); pixelmatch
        // consumes raw RGBA directly.
        const img1ResizedBuffer = await sharp(img1.data, {
          raw: { width: img1.width, height: img1.height, channels: 4 },
        })
          .resize(width, height)
          .raw()
          .toBuffer();
        const img2ResizedBuffer = await sharp(img2.data, {
          raw: { width: img2.width, height: img2.height, channels: 4 },
        })
          .resize(width, height)
          .raw()
          .toBuffer();

        img1.data = img1ResizedBuffer;
        img2.data = img2ResizedBuffer;
      }

      // Paint every mask the same color on both images, so masked pixels
      // always match. The rects are in the capture's pixels: the same-scale
      // path compares the top-left region as-is, and the resample path scales
      // the capture to (width, height), so the rects scale with it.
      if (maskRects.length > 0) {
        const sx = sameScale ? 1 : width / canvasSize.width;
        const sy = sameScale ? 1 : height / canvasSize.height;
        for (const rect of maskRects) {
          paintMask(img1.data, width, height, rect, sx, sy);
          paintMask(img2.data, width, height, rect, sx, sy);
        }
      }

      let pixelmatchFn: any;
      try {
        pixelmatchFn = await getPixelmatch(loadCtx);
      } catch (error: any) {
        // Treat a broken pixelmatch install as a step-level failure rather
        // than letting it abort the run. Mirrors the earlier sharp/PNG
        // guard at saveScreenshot entry.
        result.status = "FAIL";
        result.description = `Couldn't load screenshot comparison dependency (pixelmatch). ${error?.message ?? error}`;
        return result;
      }
      // pixelmatch's per-pixel color tolerance (ADR 01220, amending ADR
      // 01142). The 0.1 default ignores font-smoothing noise; 0 counts any
      // color change, as pixelmatch 7 did.
      const diffImage = Buffer.alloc(width * height * 4);
      const numDiffPixels = pixelmatchFn(
        img1.data,
        img2.data,
        diffImage,
        width,
        height,
        { threshold: step.screenshot.threshold ?? 0.1 }
      );
      fractionalDiff = numDiffPixels / (width * height);

      log(config, "debug", {
        totalPixels: width * height,
        numDiffPixels,
        fractionalDiff,
      });

      // (4) Pixel-diff variation <= maxVariation is a VERIFICATION ASSERTION at
      // WARNING severity. Expose the computed fractional diff as
      // `outputs.variation` and push the spec; the shared engine records WARNING
      // (not FAIL) when it evaluates false, matching the prior `WARNING` status.
      // The file-write side effects below are preserved exactly.
      result.outputs.variation = fractionalDiff;
      result.outputs.diffPixels = numDiffPixels;
      const { maxVariation, maxDiffPixels } = step.screenshot;
      specs.push({
        statement: `$$outputs.variation <= ${maxVariation}`,
        severity: "warning",
      });
      if (maxDiffPixels != null) {
        specs.push({
          statement: `$$outputs.diffPixels <= ${maxDiffPixels}`,
          severity: "warning",
        });
      }

      // Diff images go to the run folder only, never next to the docs, and
      // before any overwrite so the previous reference survives. The stepId
      // keeps references that share a basename from clobbering each other.
      let seeDiff = "";
      if (numDiffPixels > 0) {
        try {
          const outDir = screenshotsDir?.() ?? path.join(getRunOutputDir(config), "screenshots");
          fs.mkdirSync(outDir, { recursive: true });
          const base = path.basename(filePath, path.extname(filePath));
          const name = sanitizeFilesystemName([base, step.stepId].filter(Boolean).join("-"), base);
          const { diffPath, previousPath } = diffArtifactPaths(outDir, name);
          fs.writeFileSync(diffPath, PNG.sync.write({ width, height, data: diffImage } as any));
          fs.writeFileSync(previousPath, referenceBytes!);
          result.outputs.diffPath = diffPath;
          result.outputs.previousPath = previousPath;
          seeDiff = ` See \`${diffPath}\`.`;
        } catch (error: any) {
          log(config, "warning", `Couldn't write the screenshot diff images. ${error?.message ?? error}`);
        }
      }

      const overVariation = fractionalDiff > maxVariation;
      const overPixels = maxDiffPixels != null && numDiffPixels > maxDiffPixels;
      if (overVariation || overPixels) {
        if (
          step.screenshot.overwrite == "aboveVariation" &&
          !isUrlPath &&
          !internal?.compareOnly
        ) {
          // Replace old file with the new capture (single write to the target).
          if (!writeFinalPng(existFilePath)) return result;
        }
        if (overVariation) {
          result.description += ` The difference between the existing screenshot and new screenshot (${fractionalDiff.toFixed(
            2
          )}) is greater than \`maxVariation\` (${maxVariation}).`;
        }
        if (overPixels) {
          result.description += ` Screenshot differs from the reference by ${numDiffPixels} pixels, more than \`maxDiffPixels\` (${maxDiffPixels}).`;
        }
        result.description += seeDiff;
        if (isUrlPath) {
          // URL references are read-only: we can't write back to the remote.
          // Leave `outputs.changed` at its default (false) so upload pipelines
          // like collectChangedFiles()/Heretto don't treat this as something
          // to push, and omit sourceIntegration for the same reason. The
          // drift signal lives in `result.status === "WARNING"` + the local
          // capture path (already written above) + referenceUrl.
          result.outputs.screenshotPath = filePath;
          result.outputs.referenceUrl = redactedUrl;
        } else if (internal?.compareOnly) {
          // Compare-only: the baseline stayed untouched and nothing user-owned
          // changed — keep `outputs.changed` false. The drift signal is the
          // WARNING + outputs.variation; the staged capture carries the pixels.
          result.outputs.screenshotPath = internal.capturePath;
        } else {
          result.outputs.changed = true;
          result.outputs.screenshotPath = existFilePath;
          if (step.screenshot.sourceIntegration) {
            result.outputs.sourceIntegration = step.screenshot.sourceIntegration;
          }
        }
        // The WARNING-severity variation spec evaluates false here -> WARNING
        // (no short-circuit), matching the prior `result.status = "WARNING"`.
        return await evaluateApplicable();
      } else {
        result.description += ` Screenshots are within \`maxVariation\`: ${fractionalDiff.toFixed(
          2
        )}.`;
        if (isUrlPath) {
          result.outputs.screenshotPath = filePath;
          result.outputs.referenceUrl = redactedUrl;
        } else {
          // Within variation: keep the existing reference unchanged. The new
          // capture stayed in memory, so there is no temp file to delete.
          result.outputs.screenshotPath = existFilePath;
          if (step.screenshot.sourceIntegration) {
            result.outputs.sourceIntegration = step.screenshot.sourceIntegration;
          }
        }
      }
    }
  }

  // New screenshot with no reference kept: write the final PNG once and record
  // it. (URL paths already wrote and set screenshotPath above, so they never
  // reach this branch.)
  if (!result.outputs.screenshotPath) {
    if (internal?.compareOnly) {
      // No baseline yet: report it instead of seeding the file — first-run
      // baseline writes belong to stopRecord (ADR 01075). The capture is
      // already staged at internal.capturePath; `changed` stays false so
      // upload pipelines ignore compare-only captures.
      result.outputs.screenshotPath = internal.capturePath;
      result.outputs.baselineMissing = true;
    } else {
      if (!writeFinalPng(filePath)) return result;
      result.outputs.screenshotPath = filePath;
      // Mark new screenshots as changed so they can be uploaded
      result.outputs.changed = true;
      // Preserve sourceIntegration metadata
      if (step.screenshot.sourceIntegration) {
        result.outputs.sourceIntegration = step.screenshot.sourceIntegration;
      }
    }
  }

  // Evaluate the applicable verification specs gathered above (crop existence /
  // viewport / aspect-ratio / within-variation as applicable) through the shared
  // engine and stamp `result.assertions` + `result.status`. A brand-new capture
  // with no reference to compare pushes no comparison specs; with no crop either
  // the spec list is empty -> PASS (capture succeeded). Within-variation falls
  // through here with a PASSing variation spec -> PASS.
  return await evaluateApplicable();
}
