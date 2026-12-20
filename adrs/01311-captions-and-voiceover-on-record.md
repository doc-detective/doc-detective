---
status: accepted
date: 2026-12-19
decision-makers: hawkeyexl
---

# Captions and voiceover on `record`, from the docs' own prose

Extends [ADR 00016](00016-recording-action-types.md) (recording spans), and adds an input to the span verdict of
[ADR 01078](01078-record-overwrite-abovevariation-span-promote.md) and the phantom path of
[ADR 01079](01079-phantom-recording-spans-detect-stale-recordings-headless.md).

## Context and Problem Statement

A `record` span turns a procedure into a silent screen recording. Docs teams want the same video with captions and a
voice reading each step. They want it rebuilt automatically when the docs change, without writing a script beside the docs
([#964](https://github.com/doc-detective/doc-detective/issues/964)). The design and its spike are in
[docs/design/rebuildable-procedure-videos.md](../docs/design/rebuildable-procedure-videos.md). The spike showed:

- Step detection already records each step's character range in its source. The sentence around that range, with
  markup stripped, reads well as a caption. One detected line in six needed rewording.
- The runner synthesizes a step's line before the step, then holds after it until the line ends. That paces the
  video at speaking speed with no hand-tuned waits. Cues lined up with the picture on the browser engine.
- Kokoro, phonemized from Misaki's Apache-2.0 dictionaries, keeps one speaker across lines; Pocket TTS did not. That
  voice lives in `@hawkeyexl/inference`, as `synthesize()`
  ([inference ADR 01021](https://github.com/hawkeyexl/inference/pull/18)).
- Product names are guessed. A pronunciation table fixes them, and the run can say which words were guessed.

What should a user write, and what does a run produce?

## Decision Drivers

- No new markup in the docs. Prose is the script by default.
- Opt-in. A recording without the new fields behaves exactly as before.
- Text written for test reports (`description`) must never end up spoken.
- A change to the words must rebuild the video; no change must leave every file byte-identical.
- Missing dependencies, an unsupported format or language, and headless runs degrade to a WARNING, never a FAIL of
  the procedure itself.
- Every knob reaches the runtime through the merged config, not CLI args.

## Considered Options

1. `captions` and `voiceover` on `record`, a `caption` field on any step, a top-level `voiceover` default in config, and
   pronunciation tables in config, on `record`, or in a file.
2. A separate `narrate` step type that owns its own span.
3. Captions only, no voice.
4. A narration script file beside each spec.

## Decision Outcome

Chosen option: **1**. It reuses the span, the post-step hook and the transcode, and puts the script where the docs
already are.

### The fields

- **`record.captions`**: `true`, or `{ format: "vtt" | "srt", embed: boolean, burn: boolean }`. Writes a sidecar
  (`<video>.vtt` or `.srt`) and, when `embed` (default `true`), a caption track in `.mp4` (`mov_text`) and `.webm`
  (`webvtt`). `burn` (default `false`) draws the captions into the frames. `.gif` gets the sidecar only.
- **`record.voiceover`**: `true`, a voice, or `{ voice, speed, quality, pronunciations }`. Implies captions. The
  voice is `heart` (default) or `michael`, which map to Kokoro's `af_heart` and `am_michael`. `speed` defaults to 1,
  and `quality` is `full` (default) or `int8`. The field is named for the feature, beside `captions`, which leaves
  `voice` free to name the speaker without a doubled `voice.voice`. The string form follows `record.engine`, which
  takes `"ffmpeg"` or `{ name: "ffmpeg", … }`.
- **Top-level config `voiceover`**: a voice or the same object, the default for every `record` in the run. A
  `record.voiceover` voice or object overrides it field by field. `record.voiceover: true` takes the config's
  settings as is.
- **`pronunciations`**: a path to a JSON file, or an inline object of word → respelling, `{ say }`, or
  `{ phonemes }`. Relative paths resolve against the config file, or the spec file for a `record.voiceover` path.
  Tables merge config, then `record`, over the library's built-in list; later wins.
- **`caption`** on any step: a string. Inside a span it is that step's line. Outside a span it does nothing.

### Where each line comes from

1. The step's `caption`.
2. For a step detected from prose, the sentence around `location.startIndex`, with markdown stripped. The source is
   `location.file` when set, else the test's or spec's `contentPath`.
3. Otherwise no line.

Consecutive steps with the same line share one cue. `record`, `stopRecord` and detected `wait` and `annotate` steps
contribute no line from detection.

### During a run

- Before each step in a span with `voiceover`, the runner synthesizes its line, or reads it from the clip cache. Its cue
  starts at the later of now and the end of the previous line. After the step, the runner holds until the line ends, plus
  350 ms.
- With `captions` alone there is no synthesis and no hold. A cue runs from its first step's start to the next cue's
  start, or to the end of the recording.
- At `stopRecord`, the clips are laid into one PCM track in Node, and one ffmpeg pass muxes it, with the captions,
  into the transcoded video. `<video>.cues.json` records every cue's times and text, the words the voice guessed, and
  a `narrationHash` over the lines, voice, speed, quality, and pronunciations.
- A clip the library rejects (dropped words, run-on) FAILs the step it belongs to.

### Rebuilds

The stored `cues.json`'s `narrationHash` against this run's is evidence beside the checkpoints. The words are one of:

- **none**: the span has no narration.
- **unchanged** or **changed**: the hashes match, or they don't. A changed line counts, since it moves every later cue.
- **voice skipped**: a voice was asked for but couldn't load. The words can't be judged, and a recorded span mustn't
  replace a voiced video with a captions-only one.
- **step failed**: a step FAILed in the span, so its lines and its checkpoints are both incomplete.

`stopRecord` judges a span by the first row that applies. A skipped span (ADR 01079) writes nothing. A recorded span
uses `overwrite: "aboveVariation"` over an existing video. With no existing video, a recorded span always promotes.

| Words | Checkpoints | Skipped span | Recorded span |
| --- | --- | --- | --- |
| step failed | any | SKIPPED, no outputs | keeps the video |
| voice skipped | any | judged as **none** | keeps the video |
| changed | any | WARNING, only `stale: true` | replaces the video |
| unchanged or none | drifted | WARNING, `stale: true`, checkpoint outputs | replaces the video |
| unchanged or none | match | SKIPPED, `stale: false`, checkpoint outputs | keeps the video |
| unchanged | none taken | SKIPPED, only `stale: false` | keeps the video |
| none | none taken | SKIPPED, no outputs | keeps the video |

A table-driven test in `test/recording-above-variation.test.js` runs every cell.

- A pending device recording restarts the narration clock when its capture starts. Lines spoken before then aren't
  in the video.
- Clips are cached in `<cacheDir>/narration/`, keyed by a hash of text, voice, speed, quality, pronunciations and the
  library version.

### Degradation

- `voiceover` on a `.gif` target: WARNING, captions sidecar only.
- `voiceover` in a context whose `locale` isn't English: WARNING, captions only.
- `@hawkeyexl/inference` or its models unavailable (no network, `INFERENCE_NO_AUTO_INSTALL`): the `record` step
  WARNs once and the span records with captions only. Under `aboveVariation` the existing recording is kept.
- Headless and other skipped recordings keep their existing phantom behavior.

### Guessed words

`cues.json` lists the words the voice guessed, per cue. A post-run hint names them and points to
`voiceover.pronunciations`. Guessing never fails a step.

### Consequences

- Good, because docs need no markup to get narrated videos, and authors can still override any line.
- Good, because the words are part of the rebuild verdict, so the video can't silently drift from the docs.
- Bad, because a narrated video takes as long as its narration to record, so narrated specs belong off the fast PR
  gate.
- Bad, because the first `voiceover` run downloads about 400 MB of models through `@hawkeyexl/inference`.
- Neutral: the `.gif` and non-English paths produce captions only.

### Confirmation

- Unit tests pin line selection, cue timing, the PCM track, VTT and SRT output, the narration hash, config precedence
  and pronunciation-file loading.
- Fixtures in `test/core-artifacts/recording/narration.spec.json` and `narration-prose.md` cover the permutations.
  Captions run as `true` and as each object form, on `.mp4` and `.gif`. The voice runs as `true` and as an object,
  with a pronunciation file and with inline entries. Others cover `caption` on steps, prose, and `.gif` and
  non-English voices. The last two judge `aboveVariation` and headless phantom spans on the words. They run on headed Chrome on Windows and macOS.
  Where `@hawkeyexl/inference` can't load, a voice permutation's `record` step WARNs, and its checks accept captions
  only. The config-level `voiceover` default is covered by unit tests, since fixtures share one config.

## Pros and Cons of the Options

### A `narrate` step

- Good, because narration is visibly separate from recording.
- Bad, because it duplicates the span machinery and forces authors to nest two spans.

### Captions only

- Good, because nothing downloads.
- Bad, because pacing stays a hand-tuned problem, which the voice solves.

### A script file

- Good, because the wording is fully controlled.
- Bad, because it is a second copy of the docs that drifts, which is the problem Doc Detective exists to prevent.
