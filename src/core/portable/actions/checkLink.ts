import { sleep } from "../helpers.js";
import { validate } from "../../../common/src/validate.js";
import {
  isRelativeUrl,
  appendQueryParams,
  parseHeaders,
  redactUrlForOutput,
  invalidStepMessage,
} from "../helpers.js";
import { getHost, type Host } from "../host.js";
import {
  buildConditionContext,
  evaluateImplicitAssertions,
} from "../../routing.js";
import type { ImplicitAssertionSpec } from "../../routing.js";

export { checkLink };

// Node host only. Most of these are forbidden headers that fetch() drops in a
// browser, so a browser host sends none of them (see `checkLink` below).
const DEFAULT_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Accept-Encoding": "gzip, deflate, br",
  "Upgrade-Insecure-Requests": "1",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-User": "?1",
  "Sec-Ch-Ua": '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
  "Sec-Ch-Ua-Mobile": "?0",
  "Sec-Ch-Ua-Platform": '"Windows"',
};

// Initial request plus up to 3 retries, producing sleeps of 1s, 2s, 4s.
const MAX_ATTEMPTS = 4;
const DEFAULT_BASE_BACKOFF_MS = 1000;
let baseBackoffMs = DEFAULT_BASE_BACKOFF_MS;
const MAX_RETRY_AFTER_MS = 10000;

// Internal test seam, not a user-facing knob: the package `exports` map keeps
// deep imports out of reach. The mocha root hook (test/hooks.js) shrinks the
// base so retry tests don't sleep 1s + 2s + 4s each (ADR 01121). Called with no
// argument it restores the product default. Returns the previous value.
export function _setBaseBackoffMsForTests(
  ms: number = DEFAULT_BASE_BACKOFF_MS
): number {
  const prev = baseBackoffMs;
  baseBackoffMs = ms;
  return prev;
}

function mergeHeaders(
  userHeaders: Record<string, string> | string | undefined,
  defaults: Record<string, string>
): Record<string, string> {
  const merged: Record<string, string> = { ...defaults };
  const parsed = parseHeaders(userHeaders);
  // Case-insensitive override: strip any default with the same name (any casing)
  for (const userKey of Object.keys(parsed)) {
    const lower = userKey.toLowerCase();
    for (const existingKey of Object.keys(merged)) {
      if (existingKey.toLowerCase() === lower) delete merged[existingKey];
    }
    merged[userKey] = parsed[userKey];
  }
  return merged;
}

function parseRetryAfter(value: unknown): number | null {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (typeof candidate !== "string" && typeof candidate !== "number") return null;
  const str = String(candidate).trim();
  if (!str) return null;
  const seconds = Number(str);
  if (Number.isFinite(seconds)) {
    return Math.max(0, Math.min(seconds * 1000, MAX_RETRY_AFTER_MS));
  }
  const date = Date.parse(str);
  if (!Number.isNaN(date)) {
    return Math.max(0, Math.min(date - Date.now(), MAX_RETRY_AFTER_MS));
  }
  return null;
}

function shouldRetry(statusCode: number | null): boolean {
  if (statusCode === null) return false;
  return statusCode === 429 || statusCode >= 500;
}

type AttemptResult = {
  statusCode: number | null;
  retryAfter: number | null;
  errorCode?: string;
};

async function attemptRequest(
  host: Host,
  method: "get" | "head",
  url: string,
  headers: Record<string, string>,
  timeout: number
): Promise<AttemptResult> {
  try {
    const res = await host.http({
      method,
      url,
      headers,
      timeout,
      maxRedirects: 5,
      validateStatus: () => true,
    });
    const retryAfter = parseRetryAfter(
      res.headers?.["retry-after"] ?? res.headers?.["Retry-After"]
    );
    return { statusCode: res.status, retryAfter };
  } catch (error: any) {
    if (error?.response?.status) {
      return {
        statusCode: error.response.status,
        retryAfter: parseRetryAfter(
          error.response.headers?.["retry-after"] ??
            error.response.headers?.["Retry-After"]
        ),
      };
    }
    return { statusCode: null, retryAfter: null, errorCode: error?.code };
  }
}

