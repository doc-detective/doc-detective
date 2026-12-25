import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import sinon from "sinon";

import {
  clampCropRect,
  aspectRatiosMatch,
  saveScreenshot,
} from "../dist/core/tests/saveScreenshot.js";
import { startRecording } from "../dist/core/tests/startRecording.js";
import { stopRecording, saveBrowserRecording } from "../dist/core/tests/stopRecording.js";
import {
  browserDownloadDir,
  dominantFrameSize,
  getFfmpegPath,
} from "../dist/core/tests/ffmpegRecorder.js";
import { useEffectiveStep, placeCapturePaths } from "../dist/core/tests.js";

const require = createRequire(import.meta.url);

// Lazily resolve sharp; the saveScreenshot crop/compare tests that need real
// image encoding are skipped when the heavy dep isn't installed.
let sharp;
try {
  const mod = require("sharp");
  sharp = mod && (mod.default ?? mod);
} catch {
  sharp = null;
}

async function makePngBuffer(width, height, { r, g, b } = { r: 255, g: 0, b: 0 }) {
  return sharp({
    create: { width, height, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
}

// A fully-featured fake WebDriverIO element so findElement's setElementOutputs
// (which calls getText/getHTML/getTagName/getValue/getLocation/getSize/…) runs
// without throwing. Callers override location/size for the crop geometry.
function makeFakeElement({ location = { x: 0, y: 0 }, size = { width: 10, height: 10 } } = {}) {
  return {
    elementId: "el-fake",
    async waitForExist() {
      return true;
    },
    async getText() {
      return "";
    },
    async getHTML() {
      return "<div></div>";
    },
    async getTagName() {
      return "div";
    },
    async getValue() {
      return "";
    },
    async getAttribute() {
      return null;
    },
    async getLocation() {
      return location;
    },
    async getSize() {
      return size;
    },
    async isClickable() {
      return true;
    },
    async isEnabled() {
      return true;
    },
    async isSelected() {
      return false;
    },
    async isDisplayed() {
      return true;
    },
  };
}

// A fake WebDriver whose takeScreenshot returns a chosen PNG buffer as base64
// (the in-memory capture path saveScreenshot now uses). `saveScreenshot` is
// retained for parity with the real WebdriverIO surface. Optional overrides let
// individual tests supply crop-related hooks (execute/getLocation/getSize/
// pause) — or a throwing takeScreenshot — without a real browser.
function fakeDriver(buffer, overrides = {}) {
  return {
    async takeScreenshot() {
      return buffer.toString("base64");
    },
    async saveScreenshot(filePath) {
      fs.writeFileSync(filePath, buffer);
    },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Pure helpers — clampCropRect (exhaustive) + aspectRatiosMatch (tolerance).
// These extend, not duplicate, test/saveScreenshot.test.js: they cover edge
// cases (exact fit, zero-offset, simultaneous width+height overflow, tolerance
// boundary) not asserted there.
// ---------------------------------------------------------------------------
describe("recording/screenshot coverage: pure helpers", function () {
  describe("clampCropRect (edge cases)", function () {
    it("leaves an exact-fit rect (width==imgW, height==imgH) untouched", function () {
      const r = clampCropRect({ x: 0, y: 0, width: 100, height: 50 }, 100, 50);
      assert.deepEqual(r, { x: 0, y: 0, width: 100, height: 50 });
    });

    it("shrinks BOTH axes when the rect exceeds the image in width and height", function () {
      const r = clampCropRect(
        { x: 30, y: 40, width: 5000, height: 6000 },
        800,
        600,
      );
      assert.deepEqual(r, { x: 0, y: 0, width: 800, height: 600 });
    });

    it("shifts on x while shrinking on y simultaneously", function () {
      // width fits (shift left needed), height overflows the image (shrink).
      const r = clampCropRect(
        { x: 950, y: 10, width: 100, height: 5000 },
        1000,
        400,
      );
      assert.equal(r.x, 900); // 1000 - 100
      assert.equal(r.width, 100);
      assert.equal(r.y, 0);
      assert.equal(r.height, 400);
    });

    it("does not move a rect that ends exactly at the right/bottom edge", function () {
      const r = clampCropRect(
        { x: 900, y: 300, width: 100, height: 100 },
        1000,
        400,
      );
      assert.deepEqual(r, { x: 900, y: 300, width: 100, height: 100 });
    });

    it("handles a zero-sized rect (no NaN, stays in bounds)", function () {
      const r = clampCropRect({ x: -5, y: -5, width: 0, height: 0 }, 100, 100);
      assert.deepEqual(r, { x: 0, y: 0, width: 0, height: 0 });
    });
  });

  describe("aspectRatiosMatch (tolerance boundary)", function () {
    it("accepts a ratio difference exactly at the 5% boundary", function () {
      // ra=1 (100/100); rb such that (rb-ra)/rb == 0.05 -> rb = 1/0.95.
      // Use 100x95 -> rb = 1.0526..., diff/max = 0.05 exactly -> <= 0.05 true.
      assert.equal(
        aspectRatiosMatch({ width: 100, height: 100 }, { width: 100, height: 95 }),
        true,
      );
    });

    it("rejects a ratio difference just past 5%", function () {
      assert.equal(
        aspectRatiosMatch({ width: 100, height: 100 }, { width: 100, height: 90 }),
        false,
      );
    });

    it("is symmetric in argument order", function () {
      const a = { width: 199, height: 27 };
      const b = { width: 199, height: 32 };
      assert.equal(aspectRatiosMatch(a, b), aspectRatiosMatch(b, a));
    });
  });
});

// ---------------------------------------------------------------------------
// saveScreenshot — branches not covered by test/saveScreenshot.test.js.
// All hermetic: fake driver + real sharp/pngjs on locally-constructed PNGs.
// ---------------------------------------------------------------------------
const describeIfSharp = sharp ? describe : describe.skip;

describeIfSharp("saveScreenshot: extra branches", function () {
  this.timeout(20000);
  let tmpDir;
  const config = {};

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-shot-cov-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    sinon.restore();
  });

  it("FAILs on an invalid step definition (missing required shape)", async function () {
    const buf = await makePngBuffer(10, 10);
    const result = await saveScreenshot({
      config,
      // A step that is not a valid step_v3 object.
      step: { stepId: "x", screenshot: 12345 },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't run the step: its definition isn't valid\./);
  });

  it("boolean screenshot:true derives a <stepId>.png path under cwd-relative dir", async function () {
    const buf = await makePngBuffer(12, 12);
    const stepId = `bool_${Date.now()}`;
    const result = await saveScreenshot({
      config,
      step: { stepId, screenshot: true },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "PASS");
    assert.ok(result.outputs.screenshotPath.endsWith(`${stepId}.png`));
    // Clean up the file written into the current working directory.
    try {
      fs.unlinkSync(result.outputs.screenshotPath);
    } catch {
      /* ignore */
    }
  });

  it("string screenshot form is coerced to { path } and captured", async function () {
    const target = path.join(tmpDir, "as-string.png");
    const buf = await makePngBuffer(20, 16);
    const result = await saveScreenshot({
      config,
      step: { stepId: "str1", screenshot: target },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.outputs.screenshotPath, target);
    assert.ok(fs.existsSync(target));
  });

  it("reports the saved screenshot's rendered dimensions in outputs (ground truth)", async function () {
    // The article's workaround was captioning screenshots with the size the
    // page actually rendered. saveScreenshot now reports that size directly, so
    // a floored/emulated viewport is reconcilable against the file.
    const target = path.join(tmpDir, "dims.png");
    const buf = await makePngBuffer(375, 812);
    const result = await saveScreenshot({
      config,
      step: { stepId: "dims1", screenshot: target },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.outputs.width, 375);
    assert.equal(result.outputs.height, 812);
  });

  it("new capture (no reference) preserves sourceIntegration on the output", async function () {
    const target = path.join(tmpDir, "new-si.png");
    const buf = await makePngBuffer(24, 18);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "newsi",
        screenshot: {
          path: target,
          sourceIntegration: { type: "heretto", integrationName: "z" },
        },
      },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.outputs.changed, true);
    assert.deepEqual(result.outputs.sourceIntegration, {
      type: "heretto",
      integrationName: "z",
    });
  });

  it("screenshot.directory (no path) resolves <stepId>.png under that directory", async function () {
    const subdir = path.join(tmpDir, "shots");
    const buf = await makePngBuffer(16, 16);
    // The runner names the file and places it in `directory` (ADR 01173).
    const step = { stepId: "dirshot", screenshot: { directory: subdir } };
    useEffectiveStep(step);
    placeCapturePaths(step, config);
    const result = await saveScreenshot({
      config,
      step,
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "PASS");
    assert.ok(result.outputs.screenshotPath.startsWith(subdir));
    assert.ok(result.outputs.screenshotPath.endsWith("dirshot.png"));
    assert.ok(fs.existsSync(result.outputs.screenshotPath));
  });

  it("resizes a same-aspect reference of different dimensions before diffing", async function () {
    const target = path.join(tmpDir, "resize.png");
    // Reference 200x100 (2:1); new capture 100x50 (2:1) — aspect matches, but
    // dimensions differ, exercising the sharp resize-to-common-size path.
    const refBuf = await makePngBuffer(200, 100, { r: 10, g: 20, b: 30 });
    const newBuf = await makePngBuffer(100, 50, { r: 10, g: 20, b: 30 });
    fs.writeFileSync(target, refBuf);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "resize1",
        screenshot: { path: target, maxVariation: 0.05, overwrite: "aboveVariation" },
      },
      driver: fakeDriver(newBuf),
    });
    // Same solid color at both sizes -> near-zero diff -> within variation.
    assert.equal(result.status, "PASS");
    assert.equal(result.outputs.aspectRatioMatches, true);
    assert.equal(typeof result.outputs.variation, "number");
  });

  it("FAILs when driver.takeScreenshot throws (capture error, no assertions)", async function () {
    const target = path.join(tmpDir, "boom.png");
    const result = await saveScreenshot({
      config,
      step: { stepId: "boom", screenshot: { path: target } },
      driver: {
        async takeScreenshot() {
          throw new Error("device lost");
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't take the screenshot: device lost/);
    // Nothing should have been written to disk on a capture failure.
    assert.equal(fs.existsSync(target), false);
  });

  it("FAILs to fetch a private/unreachable URL reference (offline SSRF guard)", async function () {
    // A private-loopback URL fails the public-host guard / connection before any
    // network round-trip, so this is deterministic offline.
    const buf = await makePngBuffer(10, 10);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "urlfail",
        screenshot: { path: "http://127.0.0.1:1/ref.png" },
      },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't fetch remote reference image/);
    // The redacted URL must not leak a path beyond the origin+pathname.
    assert.match(result.description, /127\.0\.0\.1/);
  });

  it("preserves sourceIntegration on over-variation (aboveVariation) replace", async function () {
    const target = path.join(tmpDir, "shot.png");
    const refBuf = await makePngBuffer(100, 80, { r: 255, g: 0, b: 0 });
    const newBuf = await makePngBuffer(100, 80, { r: 0, g: 0, b: 255 });
    fs.writeFileSync(target, refBuf);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "si1",
        screenshot: {
          path: target,
          maxVariation: 0.05,
          overwrite: "aboveVariation",
          sourceIntegration: { type: "heretto", integrationName: "my-heretto" },
        },
      },
      driver: fakeDriver(newBuf),
    });
    assert.equal(result.status, "WARNING");
    assert.equal(result.outputs.changed, true);
    assert.deepEqual(result.outputs.sourceIntegration, {
      type: "heretto",
      integrationName: "my-heretto",
    });
  });

  it("within-variation carries sourceIntegration and deletes the temp capture", async function () {
    const target = path.join(tmpDir, "shot.png");
    const buf = await makePngBuffer(60, 40);
    fs.writeFileSync(target, buf);
    const filesBefore = fs.readdirSync(tmpDir).length;
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "si2",
        screenshot: {
          path: target,
          maxVariation: 0.05,
          overwrite: "aboveVariation",
          sourceIntegration: { type: "heretto", integrationName: "x" },
        },
      },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(result.outputs.sourceIntegration, {
      type: "heretto",
      integrationName: "x",
    });
    // The temp capture was unlinked; only the original reference remains.
    assert.equal(fs.readdirSync(tmpDir).length, filesBefore);
  });

  it("overwrite:true preserves sourceIntegration on the fast-path replace", async function () {
    const target = path.join(tmpDir, "shot.png");
    const refBuf = await makePngBuffer(30, 20, { r: 255, g: 0, b: 0 });
    const newBuf = await makePngBuffer(30, 20, { r: 0, g: 255, b: 0 });
    fs.writeFileSync(target, refBuf);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "si3",
        screenshot: {
          path: target,
          overwrite: "true",
          sourceIntegration: { type: "heretto", integrationName: "y" },
        },
      },
      driver: fakeDriver(newBuf),
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(result.outputs.sourceIntegration, {
      type: "heretto",
      integrationName: "y",
    });
    assert.equal(result.outputs.changed, true);
  });

  // --- crop paths -----------------------------------------------------------
  // A crop-capable fake driver: findElement runs for real against this driver.
  // findElement resolves an element via driver.$/$$ etc.; to keep this
  // hermetic we drive the "element not found" and "found + fits/!fits" paths
  // through the driver hooks the code reads after findElement.

  it("crop element not found -> FAIL with a cropElementFound assertion", async function () {
    const target = path.join(tmpDir, "crop-miss.png");
    const buf = await makePngBuffer(200, 150);
    // driver.$ returns an element with no elementId -> findElement FAILs to
    // locate, so saveScreenshot reports "Couldn't find the element to crop."
    const driver = fakeDriver(buf, {
      async $() {
        return { elementId: undefined, error: { error: "no such element" } };
      },
      async $$() {
        return [];
      },
      async execute() {
        return { width: 800, height: 600 };
      },
    });
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropmiss",
        screenshot: { path: target, crop: { selector: "#nope" } },
      },
      driver,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't find the element to crop/);
    assert.equal(result.outputs.cropElementFound, false);
    assert.deepEqual(result.assertions, [
      {
        statement: "$$outputs.cropElementFound == true",
        source: "implicit",
        result: "FAIL",
      },
    ]);
  });

  it("crop element larger than viewport -> FAIL with a fitsViewport assertion", async function () {
    const target = path.join(tmpDir, "crop-toobig.png");
    const buf = await makePngBuffer(200, 150);
    const fakeEl = makeFakeElement({
      location: { x: 0, y: 0 },
      size: { width: 5000, height: 5000 },
    });
    const driver = fakeDriver(buf, {
      async $() {
        return fakeEl;
      },
      async $$() {
        return [fakeEl];
      },
      // findElement + the viewport read both go through execute; return a small
      // viewport so the huge element can't fit.
      async execute() {
        return { width: 300, height: 200 };
      },
    });
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "croptoobig",
        screenshot: { path: target, crop: { selector: "#big" } },
      },
      driver,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /can't fit in the viewport/);
    assert.equal(result.outputs.fitsViewport, false);
    // cropElementFound passed, fitsViewport failed.
    assert.deepEqual(result.assertions, [
      {
        statement: "$$outputs.cropElementFound == true",
        source: "implicit",
        result: "PASS",
      },
      {
        statement: "$$outputs.fitsViewport == true",
        source: "implicit",
        result: "FAIL",
      },
    ]);
  });

  it("crop success -> captures, extracts via sharp, and PASSes", async function () {
    const target = path.join(tmpDir, "crop-ok.png");
    const buf = await makePngBuffer(400, 300);
    const fakeEl = makeFakeElement({
      location: { x: 10, y: 10 },
      size: { width: 50, height: 40 },
    });
    // execute is called for several distinct purposes; branch on the source
    // string of the passed function so each returns a sane shape.
    const driver = fakeDriver(buf, {
      async $() {
        return fakeEl;
      },
      async $$() {
        return [fakeEl];
      },
      async pause() {},
      async execute(fn) {
        const src = typeof fn === "function" ? fn.toString() : "";
        if (src.includes("innerWidth") && src.includes("innerHeight") && !src.includes("devicePixelRatio")) {
          return { width: 800, height: 600 };
        }
        if (src.includes("devicePixelRatio")) return 1;
        if (src.includes("getBoundingClientRect")) {
          return { x: 10, y: 10, width: 50, height: 40 };
        }
        // scrollIntoView / scrollBy and any other no-op executes.
        return undefined;
      },
    });
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropok",
        screenshot: { path: target, crop: { selector: "#ok", padding: 5 } },
      },
      driver,
    });
    assert.equal(result.status, "PASS");
    assert.ok(fs.existsSync(target));
    // The saved file is the cropped image; its dimensions reflect rect+padding.
    const meta = await sharp(target).metadata();
    assert.equal(meta.width, 60); // 50 + 5 + 5
    assert.equal(meta.height, 50); // 40 + 5 + 5
    assert.equal(result.outputs.cropElementFound, true);
    assert.equal(result.outputs.fitsViewport, true);
  });

  it("crop that resolves to a zero-size rect -> FAIL from sharp extract", async function () {
    const target = path.join(tmpDir, "crop-zero.png");
    const buf = await makePngBuffer(200, 150);
    const fakeEl = makeFakeElement({
      location: { x: 5, y: 5 },
      size: { width: 10, height: 10 },
    });
    const driver = fakeDriver(buf, {
      async $() {
        return fakeEl;
      },
      async $$() {
        return [fakeEl];
      },
      async pause() {},
      async execute(fn) {
        const src = typeof fn === "function" ? fn.toString() : "";
        if (src.includes("innerWidth") && !src.includes("devicePixelRatio")) {
          return { width: 800, height: 600 };
        }
        if (src.includes("devicePixelRatio")) return 1;
        if (src.includes("getBoundingClientRect")) {
          // A zero-width/height rect makes sharp.extract throw.
          return { x: 5, y: 5, width: 0, height: 0 };
        }
        return undefined;
      },
    });
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropzero",
        screenshot: { path: target, crop: { selector: "#zero", padding: 0 } },
      },
      driver,
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't crop the image/);
  });

  // A box crop (#106): fixed CSS-pixel region of the viewport, no element.
  function boxDriver(buf, { viewport = { width: 300, height: 200 }, dpr = 1, calls = [] } = {}) {
    return fakeDriver(buf, {
      async $() {
        throw new Error("a box crop must not look up an element");
      },
      async pause() {},
      async execute(fn) {
        const src = typeof fn === "function" ? fn.toString() : "";
        calls.push(src);
        if (src.includes("devicePixelRatio")) return dpr;
        if (src.includes("innerWidth")) return viewport;
        return undefined;
      },
    });
  }

  it("box crop -> extracts the box, scaled by devicePixelRatio, without finding an element", async function () {
    const target = path.join(tmpDir, "crop-box.png");
    // A 2x capture of a 300x200 viewport: left half red, right half blue.
    const red = await makePngBuffer(300, 400, { r: 255, g: 0, b: 0 });
    const buf = await sharp({ create: { width: 600, height: 400, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 1 } } })
      .composite([{ input: red, left: 0, top: 0 }])
      .png()
      .toBuffer();
    const calls = [];
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropbox",
        screenshot: { path: target, crop: { x: 140, y: 10, width: 20, height: 30 } },
      },
      driver: boxDriver(buf, { dpr: 2, calls }),
    });
    assert.equal(result.status, "PASS", result.description);
    const { data, info } = await sharp(target).raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 40);
    assert.equal(info.height, 60);
    // CSS x 140..160 straddles the 150px split: left half red, right half blue.
    assert.equal(data[0], 255);
    assert.equal(data[(info.width - 1) * info.channels + 2], 255);
    assert.equal(result.outputs.fitsViewport, true);
    assert.equal(result.outputs.cropElementFound, undefined);
    assert.ok(!calls.some((s) => s.includes("scrollIntoView")), "a box crop doesn't scroll");
  });

  it("box crop past the viewport edge -> FAIL with a fitsViewport assertion", async function () {
    const target = path.join(tmpDir, "crop-box-out.png");
    const buf = await makePngBuffer(300, 200);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropboxout",
        screenshot: { path: target, crop: { x: 250, y: 0, width: 100, height: 50 } },
      },
      driver: boxDriver(buf),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /^Couldn't fit the box in the viewport: it ends at /);
    assert.equal(result.outputs.fitsViewport, false);
    assert.deepEqual(result.assertions, [
      { statement: "$$outputs.fitsViewport == true", source: "implicit", result: "FAIL" },
    ]);
    assert.ok(!fs.existsSync(target));
  });

  it("box crop the capture can't hold (window shrank after the check) -> FAIL, not shifted", async function () {
    const target = path.join(tmpDir, "crop-box-shrunk.png");
    // The viewport check sees 300x200, but the capture is only 200x150.
    const buf = await makePngBuffer(200, 150);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropboxshrunk",
        screenshot: { path: target, crop: { x: 180, y: 0, width: 100, height: 50 } },
      },
      driver: boxDriver(buf),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't crop to the box/);
    assert.ok(!fs.existsSync(target));
  });

  it("box crop after a 1px window shrink -> FAIL, not shifted by a rounding allowance", async function () {
    const target = path.join(tmpDir, "crop-box-shrunk-1px.png");
    // The check sees an 800px viewport; the capture is 799px wide. A box ending
    // at 800 must not be shifted to x=599.
    const buf = await makePngBuffer(799, 200);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropboxshrunk1",
        screenshot: { path: target, crop: { x: 600, y: 0, width: 200, height: 50 } },
      },
      driver: boxDriver(buf, { viewport: { width: 800, height: 200 } }),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't crop to the box/);
    assert.ok(!fs.existsSync(target));
  });

  it("sub-pixel box crop after a 1px window shrink -> FAIL, not shifted", async function () {
    const target = path.join(tmpDir, "crop-box-subpixel-shrunk.png");
    // Both rounded edges land on 799, so the 1px minimum would end at 800 in a
    // 799px capture. It must fail, not move to x=798.
    const buf = await makePngBuffer(799, 200);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropboxsubshrunk",
        screenshot: { path: target, crop: { x: 799.1, y: 0, width: 0.1, height: 10 } },
      },
      driver: boxDriver(buf, { viewport: { width: 800, height: 200 } }),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't crop to the box/);
    assert.ok(!fs.existsSync(target));
  });

  it("box crop flush with the edge at a fractional density -> PASS at the edge", async function () {
    const target = path.join(tmpDir, "crop-box-fractional.png");
    // At 1.5x, x 199 is 298.5 and width 1 is 1.5. Rounding each separately
    // ends the box at 301 in a 300 px capture; its true right edge is 300.
    const buf = await makePngBuffer(300, 300);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropboxfrac",
        screenshot: { path: target, crop: { x: 199, y: 0, width: 1, height: 50 } },
      },
      driver: boxDriver(buf, { viewport: { width: 200, height: 200 }, dpr: 1.5 }),
    });
    assert.equal(result.status, "PASS", result.description);
    const meta = await sharp(target).metadata();
    assert.equal(meta.width, 1);
  });

  it("box crop flush with an edge the browser rounded up -> trims the 1px overshoot", async function () {
    const target = path.join(tmpDir, "crop-box-rounded-edge.png");
    // A 1897 device-pixel viewport at 1.5x reports innerWidth 1265, and
    // 1265 * 1.5 rounds to 1898: one pixel past a capture nothing resized.
    const buf = await makePngBuffer(1897, 120);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropboxrounded",
        screenshot: { path: target, crop: { x: 0, y: 0, width: 1265, height: 50 } },
      },
      driver: boxDriver(buf, { viewport: { width: 1265, height: 80 }, dpr: 1.5 }),
    });
    assert.equal(result.status, "PASS", result.description);
    const meta = await sharp(target).metadata();
    assert.equal(meta.width, 1897);
  });

  it("box crop flush with a rounded edge at 3.5x -> trims the 2px overshoot", async function () {
    const target = path.join(tmpDir, "crop-box-rounded-3_5.png");
    // 1080 device pixels at 3.5x reports innerWidth 309; 309 * 3.5 rounds to 1082.
    const buf = await makePngBuffer(1080, 400);
    const result = await saveScreenshot({
      config,
      step: { stepId: "cropbox35", screenshot: { path: target, crop: { x: 0, y: 0, width: 309, height: 50 } } },
      driver: boxDriver(buf, { viewport: { width: 309, height: 114 }, dpr: 3.5 }),
    });
    assert.equal(result.status, "PASS", result.description);
    assert.equal((await sharp(target).metadata()).width, 1080);
  });

  it("box crop flush with a rounded bottom edge -> trims the height too", async function () {
    const target = path.join(tmpDir, "crop-box-rounded-bottom.png");
    // 1897 device pixels tall at 1.5x reports innerHeight 1265; 1265 * 1.5 rounds to 1898.
    const buf = await makePngBuffer(120, 1897);
    const result = await saveScreenshot({
      config,
      step: { stepId: "cropboxbottom", screenshot: { path: target, crop: { x: 0, y: 0, width: 50, height: 1265 } } },
      driver: boxDriver(buf, { viewport: { width: 80, height: 1265 }, dpr: 1.5 }),
    });
    assert.equal(result.status, "PASS", result.description);
    assert.equal((await sharp(target).metadata()).height, 1897);
  });

  it("interior box crop at a fractional density after a real shrink -> FAIL, not trimmed", async function () {
    const target = path.join(tmpDir, "crop-box-interior-shrunk.png");
    // An 800px viewport at 1.5x is 1200 image pixels; a 1049px capture is a
    // resize, so the 1px the box runs past it is no rounding to trim.
    const buf = await makePngBuffer(1049, 120);
    const result = await saveScreenshot({
      config,
      step: { stepId: "cropboxinteriorshrunk", screenshot: { path: target, crop: { x: 600, y: 0, width: 100, height: 50 } } },
      driver: boxDriver(buf, { viewport: { width: 800, height: 80 }, dpr: 1.5 }),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't crop to the box/);
    assert.ok(!fs.existsSync(target));
  });

  it("box crop past the capture at a fractional density by more than rounding -> FAIL", async function () {
    const target = path.join(tmpDir, "crop-box-resized-frac.png");
    // At 1.5x rounding moves an edge by at most 1 pixel; 3 pixels is a resize.
    const buf = await makePngBuffer(1895, 120);
    const result = await saveScreenshot({
      config,
      step: { stepId: "cropboxresizedfrac", screenshot: { path: target, crop: { x: 0, y: 0, width: 1265, height: 50 } } },
      driver: boxDriver(buf, { viewport: { width: 1265, height: 80 }, dpr: 1.5 }),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't crop to the box/);
    assert.ok(!fs.existsSync(target));
  });

  it("sub-pixel box crop ending at the edge -> FAIL that names the edge, not a resize", async function () {
    const target = path.join(tmpDir, "crop-box-subpixel-edge.png");
    // Both edges round to 200 in a 200px capture, so the 1px minimum runs past it.
    const buf = await makePngBuffer(200, 200);
    const result = await saveScreenshot({
      config,
      step: { stepId: "cropboxsubedge", screenshot: { path: target, crop: { x: 199.5, y: 0, width: 0.5, height: 10 } } },
      driver: boxDriver(buf, { viewport: { width: 200, height: 200 } }),
    });
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      "Couldn't crop to the box: it's smaller than an image pixel at the edge of the capture, so the 1-pixel minimum would end past it. Make the box at least 1 pixel, or move it in from the edge."
    );
  });

  it("box crop smaller than an image pixel -> keeps at least 1 pixel each way", async function () {
    const target = path.join(tmpDir, "crop-box-tiny.png");
    const buf = await makePngBuffer(300, 200);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "cropboxtiny",
        screenshot: { path: target, crop: { x: 10, y: 10, width: 0.25, height: 0.4 } },
      },
      driver: boxDriver(buf),
    });
    assert.equal(result.status, "PASS", result.description);
    const meta = await sharp(target).metadata();
    assert.equal(meta.width, 1);
    assert.equal(meta.height, 1);
  });

  it("hides and restores the synthetic cursor when a recording is active", async function () {
    const target = path.join(tmpDir, "cursor.png");
    const buf = await makePngBuffer(24, 24);
    const executed = [];
    const driver = fakeDriver(buf, {
      // isRecordingActive(driver) reads driver.state.recordings.length > 0.
      state: { recordings: [{ id: "r1" }] },
      async execute(fn) {
        executed.push(typeof fn === "function" ? fn.toString() : String(fn));
        return undefined;
      },
    });
    const result = await saveScreenshot({
      config,
      step: { stepId: "cur", screenshot: { path: target } },
      driver,
    });
    assert.equal(result.status, "PASS");
    // Cursor was hidden (display none) before capture and restored (block) after.
    assert.ok(executed.some((s) => s.includes('"none"') || s.includes("'none'")));
    assert.ok(executed.some((s) => s.includes('"block"') || s.includes("'block'")));
  });
});

