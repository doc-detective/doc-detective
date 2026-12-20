import http from "node:http";
import assert from "node:assert/strict";
import { checkLink, _setBaseBackoffMsForTests } from "../dist/core/tests/checkLink.js";
import { replaceEnvs } from "../dist/core/utils.js";

let server;
let serverPort;
const requestLog = {};
const flakyCounters = {};
const SLOW_DELAY_MS = 200;

before(async function () {
  const { expect } = await import("chai");
  global.expect = expect;

  // Create a local HTTP server that supports:
  //  - "/<code>" -> returns that status (e.g. /200, /429)
  //  - "/flaky/<id>/<failCount>/<failCode>/<finalCode>" -> returns failCode
  //    the first failCount requests for <id>, then finalCode afterward
  //  - "/retry-after/<id>/<delayMs>" -> returns 429 with Retry-After: <delayMs>ms worth of seconds
  //    the first time for <id>, then 200 afterward. Also records timestamps.
  //  - "/method-sensitive/<id>" -> GET returns 429, HEAD returns 200
  //  - "/echo-headers" -> returns 200 and records headers in requestLog["echo-headers"]
  server = http.createServer((req, res) => {
    const url = req.url;

    if (url.split("?")[0] === "/echo-headers") {
      requestLog["echo-headers"] = { ...req.headers };
      requestLog["echo-headers-url"] = req.url;
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
      return;
    }

    // "/slow/200" -> waits SLOW_DELAY_MS, then returns 200 (query string
    // ignored). The delay is fixed, never read from the request.
    if (url.split("?")[0] === "/slow/200") {
      setTimeout(() => {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("Status 200");
      }, SLOW_DELAY_MS);
      return;
    }

    const flakyMatch = url.match(/^\/flaky\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/);
    if (flakyMatch) {
      const [, id, failCountStr, failCodeStr, finalCodeStr] = flakyMatch;
      const failCount = parseInt(failCountStr, 10);
      const failCode = parseInt(failCodeStr, 10);
      const finalCode = parseInt(finalCodeStr, 10);
      flakyCounters[id] = (flakyCounters[id] || 0) + 1;
      const code = flakyCounters[id] <= failCount ? failCode : finalCode;
      res.writeHead(code, { "Content-Type": "text/plain" });
      res.end(`Status ${code}`);
      return;
    }

    const retryAfterMatch = url.match(/^\/retry-after\/([^/]+)\/(\d+)$/);
    if (retryAfterMatch) {
      const [, id, delayStr] = retryAfterMatch;
      const delayMs = parseInt(delayStr, 10);
      requestLog[`retry-after-${id}`] = requestLog[`retry-after-${id}`] || [];
      requestLog[`retry-after-${id}`].push(Date.now());
      flakyCounters[`ra-${id}`] = (flakyCounters[`ra-${id}`] || 0) + 1;
      if (flakyCounters[`ra-${id}`] === 1) {
        res.writeHead(429, {
          "Content-Type": "text/plain",
          "Retry-After": String(Math.max(1, Math.round(delayMs / 1000))),
        });
        res.end("Status 429");
      } else {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("Status 200");
      }
      return;
    }

    const methodMatch = url.match(/^\/method-sensitive\/([^/]+)$/);
    if (methodMatch) {
      if (req.method === "HEAD") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end();
      } else {
        res.writeHead(429, { "Content-Type": "text/plain" });
        res.end("Status 429");
      }
      return;
    }

    const statusCode = parseInt(url.replace("/", ""), 10) || 200;
    res.writeHead(statusCode, { "Content-Type": "text/plain" });
    res.end(`Status ${statusCode}`);
  });

  await new Promise((resolve) => {
    server.listen(0, () => {
      serverPort = server.address().port;
      resolve();
    });
  });
});

after(function () {
  if (server) server.close();
});