// `step` is the effective step (ADR 01167): checkLink is an object, and its
// defaults, including the `statusCodes` list, are filled.
async function checkLink({ config, step, host = getHost(), signal }: { config: any; step: any; host?: Host; signal?: AbortSignal }) {
  let result: any = { status: "PASS", description: "Checked link." };

  const relative = isRelativeUrl(step.checkLink.url);

  // Set origin for relative URLs
  if (relative) {
    if (!step.checkLink.origin && !config.origin) {
      result.status = "FAIL";
      result.description =
        `Couldn't check the link: ${redactUrlForOutput(step.checkLink.url)} is relative, and there's no \`origin\` to join it to. Set \`origin\` in the step or the config.`;
      return result;
    }
    step.checkLink.origin = step.checkLink.origin || config.origin;
    // If there isn't the necessary slash, add it
    if (
      !step.checkLink.origin.endsWith("/") &&
      !step.checkLink.url.startsWith("/")
    ) {
      step.checkLink.origin += "/";
    }
    step.checkLink.url = step.checkLink.origin + step.checkLink.url;
  }

  // config.originParams only apply to URLs resolved against an origin;
  // step.checkLink.params applies regardless so per-step params on absolute
  // URLs aren't silently dropped.
  //
  // Apply each source in a separate pass instead of pre-merging via
  // object spread. Spreading would convert an accidentally-array-shaped
  // input (e.g. `originParams: ["x"]`) into `{0: "x"}`, sneaking past
  // appendQueryParams's `Array.isArray` guard. Two passes route each
  // source through the guard independently. Step wins on collision
  // because the second pass dedupes against the first.
  if (relative) {
    step.checkLink.url = appendQueryParams(
      step.checkLink.url,
      config.originParams
    );
  }
  step.checkLink.url = appendQueryParams(
    step.checkLink.url,
    step.checkLink.params
  );

  // Make sure there's a protocol
  if (step.checkLink.url && !step.checkLink.url.includes("://"))
    step.checkLink.url = "https://" + step.checkLink.url;

  // Validate step payload
  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }
  // Accept coerced and defaulted values
  step = isValidStep.object;

  // A browser sends its own headers. Impersonating one there would add
  // headers CORS doesn't safelist, and a preflight the link may not answer.
  const headers = mergeHeaders(step.checkLink.headers, host.name === "browser" ? {} : DEFAULT_HEADERS);
  const url = step.checkLink.url;
  const timeout: number = step.checkLink.timeout;

  const acceptedCodes: number[] = step.checkLink.statusCodes;
  const isAccepted = (code: number | null) =>
    code !== null && acceptedCodes.indexOf(code) >= 0;

  // Attempt GET with bounded retry on 429/5xx, honoring Retry-After.
  // Short-circuit retries if the response is already an accepted status code.
  let last: AttemptResult = { statusCode: null, retryAfter: null };
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    last = await attemptRequest(host, "get", url, headers, timeout);
    if (isAccepted(last.statusCode)) break;
    if (!shouldRetry(last.statusCode)) break;
    if (attempt < MAX_ATTEMPTS - 1) {
      const backoff =
        last.retryAfter ?? baseBackoffMs * Math.pow(2, attempt);
      await sleep(backoff, signal);
    }
  }

  // HEAD fallback on final 429/403 when the result is not already accepted.
  // Some WAFs rate-limit HTML GETs but allow HEADs.
  if (
    !isAccepted(last.statusCode) &&
    (last.statusCode === 429 || last.statusCode === 403)
  ) {
    const headResult = await attemptRequest(host, "head", url, headers, timeout);
    if (isAccepted(headResult.statusCode)) {
      last = headResult;
    }
  }

  // Unresolvable URL is an EXECUTION error (no status came back), not an
  // assertion: return FAIL with no assertion records (per the locked ruling),
  // mirroring runShell's treatment of timeouts/spawn failures.
  if (last.statusCode === null) {
    result.status = "FAIL";
    result.description =
      last.errorCode === "ECONNABORTED"
        ? `Couldn't reach ${redactUrlForOutput(url)}: no response within \`timeout\` (${timeout} ms, ECONNABORTED).`
        : `Couldn't reach ${redactUrlForOutput(url)}: the URL isn't valid or doesn't resolve.`;
    return result;
  }

  // Unified assertion model: the single implicit check is a `$$` runtime
  // EXPRESSION evaluated by the shared engine (see runShell.ts for the
  // exemplar). checkLink exposes the resolved status code as a computed output
  // so the spec is a trivial expression over it — and so `$$outputs.statusCode`
  // is referenceable in conditions / custom assertions.
  //
  // statusCode ∈ statusCodes is always applicable (statusCodes is defaulted)
  // and always evaluated (a status came back), so there's no all-SKIPPED
  // ambiguity. The step result is the roll-up the shared engine returns.
  result.outputs = { statusCode: last.statusCode };

  const statusCodePass =
    step.checkLink.statusCodes.indexOf(last.statusCode) >= 0;
  const statusCodeDescription = statusCodePass
    ? `Returned ${last.statusCode}.`
    : `Couldn't match \`statusCodes\`: the link returned ${last.statusCode}, not one of ${JSON.stringify(
        step.checkLink.statusCodes
      )}.`;

  const specs: ImplicitAssertionSpec[] = [
    {
      statement: `$$outputs.statusCode oneOf ${JSON.stringify(
        step.checkLink.statusCodes
      )}`,
      severity: "fail",
    },
  ];

  const ctx = buildConditionContext({ outputs: result.outputs });
  const { assertions, status } = await evaluateImplicitAssertions(specs, ctx);
  result.assertions = assertions;
  result.status = status;
  result.description = statusCodeDescription;

  return result;
}
