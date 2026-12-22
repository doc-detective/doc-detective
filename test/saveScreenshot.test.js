import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import dnsPromises from "node:dns/promises";
import sinon from "sinon";
import {
  clampCropRect,
  aspectRatiosMatch,
  saveScreenshot,
} from "../dist/core/tests/saveScreenshot.js";

const require = createRequire(import.meta.url);

// Lazily resolve sharp; the unified-model integration tests are skipped if the
// heavy dep isn't installed in this environment.
let sharp;
try {
  const mod = require("sharp");
  sharp = mod && (mod.default ?? mod);
} catch {
  sharp = null;
}

// Build a solid-color PNG buffer of the given dimensions.
async function makePngBuffer(width, height, { r, g, b } = { r: 255, g: 0, b: 0 }) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r, g, b },
    },
  })
    .png()
    .toBuffer();
}

// A fake WebDriver whose takeScreenshot returns a chosen PNG buffer as base64
// (the in-memory capture path saveScreenshot now uses). `saveScreenshot` is
// retained for parity with the real WebdriverIO surface. No crop ->
// execute()/pause() are never called.
function fakeDriver(buffer) {
  return {
    async takeScreenshot() {
      return buffer.toString("base64");
    },
    async saveScreenshot(filePath) {
      fs.writeFileSync(filePath, buffer);
    },
  };
}

describe("clampCropRect", function () {
  it("produces identical dimensions when requested rect straddles y=0 vs sits just below", function () {
    const imgW = 2400;
    const imgH = 1600;
    const clamped = clampCropRect(
      { x: 77, y: -5, width: 199, height: 32 },
      imgW,
      imgH,
    );
    const unclamped = clampCropRect(
      { x: 77, y: 0, width: 199, height: 32 },
      imgW,
      imgH,
    );
    assert.equal(clamped.width, unclamped.width);
    assert.equal(clamped.height, unclamped.height);
  });

  it("shifts down when y is negative (does not shrink height)", function () {
    const r = clampCropRect(
      { x: 10, y: -4, width: 50, height: 20 },
      1000,
      1000,
    );
    assert.equal(r.y, 0);
    assert.equal(r.height, 20);
  });

  it("shifts right when x is negative (does not shrink width)", function () {
    const r = clampCropRect(
      { x: -3, y: 10, width: 50, height: 20 },
      1000,
      1000,
    );
    assert.equal(r.x, 0);
    assert.equal(r.width, 50);
  });

  it("shifts up when rect overflows bottom", function () {
    const r = clampCropRect(
      { x: 0, y: 990, width: 10, height: 20 },
      1000,
      1000,
    );
    assert.equal(r.y, 980);
    assert.equal(r.height, 20);
  });

  it("shifts left when rect overflows right", function () {
    const r = clampCropRect(
      { x: 990, y: 0, width: 20, height: 10 },
      1000,
      1000,
    );
    assert.equal(r.x, 980);
    assert.equal(r.width, 20);
  });

  it("falls back to shrink when requested rect is larger than the image", function () {
    const r = clampCropRect(
      { x: 0, y: 0, width: 2000, height: 2000 },
      1000,
      1000,
    );
    assert.equal(r.width, 1000);
    assert.equal(r.height, 1000);
  });

  it("leaves an already-in-bounds rect untouched", function () {
    const r = clampCropRect(
      { x: 50, y: 50, width: 100, height: 100 },
      1000,
      1000,
    );
    assert.deepEqual(r, { x: 50, y: 50, width: 100, height: 100 });
  });
});

describe("aspectRatiosMatch", function () {
  it("rejects the bug's 7.37 vs 6.22 case", function () {
    assert.equal(
      aspectRatiosMatch({ width: 199, height: 27 }, { width: 199, height: 32 }),
      false,
    );
  });

  it("accepts sub-pixel rounding jitter within 5%", function () {
    assert.equal(
      aspectRatiosMatch({ width: 199, height: 32 }, { width: 200, height: 32 }),
      true,
    );
  });

  it("accepts identical ratios", function () {
    assert.equal(
      aspectRatiosMatch({ width: 100, height: 50 }, { width: 200, height: 100 }),
      true,
    );
  });

  it("rejects clearly different ratios (2:1 vs 1:1)", function () {
    assert.equal(
      aspectRatiosMatch({ width: 200, height: 100 }, { width: 100, height: 100 }),
      false,
    );
  });
});

