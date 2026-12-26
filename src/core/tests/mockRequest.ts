import fs from "node:fs";
import path from "node:path";
import { validate } from "../../common/src/validate.js";
import { log, invalidStepMessage, harToMocks, urlGlobToPattern } from "../utils.js";
import { connectDevTools, createInterceptor } from "./requestInterceptor.js";
import type { Interceptor, Mock } from "./requestInterceptor.js";

export { mockRequest, restoreMocks };

// A driver's live mocks. `answered` counts by `url` and `method` (ADR 01225),
// across the mocks a key has had, so `outputs.matched` covers that key.
type MockState = { interceptor: Interceptor; answered: Map<string, number> };

/**
 * Answer matching browser requests with a fixed response until the test ends.
 * Runs where `hasBidi(browserName)` is true (ADR 01219), which is Chrome only,
 * and intercepts over Chrome's DevTools endpoint (ADR 01257).
 */
async function mockRequest({
  config,
  step,
  driver,
  browserName,
  hasBidi,
  connect = connectDevTools,
}: {
  config: any;
  step: any;
  driver: any;
  browserName?: string;
  hasBidi: (browserName: string | undefined) => boolean;
  connect?: typeof connectDevTools;
}) {
  const result: any = { status: "PASS", description: "Mocked requests.", outputs: {} };

  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }
  const { url, method, response, responses, harPath } = isValidStep.object.mockRequest;
  const label = url ?? harPath;

  // User-facing text names the browser, never the protocol.
  const name = browserName === "webkit" ? "safari" : browserName || "this browser";
  if (!hasBidi(browserName)) {
    result.status = "SKIPPED";
    result.description = `Skipped: \`${name}\` can't mock requests.`;
    return result;
  }

  // Defensive: every session of a BiDi browser has the socket (ADR 01219).
  // Checked before any file read, so this cause wins over a file error.
  if (!driver?.isBidi) {
    result.status = "FAIL";
    result.description = `Couldn't mock requests to \`${label}\` in \`${name}\`: the browser session can't intercept requests.`;
    return result;
  }

  // Each plan is one mock: a method, its responses, and a pattern. A `url` is
  // parsed later, so an unreadable bodyPath wins over a malformed glob.
  let plans: { pattern?: any; method?: string; key: string; responses: any[] }[];
  if (typeof harPath === "string") {
    // Detection resolved the path against the spec; a getRunner() step against cwd.
    const file = path.resolve(harPath);
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      return fail(result, `Couldn't read \`harPath\` \`${file}\`.`);
    }
    let har: any;
    try {
      har = JSON.parse(text);
    } catch {
      // harToMocks turns the undefined into the parse error below.
    }
    let found: ReturnType<typeof harToMocks>;
    try {
      found = harToMocks(har, { url, method });
    } catch {
      // URLPattern rejects a malformed `url` glob, such as an unclosed `(`.
      return fail(result, `Couldn't parse \`url\` pattern \`${url}\`.`);
    }
    if (!found) return fail(result, `Couldn't parse \`harPath\` \`${file}\`: it isn't HAR JSON.`);
    if (found.length === 0) {
      const withMethod = method ? ` with method \`${method}\`` : "";
      return fail(result, `Couldn't find HAR entries matching \`${url ?? "*"}\`${withMethod} in \`${file}\`.`);
    }
    const patterns = found.map((m) => literalPattern(m.url));
    if (patterns.includes(null)) return fail(result, `Couldn't parse a URL in \`harPath\` \`${file}\`.`);
    plans = found.map((m, i) => ({
      pattern: patterns[i],
      method: m.method,
      // Its own namespace: a glob that spells the same URL is a different mock.
      key: `${m.method} har:${m.url}`,
      responses: m.responses,
    }));
  } else {
    plans = [{ method, key: `${method ?? "*"} ${url}`, responses: responses ? [...responses] : [response ?? {}] }];
  }

  for (const plan of plans) {
    for (const [i, entry] of plan.responses.entries()) {
      if (typeof entry.bodyPath !== "string") continue;
      // Detection resolved a spec's bodyPath against the spec file; a step from
      // getRunner() has none, so resolve against the working directory.
      const file = path.resolve(entry.bodyPath);
      try {
        // Bytes, so a binary file survives.
        plan.responses[i] = { ...entry, body: fs.readFileSync(file) };
      } catch {
        return fail(result, `Couldn't read \`bodyPath\` \`${file}\`.`);
      }
    }
  }

  const answered: Map<string, number> = driver.state.mocks?.answered ?? new Map();
  try {
    const mocks = new Map<string, Mock>();
    for (const { key, method, pattern, responses } of plans) {
      let next = 0;
      mocks.set(key, {
        pattern: pattern ?? urlGlobToPattern(url as string),
        method,
        respond() {
          answered.set(key, (answered.get(key) ?? 0) + 1);
          // In order, and then the last one for good (ADR 01242).
          return responses[Math.min(next++, responses.length - 1)];
        },
      });
    }
    if (!driver.state.mocks) {
      const interceptor = createInterceptor(await connect(driver), (message) => log(config, "debug", message));
      driver.state.mocks = { interceptor, answered } satisfies MockState;
    }
    await driver.state.mocks.interceptor.add(mocks);
  } catch (error: any) {
    // The error names protocol internals, so it goes to the debug log and the
    // user sees the cause in words.
    log(config, "debug", `mockRequest ${label}: ${error?.message ?? error}`);
    return fail(
      result,
      `Couldn't mock requests to \`${label}\` in \`${name}\`. The browser refused the request intercept.`
    );
  }
  for (const { key } of plans) log(config, "debug", `Mocking ${key}.`);

  // Summed after every await, so answers that arrived meanwhile count.
  result.outputs.matched = plans.reduce((sum, { key }) => sum + (answered.get(key) ?? 0), 0);
  return result;
}

function fail(result: any, description: string) {
  result.status = "FAIL";
  result.description = description;
  return result;
}

// A URLPattern that matches one URL exactly: `?`, `:` and `*` match themselves.
// `null` for a URL that isn't absolute or doesn't parse.
function literalPattern(url: string) {
  // `[` and `]` too: Node's URLPattern reads them literally today, but an
  // escape is always literal, so no parser change can turn them into syntax.
  const escape = (value: string) => value.replace(/[*:(){}?\[\]+\\]/g, "\\$&");
  if (!URL.canParse(url)) return null;
  const { protocol, hostname, port, pathname, search } = new URL(url);
  return new URLPattern({
    protocol: protocol.slice(0, -1),
    username: "*",
    password: "*",
    hostname: escape(hostname),
    port,
    pathname: escape(pathname),
    search: escape(search.slice(1)),
    hash: "*",
  });
}

// Drop every mock a driver holds. Called when the test ends, before the session
// closes. Chrome removes the intercepts when the connection closes.
async function restoreMocks(driver: any) {
  const mocks: MockState | undefined = driver?.state?.mocks;
  if (!mocks) return;
  mocks.interceptor.close();
  driver.state.mocks = undefined;
}
