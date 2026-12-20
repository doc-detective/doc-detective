// Pure helpers for the <doc-detective-run> element: no DOM, so they unit-test in Node.
import { encodeBody, withParams } from "./browserHost.js";
import { fillEmptyUrl, limitsContexts, parseHeaders } from "../core/portable/helpers.js";
import { isWholeVariable } from "../common/src/normalize/helpers.js";

// A `$VAR` reference, as the runner substitutes it, but not a `$$meta.value`.
const VARIABLE = /(?<!\$)\$([A-Za-z0-9_]+)/g;

function strings(value: any, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (value && typeof value === "object") for (const item of Object.values(value)) strings(item, out);
  return out;
}

// What an OpenAPI step takes from the spec's and the test's `openApi` entries,
// such as a `server` or `headers`: the runner merges an entry into the step.
function openApiFields(spec: any, test: any, step: any): any[] {
  const op = step?.httpRequest?.openApi;
  if (!op || op.descriptionPath) return [];
  const byName = new Map([...(spec?.openApi ?? []), ...(test?.openApi ?? [])].map((entry) => [entry?.name, entry]));
  return [...byName.values()]
    .filter((entry) => entry && (!op.name || entry.name === op.name))
    .map(({ descriptionPath: _path, definition: _definition, ...fields }) => fields);
}

/**
 * The variables a reader must supply: each `$VAR` the spec's string values
 * reference, in order, minus the names an earlier step's `variables` sets.
 * What a step sets still counts when the step may not run here: behind a test or
 * step `if`, in a test `runOn` limits, `unsafe`, or an action a page can't do.
 * So does what a step sets when an earlier step's `goToStep` can jump over it.
 */
export function collectVariables(spec: any): string[] {
  const found = new Set<string>();
  const set = new Set<string>();
  // Guards run before any step, so nothing a step sets can satisfy them.
  for (const guard of [spec?.if, ...(spec?.tests ?? []).map((test: any) => test?.if)]) {
    for (const text of strings(guard)) for (const [, name] of text.matchAll(VARIABLE)) found.add(name);
  }
  for (const test of spec?.tests ?? []) {
    const steps: any[] = test?.steps ?? [];
    const jumps = steps.flatMap((step, from) =>
      ["onPass", "onFail", "onWarning", "onSkip"]
        .flatMap((key) => (Array.isArray(step?.[key]) ? step[key] : []))
        .filter((entry) => entry?.goToStep)
        .map((entry) => ({ from, to: steps.findIndex((target) => target?.stepId === entry.goToStep) }))
    );
    for (const [index, step] of steps.entries()) {
      const jumpedOver = jumps.some(({ from, to }) => from < index && index < to);
      for (const text of strings([step, openApiFields(spec, test, step)])) {
        for (const [, name] of text.matchAll(VARIABLE)) if (!set.has(name)) found.add(name);
      }
      const runs =
        test?.if === undefined && step?.if === undefined && !step?.unsafe && !jumpedOver &&
        !limitsContexts(test?.runOn ?? spec?.runOn) &&
        ["httpRequest", "checkLink", "wait", "loadVariables"].some((action) => step?.[action] !== undefined);
      if (runs) for (const name of Object.keys(step?.variables ?? {})) set.add(name);
    }
  }
  return [...found];
}

// Every condition in a value: what's under an `if`, at any depth.
const conditions = (value: any): any[] =>
  value && typeof value === "object" ? Object.entries(value).flatMap(([key, item]) => (key === "if" ? [item] : conditions(item))) : [];

/**
 * The variables a page's requests send, which go out as the text `$NAME` while
 * they have no value. One that a condition reads may be blank on purpose, and
 * an all-digit one, such as `$5`, is likely a price. A test `runOn` limits and
 * an `unsafe` step are skipped on a page, so they send nothing.
 */
