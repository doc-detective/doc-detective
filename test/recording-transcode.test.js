import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getFfmpegPath } from "../dist/core/tests/ffmpegRecorder.js";
import { registerEnvValue, resetMasking } from "../dist/core/masking.js";
import {
  transcodeArgs,
  transcode,
  BROWSER_RECORDING_FPS,
} from "../dist/core/tests/stopRecording.js";

// Issue #718 (ADR 01317): the browser engine's variable-frame-rate WebM is
// encoded at a fixed rate, so bursts of frames (per-step checkpoint
// screenshots) can't make ffmpeg fall back to the WebM's 1 ms timebase and
// write a 1000 fps video.

function run(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args);
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) =>
      code === 0 ? resolve(stderr) : reject(new Error(`ffmpeg ${code}: ${stderr.slice(-400)}`))
    );
    child.on("error", reject);
  });
}

describe("transcodeArgs", function () {
  const vf = (args) => args[args.indexOf("-vf") + 1];

  it("pins the browser engine's output rate before the size scale", function () {
    const args = transcodeArgs({
      sourcePath: "in.webm",
      targetPath: "out.mp4",
      size: { width: 640, height: 480 },
      fps: BROWSER_RECORDING_FPS,
    });
    assert.equal(BROWSER_RECORDING_FPS, 30);
    assert.equal(vf(args), "fps=30,scale=640:480");
    assert.equal(args.at(-1), "out.mp4");
  });

  it("pins the rate even when the frame size couldn't be probed", function () {
    const args = transcodeArgs({
      sourcePath: "in.webm",
      targetPath: "out.gif",
      size: null,
      fps: BROWSER_RECORDING_FPS,
    });
    assert.equal(vf(args), "fps=30,scale=iw:-1:flags=lanczos");
  });

  it("leaves the ffmpeg-engine crop path without a rate filter", function () {
    const args = transcodeArgs({
      sourcePath: "in.mkv",
      targetPath: "out.mp4",
      crop: { x: 0, y: 0, w: 100, h: 50 },
    });
    assert.ok(!vf(args).includes("fps="), vf(args));
    assert.ok(vf(args).startsWith("crop="));
  });

  it("adds no filter at all for a plain (device) transcode", function () {
    const args = transcodeArgs({ sourcePath: "in.mp4", targetPath: "out.webm" });
    assert.ok(!args.includes("-vf"));
  });
});

describe("transcode: variable-frame-rate browser capture", function () {
  this.timeout(60000);
  let tmpDir;
  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-transcode-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("encodes a 1 ms-timebase WebM with frame bursts at ~30 fps", async function () {
    const ffmpegPath = await getFfmpegPath({});
    const src = path.join(tmpDir, "vfr.webm");
    // 2 s of irregularly spaced frames on a 1 ms timebase: sparse frames
    // plus a burst 13 ms apart, the shape a checkpoint screenshot leaves in
    // Chrome's MediaRecorder output. ffmpeg reads it as "1k tbr".
    await run(ffmpegPath, [
      "-y", "-f", "lavfi", "-i", "testsrc=s=64x64:d=2:r=1000",
      "-vf", "select='not(mod(n\\,97))+between(n\\,500\\,700)*not(mod(n\\,13))'",
      "-vsync", "0", "-c:v", "libvpx", "-b:v", "200k", src,
    ]);
    const out = path.join(tmpDir, "out.mp4");
    await transcode({
      config: {},
      sourcePath: src,
      targetPath: out,
      deleteSource: false,
      fps: BROWSER_RECORDING_FPS,
    });
    // Count the decoded frames with the null muxer.
    const stderr = await run(ffmpegPath, ["-i", out, "-f", "null", "-"]);
    const frames = Number([...stderr.matchAll(/frame=\s*(\d+)/g)].at(-1)[1]);
    assert.match(stderr, /\b30 fps\b/);
    // ~2 s × 30 fps; the unpinned encode wrote ~2,000 frames at 1000 fps.
    assert.ok(frames >= 50 && frames <= 70, `frames=${frames}`);
  });

  it("keeps the only frame of a one-frame capture", async function () {
    const ffmpegPath = await getFfmpegPath({});
    const src = path.join(tmpDir, "one.webm");
    await run(ffmpegPath, ["-y", "-f", "lavfi", "-i", "testsrc=s=64x64:d=1:r=1000", "-frames:v", "1", "-c:v", "libvpx", "-b:v", "200k", src]);
    for (const ext of ["mp4", "gif"]) {
      const out = path.join(tmpDir, `one.${ext}`);
      await transcode({ config: {}, sourcePath: src, targetPath: out, deleteSource: false, fps: BROWSER_RECORDING_FPS });
      const stderr = await run(ffmpegPath, ["-i", out, "-f", "null", "-"]);
      const frames = Number([...stderr.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1] ?? 0);
      assert.ok(frames >= 1, `${ext}: frames=${frames}`);
    }
  });

  it("keeps that frame when a secret's value masks ffmpeg's `frame=` count", async function () {
    const ffmpegPath = await getFfmpegPath({});
    const src = path.join(tmpDir, "one.webm");
    await run(ffmpegPath, ["-y", "-f", "lavfi", "-i", "testsrc=s=64x64:d=1:r=1000", "-frames:v", "1", "-c:v", "libvpx", "-b:v", "200k", src]);
    registerEnvValue("API_TOKEN", "frame");
    try {
      const out = path.join(tmpDir, "one.mp4");
      await transcode({ config: {}, sourcePath: src, targetPath: out, deleteSource: false, fps: BROWSER_RECORDING_FPS });
      const stderr = await run(ffmpegPath, ["-i", out, "-f", "null", "-"]);
      const frames = Number([...stderr.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1] ?? 0);
      assert.ok(frames >= 1, `frames=${frames}`);
    } finally {
      resetMasking();
    }
  });
});
