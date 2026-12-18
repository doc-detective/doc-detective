# Design: Captions and voiceover on `record`

Status: **proposed** (2026-12-18). Planning for the Phase 5 bet in
[v5-rollout.md](v5-rollout.md#phase-5-bets), tracked in
[#964](https://github.com/doc-detective/doc-detective/issues/964) ("rebuildable video: captions from prose plus step
timestamps"). This design extends the existing `record` step instead of adding a video system beside it. Nothing here
is built. Numbers marked **measured** come from a throwaway spike on a Windows 11 x64 laptop, CPU only, Node 26, using
the ffmpeg that Doc Detective already installs. Everything else was read on `main` at `af1e7eae0` or in upstream docs.

## Summary

- **Yes, `record` extends cleanly.** Three opt-in fields cover it: `record.captions` writes a caption track,
  `record.voice` generates a voiceover with Kokoro, and `record.verify.narration` uses NVIDIA Parakeet to check the
  finished video says what the docs say. Each one reuses machinery that's already there: the recording span, the
  post-step hook, the `stopRecord` transcode, `verify` guards, and the JIT heavy-dep installer.
- **Voice fixes the biggest risk in the earlier plan, pacing.** When the runner synthesizes a step's line before
  running it, it knows how long the line is. It then holds the frame until the line finishes. The video moves at
  speaking pace without anyone hand-tuning `wait` steps.
- **The pipeline works end to end today, outside the product (measured).** Kokoro ran at about 0.55× realtime on CPU.
  The bundled 2018 ffmpeg muxed H.264 video, AAC narration, and a `mov_text` caption track into one mp4. Parakeet
  transcribed that mp4 back to the original script, and each cue's first word started within 60 ms of its planned time.
- **Kokoro is the voice, Parakeet is the check.** Kokoro is text-to-speech. Parakeet is speech-to-text, so it doesn't
  generate voiceovers. Its job here is verification, which is the part no screen-recording tool offers: "the narration
  matches the docs" becomes an assertion that can fail a run.
- **What could still break it:** install weight (about 500 MB for the voice, about 670 MB more for the check),
  English-only voices in the JavaScript Kokoro package, voice quality that teams may not accept, and how product names
  are pronounced.

## Where this plugs into `record`

| Already there | Where | What it does for this design |
|---|---|---|
| `record` and `stopRecord` spans | [ADR 00016](../../adrs/00016-recording-action-types.md) | Every step between them is in the video. The span is where narration lives |
| Post-step hook inside a span | [ADR 01075](../../adrs/01075-checkpoint-screenshots-for-recording-spans.md) | Already runs once per step for checkpoints. Cue timing and the speech dwell hang off the same hook |
| `stopRecord` transcode | `transcode()` in `src/core/tests/stopRecording.ts` | One ffmpeg pass. It drops audio today with `-an`. It gains a narration input and a caption input |
| `verify` guards | [ADR 01080](../../adrs/01080-structural-recording-assertions-via-ffmpeg-probes.md) | `minDuration`, `resolution`, `notBlack`, evaluated at FAIL severity after the probe. `narration` joins them |
| Rebuild only on change | [ADR 01078](../../adrs/01078-record-overwrite-abovevariation-span-promote.md) | `aboveVariation` promotes a new video only when the span changed. Narration text joins the span verdict |
| Stale detection without recording | [ADR 01079](../../adrs/01079-phantom-recording-spans-detect-stale-recordings-headless.md) | A skipped span still compares checkpoints. It can compare narration text too |
| Step text | `step.description`, `step.location` | Every step can carry a `description`. Detected steps point back to their source sentence |
| Locale variants (5.2) | `context_v3.locale`, `matrix` ([ADR 01240](../../adrs/01240-matrix-on-runon-contexts.md)) | One recording per locale, so one voiceover per locale, if the voice speaks it |
| JIT heavy deps | [src/runtime/AGENTS.md](../../src/runtime/AGENTS.md), `heavyDeps.ts` | ffmpeg already installs this way. Kokoro and Parakeet follow the same path, with the same prune defenses |

Two findings from reading the code:

- **The browser engine already captures tab audio.** `startRecording.ts` asks `getDisplayMedia` for audio, with
  `systemAudio: "include"`. `transcode()` throws it away with `-an`, because the opus track failed to mux into mp4
  ("Too many packets buffered for output stream"). Keeping product audio is a separate, later decision. Narration
  doesn't need it, since the narration track is built separately and muxed at the end.
- **The bundled ffmpeg already has everything needed (measured).** The 2018 build from `@ffmpeg-installer` lists the
  `aac`, `libopus`, `mov_text`, `webvtt`, and `srt` encoders, and the `subtitles` filter for burned-in captions. No new
  ffmpeg is needed.

## Proposed shape

All three fields are opt-in on the `record` object. A recording without them behaves exactly as today.

```json
{
  "record": {
    "path": "create-project.mp4",
    "overwrite": "aboveVariation",
    "captions": true,
    "voice": { "engine": "kokoro", "voice": "af_heart", "speed": 1.0 },
    "verify": { "narration": true }
  }
}
```

| Field | Forms | Default when the field is set to `true` |
|---|---|---|
| `captions` | `true`, or `{ "format": "vtt" \| "srt", "embed": true, "burn": false }` | A `.vtt` sidecar, plus an embedded track in `.mp4` (`mov_text`) and `.webm` (`webvtt`). `.gif` gets the sidecar only |
| `voice` | `true`, or `{ "engine": "kokoro", "voice", "speed", "dtype" }` | Kokoro, `af_heart`, speed 1.0, `q8` weights |
| `verify.narration` | `true`, or `{ "maxWordErrorRate": 0.1, "maxCueOffsetMs": 300 }` | Transcribe the final file with Parakeet and compare it with the script |

`voice` implies captions, because the spoken script and the caption text are the same lines. `engine` is an enum with
one value at first, so a cloud or system voice can join later without a breaking change.

### Where each line comes from

Each step inside the span contributes at most one line. In order of precedence:

1. The step's `description`, when set. This works for standalone `*.spec.json` files and inline steps alike.
2. For a step detected from prose, the source sentence at `step.location`, with markup stripped. "Click **Save**."
   becomes "Click Save."
3. Otherwise, no line. The step runs silently, at full speed.

Consecutive steps with the same line, such as two steps detected from one sentence, share one cue. The line plays once,
over both steps. Steps such as `record`, `stopRecord`, `annotate`, and `wait` never contribute a line from detection, but
an explicit `description` on them does.

### What happens during a run

1. **At `record`:** resolve the voice engine, installing it just in time, the same way ffmpeg installs. Note the clock
   reading when the engine reports its first frame. That's video time zero.
2. **Before each step in the span:** get its line. Synthesize it, or reuse the cached clip (see below). The clip's length
   is now known. Note the cue start in video time.
3. **Run the step.**
4. **In the post-step hook:** if the clip is longer than the step took, hold until it ends, plus a short gap. This is the
   pacing. A one-second step under a four-second line holds three seconds on its result, which is when a viewer needs
   to see it.
5. **At `stopRecord`:** lay every clip at its cue offset into one PCM buffer in Node. Write `<video>.vtt` and
   `<video>.cues.json`. Then run the existing transcode with two extra inputs: the narration track and the captions.
6. **Then `verify.narration`, if set:** transcribe the final file with Parakeet, normalize case and punctuation, and
   compare it with the script. It FAILs on a word error rate over the threshold, or a cue whose first word is further
   than `maxCueOffsetMs` from its planned start.

The narration track is built in Node, not with ffmpeg's `amix`. The spike's first attempt used `adelay` plus `amix` in
the bundled ffmpeg and silently truncated the audio at 7.55 seconds of a 12-second clip (measured). `amix` also scales
each input's volume down by the number of inputs. Laying samples into one buffer has neither problem, and cues never
overlap, so no mixing is needed.

### Caching and rebuilds

A clip is a pure function of its text, voice, speed, engine, and model version. Clips are cached under the runtime
cache, keyed by a hash of those values. An unchanged rerun synthesizes nothing.

The span verdict from ADR 01078 gains one input: a hash of every line in the span. A changed line marks the span
CHANGED, so `aboveVariation` re-records. Re-recording is required, not just re-voicing, because a different line has a
different length, which moves every later cue and changes how long each frame holds. A skipped span, such as a headless
run with `overwrite: "false"`, compares the stored hash in `<video>.cues.json` and WARNs `stale` through the existing
phantom path when the prose changed.

When nothing changed, video, audio, captions, and manifest all stay byte-identical, so the docs pull request has no
diff. That depends on the video itself not churning, which masks and frozen animations
([ADR 01218](../../adrs/01218-screenshot-masks.md), [01224](../../adrs/01224-full-page-screenshots-and-frozen-animations.md))
handle for screenshots. Confirm checkpoints honor them.

## Kokoro: the voice

[Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) is an 82-million-parameter text-to-speech
model. The weights and the [`kokoro-js`](https://www.npmjs.com/package/kokoro-js) package are Apache-2.0. It runs on CPU
in Node through Transformers.js and ONNX Runtime, with no GPU and no network after the first download.

| | Measured on this laptop |
|---|---|
| Install | `kokoro-js@1.2.1` pulled 44 packages, 411 MB of `node_modules`, mostly ONNX Runtime binaries for every platform. `q8` weights download from Hugging Face on first use, roughly 90 MB |
| Load | 35.6 s on the first run, including the download. 0.48 s once cached |
| Speed | 1.2 s for a 1.95 s line, 2.2 s for 3.9 s, 2.4 s for 4.25 s: about 0.55× realtime, so faster than the speech |
| Output | 24 kHz mono, 32-bit float WAV |

Limits that matter:

- **English only in `kokoro-js`.** Its README lists American and British English voices only. The model itself speaks
  more languages through the Python stack. [`sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx) has a Node addon that
  runs Kokoro, including its multi-language release, from a 24 MB native package (measured for the Windows addon). That
  could also cut the install by most of its 411 MB. This wasn't tested and needs checking before the ADR.
- **Pronunciation.** Product names, CLI names, and acronyms will be mispronounced sometimes. A per-step `say` override,
  for text spoken differently from the caption, is the likely fix. It's deferred until the spike on real docs shows how
  often it's needed.
- **A synthetic voice is still a synthetic voice.** Kokoro is good for its size. Whether docs teams will publish it is a
  question for them, not for the code.

## Parakeet: the check

[Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) is NVIDIA's 600-million-parameter
speech-to-text model. It's licensed CC-BY-4.0, for commercial use with attribution. It covers 25 European languages
and reports word, segment, and character timestamps. NVIDIA's reference runtime is Python and NeMo on GPU. The
`sherpa-onnx` int8 export runs it on CPU from Node instead.

| | Measured on this laptop |
|---|---|
| Install | `sherpa-onnx-node` plus its Windows addon: 24 MB. The int8 model is a 488 MB download, 670 MB unpacked, mostly a 653 MB encoder |
| Load | 1.3 s |
| Speed | 328 ms to transcribe 12 s of narration: about 0.03× realtime |
| Accuracy | The transcript matched the three-line script word for word, except "Click Save." came back as "Click Save,". Case and punctuation are normalized before comparing |
| Timing | Cue starts planned at 0.50, 3.00, and 7.50 s were heard at 0.48, 2.96, and 7.44 s. Parakeet's timestamps step in 80 ms frames |

That's the whole case for it. A synthesized line could be clipped, truncated by a mux bug like the `amix` one above, or
out of sync with its cue. A screen-recording tool would ship any of those. `verify.narration` catches them the same way
`verify.notBlack` catches a black video.

Two other jobs Parakeet could do later, both out of scope here:

- **A human voiceover.** An author records themselves reading the procedure, and Parakeet's word timestamps align their
  recording to the steps. That's a different authoring flow. It waits for demand.
- **Captioning product audio.** For products that speak, the browser engine's dropped tab audio could be kept and
  transcribed. That needs the mp4 opus mux fixed first.

It's opt-in because it's heavy. 670 MB is more than Chrome. Most teams would run it on the docs branch or on a schedule,
not on every pull request.

## Output and embedding

| Output | With `captions` | With `voice` |
|---|---|---|
| `.mp4` | `mov_text` track plus `.vtt` sidecar | AAC narration |
| `.webm` | `webvtt` track plus `.vtt` sidecar | Opus narration |
| `.gif` | `.vtt` sidecar only | Not supported: GIF has no audio. The step WARNs that the voice was skipped |
| Always | `<video>.cues.json`: cue times, lines, and the narration hash | |

The sidecar is what docs sites play, through the HTML `<track>` element. Many web players ignore embedded `mov_text`.
The embedded track is for downloads and for video platforms:

```html
<video controls preload="metadata" src="/videos/create-project.mp4">
  <track kind="captions" srclang="en" label="English" src="/videos/create-project.vtt" default>
</video>
```

`captions.burn: true` renders the captions into the frames with ffmpeg's `subtitles` filter, for places that drop
tracks. It's off by default.

Videos stay where docs live, as committed files, the same as screenshots. A narrated minute of 1280×720 is a few
megabytes. The docs recommend Git LFS. Upload to a video platform belongs in Online, later.

## Cost and CI impact

- **First run:** about 500 MB of downloads for `voice` (Kokoro stack plus weights), and about 490 MB more for
  `verify.narration`. CI should cache `~/.doc-detective` between runs, as it should for browsers today. `sherpa-onnx`
  for both, if it pans out, cuts the voice side substantially.
- **Per run, nothing changed:** clips come from cache, so synthesis costs nothing. Recording and transcode still run,
  because `aboveVariation` always records, then decides.
- **Per run, lines changed:** synthesis at about 0.55× the speech length, overlapping with the step's own run time
  when synthesis moves ahead of the step.
- **Wall clock:** a narrated video takes as long as its narration. A 20-step procedure with 3-second lines takes at
  least a minute to run. That's the point, but teams should keep narrated specs off the fast pull-request gate.
- **Concurrency:** unchanged. The `browser` engine on headless Chrome isn't serialized. The `ffmpeg` engine is, per
  [ADR 01001](../../adrs/01001-resource-aware-concurrency-scheduler.md). Synthesis is CPU-bound and runs in-process, so
  several narrated contexts at once will compete for CPU.

## Make-or-break

1. **Will teams publish a Kokoro voice?** If the answer is "only with a human voice," `voice` is the wrong feature, and
   the human-voiceover flow with Parakeet alignment becomes the bet. Ask with real samples.
2. **Languages.** The localized, self-rebuilding video set is the strongest pitch, and `kokoro-js` speaks only English.
   Parakeet covers 25 European languages, so the check isn't the limit. The voice is. Testing Kokoro's multi-language
   model through `sherpa-onnx` is the first technical question.
3. **Install weight.** 400 to 500 MB for an opt-in voice is in line with Appium. A further 670 MB for the check needs
   to earn its place. If it's rarely enabled, the check should be a recipe, not a field.
4. **Cue timing on the browser engine.** The spike measured cues against a synthetic video. In a real recording, video
   time zero comes from the engine's first frame. [ADR 01197](../../adrs/01197-size-a-browser-recording-by-its-steady-frames.md)
   found unreliable frames at the start of browser-engine recordings. Parakeet measures the narration's own alignment.
   It can't see whether the screen matches, so cue accuracy against the picture needs its own test.
5. **Prose as a script.** Lines read well when the docs are written in short imperative sentences. A paragraph that
   wraps three steps and a warning makes one long cue over a fast step. The spike on real pages counts how many steps
   need a `description` to read well aloud.

## Smallest next step

The pipeline pieces are proven. The open questions are about real pages and real people:

1. Patch a local build so a recording span synthesizes each step's line, holds for it, and muxes the track and captions
   at `stopRecord`. Throwaway code, no schema, no ADR.
2. Record two procedures from this repository's docs against the local test server, one detected from prose and one
   from a spec with descriptions. Run `verify.narration` by hand on both.
3. Try Kokoro through `sherpa-onnx-node`, with a German line, to answer the language and install-weight questions
   together.
4. Play both videos for five docs teams. Ask whether they'd publish them, and what they'd need first.

**Continue** to an ADR for `captions`, `voice`, and `verify.narration` if three of five teams would publish, cue timing
holds on the browser engine, and fewer than one step in five needs a hand-written line. **Fall back** to captions only,
with no voice, if teams reject the synthetic voice but want the rebuilt, captioned video. **Park** the bet if neither
lands.

## Decisions needed

1. Kokoro as the only voice engine to start, with others added later through the `engine` enum?
2. Parakeet check as an opt-in `verify.narration` field, or just a documented recipe until teams ask for it?
3. `kokoro-js`, which works today but is English only and 411 MB, or `sherpa-onnx`, which might cover more languages
   and be far smaller but isn't tested yet?
4. Lines from `description` first, then prose, or prose first?
5. Which five docs teams hear the samples?
