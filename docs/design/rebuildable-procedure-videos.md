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
  hook, and the `stopRecord` transcode. The voice itself comes from `@hawkeyexl/inference`.
- **Captions need no new markup (measured).** Step detection already records each detected step's character range in
  the source. The sentence around that range, with markdown stripped, is the caption. A plain numbered procedure
  produced clean captions such as "Go to the dashboard." and "Click New project." with nothing added to the page.
- **Voice fixes the biggest risk in the earlier plan, pacing.** When the runner synthesizes a step's line before
  running it, it knows how long the line is. It then holds the frame until the line finishes. The video moves at
  speaking pace without anyone hand-tuning `wait` steps.
- **The pipeline works end to end today, outside the product (measured).** Kokoro ran faster than realtime on CPU. The
  bundled 2018 ffmpeg muxed H.264 video, AAC narration, and a `mov_text` caption track into one mp4.
- **German works on `sherpa-onnx` 2.x, with a phonemizer in front (measured).** Version 2.0 stopped converting text to
  phonemes for most languages, so the runtime is handed phonemes from espeak-ng, compiled to WebAssembly, instead. With
  that, a native German Piper voice read the test line cleanly at 25× realtime. Kokoro has no German voices; its English
  voices read German with an accent.
- **The phonemizer is needed for English too (measured).** Without it, 2.x reads from a fixed word list and silently
  skips any word it doesn't know. "Grafana" and "kubectl" vanished from an English line.
