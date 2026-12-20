// Captions and voiceover on `record` (ADR 01311).
//
// Each step in a narrated recording span contributes one line: its `caption`,
// or the prose sentence it was detected from. With `voice`, the line is
// synthesized before the step and the run holds after it until the line ends,
// so the video moves at speaking pace. At `stopRecord` the lines become a
// caption sidecar, an optional embedded or burned-in track, a narration audio
// track, and `<video>.cues.json`, whose `narrationHash` joins the span verdict.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { validate } from "../common/src/validate.js";
import { log } from "./utils.js";
import { getFfmpegPath } from "./tests/ffmpegRecorder.js";
import { ensureRuntimeInstalled, loadHeavyDep, resolveHeavyDepPathInCache, resolveHeavyDepVersion } from "../runtime/loader.js";
import { pathToFileURL } from "node:url";
import { getCacheDir } from "../runtime/cacheDir.js";

export type Pronunciation = string | { say: string } | { phonemes: string };
export type Pronunciations = Record<string, Pronunciation>;

export interface CaptionSettings {
  format: "vtt" | "srt";
  embed: boolean;
  burn: boolean;
}

export interface VoiceSettings {
  /** A voice name from the schema: `heart` or `michael`. */
  voice: string;
  speed: number;
  quality: "full" | "int8";
  pronunciations: Pronunciations;
}

export interface NarrationSettings {
  captions: CaptionSettings;
  voiceover: VoiceSettings | null;
  warnings: string[];
  /** A voice was asked for but couldn't load, so the span can't be judged on its words. */
  voiceSkipped?: boolean;
}

export interface Cue {
  startMs: number;
  endMs?: number;
  text: string;
  samples?: Float32Array;
  sampleRate?: number;
  guessed?: { word: string; phonemes: string }[];
}

/** What a live recording handle carries while it's narrated. */
export interface NarrationState {
  settings: NarrationSettings;
  startedAt: number;
  stoppedAt?: number;
  /** Every line, in order, shared lines once — the input to the hash. */
  lines: string[];
  cues: Cue[];
  holdUntil: number;
  /** No audio, no hold: the recording itself was skipped (ADR 01079). */
  phantom: boolean;
  hash?: string;
  /** The voice was skipped, or a step in the span failed: the words can't be judged. */
  dirty?: boolean;
  /** A step in the span failed, so the span's checkpoints are incomplete too. */
  stepFailed?: boolean;
}

// ---------------------------------------------------------------------------
// Lines

const NO_DETECTED_LINE = ["record", "stopRecord", "wait", "annotate", "startRecording", "stopRecording"];

