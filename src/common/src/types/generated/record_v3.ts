/* eslint-disable */
/**
 * Auto-generated from record_v3.schema.json
 * Do not edit manually
 */

/**
 * Start recording. A later `stopRecord` step stops it, and Doc Detective stops any recording still running when the test context ends. The `browser` engine captures the Chrome viewport (works under concurrency); the `ffmpeg` engine captures the screen and supports any application. On Android/iOS contexts, recording captures the device screen through the device itself — `engine` doesn't apply. Supported extensions, in any case: `.mp4`, `.webm`, and `.gif`.
 */
export type Record = RecordBoolean | RecordSimple | RecordDetailed;
/**
 * If `true`, records to `<stepId>.mp4` in `outputDir` — auto-selecting the `browser` engine for a Chrome context, headed or headless, the device screen on Android/iOS contexts, and the `ffmpeg` engine otherwise. If `false`, doesn't record.
 */
export type RecordBoolean = boolean;
/**
 * File path of the recording. Supports the `.mp4`, `.webm`, and `.gif` extensions, in any case. A relative path resolves against the spec file, or against `outputDir` for a spec loaded from a URL.
 */
export type RecordSimple = string;
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector = ByIndex | ByName | ByCriteria;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector1 = ByIndex1 | ByName1 | ByCriteria1;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex1 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName1 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector = ByIndex2 | ByName2 | ByCriteria2;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex2 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName2 = string;
/**
 * Recording engine to use. Either a string shorthand selecting the engine with defaults, or an object for full control. If unset, defaults to the `browser` engine for a Chrome context, headed or headless, and to `ffmpeg` otherwise.
 */
export type RecordingEngine = RecordingEngineSimple | RecordingEngineDetailed;
/**
 * `browser` records the Chrome viewport (concurrency-safe); `ffmpeg` records the screen and supports any application.
 */
export type RecordingEngineSimple = "browser" | "ffmpeg";
export type VerifyResolutionBoolean = boolean;
/**
 * Write captions for the recording. Each step in the span contributes its line: the step's `caption` if set, otherwise, for a step detected from prose, the sentence it came from, with markup stripped. Writes a sidecar file beside the video and, by default, a caption track inside `.mp4` and `.webm` files. `.gif` files get the sidecar only. `voiceover` implies captions.
 */
export type Captions = CaptionsBoolean | CaptionsDetailed;
/**
 * If `true`, writes a `.vtt` sidecar and an embedded caption track. If `false`, writes no captions unless `voiceover` is set.
 */
export type CaptionsBoolean = boolean;
/**
 * Speak each step's line, and hold the video until the line ends, so the recording moves at speaking pace. Implies `captions`. `true` uses the config's top-level `voiceover` settings, or the defaults. A voice name, such as `"michael"`, picks the voice. An object overrides the config's settings field by field. On `.gif` recordings, and in contexts whose `locale` isn't English, the step WARNs and writes captions only.
 */
export type Voiceover = VoiceoverBoolean | Voice | Voiceover1;
export type VoiceoverBoolean = boolean;
/**
 * Which voice speaks: `heart` (the default) or `michael`. Both are American English.
 */
export type Voice = "heart" | "michael";
/**
 * Which voice speaks: `heart` (the default) or `michael`. Both are American English.
 */
export type Voice1 = "heart" | "michael";
/**
 * Path to a JSON file of entries. In the config, a relative path resolves against the config file; on `record`, against the spec file.
 */
export type PronunciationFile = string;
/**
 * Ordinary words that sound right, such as `cube control` for `kubectl`.
 */
export type Respelling = string;
/**
 * Capture a checkpoint screenshot after every step while this recording is active and compare each against a persistent baseline stored beside the recording (`<path>.checkpoints/` by default). Baselines seed on the first run; on later runs, per-checkpoint variation is reported in the `stopRecord` step's outputs, and variation beyond `maxVariation` surfaces as a WARNING. If `false` or unset, no checkpoints are captured.
 */
export type RecordingCheckpoints = RecordingCheckpointsBoolean | RecordingCheckpointsDetailed;
/**
 * If `true`, enables checkpoints with default settings.
 */
export type RecordingCheckpointsBoolean = boolean;

