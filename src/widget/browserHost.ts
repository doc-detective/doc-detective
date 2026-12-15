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
export function serializeParams(params: Record<string, any>): string {
  const pairs: string[] = [];
  const bare = (key: string) => (key.endsWith("[]") ? key.slice(0, -2) : key);
  const visit = (key: string, value: any) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) value.forEach((item, i) => visit(`${key}[${i}]`, item));
    else if (isPlainObject(value)) for (const [sub, item] of Object.entries(value)) visit(`${key}[${bare(sub)}]`, item);
    else pairs.push(`${encodeURIComponent(key)}=${encode(value instanceof Date ? value.toISOString() : String(value))}`);
  };
  for (const [key, value] of Object.entries(params)) {
    if (value && typeof value === "object" && key.endsWith("{}")) visit(key, JSON.stringify(value));
    else if (Array.isArray(value) && (key.endsWith("[]") || value.every((item) => !isPlainObject(item) && !Array.isArray(item)))) {
      for (const item of value) visit(`${bare(key)}[]`, isPlainObject(item) || Array.isArray(item) ? String(item) : item);
    } else visit(value && typeof value === "object" ? bare(key) : key, value);
  }
  return pairs.join("&");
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
    openApi: {
      loadDescription,
      getOperation,
    },
    async http(req: HttpRequestConfig): Promise<HttpResponse> {
      const headers: Record<string, string> = { ...req.headers };
      const method = (req.method ?? "GET").toUpperCase();
      // fetch() throws on a body with GET or HEAD; axios's browser adapter drops it.
      let body = method === "GET" || method === "HEAD" ? undefined : req.data;
      if (body !== undefined && body !== null && typeof body === "object") {
        body = JSON.stringify(body);
        if (!Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) headers["content-type"] = "application/json";
      }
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