/** Markdown to plain words: links, emphasis, code ticks, comments, tags. */
function plain(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/<[^>]+>/g, " ")
    // An underscore inside a word is part of it (`snake_case`), not emphasis.
    .replace(/\*\*|\*|`|(?<!\w)_+|_+(?!\w)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The sentence around a step's character range in its source, with markup
 * stripped. Sentences end at `.`, `!`, or `?` followed by whitespace or the end
 * of the block, so a period inside a URL doesn't cut one short.
 */
export function proseLine(content: string, location: any): string | null {
  if (!location || typeof location.startIndex !== "number" || location.startIndex < 0) return null;
  const start = location.startIndex;
  let blockStart = content.lastIndexOf("\n", start - 1) + 1;
  let blockEnd = content.indexOf("\n", typeof location.endIndex === "number" ? location.endIndex : start);
  if (blockEnd < 0) blockEnd = content.length;
  // A list marker or heading hashes aren't part of the sentence.
  const marker = content.slice(blockStart, blockEnd).match(/^\s*(?:\d+[.)]|[-*+]|#{1,6})\s+/);
  if (marker && blockStart + marker[0].length <= start) blockStart += marker[0].length;
  // Blank out comments, keeping offsets, so a sentence break inside a step
  // comment's JSON doesn't split the prose.
  const block = content.slice(blockStart, blockEnd).replace(/<!--[\s\S]*?-->/g, (m) => " ".repeat(m.length));
  const rel = start - blockStart;
  const sentences = [...block.matchAll(/[^]+?(?:[.!?](?=\s|$)|$)/g)];
  const at = sentences.findIndex((m) => m.index! <= rel && rel < m.index! + m[0].length);
  // An inline step comment is no sentence: read the prose before it, on its
  // line first, then the last sentence of the nearest block above.
  for (let i = at < 0 ? sentences.length - 1 : at; i >= 0; i--) {
    const line = plain(sentences[i]![0]);
    if (line !== "") return line;
  }
  const above = content.slice(0, Math.max(0, blockStart - 1)).replace(/\s+$/, "");
  if (above === "" || blockStart === 0) return null;
  const prev = above.slice(above.lastIndexOf("\n") + 1);
  if (prev.trim() === "" || /^\s*<!--/.test(prev) && plain(prev) === "") return null;
  const prevStart = above.length - prev.length;
  return proseLine(content, { startIndex: prevStart + prev.length - 1, endIndex: prevStart + prev.length });
}

/** A step's line: its `caption`, else the prose it was detected from, else none. */
export function lineForStep(
  step: any,
  contentPath: string | undefined,
  read: (file: string) => string | undefined,
): string | null {
  if (typeof step?.caption === "string" && step.caption.trim() !== "") return step.caption.trim();
  if (!step?.location) return null;
  if (NO_DETECTED_LINE.some((k) => typeof step[k] !== "undefined")) return null;
  const file = step.location.file ?? contentPath;
  // Spec files are steps, not prose; their steps carry a location too.
  if (!file || /\.(json|ya?ml)$/i.test(file)) return null;
  const content = read(file);
  return content === undefined ? null : proseLine(content, step.location);
}

// ---------------------------------------------------------------------------
// Settings

const DEFAULT_VOICE: Omit<VoiceSettings, "pronunciations"> = { voice: "heart", speed: 1, quality: "full" };

/** The Kokoro voice behind each name the schema offers. */
const KOKORO_VOICES: Record<string, string> = { heart: "af_heart", michael: "am_michael" };

export function kokoroVoice(name: string): string {
  const id = KOKORO_VOICES[name];
  if (!id) throw new Error(`Unknown voice "${name}". Use one of: ${Object.keys(KOKORO_VOICES).join(", ")}.`);
  return id;
}

/** `voiceover` as written: `true`, a name, or an object. Always an object here. */
const voiceObject = (value: unknown): Record<string, any> =>
  typeof value === "string" ? { voice: value } : value && typeof value === "object" ? (value as Record<string, any>) : {};

function loadPronunciations(value: unknown, baseDir: string): Pronunciations {
  if (value === undefined || value === null) return {};
  if (typeof value !== "string") return value as Pronunciations;
  const file = path.resolve(baseDir, value);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new Error(`Couldn't read the pronunciation file ${file}.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e: any) {
    const pos = Number(String(e?.message).match(/position (\d+)/)?.[1]);
    const line = Number.isFinite(pos) ? text.slice(0, pos).split("\n").length : undefined;
    throw new Error(
      `The pronunciation file ${file} isn't valid JSON${line ? ` (line ${line})` : ""}: ${e?.message ?? e}`,
    );
  }
  const check = validate({ schemaKey: "voiceover_v3", object: { pronunciations: parsed } });
  if (!check.valid || typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`The pronunciation file ${file} has invalid entries: ${check.errors || "it must be an object"}`);
  }
  return parsed as Pronunciations;
}

/**
 * Resolve a `record` step's narration, or `null` when it has none. Throws for
 * a pronunciation file that can't be read or isn't valid.
 */
export function resolveNarration(input: {
  record: any;
  targetPath: string;
  configVoiceover?: any;
  configDir: string;
  specDir: string;
  locale?: string;
}): NarrationSettings | null {
  const { record } = input;
  if (!record || typeof record !== "object") return null;
  const wantsVoice = record.voiceover === true || typeof record.voiceover === "string" || (record.voiceover && typeof record.voiceover === "object");
  if (!record.captions && !wantsVoice) return null;

  const captions: CaptionSettings = {
    format: "vtt",
    embed: true,
    burn: false,
    ...(record.captions && typeof record.captions === "object" ? record.captions : {}),
  };
  const warnings: string[] = [];
  let voice: VoiceSettings | null = null;
  if (wantsVoice) {
    const cfg = voiceObject(input.configVoiceover);
    const own = voiceObject(record.voiceover);
    const { pronunciations: cfgP, ...cfgRest } = cfg;
    const { pronunciations: ownP, ...ownRest } = own;
    voice = {
      ...DEFAULT_VOICE,
      ...cfgRest,
      ...ownRest,
      pronunciations: {
        ...loadPronunciations(cfgP, input.configDir),
        ...loadPronunciations(ownP, input.specDir),
      },
    };
  }

  if (path.extname(input.targetPath).toLowerCase() === ".gif") {
    captions.embed = false;
    captions.burn = false;
    if (voice) {
      warnings.push("GIF recordings have no audio, so the voice was skipped; captions are written to a sidecar.");
      voice = null;
    }
  }
  const locale = input.locale;
  if (voice && typeof locale === "string" && !/^en(-|$)/i.test(locale)) {
    warnings.push(`The voice speaks English only, so it was skipped for locale ${locale}; captions are still written.`);
    voice = null;
  }
  return { captions, voiceover: voice, warnings };
}

