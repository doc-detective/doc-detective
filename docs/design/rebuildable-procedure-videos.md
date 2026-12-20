# Design: Captions and voiceover on `record`

Status: **proposed** (2026-12-19). Planning for the Phase 5 bet in
[v5-rollout.md](v5-rollout.md#phase-5-bets), tracked in
[#964](https://github.com/doc-detective/doc-detective/issues/964) ("rebuildable video: captions from prose plus step
timestamps"). This design extends the existing `record` step instead of adding a video system beside it. Nothing here
ships yet. Numbers marked **measured** come from a throwaway spike on a Windows 11 x64 laptop, CPU only, Node 26.
It used the ffmpeg that Doc Detective already installs. The spike patched a local build and recorded real procedures against the
local test server (see [Spike results](#spike-results)). Everything else was read on `main` at `af1e7eae0` or in
upstream docs.

## Summary

- **Yes, `record` extends cleanly, and it works end to end (measured).** Two opt-in fields cover it: `record.captions`
  writes a caption track, and `record.voiceover` generates a voiceover. A patched local build recorded two procedures on the
  browser engine. Each produced one mp4 with H.264 video, AAC narration, and a caption track, plus a `.vtt` sidecar,
  and both PASSed.
- **Captions need no new markup (measured).** Step detection already records each detected step's character range in
  the source. The sentence around that range, with markdown stripped, is the caption. A `caption` field on a step
  overrides it.
- **Voice fixes the biggest risk in the earlier plan, pacing.** The runner synthesizes a step's line before running it,
  so it knows how long the line is. It then holds the frame until the line finishes. The video moves at speaking pace
  without anyone hand-tuning `wait` steps.
- **The voice is Kokoro, with its `af_heart` voice, on `sherpa-onnx` 2.x (measured).** Kokoro's voices are fixed, so
  every line sounds like the same speaker. Pocket TTS, recommended earlier, copies a reference recording, and in the
  spike it sounded like a different person on every line.
- **No GPL code (measured).** Kokoro needs text turned into phonemes first, and the usual tool for that, espeak-ng, is
  GPL. Instead, pronunciations come from Misaki's Apache-2.0 dictionaries, Kokoro's own, with an Apache-2.0 model for
  words they miss. The dictionaries covered 93.3% of the words in this repository's docs.
- **Pronunciations are extendable.** Every engine guesses at product names such as `kubectl`. A pronunciation table
  fixes them: a built-in list of common tech terms, extended by teams in config or in a shared file. A run reports the
  words it had to guess, so the table grows from evidence.
- **English comes first.** The first release narrates English only. Other languages wait until a team needs them.
- **The voice belongs in [`@hawkeyexl/inference`](https://github.com/hawkeyexl/inference), not Doc Detective.** That
  library already installs native runtimes and downloads model weights on demand for its local LLM provider, which the
  [semantic matching plan](https://github.com/doc-detective/doc-detective/blob/docs/semantic-assertions-plan/docs/design/semantic-assertions.md)
  adopts. Text-to-speech needs the same machinery.

## Where this plugs into `record`

| Already there | Where | What it does for this design |
|---|---|---|
| `record` and `stopRecord` spans | [ADR 00016](../../adrs/00016-recording-action-types.md) | Every step between them is in the video. The span is where narration lives |
| Post-step hook inside a span | [ADR 01075](../../adrs/01075-checkpoint-screenshots-for-recording-spans.md) | Already runs once per step for checkpoints. The speech dwell hangs off the same hook |
| `stopRecord` transcode | `transcode()` in `src/core/tests/stopRecording.ts` | One ffmpeg pass. It drops audio today with `-an`. The narration and captions are muxed in right after it |
| Rebuild only on change | [ADR 01078](../../adrs/01078-record-overwrite-abovevariation-span-promote.md) | `aboveVariation` promotes a new video only when the span changed. Narration text joins the span verdict |
| Stale detection without recording | [ADR 01079](../../adrs/01079-phantom-recording-spans-detect-stale-recordings-headless.md) | A skipped span still compares checkpoints. It can compare narration text too |
| Step text | `step.location` | Detected steps carry `line`, `startIndex`, and `endIndex` into their source file, or into `location.file` for an included file |
| Locale variants (5.2) | `context_v3.locale`, `matrix` ([ADR 01240](../../adrs/01240-matrix-on-runon-contexts.md)) | One recording per locale, so one voiceover per locale, if the voice speaks it |
| Post-run hints | [src/hints/](../../src/hints/AGENTS.md) | Surfaces the words a run had to guess, with the fix |
| JIT heavy deps | [src/runtime/AGENTS.md](../../src/runtime/AGENTS.md), `heavyDeps.ts` | ffmpeg already installs this way. The voice runtime and models don't: they install through `@hawkeyexl/inference` (see [Where the voice lives](#where-the-voice-lives-hawkeyexlinference)) |

Two findings from reading the code:

- **The browser engine already captures tab audio.** `startRecording.ts` asks `getDisplayMedia` for audio, with
  `systemAudio: "include"`. `transcode()` throws it away with `-an`, because the opus track failed to mux into mp4
  ("Too many packets buffered for output stream"). Keeping product audio is a separate, later decision. Narration
  doesn't need it, since the narration track is built separately and muxed at the end.
- **The bundled ffmpeg already has everything needed (measured).** The 2018 build from `@ffmpeg-installer` lists the
  `aac`, `libopus`, `mov_text`, `webvtt`, and `srt` encoders, and the `subtitles` filter for burned-in captions. The
  spike used it unchanged.

## Proposed shape

Both fields are opt-in on the `record` object. A recording without them behaves exactly as today.

```json
{
  "record": {
    "path": "create-project.mp4",
    "overwrite": "aboveVariation",
    "captions": true,
    "voiceover": { "voice": "michael", "speed": 1.0 }
  }
}
```

One more optional field goes on steps: `caption`, a string. Inside a recording span it sets that step's line
explicitly, overriding the sentence detected from prose. Outside a span it does nothing.

```json
{ "click": "New project", "caption": "Start a new project." }
```

`caption` is a field of its own, not `description`, so text written for test reports never ends up spoken in a video.

| Field | Forms | Default when the field is set to `true` |
|---|---|---|
| `captions` | `true`, or `{ "format": "vtt" \| "srt", "embed": true, "burn": false }` | A `.vtt` sidecar, plus an embedded track in `.mp4` (`mov_text`) and `.webm` (`webvtt`). `.gif` gets the sidecar only |
| `voiceover` | `true`, a voice (`"heart"` or `"michael"`), or `{ "voice", "speed", "quality", "pronunciations" }` | Kokoro English with the `heart` voice (Kokoro's `af_heart`). `pronunciations` is covered under [Pronunciations](#pronunciations). In a context whose `locale` isn't English, the step WARNs that the voice was skipped and still writes captions |

`voiceover` implies captions, because the spoken script and the caption text are the same lines. The field is named for the feature, beside
`captions`, which leaves `voice` free to name the speaker without a doubled `voice.voice`. The string form follows
`record.engine`, which takes `"ffmpeg"` or `{ "name": "ffmpeg", … }`. Doc Detective maps each voice to a Kokoro voice ID before calling `@hawkeyexl/inference`, so more voices,
or another engine, can join later without a breaking change.

A top-level `voiceover` in the config file, a voice or the same object, sets defaults for every `record` in the run. A
`record.voiceover` voice or object overrides it field by field. That's where a team sets its voice and its pronunciation file once.

### Where each line comes from

Each step inside the span contributes at most one line. In order of precedence:

1. The step's `caption`, when set. An author who writes a caption on the step gets that line. This covers standalone
   `*.spec.json` files and steps written in inline test markup.
2. Otherwise, for a step detected from prose, the sentence around `step.location`, with markup stripped. This is the
   default: most steps get their caption from the page with nothing written for the video.
3. Otherwise, no line. The step runs silently, at full speed.

Consecutive steps with the same line, such as two steps detected from one sentence, share one cue. The line plays once,
over both steps. Steps such as `record`, `stopRecord`, `annotate`, and `wait` never contribute a line from detection, but
an explicit `caption` on them does. `description` is never used for captions.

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
`caption` on the step, which overrides the detected sentence. Nothing is required.

### What happens during a run

1. **At `record`:** resolve the voice engine, installing it just in time. Note the clock reading when the recording
   starts. That's video time zero.
2. **Before each step in the span:** get its line. Synthesize it, or reuse the cached clip (see below). The clip's
   length is now known. The cue starts now, or when the previous line ends, whichever is later, so lines never overlap.
3. **Run the step.**
4. **After the step:** if the line is still playing, hold until it ends, plus a short gap. This is the pacing. A
   one-second step under a four-second line holds three seconds on its result, which is when a viewer needs to see it.
5. **At `stopRecord`:** lay every clip at its cue offset into one PCM buffer in Node. Write `<video>.vtt` and
   `<video>.cues.json`. Then mux the narration and captions into the transcoded video.

The narration track is built in Node, not with ffmpeg's `amix`. An early attempt used `adelay` plus `amix` in the
bundled ffmpeg and silently truncated the audio at 7.55 seconds of a 12-second clip (measured). `amix` also scales
each input's volume down by the number of inputs. Laying samples into one buffer has neither problem, and cues never
overlap, so no mixing is needed.

Synthesis must run in the async step wrapper, not in a synchronous pre-step hook, because phonemizing an unknown word
awaits a model. The spike hit this: the step loop's `beforeRun` hook isn't awaited.

A clip that's far too short or far too long for its text FAILs the step. At normal speed, speech runs about 60 to 80
ms per character. A clip under half of that means words were dropped; one over three times that means the model ran
away. Both happened during the voice evaluation (see [Alternatives tested](#alternatives-tested)), and nothing else
reported them.

### Caching and rebuilds

A clip is a pure function of its text, voice, speed, engine, model version, and the pronunciations that apply to its
words. Clips are cached under the runtime cache, keyed by a hash of those values. An unchanged rerun synthesizes
nothing. Editing one entry in the pronunciation table re-synthesizes only the lines that contain that word.

The span verdict from ADR 01078 gains one input: a hash of every line in the span. A changed line marks the span
CHANGED, so `aboveVariation` re-records. Re-recording is required, not just re-voicing. A different line has a different length, which moves every later cue
and changes how long each frame holds. A skipped span, such as a headless
run with `overwrite: "false"`, compares the stored hash in `<video>.cues.json` and WARNs `stale` through the existing
phantom path when the prose changed.

When nothing changed, video, audio, captions, and manifest all stay byte-identical, so the docs pull request has no
diff. That depends on the video itself not churning, which masks and frozen animations
([ADR 01218](../../adrs/01218-screenshot-masks.md), [01224](../../adrs/01224-full-page-screenshots-and-frozen-animations.md))
handle for screenshots. Confirm checkpoints honor them.

## The voice: Kokoro on sherpa-onnx 2.x

The voice is [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) v1.0, run through
[`sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx) 2.x, with the `af_heart` voice (US English, female).

| | Kokoro |
|---|---|
| License | Apache-2.0, model and voices |
| Voices | 54 fixed voices in one file. English: 20 US and 8 UK voices. Choosing another is one setting |
| Runtime | `sherpa-onnx-node` 2.0.4 plus its Windows x64 addon: 24 MB, Apache-2.0 |
| Model | [`kokoro-multi-lang-v1_0`](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models): 350 MB download, 384 MB unpacked, of which the model is 326 MB. An int8 bundle is a 132 MB download; its quality is untested |
| Speed (measured) | About 0.2× realtime, 24 kHz mono |
| Phonemes | Required. See [Phonemes without GPL](#phonemes-without-gpl) |

### Why Kokoro: a steady voice (measured)

The first spike used Pocket TTS with the `javert` voice. Pacing, captions, and timing all worked, but the voice
sounded like a different person on every line. Pocket copies a short reference recording each time it speaks, and it
samples freely, so each line is a fresh guess at the speaker.

To put a number on it, the spike scored every pair of 10 narration lines with a speaker-recognition model,
[WeSpeaker ResNet34](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models). A score of 1.0 means
identical speakers. For scale, two halves of one real person's recording scored 0.63 to 0.86.

| Voice | Line-to-line similarity, mean | Clip lengths |
|---|---|---|
| Pocket, `javert`, as recorded | 0.24 | Normal |
| Pocket, `javert`, temperature 0 | 0.87 | **Broken**: 8 to 31 s for 2 to 5 s lines. The model never stopped |
| Pocket, `javert`, anchored to one of its own outputs | 0.54 | Normal |
| Pocket, `alba`, anchored, temperature 0 | 0.64 | Normal |
| Kokoro `af_heart` | **0.78** | Normal |
| Kokoro `am_michael` | 0.79 | Normal |
| Kokoro `bf_emma` | 0.80 | Normal |
| Kokoro `am_fenrir` | 0.76 | Normal |

Pocket's sampling controls (`temperature` and `seed`, passed through `sherpa-onnx`'s `extra` options) work, but low
temperatures made most `javert` lines run away. The `javert` recording itself is uneven: its two halves scored 0.63
against each other, against 0.86 for `alba`. Pocket can be steadied with a cleaner reference and anchoring, and `alba`
is CC-BY-4.0, so it needs a credit line. Kokoro is steady by construction, with no tuning, and its voices need no
consent or attribution analysis.

### Phonemes without GPL

Kokoro speaks phonemes, not text. `sherpa-onnx` 2.0
[removed espeak-ng](https://github.com/k2-fsa/sherpa-onnx/pull/4055), its built-in phonemizer, because espeak-ng is
GPL-3.0. Without one, 2.x reads from a fixed word list and silently skips every other word. Measured: "Open Grafana, then
run kubectl apply" came out as "Open, then run apply". Doc Detective is AGPL-3.0 and could bundle espeak-ng, but
`@hawkeyexl/inference` is MIT. So the phonemizer is built from permissive parts, in this order:

1. **Pronunciation table.** Exact entries from the team's table and the built-in list. See [Pronunciations](#pronunciations).
2. **Misaki dictionaries.** [Misaki](https://github.com/hexgrad/misaki) is Kokoro's own phonemizer, Apache-2.0. Its US English dictionaries, `us_gold.json` (90k entries) and `us_silver.json` (93k), are 5.9 MB.
   They use Kokoro's exact phoneme set, so they're read directly, with no conversion. The Python package isn't used, only the data.
3. **Word forms.** A word that isn't listed is tried as an inflection of one that is: `-s`, `-es`, `-ies`, `-ed`, and
   `-ing`. The ending's sound follows the base word's last sound. Possessives work the same way.
4. **Identifiers and acronyms.** `camelCase` and `PascalCase` names are split and read as words, so `detectSteps` reads
   as "detect steps". All-capitals words of 2 to 5 letters are spelled out, so `HTML` reads as "H T M L".
5. **Learned fallback.** Anything left goes to
   [`g2p-mbyt5-12l-ipa-childes-espeak`](https://huggingface.co/fdemelo/g2p-mbyt5-12l-ipa-childes-espeak), Apache-2.0,
   a 47 MB ByT5 model that predicts pronunciations from spelling. Its output is mapped to Kokoro's symbols, and the
   stressed syllable is guessed, since the model doesn't mark it.

The fallback runs on [`onnxruntime-web`](https://www.npmjs.com/package/onnxruntime-web) (MIT), the WebAssembly build,
not on the native `onnxruntime-node`. On Windows, the spike found the native build can't load in the same process as `sherpa-onnx`. Each ships its own
`onnxruntime.dll`, and the second fails with "The operating system cannot run %1". The WebAssembly build has no native library to clash, and it needs one 15 MB `.wasm` file instead of the
native package's 296 MB.

Measured on all 3,324 Markdown and MDX pages in this repository's `docs/`, about 413k words with code blocks removed:

| | Result |
|---|---|
| Words resolved without the fallback | **93.3%** of word occurrences. Only exact lookups: 90.3% |
| Unique words that needed the fallback | 737 of 9,182, mostly identifiers from reference pages, such as `stdio`, `runOn`, and `onfail` |
| Fallback agreement with espeak-ng | 29 of the 60 most frequent fallback words. Neither is right for many of them: espeak-ng reads `url` as "U R L", the fallback as "earl", and both guess `kubectl` |
| Speed | Under 1 ms a line from the dictionaries. About 40 ms a fallback word, after a 0.6 s model load |
| The spike's narration | All 11 lines resolved from the dictionaries, with no fallback |

Procedure prose is mostly plain English, so the fallback is rare in narration and common in API reference pages. Where
it guesses wrong, the fix is a pronunciation entry.

## Pronunciations

Every engine guesses at words it doesn't know: product names, command names, file formats. A pronunciation table maps
written words to how they're spoken. It changes only the audio. Captions keep the text as written, so `kubectl` is
captioned "kubectl" and spoken "kube control".

### Where entries come from

Entries merge in this order, and later sources win:

1. **Built in.** A list of common tech terms ships with the voice in `@hawkeyexl/inference`: formats such as `JSON`,
   `YAML`, and `SQL`, tools such as `kubectl`, `npm`, and `GitHub`, and words such as `stdout`, `stdin`, `URL`, and `API`.
   It's shared by everything that uses the library, and it grows from what users report.
2. **The team's file.** `voice.pronunciations` in the config file, as a path to a JSON file or as an inline object. A
   file is the normal case: a team commits one `pronunciations.json` beside its docs and reviews changes to it like any
   other docs change.
3. **The recording.** `record.voiceover.pronunciations`, as a path or an object, for a term that matters to one video only.

```json
{
  "voiceover": {
    "voice": "heart",
    "pronunciations": ".doc-detective/pronunciations.json"
  }
}
```

### Entry format

Keys are words or phrases as written. A value is either a respelling, which is the easy form, or exact phonemes:

```json
{
  "kubectl": "kube control",
  "Doc Detective": "doc detective",
  "nginx": "engine x",
  "SQL": { "say": "sequel" },
  "Grafana": { "phonemes": "ɡɹəfˈɑnə" }
}
```

- **A string is a respelling.** It's phonemized through the same pipeline as everything else, so it can only use
  words the dictionaries know. "kube control" works because both words are listed. Most entries need nothing more.
- **`{ "say": "…" }`** is the same as a string. It's there so an entry can carry other fields later without changing
  form.
- **`{ "phonemes": "…" }`** is exact, in Kokoro's phoneme symbols. They're IPA with a few single-letter diphthongs:
  `A` for the vowel in "day", `I` in "my", `O` in "go", `W` in "now", and `Y` in "boy". `ˈ` marks the stressed syllable. It's for the rare word no respelling gets right.

Matching rules:

- **Case.** A key with any capital letter matches that exact case. An all-lowercase key matches any case. So `SQL` and
  `sql` can differ, and `kubectl` covers `Kubectl`.
- **Whole words only.** `npm` doesn't match inside `npmrc`. Phrase keys match whole words in order, and the longest
  phrase wins, so `Doc Detective` beats `Detective`.
- **Before everything else.** The table is checked before the dictionaries, so it can also correct a dictionary word
  that a product pronounces differently.
- **Identifiers.** A key matches a whole token, including the parts of a split identifier. An entry for `stdout`
  fixes `stdout` everywhere, and in `stdoutPath` it fixes the first part.

The schema rejects empty keys, empty values, and an object with both `say` and `phonemes`. A file that fails to parse
FAILs the `record` step, naming the file and the line, rather than narrating without it. A `phonemes` value that uses
a symbol Kokoro doesn't know FAILs the same way, before anything records.

### Growing the table from evidence

The library reports which words in each line were guessed by the fallback. Doc Detective collects them per span:

- **In `<video>.cues.json`**, each cue lists its guessed words with the phonemes used, so a reviewer can check them.
- **In a post-run hint** ([src/hints/](../../src/hints/AGENTS.md)): "3 words were guessed from spelling: kubectl,
  Grafana, onfail. To fix how they're spoken, add them to your pronunciation file." It names the file in use, or the
  config key when there isn't one, and links to the docs page on pronunciations.

Guessing never FAILs a step: most guesses are fine, and a hint that's ignored costs nothing. A team that wants a strict
gate can turn the hint into a failure later with a setting; it's deferred until someone asks.

## Other languages, later

English is the priority, and none of this blocks the first release. It records what the spike found, so adding
languages later starts from evidence.

- **Kokoro's own languages.** Kokoro v1.0 has voices for Spanish, French, Hindi, Italian, Brazilian Portuguese,
  Japanese, and Mandarin, but not German. Misaki's dictionaries cover English; for most other languages Misaki itself
  calls espeak-ng. Each language needs its own permissive phonemes before it ships.
- **The learned fallback speaks 31 languages, but not well enough alone (measured on German).** Reading whole sentences, it added sounds to word endings. About one word in eight differed from espeak-ng. One word at a time,
  most words matched. But it never marks stress, and Piper read "Speichern" as "Speien" even with phonemes identical to
  espeak-ng's. It's a fallback for odd words, not a phonemizer for a whole language.
- **Pocket TTS reads plain text in seven languages,** with no phonemizer. Its newer non-English models need a fix in
  `sherpa-onnx`'s Pocket backend first: a token before the voice, `insert_bos_before_voice`. Without it, German produced
  76 seconds of noise for a 5-second line. It also has the drift problem above.

## Alternatives tested

| Option | Result |
|---|---|
| **Pocket TTS** (Kyutai), MIT code, CC-BY-4.0 weights | Reads plain text, intelligible, 0.2× realtime. Rejected for voice drift between lines (see [Why Kokoro](#why-kokoro-a-steady-voice-measured)). The model card also bans cloning a voice without the speaker's consent, so every voice needs a consent check |
| **Kokoro or Piper with espeak-ng** (GPL-3.0, WebAssembly build, 18 MB) | Works well. With espeak-ng's phonemes, every word was spoken, and Piper's German `thorsten` voice read the German test line word for word. Not chosen, to keep GPL out of the MIT inference library |
| **Piper single-speaker voices** | Considered as a steady voice. Six English voices are public domain or CC0 (`ljspeech`, `kristin`, `norman`, `john`, `joe`, and the UK `cori`). Not tested: once Kokoro had a GPL-free phonemizer, it was the better-sounding choice, and Piper needs phonemes the same way |
| **`sherpa-onnx` without a phonemizer** | Silently skips every word not in its list. Rejected |
| **[OpenPhonemizer](https://github.com/NeuralVox/OpenPhonemizer)**, BSD-3-Clause-Clear | A permissive espeak-ng replacement, self-reported as more accurate than other G2P models. Not tested: it's a Python wrapper over DeepPhonemizer, with LGPL dependencies. Its model could replace the ByT5 fallback if exported to ONNX |
| **[Supertonic](https://huggingface.co/Supertone/supertonic)**, MIT code, OpenRAIL-M weights | Reads plain text, fixed voices, ships a Node package. Not tested: OpenRAIL-M restricts use and requires attribution, so it isn't an open-source license |
| **A cloud voice**, such as OpenAI's [`gpt-4o-mini-tts`](https://developers.openai.com/api/docs/models/gpt-4o-mini-tts) | No install, many languages, roughly $0.015 a minute by third-party estimates. Fits the inference library's existing OpenAI provider as an optional engine, for teams that accept sending text out |

Speech-to-text verification of the finished video, for example with NVIDIA Parakeet, was evaluated and is left out by
decision. The clip-length guard covers the failure that matters most, dropped words, without a 670 MB model.

## Where the voice lives: @hawkeyexl/inference

The [semantic matching plan](https://github.com/doc-detective/doc-detective/blob/docs/semantic-assertions-plan/docs/design/semantic-assertions.md)
adopts [`@hawkeyexl/inference`](https://github.com/hawkeyexl/inference), the shared inference library manni already
uses. Its local LLM provider already solves the hard parts of shipping a local model:

- It installs an optional native package on first use, into a directory the library owns, never the user's
  `node_modules`. A lock keeps parallel runs from colliding.
- It obeys `INFERENCE_NO_AUTO_INSTALL`, so a machine can refuse the install.
- It downloads weights into its own models directory, treats an interrupted download as missing, and can clean up.
- It can run the model in a separate host process.

Text-to-speech needs each of these, with the same failure modes. Doc Detective's `heavyDeps.ts` installs packages such
as ffmpeg and Appium, but has no model download, partial-download handling, or cleanup. So the voice goes in the
library, and Doc Detective calls it. Every part of the voice path is MIT or Apache-2.0, so it fits the library's MIT
license.

| `@hawkeyexl/inference` owns | Doc Detective owns |
|---|---|
| `synthesize({ text, language, engine, voice, speed, pronunciations })`, returning samples, a sample rate, and the words it guessed | Choosing each step's line from `caption` or prose |
| Installing `sherpa-onnx-node` and `onnxruntime-web` on demand, as optional packages | Cue timing, and holding the frame until a line ends |
| The Kokoro model and voices, the Misaki dictionaries, and the fallback model, with download and cleanup | Caching clips per span, and the span verdict |
| The phonemizer, and the built-in pronunciation list | Loading and merging the team's pronunciation file and `record` entries, and validating them with the config |
| Failing a clip that's too short or too long for its text | Building the narration track, captions, `cues.json`, and the ffmpeg mux |
| Later: other languages | The guessed-words hint, and mapping a context's `locale` to `language` |

What it costs:

- **A refactor in the library first.** The installer is written for one package, `node-llama-cpp`, in
  `llama-install.ts`. It becomes a general installer for optional packages before a second one uses it.
- **A wider remit.** The library describes itself as an LLM layer. Speech is a different kind of output. The library's cache, cost
  accounting, and judge don't apply to it, so it's a separate module inside the library.
- **A dependency.** Voiceover waits on Doc Detective adopting the library, through semantic matching or for this alone.

## Output and embedding

| Output | With `captions` | With `voiceover` |
|---|---|---|
| `.mp4` | `mov_text` track plus `.vtt` sidecar | AAC narration |
| `.webm` | `webvtt` track plus `.vtt` sidecar | Opus narration |
| `.gif` | `.vtt` sidecar only | Not supported: GIF has no audio. The step WARNs that the voice was skipped |
| Always | `<video>.cues.json`: cue times, lines, guessed words, and the narration hash | |

The sidecar is what docs sites play, through the HTML `<track>` element. Browsers don't display an mp4's embedded
`mov_text` track; the spike's review copies needed captions burned in to show them. The embedded track is for
downloads and for video platforms:

```html
<video controls preload="metadata" src="/videos/create-project.mp4">
  <track kind="captions" srclang="en" label="English" src="/videos/create-project.vtt" default>
</video>
```

`captions.burn: true` renders the captions into the frames with ffmpeg's `subtitles` filter, for places that drop
tracks. It's off by default.

Videos stay where docs live, as committed files, the same as screenshots. The spike's narrated videos were 0.5 to 3 MB
for 18 to 37 seconds. The docs recommend Git LFS. Upload to a video platform belongs in Online, later.

## Cost and CI impact

- **First run:** `captions` alone downloads nothing. `voiceover` downloads the 24 MB runtime and the 350 MB Kokoro bundle,
  or 132 MB for int8. It also downloads 6 MB of dictionaries, a 47 MB fallback model, and the 15 MB WebAssembly runtime.
  CI should cache the inference library's install and models directories between runs, as it should cache
  `~/.doc-detective` for browsers today.
- **Per run, nothing changed:** clips come from cache, so synthesis costs nothing. Recording and transcode still run,
  because `aboveVariation` always records, then decides.
- **Per run, lines changed:** synthesis at about 0.2× the speech length.
- **Wall clock:** a narrated video takes as long as its narration. A 20-step procedure with 3-second lines takes at
  least a minute to run. That's the point, but teams should keep narrated specs off the fast pull-request gate.
- **Concurrency:** unchanged. The `browser` engine on headless Chrome isn't serialized. The `ffmpeg` engine is, per
  [ADR 01001](../../adrs/01001-resource-aware-concurrency-scheduler.md). Synthesis is CPU-bound and runs in-process, so
  several narrated contexts at once will compete for CPU.

## Spike results

A patched local build narrated two procedures against the local test server, on headed Chrome with the browser engine
(measured). The spike code is throwaway: gated by an environment variable, with no schema for `voice`, on a local
branch.

| Procedure | Lines from | Steps | Lines spoken | Video | Result |
|---|---|---|---|---|---|
| Tour of the sample page, in Markdown | Detected prose | 11 | 6 | 37 s | PASS |
| Type and echo, in a spec | `caption` on each step | 5 | 4 | 18 s | PASS |

What the review found:

- **Pacing, captions, and cue timing worked.** Lines start as their step starts and never overlap, and the captions
  line up with the picture on the browser engine. The make-or-break question about cue timing is answered for these two
  videos.
- **The voice was the problem, and it's fixed.** Pocket's voice drifted between lines. Kokoro's doesn't (see
  [Why Kokoro](#why-kokoro-a-steady-voice-measured)). The final pair used Kokoro `af_heart` with the GPL-free
  phonemizer.
- **Long actions leave silence.** Typing 24 characters left a 6-second gap between lines. That's honest pacing, not a
  bug, but it argues for keeping typed text short in narrated procedures.
- **Prose reads well enough.** One detected line of six read awkwardly: "Click Type here: to focus the text box…",
  because the button label ends in a colon. That's at the doc's bar of one step in five needing a `caption`.
- **Detection trips authors up.** "Go to the [link]" is detected as `checkLink`, not `goTo`, so the procedure never
  navigated until the link text moved: "Go to [the link]". That's step detection, not narration, but narrated docs will
  hit it.
- **A pre-existing quirk:** one browser-engine video came out with non-square pixels (1802:1671), so some players
  stretch it. It comes from the recorder's existing resizing, not from narration, and is worth its own issue.

## Make-or-break

1. **Is the voice good enough to publish?** The steadiness problem is solved. Whether Kokoro `af_heart` sounds good
   enough for a product's docs is judged by people, from the spike's videos.
2. **Pronunciation of product names.** Every team's docs have words no dictionary knows. The pronunciation table and
   the guessed-words hint are the answer; the risk is that teams find the table tedious. The built-in list carries most
   of the common terms.
3. **Prose as a script.** Most lines come from prose, so they read well only when the docs are written in short
   imperative sentences. The spike's tour met the bar, with one awkward line in six. Real product docs need the same
   check.
4. **The library work.** Voiceover can't ship until `@hawkeyexl/inference` has a general installer and a speech
   module. That's the longest pole.

## Next step

The spike answered its questions, and the build is in review:

- [hawkeyexl/inference#18](https://github.com/hawkeyexl/inference/pull/18): `synthesize()`, the phonemizer, the
  built-in pronunciation list, and the generalized installer. ADR 01021 in that repository.
- [doc-detective#1292](https://github.com/doc-detective/doc-detective/pull/1292): the schema, line selection, pacing,
  the mux, `cues.json`, the guessed-words hint, fixtures, and the user guide. ADR 01311.

The int8 model was compared with the full one on the same 10 lines (measured). It's a third the download and about as
steady, with line-to-line similarity of 0.76 against 0.79. But it synthesized about three times slower on CPU: 0.69×
realtime against 0.21×. `full` stays the default.

## Decisions

Decided on 2026-12-18:

1. `synthesize()` goes in `@hawkeyexl/inference`, beside the local LLM provider, not in Doc Detective.
2. English only for the first release. Other languages wait until someone asks.
3. Captions are detected from the prose by default. A `caption` field on the step wins over the detected sentence.
   `description` isn't used for captions.

Decided on 2026-12-19, after the spike:

4. The voice is Kokoro on `sherpa-onnx` 2.x, with `af_heart` as the default. This replaces Pocket TTS and its `javert`
   voice, which drifted between lines.
5. No GPL code in the voice path. Phonemes come from Misaki's Apache-2.0 dictionaries, with the Apache-2.0 ByT5 model
   on `onnxruntime-web` as the fallback for unknown words. espeak-ng isn't used.
6. Pronunciations are extendable: a built-in list in the library, a team file through `voice.pronunciations` in
   config, and per-recording entries on `record.voiceover.pronunciations`, with later sources winning. Runs report the
   words they guessed.
