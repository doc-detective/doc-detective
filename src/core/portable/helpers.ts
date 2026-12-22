// Pure helpers the portable core shares with the Node runner. src/core/utils.ts
// re-exports them, so existing imports keep working. Nothing here may import
// Node: variables come from the active host's `env`, and logs go to its `log`.
import { getHost } from "./host.js";
import { isWholeVariable } from "../../common/src/normalize/helpers.js";
import { maskDeep, maskString, noteVariableReference, registerEnvValue } from "../masking.js";

export {
  rollUpResults,
  rollUpAssertions,
  isRelativeUrl,
  parseHeaders,
  appendQueryParams,
  redactUrlForOutput,
  logLevelEnabled,
  log,
  replaceEnvs,
  fillEmptyVariables,
  fillEmptyUrl,
  calculateFractionalDifference,
  invalidStepMessage,
  setInvalidStepMessage,
  sanitizeFilesystemName,
};

// A v2 spec: every v2 step names its action in `action`, and no v3 step has
// that key. validate() accepts one by converting it, but a portable host runs,
// shows, and confirms the steps as written, so it takes v3 only.
export const isLegacySpec = (spec: any): boolean =>
  Array.isArray(spec?.tests) &&
  spec.tests.some((test: any) => Array.isArray(test?.steps) && test.steps.some((step: any) => step && typeof step === "object" && "action" in step));
export const LEGACY_SPEC =
  "Couldn't run the spec: it's a v2 spec, and only v3 specs run here. Write each step as `{ \"<action>\": … }`, such as `{ \"httpRequest\": { … } }`, instead of with an `action` key.";

// Whether a `runOn` list limits where a test runs. An entry that sets none of
// these is just the default context, which any host is.
export const limitsContexts = (runOn: any): boolean =>
  Array.isArray(runOn) && runOn.some((entry) => ["platforms", "browsers", "device", "requires", "matrix"].some((key) => entry?.[key] !== undefined));

