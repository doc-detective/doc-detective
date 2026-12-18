// The browser Host: a fetch-based stand-in for the axios calls the Node host
// makes. It covers the axios behavior the portable core relies on, per the
// multi-host-runner contract.
import type { Host, HttpRequestConfig, HttpResponse } from "../core/portable/index.js";
import { getOperation, loadDescriptionFromUrl } from "../core/portable/openapi.js";
import { redactUrlForOutput } from "../core/portable/helpers.js";

// axios's query-value encoding: encodeURIComponent, then a few characters kept readable.
const encode = (value: string) =>
  encodeURIComponent(value).replace(/%3A/gi, ":").replace(/%24/g, "$").replace(/%2C/gi, ",").replace(/%20/g, "+");

const isPlainObject = (value: any) => value !== null && typeof value === "object" && !(value instanceof Date) && !Array.isArray(value);

/**
 * `params` as axios's default serializer writes them: an array of plain values
 * as `key[]=a&key[]=b`, anything nested as a bracketed path (`a[b]`, `a[0][b]`),
 * dates as ISO strings, and null or undefined left out. A parameter named `x[]`
 * is an array already, so it gets no second suffix, and one named `x{}` is JSON.
 */
export const serializeParams = (params: Record<string, any>): string =>
  formPairs(params).map(([key, value]) => `${encodeURIComponent(key)}=${encode(value)}`).join("&");

// The fields `params` flattens to. axios names a form body's fields the same way.
function formPairs(params: Record<string, any>): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  const bare = (key: string) => (key.endsWith("[]") ? key.slice(0, -2) : key);
  const visit = (key: string, value: any) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) value.forEach((item, i) => visit(`${key}[${i}]`, item));
    else if (isPlainObject(value)) for (const [sub, item] of Object.entries(value)) visit(`${key}[${bare(sub)}]`, item);
    else pairs.push([key, value instanceof Date ? value.toISOString() : String(value)]);
  };
  for (const [key, value] of Object.entries(params)) {
    if (value && typeof value === "object" && key.endsWith("{}")) visit(key, JSON.stringify(value));
    else if (Array.isArray(value) && (key.endsWith("[]") || value.every((item) => !isPlainObject(item) && !Array.isArray(item)))) {
      for (const item of value) visit(`${bare(key)}[]`, isPlainObject(item) || Array.isArray(item) ? String(item) : item);
    } else visit(value && typeof value === "object" ? bare(key) : key, value);
  }
  return pairs;
}

/**
 * A request's headers and body as axios encodes them: an object as JSON, or as
 * the form its content type names, and unlabeled text as a URL-encoded form.
 * `fields`, set instead of `body`, is a multipart form; its content type is left
 * out, since only the sender knows the boundary. A GET or HEAD body is dropped,
 * as axios's browser adapter does: fetch() throws on one.
 */
export function encodeBody(method: string, given: Record<string, string>, data: any): { headers: Record<string, string>; body?: string; fields?: Array<[string, string]> } {
  const headers = { ...given };
  if (method === "GET" || method === "HEAD" || data === undefined || data === null) return { headers };
  const name = Object.keys(headers).find((key) => key.toLowerCase() === "content-type");
  const type = name ? String(headers[name]).toLowerCase() : "";
  if (typeof data === "object") {
    if (type.includes("application/x-www-form-urlencoded")) return { headers, body: serializeParams(data) };
    if (type.includes("multipart/form-data")) {
      for (const key of Object.keys(headers)) if (key.toLowerCase() === "content-type") delete headers[key];
      return { headers, fields: formPairs(data) };
    }
    if (!name) headers["Content-Type"] = "application/json";
    return { headers, body: JSON.stringify(data) };
  }
  if (type.includes("application/json")) {
    // Text that's JSON already goes as it is; any other is quoted.
    try {
      JSON.parse(data);
      return { headers, body: String(data).trim() };
    } catch {
      return { headers, body: JSON.stringify(data) };
    }
  }
  if (!name && ["POST", "PUT", "PATCH"].includes(method)) headers["Content-Type"] = "application/x-www-form-urlencoded";
  return { headers, body: String(data) };
}

export function withParams(url: string, params?: Record<string, any>): string {
  const query = params ? serializeParams(params) : "";
  if (!query) return url;
  const bare = url.split("#")[0];
  return bare + (bare.includes("?") ? "&" : "?") + query;
}

