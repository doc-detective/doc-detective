# Design: Captions and voiceover on `record`

Status: **proposed** (2026-12-18). Planning for the Phase 5 bet in
[v5-rollout.md](v5-rollout.md#phase-5-bets), tracked in
[#964](https://github.com/doc-detective/doc-detective/issues/964) ("rebuildable video: captions from prose plus step
timestamps"). This design extends the existing `record` step instead of adding a video system beside it. Nothing here
is built. Numbers marked **measured** come from a throwaway spike on a Windows 11 x64 laptop, CPU only, Node 26, using
the ffmpeg that Doc Detective already installs. Everything else was read on `main` at `af1e7eae0` or in upstream docs.

## Summary

- **Yes, `record` extends cleanly.** Three opt-in fields on the `record` step cover it: `captions` writes a caption
  track, `voice` generates a voiceover, and `caption` overrides individual lines. Each reuses machinery that's already there: the recording span, the post-step
  hook, and the `stopRecord` transcode. The voice itself comes from `@hawkeyexl/inference`.
- **Captions need no new markup (measured).** Step detection already records each detected step's character range in
  the source. The sentence around that range, with markdown stripped, is the caption. A plain numbered procedure
  produced clean captions such as "Go to the dashboard." and "Click New project." with nothing added to the page.
- **Voice fixes the biggest risk in the earlier plan, pacing.** When the runner synthesizes a step's line before
  running it, it knows how long the line is. It then holds the frame until the line finishes. The video moves at
  speaking pace without anyone hand-tuning `wait` steps.
- **The pipeline works end to end today, outside the product (measured).** Synthesis ran faster than realtime on CPU.
  The bundled 2018 ffmpeg muxed H.264 video, AAC narration, and a `mov_text` caption track into one mp4.
- **English comes first.** The first release narrates English only. Other languages wait until a team needs them.
- **Recommended voice: Kyutai's Pocket TTS on `sherpa-onnx` 2.x (measured).** It reads plain text, so it needs no
  phonemizer and nothing in the chain is GPL. In English it ran at 0.2× realtime from a 98 MB model and spoke every
  word, product names included. It works on `sherpa-onnx` 2.0.4 today, with no changes upstream.
- **Other languages are a known path, not a blocker (measured).** Pocket TTS also speaks French, German, Italian,
  Portuguese, Spanish, and Dutch, but those models need a small fix to `sherpa-onnx`'s Pocket backend first. Kokoro
  and Piper were also tested; neither is a fallback.
- **The voice belongs in [`@hawkeyexl/inference`](https://github.com/hawkeyexl/inference), not Doc Detective.** That
  library already installs a native runtime and downloads model weights on demand for its local LLM provider, which the
  [semantic matching plan](https://github.com/doc-detective/doc-detective/blob/docs/semantic-assertions-plan/docs/design/semantic-assertions.md)
  adopts. Text-to-speech needs the same machinery.
- **What could still break it:** voice quality that isn't good enough to publish, rights to a reference voice, how product
  names are pronounced, and cue timing on the browser engine.

## Where this plugs into `record`

| Already there | Where | What it does for this design |
|---|---|---|
| `record` and `stopRecord` spans | [ADR 00016](../../adrs/00016-recording-action-types.md) | Every step between them is in the video. The span is where narration lives |
| Post-step hook inside a span | [ADR 01075](../../adrs/01075-checkpoint-screenshots-for-recording-spans.md) | Already runs once per step for checkpoints. Cue timing and the speech dwell hang off the same hook |
| `stopRecord` transcode | `transcode()` in `src/core/tests/stopRecording.ts` | One ffmpeg pass. It drops audio today with `-an`. It gains a narration input and a caption input |
| Rebuild only on change | [ADR 01078](../../adrs/01078-record-overwrite-abovevariation-span-promote.md) | `aboveVariation` promotes a new video only when the span changed. Narration text joins the span verdict |
| Stale detection without recording | [ADR 01079](../../adrs/01079-phantom-recording-spans-detect-stale-recordings-headless.md) | A skipped span still compares checkpoints. It can compare narration text too |
| Step text | `step.location` | Detected steps carry `line`, `startIndex`, and `endIndex` into their source file |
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

All three fields are opt-in on the `record` object. A recording without them behaves exactly as today. No other step
gains a field.

```json
{
  "record": {
    "path": "create-project.mp4",
    "overwrite": "aboveVariation",
    "captions": true,
    "voice": { "engine": "pocket", "voice": "javert", "speed": 1.0 },
    "caption": ["Open the dashboard.", null, "Name the project and save it."]
  }
}
```

| Field | Forms | Default when the field is set to `true` |
|---|---|---|
| `caption` | An array with one entry per line in the recording, in order. Each entry is a string, or `null` to keep the line detected from prose | No default: when omitted, every line comes from prose |
| `captions` | `true`, or `{ "format": "vtt" \| "srt", "embed": true, "burn": false }` | A `.vtt` sidecar, plus an embedded track in `.mp4` (`mov_text`) and `.webm` (`webvtt`). `.gif` gets the sidecar only |
| `voice` | `true`, or `{ "engine": "pocket", "voice", "speed" }` | Pocket TTS English with the bundled `javert` voice. `voice` also takes a path to the user's own reference recording. In a context whose `locale` isn't English, the step WARNs that the voice was skipped and still writes captions |

`voice` implies captions, because the spoken script and the caption text are the same lines. `engine` is an enum with
one value at first. A cloud voice fits the inference library's existing providers, so it can join later without a
breaking change. The values mirror what
`@hawkeyexl/inference` accepts, so Doc Detective passes them through.

### Where each line comes from

Lines are detected first, then the `record` step's `caption` array overrides them.

1. **Detect.** For each step in the span detected from prose, the line is the sentence around `step.location`, with
   markup stripped. Consecutive steps with the same sentence, such as two steps detected from one sentence, share one
   line: it plays once, over both steps. Steps not detected from prose, and `record`, `stopRecord`, `annotate`, and
   `wait`, contribute no detected line. `description` is never used for captions, so text written for test reports never
   ends up spoken in a video.
2. **Override.** Entry N of `caption` replaces the Nth line. `null` keeps the detected line. A string at a position past
   the detected lines adds a line over the next step that has none, which is how a standalone `*.spec.json` file, with
   no prose to detect from, gets captions.
3. **Check.** If `caption` has more entries than the span has steps to put them on, the `record` step FAILs and names
   the counts. Positions shift when the prose gains or loses a step, so a mismatch fails loudly instead of putting a
   line over the wrong step.

Steps with no line run silently, at full speed. Keeping every explicit line on the `record` step puts a recording's
whole script in one place, next to its `captions` and `voice` settings. The cost is matching by position, which the
check covers.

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
sentence they came from, so they never add a line of their own. Authors who want different wording for the video set
that line's entry in the `record` step's `caption` array. Nothing is required.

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

A clip that's far too short or far too long for its text FAILs the step. At normal speed, speech runs about 60 to 80
ms per character. A clip under half of that means words were dropped; one over three times that means the model ran
away. This is the cheap guard against the silent failure described under
[Alternatives tested](#alternatives-tested), where `sherpa-onnx` 2.x, given a Kokoro model text instead of phonemes, skipped
every German word and returned 1.3 seconds of audio for a 90-character line. A clip that's far too long, such as the
76 seconds of noise from the mismatched German Pocket bundle, FAILs the same way.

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

## The voice: Pocket TTS on sherpa-onnx 2.x

The recommended voice is Kyutai's [Pocket TTS](https://github.com/kyutai-labs/pocket-tts), run through
[`sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx) 2.x. It reads plain text, so it needs no phonemizer, and
nothing in the chain is GPL.

| | Pocket TTS |
|---|---|
| Languages | English, French, German, Italian, Portuguese, Spanish, Dutch |
| License | Code MIT. Weights [CC-BY-4.0](https://huggingface.co/kyutai/pocket-tts), so the videos' credits need attribution. The official weights download on Hugging Face asks users to accept terms first |
| Runtime | `sherpa-onnx-node` 2.0.4 plus its Windows x64 addon: 24 MB, Apache-2.0. `sherpa-onnx` has a Pocket backend built in |
| Voice | Cloned from a short reference recording. See [The default voice and its license](#the-default-voice-and-its-license) |

### English (measured)

On `sherpa-onnx` 2.0.4, using the int8 [`sherpa-onnx-pocket-tts-int8-2026-01-26`](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models)
bundle and its `bria.wav` sample voice, which isn't licensed to ship (see below):

| | Result |
|---|---|
| Model | 98 MB download, about 200 MB unpacked |
| Load | 0.5 s |
| Speed | 0.74 s for 3.76 s of speech: about 0.2× realtime, 24 kHz mono float |
| "Open Grafana, then run kubectl apply in the Doc Detective terminal." | Transcribed as "Open Grafana, then run Quebec del apply in the dock detective terminal." Every word spoken, including the product names. "kubectl" is guessed, as it is with every engine tested |

Each clip was transcribed once with an off-the-shelf speech-to-text model, as a rough way to score how intelligible it
was.

### The default voice and its license

Pocket TTS has no built-in voice when run on `sherpa-onnx`: every call passes a reference recording, and the model
copies that voice. So Doc Detective, or the inference library, ships one recording as the default. Two sets of terms
apply to it.

**The model's terms.** The weights are CC-BY-4.0, which allows commercial use and redistribution with attribution.
Kyutai's [model card](https://huggingface.co/kyutai/pocket-tts) adds a prohibited-use clause, which the official
download asks users to accept. It bans, among other things, "voice impersonation or cloning without explicit and
lawful consent" and presenting generated audio as genuine recordings of real people. A default voice therefore needs
the speaker's consent to be cloned, not only a permissive license on the recording.

**The recording's license.** Kyutai publishes its voices in [`kyutai/tts-voices`](https://huggingface.co/kyutai/tts-voices),
licensed per source. Pocket's own catalog of English voices draws from these:

| Source | License | Consent to be cloned | Pocket voices | Usable as the default |
|---|---|---|---|---|
| `voice-donations/` | CC0 | Yes: volunteers donated their voices for TTS through Kyutai's Unmute project | `javert`, `marius` | **Yes** |
| `alba-mackenna/` | CC-BY-4.0 | Yes: a voice actor's recordings, released for this use | `alba`, Pocket's own default | Yes, with attribution |
| `voice-zero/` | CC0 | Not explicit: readings from LibriVox, a public-domain audiobook project | `bill_boerst`, `caro_davy`, `peter_yearsley`, `stuart_bell` | Not as a default: no explicit consent to cloning |
| `vctk/` | CC-BY-4.0 | Not explicit: a speech research dataset | `anna`, `azelma`, `charles`, and others | Not as a default, for the same reason |
| `expresso/`, `ears/` | CC-BY-NC-4.0 | — | `cosette`, `jean` | **No**: non-commercial only |

The `bria.wav` voice used in the English measurement above comes from the `sherpa-onnx` bundle's test files, which
copy audio from Kyutai's `delayed-streams-modeling` repository. That repository licenses its code, but states no
license for the audio, so it isn't shipped.

**Recommendation: `javert` (`voice-donations/Butter.wav`) as the default.** It's CC0 with explicit consent, so no
attribution is owed for the voice and the prohibited-use clause is met. The 10-second recording is 480 KB, so it can
ship inside the package or download with the model. The CC-BY-4.0 attribution for the weights still applies; one line
in the docs and in `<video>.cues.json` covers it. `marius`, from the same CC0 set, is the alternative.

The same English test procedure, "Go to the dashboard. Click New project. Type Spring launch in the name field, then
click Save.", with each consented voice (measured):

| Voice | Speech | Generation | Transcribed as |
|---|---|---|---|
| `javert` (CC0) | 6.56 s | 0.35× realtime | "Go to the dashboard, click new project. Type Spring Launch in the name field, then click save." |
| `marius` (CC0) | 4.13 s | 0.26× realtime | "Go to the dashboard. Click new project. **Ty** spring launch in the name field then click save." |
| `alba` (CC-BY-4.0) | 4.16 s | 0.19× realtime | "**Literally** the dashboard. Click new project. Type spring launch in the name field, then click save." |

`javert` had the cleanest transcript and the slowest, most deliberate delivery. Users can pass their own recording as
`voice`, and they're responsible for its rights and consent, as the model card requires.

### Other languages, later (measured)

English is the priority, and nothing in this section blocks the first release. It records what the spike found so
adding languages later starts from evidence. German was the test case.

Kyutai's multi-language models came after `sherpa-onnx` added its Pocket backend. They're exported to ONNX by the same
[tool](https://huggingface.co/KevinAHM/pocket-tts-onnx) as the English bundle `sherpa-onnx` ships, with the same model
files. But the newer bundles expect a token inserted before the voice (`insert_bos_before_voice` in their
`bundle.json`), and `sherpa-onnx` 2.0.4 doesn't insert it. Converting the German int8 bundle (about 146 MB) into
`sherpa-onnx`'s layout and running it produced 76 seconds of noise for a 5-second line.

Two ways to close the gap:

- **Add the token to `sherpa-onnx`'s Pocket backend upstream.** It's Apache-2.0 and actively maintained, and the fix
  helps every language Kyutai ships.
- **Port the export's reference generation loop to `onnxruntime-node` inside `@hawkeyexl/inference`.** That avoids
  waiting on upstream, but adds `onnxruntime-node`, which installs at 296 MB because it ships every platform's binaries.

German quality itself is unheard. The export's own Python reference code is the way to hear it before either fix. The
spike's one attempt failed on an import path, not on the model.

### Alternatives tested

**Kokoro and Piper, with espeak-ng phonemes.** [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX)
(Apache-2.0) and [Piper](https://github.com/rhasspy/piper) voices both need text turned into phonemes first.
`sherpa-onnx` 2.0 [removed espeak-ng](https://github.com/k2-fsa/sherpa-onnx/pull/4055), its built-in phonemizer,
because espeak-ng is GPL. Without a phonemizer, 2.x reads from a fixed word list and silently skips anything else
(measured):

| Input | Result |
|---|---|
| German text, word list only | Every word skipped. 1.3 s of near silence, warnings on stderr only, no error |
| German text, Piper voice | Refused: no word list and no phonemizer |
| "Open Grafana, then run kubectl apply in the Doc Detective terminal.", English word list | "Open, then run apply in the Doc Detective terminal." |

With phonemes from [`espeak-ng`](https://www.npmjs.com/package/espeak-ng) compiled to WebAssembly (18 MB, about 60 ms a
line), every word was spoken. The Piper `de_DE-thorsten-medium` voice (67 MB) read the German test line word for word at
0.04× realtime. Kokoro has no German voices; its English `af_heart` voice read the line clearly but with an accent,
heard as "Klicken Sie auf **Norris** Projekt". The Kokoro multi-language model is a 350 MB download.

Neither is a fallback. Kokoro is ruled out by decision. Piper's voices are per-language, and getting non-English
Pocket models onto Node is the planned route for other languages. Both also carry the phonemizer's license: every full
espeak-ng build for Node, including `espeak-ng` and `@echogarden/espeak-ng-emscripten` on npm, is GPL-3.0, while
`@hawkeyexl/inference` is MIT. The English-only [`phonemizer`](https://www.npmjs.com/package/phonemizer) package that
[`kokoro-js`](https://www.npmjs.com/package/kokoro-js) uses can't phonemize German, and `kokoro-js` itself installs
411 MB.

**A neural phonemizer in place of espeak-ng.**
[`fdemelo/g2p-mbyt5-12l-ipa-childes-espeak`](https://huggingface.co/fdemelo/g2p-mbyt5-12l-ipa-childes-espeak) is
Apache-2.0, a 48 MB [ONNX export](https://huggingface.co/OpenVoiceOS-Model-Exports/g2p-mbyt5-12l-ipa-childes-espeak-onnx),
and covers 31 languages. It was trained to copy espeak-ng's output, so at best it matches espeak-ng. It ran in Node on
`onnxruntime-node` with a 30-line runner (measured):

- **Whole sentences:** it adds sounds to word endings. "Speichern" gained "ts" and "menu" became "menna". About one word
  in eight differed from espeak-ng across 12 typical docs sentences.
- **One word at a time, cached:** most words then matched espeak-ng exactly, including Speichern, Installation, Grafana,
  and kubectl. "apply" and "E-Mail" stayed wrong. About 260 ms a clip.
- **No stress marks.** It never marks the stressed syllable. Piper read "Speichern" as "Speien" even with phonemes
  identical to espeak-ng's. Stressing each word's first vowel didn't fix German and broke English ("Restart" heard as
  "restored").
- **Install:** `onnxruntime-node`, 296 MB.

It removes the GPL, not the quality gap. Pocket TTS doesn't need a phonemizer, so this isn't needed.

**Not tested.** [Supertonic 3](https://huggingface.co/Supertone/supertonic) reads text directly in 31 languages, but
its weights are under OpenRAIL-M, which restricts use, for example requiring disclosure of machine-generated content.
A cloud voice such as OpenAI's [`gpt-4o-mini-tts`](https://developers.openai.com/api/docs/models/gpt-4o-mini-tts) needs
no install and speaks German, at roughly $0.015 a minute by third-party estimates. It fits the inference library's
existing OpenAI provider as an optional engine, for teams that accept sending text out.

### Other limits

- **Pronunciation.** Every engine guesses unknown words from their spelling. A per-step `say` override, for text spoken
  differently from the caption, is the likely fix. It's deferred until the spike on real docs shows how often it's
  needed.
- **A synthetic voice is still a synthetic voice.** Whether it's good enough to publish is judged from real samples,
  not from the code.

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
| A `synthesize({ text, language, engine, voice, speed })` call that returns samples and a sample rate | Choosing each line from prose and the `record` step's `caption` array |
| Installing `sherpa-onnx-node` on demand, as an optional package | Cue timing, and holding the frame until a line ends |
| The voice catalog: a Pocket TTS model per language and a default reference voice, with model download and cleanup | Caching clips per span and the span verdict |
| Later: the non-English Pocket models, once the upstream fix or a port lands | Building the narration track, captions, and the ffmpeg transcode |
| Failing a clip that's too short or too long for its text | Mapping a context's `locale` to `language` |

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

- **First run:** `captions` alone downloads nothing. `voice` downloads the 24 MB runtime and about 100 to 150 MB of
  Pocket TTS model per language used. CI should cache the inference library's install and models directories between
  runs, as it should cache `~/.doc-detective` for browsers today.
- **Per run, nothing changed:** clips come from cache, so synthesis costs nothing. Recording and transcode still run,
  because `aboveVariation` always records, then decides.
- **Per run, lines changed:** synthesis at about 0.2× the speech length for Pocket TTS, overlapping with the step's own
  run time when synthesis moves ahead of the step.
- **Wall clock:** a narrated video takes as long as its narration. A 20-step procedure with 3-second lines takes at
  least a minute to run. That's the point, but teams should keep narrated specs off the fast pull-request gate.
- **Concurrency:** unchanged. The `browser` engine on headless Chrome isn't serialized. The `ffmpeg` engine is, per
  [ADR 01001](../../adrs/01001-resource-aware-concurrency-scheduler.md). Synthesis is CPU-bound and runs in-process, so
  several narrated contexts at once will compete for CPU.

## Make-or-break

1. **Is the voice good enough to publish?** If the English samples from the next step don't pass, `voice` is the wrong
   feature, and captions alone become the bet.
2. **Attribution and consent.** The default voice, `javert`, is CC0 with explicit consent, so it's settled. The
   remaining obligations are Kyutai's prohibited-use terms, which Doc Detective's docs should pass on to users who
   bring their own voice. The CC-BY-4.0 weights need attribution wherever the
   videos appear.
3. **Cue timing on the browser engine.** The spike measured cues against a synthetic video. In a real recording, video
   time zero comes from the engine's first frame. [ADR 01197](../../adrs/01197-size-a-browser-recording-by-its-steady-frames.md)
   found unreliable frames at the start of browser-engine recordings. Cue accuracy against the picture needs its own
   test.
4. **Prose as a script.** Most lines come from prose, so they read well only when the docs are written in short
   imperative sentences. A paragraph that wraps three steps and a warning makes one long cue over a fast step. The
   spike on real pages counts how many lines need an explicit `caption` entry to read well aloud.

## Smallest next step

The pipeline pieces are proven, including captions from plain prose and an English Pocket TTS voice. The open
questions are about real pages:

1. Patch a local build so a recording span synthesizes each step's line, holds for it, and muxes the track and captions
   at `stopRecord`. Throwaway code, no schema, no ADR. Call `sherpa-onnx` 2.x directly; the move into
   `@hawkeyexl/inference` follows the go decision.
2. Record two English procedures from this repository's docs against the local test server, one detected from prose
   and one from a spec with a `caption` array on its `record` step.
3. Review the two videos for voice quality, pacing, and how the captions line up with the picture.

**Continue** to an ADR for `captions` and `voice` if the voice is good enough to publish, cue timing holds on the
browser engine, and fewer than one line in five needs an explicit `caption` entry to read well aloud. **Fall back** to captions only, with no
voice, if the voice isn't good enough. **Park** the bet if neither holds.

## Decisions

Decided on 2026-12-18:

1. `synthesize()` goes in `@hawkeyexl/inference`, beside the local LLM provider, not in Doc Detective.
2. The voice is Pocket TTS on `sherpa-onnx` 2.x, English only. Other languages wait until someone asks. Kokoro isn't a
   fallback.
3. The default voice is `javert`, CC0 with the speaker's consent (see
   [The default voice and its license](#the-default-voice-and-its-license)).
4. Captions are detected from the prose by default. A `caption` array on the `record` step wins over the detected lines.
   `description` isn't used for captions.
