// runSpec, the portable step loop, against a fake host: no network, no Node
// host. Covers chaining through `variables`, FAIL then SKIP, unsupported
// actions, and the axios-shaped error paths a host's `http` reports.
import assert from "node:assert/strict";
import { runSpec, getHost, PORTABLE_ACTIONS } from "../dist/core/portable/index.js";

function fakeHost(handler) {
  const requests = [];
  return {
    name: "fake",
    env: {},
    requests,
    log: () => {},
    http: async (req) => {
      requests.push(req);
      return handler(req);
    },
  };
}

const ok = (data, status = 200) => ({ status, statusText: "OK", headers: { "content-type": "application/json" }, data });
const rejection = (props) => Object.assign(new Error("request failed"), props);

describe("runSpec (portable)", function () {
  it("lists the v1 portable actions", function () {
    assert.deepEqual([...PORTABLE_ACTIONS].sort(), ["checkLink", "httpRequest", "loadVariables", "wait"]);
  });

  it("chains a value from one step to the next through `variables` and $VAR", async function () {
    const host = fakeHost((req) => (req.url.endsWith("/users") ? ok({ id: "42" }, 201) : ok({ name: "Ada" })));
    const events = [];
    const report = await runSpec(
      {
        tests: [
          {
            steps: [
              {
                httpRequest: { url: "https://api.test/users", method: "post", statusCodes: [201] },
                variables: { USER_ID: "$$response.body.id" },
              },
              { httpRequest: { url: "https://api.test/users/$USER_ID", response: { body: { name: "Ada" } } } },
            ],
          },
        ],
      },
      { host, onEvent: (e) => events.push(e.type) }
    );
    assert.equal(report.result, "PASS");
    assert.deepEqual(report.tests[0].steps.map((s) => s.result), ["PASS", "PASS"]);
    assert.equal(host.env.USER_ID, "42");
    assert.equal(host.requests[1].url, "https://api.test/users/42");
    assert.deepEqual(events, ["test-start", "step-start", "step-end", "step-start", "step-end", "test-end", "done"]);
  });

  it("skips the rest of a test after a step fails", async function () {
    const host = fakeHost(() => ok({}, 200));
    const report = await runSpec(
      {
        tests: [
          {
            steps: [
              { httpRequest: { url: "https://api.test/a", statusCodes: [204] } },
              { httpRequest: { url: "https://api.test/b" } },
            ],
          },
        ],
      },
      { host }
    );
    const [first, second] = report.tests[0].steps;
    assert.equal(first.result, "FAIL");
    assert.equal(second.result, "SKIPPED");
    assert.equal(second.resultDescription, "Skipped: a prior step failed.");
    assert.equal(report.tests[0].result, "FAIL");
    assert.equal(report.result, "FAIL");
    assert.equal(host.requests.length, 1);
  });

  it("skips an action the host can't run, naming the action and the host", async function () {
    const host = fakeHost(() => ok({}));
    const report = await runSpec({ tests: [{ steps: [{ goTo: "https://example.com" }] }] }, { host });
    const [step] = report.tests[0].steps;
    assert.equal(step.result, "SKIPPED");
    assert.equal(step.resultDescription, "Skipped: `goTo` isn't available in the fake host.");
    assert.equal(report.result, "SKIPPED");
  });

  it("skips loadVariables in a host with no file system, naming the action", async function () {
    const report = await runSpec({ tests: [{ steps: [{ loadVariables: ".env" }] }] }, { host: fakeHost(() => ok({})) });
    assert.equal(report.tests[0].steps[0].result, "SKIPPED");
    assert.equal(report.tests[0].steps[0].resultDescription, "Skipped: `loadVariables` needs a file system, and the fake host has none.");
  });

  it("warns that it couldn't save the response in a host with no file system", async function () {
    const report = await runSpec({ tests: [{ steps: [{ httpRequest: { url: "https://api.test/", path: "out.json" } }] }] }, { host: fakeHost(() => ok({})) });
    assert.equal(report.tests[0].steps[0].result, "WARNING");
    assert.match(report.tests[0].steps[0].resultDescription, /Couldn't save the response to `path`: the fake host has no file system\./);
  });

  it("reports a timeout (ECONNABORTED) as a failure with no response", async function () {
    const host = fakeHost(() => {
      throw rejection({ code: "ECONNABORTED" });
    });
    const report = await runSpec(
      { tests: [{ steps: [{ checkLink: { url: "https://slow.test/", timeout: 50 } }] }] },
      { host }
    );
    const [step] = report.tests[0].steps;
    assert.equal(step.result, "FAIL");
    assert.match(step.resultDescription, /no response within 50 ms \(ECONNABORTED\)/);
  });

  it("checks the response a host rejects with (`.response`) against statusCodes", async function () {
    const host = fakeHost(() => {
      throw rejection({ response: { status: 404, statusText: "Not Found", headers: {}, data: { error: "gone" } } });
    });
    const report = await runSpec(
      {
        tests: [
          {
            steps: [
              {
                httpRequest: { url: "https://api.test/missing", statusCodes: [404] },
                variables: { ERR: "$$response.body.error" },
              },
            ],
          },
        ],
      },
      { host }
    );
    assert.equal(report.result, "PASS");
    assert.equal(host.env.ERR, "gone");
  });

  it("rejects an invalid spec, and restores the previous host", async function () {
    const before = getHost();
    await assert.rejects(runSpec({ tests: "nope" }, { host: fakeHost(() => ok({})) }), /^Error: Couldn't run the spec: it isn't a valid spec \(.+\)\.$/);
    await runSpec({ tests: [{ steps: [{ wait: 1 }] }] }, { host: fakeHost(() => ok({})) });
    assert.equal(getHost(), before);
    const boom = () => {
      throw new Error("boom");
    };
    await assert.rejects(runSpec({ tests: [{ steps: [{ wait: 1 }] }] }, { host: fakeHost(() => ok({})), onEvent: boom }), /boom/);
    assert.equal(getHost(), before);
  });

  it("starts every step it ends, retries with step-retry, and names why a guarded test skipped (ADR 01291)", async function () {
    const events = [];
    const report = await runSpec(
      {
        tests: [
          { if: "$GATE == on", steps: [{ wait: 1 }] },
          {
            steps: [
              { wait: false, onSkip: [{ retry: { limit: 1 } }] },
              { checkLink: "https://api.test/", if: "$$steps.nothing.outputs.x == 1" },
              { httpRequest: { url: "https://api.test/a", statusCodes: [204] } },
              { wait: 1 },
            ],
          },
        ],
      },
      { host: fakeHost(() => ok({})), onEvent: (e) => events.push(e) }
    );
    assert.deepEqual(report.tests[0], {
      testId: report.tests[0].testId,
      description: undefined,
      result: "SKIPPED",
      resultDescription: "Skipped: test guard `if` condition not met.",
      steps: [],
    });
    assert.deepEqual(
      events.filter((e) => e.testIndex === 1 && e.type.startsWith("step")).map((e) => `${e.type}:${e.stepIndex}`),
      ["step-start:0", "step-retry:0", "step-end:0", "step-start:1", "step-end:1", "step-start:2", "step-end:2", "step-start:3", "step-end:3"]
    );
    assert.deepEqual(report.tests[1].steps.map((s) => s.result), ["SKIPPED", "SKIPPED", "FAIL", "SKIPPED"]);
    assert.ok(report.tests[1].steps.every((s) => /~s[0-9a-f]{8}$/.test(s.stepId)));
  });

  it("skips an unsafe step unless the config allows unsafe steps", async function () {
    const spec = { tests: [{ steps: [{ wait: 1, unsafe: true }] }] };
    const host = fakeHost(() => ok({}));
    const [skipped] = (await runSpec(spec, { host })).tests[0].steps;
    assert.equal(skipped.result, "SKIPPED");
    assert.match(skipped.resultDescription, /unsafe steps aren't allowed/);
    const [ran] = (await runSpec(spec, { host, config: { allowUnsafeSteps: true } })).tests[0].steps;
    assert.equal(ran.result, "PASS");
  });

  it("stops before the next step once the signal aborts", async function () {
    const controller = new AbortController();
    const host = fakeHost(() => {
      controller.abort();
      return ok({});
    });
    const report = await runSpec(
      {
        tests: [
          {
            steps: [{ httpRequest: { url: "https://api.test/a" } }, { httpRequest: { url: "https://api.test/b" } }],
          },
        ],
      },
      { host, signal: controller.signal }
    );
    assert.deepEqual(report.tests[0].steps.map((s) => s.result), ["PASS", "SKIPPED"]);
    assert.equal(host.requests.length, 1);
  });

  it("keeps each run's own variables when two runs overlap", async function () {
    let release;
    const gate = new Promise((done) => (release = done));
    const a = fakeHost(async (req) => {
      if (req.url.endsWith("/wait")) await gate;
      return ok({});
    });
    a.env.ID = "alice";
    let releaseB;
    const gateB = new Promise((done) => (releaseB = done));
    const b = fakeHost(async () => {
      await gateB;
      return ok({});
    });
    b.env.ID = "bob";
    const first = runSpec({ tests: [{ steps: [{ httpRequest: "https://api.test/wait" }, { httpRequest: "https://api.test/$ID" }] }] }, { host: a });
    const second = runSpec({ tests: [{ steps: [{ httpRequest: "https://api.test/$ID" }] }] }, { host: b });
    await new Promise((done) => setTimeout(done, 20));
    // A finishes while B is still waiting on its request.
    release();
    await first;
    releaseB();
    await second;
    assert.equal(a.requests[1].url, "https://api.test/alice");
    assert.equal(b.requests[0].url, "https://api.test/bob");
  });

  it("refuses a test with `before` or `after` steps before running anything", async function () {
    const host = fakeHost(() => ok({}));
    for (const key of ["before", "after"]) {
      await assert.rejects(
        runSpec({ tests: [{ testId: "t", [key]: [{ httpRequest: "https://api.test/x" }], steps: [{ httpRequest: "https://api.test/y" }] }] }, { host }),
        new RegExp(`^Error: Couldn't run the spec: test \\\`t\\\` has \\\`${key}\\\` steps, which the fake host can't run\\.$`)
      );
    }
    assert.equal(host.requests.length, 0);
  });

  it("doesn't start a retry once the signal aborts during the retry delay", async function () {
    const controller = new AbortController();
    const host = fakeHost(() => {
      controller.abort();
      return ok({});
    });
    const report = await runSpec(
      { tests: [{ steps: [{ httpRequest: { url: "https://api.test/a", statusCodes: [204] }, onFail: [{ retry: { limit: 3, delay: 20 } }] }] }] },
      { host, signal: controller.signal }
    );
    assert.equal(host.requests.length, 1);
    assert.equal(report.tests[0].steps[0].result, "FAIL");
  });

  it("names the abort, not routing, as why later steps skip after a stopped retry", async function () {
    const controller = new AbortController();
    const host = fakeHost(() => {
      controller.abort();
      return ok({});
    });
    const report = await runSpec(
      {
        tests: [
          {
            steps: [
              { httpRequest: "https://api.test/a", onPass: [{ retry: { limit: 3, delay: 20 } }] },
              { httpRequest: "https://api.test/b" },
            ],
          },
        ],
      },
      { host, signal: controller.signal }
    );
    const [first, second] = report.tests[0].steps;
    assert.equal(first.result, "PASS");
    assert.equal(second.result, "SKIPPED");
    assert.equal(second.resultDescription, "Skipped: the run was stopped.");
  });

  it("loads OpenAPI descriptions into its own entries, not the caller's config", async function () {
    const loads = [];
    const host = {
      ...fakeHost(() => ok({})),
      openApi: {
        loadDescription: async (p) => (loads.push(p), { paths: {} }),
        getOperation: () => null,
      },
    };
    const entry = { name: "api", descriptionPath: "./api.json" };
    const config = { integrations: { openApi: [entry] } };
    await runSpec({ tests: [{ steps: [{ wait: 1 }] }] }, { host, config });
    assert.equal(entry.definition, undefined);
    await runSpec({ tests: [{ steps: [{ wait: 1 }] }] }, { host, config });
    assert.equal(loads.length, 2);
  });

  it("names unnamed steps without crypto.randomUUID (a non-secure page)", async function () {
    const original = globalThis.crypto.randomUUID;
    globalThis.crypto.randomUUID = undefined;
    try {
      const report = await runSpec({ tests: [{ steps: [{ wait: 1 }] }] }, { host: fakeHost(() => ok({})) });
      assert.equal(report.result, "PASS");
    } finally {
      globalThis.crypto.randomUUID = original;
    }
  });

  it("fails a body mismatch on a null or wrong-shaped nested value, rather than throwing", async function () {
    const cases = [
      [{ user: { id: 1 } }, { user: null }],
      [{ user: null }, { user: { id: 1 } }],
      [{ list: [[1]] }, { list: "x" }],
      [{ list: [{ id: 1 }] }, { list: [null] }],
      [{ list: [null] }, { list: [null] }],
    ];
    for (const [expected, actual] of cases) {
      const host = fakeHost(() => ok(actual));
      const report = await runSpec({ tests: [{ steps: [{ httpRequest: { url: "https://api.test/", response: { body: expected } } }] }] }, { host });
      const [step] = report.tests[0].steps;
      const pass = JSON.stringify(expected) === JSON.stringify(actual);
      assert.equal(step.result, pass ? "PASS" : "FAIL", `${JSON.stringify(expected)} vs ${JSON.stringify(actual)}: ${step.resultDescription}`);
    }
  });

  it("requires an own response field for `response.required`", async function () {
    const host = fakeHost(() => ok({ present: null }));
    const report = await runSpec(
      { tests: [{ steps: [{ httpRequest: { url: "https://api.test/", response: { required: ["present"] } } }, { httpRequest: { url: "https://api.test/", response: { required: ["toString"] } } }] }] },
      { host, config: {} }
    );
    assert.equal(report.tests[0].steps[0].result, "PASS");
    assert.equal(report.tests[0].steps[1].result, "FAIL");
  });

  it("keeps a host's own diagnostic when no response arrives, and redacts the URL otherwise", async function () {
    const blocked = fakeHost(() => {
      throw rejection({ code: "ERR_NETWORK", message: "Couldn't reach https://api.test/: the request was blocked (often CORS)." });
    });
    const [step] = (await runSpec({ tests: [{ steps: [{ httpRequest: "https://api.test/" }] }] }, { host: blocked })).tests[0].steps;
    assert.equal(step.resultDescription, "Couldn't reach https://api.test/: the request was blocked (often CORS).");
    const down = fakeHost(() => {
      throw rejection({ code: "ECONNREFUSED", message: "connect ECONNREFUSED" });
    });
    const [other] = (await runSpec({ tests: [{ steps: [{ httpRequest: "https://u:pw@api.test/?token=s" }] }] }, { host: down })).tests[0].steps;
    assert.doesNotMatch(other.resultDescription, /pw|token=s/);
    assert.match(other.resultDescription, /no response received/);
  });

  it("sends a browser host's checkLink with no impersonated browser headers", async function () {
    const browser = { ...fakeHost(() => ok("")), name: "browser" };
    await runSpec({ tests: [{ steps: [{ checkLink: { url: "https://other.test/", headers: { "X-Mine": "1" } } }] }] }, { host: browser });
    assert.deepEqual(browser.requests[0].headers, { "X-Mine": "1" });
    const node = fakeHost(() => ok(""));
    await runSpec({ tests: [{ steps: [{ checkLink: "https://other.test/" }] }] }, { host: node });
    assert.equal(node.requests[0].headers["Upgrade-Insecure-Requests"], "1");
  });

  it("waits a duration longer than one timer allows in parts", async function () {
    const real = globalThis.setTimeout;
    const delays = [];
    globalThis.setTimeout = (fn, ms) => {
      delays.push(ms);
      return real(fn, 0);
    };
    try {
      const [step] = (await runSpec({ tests: [{ steps: [{ wait: 2147483648 + 5 }] }] }, { host: fakeHost(() => ok({})) })).tests[0].steps;
      assert.equal(step.result, "PASS");
    } finally {
      globalThis.setTimeout = real;
    }
    // Other suites' timers can fire through the stub, so check only the max-size part.
    assert.deepEqual(delays.filter((ms) => ms >= 2 ** 31 - 1), [2147483647]);
    assert.ok(delays.includes(6));
  });

  it("expands an OpenAPI `2XX` response into the default statusCodes", async function () {
    const { getOperation } = await import("../dist/core/portable/openapi.js");
    const definition = { servers: [{ url: "https://api.test" }], paths: { "/x": { post: { operationId: "make", responses: { "2XX": { description: "Made." } } } } } };
    const host = { ...fakeHost(() => ok({}, 202)), openApi: { loadDescription: async () => definition, getOperation } };
    const config = { integrations: { openApi: [{ name: "api", descriptionPath: "api.json" }] } };
    const [step] = (await runSpec({ tests: [{ steps: [{ httpRequest: { openApi: { operationId: "make" } } }] }] }, { host, config })).tests[0].steps;
    assert.equal(step.result, "PASS", step.resultDescription);
    assert.equal(step.httpRequest.statusCodes.length, 100);
  });

  it("parses a dotenv file as dotenv does, in a host with files but no dotenv", async function () {
    const dotenv = (await import("dotenv")).default;
    const { parseDotenv } = await import("../dist/core/portable/actions/loadVariables.js");
    const text = [
      "# a comment",
      "PLAIN=value",
      "export EXPORTED=yes",
      "SPACED = padded  ",
      "SINGLE='a # b'",
      'DOUBLE="line\\nnext"',
      "BACK=`tick`",
      "INLINE=val # note",
      "EMPTY=",
      "COLON: form",
      "DOTTED.KEY-1=ok",
      'ESC_D="pre\\"post" # c',
      "ESC_S='it\\'s'",
      "ESC_B=`a\\`b`",
      'TRAIL="x" # "y"',
      'DIR="C:\\Temp\\"',
      "DIR_S='C:\\Temp\\' # c",
      "",
    ].join("\r\n");
    assert.deepEqual(parseDotenv(text), dotenv.parse(text));
    const files = { exists: (p) => p === ".env", read: () => text };
    const host = { ...fakeHost(() => ok({})), files };
    const [step] = (await runSpec({ tests: [{ steps: [{ loadVariables: ".env" }] }] }, { host })).tests[0].steps;
    assert.equal(step.result, "PASS");
    assert.equal(host.env.DOUBLE, "line\nnext");
  });
});