export function neededVariables(spec: any): Set<string> {
  const names = (value: any) => strings(value).flatMap((text) => [...text.matchAll(VARIABLE)].map(([, name]) => name!));
  const optional = new Set(names(conditions(spec)));
  const sent = (spec?.tests ?? []).flatMap((test: any) =>
    (limitsContexts(test?.runOn ?? spec?.runOn) ? [] : test?.steps ?? []).filter((step: any) => !step?.unsafe).flatMap((step: any) => names([step?.httpRequest, step?.checkLink, step?.wait, openApiFields(spec, test, step)]))
  );
  return new Set(sent.filter((name: string) => !optional.has(name) && !/^\d+$/.test(name)));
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

/** Secret values by name. A name has one entry per value it has held. */
export type Secrets = Array<[name: string, value: string]>;

/** Adds the secret-named values `env` holds now to `secrets`, and keeps the ones already there. */
export function noteSecrets(secrets: Secrets, env: Record<string, string | undefined>): Secrets {
  for (const [name, value] of Object.entries(env)) {
    if (value && isSecretName(name) && !secrets.some(([n, v]) => n === name && v === value)) secrets.push([name, value]);
  }
  return secrets;
}

// The fields whose keys the request or the API chose. Every other key is the
// step's or the report's own structure, and stays readable.
const DATA_FIELDS = new Set(["body", "headers", "parameters"]);

// A deep copy of `value` with each `[text, replacement]` pair replaced in its
// strings, numbers, and data keys, longest text first and in one pass: one secret
// inside another leaves no fragment, and a replacement is never replaced again.
function replaceDeep(value: any, pairs: Array<[string, string]>): any {
  const live = pairs.filter(([text]) => text).sort((a, b) => b[0].length - a[0].length);
  if (!live.length) return value;
  const pattern = new RegExp(live.map(([text]) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const lookup = new Map(live);
  const replace = (text: string) => text.replace(pattern, (match) => lookup.get(match)!);
  const walk = (item: any, inData = false): any => {
    if (typeof item === "string") return replace(item);
    // A number shows as its digits, so it's masked as text, and becomes a string only when it holds a secret.
    if (typeof item === "number") {
      const text = String(item);
      const replaced = replace(text);
      return replaced === text ? item : replaced;
    }
    if (Array.isArray(item)) return item.map((entry) => walk(entry, inData));
    if (!item || typeof item !== "object") return item;
    const out = new Map<string, any>();
    for (const [key, entry] of Object.entries(item)) {
      const shown = inData ? replace(key) : key;
      let name = shown;
      // Two keys can read the same once replaced. More mask tells them apart:
      // a number, or anything else, could spell out a secret.
      while (shown !== key && (out.has(name) || Object.hasOwn(item, name))) name += MASK[0];
      out.set(name, walk(entry, inData || DATA_FIELDS.has(key)));
    }
    return Object.fromEntries(out);
  };
  return walk(value);
}

/** A copy of `value` with every secret value replaced by a mask, in the keys of request and response data too. */
export function maskSecrets(value: any, secrets: Secrets): any {
  return replaceDeep(value, secrets.map(([, secret]) => [secret, MASK]));
}

/** A run's report with its secrets masked. Each `result` stays as it is, whatever a secret's text. */
export function maskReport(report: any, secrets: Secrets): any {
  const masked = maskSecrets(report, secrets);
  masked.result = report.result;
  report.tests.forEach((test: any, t: number) => {
    masked.tests[t].result = test.result;
    test.steps.forEach((step: any, s: number) => (masked.tests[t].steps[s].result = step.result));
  });
  return masked;
}

const quote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;

/**
 * An httpRequest step as a curl command. The values in `secrets` are written
 * back as `$NAME`, so the copied command never holds them.
 */
export function toCurl(httpRequest: any, secrets: Secrets = []): string {
  // Secrets become `$NAME` first, so no encoded or quoted form of one survives.
  const pairs = secrets.map(([name, value]): [string, string] => [value, `$${name}`]);
  const req = replaceDeep(typeof httpRequest === "string" ? { url: httpRequest } : httpRequest, pairs);
  const method = String(req.method ?? "get").toUpperCase();
  // An OpenAPI description names the method, and it can hold any text.
  const verb = /^[A-Z]+$/.test(method) ? method : quote(method);
  // The URL as the browser host builds it.
  const url = withParams(String(req.url ?? ""), req.request?.parameters);
  const parts = [method === "GET" ? `curl ${quote(url)}` : `curl -X ${verb} ${quote(url)}`];
  // The headers and body as the browser host sends them.
  const { headers, body: encoded, fields } = encodeBody(method, parseHeaders(req.request?.headers) ?? {}, req.request?.body);
  // curl has no option for a form with no fields, so write one: just its end marker.
  const emptyForm = fields?.length === 0;
  if (emptyForm) headers["Content-Type"] = "multipart/form-data; boundary=empty";
  const body = emptyForm ? "--empty--" : encoded;
  for (const [name, value] of Object.entries(headers)) parts.push(`-H ${quote(`${name}: ${value}`)}`);
  // Not `--data` or `-F`, which read a file when the text starts with `@`.
  if (body) parts.push(`--data-raw ${quote(body)}`);
  for (const [name, value] of fields ?? []) parts.push(`--form-string ${quote(`${name}=${value}`)}`);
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
  // A blank input that a step sets isn't known to be empty when it's sent.
  const set = new Set((spec?.tests ?? []).flatMap((test: any) => test?.steps ?? []).flatMap((step: any) => Object.keys(step?.variables ?? {})));
  const blank = Object.fromEntries(Object.entries(env).filter(([name, value]) => value === "" && !set.has(name)));
  const fill = (url: any) =>
    typeof url === "string" ? fillEmptyUrl(url.replace(VARIABLE, (whole, name) => (env[name] ? env[name]! : whole)), blank) : url;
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
