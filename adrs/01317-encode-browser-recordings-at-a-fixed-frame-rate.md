---
status: accepted
date: 2026-12-20
decision-makers: hawkeyexl
---

# Encode browser-engine recordings at a fixed 30 fps

Amends [ADR 00069](00069-ffmpeg-recording-engine.md) (the transcode that turns a capture into the target format) and
[ADR 01078](01078-record-overwrite-abovevariation-span-promote.md) (`overwrite: "aboveVariation"`, whose checkpoints
exposed the problem). The `fps` output that [ADR 01080](01080-structural-recording-assertions-via-ffmpeg-probes.md)
probes now reports 30 for every browser-engine recording.

## Context and Problem Statement

The `browser` engine records with Chrome's MediaRecorder. Its WebM is variable frame rate, on a 1 ms timebase, with no
declared rate. `stopRecord` transcodes it with no output rate, so ffmpeg picks one from the stream. That usually works.
But `aboveVariation` takes a checkpoint screenshot at each step inside the span, and each screenshot leaves a burst of
frames 10 to 35 ms apart. ffmpeg then can't infer a rate and falls back to the 1 ms timebase (`1k tbr`). The mp4 muxer
duplicates frames up to a constant 1000 fps ([#718](https://github.com/doc-detective/doc-detective/issues/718)).

One measurement on headed Chrome used a 4.5 s recording with `wait`, `runShell`, `wait`, `runShell`, `wait` inside
the span. `overwrite: "true"` gave 8.92 fps, 39 frames and 187 KB. `aboveVariation` gave 1000 fps, 4,712 frames and
1.39 MB. Users
had to choose between a quiet nightly run (`aboveVariation`) and a video several times larger.

## Decision Drivers

- The output frame rate must not depend on how many steps sit inside the span.
- The `ffmpeg` engine already captures at a fixed `-framerate` (its `fps` option), so it is unaffected and must stay
  unchanged, as must the device engine.
- The transcode must work with the bundled ffmpeg (N-92722, 2018) and with newer host builds.

## Considered Options

1. Append the `fps=30` filter to the browser engine's transcode filter chain.
2. Pass `-vsync vfr` to keep the source timestamps.
3. Pass `-fps_mode` (`cfr`/`vfr`).
4. Make the browser engine's rate configurable through `engine.fps`.

## Decision Outcome

Chosen option: 1. The browser engine's `stopRecord` transcode puts `fps=30` (`BROWSER_RECORDING_FPS`) first in its
`-vf` chain, ahead of the dominant-size scale and the gif scale. Only the browser branch passes the rate, so the
`ffmpeg`-engine crop path and the device path build the same arguments as before. 30 fps matches the `ffmpeg` engine's
default.

Re-encoding the same raw WebM: no rate gave 1000 fps and 1.30 MB; `fps=30` gave 30 fps and 122 KB.

### Consequences

- Good, because the video's size and frame count follow its duration (at most 30 per second), whatever the span holds.
- Good, because a browser-engine recording now reports `fps: 30`, a predictable value for `verify` and the outputs.
  A one-frame capture is the exception, as below.
- Neutral, because a quiet page is also written at 30 fps (duplicate frames), where it used to come out at a lower
  rate. Duplicate frames compress to almost nothing in h264, so the size stays close.
- Neutral, because motion faster than 30 fps is resampled. Doc recordings don't need more.
- Neutral, because the filter drops the only frame of a one-frame capture. mp4 then exits 0 with no frames, and the
  bundled ffmpeg crashes on gif. When the filtered encode writes no frames, it runs again without the filter, which
  keeps that frame at the capture's own rate.

### Confirmation

- `test/recording-transcode.test.js` asserts that `transcodeArgs` puts `fps=30` first for the browser path. It
  covers mp4 and gif, with and without a probed size. The crop and plain paths get no rate filter. The test also
  transcodes a generated 1 ms-timebase WebM with frame bursts, which the unpinned transcode wrote at 1000 fps. It
  asserts about 30 fps and about duration × 30 frames. A one-frame 1 ms-timebase WebM must keep its frame in mp4 and
  gif.
- The `test/core-artifacts/recording/browser-frame-rate.spec.json` fixture records an `aboveVariation` span with five
  steps inside it in headed Chrome, and asserts the probed `fps` is at most 30. Locally on Windows: 4.73 s, 30 fps,
  142 frames, 127 KB.

## Pros and Cons of the Options

### `fps=30` filter

- Good, because the bundled and newer ffmpeg builds both support it.
- Good, because it composes into the existing single `-vf` chain.
- Bad, because it adds duplicate frames for a static page.

### `-vsync vfr`

- Good, because it keeps the source cadence (4.51 fps average, 180 KB in the reproduction).
- Bad, because `-vsync` is deprecated in newer ffmpeg, and the rate a player reports stays irregular.

### `-fps_mode`

- Bad, because the bundled ffmpeg rejects it.

### Configurable `engine.fps` for the browser engine

- Bad, because MediaRecorder's capture cadence isn't controllable, so the option would only resample. No one has asked
  for another rate. Add it when someone does.