// ---------------------------------------------------------------------------
// Cues, sidecars, audio, hash

const stamp = (ms: number, sep: string): string => {
  const t = Math.max(0, Math.round(ms));
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(t / 3_600_000))}:${p(Math.floor(t / 60_000) % 60)}:${p(Math.floor(t / 1000) % 60)}${sep}${p(t % 1000, 3)}`;
};

export function renderVtt(cues: Cue[]): string {
  return (
    "WEBVTT\n\n" +
    cues.map((c, i) => `${i + 1}\n${stamp(c.startMs, ".")} --> ${stamp(c.endMs ?? c.startMs, ".")}\n${c.text}\n`).join("\n")
  );
}

export function renderSrt(cues: Cue[]): string {
  return cues.map((c, i) => `${i + 1}\n${stamp(c.startMs, ",")} --> ${stamp(c.endMs ?? c.startMs, ",")}\n${c.text}\n`).join("\n");
}

/** Captions without a voice: each cue runs until the next starts, the last until the recording ends. */
export function closeCaptionCues(cues: Cue[], endMs: number): Cue[] {
  return cues.map((c, i) => ({ startMs: c.startMs, endMs: i + 1 < cues.length ? cues[i + 1]!.startMs : Math.max(endMs, c.startMs), text: c.text }));
}

export function sidecarPaths(videoPath: string, format: "vtt" | "srt"): { captions: string; cues: string } {
  const base = videoPath.slice(0, videoPath.length - path.extname(videoPath).length);
  return { captions: `${base}.${format}`, cues: `${base}.cues.json` };
}

/** Every clip laid at its cue offset in one 16-bit mono PCM WAV. */
export function narrationWav(clips: Cue[], rate: number): Buffer {
  const at = (c: Cue) => Math.round((c.startMs / 1000) * rate);
  const total = Math.max(0, ...clips.map((c) => at(c) + (c.samples?.length ?? 0)));
  const pcm = new Int16Array(total);
  for (const c of clips) {
    const off = at(c);
    const s = c.samples ?? new Float32Array();
    for (let i = 0; i < s.length; i++) {
      const v = Math.max(-1, Math.min(1, s[i]!));
      pcm[off + i] = Math.round(v < 0 ? v * 32768 : v * 32767);
    }
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.byteLength, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([h, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)]);
}

const canonical = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical((v as any)[k])]))
      : v;

/** What the words are, never when they were said: timing varies run to run. */
export function narrationHash(lines: string[], settings: Pick<NarrationSettings, "captions" | "voiceover">): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical({ lines, captions: settings.captions, voiceover: settings.voiceover })))
    .digest("hex");
}

export function storedNarrationHash(videoPath: string): string | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(sidecarPaths(videoPath, "vtt").cues, "utf8"));
    return typeof parsed?.narrationHash === "string" ? parsed.narrationHash : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Run time

const sources = new Map<string, string | undefined>();
const readSource = (file: string): string | undefined => {
  if (!sources.has(file)) {
    try {
      sources.set(file, fs.readFileSync(file, "utf8"));
    } catch {
      sources.set(file, undefined);
    }
  }
  return sources.get(file);
};

/** Each step's spec source, so the `record` step can resolve relative pronunciation files. */
const stepSources = new WeakMap<object, string | undefined>();

const HOLD_GAP_MS = 350;

function liveNarrations(hosts: any[]): NarrationState[] {
  const out: NarrationState[] = [];
  for (const h of hosts) {
    for (const r of Array.isArray(h?.state?.recordings) ? h.state.recordings : []) {
      if (r?.narration) out.push(r.narration);
    }
  }
  return out;
}

const INFERENCE = "@hawkeyexl/inference";
let inference: Promise<any> | undefined;
function loadInference(config: any): Promise<any> {
  inference ??= importInference({ cacheDir: config?.cacheDir });
  inference.catch(() => (inference = undefined));
  return inference;
}

/**
 * The speech library, at the version Doc Detective declares. Another package
 * can bring an older copy that resolves first and has no speech:
 * `@hawkeyexl/manni` depends on 0.5.0, which npm hoists beside Doc Detective.
 * Then the declared version goes into the runtime cache, and loads from there.
 */
async function importInference(ctx: { cacheDir?: string }): Promise<any> {
  const load = async (file: string) => {
    const m: any = await import(pathToFileURL(file).href);
    return m.default ?? m;
  };
  const found = await loadHeavyDep<any>(INFERENCE, { ctx }).then((m) => m.default ?? m, () => undefined);
  if (found && !speechUnavailable(found)) return found;
  let cached = resolveHeavyDepPathInCache(INFERENCE, ctx);
  if (cached && !speechUnavailable(await load(cached))) return load(cached);
  await ensureRuntimeInstalled([INFERENCE], { ctx, force: true });
  cached = resolveHeavyDepPathInCache(INFERENCE, ctx);
  if (!cached) throw new Error(`Couldn't load ${INFERENCE} after installing it into the runtime cache.`);
  return load(cached);
}

