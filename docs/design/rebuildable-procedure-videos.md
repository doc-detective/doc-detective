# Design: Captions and voiceover on `record`

Status: **proposed** (2026-12-18). Planning for the Phase 5 bet in
[v5-rollout.md](v5-rollout.md#phase-5-bets), tracked in
[#964](https://github.com/doc-detective/doc-detective/issues/964) ("rebuildable video: captions from prose plus step
timestamps"). This design extends the existing `record` step instead of adding a video system beside it. Nothing here
is built. Numbers marked **measured** come from a throwaway spike on a Windows 11 x64 laptop, CPU only, Node 26, using
the ffmpeg that Doc Detective already installs. Everything else was read on `main` at `af1e7eae0` or in upstream docs.

## Summary

- **Yes, `record` extends cleanly.** Two opt-in fields cover it: `record.captions` writes a caption track, and
  `record.voice` generates a voiceover. Each reuses machinery that's already there: the recording span, the post-step
  hook, the `stopRecord` transcode, and the JIT heavy-dep installer.
- **Captions need no new markup (measured).** Step detection already records each detected step's character range in
  the source. The sentence around that range, with markdown stripped, is the caption. A plain numbered procedure
  produced clean captions such as "Go to the dashboard." and "Click New project." with nothing added to the page.
- **Voice fixes the biggest risk in the earlier plan, pacing.** When the runner synthesizes a step's line before
  running it, it knows how long the line is. It then holds the frame until the line finishes. The video moves at
  speaking pace without anyone hand-tuning `wait` steps.
- **The pipeline works end to end today, outside the product (measured).** Kokoro ran faster than realtime on CPU. The
  bundled 2018 ffmpeg muxed H.264 video, AAC narration, and a `mov_text` caption track into one mp4.
- **German works, but not from Kokoro alone (measured).** Kokoro has no German voices. Through `sherpa-onnx` 1.13, its
  English voices read German intelligibly but with an accent. A native German Piper voice on the same runtime read it
  cleanly, at 25× realtime, from a 67 MB model. `sherpa-onnx` 2.x dropped the phonemizer that made this work.
- **What could still break it:** voice quality that teams may not accept, a non-English path that depends on an older
  `sherpa-onnx` line, how product names are pronounced, and cue timing on the browser engine.

## Where this plugs into `record`

| Already there | Where | What it does for this design |
|---|---|---|
| `record` and `stopRecord` spans | [ADR 00016](../../adrs/00016-recording-action-types.md) | Every step between them is in the video. The span is where narration lives |
| Post-step hook inside a span | [ADR 01075](../../adrs/01075-checkpoint-screenshots-for-recording-spans.md) | Already runs once per step for checkpoints. Cue timing and the speech dwell hang off the same hook |
| `stopRecord` transcode | `transcode()` in `src/core/tests/stopRecording.ts` | One ffmpeg pass. It drops audio today with `-an`. It gains a narration input and a caption input |
| Rebuild only on change | [ADR 01078](../../adrs/01078-record-overwrite-abovevariation-span-promote.md) | `aboveVariation` promotes a new video only when the span changed. Narration text joins the span verdict |
| Stale detection without recording | [ADR 01079](../../adrs/01079-phantom-recording-spans-detect-stale-recordings-headless.md) | A skipped span still compares checkpoints. It can compare narration text too |
| Step text | `step.description`, `step.location` | Every step can carry a `description`. Detected steps carry `line`, `startIndex`, and `endIndex` into their source file |
| Locale variants (5.2) | `context_v3.locale`, `matrix` ([ADR 01240](../../adrs/01240-matrix-on-runon-contexts.md)) | One recording per locale, so one voiceover per locale, if the voice speaks it |
| JIT heavy deps | [src/runtime/AGENTS.md](../../src/runtime/AGENTS.md), `heavyDeps.ts` | ffmpeg already installs this way. The voice runtime and models follow the same path, with the same prune defenses |

Two findings from reading the code:

- **The browser engine already captures tab audio.** `startRecording.ts` asks `getDisplayMedia` for audio, with
  `systemAudio: "include"`. `transcode()` throws it away with `-an`, because the opus track failed to mux into mp4
  ("Too many packets buffered for output stream"). Keeping product audio is a separate, later decision. Narration
  doesn't need it, since the narration track is built separately and muxed at the end.
- **The bundled ffmpeg already has everything needed (measured).** The 2018 build from `@ffmpeg-installer` lists the
  `aac`, `libopus`, `mov_text`, `webvtt`, and `srt` encoders, and the `subtitles` filter for burned-in captions. No new
  ffmpeg is needed.

## Proposed shape

Both fields are opt-in on the `record` object. A recording without them behaves exactly as today.

```json
{
  "record": {
    "path": "create-project.mp4",
    "overwrite": "aboveVariation",
    "captions": true,
    "voice": { "engine": "kokoro", "voice": "af_heart", "speed": 1.0 }
  }
}
```

| Field | Forms | Default when the field is set to `true` |
|---|---|---|
| `captions` | `true`, or `{ "format": "vtt" \| "srt", "embed": true, "burn": false }` | A `.vtt` sidecar, plus an embedded track in `.mp4` (`mov_text`) and `.webm` (`webvtt`). `.gif` gets the sidecar only |
| `voice` | `true`, or `{ "engine": "kokoro" \| "piper", "voice", "speed" }` | Picked by the context's `locale`: Kokoro `af_heart` for English, the default Piper voice for that language otherwise |

`voice` implies captions, because the spoken script and the caption text are the same lines. Both engines run on the
same `sherpa-onnx` runtime, so the `engine` enum adds a model, not a dependency. A cloud or system voice can join it
later without a breaking change.

### Where each line comes from

Each step inside the span contributes at most one line. In order of precedence:

1. The step's `description`, when set. This works for standalone `*.spec.json` files and inline steps alike.
2. For a step detected from prose, the sentence around `step.location`, with markup stripped.
3. Otherwise, no line. The step runs silently, at full speed.

Consecutive steps with the same line, such as two steps detected from one sentence, share one cue. The line plays once,
over both steps. Steps such as `record`, `stopRecord`, `annotate`, and `wait` never contribute a line from detection, but
an explicit `description` on them does.

### Captions from prose, without markup (measured)

Markdown detection already sets `step.location` to the step's line and character range in the source file. The spike
ran the built `detectTests` from `doc-detective-common` on this page, with `detectSteps: true`:

```markdown
1. Go to [the dashboard](http://localhost:8092/index.html).
2. Click **New project**.
3. Type "Spring launch" in the name field, then click **Save**.
```

It detected seven steps. For each one, the caption is the sentence that contains `startIndex`, inside its list item or
paragraph. The list marker, link targets, and emphasis are stripped:

| Detected steps | Caption |
|---|---|
| `goTo`, `checkLink` | Go to the dashboard. |
| `click` "New project", `find` "New project" | Click New project. |
| `type` "Spring launch", `click` "Save", `find` "Save" | Type "Spring launch" in the name field, then click Save. |

That's about 20 lines of code. One pitfall showed up straight away: splitting on every period cut the first caption
off inside the URL. Splitting only where `.`, `!`, or `?` is followed by whitespace or the end of the block fixed it.

Detection makes steps the docs imply but don't say aloud, such as `checkLink` and `find`. They take the caption of the
sentence they came from, so they never add a line of their own. Authors who want different wording set `description`,
or wrap the text in the existing inline test markup. Neither is required.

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

The narration track is built in Node, not with ffmpeg's `amix`. The spike's first attempt used `adelay` plus `amix` in
the bundled ffmpeg and silently truncated the audio at 7.55 seconds of a 12-second clip (measured). `amix` also scales
each input's volume down by the number of inputs. Laying samples into one buffer has neither problem, and cues never
overlap, so no mixing is needed.

A clip that's far too short for its text FAILs the step. At normal speed, speech runs about 60 to 80 ms per character.
A clip under half of that means words were dropped. This is the cheap guard against the silent failure described under
[The voice](#the-voice-kokoro-and-piper-through-sherpa-onnx), where `sherpa-onnx` 2.x skipped every German word and
returned 1.3 seconds of audio for a 90-character line.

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

## The voice: Kokoro and Piper through sherpa-onnx

[Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) is an 82-million-parameter text-to-speech
model under Apache-2.0. Two Node runtimes can run it on CPU, with no GPU and no network after the first download.

| | `kokoro-js` 1.2.1 | `sherpa-onnx-node` 1.13.8 |
|---|---|---|
| Install | 44 packages, 411 MB of `node_modules` | 2 packages, 23 MB (Windows x64) |
| Model | `q8` weights, about 90 MB, from Hugging Face on first use | `kokoro-multi-lang-v1_0`: 350 MB download, 384 MB unpacked |
| Load, cached | 0.48 s | 1.3 s |
| Speed | about 0.55× realtime | about 0.3 to 0.45× realtime |
| Languages | American and British English voices only | Anything espeak-ng can phonemize, through Kokoro's 54 voices |
| Output | 24 kHz mono float | 24 kHz mono float |

All numbers above are measured.

### German (measured)

The test line was "Klicken Sie auf Neues Projekt. Geben Sie einen Namen ein und klicken Sie dann auf Speichern." Each
clip was transcribed once with an off-the-shelf speech-to-text model, as a rough way to score how intelligible it was.

| Voice | Result | Transcribed as |
|---|---|---|
| Kokoro `af_heart` on `sherpa-onnx` 2.0.4 | Every German word skipped as out of vocabulary. 1.3 s of near silence, with warnings only on stderr | (nothing usable) |
| Piper `de_DE-thorsten-medium` on `sherpa-onnx` 2.0.4 | Refused the text: no lexicon and no phonemizer | (no audio) |
| Kokoro `af_heart` on `sherpa-onnx` 1.13.8 | 4.95 s, 0.45× realtime. Clear, with an English accent | "Klicken Sie auf **Norris** Projekt, geben Sie einen Namen, ein und klicken Sie dann auf Speichern." |
| Kokoro `bm_george` on `sherpa-onnx` 1.13.8 | 6.37 s, 0.30× realtime. Clear, with an English accent | "Klicken Sie auf **Nores** Projekt, geben Sie einen Namen ein und klicken Sie dann auf Speichern." |
| Piper `de_DE-thorsten-medium` on `sherpa-onnx` 1.13.8 | 4.62 s, 0.04× realtime, 22 kHz. Native German voice | Word for word, apart from punctuation |

What that means:

- **Kokoro v1.0 has no German voices.** Its voices cover English, Spanish, French, Hindi, Italian, Japanese, Brazilian
  Portuguese, and Mandarin. An English voice reading German phonemes is understandable but sounds foreign. Teams
  wouldn't publish it.
- **Piper fills the gap.** [Piper](https://github.com/rhasspy/piper) voices are small (the German one is a 67 MB
  download, 78 MB unpacked), fast, and exist for dozens of languages. They run on the same `sherpa-onnx` runtime as
  Kokoro, so adding them is a model download per language, not a new dependency. Licenses vary by voice and must be
  checked one by one.
- **`sherpa-onnx` 2.x removed espeak-ng.** Language now comes only from lexicon files, and the multi-language Kokoro
  bundle ships English and Chinese lexicons only. Non-English text needs either the 1.13 line, a lexicon per language,
  or phonemes from somewhere else. Pinning 1.13.8 works today. It means staying on a line upstream has moved on from.
- **Failures are silent.** On 2.x, a step with an all-German line would have produced a near-empty clip and no error.
  That's why the run fails a clip that's too short for its text.

### Other limits

- **Pronunciation.** Product names, CLI names, and acronyms will be mispronounced sometimes. A per-step `say` override,
  for text spoken differently from the caption, is the likely fix. It's deferred until the spike on real docs shows how
  often it's needed.
- **A synthetic voice is still a synthetic voice.** Kokoro is good for its size. Whether docs teams will publish it is a
  question for them, not for the code.

### Out of scope

Speech-to-text verification of the finished video, for example with NVIDIA Parakeet, was evaluated and is left out by
decision. The clip-length guard covers the failure that matters most, dropped words, without a 670 MB model.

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

- **First run:** `captions` alone downloads nothing. `voice` downloads the 23 MB runtime and the 350 MB Kokoro model,
  plus about 70 MB per non-English Piper voice. CI should cache `~/.doc-detective` between runs, as it should for
  browsers today.
- **Per run, nothing changed:** clips come from cache, so synthesis costs nothing. Recording and transcode still run,
  because `aboveVariation` always records, then decides.
- **Per run, lines changed:** synthesis at 0.3 to 0.55× the speech length for Kokoro, and about 0.04× for Piper,
  overlapping with the step's own run time when synthesis moves ahead of the step.
- **Wall clock:** a narrated video takes as long as its narration. A 20-step procedure with 3-second lines takes at
  least a minute to run. That's the point, but teams should keep narrated specs off the fast pull-request gate.
- **Concurrency:** unchanged. The `browser` engine on headless Chrome isn't serialized. The `ffmpeg` engine is, per
  [ADR 01001](../../adrs/01001-resource-aware-concurrency-scheduler.md). Synthesis is CPU-bound and runs in-process, so
  several narrated contexts at once will compete for CPU.

## Make-or-break

1. **Will teams publish a synthetic voice?** If the answer is "only with a human voice," `voice` is the wrong feature,
   and captions alone become the bet. Ask with real samples, in English and German.
2. **Languages.** The localized, self-rebuilding video set is the strongest pitch. It works today only by pinning
   `sherpa-onnx` 1.13 and mixing Kokoro for English with Piper for other languages. If staying on 1.13 isn't
   acceptable, the 2.x path needs a lexicon or phonemizer per language, which is real work.
3. **Cue timing on the browser engine.** The spike measured cues against a synthetic video. In a real recording, video
   time zero comes from the engine's first frame. [ADR 01197](../../adrs/01197-size-a-browser-recording-by-its-steady-frames.md)
   found unreliable frames at the start of browser-engine recordings. Cue accuracy against the picture needs its own
   test.
4. **Prose as a script.** Lines read well when the docs are written in short imperative sentences. A paragraph that
   wraps three steps and a warning makes one long cue over a fast step. The spike on real pages counts how many steps
   need a `description` to read well aloud.

## Smallest next step

The pipeline pieces are proven, including captions from plain prose and a German voice. The open questions are about
real pages and real people:

1. Patch a local build so a recording span synthesizes each step's line, holds for it, and muxes the track and captions
   at `stopRecord`. Throwaway code, no schema, no ADR.
2. Record two procedures from this repository's docs against the local test server, one detected from prose and one
   from a spec with descriptions. Record one of them again in German with the Piper voice.
3. Play the videos for five docs teams. Ask whether they'd publish them, and what they'd need first.

**Continue** to an ADR for `captions` and `voice` if three of five teams would publish, cue timing holds on the browser
engine, and fewer than one step in five needs a hand-written line. **Fall back** to captions only, with no voice, if
teams reject the synthetic voice but want the rebuilt, captioned video. **Park** the bet if neither lands.

## Decisions needed

1. Kokoro for English and Piper for other languages, both on `sherpa-onnx`, instead of `kokoro-js`?
2. Pin `sherpa-onnx` 1.13 for its espeak-ng phonemizer, or start English-only on 2.x and add languages later?
3. Lines from `description` first, then prose, or prose first?
4. Which five docs teams hear the samples, and which of them need German?
