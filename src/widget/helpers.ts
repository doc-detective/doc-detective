// Pure helpers for the <doc-detective-run> element: no DOM, so they unit-test in Node.
import { serializeParams } from "./browserHost.js";
import { parseHeaders } from "../core/portable/helpers.js";
import { isWholeVariable } from "../common/src/normalize/helpers.js";

// A `$VAR` reference, as the runner substitutes it, but not a `$$meta.value`.
const VARIABLE = /(?<!\$)\$([A-Za-z0-9_]+)/g;

function strings(value: any, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (value && typeof value === "object") for (const item of Object.values(value)) strings(item, out);
  return out;
}

/**
 * The variables a reader must supply: each `$VAR` the spec's string values
 * reference, in order, minus the names an earlier step's `variables` sets.
 * A step behind a test or step `if` may not run, so what it sets still counts.
 */
export function collectVariables(spec: any): string[] {
  const found = new Set<string>();
  const set = new Set<string>();
  // Guards run before any step, so nothing a step sets can satisfy them.
  for (const guard of [spec?.if, ...(spec?.tests ?? []).map((test: any) => test?.if)]) {
    for (const text of strings(guard)) for (const [, name] of text.matchAll(VARIABLE)) found.add(name);
  }
  for (const test of spec?.tests ?? []) {
    for (const step of test?.steps ?? []) {
      for (const text of strings(step)) {
        for (const [, name] of text.matchAll(VARIABLE)) if (!set.has(name)) found.add(name);
      }
      if (test?.if === undefined && step?.if === undefined) for (const name of Object.keys(step?.variables ?? {})) set.add(name);
    }
  }
  return [...found];
}