describe("checkLink non-2xx status code regression", function () {
  this.timeout(30000);

  it("should PASS for a 200 response with default statusCodes", async function () {
    const result = await checkLink({
      config: {},
      step: {
        checkLink: { url: `http://localhost:${serverPort}/200` },
      },
    });
    assert.equal(result.status, "PASS");
    assert.match(result.description, /Returned 200/);
  });

  it("should PASS for a 429 response when 429 is in statusCodes", async function () {
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/429`,
          statusCodes: [200, 429],
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 429/);
  });

  it("should FAIL for a 429 response when 429 is NOT in statusCodes", async function () {
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/429`,
          statusCodes: [200],
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /returned 429, not one of \[200\]/);
  });

  it("should PASS for a 403 response when 403 is in statusCodes", async function () {
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/403`,
          statusCodes: [200, 403],
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 403/);
  });

  it("should PASS for a 500 response when 500 is in statusCodes", async function () {
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/500`,
          statusCodes: [200, 500],
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 500/);
  });

  it("should FAIL for unresolvable URL", async function () {
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: "http://this-domain-does-not-exist-12345.invalid",
          statusCodes: [200],
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /isn't valid or doesn't resolve/);
  });

  it("redacts the query string from the unresolvable-URL message", async function () {
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: "http://this-domain-does-not-exist-12345.invalid/?token=abc",
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /isn't valid or doesn't resolve/);
    assert.ok(!result.description.includes("abc"), result.description);
  });
});

