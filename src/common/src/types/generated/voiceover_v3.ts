/* eslint-disable */
/**
 * Auto-generated from voiceover_v3.schema.json
 * Do not edit manually
 */

/**
 * Which voice speaks: `heart` (the default) or `michael`. Both are American English.
 */
export type Voice = "heart" | "michael";
/**
 * Path to a JSON file of entries. In the config, a relative path resolves against the config file; on `record`, against the spec file.
 */
export type PronunciationFile = string;
/**
 * Ordinary words that sound right, such as `cube control` for `kubectl`.
 */
export type Respelling = string;

/**
 * Voiceover for recordings: each step in a recording span speaks its line, and the video holds until the line ends. Set it on `record` for one recording, or at the top of the config for every recording. English only. The first run downloads about 400 MB of speech models.
 */
export interface Voiceover {
  voice?: Voice;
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