// Unified assertion model: each implicit verification check is exposed as a
// computed output and asserted via a `$$` expression evaluated by the shared
// engine. These tests use a fake driver that writes real PNGs so the
// comparison/decode paths run for real, and assert that:
//   - status (PASS/WARNING/FAIL/SKIPPED) is byte-identical to prior behavior,
//   - the emitted assertions are the expected `{statement, source, result}`,
//   - the computed outputs the statements reference are present.
const describeIfSharp = sharp ? describe : describe.skip;

describeIfSharp("saveScreenshot unified assertions", function () {
  this.timeout(20000);
  let tmpDir;

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-screenshot-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const config = {};

  it("new capture (no reference) -> PASS with no comparison assertions", async function () {
    const target = path.join(tmpDir, "shot.png");
    const buf = await makePngBuffer(100, 80);
    const result = await saveScreenshot({
      config,
      step: { stepId: "s1", screenshot: { path: target } },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "PASS");
    // No reference + no crop -> empty applicable spec list.
    assert.deepEqual(result.assertions, []);
    assert.equal(result.outputs.screenshotPath, target);
    assert.equal(result.outputs.changed, true);
    assert.ok(fs.existsSync(target));
  });

  it("no-crop write is byte-identical to the captured buffer (no re-encode)", async function () {
    // The in-memory pipeline must write the RAW captured PNG bytes for the
    // no-crop path — decoding + re-encoding through sharp/PNG would change the
    // on-disk bytes. Assert the written file equals the exact buffer the fake
    // driver's takeScreenshot() returned.
    const target = path.join(tmpDir, "byte-equal.png");
    const buf = await makePngBuffer(120, 90, { r: 12, g: 34, b: 56 });
    const result = await saveScreenshot({
      config,
      step: { stepId: "be1", screenshot: { path: target } },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "PASS");
    const written = fs.readFileSync(target);
    assert.ok(
      written.equals(buf),
      "written file bytes must equal the captured buffer verbatim",
    );
  });

  it("within-variation (identical reference) -> PASS with a passing variation assertion", async function () {
    const target = path.join(tmpDir, "shot.png");
    const buf = await makePngBuffer(100, 80);
    // Pre-create the reference (identical image).
    fs.writeFileSync(target, buf);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "s2",
        screenshot: { path: target, maxVariation: 0.05, overwrite: "aboveVariation" },
      },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "PASS");
    // aspect-ratio (PASS) then variation (PASS).
    assert.deepEqual(result.assertions, [
      { statement: "$$outputs.aspectRatioMatches == true", source: "implicit", result: "PASS" },
      { statement: "$$outputs.variation <= 0.05", source: "implicit", result: "PASS" },
    ]);
    assert.equal(result.outputs.aspectRatioMatches, true);
    assert.equal(typeof result.outputs.variation, "number");
    assert.ok(result.outputs.variation <= 0.05);
  });

  it("over-variation -> WARNING with a warning variation assertion", async function () {
    const target = path.join(tmpDir, "shot.png");
    // Reference is red; new capture is fully different (blue) -> ~100% diff.
    const refBuf = await makePngBuffer(100, 80, { r: 255, g: 0, b: 0 });
    const newBuf = await makePngBuffer(100, 80, { r: 0, g: 0, b: 255 });
    fs.writeFileSync(target, refBuf);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "s3",
        // aboveVariation = the default comparison mode: compare, and replace the
        // reference when the diff exceeds maxVariation.
        screenshot: { path: target, maxVariation: 0.05, overwrite: "aboveVariation" },
      },
      driver: fakeDriver(newBuf),
    });
    assert.equal(result.status, "WARNING");
    assert.deepEqual(result.assertions, [
      { statement: "$$outputs.aspectRatioMatches == true", source: "implicit", result: "PASS" },
      { statement: "$$outputs.variation <= 0.05", source: "implicit", result: "WARNING" },
    ]);
    assert.equal(result.outputs.aspectRatioMatches, true);
    assert.ok(result.outputs.variation > 0.05);
  });

  it("counts a one-level color change on every pixel (ADR 01142)", async function () {
    // pixelmatch 8 at the old threshold (0.0005) ignores this nudge; v7 counted
    // it. `threshold: 0` keeps the v7 count; the 0.1 default (ADR 01220)
    // deliberately ignores a nudge this small.
    const target = path.join(tmpDir, "shot.png");
    fs.writeFileSync(target, await makePngBuffer(100, 80, { r: 0, g: 128, b: 0 }));
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "s3b",
        screenshot: { path: target, maxVariation: 0.05, overwrite: "aboveVariation", threshold: 0 },
      },
      driver: fakeDriver(await makePngBuffer(100, 80, { r: 1, g: 128, b: 0 })),
    });
    assert.equal(result.outputs.variation, 1);
    assert.equal(result.status, "WARNING");
  });

  it("aspect-ratio mismatch -> FAIL; variation spec never pushed", async function () {
    const target = path.join(tmpDir, "shot.png");
    const refBuf = await makePngBuffer(200, 100); // 2:1
    const newBuf = await makePngBuffer(100, 100); // 1:1
    fs.writeFileSync(target, refBuf);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "s4",
        screenshot: { path: target, maxVariation: 0.05, overwrite: "aboveVariation" },
      },
      driver: fakeDriver(newBuf),
    });
    assert.equal(result.status, "FAIL");
    assert.deepEqual(result.assertions, [
      { statement: "$$outputs.aspectRatioMatches == true", source: "implicit", result: "FAIL" },
    ]);
    assert.equal(result.outputs.aspectRatioMatches, false);
    // ADR 01185: renamed with no alias.
    assert.equal("aspectRatioMatch" in result.outputs, false);
    assert.equal(result.outputs.variation, undefined);
  });

  // Issue #719 / ADR 01205: a near-miss size at the same scale compares the
  // common top-left region; resampling smeared every row into false drift.
  it("same-scale size mismatch compares the common region, not a resample", async function () {
    const target = path.join(tmpDir, "shot.png");
    const width = 300;
    const height = 101;
    // Per-pixel noise: any resample changes nearly every pixel.
    const raw = Buffer.alloc(width * height * 3);
    let seed = 719;
    for (let i = 0; i < raw.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      raw[i] = seed & 0xff;
    }
    const tall = await sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
    // The short capture is byte-for-byte the top height-1 rows of the reference.
    const short = await sharp(raw.subarray(0, width * (height - 1) * 3), {
      raw: { width, height: height - 1, channels: 3 },
    })
      .png()
      .toBuffer();
    fs.writeFileSync(target, tall);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "s719",
        screenshot: { path: target, maxVariation: 0.05, overwrite: "aboveVariation" },
      },
      driver: fakeDriver(short),
    });
    assert.equal(result.outputs.variation, 0);
    assert.equal(result.status, "PASS");
    assert.ok(fs.readFileSync(target).equals(tall), "reference must not be overwritten");
  });

  it("uniform scale mismatch (devicePixelRatio) still resamples to compare", async function () {
    // Left half red, right half blue, at 1x and 2x. Cropping the 2x capture's
    // top-left would compare all red against half red (50% drift).
    const halves = (w, h) =>
      sharp({ create: { width: w, height: h, channels: 3, background: { r: 0, g: 0, b: 255 } } })
        .composite([
          {
            input: { create: { width: w / 2, height: h, channels: 3, background: { r: 255, g: 0, b: 0 } } },
            left: 0,
            top: 0,
          },
        ])
        .png()
        .toBuffer();
    const target = path.join(tmpDir, "shot.png");
    fs.writeFileSync(target, await halves(200, 100));
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "sdpr",
        screenshot: { path: target, maxVariation: 0.05, overwrite: "aboveVariation" },
      },
      driver: fakeDriver(await halves(400, 200)),
    });
    assert.equal(result.status, "PASS");
    assert.ok(result.outputs.variation <= 0.05, `variation ${result.outputs.variation}`);
  });

  it("file exists + overwrite:false -> SKIPPED with no assertions", async function () {
    const target = path.join(tmpDir, "shot.png");
    const buf = await makePngBuffer(100, 80);
    fs.writeFileSync(target, buf);
    const result = await saveScreenshot({
      config,
      step: {
        // overwrite:"false" + existing file short-circuits to SKIPPED BEFORE any
        // capture/comparison.
        stepId: "s5",
        screenshot: { path: target, overwrite: "false" },
      },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "SKIPPED");
    // The SKIPPED early-return carries an empty assertions array so the result
    // shape is consistent with every other return path (no comparison specs
    // were gathered, but the field is never left undefined).
    assert.deepEqual(result.assertions, []);
  });

  it("overwrite:true with existing reference -> PASS, no comparison assertion, file overwritten", async function () {
    const target = path.join(tmpDir, "shot.png");
    const refBuf = await makePngBuffer(100, 80, { r: 255, g: 0, b: 0 });
    const newBuf = await makePngBuffer(100, 80, { r: 0, g: 255, b: 0 });
    fs.writeFileSync(target, refBuf);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "s6",
        screenshot: { path: target, overwrite: "true" },
      },
      driver: fakeDriver(newBuf),
    });
    assert.equal(result.status, "PASS");
    // Unconditional overwrite -> no comparison performed -> empty applicable specs.
    assert.deepEqual(result.assertions, []);
    assert.equal(result.outputs.changed, true);
    assert.equal(result.outputs.screenshotPath, target);
  });

  it("config overwriteScreenshots:false beats a step's overwrite:true -> SKIPPED, reference unchanged", async function () {
    const target = path.join(tmpDir, "shot.png");
    const refBuf = await makePngBuffer(100, 80, { r: 255, g: 0, b: 0 });
    fs.writeFileSync(target, refBuf);
    const result = await saveScreenshot({
      config: { overwriteScreenshots: "false" },
      step: { stepId: "s7", screenshot: { path: target, overwrite: "true" } },
      driver: fakeDriver(await makePngBuffer(100, 80, { r: 0, g: 255, b: 0 })),
    });
    assert.equal(result.status, "SKIPPED");
    assert.ok(fs.readFileSync(target).equals(refBuf));
  });

  it("config overwriteScreenshots:true beats a step's overwrite:aboveVariation -> reference replaced", async function () {
    const target = path.join(tmpDir, "shot.png");
    const newBuf = await makePngBuffer(100, 80, { r: 0, g: 255, b: 0 });
    fs.writeFileSync(target, await makePngBuffer(100, 80, { r: 255, g: 0, b: 0 }));
    const result = await saveScreenshot({
      config: { overwriteScreenshots: "true" },
      step: { stepId: "s8", screenshot: { path: target, maxVariation: 0.05, overwrite: "aboveVariation" } },
      driver: fakeDriver(newBuf),
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(result.assertions, []);
    assert.ok(fs.readFileSync(target).equals(newBuf));
  });

  it("PNG decode error on a non-PNG reference -> EXECUTION FAIL, no assertions", async function () {
    const target = path.join(tmpDir, "shot.png");
    // Existing reference is NOT a valid PNG.
    fs.writeFileSync(target, "not a png");
    const buf = await makePngBuffer(100, 80);
    const result = await saveScreenshot({
      config,
      step: {
        stepId: "s7",
        screenshot: { path: target, maxVariation: 0.05, overwrite: "aboveVariation" },
      },
      driver: fakeDriver(buf),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /^Couldn't decode PNG for comparison: \S.*\.$/);
    assert.doesNotMatch(result.description, /Error:/);
    // Execution error -> no assertion records.
    assert.equal(result.assertions, undefined);
  });
});

// Every run shares `<os.tmpdir()>/doc-detective/`, and each run's `cleanTemp()`
// sweeps it when it finishes. A concurrent run finishing between the reference
// download and the comparison deleted the downloaded file, so the compare
// failed with ENOENT (macOS fixture leg, run 46339029590). The comparison uses
// the downloaded bytes, not the temp file.
describeIfSharp("saveScreenshot URL reference vs a concurrent temp sweep", function () {
  const BLOCK = "DOC_DETECTIVE_BLOCK_LOCAL_URLS";
  const ALLOW = "DOC_DETECTIVE_ALLOW_LOCAL_URLS";
  let server;
  let url;
  let outputDir;
  let savedEnv;
  before(async function () {
    savedEnv = { [BLOCK]: process.env[BLOCK], [ALLOW]: process.env[ALLOW] };
    delete process.env[BLOCK];
    process.env[ALLOW] = "1";
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-ref-sweep-"));
    const png = await makePngBuffer(100, 80);
    server = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(png);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${server.address().port}/ref-sweep-race.png`;
  });
  after(async function () {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(outputDir, { recursive: true, force: true });
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("compares against the fetched bytes after the temp file is swept", async function () {
    const png = await makePngBuffer(100, 80);
    const tempDir = path.join(os.tmpdir(), "doc-detective");
    const driver = {
      async takeScreenshot() {
        // A concurrent run's cleanTemp() lands between fetch and compare.
        for (const entry of fs.readdirSync(tempDir)) {
          if (entry.endsWith("_ref-sweep-race.png")) fs.rmSync(path.join(tempDir, entry));
        }
        return png.toString("base64");
      },
    };
    const result = await saveScreenshot({
      config: { outputDir },
      step: { stepId: "race1", screenshot: { path: url, maxVariation: 0.05 } },
      driver,
    });
    assert.equal(result.status, "PASS", result.description);
  });
});

// A local-URL guard refusal already names the URL and the cause, so the step
// reports it as is. Every other fetch failure gets the reference URL around
// it, however it's worded.
describeIfSharp("saveScreenshot remote reference failures", function () {
  const BLOCK = "DOC_DETECTIVE_BLOCK_LOCAL_URLS";
  const ALLOW = "DOC_DETECTIVE_ALLOW_LOCAL_URLS";
  let saved;
  beforeEach(function () {
    saved = { [BLOCK]: process.env[BLOCK], [ALLOW]: process.env[ALLOW] };
    process.env[BLOCK] = "1";
    delete process.env[ALLOW];
  });
  afterEach(function () {
    sinon.restore();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const shoot = (url) =>
    saveScreenshot({
      config: {},
      step: { stepId: "r1", screenshot: { path: url } },
      driver: fakeDriver(Buffer.alloc(0)),
    });

  it("reports a guard refusal without wrapping it", async function () {
    const result = await shoot("http://127.0.0.1:9/ref.png");
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      "Couldn't fetch http://127.0.0.1:9/ref.png: DOC_DETECTIVE_BLOCK_LOCAL_URLS refuses private and loopback addresses.\n" +
        "Hint: Unset DOC_DETECTIVE_BLOCK_LOCAL_URLS to allow local URLs."
    );
  });

  it("reports conflicting local-URL switches without wrapping them", async function () {
    process.env[ALLOW] = "1";
    const result = await shoot("http://127.0.0.1:9/ref.png");
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      "DOC_DETECTIVE_ALLOW_LOCAL_URLS and DOC_DETECTIVE_BLOCK_LOCAL_URLS can't both be set."
    );
  });

  it("wraps a failure that doesn't name the URL, even one worded `Couldn't …`", async function () {
    sinon
      .stub(dnsPromises, "lookup")
      .rejects(Object.assign(new Error("getaddrinfo ENOTFOUND gone.example.test"), { code: "ENOTFOUND" }));
    const result = await shoot("http://gone.example.test/ref.png");
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      "Couldn't fetch remote reference image (http://gone.example.test/ref.png): " +
        "Couldn't resolve host gone.example.test: getaddrinfo ENOTFOUND gone.example.test"
    );
  });
});