/** Synthesize one line, through the clip cache in `<cacheDir>/narration/`. */
async function clipFor(config: any, voice: VoiceSettings, text: string): Promise<Cue> {
  const version = resolveHeavyDepVersion("@hawkeyexl/inference", { cacheDir: config?.cacheDir }) ?? "";
  const key = crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical({ text, voice, version })))
    .digest("hex")
    .slice(0, 24);
  const dir = path.join(getCacheDir({ cacheDir: config?.cacheDir }), "narration");
  const audio = path.join(dir, `${key}.f32`);
  const meta = path.join(dir, `${key}.json`);
  try {
    const m = JSON.parse(fs.readFileSync(meta, "utf8"));
    const buf = fs.readFileSync(audio);
    return { startMs: 0, text, sampleRate: m.sampleRate, guessed: m.guessed, samples: new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4) };
  } catch {
    /* a miss, or a corrupt entry: synthesize */
  }
  const inf = await loadInference(config);
  const r = await inf.synthesize({
    text,
    voice: kokoroVoice(voice.voice),
    speed: voice.speed,
    quality: voice.quality,
    pronunciations: voice.pronunciations,
    language: "en-US",
  });
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(audio, Buffer.from(r.samples.buffer, r.samples.byteOffset, r.samples.byteLength));
    fs.writeFileSync(meta, JSON.stringify({ sampleRate: r.sampleRate, guessed: r.guessed }));
  } catch {
    /* the cache is an optimization */
  }
  return { startMs: 0, text, samples: r.samples, sampleRate: r.sampleRate, guessed: r.guessed };
}

/**
 * Called for a `record` step, before it records: resolve its narration, and
 * load the voice (installing and downloading on first use) so the first
 * narrated step doesn't stall mid-recording. A voice that can't load leaves
 * captions only, with a warning for the step.
 */
export async function prepareNarration(input: {
  config: any;
  context: any;
  step: any;
  targetPath: string;
}): Promise<NarrationSettings | null> {
  const contentPath = stepSources.get(input.step);
  const configPath = input.config?.configPath;
  const settings = resolveNarration({
    record: input.step.record,
    targetPath: input.targetPath,
    configVoiceover: input.config?.voiceover,
    configDir: typeof configPath === "string" && !/^https?:/.test(configPath) ? path.dirname(path.resolve(configPath)) : process.cwd(),
    specDir: contentPath && !/^https?:/.test(contentPath) ? path.dirname(path.resolve(contentPath)) : process.cwd(),
    locale: input.context?.locale ?? input.context?.browser?.locale,
  });
  if (!settings?.voiceover) return settings;
  const skipVoice = (why: string) => {
    settings.warnings.push(`The voice couldn't load, so this recording has captions only: ${why}`);
    settings.voiceover = null;
    settings.voiceSkipped = true;
    return settings;
  };
  let inf: any;
  try {
    inf = await loadInference(input.config);
  } catch (e: any) {
    return skipVoice(String(e?.message ?? e));
  }
  const missing = speechUnavailable(inf);
  if (missing) return skipVoice(missing);
  // An invalid table is the author's to fix, so it fails the step.
  if (Object.keys(settings.voiceover.pronunciations).length) inf.validatePronunciations(settings.voiceover.pronunciations);
  try {
    await clipFor(input.config, settings.voiceover, "Ready.");
  } catch (e: any) {
    return skipVoice(String(e?.message ?? e));
  }
  return settings;
}

/**
 * Why a loaded `@hawkeyexl/inference` can't speak, or `undefined` when it can.
 * An older copy, such as one another package depends on, resolves first and
 * has no speech.
 */
