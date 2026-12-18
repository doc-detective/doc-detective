# Design: Rebuildable procedure videos

Status: **proposed** (2026-12-18). Planning for the Phase 5 bet in
[v5-rollout.md](v5-rollout.md#phase-5-bets), tracked in
[#964](https://github.com/doc-detective/doc-detective/issues/964). Its first step, from that plan, is "captions from
prose plus step timestamps," and it depends on 5.2 (screenshot variants and reuse). Nothing here is built. Claims about
today's behavior come from the ADRs and schemas named inline, read on `main` at `af1e7eae0`, not from a run.

## Summary

- **The bet is narrower than it looks.** Doc Detective already records procedures, re-records them only when the UI
  changes, detects stale videos on headless CI, draws annotations into them, and has the per-locale contexts 5.2 asked
  for. What's missing is the layer that turns a recording into something a reader watches: captions, cue timing,
  pacing, and an embed story.
- **The make-or-break risk is watchability, not captions.** A runner clicks in milliseconds and types faster than a
  human can read. A video of that, captioned or not, isn't one a docs team will publish. If pacing needs hand-tuned
  `wait` steps on every procedure, the bet fails, because hand-tuning is the maintenance cost the bet exists to remove.
- **The second risk is demand for silent video.** Doc Detective recordings have no audio. A captioned, silent
  screencast competes with a narrated, edited one. Whether docs teams accept that trade is unknown, and no code
  answers it.
- **Recommendation:** run a throwaway spike before any ADR. Record two real procedures, generate WebVTT captions
  from their prose with a script outside the product, measure timing drift, and put the result in front of five docs
  teams. Build only if both the drift and the reaction clear the bars in [Smallest first step](#smallest-first-step).

## What's already in place

| Capability | Where | What it gives this bet |
|---|---|---|
| `record` and `stopRecord` | [ADR 00016](../../adrs/00016-recording-action-types.md), [00018](../../adrs/00018-recording-formats-gif-webm-mp4.md) | `.mp4`, `.webm`, and `.gif`, video only, no audio |
| Headless Chrome recording | [ADR 01176](../../adrs/01176-record-headless-chrome-by-tab-capture-and-use-chrome-by-default.md) | The `browser` engine records a tab with no display, so CI can record without Xvfb |
| Rebuild only on change | [ADR 01078](../../adrs/01078-record-overwrite-abovevariation-span-promote.md) | `overwrite: "aboveVariation"` re-records, compares per-step checkpoints, and promotes the new video only when the span changed. Unchanged runs leave the file byte-identical |
| Drift checkpoints | [ADR 01075](../../adrs/01075-checkpoint-screenshots-for-recording-spans.md) | Lossless per-step PNG baselines beside the video in `<video>.checkpoints/` |
| Stale detection without recording | [ADR 01079 (phantom spans)](../../adrs/01079-phantom-recording-spans-detect-stale-recordings-headless.md) | A skipped recording still compares checkpoints and WARNs `stale`, with a `refreshStaleRecording` hint |
| Structural guards | [ADR 01080](../../adrs/01080-structural-recording-assertions-via-ffmpeg-probes.md) | `verify` fails a black, truncated, or wrong-size video |
| File metadata | [ADR 01074](../../adrs/01074-stoprecord-reports-recording-metadata-outputs.md) | `stopRecord` outputs `recordingPath`, `duration`, `width`, `height`, `fps`, `format` |
| On-screen narration | [ADR 01079 (annotations)](../../adrs/01079-persistent-annotations-for-recordings.md) | `annotate` draws callouts, badges, and blurs that stay up across steps and appear in the video |
| Step timing | [ADR 01083](../../adrs/01083-record-durationms-on-report-nodes.md) | Every step report has `durationMs`, the final attempt's wall clock |
| Step source location | `step_v3.location` | `line`, `startIndex`, `endIndex`, and `file` for an included file. Markdown detection also keeps the paragraph text before each node |
| Variants (5.2) | `context_v3` `locale`, `colorScheme`, `timezone`, `deviceScaleFactor`; [ADR 01240](../../adrs/01240-matrix-on-runon-contexts.md), [01241](../../adrs/01241-matrix-values-from-a-file.md); [01267](../../adrs/01267-include-steps-from-another-test.md) | One procedure, one recording per locale or theme. `includeSteps` shares a login or setup |
| Typing delay and a visible cursor | [ADR 00071](../../adrs/00071-recording-startrecording-rework-and-typekeys-delay.md), [00068](../../adrs/00068-standalone-moveto-and-stoprecording.md) | `typeKeys` can slow typing. `moveTo` moves a synthetic cursor a viewer can follow |
| Docs | `record-video-guide`, `narrate-recordings`, `video-visual-regression`, `automatic-recording` | The recording section exists. A "publish a video" page would join it |

## What's missing

1. **Step timestamps in video time.** `durationMs` says how long a step took, not where it starts in the video. The
   gaps between steps, such as post-step hooks, autoScreenshot captures, and checkpoint captures, aren't in any step's
   `durationMs`. And no report field records when the first frame was captured relative to the `record` step. There's
   no reliable offset today.
2. **Captions.** Nothing writes WebVTT or SRT. No code maps a step back to the sentence a reader sees.
3. **Pacing.** No option holds a frame after an action so a viewer can see its effect. Authors can add `wait` steps,
   but that's per-step hand work.
4. **A caption manifest that survives a skipped recording.** When `aboveVariation` keeps the old video, today's run has
   no timing for it. Captions regenerated from today's run would be wrong for the kept video.
5. **Embed guidance.** No docs page shows how to put a recording and its captions on a docs site.

## How it would work

### Cue timing

At `record`, the runner notes a monotonic clock reading when the engine reports its first frame. The `ffmpeg` engine
already waits for its first frame in `startRecording.ts`. The `browser` engine needs the equivalent from the
recorder tab. For each step inside the span, the runner records start and end readings, minus the first-frame
reading. That yields `{ stepId, startMs, endMs }` in video time.

`stopRecord` writes those cues to a sidecar manifest, `<video>.cues.json`, next to the video, and only when the video is
promoted. A kept video keeps its kept manifest, so its timings stay true to its frames. This follows ADR 01078's
promote ordering: video, then manifest, then baselines. A crash between them reads as drift on the next run, which
repairs it.

The cue reads the step's own boundaries, not a sum of `durationMs`, so post-step hooks can't make it drift.

### Captions from prose

Caption text comes from the source, located through `step.location`:

| How the step was authored | Caption text |
|---|---|
| Detected from markup, such as `Click **Save**` | The sentence holding the matched node |
| An inline step comment after a list item or paragraph | The nearest preceding paragraph or list item, with markup stripped |
| A step with a `description` | The `description`, which wins over prose when set |
| A standalone `*.spec.json` step with no description | No cue. The video plays without a caption there |

Several steps often come from one sentence, such as "Enter your email and click **Next**." Consecutive steps with the
same caption text merge into one cue, so the caption holds while the steps run.

Captions regenerate from the manifest's timings and the **current** source text on every run, recorded or not.
That makes a prose-only edit cheap: fixing a typo in step 3 rewrites `<video>.vtt` without re-recording. The manifest
stores `stepId`s, so a renamed or removed step leaves an orphaned cue. The span verdict in ADR 01078 already treats a
missing or orphaned checkpoint as CHANGED, so the next recorded run replaces both.

A test-level `captions` field turns this on. Proposed shape, for an ADR to settle:
`record: { path, captions: true | { format: "vtt" | "srt", burn: false } }`. `burn: true` renders captions into the
frames with ffmpeg's `subtitles` filter, for platforms that drop sidecar tracks. Burned captions turn a prose edit into
a re-encode, so they're off by default.

### Pacing

A video is watchable when each action's effect stays on screen long enough to read. Two proposed controls:

- `record.pace`: a dwell, in milliseconds, added after every step inside the span, only while recording. Tests that
  don't record run at full speed.
- Per-step override through the existing `wait` action, for the few steps that need longer.

A dwell scaled to the caption's length, such as reading time at 15 characters a second, is the obvious refinement. It
waits until the spike shows whether a flat dwell is enough.

### Variants

5.2's `matrix` over `locale` produces one recording per locale. Captions follow the source that was detected. A
translated page gives translated captions with no extra work, provided each locale's page is its own source file and
its steps share `stepId`s. That's the strongest argument for this bet over a screen-recording tool: a localized,
captioned video set rebuilds itself from translated docs.

## Output formats and hosting

| Output | Format | Why |
|---|---|---|
| Video | `.mp4` (H.264) by default for publishing | Plays everywhere. `.webm` stays available. `.gif` can't carry a caption track |
| Captions | WebVTT `.vtt` | What the HTML `<track>` element plays. SRT only on request |
| Cue manifest | `<video>.cues.json` | Committed beside the video. Source of truth for timing |
| Checkpoints | `<video>.checkpoints/*.png` | Already exists |

Hosting stays out of scope for the first two steps. Videos live where the docs live, as committed files, as screenshots
do today. Real costs to state plainly:

- **Repository weight.** A one-minute 1280×800 screencast is roughly a few megabytes as H.264, and every promoted
  re-record adds a full new blob to git history. Git LFS is the usual answer, and the docs should say so. Doc Detective
  shouldn't manage LFS.
- **CDN or video platform upload.** YouTube, Vimeo, Wistia, and Mux each have their own API and auth. That's an
  integration per platform. It's the natural Online feature, not a CLI one.

## Rebuild and embed

The rebuild loop already exists. Captions slot into it:

1. A docs or product change lands. CI runs the tests, headless, with `aboveVariation`.
2. Unchanged span: video, manifest, and baselines stay byte-identical. Captions regenerate from current prose; if the
   prose didn't change either, the `.vtt` is byte-identical too, and the PR has no diff.
3. Changed span: the new video, manifest, baselines, and `.vtt` all promote. The PR shows the changed files, which the
   Action's `pr_paths` can scope.
4. Skipped span (for example `overwrite: "false"` with a committed video): the phantom span still WARNs `stale`.

Docs embed with the platform's own markup. Doc Detective documents the pattern and stays out of the site build:

```html
<video controls preload="metadata" src="/videos/create-project.mp4">
  <track kind="captions" srclang="en" label="English" src="/videos/create-project.vtt" default>
</video>
```

Fern, Docusaurus, and Mintlify all accept raw `<video>` in MDX. Verify each before documenting it.

## Cost, run time, and CI impact

- **Recording on headless Chrome** uses the `browser` engine, which isn't serialized. The `ffmpeg` engine is, one
  context at a time on a shared display ([ADR 01001](../../adrs/01001-resource-aware-concurrency-scheduler.md)), which
  is why [ADR 01251](../../adrs/01251-autorecord-off-by-default-in-ci.md) turned `autoRecord` off in CI. Authored
  `record` steps are unaffected by that default. Publishing videos for Firefox or native apps in CI pays the
  serialization cost.
- **Pacing adds wall clock.** A 20-step procedure with a 1,500 ms dwell adds 30 seconds a run. Only recorded runs pay
  it. Teams that want fast PR checks can record on a schedule or on the docs branch only, which the Action can express
  with ordinary workflow triggers.
- **`aboveVariation` always records,** then decides. So every run of a publishing spec pays recording plus transcode,
  even when nothing changed. A cheaper mode, which compares checkpoints first and records only on drift, needs two
  passes and is a later optimization.
- **Disk and network.** A transcode per changed video, plus repository growth. Small next to browser install time, but
  it compounds in history.
- **No new heavy dependency.** ffmpeg is already a JIT runtime dependency. WebVTT is a text file.

## Make-or-break

### Technical risks, in order of danger

1. **Pacing.** A video at runner speed is unwatchable. If a flat `pace` plus the synthetic cursor doesn't produce a
   video a docs team would publish, the bet needs per-step direction, which is a video editor by another name. The spike
   answers this first.
2. **Cue accuracy across engines.** The `browser` engine's first frame comes from a separate recorder tab, and
   [ADR 01197](../../adrs/01197-size-a-browser-recording-by-its-steady-frames.md) already found frames from the hidden tab
   at its start. A cue that's 500 ms early reads as a caption describing the wrong screen. Target: within 250 ms of the
   step's visible effect on both engines.
3. **Prose that doesn't caption.** Docs prose is written to be read, not overlaid. A paragraph that holds three steps
   and a note makes a caption too long to read in the time the steps take. Merging and length limits help. Some pages
   will need `description` overrides, and the share of steps that need one is a useful kill signal.
4. **Flaky UIs make churn.** Any nondeterminism, such as a timestamp, an avatar, or an animation, makes `aboveVariation`
   re-record and re-promote a video nobody changed. Masks ([ADR 01218](../../adrs/01218-screenshot-masks.md)) and frozen
   animations ([ADR 01224](../../adrs/01224-full-page-screenshots-and-frozen-animations.md)) exist for screenshots. Check
   that checkpoints honor them before promising quiet diffs.
5. **Login and real data.** A procedure video needs a believable account. 5.1's `saveState` and `loadState` handle login.
   A seeded demo tenant is the user's problem, and the docs should say so.

### What has to be true for users to want this

- **Docs teams already ship procedure videos and maintain them by hand.** If most of the people the bet is for (Wren in
  [personas.md](../content-strategy/personas.md)) don't publish video at all, a cheaper video doesn't create demand.
- **A silent, captioned screencast is good enough.** Many teams want voiceover. Text-to-speech from the same captions is
  the obvious extension, but it adds a dependency or a paid API, and synthetic voices are their own quality bar. If
  teams say "no voice, no use," the bet's first version can't satisfy them.
- **Freshness is the pain, not production.** The pitch is "your video never shows last quarter's UI." That lands only
  with teams who've felt a stale video. Ask for a specific video they had to re-record.
- **Hosting in the repository is acceptable,** at least to start. A team whose videos must live on a video platform
  needs the upload integration before this helps.

### Smallest first step

A one-week spike, no product code, no ADR:

1. Pick two real procedures: one from this repository's docs against the local test server, and one external flow with
   a login. Record each with `aboveVariation`, a `moveTo` cursor, and hand-placed `wait` steps standing in for `pace`.
2. With a throwaway script, read the results JSON and the source, compute cue times two ways (summed `durationMs`, and
   step timestamps logged by a local patch), and write a `.vtt` from the prose rules above.
3. Measure cue error against the video by frame-stepping in a player. Record how many steps needed a `description`
   override, and how many `wait`s pacing needed.
4. Change one sentence of prose and one UI label, re-run, and check that only the expected files change.
5. Show both videos, embedded on a page, to five docs teams. Ask whether they'd publish it, and what they'd need first.

**Continue** if cue error is within 250 ms on both engines, a flat dwell gets close enough that hand `wait`s are rare, and
at least three of five teams say they'd publish it, with or without voice. Then write the ADR for cue manifests and
captions, which is release one.

**Kill** or park if pacing needs per-step direction, or if teams say silent video isn't publishable. The spike's
artifacts become a docs recipe for `annotate` plus `record`, which already works today.

## Releases, if the spike passes

| Step | Ships | Proves |
|---|---|---|
| 1 | Cue manifest, WebVTT from prose, `record.captions`, `record.pace`. ADR, fixtures for each engine and each caption source, and a "Publish a procedure video" page under the recording section (Wren, W2) | Captions stay true across rebuilds |
| 2 | Captions across a `locale` matrix, with `stepId` matching across translated sources | The localized-video story |
| 3 | Burned-in captions and chapters (WebVTT `kind="chapters"` from headings) | Platforms that drop tracks |
| Later, by demand | Text-to-speech voiceover; upload to a video platform through Online | Teams that need voice or hosting |

## Decisions needed

1. Run the spike before any ADR, or go straight to release one.
2. Is a silent, captioned video an acceptable first version, or is voiceover a requirement?
3. Should captions default to prose, or require an explicit `description` on each step?
4. Hosting: committed files plus an LFS recommendation for now, with platform upload deferred to Online?
5. Who are the five docs teams for the spike conversations?