- **The voice belongs in [`@hawkeyexl/inference`](https://github.com/hawkeyexl/inference), not Doc Detective.** That
  library already installs a native runtime and downloads model weights on demand for its local LLM provider, which the
  [semantic matching plan](https://github.com/doc-detective/doc-detective/blob/docs/semantic-assertions-plan/docs/design/semantic-assertions.md)
  adopts. Text-to-speech needs the same machinery.
- **What could still break it:** voice quality that teams may not accept, espeak-ng's GPL license, how product names
  are pronounced, and cue timing on the browser engine.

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
| JIT heavy deps | [src/runtime/AGENTS.md](../../src/runtime/AGENTS.md), `heavyDeps.ts` | ffmpeg already installs this way. The voice runtime and models don't: they install through `@hawkeyexl/inference` (see [Where the voice lives](#where-the-voice-lives-hawkeyexlinference)) |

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
later without a breaking change. The values mirror what `@hawkeyexl/inference` accepts, so Doc Detective passes them
through.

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
[The voice](#the-voice-kokoro-and-piper-on-sherpa-onnx-2x), where `sherpa-onnx` 2.x, given text instead of phonemes,
skipped every German word and returned 1.3 seconds of audio for a 90-character line.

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

## The voice: Kokoro and Piper on sherpa-onnx 2.x

[Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) is an 82-million-parameter text-to-speech
model under Apache-2.0. [Piper](https://github.com/rhasspy/piper) voices are small, fast models, one per language and
speaker, with licenses that vary by voice. Both run on CPU through
[`sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx), which is Apache-2.0, with no GPU and no network after the first
download. The design targets `sherpa-onnx` 2.x.

| | Measured on this laptop |
|---|---|
| Runtime | `sherpa-onnx-node` 2.0.4 plus its Windows x64 addon: 24 MB. Other platforms install their own addon |
| Phonemizer | [`espeak-ng`](https://www.npmjs.com/package/espeak-ng) 1.0.2, espeak-ng compiled to WebAssembly: 18 MB, every espeak-ng language. About 60 ms per line |
| Kokoro model | `kokoro-multi-lang-v1_0`: 350 MB download, 384 MB unpacked, 54 voices |
| Piper model | `de_DE-thorsten-medium`: 67 MB download, 78 MB unpacked |
| Kokoro speed | 0.3 to 0.45× realtime, 24 kHz mono float. Load 1.3 s |
| Piper speed | 0.04× realtime, 22 kHz mono float. Load 1.9 s |

For comparison, [`kokoro-js`](https://www.npmjs.com/package/kokoro-js) 1.2.1 installed 411 MB of `node_modules` and
offers English voices only. It's ruled out.

### Phonemes come from outside the runtime

`sherpa-onnx` 2.0 [removed espeak-ng](https://github.com/k2-fsa/sherpa-onnx/pull/4055), its built-in converter from
text to phonemes, because espeak-ng is GPL. Since 2.0, the runtime either looks each word up in a fixed list (a
"lexicon") or takes phonemes the caller made. The multi-language Kokoro bundle ships English and Chinese lexicons only.
What that does in practice (measured):

| Input | Result |
|---|---|
| German text, lexicon only | Every word skipped as unknown. 1.3 s of near silence, warnings on stderr only, no error |
| German text, Piper voice | Refused: no lexicon and no phonemizer |
| English text with product names, lexicon only | "Open Grafana, then run kubectl apply in the Doc Detective terminal." came out as "Open, then run apply in the Doc Detective terminal." |
| Phonemes from espeak-ng WebAssembly, any of the above | Every word spoken |

So every line goes through espeak-ng first, in every language, English included. The lexicon path isn't used.

### German (measured)

The test line was "Klicken Sie auf Neues Projekt. Geben Sie einen Namen ein und klicken Sie dann auf Speichern.",
phonemized by espeak-ng and synthesized on `sherpa-onnx` 2.0.4. Each clip was transcribed once with an off-the-shelf
speech-to-text model, as a rough way to score how intelligible it was.

| Voice | Result | Transcribed as |
|---|---|---|
| Kokoro `af_heart` (American English) | 4.85 s, 0.31× realtime. Clear, with an English accent | "Klicken Sie auf **Norris** Projekt, geben Sie einen Namen ein und klicken Sie dann auf Speichern." |
| Piper `de_DE-thorsten-medium` | 4.64 s, 0.04× realtime. Native German voice | Word for word, apart from punctuation |

The same line on `sherpa-onnx` 1.13.8, which still bundled espeak-ng, gave the same results. Version 2.x loses nothing
once the phonemizer is supplied.

Kokoro v1.0's voices cover English, Spanish, French, Hindi, Italian, Japanese, Brazilian Portuguese, and Mandarin, and
none of them is German. Teams wouldn't publish an English voice reading German. So `voice` picks Kokoro for English and
a Piper voice for languages Kokoro doesn't cover.

### License

espeak-ng and every full build of it for Node, including `espeak-ng` and `@echogarden/espeak-ng-emscripten` on npm, are
GPL-3.0. The English-only [`phonemizer`](https://www.npmjs.com/package/phonemizer) package that `kokoro-js` uses can't
phonemize German. Doc Detective is AGPL-3.0, which GPL-3.0 code can be combined with. `@hawkeyexl/inference` is MIT, so
espeak-ng can't be a regular dependency there. It would install on demand, never in the published package, the same way
the library installs `node-llama-cpp` today. That arrangement needs a license check before the ADR.

### Other limits

- **Pronunciation.** espeak-ng guesses unknown words from their spelling. "kubectl" came out as "kube-ectal". A per-step
  `say` override, for text spoken differently from the caption, is the likely fix. It's deferred until the spike on
  real docs shows how often it's needed.
- **A synthetic voice is still a synthetic voice.** Kokoro and Piper are good for their size. Whether docs teams will
  publish them is a question for them, not for the code.

### Out of scope

Speech-to-text verification of the finished video, for example with NVIDIA Parakeet, was evaluated and is left out by
decision. The clip-length guard covers the failure that matters most, dropped words, without a 670 MB model.

## Where the voice lives: @hawkeyexl/inference

The [semantic matching plan](https://github.com/doc-detective/doc-detective/blob/docs/semantic-assertions-plan/docs/design/semantic-assertions.md)
adopts [`@hawkeyexl/inference`](https://github.com/hawkeyexl/inference), the shared inference library manni already
uses. Its local LLM provider already solves the hard parts of shipping a local model:

- It installs an optional native package on first use, into a directory the library owns, never the user's
  `node_modules`, with a lock so parallel runs don't collide.
- It obeys `INFERENCE_NO_AUTO_INSTALL`, so a machine can refuse the install.
- It downloads weights into its own models directory, treats an interrupted download as missing, and can clean up.
- It can run the model in a separate host process.

Text-to-speech needs each of these, with the same failure modes. Doc Detective's `heavyDeps.ts` installs packages such
as ffmpeg and Appium, but has no model download, partial-download handling, or cleanup. So the voice goes in the
library, and Doc Detective calls it.

| `@hawkeyexl/inference` owns | Doc Detective owns |
|---|---|
| A `synthesize({ text, language, engine, voice, speed })` call that returns samples and a sample rate | Choosing each step's line from `description` or prose |
| Installing `sherpa-onnx-node` and espeak-ng on demand, as optional packages | Cue timing, and holding the frame until a line ends |
| The voice catalog: Kokoro for English, a default Piper voice per language, model download and cleanup | Caching clips per span and the span verdict |
| Phonemizing every line, in every language | Building the narration track, captions, and the ffmpeg transcode |
| Failing a clip that's too short for its text | Mapping a context's `locale` to `language` |

What it costs:

- **A refactor in the library first.** The installer is written for one package, `node-llama-cpp`, in
  `llama-install.ts`. It becomes a general installer for optional native packages before a second one uses it.
- **A wider remit.** The library describes itself as an LLM layer. Speech is a different kind of output, and its cache,
  cost accounting, and judge don't apply, so it's a separate module inside the library.
- **A dependency.** Voiceover waits on Doc Detective adopting the library, through semantic matching or for this alone.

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

- **First run:** `captions` alone downloads nothing. `voice` downloads the 24 MB runtime, the 18 MB phonemizer, and the
  350 MB Kokoro model, plus about 70 MB per non-English Piper voice. CI should cache the inference library's install
  and models directories between runs, as it should cache `~/.doc-detective` for browsers today.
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
2. **The phonemizer's license.** Every language, English included, depends on espeak-ng, which is GPL-3.0. Installing
   it on demand keeps it out of the MIT inference package, but that needs a license check. If it fails, the fallback is
   a lexicon per language plus a guess for unknown words, which is real work and loses product names.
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
   at `stopRecord`. Throwaway code, no schema, no ADR. Call `sherpa-onnx` 2.x and espeak-ng directly; the move into
   `@hawkeyexl/inference` waits for the go decision.
2. Record two procedures from this repository's docs against the local test server, one detected from prose and one
   from a spec with descriptions. Record one of them again in German with the Piper voice.
3. Play the videos for five docs teams. Ask whether they'd publish them, and what they'd need first.

**Continue** to an ADR for `captions` and `voice` if three of five teams would publish, cue timing holds on the browser
engine, and fewer than one step in five needs a hand-written line. **Fall back** to captions only, with no voice, if
teams reject the synthetic voice but want the rebuilt, captioned video. **Park** the bet if neither lands.

## Decisions needed

1. Put `synthesize()` in `@hawkeyexl/inference`, beside the local LLM provider, rather than in Doc Detective?
2. Kokoro for English and Piper for other languages, on `sherpa-onnx` 2.x?
3. espeak-ng, GPL-3.0, installed on demand as the phonemizer for every language, pending a license check?
4. Lines from `description` first, then prose, or prose first?
5. Which five docs teams hear the samples, and which of them need German?