describe("checkLink retry, headers, and HEAD fallback", function () {
  this.timeout(30000);

  it("should retry on 429 and PASS when a subsequent attempt returns 200", async function () {
    const id = `retry-${Date.now()}`;
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          // Fail once with 429, then return 200
          url: `http://localhost:${serverPort}/flaky/${id}/1/429/200`,
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 200/);
  });

  it("should retry up to three times (fail-fail-fail-pass sequence succeeds)", async function () {
    const id = `retry3-${Date.now()}`;
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          // Fail three times with 429, then return 200. Must succeed on the 4th attempt.
          url: `http://localhost:${serverPort}/flaky/${id}/3/429/200`,
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 200/);
    assert.equal(flakyCounters[id], 4, `Expected 4 attempts, got ${flakyCounters[id]}`);
  });

  it("should retry on 503 and PASS when a subsequent attempt returns 200", async function () {
    const id = `retry5xx-${Date.now()}`;
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/flaky/${id}/2/503/200`,
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 200/);
  });

  it("should honor Retry-After header when retrying", async function () {
    const id = `ra-${Date.now()}`;
    const delayMs = 1500;
    const start = Date.now();
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/retry-after/${id}/${delayMs}`,
        },
      },
    });
    const elapsed = Date.now() - start;
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    // Retry-After was 1 or 2 seconds (rounded). Elapsed should be >= ~1000ms.
    assert.ok(
      elapsed >= 900,
      `Expected elapsed >= ~1000ms for Retry-After honor, got ${elapsed}ms`
    );
  });

  it("should fall back to HEAD when GET returns 429", async function () {
    const id = `hs-${Date.now()}`;
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/method-sensitive/${id}`,
        },
      },
    });
    assert.equal(
      result.status,
      "PASS",
      `Expected PASS via HEAD fallback but got: ${result.description}`
    );
    assert.match(result.description, /Returned 200/);
  });

  it("should send browser-mimicking default headers", async function () {
    delete requestLog["echo-headers"];
    const result = await checkLink({
      config: {},
      step: {
        checkLink: { url: `http://localhost:${serverPort}/echo-headers` },
      },
    });
    assert.equal(result.status, "PASS");
    const received = requestLog["echo-headers"];
    assert.ok(received, "Expected server to have recorded the request");
    assert.ok(received["sec-fetch-mode"], "Expected Sec-Fetch-Mode header to be sent");
    assert.ok(received["sec-fetch-dest"], "Expected Sec-Fetch-Dest header to be sent");
    assert.ok(received["accept-encoding"], "Expected Accept-Encoding header to be sent");
    assert.ok(received["upgrade-insecure-requests"], "Expected Upgrade-Insecure-Requests header");
    assert.ok(received["sec-ch-ua"], "Expected Sec-Ch-Ua header to be sent");
  });

  it("should send user-supplied headers via object form", async function () {
    delete requestLog["echo-headers"];
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/echo-headers`,
          headers: {
            "X-Doc-Detective-Check": "shared-secret",
            "CF-Access-Client-Id": "test-client.access",
          },
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    const received = requestLog["echo-headers"];
    assert.equal(received["x-doc-detective-check"], "shared-secret");
    assert.equal(received["cf-access-client-id"], "test-client.access");
  });

  it("should drop newline-string header entries with empty values", async function () {
    delete requestLog["echo-headers"];
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/echo-headers`,
          // "X-Empty:" has no value and should be ignored; "X-Kept" should pass through.
          headers: "X-Empty:\nX-Kept: value",
        },
      },
    });
    assert.equal(result.status, "PASS");
    const received = requestLog["echo-headers"];
    assert.equal(received["x-kept"], "value");
    assert.equal(received["x-empty"], undefined, "empty-valued header should be dropped");
  });

  it("should accept user-supplied headers via newline-separated string form", async function () {
    delete requestLog["echo-headers"];
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/echo-headers`,
          headers: "X-Origin-Verify: abc123\nX-Vercel-Protection-Bypass: tok456",
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    const received = requestLog["echo-headers"];
    assert.equal(received["x-origin-verify"], "abc123");
    assert.equal(received["x-vercel-protection-bypass"], "tok456");
  });

  it("should NOT retry when an accepted status code is returned on the first attempt", async function () {
    const id = `accepted-${Date.now()}`;
    const start = Date.now();
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          // Would return 429 three times then 200 — but since 429 is accepted,
          // we should take the first response immediately without backoff.
          url: `http://localhost:${serverPort}/flaky/${id}/3/429/200`,
          statusCodes: [200, 429],
        },
      },
    });
    const elapsed = Date.now() - start;
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 429/);
    // No retry means no 1s backoff. Allow generous slack for slow CI.
    assert.ok(
      elapsed < 800,
      `Expected short-circuit (no retry) but took ${elapsed}ms`
    );
    // And only one request should have hit the server.
    assert.equal(flakyCounters[id], 1, `Expected 1 request, got ${flakyCounters[id]}`);
  });

  it("should coerce non-string header values to strings", async function () {
    delete requestLog["echo-headers"];
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/echo-headers`,
          headers: {
            "X-Numeric": 42,
            "X-Bool": true,
          },
        },
      },
    });
    assert.equal(result.status, "PASS");
    const received = requestLog["echo-headers"];
    assert.equal(received["x-numeric"], "42");
    assert.equal(received["x-bool"], "true");
  });

  it("should let user headers override defaults (case-insensitive)", async function () {
    delete requestLog["echo-headers"];
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/echo-headers`,
          headers: { "user-agent": "custom-ua/1.0" },
        },
      },
    });
    assert.equal(result.status, "PASS");
    assert.equal(requestLog["echo-headers"]["user-agent"], "custom-ua/1.0");
  });
});