export function speechUnavailable(mod: any): string | undefined {
  if (typeof mod?.synthesize === "function" && typeof mod?.validatePronunciations === "function") return undefined;
  return "the @hawkeyexl/inference that loaded has no speech; the voice needs version 0.7.0 or later.";
}

/** Start a handle's narration once its recording is running. */
export function startNarration(settings: NarrationSettings, phantom: boolean): NarrationState {
  return { settings, startedAt: Date.now(), lines: [], cues: [], holdUntil: 0, phantom, dirty: settings.voiceSkipped };
}

/** A late-starting capture (a pending device recording) starts the clock again: earlier lines aren't in the video. */
export function restartNarration(state: NarrationState): void {
  state.startedAt = Date.now();
  state.cues = [];
  state.holdUntil = 0;
}

/**
 * After each step, with the step loop's report: a FAILed step leaves every
 * live span missing its later lines, so none can be judged on its words.
 */
export function markNarrationsDirty(hosts: any[], report: any): void {
  if (report?.result !== "FAIL") return;
  for (const s of liveNarrations(hosts)) s.dirty = s.stepFailed = true;
}

/**
 * Before each step: remember where it came from, and give every narrated
 * recording its line. With a voice, synthesize it now, so its length is known
 * before the step runs. Throws when the voice rejects a clip.
 */
export async function narrateBeforeStep(input: {
  config: any;
  step: any;
  contentPath?: string;
  hosts: any[];
}): Promise<void> {
  const { step } = input;
  if (step && typeof step === "object") stepSources.set(step, input.contentPath);
  const states = liveNarrations(input.hosts);
  if (states.length === 0 || typeof step?.record !== "undefined") return;
  if (typeof step?.stopRecord !== "undefined") {
    for (const s of states) s.stoppedAt ??= Date.now();
    return;
  }
  const line = lineForStep(step, input.contentPath, readSource);
  if (!line) return;
  for (const s of states) {
    if (s.lines.at(-1) === line) continue;
    s.lines.push(line);
    if (s.phantom) continue;
    const voice = s.settings.voiceover;
    if (!voice) {
      s.cues.push({ startMs: Date.now() - s.startedAt, text: line });
      continue;
    }
    const clip = await clipFor(input.config, voice, line);
    const startMs = Math.max(Date.now(), s.holdUntil) - s.startedAt;
    const durMs = ((clip.samples?.length ?? 0) / (clip.sampleRate ?? 24_000)) * 1000;
    s.cues.push({ ...clip, startMs, endMs: startMs + durMs });
    s.holdUntil = s.startedAt + startMs + durMs + HOLD_GAP_MS;
  }
}

