// Pure helpers for the <doc-detective-run> element: no DOM, so they unit-test in Node.
import { serializeParams } from "./browserHost.js";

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
      for (const name of Object.keys(step?.variables ?? {})) set.add(name);
    }
  }
  return [...found];
}

export const isSecretName = (name: string) => /key|token|secret|password|auth/i.test(name);

const MASK = "••••••";

/** A copy of `value` with every non-empty secret string replaced by a mask. */
export function maskSecrets(value: any, secrets: string[]): any {
  const live = secrets.filter(Boolean);
  if (!live.length) return value;
  const walk = (item: any): any => {
    if (typeof item === "string") return live.reduce((text, secret) => text.split(secret).join(MASK), item);
    if (Array.isArray(item)) return item.map(walk);
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, walk(v)]));
    return item;
  };
  return walk(value);
}

const quote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;

/**
 * An httpRequest step as a curl command. Secret values in `secrets` (name →
 * value) are written back as `$NAME`, so the copied command never holds them.
 */
export function toCurl(httpRequest: any, secrets: Record<string, string | undefined> = {}): string {
  const req = typeof httpRequest === "string" ? { url: httpRequest } : httpRequest;
  const method = String(req.method ?? "get").toUpperCase();
  const params = req.request?.parameters;
  const query = params ? serializeParams(params) : "";
  const base = String(req.url ?? "");
  const url = query ? `${base}${base.includes("?") ? "&" : "?"}${query}` : base;
  const parts = [method === "GET" ? `curl ${quote(url)}` : `curl -X ${method} ${quote(url)}`];
  for (const [name, value] of Object.entries(req.request?.headers ?? {})) parts.push(`-H ${quote(`${name}: ${value}`)}`);
  const body = req.request?.body;
  if (body !== undefined && body !== "") parts.push(`--data ${quote(typeof body === "string" ? body : JSON.stringify(body))}`);
  let curl = parts.join(" \\\n  ");
  for (const [name, value] of Object.entries(secrets)) if (value) curl = curl.split(value).join(`$${name}`);
  return curl;
}

/** The httpRequest steps that write data: any method but GET, HEAD or OPTIONS. */
export function writeSteps(spec: any): Array<{ method: string; url: string }> {
  const writes = [];
  for (const test of spec?.tests ?? []) {
    for (const step of test?.steps ?? []) {
      const req = step?.httpRequest;
      if (!req || typeof req === "string") continue;
      const method = String(req.method ?? "get").toUpperCase();
      if (!["GET", "HEAD", "OPTIONS"].includes(method)) writes.push({ method, url: req.url });
    }
  }
  return writes;
}