/** Whether a loaded spec is YAML: by the `src` extension, or by its Content-Type. */
export function isYamlSource(src: string | null | undefined, contentType: string | null | undefined): boolean {
  return (!!src && /\.ya?ml(\?|#|$)/i.test(src)) || /\byaml\b/i.test(contentType ?? "");
}

// Wider than masking.ts's SECRET_NAME on purpose: this list only decides which
// inputs a reader types into as a password field. The CLI's export masking is
// unchanged by it; widen SECRET_NAME there separately if that's wanted.
const SECRET_WORDS = new Set([
  "key", "apikey", "token", "secret", "password", "passwd", "pwd", "pass", "passphrase", "auth", "authorization",
  "bearer", "credential", "credentials", "cookie", "session", "private", "signature",
]);

/**
 * Whether a variable name looks like it holds a secret. The name splits into
 * words on `_`, `-`, `.`, digits, and case changes (`APIKey` is `api`, `key`),
 * and a whole word must match, so `monkey` and `authority` don't. A word that
 * ends in a run-together secret word (`APIKEY`, `PRIVATEKEY`, `apitoken`) matches too.
 * Fails safe: `marketKey` counts as secret, since `key` is a whole word.
 */
export const isSecretName = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .some((word) => SECRET_WORDS.has(word) || /(?:(?:api|access|private|secret)key|secret|password|token)$/.test(word));

const MASK = "••••••";

// A deep copy of `value` with each `[text, replacement]` pair replaced in its
// strings and numbers, longest text first and in one pass: one secret inside another
// leaves no fragment, and a replacement is never replaced again.
function replaceDeep(value: any, pairs: Array<[string, string]>): any {
  const live = pairs.filter(([text]) => text).sort((a, b) => b[0].length - a[0].length);
  if (!live.length) return value;
  const pattern = new RegExp(live.map(([text]) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const lookup = new Map(live);
  const walk = (item: any): any => {
    if (typeof item === "string") return item.replace(pattern, (match) => lookup.get(match)!);
    // A number shows as its digits, so it's masked as text, and becomes a string only when it holds a secret.
    if (typeof item === "number") {
      const text = String(item);
      const replaced = text.replace(pattern, (match) => lookup.get(match)!);
      return replaced === text ? item : replaced;
    }
    if (Array.isArray(item)) return item.map(walk);
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, walk(v)]));
    return item;
  };
  return walk(value);
}

/** A copy of `value` with every non-empty secret string replaced by a mask. */
export function maskSecrets(value: any, secrets: string[]): any {
  return replaceDeep(value, secrets.map((secret) => [secret, MASK]));
}

const quote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;

/**
 * An httpRequest step as a curl command. Secret values in `secrets` (name →
 * value) are written back as `$NAME`, so the copied command never holds them.
 */
export function toCurl(httpRequest: any, secrets: Record<string, string | undefined> = {}): string {
  // Secrets become `$NAME` first, so no encoded or quoted form of one survives.
  const pairs = Object.entries(secrets).map(([name, value]): [string, string] => [value ?? "", `$${name}`]);
  const req = replaceDeep(typeof httpRequest === "string" ? { url: httpRequest } : httpRequest, pairs);
  const method = String(req.method ?? "get").toUpperCase();
  const params = req.request?.parameters;
  const query = params ? serializeParams(params) : "";
  const base = String(req.url ?? "");
  const url = query ? `${base}${base.includes("?") ? "&" : "?"}${query}` : base;
  const parts = [method === "GET" ? `curl ${quote(url)}` : `curl -X ${method} ${quote(url)}`];
  const headers = { ...parseHeaders(req.request?.headers) };
  // The browser drops a GET or HEAD body, and sends an object body as JSON.
  const body = method === "GET" || method === "HEAD" ? undefined : req.request?.body;
  const json = body !== null && typeof body === "object";
  if (json && !Object.keys(headers).some((name) => name.toLowerCase() === "content-type")) headers["Content-Type"] = "application/json";
  for (const [name, value] of Object.entries(headers)) parts.push(`-H ${quote(`${name}: ${value}`)}`);
  if (body !== undefined && body !== "") parts.push(`--data ${quote(json ? JSON.stringify(body) : String(body))}`);
  return parts.join(" \\\n  ");
}

/**
 * The httpRequest steps that write data: any method but GET, HEAD or OPTIONS.
 * An OpenAPI step sends its operation's method, whatever the step says, so
 * `methodOf` looks it up; one it can't find is listed with no method.
 */
export function writeSteps(
  spec: any,
  methodOf: (httpRequest: any, test: any) => string | undefined = () => undefined,
  // The reader's input values, so the confirmation shows the URLs that will run.
  env: Record<string, string | undefined> = {}
): Array<{ method: string; url: string }> {
  const fill = (url: any) =>
    typeof url === "string" ? url.replace(VARIABLE, (whole, name) => (env[name] ? env[name]! : whole)) : url;
  const writes = [];
  for (const test of spec?.tests ?? []) {
    for (const step of test?.steps ?? []) {
      const req = step?.httpRequest;
      // A whole-variable request can hold any request, a write included.
      if (isWholeVariable(req)) writes.push({ method: "", url: req });
      if (!req || typeof req === "string") continue;
      const url = req.url ?? (typeof req.openApi === "string" ? req.openApi : req.openApi?.operationId);
      const method = (req.openApi ? methodOf(req, test) ?? "" : String(req.method ?? "get")).toUpperCase();
      if (!["GET", "HEAD", "OPTIONS"].includes(method)) writes.push({ method, url: fill(url) });
    }
  }
  return writes;
}

/**
 * The method of `openApi.operationId`, from the description httpRequest uses:
 * the one named `openApi.name`, else the first that has the operation.
 */
export function operationMethod(definitions: any[], openApi: { name?: string; operationId?: string }): string | undefined {
  for (const entry of definitions) {
    if (openApi.name && entry.name !== openApi.name) continue;
    for (const item of Object.values<any>(entry.definition?.paths ?? {})) {
      for (const [method, operation] of Object.entries<any>(item ?? {})) {
        if (operation?.operationId === openApi.operationId) return method;
      }
    }
  }
  return undefined;
}