/** After each step: hold until every narrated recording's line has been spoken. */
export async function narrateAfterStep(hosts: any[]): Promise<void> {
  const until = Math.max(0, ...liveNarrations(hosts).filter((s) => !s.phantom).map((s) => s.holdUntil));
  const wait = until - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

/** This span's hash, from its lines and settings. */
export function finishNarrationHash(state: NarrationState): string {
  state.hash ??= narrationHash(state.lines, state.settings);
  return state.hash;
}

/** Did the words change since the recording at `finalPath` was made? `undefined` with no narration. */
export function narrationChanged(recording: any, finalPath: string): boolean | undefined {
  const state: NarrationState | undefined = recording?.narration;
  if (!state || state.dirty) return undefined;
  return storedNarrationHash(finalPath) !== finishNarrationHash(state);
}

function run(ffmpeg: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { cwd });
    let err = "";
    child.stderr?.on("data", (d) => (err = (err + d).slice(-1500)));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with code ${code}: ${err.slice(-600)}`))));
  });
}

/**
 * At `stopRecord`, after the transcode: write the sidecars beside `videoPath`,
 * and mux the narration and captions into it. Returns the files written.
 */
export async function finalizeNarration(input: { config: any; recording: any; videoPath: string }): Promise<string[]> {
  const state: NarrationState | undefined = input.recording?.narration;
  if (!state || state.phantom) return [];
  const { captions, voiceover: voice } = state.settings;
  const endMs = (state.stoppedAt ?? Date.now()) - state.startedAt;
  const cues = voice ? state.cues : closeCaptionCues(state.cues, endMs);
  const video = input.videoPath;
  const files = sidecarPaths(video, captions.format);
  fs.writeFileSync(files.captions, captions.format === "srt" ? renderSrt(cues) : renderVtt(cues));
  const guessed = new Map<string, string>();
  for (const c of cues) for (const g of c.guessed ?? []) guessed.set(g.word, g.phonemes);
  // cues.json carries the hash that says the video is current, so it's written
  // only once the video holds this narration.
  const writeCues = () => fs.writeFileSync(
    files.cues,
    JSON.stringify(
      {
        narrationHash: finishNarrationHash(state),
        voiceover: voice ? { voice: voice.voice, speed: voice.speed, quality: voice.quality } : null,
        cues: cues.map((c) => ({ start: c.startMs / 1000, end: (c.endMs ?? c.startMs) / 1000, text: c.text, ...(c.guessed?.length ? { guessed: c.guessed } : {}) })),
        guessed: [...guessed].map(([word, phonemes]) => ({ word, phonemes })),
      },
      null,
      2,
    ) + "\n",
  );

  const ext = path.extname(video).toLowerCase();
  const audio = voice && cues.some((c) => c.samples?.length);
  const embed = captions.embed && ext !== ".gif" && cues.length > 0;
  const burn = captions.burn && ext !== ".gif" && cues.length > 0;
  if (!audio && !embed && !burn) {
    writeCues();
    return [files.captions, files.cues];
  }

  const dir = path.dirname(video);
  const temp = path.join(dir, `.${path.basename(video, ext)}.narrating${ext}`);
  const wav = path.join(dir, `.${path.basename(video, ext)}.narration.wav`);
  // The subtitles filter parses its file name twice, so burn from a copy with
  // a name that needs no escaping, relative to cwd so no drive colon reaches it.
  const burnFile = path.join(dir, `.dd-burn-${crypto.randomUUID()}${path.extname(files.captions)}`);
  const args = ["-y", "-i", path.basename(video)];
  let next = 1;
  let audioIn = -1;
  let subsIn = -1;
  try {
    if (audio) {
      fs.writeFileSync(wav, narrationWav(cues, cues.find((c) => c.sampleRate)?.sampleRate ?? 24_000));
      args.push("-i", path.basename(wav));
      audioIn = next++;
    }
    if (embed) {
      args.push("-i", path.basename(files.captions));
      subsIn = next++;
    }
    args.push("-map", "0:v");
    if (audioIn >= 0) args.push("-map", `${audioIn}:a`);
    if (subsIn >= 0) args.push("-map", `${subsIn}:s`);
    if (burn) {
      fs.copyFileSync(files.captions, burnFile);
      args.push("-vf", `subtitles=${path.basename(burnFile)}`, "-pix_fmt", "yuv420p");
    } else {
      args.push("-c:v", "copy");
    }
    if (audioIn >= 0) args.push("-c:a", ext === ".webm" ? "libopus" : "aac");
    if (subsIn >= 0) args.push("-c:s", ext === ".webm" ? "webvtt" : "mov_text", "-metadata:s:s:0", "language=eng");
    args.push(path.basename(temp));
    await run(await getFfmpegPath({ cacheDir: input.config?.cacheDir }), args, dir);
    fs.renameSync(temp, video);
  } finally {
    fs.rmSync(temp, { force: true });
    fs.rmSync(wav, { force: true });
    fs.rmSync(burnFile, { force: true });
  }
  writeCues();
  log(input.config, "debug", `Narrated ${video}: ${cues.length} cues${audio ? ", with voice" : ""}.`);
  return [files.captions, files.cues];
}

/**
 * aboveVariation: the sidecars were written beside the staged video. Move them
 * beside the target when the video is promoted, or drop them when it's
 * discarded, so an unchanged span leaves every file byte-identical.
 */
export function settleNarrationSidecars(recording: any, stagedVideo: string, finalVideo: string, keep: boolean): void {
  const state: NarrationState | undefined = recording?.narration;
  if (!state || state.phantom || stagedVideo === finalVideo) return;
  const staged = sidecarPaths(stagedVideo, state.settings.captions.format);
  const final = sidecarPaths(finalVideo, state.settings.captions.format);
  for (const k of ["captions", "cues"] as const) {
    try {
      if (keep) fs.renameSync(staged[k], final[k]);
      else fs.rmSync(staged[k], { force: true });
    } catch {
      /* best-effort */
    }
  }
}

/** Words the voice guessed across a run, for the post-run hint. */
export function guessedWords(states: NarrationState[]): string[] {
  const words = new Set<string>();
  for (const s of states) for (const c of s.cues) for (const g of c.guessed ?? []) words.add(g.word);
  return [...words];
}