// ---------------------------------------------------------------------------
// startRecording — guard/skip/error branches that return BEFORE any real
// ffmpeg spawn, plus the browser-engine path (pure driver mocking, no spawn).
// The real-ffmpeg-spawn path is intentionally NOT exercised (see notes).
// ---------------------------------------------------------------------------
describe("startRecording: guards + browser engine", function () {
  this.timeout(15000);
  let tmpDir;
  const config = {};

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-startrec-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    sinon.restore();
  });

  it("FAILs on an invalid step definition", async function () {
    const result = await startRecording({
      config,
      context: {},
      step: { stepId: "x", record: 12345 },
      driver: {},
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't run the step: its definition isn't valid\./);
  });

  it("record:false -> SKIPPED", async function () {
    const result = await startRecording({
      config,
      context: {},
      step: { stepId: "x", record: false },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    assert.equal(result.description, "Skipped: `record` is `false`.");
  });

  it("existing target file + overwrite:false -> SKIPPED", async function () {
    const target = path.join(tmpDir, "exists.mp4");
    fs.writeFileSync(target, "stub");
    const result = await startRecording({
      config,
      context: {},
      step: { stepId: "x", record: { path: target, overwrite: "false" } },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /^Skipped: file already exists at `/);
  });

  // ADR 01079: an existing target skips the *video*, but checkpoints are a
  // separate concern — the span still compares read-only, or `checkpoints: true`
  // would seed baselines on the first run and never compare again.
  it("existing target file + checkpoints -> SKIPPED with a phantom span", async function () {
    const target = path.join(tmpDir, "exists.mp4");
    fs.writeFileSync(target, "stub");
    const result = await startRecording({
      config,
      context: {},
      step: {
        stepId: "x",
        record: { path: target, overwrite: "false", checkpoints: true },
      },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /^Skipped: file already exists at `/);
    assert.match(result.description, /checkpoint comparisons only/);
    assert.equal(result.recording?.type, "phantom");
    assert.equal(result.recording?.targetPath, target);
  });

  it("existing target file + aboveVariation -> records (never skips)", async function () {
    const target = path.join(tmpDir, "av.mp4");
    fs.writeFileSync(target, "stub");
    const result = await startRecording({
      config,
      context: {},
      step: {
        stepId: "x",
        record: { path: target, overwrite: "aboveVariation" },
      },
      driver: {},
    });
    // Must not hit the existing-file skip: aboveVariation always records, then
    // decides at stopRecord whether the capture replaces the target.
    assert.ok(
      !/file already exists/.test(String(result.description)),
      `aboveVariation must not skip an existing target, got: ${result.description}`
    );
  });

  it("existing target file + overwrite:false, no checkpoints -> plain SKIPPED, no phantom", async function () {
    const target = path.join(tmpDir, "plain.mp4");
    fs.writeFileSync(target, "stub");
    const result = await startRecording({
      config,
      context: {},
      step: { stepId: "x", record: { path: target, overwrite: "false" } },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /^Skipped: file already exists at `/);
    assert.equal(result.recording, undefined);
  });

  it("target already claimed by an active recording -> SKIPPED", async function () {
    const target = path.join(tmpDir, "busy.mp4");
    const driver = {
      state: {
        recordings: [{ type: "ffmpeg", targetPath: target }],
      },
    };
    const result = await startRecording({
      config,
      context: {},
      step: { stepId: "x", record: { path: target } },
      driver,
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /^Skipped: recording target `.*` is already in use by an active recording\.$/);
  });

  it("browser engine on non-chrome -> SKIPPED", async function () {
    const target = path.join(tmpDir, "ff.mp4");
    const result = await startRecording({
      config,
      context: { browser: { name: "firefox", headless: false } },
      step: { stepId: "x", record: { path: target, engine: "browser" } },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /^Skipped: the `browser` recording engine requires Chrome\./);
  });

  // A headless browser can't be screen-recorded; the SKIP names the browser
  // and both fixes.
  // A browser launches headless unless `headless` is false, so an omitted
  // `headless` is headless too. Safari has no headless mode.
  it("treats an omitted headless as headless, except for Safari", async function () {
    const firefox = await startRecording({
      config,
      context: { browser: { name: "firefox" } },
      step: { stepId: "x", record: { path: path.join(tmpDir, "omitted.mp4"), engine: "ffmpeg" } },
      driver: {},
    });
    assert.equal(firefox.status, "SKIPPED");
    assert.match(firefox.description, /a headless Firefox can't be screen-recorded/);
    for (const name of ["safari", "webkit"]) {
      const safari = await startRecording({
        config,
        context: { browser: { name } },
        step: { stepId: "x", record: { path: path.join(tmpDir, `${name}.mp4`), engine: "ffmpeg" } },
        driver: {},
        deps: {
          getFfmpegPath: async () => {
            throw new Error("reached ffmpeg");
          },
        },
      });
      assert.match(String(safari.description), /reached ffmpeg/, name);
    }
  });

  // Headless Chrome reaches this guard only through an explicit
  // `engine: "ffmpeg"`, so its fix is the browser engine, not Chrome.
  it("ffmpeg engine on a headless browser -> SKIPPED, naming the browser", async function () {
    for (const [name, display, alternative] of [
      ["firefox", "Firefox", "use Chrome, which records headless"],
      ["chrome", "Chrome", "use the `browser` engine, which records headless Chrome"],
    ]) {
      const target = path.join(tmpDir, `headless-${name}.mp4`);
      const result = await startRecording({
        config,
        context: { browser: { name, headless: true } },
        step: { stepId: "x", record: { path: target, engine: "ffmpeg" } },
        driver: {},
      });
      assert.equal(result.status, "SKIPPED", name);
      assert.equal(
        result.description,
        `Skipped: a headless ${display} can't be screen-recorded. Set the context's \`headless\` to \`false\`, or ${alternative}.`
      );
    }
  });

  // ADR 01177, DA4: a failed preflight check SKIPs every recording it
  // applies to, authored or automatic, with the fix named.
  it("SKIPs a recording whose engine failed the preflight", async function () {
    const target = path.join(tmpDir, "preflight.mp4");
    const result = await startRecording({
      config,
      context: {
        browser: { name: "firefox", headless: false },
        __recordingPreflight: {
          ffmpeg: { ok: false, reason: "there's no display to capture", fix: "install Xvfb or set DISPLAY" },
        },
      },
      step: { stepId: "x", record: { path: target, engine: "ffmpeg" } },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    assert.equal(
      result.description,
      "Skipped: there's no display to capture. To record, install Xvfb or set DISPLAY, and rerun."
    );
  });

  it("SKIPs an iOS device recording on a failed device check, but not an Android one", async function () {
    const __recordingPreflight = { device: { ok: false, reason: "ffmpeg isn't available (x)", fix: "run y" } };
    const ios = await startRecording({
      config,
      context: { platform: "ios", __recordingPreflight },
      step: { stepId: "x", record: { path: path.join(tmpDir, "ios.mp4") } },
      driver: undefined,
    });
    assert.equal(ios.status, "SKIPPED");
    assert.equal(ios.description, "Skipped: ffmpeg isn't available (x). To record, run y, and rerun.");
    const android = await startRecording({
      config,
      context: { platform: "android", __recordingPreflight },
      step: { stepId: "x", record: { path: path.join(tmpDir, "android.mp4") } },
      driver: undefined,
    });
    assert.equal(android.status, "PASS");
    assert.match(android.description, /Device recording pending/);
  });

  it("records when only another engine failed the preflight", async function () {
    const target = path.join(tmpDir, "preflight-other.mp4");
    const result = await startRecording({
      config,
      context: {
        browser: { name: "chrome", headless: true },
        contextId: "ctx-pf",
        __recordingPreflight: { ffmpeg: { ok: false, reason: "r", fix: "f" } },
      },
      step: { stepId: "x", record: { path: target } },
      driver: browserDriver({ recorderStarted: true }),
    });
    assert.equal(result.status, "PASS");
  });

  // A recording autoRecord added on its own (unset) never fails a test: a
  // start failure after a passing preflight is SKIPPED with the off switch.
  it("turns a defaulted automatic recording's start failure into SKIPPED", async function () {
    const target = path.join(tmpDir, "defaulted.mp4");
    const step = {
      stepId: "t~autorecord",
      record: { path: target, engine: "ffmpeg", overwrite: "true" },
      __autoRecord: true,
      __autoRecordDefaulted: true,
    };
    const result = await startRecording({
      config,
      context: { browser: { name: "firefox", headless: false } },
      step,
      driver: {},
      deps: {
        getFfmpegPath: async () => {
          throw new Error("no ffmpeg here");
        },
      },
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /^Skipped: couldn't start the automatic recording: ffmpeg isn't available: .*no ffmpeg here/);
    assert.match(result.description, /\. Set `autoRecord: false` to turn it off\.$/);
  });

  // The handle remembers it was defaulted, so stopping it can't FAIL either.
  it("marks a defaulted automatic recording's handle", async function () {
    const result = await startRecording({
      config,
      context: { browser: { name: "chrome", headless: true }, contextId: "ctx-d" },
      step: {
        stepId: "t~autorecord",
        record: { path: path.join(tmpDir, "defaulted-handle.mp4"), engine: "browser" },
        __autoRecord: true,
        __autoRecordDefaulted: true,
      },
      driver: browserDriver({ recorderStarted: true }),
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.recording.defaulted, true);
  });

  it("still FAILs a strict automatic recording's start failure", async function () {
    const target = path.join(tmpDir, "strict.mp4");
    const result = await startRecording({
      config,
      context: { browser: { name: "firefox", headless: false } },
      step: { stepId: "t~autorecord", record: { path: target, engine: "ffmpeg" }, __autoRecord: true },
      driver: {},
      deps: {
        getFfmpegPath: async () => {
          throw new Error("no ffmpeg here");
        },
      },
    });
    assert.equal(result.status, "FAIL");
  });

  // A context with no browser, app, or device session has nothing to own the
  // capture, so the automatic recording is SKIPPED before ffmpeg is spawned:
  // a capture spawned and then killed can linger and hold the screen (macOS).
  for (const [label, markers] of [
    ["unset", { __autoRecordDefaulted: true }],
    ["strict", {}],
  ]) {
    it(`skips an automatic recording with no session to own it, before spawning ffmpeg (${label})`, async function () {
      let resolved = false;
      const result = await startRecording({
        config,
        context: { contextId: "ctx-none" },
        step: {
          stepId: "t~autorecord",
          record: { path: path.join(tmpDir, `no-session-${label}.mp4`), engine: "ffmpeg", overwrite: "true" },
          __autoRecord: true,
          ...markers,
        },
        driver: undefined,
        deps: {
          getFfmpegPath: async () => {
            resolved = true;
            throw new Error("ffmpeg resolved");
          },
        },
      });
      assert.equal(resolved, false);
      assert.deepEqual(result, {
        status: "SKIPPED",
        description:
          "Skipped: the context has no browser, app, or device session to record. Set `autoRecord: false` to turn off automatic recording.",
      });
    });
  }

  // A headless browser draws nothing on an Xvfb display, so an ffmpeg capture
  // of it would be blank (ADR 01176).
  it("ffmpeg engine on a headless browser with a virtual display -> SKIPPED", async function () {
    const target = path.join(tmpDir, "ff-headless-xvfb.mp4");
    const result = await startRecording({
      config,
      context: { browser: { name: "firefox", headless: true }, __display: ":99" },
      step: { stepId: "x", record: { path: target, engine: "ffmpeg" } },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    assert.equal(result.description, "Skipped: a headless Firefox can't be screen-recorded. Set the context's `headless` to `false`, or use Chrome, which records headless.");
  });

  it("record:true boolean is coerced to a <stepId>.mp4 path (headless ffmpeg SKIP)", async function () {
    // record:true -> { path: "<stepId>.mp4" }. We route to the ffmpeg engine and
    // make the context headless with no display so it SKIPs before spawning.
    const result = await startRecording({
      config,
      context: { browser: { name: "firefox", headless: true } },
      step: { stepId: "boolrec", record: true },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /can't be screen-recorded/);
  });

  it("record string form is coerced to { path } (headless ffmpeg SKIP)", async function () {
    const rel = `str-${Date.now()}.mp4`;
    const result = await startRecording({
      config,
      context: { browser: { name: "firefox", headless: true } },
      step: { stepId: "strrec", record: rel },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    // The relative path's parent (".") already exists, so no mkdir side effect.
    assert.match(result.description, /can't be screen-recorded/);
  });

  it("creates the target's folder (headless ffmpeg SKIP)", async function () {
    // The runner places `<stepId>.mp4` in `directory` before the handler runs
    // (ADR 01173), so the handler gets the full path.
    const subdir = path.join(tmpDir, "nested", "vids");
    const result = await startRecording({
      config,
      context: { browser: { name: "firefox", headless: true } },
      step: {
        stepId: "dirrec",
        record: { path: path.join(subdir, "dirrec.mp4") },
      },
      driver: {},
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /can't be screen-recorded/);
    assert.ok(fs.existsSync(subdir));
  });

  // A fake driver for the browser-engine happy/fail paths. instantiateCursor
  // is satisfied by driver.$ returning an already-instantiated cursor
  // (truthy elementId) so it skips the DOM/performActions work. Shaped like
  // webdriverio 10: no executeAsync, and `execute` runs an async function
  // through Execute Async Script, so only the recorder script is async.
  function browserDriver({ recorderStarted = true, viewport } = {}) {
    let title = "Original Title";
    return {
      state: {},
      recorderArgs: undefined,
      async getTitle() {
        return title;
      },
      async getWindowHandle() {
        return "orig-handle";
      },
      async waitUntil() {
        return true;
      },
      async $() {
        return { elementId: "cursor-exists" };
      },
      async execute(fn, arg, ...rest) {
        if (fn?.constructor?.name === "AsyncFunction") {
          this.recorderArgs = [arg, ...rest];
          return recorderStarted;
        }
        // startRecording's viewport probe, by its name. The build doesn't
        // minify, so the arrow function keeps the name of its const.
        if (fn?.name === "readViewport") return viewport && { dpr: 1, ...viewport };
        // document.title setter: (title) => (document.title = title)
        if (typeof fn === "function" && fn.length >= 1 && typeof arg === "string") {
          title = arg;
        }
        return undefined;
      },
      async createWindow() {
        return { handle: "recorder-handle" };
      },
      async switchToWindow() {},
      async url() {},
      async closeWindow() {},
    };
  }

  it("browser engine success -> PASS with a MediaRecorder recording handle", async function () {
    const target = path.join(tmpDir, "browser-ok.mp4");
    const result = await startRecording({
      config,
      context: { browser: { name: "chrome", headless: false }, contextId: "ctx-a" },
      step: { stepId: "brok", record: { path: target, engine: "browser" } },
      driver: browserDriver({ recorderStarted: true }),
    });
    assert.equal(result.status, "PASS");
    assert.ok(result.recording);
    assert.equal(result.recording.type, "MediaRecorder");
    assert.equal(result.recording.tab, "recorder-handle");
    assert.equal(result.recording.targetPath, target);
    assert.ok(result.recording.downloadPath.endsWith(".webm"));
  });

  // Headless Chrome records its tab (ADR 01176): auto engine and explicit
  // browser engine both start a MediaRecorder capture, with no display.
  it("browser engine on headless chrome -> PASS with a MediaRecorder handle", async function () {
    for (const record of [{}, { engine: "browser" }]) {
      const target = path.join(tmpDir, `headless-${Object.keys(record).length}.mp4`);
      const result = await startRecording({
        config,
        context: { browser: { name: "chrome", headless: true }, contextId: "ctx-h" },
        step: { stepId: "hl", record: { path: target, ...record } },
        driver: browserDriver({ recorderStarted: true }),
      });
      assert.equal(result.status, "PASS", JSON.stringify(record));
      assert.equal(result.recording.type, "MediaRecorder");
    }
  });

  // Tab capture defaults to 800x600; the recorder asks for the viewport size.
  it("asks getDisplayMedia for the viewport size", async function () {
    const target = path.join(tmpDir, "viewport.mp4");
    const driver = browserDriver({ recorderStarted: true, viewport: { width: 1024, height: 640 } });
    const result = await startRecording({
      config,
      context: { browser: { name: "chrome", headless: true }, contextId: "ctx-v" },
      step: { stepId: "vp", record: { path: target } },
      driver,
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(driver.recorderArgs[0], { width: 1024, height: 640 });
  });

  it("browser engine removes a stale download from a prior crashed run", async function () {
    const contextId = `ctx-stale-${Date.now()}`;
    const baseName = "brstale";
    const target = path.join(tmpDir, `${baseName}.mp4`);
    // Pre-create a stale <baseName>.webm in the per-context download dir so the
    // unlink branch runs.
    const downloadDir = browserDownloadDir(contextId);
    fs.mkdirSync(downloadDir, { recursive: true });
    const stale = path.join(downloadDir, `${baseName}.webm`);
    fs.writeFileSync(stale, "stale bytes");
    assert.ok(fs.existsSync(stale));
    const result = await startRecording({
      config,
      context: { browser: { name: "chrome", headless: false }, contextId },
      step: { stepId: "brstale-step", record: { path: target, engine: "browser" } },
      driver: browserDriver({ recorderStarted: true }),
    });
    assert.equal(result.status, "PASS");
    // The stale file was removed before recording started.
    assert.equal(fs.existsSync(stale), false);
  });

  it("browser engine getDisplayMedia rejection -> FAIL and restores the original tab", async function () {
    const target = path.join(tmpDir, "browser-fail.mp4");
    const result = await startRecording({
      config,
      context: { browser: { name: "chrome", headless: false }, contextId: "ctx-b" },
      step: { stepId: "brfail", record: { path: target, engine: "browser" } },
      driver: browserDriver({ recorderStarted: false }),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't start the recording\. The browser may have rejected/);
    assert.equal(result.recording, undefined);
  });

  it("second browser-engine recording falls back to ffmpeg (warns), then skips if headless-like guard", async function () {
    // A browser plan with an already-active MediaRecorder recording triggers the
    // ffmpeg fallback. We keep it hermetic by making the context headless with no
    // virtual display so it lands on the ffmpeg headless SKIPPED guard rather
    // than spawning a real ffmpeg. This exercises the fallback branch + warning.
    const target = path.join(tmpDir, "fallback.mp4");
    const warnings = [];
    const capturingConfig = {
      logger: (level, msg) => warnings.push(`${level}:${msg}`),
    };
    const driver = {
      state: { recordings: [{ type: "MediaRecorder" }] },
    };
    const result = await startRecording({
      config: capturingConfig,
      context: {
        browser: { name: "chrome", headless: true },
        contextId: "ctx-c",
      },
      step: { stepId: "fb", record: { path: target, engine: "browser" } },
      driver,
    });
    // headless -> ffmpeg headless SKIPPED guard.
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /a headless Chrome can't be screen-recorded/);
  });
});

// ---------------------------------------------------------------------------
// stopRecording — guards + MediaRecorder branches that return BEFORE any real
// transcode/ffmpeg spawn. The transcode (real ffmpeg) path is NOT exercised.
// ---------------------------------------------------------------------------
describe("stopRecording: guards + MediaRecorder", function () {
  this.timeout(15000);
  const config = {};

  afterEach(function () {
    sinon.restore();
  });

  it("FAILs on an invalid step definition", async function () {
    const result = await stopRecording({
      config,
      // An unknown property on the stopRecord object fails step_v3 validation.
      step: { stopRecord: { unknownField: true } },
      driver: {},
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't run the step: its definition isn't valid\./);
  });

  it("stopRecord:false -> SKIPPED (explicit no-op)", async function () {
    const result = await stopRecording({
      config,
      step: { stopRecord: false },
      driver: { state: { recordings: [{ type: "ffmpeg" }] } },
    });
    assert.equal(result.status, "SKIPPED");
    assert.equal(result.description, "Skipped: `stopRecord` is `false`.");
  });

  it("no recordings at all -> SKIPPED 'no recording is active'", async function () {
    const result = await stopRecording({
      config,
      step: { stopRecord: true },
      driver: { state: { recordings: [] } },
    });
    assert.equal(result.status, "SKIPPED");
    assert.equal(result.description, "Skipped: no recording is active.");
  });

  it("named target not found -> SKIPPED with the target name", async function () {
    const result = await stopRecording({
      config,
      step: { stopRecord: "demo" },
      driver: { state: { recordings: [{ type: "ffmpeg", name: "other" }] } },
    });
    assert.equal(result.status, "SKIPPED");
    assert.equal(result.description, "Skipped: no active recording named `demo`.");
  });

  it("only a synthetic autoRecord recording present, untargeted stop -> SKIPPED (still running)", async function () {
    const result = await stopRecording({
      config,
      step: { stopRecord: true },
      driver: {
        state: { recordings: [{ type: "ffmpeg", synthetic: true }] },
      },
    });
    assert.equal(result.status, "SKIPPED");
    assert.match(result.description, /^Skipped: no user-stoppable recording is active\. An automatic \(`autoRecord`\) recording is still running/);
  });

  it("MediaRecorder whose recorder object is missing -> FAIL and drops the handle", async function () {
    const recordings = [
      { type: "MediaRecorder", tab: "rec-tab", downloadPath: "x.webm", targetPath: "y.mp4" },
    ];
    const driver = {
      state: { recordings },
      async switchToWindow() {},
      async execute() {
        // recorderExists check -> false.
        return false;
      },
      async getWindowHandles() {
        return ["rec-tab", "content-tab"];
      },
      async closeWindow() {},
    };
    const result = await stopRecording({ config, step: { stopRecord: true }, driver });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /recorder object doesn't exist/);
    // Handle dropped so a retry doesn't loop.
    assert.equal(recordings.length, 0);
  });

  // A recording autoRecord added while unset never fails a test, at stop
  // either (ADR 01177). An explicit one still FAILs (the test below).
  it("a defaulted automatic recording that can't be saved -> SKIPPED with the off switch", async function () {
    const recordings = [
      {
        type: "MediaRecorder",
        tab: "rec-tab",
        downloadPath: path.join(os.tmpdir(), `never-defaulted-${Date.now()}.webm`),
        targetPath: path.join(os.tmpdir(), "out.mp4"),
        synthetic: true,
        defaulted: true,
      },
    ];
    let calls = 0;
    const driver = {
      state: { recordings },
      async switchToWindow() {},
      async execute() {
        return ++calls === 1 ? true : -1;
      },
      async getWindowHandle() {
        return "content-tab";
      },
      async getWindowHandles() {
        return ["rec-tab", "content-tab"];
      },
      async closeWindow() {},
    };
    const result = await stopRecording({
      config,
      step: { stopRecord: true, __stopAny: true },
      driver,
    });
    assert.equal(result.status, "SKIPPED");
    assert.equal(
      result.description,
      "Skipped: couldn't save the automatic recording: the browser didn't finish it within 20 seconds. Set `autoRecord: false` to turn it off."
    );
    assert.equal(recordings.length, 0);
  });

  it("MediaRecorder recording never finishes -> FAIL and drops the handle", async function () {
    const recordings = [
      {
        type: "MediaRecorder",
        tab: "rec-tab",
        downloadPath: path.join(os.tmpdir(), `never-${Date.now()}.webm`),
        targetPath: path.join(os.tmpdir(), "out.mp4"),
      },
    ];
    const switchToWindow = sinon.spy();
    let calls = 0;
    const driver = {
      state: { recordings },
      switchToWindow,
      async execute() {
        // 1: the recorder exists. 2: the page never finished the recording.
        return ++calls === 1 ? true : -1;
      },
      // stopRecording closes the recorder tab and restores focus (so later
      // steps don't run in it), which needs these methods.
      async getWindowHandle() {
        return "content-tab";
      },
      async getWindowHandles() {
        return ["rec-tab", "content-tab"];
      },
      async closeWindow() {},
    };
    const result = await stopRecording({ config, step: { stopRecord: true }, driver });
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      "Couldn't save the recording: the browser didn't finish it within 20 seconds."
    );
    assert.equal(recordings.length, 0);
    // Focus is restored to the content tab, not left in the recorder tab.
    assert(switchToWindow.calledWith("content-tab"));
  });
});

// Chrome's own download of the recording blob dropped files intermittently in
// headless Chrome, so the recording comes back through WebDriver in base64
// chunks instead (ADR 01176).
describe("saveBrowserRecording", function () {
  let tmpDir;
  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-save-rec-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function pageDriver(bytes) {
    const reads = [];
    return {
      reads,
      async execute(fn, ...args) {
        if (args.length === 1) return bytes ? bytes.length : -1;
        const [start, end] = args;
        reads.push([start, end]);
        return bytes.subarray(start, end).toString("base64");
      },
    };
  }

  // saveBrowserRecording returns null once the file is saved, or the reason
  // it isn't, and never leaves a partial file behind.
  it("writes the page's recording to the file, chunk by chunk", async function () {
    const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));
    const driver = pageDriver(bytes);
    const filePath = path.join(tmpDir, "nested", "rec.webm");
    const failure = await saveBrowserRecording({ driver, filePath, chunkSize: 300 });
    assert.equal(failure, null);
    assert.deepEqual(fs.readFileSync(filePath), bytes);
    assert.deepEqual(driver.reads, [[0, 300], [300, 600], [600, 900], [900, 1000]]);
  });

  it("says the browser didn't finish when the page has no recording", async function () {
    const filePath = path.join(tmpDir, "none.webm");
    const failure = await saveBrowserRecording({ driver: pageDriver(null), filePath });
    assert.equal(failure, "Couldn't save the recording: the browser didn't finish it within 20 seconds.");
    assert.equal(fs.existsSync(filePath), false);
  });

  it("says the recording is empty when the page recorded nothing", async function () {
    const filePath = path.join(tmpDir, "empty.webm");
    const failure = await saveBrowserRecording({ driver: pageDriver(Buffer.alloc(0)), filePath });
    assert.equal(failure, "Couldn't save the recording: the browser recorded no video.");
    assert.equal(fs.existsSync(filePath), false);
  });

  it("names the shortfall and removes the partial file when bytes go missing", async function () {
    const bytes = Buffer.alloc(1000, 7);
    const driver = pageDriver(bytes);
    driver.execute = async (fn, ...args) => (args.length === 1 ? 1000 : bytes.subarray(0, 100).toString("base64"));
    const filePath = path.join(tmpDir, "short.webm");
    const failure = await saveBrowserRecording({ driver, filePath, chunkSize: 1000 });
    assert.equal(failure, "Couldn't save the recording: the browser sent 100 of 1000 bytes.");
    assert.equal(fs.existsSync(filePath), false);
  });

  it("names the cause and removes the partial file when the copy throws", async function () {
    const bytes = Buffer.alloc(1000, 7);
    let calls = 0;
    const driver = {
      async execute(fn, ...args) {
        if (args.length === 1) return 1000;
        if (++calls === 2) throw new Error("no such window");
        return bytes.subarray(args[0], args[1]).toString("base64");
      },
    };
    const filePath = path.join(tmpDir, "thrown.webm");
    const failure = await saveBrowserRecording({ driver, filePath, chunkSize: 300 });
    assert.equal(failure, "Couldn't save the recording: no such window.");
    assert.equal(fs.existsSync(filePath), false);
  });

  it("says a chunk came back empty instead of writing it", async function () {
    const driver = { execute: async (fn, ...args) => (args.length === 1 ? 1000 : undefined) };
    const filePath = path.join(tmpDir, "nochunk.webm");
    const failure = await saveBrowserRecording({ driver, filePath, chunkSize: 300 });
    assert.equal(failure, "Couldn't save the recording: the browser sent no data for bytes 0 to 300.");
    assert.equal(fs.existsSync(filePath), false);
  });
});

// A copy that throws still closes the recorder tab and restores focus, so
// later steps don't run in it (ADR 01176).
describe("stopRecording: a browser recording copy that throws", function () {
  it("FAILs naming the cause, closes the recorder tab, and drops the handle", async function () {
    const recordings = [
      {
        type: "MediaRecorder",
        tab: "rec-tab",
        downloadPath: path.join(os.tmpdir(), `throw-${Date.now()}.webm`),
        targetPath: path.join(os.tmpdir(), "out.mp4"),
      },
    ];
    const switched = [];
    let closed = 0;
    let calls = 0;
    const driver = {
      state: { recordings },
      async switchToWindow(handle) {
        switched.push(handle);
      },
      async execute() {
        calls++;
        if (calls === 1) return true; // the recorder exists
        throw new Error("chrome not reachable");
      },
      async getWindowHandle() {
        return "content-tab";
      },
      async getWindowHandles() {
        return ["rec-tab", "content-tab"];
      },
      async closeWindow() {
        closed++;
      },
    };
    const result = await stopRecording({ config: {}, step: { stopRecord: true }, driver });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, "Couldn't save the recording: chrome not reachable.");
    assert.equal(closed, 1);
    assert.equal(switched[switched.length - 1], "content-tab");
    assert.equal(recordings.length, 0);
  });
});

// A tab capture's first and last frames can come from the tab while it's in the
// background, behind the recorder tab. On macOS Chrome sizes that hidden tab
// differently, so a 1024x582 recording started with 940x640 frames, and the
// transcode sized the whole video by its first frame. The video takes the size
// that covers most of the recording instead.
describe("browser recording frame size", function () {
  const showinfo = (pts, size) =>
    `[Parsed_showinfo_0 @ 0x1] n:   0 pts:      0 pts_time:${pts}  pos: 643 fmt:yuv420p sar:1/1 s:${size} i:P iskey:1 type:I\n`;

  it("picks the size that covers the most time", function () {
    const text = [
      showinfo(0, "940x640"),
      showinfo(0.1, "940x640"),
      showinfo(0.3, "1024x582"),
      showinfo(1, "1024x582"),
      showinfo(3.3, "940x640"),
      showinfo(3.5, "940x640"),
    ].join("");
    assert.deepEqual(dominantFrameSize(text), { width: 1024, height: 582 });
  });

  it("weighs a size by time, not by frame count", function () {
    // A static page sends few frames once it's in front.
    const text = [0, 0.03, 0.06, 0.09].map((t) => showinfo(t, "940x640")).join("") +
      showinfo(0.12, "1024x582") + showinfo(3, "1024x582");
    assert.deepEqual(dominantFrameSize(text), { width: 1024, height: 582 });
  });

  it("returns null when the size never changes, or there are no frames", function () {
    assert.equal(dominantFrameSize(showinfo(0, "1024x582") + showinfo(1, "1024x582")), null);
    assert.equal(dominantFrameSize(""), null);
  });

  describe("stopRecording (real ffmpeg)", function () {
    this.timeout(60000);
    let tmpDir;
    let ffmpegPath;
    before(async function () {
      try {
        ffmpegPath = await getFfmpegPath({ autoInstall: false });
      } catch {
        this.skip();
      }
    });
    beforeEach(function () {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-frame-size-"));
    });
    afterEach(function () {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const ffmpeg = (args) =>
      new Promise((resolve, reject) => {
        const child = spawn(ffmpegPath, ["-v", "error", "-y", ...args]);
        let stderr = "";
        child.stderr.on("data", (d) => (stderr += d));
        child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(stderr))));
        child.on("error", reject);
      });

    // A VP8 WebM like the recorder's: 0.3 s at 940x640, 3 s at 1024x582, then
    // 0.2 s at 940x640 again.
    async function mixedWebm() {
      const parts = [
        ["940x640", 0.3],
        ["1024x582", 3],
        ["940x640", 0.2],
      ];
      const list = path.join(tmpDir, "list.txt");
      const lines = [];
      for (const [i, [size, seconds]] of parts.entries()) {
        const part = path.join(tmpDir, `part-${i}.webm`);
        await ffmpeg(["-f", "lavfi", "-i", `testsrc=size=${size}:rate=30`, "-t", String(seconds), "-c:v", "libvpx", "-b:v", "1M", part]);
        lines.push(`file '${part.replace(/\\/g, "/")}'`);
      }
      fs.writeFileSync(list, lines.join("\n"));
      const webm = path.join(tmpDir, "mixed.webm");
      await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", webm]);
      return fs.readFileSync(webm);
    }

    it("sizes the video by its steady frames, not its first frame", async function () {
      const bytes = await mixedWebm();
      const recordings = [
        {
          type: "MediaRecorder",
          tab: "rec-tab",
          downloadPath: path.join(tmpDir, "download.webm"),
          targetPath: path.join(tmpDir, "out.mp4"),
        },
      ];
      const driver = {
        state: { recordings },
        async switchToWindow() {},
        async execute(fn, ...args) {
          if (args.length === 0) return true; // the recorder exists
          if (args.length === 1) return bytes.length; // the page finished it
          return bytes.subarray(args[0], args[1]).toString("base64");
        },
        async getWindowHandle() {
          return "content-tab";
        },
        async getWindowHandles() {
          return ["rec-tab", "content-tab"];
        },
        async closeWindow() {},
      };
      const result = await stopRecording({ config: {}, step: { stopRecord: true }, driver });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.width, 1024);
      assert.equal(result.outputs.height, 582);
    });
  });
});