const failure = (message: string, code: string, response?: HttpResponse) =>
  Object.assign(new Error(message), { code }, response ? { response } : {});

// A description's server may answer and never finish; nothing else ends that read.
const DESCRIPTION_TIMEOUT_MS = 60_000;

/**
 * `maxRedirects` is ignored: fetch follows redirects itself and can't cap them
 * (only "follow", "error" or "manual"), so a browser run follows up to the
 * browser's own limit.
 */
export function createBrowserHost({
  fetch = globalThis.fetch,
  env = {},
  baseUrl = (globalThis as any).document?.baseURI,
}: {
  fetch?: typeof globalThis.fetch;
  env?: Record<string, string | undefined>;
  /** What a relative OpenAPI `descriptionPath` resolves against: the spec's URL, or the page's. */
  baseUrl?: string;
} = {}): Host {
  // An OpenAPI description or $ref, read with the reader's credentials left out, like every request.
  const readText = async (url: string) => {
    let res: Response;
    let text: string;
    try {
      res = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(DESCRIPTION_TIMEOUT_MS) });
      // In the try: the timeout also covers reading the body.
      text = await res.text();
    } catch (err: any) {
      if (err?.name === "TimeoutError" || err?.name === "AbortError")
        throw new Error(`Couldn't read ${redactUrlForOutput(url)}: the server didn't finish answering within ${DESCRIPTION_TIMEOUT_MS / 1000} seconds.`);
      throw new Error(
        `Couldn't read ${redactUrlForOutput(url)}: the request was blocked (often CORS: the server must allow this page's origin) or the server was unreachable.`
      );
    }
    if (!res.ok) throw new Error(`Couldn't read ${redactUrlForOutput(url)}: the server returned ${`${res.status} ${res.statusText}`.trim()}.`);
    // The URL it ended at, after any redirect: relative $refs resolve against it.
    return { text, url: res.url || url };
  };
  // Each description loads once per host, and a host serves one run. So the run
  // sees what its confirmation saw, a failed load included, even if the server
  // answers differently in between.
  const descriptions = new Map<string, Promise<any>>();
  const loadDescription = async (descriptionPath: string) => {
    const url = descriptionPath && new URL(descriptionPath, baseUrl).href;
    let loading = descriptions.get(url);
    if (!loading) {
      loading = loadDescriptionFromUrl(url, readText);
      descriptions.set(url, loading);
    }
    return loading;
  };
  return {
    name: "browser",
    env,
    // For the page's author: why a condition was false, or an expression failed.
    log: (level, message) => {
      if (level === "error" || level === "warning") console[level === "error" ? "error" : "warn"](`doc-detective: ${message}`);
    },
    openApi: {
      loadDescription,
      getOperation,
    },
    async http(req: HttpRequestConfig): Promise<HttpResponse> {
      const method = (req.method ?? "GET").toUpperCase();
      const { headers, body: encoded, fields } = encodeBody(method, req.headers ?? {}, req.data);
      const body = fields ? new FormData() : encoded;
      for (const [key, value] of fields ?? []) (body as FormData).append(key, value);
      let res: Response;
      let text: string;
      try {
        res = await fetch(withParams(req.url, req.params), {
          method,
          headers,
          body,
          credentials: "omit",
          signal: req.timeout ? AbortSignal.timeout(req.timeout) : undefined,
        });
        // In the try: the timeout also covers reading the body.
        text = await res.text();
      } catch (err: any) {
        if (err?.name === "TimeoutError" || err?.name === "AbortError")
          throw failure(`timeout of ${req.timeout}ms exceeded`, "ECONNABORTED");
        throw failure(
          `Couldn't reach ${redactUrlForOutput(req.url)}: the request was blocked (often CORS: the server must allow this page's origin) or the server was unreachable.`,
          "ERR_NETWORK"
        );
      }
      let data: any = text;
      try {
        data = JSON.parse(text);
      } catch {}
      const response: HttpResponse = {
        status: res.status,
        statusText: res.statusText,
        headers: Object.fromEntries([...res.headers].map(([key, value]) => [key.toLowerCase(), value])),
        data,
      };
      const ok = req.validateStatus ?? ((status: number) => status >= 200 && status < 300);
      if (!ok(res.status)) throw failure(`Request failed with status code ${res.status}`, Math.floor(res.status / 100) === 4 ? "ERR_BAD_REQUEST" : "ERR_BAD_RESPONSE", response);
      return response;
    },
  };
}