describe("checkLink originParams / params", function () {
  this.timeout(30000);

  it("appends config.originParams to URL resolved against origin", async function () {
    delete requestLog["echo-headers-url"];
    const result = await checkLink({
      config: {
        origin: `http://localhost:${serverPort}`,
        originParams: { token: "abc", version: "v2" },
      },
      step: { checkLink: { url: "/echo-headers" } },
    });
    assert.equal(result.status, "PASS", result.description);
    const received = requestLog["echo-headers-url"];
    assert.ok(received.startsWith("/echo-headers?"), `got ${received}`);
    const qs = new URLSearchParams(received.split("?")[1]);
    assert.equal(qs.get("token"), "abc");
    assert.equal(qs.get("version"), "v2");
  });

  it("merges step-level params with config.originParams; step wins on collision", async function () {
    delete requestLog["echo-headers-url"];
    const result = await checkLink({
      config: {
        origin: `http://localhost:${serverPort}`,
        originParams: { token: "from-config", keep: "k" },
      },
      step: {
        checkLink: {
          url: "/echo-headers",
          params: { token: "from-step", extra: "e" },
        },
      },
    });
    assert.equal(result.status, "PASS", result.description);
    const qs = new URLSearchParams(
      requestLog["echo-headers-url"].split("?")[1]
    );
    assert.equal(qs.get("token"), "from-step");
    assert.equal(qs.get("keep"), "k");
    assert.equal(qs.get("extra"), "e");
  });

  it("replaces an existing query-string key rather than duplicating", async function () {
    delete requestLog["echo-headers-url"];
    const result = await checkLink({
      config: {
        origin: `http://localhost:${serverPort}`,
        originParams: { token: "new" },
      },
      step: { checkLink: { url: "/echo-headers?token=old&keep=y" } },
    });
    assert.equal(result.status, "PASS", result.description);
    const qs = new URLSearchParams(
      requestLog["echo-headers-url"].split("?")[1]
    );
    assert.deepEqual(qs.getAll("token"), ["new"]);
    assert.equal(qs.get("keep"), "y");
  });

  it("does NOT append params when the step URL is absolute", async function () {
    delete requestLog["echo-headers-url"];
    const result = await checkLink({
      config: {
        origin: `http://localhost:${serverPort}`,
        originParams: { token: "should-not-appear" },
      },
      step: {
        checkLink: { url: `http://localhost:${serverPort}/echo-headers` },
      },
    });
    assert.equal(result.status, "PASS", result.description);
    assert.equal(requestLog["echo-headers-url"], "/echo-headers");
  });

  it("substitutes $VAR references in params via replaceEnvs upstream", async function () {
    // Mirror the real runTests flow: `$VAR` lives in params as a literal
    // string, and replaceEnvs substitutes it on the step object before the
    // step executor runs.
    process.env.TEST_DD_TOKEN = "env-token-xyz";
    delete requestLog["echo-headers-url"];
    try {
      const step = {
        checkLink: {
          url: "/echo-headers",
          params: { token: "$TEST_DD_TOKEN" },
        },
      };
      const substituted = replaceEnvs(step);
      const result = await checkLink({
        config: { origin: `http://localhost:${serverPort}` },
        step: substituted,
      });
      assert.equal(result.status, "PASS", result.description);
      const qs = new URLSearchParams(
        requestLog["echo-headers-url"].split("?")[1]
      );
      assert.equal(qs.get("token"), "env-token-xyz");
    } finally {
      delete process.env.TEST_DD_TOKEN;
    }
  });

  it("leaves URL unchanged when params is empty", async function () {
    delete requestLog["echo-headers-url"];
    const result = await checkLink({
      config: {
        origin: `http://localhost:${serverPort}`,
        originParams: {},
      },
      step: { checkLink: { url: "/echo-headers" } },
    });
    assert.equal(result.status, "PASS", result.description);
    assert.equal(requestLog["echo-headers-url"], "/echo-headers");
  });
});

// Live network smoke test against portal.prove.com, which previously returned
// 429 due to WAF-based bot protection. Opt-in via RUN_LIVE_SMOKE=1 so CI is
// not slowed or destabilized by external network traffic.
describe("checkLink live smoke (portal.prove.com)", function () {
  this.timeout(60000);

  it("reports the status observed from portal.prove.com (opt-in)", async function () {
    if (!process.env.RUN_LIVE_SMOKE) {
      this.skip();
      return;
    }
    const result = await checkLink({
      config: {},
      step: {
        checkLink: { url: "https://portal.prove.com/" },
      },
    });
    console.log(
      `[portal.prove.com smoke] status=${result.status} description=${result.description}`
    );
    // Diagnostic, not a regression gate.
    assert.ok(result.status === "PASS" || result.status === "FAIL");
  });
});