export interface RecordDetailed {
  /**
   * The browser window/tab or app window to record. Omit to record the active surface. The targeted surface stays focused afterward. App surfaces use the object form ({ "app": … }) and are captured via the `ffmpeg` engine, cropped to the app window by default.
   */
  surface?: SurfaceByBrowserEngine | BrowserSurface | AppSurface;
  /**
   * File path of the recording. Supports the `.mp4`, `.webm`, and `.gif` extensions, in any case. A relative path resolves against `directory` if set, else against the spec file, or against `outputDir` for a spec loaded from a URL. If not specified, the file is `<stepId>.mp4`, in `directory` if set, else in `outputDir`.
   */
  path?: string;
  /**
   * Directory of the file. If the directory doesn't exist, creates the directory.
   */
  directory?: string;
  /**
   * If `true`, overwrites the existing recording at `path` if it exists. If `false`, skips the recording when the file already exists. If `aboveVariation`, always records, but replaces the existing file (and its checkpoint baselines) only when the span's checkpoint screenshots show it meaningfully changed — requires `checkpoints`, so it turns them on with defaults when `checkpoints` is omitted or `false`; set `checkpoints` to an object to tune `maxVariation` or `directory`.
   */
  overwrite?: "true" | "false" | "aboveVariation";
  /**
   * Identifier for this recording. A later `stopRecord` step can target it by name (`stopRecord: "<name>"`), which is how you stop a specific recording when several overlap. Names must be unique among recordings that are active at the same time. If omitted, the recording is anonymous and is stopped LIFO by an untargeted `stopRecord`.
   */
  name?: string;
  engine?: RecordingEngine;
  verify?: RecordingVerifyGuards;
  captions?: Captions;
  voiceover?: Voiceover;
  checkpoints?: RecordingCheckpoints;
}
export interface BrowserSurface {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector;
  tab?: WindowTabSelector1;
}
export interface ByCriteria {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria1 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector;
}
export interface ByCriteria2 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface RecordingEngineDetailed {
  /**
   * Recording engine. `browser` records the Chrome viewport (concurrency-safe); `ffmpeg` records the screen and supports any application.
   */
  name: "browser" | "ffmpeg";
  /**
   * What the `ffmpeg` engine captures. `display` records the full screen, `window` the active window, `viewport` the browser content area. Ignored by the `browser` engine, which always captures its tab. `window` and `viewport` are best-effort (captured full-screen, then cropped). If unset, defaults to `window` when the recording's `surface` is an app surface and to `display` otherwise. `viewport` doesn't apply to app surfaces (they have no browser viewport).
   */
  target?: "display" | "window" | "viewport";
  /**
   * Capture frame rate for the `ffmpeg` engine.
   */
  fps?: number;
}
/**
 * Structural assertions on the produced video file, evaluated when the recording stops. Unlike checkpoint drift (a WARNING), a violated guard FAILs the stopRecord step — these are properties you explicitly demand of the artifact.
 */
export interface RecordingVerifyGuards {
  /**
   * Fail if the video is shorter than this many seconds.
   */
  minDuration?: number;
  /**
   * Fail if the video is longer than this many seconds.
   */
  maxDuration?: number;
  /**
   * Verify the video's dimensions (±2 pixels — encoders round to even dimensions). `true` compares against the capture plan's resolved expectation (the crop rectangle when a window/viewport crop applied, else the capture frame size; skipped when no expectation exists for the engine). An object compares literal dimensions.
   */
  resolution?: VerifyResolutionBoolean | VerifyResolutionDetailed;
  /**
   * Fail if the video is essentially all black (black frames cover 95% or more of its duration) — the classic symptom of a broken screen capture.
   */
  notBlack?: boolean;
}
export interface VerifyResolutionDetailed {
  width: number;
  height: number;
}
export interface CaptionsDetailed {
  /**
   * Sidecar format: WebVTT, which browsers play through the HTML `<track>` element, or SubRip.
   */
  format?: "vtt" | "srt";
  /**
   * Embed a caption track in `.mp4` and `.webm` recordings.
   */
  embed?: boolean;
  /**
   * Draw the captions into the video frames, for players that ignore caption tracks.
   */
  burn?: boolean;
}
/**
 * Voiceover for recordings: each step in a recording span speaks its line, and the video holds until the line ends. Set it on `record` for one recording, or at the top of the config for every recording. English only. The first run downloads about 400 MB of speech models.
 */
export interface Voiceover1 {
  voice?: Voice1;
  /**
   * Speaking speed. `1` is normal.
   */
  speed?: number;
  /**
   * The speech model. `full` is the 326 MB model; `int8` is a 114 MB model that sounds slightly rougher and, on a CPU, synthesizes about three times slower.
   */
  quality?: "full" | "int8";
  /**
   * How to speak words the voice would otherwise guess, such as product names. A path to a JSON file of entries, or the entries inline. Entries merge over a built-in list of tech terms; on `record`, they also merge over the config's entries. Pronunciations change only the audio, never the captions.
   */
  pronunciations?: PronunciationFile | PronunciationEntries;
}
/**
 * Keys are words or phrases as written. A key with a capital letter matches that case only; an all-lowercase key matches any case. Keys match whole words, and the longest phrase wins.
 */
export interface PronunciationEntries {
  [k: string]: Respelling | RespellingObject | Phonemes;
}
export interface RespellingObject {
  /**
   * Ordinary words that sound right.
   */
  say: string;
}
export interface Phonemes {
  /**
   * Exact phonemes in Kokoro's symbols: IPA, with `A`, `I`, `O`, `W`, and `Y` for the vowels in day, my, go, now, and boy, and `ˈ` before the stressed syllable.
   */
  phonemes: string;
}
export interface RecordingCheckpointsDetailed {
  /**
   * Maximum fractional pixel difference tolerated between a checkpoint and its baseline before the drift surfaces as a WARNING.
   */
  maxVariation?: number;
  /**
   * Directory for the checkpoint baselines. If unset, defaults to a `.checkpoints` directory beside the recording (for example, `demo.mp4.checkpoints/`).
   */
  directory?: string;
}