// Replace characters that are invalid in filenames on Windows (and often
// problematic on other platforms) with `_`. Keeps dots, hyphens, and
// alphanumerics untouched so names stay recognizable. Also rejects leading
// dots that could turn the file into a traversal segment.
function sanitizeFilesystemName(name: string, fallback: string): string {
  if (!name || name === "." || name === "..") return fallback;
  // Control chars 0x00-0x1f + Windows reserved: < > : " / \ | ? *
  const cleaned = name.replace(/[\x00-\x1f<>:"/\\|?*]/g, "_");
  // After replacement, guard against all-dots or empty results.
  if (!cleaned || /^\.+$/.test(cleaned)) return fallback;
  return cleaned;
}

// What an action reports when its step doesn't validate (ADR 01195). The Node
// runner registers its schema-aware summary; a host without the bundled
// schemas gets the first sentence alone.
let invalidStepImpl: (step: any) => string = () => "Couldn't run the step: its definition isn't valid.";
function setInvalidStepMessage(fn: (step: any) => string): void {
  invalidStepImpl = fn;
}
function invalidStepMessage(step: any): string {
  return invalidStepImpl(step);
}

// Roll child results up to a parent result: FAIL > WARNING > all-SKIPPED >
// PASS. An empty list rolls up to SKIPPED (vacuously "all children skipped").
function rollUpResults(children: Array<{ result?: string }>): string {
  if (children.some((child) => child.result === "FAIL")) return "FAIL";
  if (children.some((child) => child.result === "WARNING")) return "WARNING";
  if (children.every((child) => child.result === "SKIPPED")) return "SKIPPED";
  return "PASS";
}

// Roll up an action's verification ASSERTIONS to a step status. Unlike
// `rollUpResults`, an empty (or falsy) assertion set rolls up to PASS, not
// SKIPPED: zero applicable assertions plus successful EXECUTION is a PASS (the
// action did its work, there was simply nothing to verify). Use this — not
// `rollUpResults` — wherever an action's `assertions` array may legitimately be
// empty (click/type/dragAndDrop/runBrowserScript). Actions that always emit at
// least one record stay on `rollUpResults`.
function rollUpAssertions(
  assertions?: Array<{ result?: string }> | null
): string {
  if (!assertions || assertions.length === 0) return "PASS";
  return rollUpResults(assertions);
}

function isRelativeUrl(url: string) {
  try {
    new URL(url);
    // If no error is thrown, it's a complete URL
    return false;
  } catch (error) {
    // If URL constructor throws an error, it's a relative URL
    return true;
  }
}

/**
 * Request headers as an object. The schema's string form has one
 * `Name: value` header per line; a line splits on its first colon, since values
 * hold colons (URLs, times), and a line without a name or a value is skipped.
 */
function parseHeaders(headers: Record<string, string> | string | undefined): Record<string, string> {
  if (typeof headers !== "string") return headers ?? {};
  const out: Record<string, string> = {};
  for (const line of headers.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key && value) out[key] = value;
  }
  return out;
}

function appendQueryParams(
  url: string,
  params: Record<string, unknown> | undefined | null
): string {
  if (!params || typeof params !== "object" || Array.isArray(params)) return url;
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null
  );
  if (entries.length === 0) return url;

  // Split off the fragment so new params land before it, not inside.
  const hashIdx = url.indexOf("#");
  const fragment = hashIdx >= 0 ? url.slice(hashIdx) : "";
  const base = hashIdx >= 0 ? url.slice(0, hashIdx) : url;

  const queryIdx = base.indexOf("?");
  const pathAndAuthority = queryIdx >= 0 ? base.slice(0, queryIdx) : base;
  const existingQuery = queryIdx >= 0 ? base.slice(queryIdx + 1) : "";

  // Walk the existing query and drop only the segments whose key collides
  // with a new entry; everything else is preserved byte-for-byte. Then
  // append the new pairs (encoded fresh). This avoids re-encoding any
  // non-colliding pair — `URLSearchParams.toString()` would otherwise
  // normalize `+` for spaces and percent-encode `:` / `,` etc., which
  // breaks signed URLs and strict backends. New params always go through
  // encodeURIComponent so callers can pass arbitrary strings.
  const newKeys = new Set(entries.map(([k]) => k));
  const preservedSegments = existingQuery
    ? existingQuery.split("&").filter((segment) => {
        if (!segment) return false;
        const eqIdx = segment.indexOf("=");
        const rawKey = eqIdx >= 0 ? segment.slice(0, eqIdx) : segment;
        let decodedKey: string;
        try {
          decodedKey = decodeURIComponent(rawKey);
        } catch {
          decodedKey = rawKey;
        }
        return !newKeys.has(decodedKey);
      })
    : [];
  const newPairs = entries.map(
    ([k, v]) =>
      `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`
  );

  const query = [...preservedSegments, ...newPairs].join("&");
  return pathAndAuthority + (query ? "?" + query : "") + fragment;
}

// Strip query string and fragment from a URL for display/logging. S3
// pre-signed URLs carry tokens/signatures in the query; leaking them into
// step descriptions, debug logs, or result outputs exposes credentials.
// The full URL with query is still used for the fetch itself — only the
// *reported* form is redacted.
function redactUrlForOutput(value: string): string {
  try {
    const url = new URL(value);
    url.search = "";
    url.hash = "";
    // `toString()` re-serializes userinfo, so a basic-auth URL would publish
    // its password alongside the host. These strings land in step descriptions,
    // warnings, reports and CI logs, so clear both before serializing.
    url.password = "";
    url.username = "";
    return url.toString();
  } catch {
    const stripped = value.split("?")[0].split("#")[0];
    // Nothing parsed this, so match the authority textually: userinfo sits
    // between `//` and the first `/`. `[^/]*` cannot cross that boundary, so it
    // stops at the last `@` of the authority and leaves a later `@` in the path
    // alone.
    return stripped.replace(
      /^((?:[a-zA-Z][a-zA-Z0-9+.-]*:)?\/\/)[^/]*@/,
      "$1"
    );
  }
}

// Pure predicate: would `log(config, level, ...)` actually print at this
// config.logLevel? Exported so hot call sites can GUARD expensive message
// construction (e.g. `JSON.stringify(bigObject, null, 2)`) behind a cheap
// check — the stringify then only runs when the message would be printed.
// `log` itself delegates to this so the level policy has a single source of
// truth and can never drift from the guard.
function logLevelEnabled(config: any, level: string): boolean {
  // Default an undefined/empty logLevel to "info" (parity with src/utils.ts#log,
  // which already defaults to info). Without this fallback none of the branches
  // below match an undefined logLevel, so the 2-arg `log(message, level)` form —
  // which resets config to {} — silently dropped EVERY message, swallowing the
  // error/warning logs emitted at 2-arg call sites in expressions.ts. An explicit
  // level such as "silent" is preserved, so intentional silencing still
  // suppresses all output. Defaulting here (rather than in `log`) keeps the guard
  // predicate and `log` as a single source of truth for the level policy.
  const currentLevel = config.logLevel || "info";
  if (currentLevel === "error" && level === "error") return true;
  if (
    currentLevel === "warning" &&
    (level === "error" || level === "warning")
  )
    return true;
  if (
    currentLevel === "info" &&
    (level === "error" || level === "warning" || level === "info")
  )
    return true;
  if (
    currentLevel === "debug" &&
    (level === "error" ||
      level === "warning" ||
      level === "info" ||
      level === "debug")
  )
    return true;
  return false;
}

