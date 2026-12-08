---
status: accepted
date: 2026-12-02
decision-makers: doc-detective maintainers
---

# Run one screen capture at a time on macOS

Amends [ADR 00175](00175-autorecord-and-overlapping-recordings.md),
[ADR 01001](01001-resource-aware-concurrency-scheduler.md), and
[ADR 01177](01177-capture-screenshots-and-recordings-by-default.md).

## Context and Problem Statement

Three designs let two `ffmpeg` screen captures run at once, and expect two overlapping videos:

- **Parallel contexts.** An explicit `autoRecord: true` with `concurrentRunners` above 1 opts into overlapping
  captures (ADR 00175).
- **An automatic recording beside an authored one** in the same context (ADR 00175, ADR 01177).
- **Two authored recordings** in the same context.

On macOS, the second capture gets no frames. ffmpeg creates its output file with the first frame, so it creates no
file. It also ignores `q`, so `stopRecord` waits 15 seconds, kills it, and fails. The message was the end of
ffmpeg's build banner.

Measured on two `macos-latest` runners (macOS 26.7.2, arm64), three runs of each in-process case on each runner:

| Case | Result |
|---|---|
| Two headed Firefox contexts, `autoRecord: true`, `concurrentRunners: 2` | 6 of 6 runs lost one recording and failed |
| The same in headed Chrome | 6 of 6 runs failed: 4 lost both recordings, 2 lost one |
| `autoRecord: true` beside an authored `ffmpeg` recording | 6 of 6 runs lost the authored recording and failed |
| Two authored `ffmpeg` recordings | 6 of 6 runs lost the inner recording and failed |
| One recording (control) | 6 of 6 passed |
| Two bare ffmpeg captures, started 0.5 to 8 seconds apart | 24 of 24 pairs: the first got frames and the second got none. In the 12 where the first stopped, the second still had none 5 seconds later |
| Two bare ffmpeg captures, started together | 8 of 8 pairs: neither got frames |

The second case is the worst. Outside CI, `autoRecord` is on when it's unset, and the automatic recording starts
first. An authored screen recording on a Mac then loses to a video nobody asked for, and fails the test.

This wasn't measured on a physical Mac, which may allow more than one capture.

## Decision Drivers

- A recording that reports it started isn't lost.
- The author's recording outranks the automatic one.
- A Mac that does allow two captures loses as little as possible.
- Windows and Linux keep their behavior.

## Considered Options

- **A. Take turns, let the author's recording win, and skip a second capture only when it gets no frames.**
- **B. Share one capture per display, and cut each recording out of it.**
- **C. Keep overlapping, and report the loss clearly.**

## Decision Outcome

Chosen option: **A**.

| Case on macOS | Before | Now |
|---|---|---|
| Parallel contexts with `autoRecord: true` | Captures overlap, with a warning | Contexts that drive a UI take turns on `"display"`, as they do when `autoRecord` is unset |
| Automatic recording beside an authored one that uses `ffmpeg` | Both start | No automatic recording, and no `autoRecording` field. This is the headless Chrome rule of ADR 01177. `autoRecord: true` follows it too |
| A second `ffmpeg` recording in a context | `record` passes, then `stopRecord` fails 15 seconds later | `record` waits up to 10 seconds for the first frame. With none, it's SKIPPED |

- **The scheduler** (`jobExclusiveResources` and `computeEffectiveConcurrency` in `ffmpegRecorder.ts`) ignores
  `allowOverlappingCaptures` on `darwin`.
- **The automatic recording** (`autoRecordEngine` in `tests.ts`) decides from the context's steps with
  `isFfmpegRecordingForScheduling`. That covers a second `browser` recording that falls back to `ffmpeg`. With
  step routing it counts any `record` step that could run.
- **The second capture** (`startRecording`) is judged by its frames, not by the platform alone, so a Mac that allows
  two captures keeps both. The wait runs only when another `ffmpeg` recording is active in the context. Skipped:
  `Skipped: macOS gave this recording no frames, because another screen recording is running in this context. Stop
  that one with \`stopRecord\` first.`
- **The skipped recording leaves a handle**, so its `stopRecord` ends it and not the other recording. That stop is
  SKIPPED: `Skipped: the recording never started, because another screen recording was running.` With checkpoints,
  the span still compares against its baselines (ADR 01079).
- **A capture that produced no file** now says so, on any platform. The message is below. Two separate runs on one Mac
  hit it, since each run has its own `"display"` resource.

  ```text
  Couldn't save the recording: the screen capture produced no video, which can happen when another screen capture is running.
  ```

### Consequences

- Good: an authored screen recording on a Mac works with `autoRecord` unset.
- Good: `autoRecord: true` keeps every context's video on macOS.
- Bad: those runs are slower on macOS, because contexts that drive a UI take turns.
- Bad: a macOS context whose authored `record` step doesn't run, or is skipped, has no video at all. Headless Chrome
  has the same gap.
- Neutral: two separate Doc Detective runs on one Mac can still lose a recording. The message now names the cause.

### Confirmation

- `test/ffmpeg-recorder.test.js`: the overlap opt-in is ignored on `darwin` and kept on `win32`.
- `test/run-artifacts.test.js`: `buildAutoRecordStep` beside an authored recording, per platform and engine.
- `test/app-recording.test.js`: a second capture with and without frames, no wait in any other case, both
  `stopRecord` messages.
- Fixture: `recording/screen-overlap.spec.json` runs the three cases on every platform.

## Pros and Cons of the Options

### A. Take turns, and judge a second capture by its frames

- Good: small, and reuses the `"display"` resource and the headless Chrome rule.
- Bad: no overlapping screen recordings on a Mac that gives frames to only one.

### B. Share one capture per display

- Good: overlapping recordings would work, across contexts too.
- Bad: needs a capture that outlives each recording, and cuts by time. That's a new recorder for a case most runs
  don't have.

### C. Keep overlapping

- Good: no behavior change.
- Bad: default settings keep failing tests that record the screen on a Mac.