describe("checkLink timeout", function () {
  this.timeout(30000);

  it("FAILs fast with a named message when an attempt outlives `timeout`", async function () {
    // Mocha adds the Windows CI freeze allowance (ADR 01105) to this bound.
    this.timeout(1000);
    const result = await checkLink({
      config: {},
      step: {
        checkLink: {
          url: `http://localhost:${serverPort}/slow/200?token=secret`,
          timeout: 50,
        },
      },
    });
    assert.equal(result.status, "FAIL");
    // The query string is redacted from the message.
    assert.equal(
      result.description,
      `Couldn't reach http://localhost:${serverPort}/slow/200: no response within \`timeout\` (50 ms, ECONNABORTED).`
    );
  });

  it("PASSes when the response arrives within `timeout`", async function () {
    const result = await checkLink({
      config: {},
      step: {
        checkLink: { url: `http://localhost:${serverPort}/slow/200`, timeout: 5000 },
      },
    });
    assert.equal(result.status, "PASS", result.description);
  });

  it("gives each attempt 10000 ms by default", async function () {
    const axios = (await import("axios")).default;
    const request = axios.request;
    const seen = [];
    axios.request = function (cfg) {
      seen.push(cfg.timeout);
      return request.call(this, cfg);
    };
    try {
      // The handler takes the effective step's object form (ADR 01167), and
      // its validate() call fills the schema's timeout default.
      const result = await checkLink({
        config: {},
        step: { checkLink: { url: `http://localhost:${serverPort}/200` } },
      });
      assert.equal(result.status, "PASS", result.description);
    } finally {
      axios.request = request;
    }
    assert.deepEqual(seen, [10000]);
  });

  it("gives the HEAD fallback the same per-attempt timeout", async function () {
    const axios = (await import("axios")).default;
    const request = axios.request;
    const seen = [];
    axios.request = function (cfg) {
      seen.push([String(cfg.method).toLowerCase(), cfg.timeout]);
      return request.call(this, cfg);
    };
    try {
      // GET answers 429 on every attempt, so checkLink falls back to HEAD.
      const result = await checkLink({
        config: {},
        step: { checkLink: { url: `http://localhost:${serverPort}/method-sensitive/head-timeout`, timeout: 4321 } },
      });
      assert.equal(result.status, "PASS", result.description);
    } finally {
      axios.request = request;
    }
    assert.ok(seen.some(([method]) => method === "head"), JSON.stringify(seen));
    assert.ok(seen.every(([, timeout]) => timeout === 4321), JSON.stringify(seen));
  });
});

describe("checkLink base backoff test seam", function () {
  this.timeout(30000);

  it("defaults to 1000ms, and the root hook shrinks it for the suite", function () {
    // Reset to the product default; the return value is what the root hook
    // (test/hooks.js) installed for this run.
    const hookValue = _setBaseBackoffMsForTests();
    try {
      assert.ok(hookValue < 1000, `expected the root hook to shrink the backoff, got ${hookValue}`);
      // The next call returns what the reset installed: the product default.
      assert.equal(_setBaseBackoffMsForTests(hookValue), 1000);
    } finally {
      _setBaseBackoffMsForTests(hookValue);
    }
  });

  it("uses the configured base for the exponential backoff", async function () {
    const prev = _setBaseBackoffMsForTests(100);
    try {
      const id = `seam-${Date.now()}`;
      const start = Date.now();
      const result = await checkLink({
        config: {},
        step: { checkLink: { url: `http://localhost:${serverPort}/flaky/${id}/2/503/200` } },
      });
      const elapsed = Date.now() - start;
      assert.equal(result.status, "PASS", result.description);
      assert.equal(flakyCounters[id], 3);
      // Two retries sleep 100ms + 200ms. No upper bound: a Windows runner
      // freeze (ADR 01105) must not fail this.
      assert.ok(elapsed >= 280, `elapsed ${elapsed}ms`);
    } finally {
      _setBaseBackoffMsForTests(prev);
    }
  });
});