function logLabel(config: any, level: string): string {
  if (config?.logLevel === "debug") {
    return `${new Date().toISOString()} (${level.toUpperCase()}) `;
  }
  if (level === "warning") return "Warning: ";
  if (level === "error") return "Error: ";
  return "";
}

async function log(config: any, level: string, message?: any) {
  if (message === undefined) {
    // 2-arg form: log(message, level)
    message = config;
    config = {};
  }
  const logLevelMatch = logLevelEnabled(config, level);

  if (logLevelMatch) {
    // stdout is for results. Labels and timestamps appear only at debug level.
    const label = logLabel(config, level);
    // The host prints; values are masked on the way (ADR 01178).
    const diag = (line: string) => getHost().log?.(level, maskString(line));
    if (typeof message === "string") {
      diag(`${label}${message}`);
    } else if (typeof message === "object") {
      if (label) diag(label.trimEnd());
      // Masked before stringifying, so keys and escaped forms mask too (ADR 01178).
      diag(JSON.stringify(maskDeep(message), null, 2));
    }
  }
}

// Where a step's request body had a whole-string `$VAR` or `{{...}}`, by step. Once
// substituted, its text looks like any the author wrote, and only a variable's
// may take the type an OpenAPI schema asks for (httpRequest.ts).
const bodyVariables = new WeakMap<object, string[][]>();
export const bodyVariablesOf = (step: any): string[][] => bodyVariables.get(step) ?? [];
export function noteBodyVariables(step: any, isExpression: (value: any) => boolean = () => false): void {
  const paths: string[][] = [];
  const walk = (value: any, at: string[]) => {
    if (at.length && (isWholeVariable(value) || isExpression(value))) paths.push(at);
    else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) walk(item, [...at, key]);
  };
  walk(step?.httpRequest?.request?.body, []);
  if (paths.length) bodyVariables.set(step, paths);
}

// Env-var reference matcher for replaceEnvs, hoisted to module scope so it is
// compiled ONCE rather than per string node on every recursive walk. The
// trailing `(?![a-zA-Z0-9_$])` guard means a `$NAME$` token (a dollar on BOTH
// sides — the `$KEY$` special-key / device-key sentinel vocabulary, e.g.
// `$HOME$`, `$ENTER$`) is never treated as an env-var reference. Without it,
// `$HOME$` matched the `$HOME` prefix and — on any host where $HOME is set
// (every Unix box) — got rewritten to the home path, corrupting the sentinel.
// A real env ref is `$NAME` NOT followed by another `$` (or word char).
// Safe to share: used only via `String.prototype.match`, which does not rely
// on or leave mutated `lastIndex` state.
const ENV_VAR_REGEX = /\$[a-zA-Z0-9_]+(?![a-zA-Z0-9_$])/g;

// `expanding` names the variables whose values this call is inside, so one that
// refers to itself, directly or through others, throws instead of never ending.
function replaceEnvs(stringOrObject: any, expanding: string[] = []): any {
  if (!stringOrObject) return stringOrObject;
  if (typeof stringOrObject === "object") {
    // Iterate through object and recursively resolve variables
    Object.keys(stringOrObject).forEach((key) => {
      if (key === "__proto__" || key === "constructor" || key === "prototype") return;
      // Resolve all variables in key value
      stringOrObject[key] = replaceEnvs(stringOrObject[key], expanding);
    });
  } else if (typeof stringOrObject === "string") {
    const matches = stringOrObject.match(ENV_VAR_REGEX);
    // If no matches, return string
    if (!matches) return stringOrObject;
    // Iterate matches
    matches.forEach((match) => {
      // Check if is declared variable. Own properties only: `$__proto__` or
      // `$constructor` would otherwise read the env's inherited members.
      const name = match.substring(1);
      const env = getHost().env;
      let value: any = Object.hasOwn(env, name) ? env[name] : undefined;
      noteVariableReference(name);
      if (value) {
        if (expanding.includes(name)) throw new Error(`Couldn't expand the variable \`${name}\`: its value refers back to itself.`);
        // A substituted value is masked in output (ADR 01178).
        registerEnvValue(name, value);
        // If match is the entire string instead of just being a substring, try to convert value to object
        try {
          if (
            match.length === stringOrObject.length &&
            typeof JSON.parse(value) === "object"
          ) {
            value = JSON.parse(value);
          }
        } catch {}
        // Attempt to load additional variables in value
        value = replaceEnvs(value, [...expanding, name]);
        // Replace match with variable value
        if (typeof value === "string") {
          // Replace match with value. Supports whole- and sub-string matches.
          // A function replacer inserts `$&`, `$$`, etc. in the value literally.
          stringOrObject = stringOrObject.replace(match, () => value);
        } else if (typeof value === "object") {
          // If value is an object, replace match with object
          stringOrObject = value;
        }
      }
    });
  }
  return stringOrObject;
}

// Each `$NAME` whose variable is empty, as empty text. replaceEnvs leaves them.
function fillEmpty(value: any, env: Record<string, string | undefined>): any {
  if (typeof value === "string") {
    return value.replace(ENV_VAR_REGEX, (match) => (Object.hasOwn(env, match.slice(1)) && env[match.slice(1)] === "" ? "" : match));
  }
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      value[key] = fillEmpty(value[key], env);
    }
  }
  return value;
}

/**
 * A URL with its empty variables filled, unless that changes its host (ADR
 * 01304): `$API_URL/orders` would go to the config's origin, or to a host named
 * `orders`. The URL parser says what the host is, as it does for the request.
 */
function fillEmptyUrl(url: string, env: Record<string, string | undefined>): string {
  const filled = fillEmpty(url, env);
  const hostOf = (text: string) => {
    try {
      return new URL(text.includes("://") ? text : `https://${text}`).host;
    } catch {
      return undefined;
    }
  };
  return hostOf(url) !== undefined && hostOf(url) === hostOf(filled) ? filled : url;
}

// Fill the empty variables in what a request sends and expects (ADR 01304).
// Other actions keep `$NAME`, since a check such as `find: "$NAME"` would pass
// on nothing. So does a file path.
function fillEmptyVariables(http: any): void {
  const env = getHost().env;
  if (typeof http?.url === "string") http.url = fillEmptyUrl(http.url, env);
  for (const key of ["request", "response"]) if (http?.[key]) http[key] = fillEmpty(http[key], env);
}

/**
 * Calculates the fractional difference between two strings using Levenshtein distance.
 * @param {string} text1 - First string to compare
 * @param {string} text2 - Second string to compare
 * @returns {number} Fractional difference between 0 and 1, where 0 means identical
 *                   and 1 means completely different. Compare against maxVariation
 *                   thresholds directly (e.g., 0.1 for 10% tolerance).
 */
function calculateFractionalDifference(text1: string, text2: string) {
  const distance = llevenshteinDistance(text1, text2);
  const maxLength = Math.max(text1.length, text2.length);
  if (maxLength === 0) return 0; // Both strings are empty
  const fractionalDiff = distance / maxLength;
  return fractionalDiff;
}

/** Waits `ms`, or until `signal` aborts. One timer holds at most 2^31 - 1 ms, and a longer one fires at once. */
export async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  for (let left = ms; left > 0 && !signal?.aborted; left -= 2 ** 31 - 1) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, Math.min(left, 2 ** 31 - 1));
      signal?.addEventListener("abort", done);
    });
  }
}

function llevenshteinDistance(s: string, t: string) {
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const arr: number[][] = [];

  for (let i = 0; i <= t.length; i++) {
    arr[i] = [i];
  }

  for (let j = 0; j <= s.length; j++) {
    arr[0][j] = j;
  }

  for (let i = 1; i <= t.length; i++) {
    for (let j = 1; j <= s.length; j++) {
      arr[i][j] = Math.min(
        arr[i - 1][j] + 1, // deletion
        arr[i][j - 1] + 1, // insertion
        arr[i - 1][j - 1] + (s[j - 1] === t[i - 1] ? 0 : 1) // substitution
      );
    }
  }

  return arr[t.length][s.length];
}
