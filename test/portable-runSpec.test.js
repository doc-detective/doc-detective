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
    assert.match(step.resultDescription, /no response within `timeout` \(50 ms, ECONNABORTED\)/);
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

  it("starts every step it ends, retries with step-retry, and names why a guarded test skipped (ADR 01300)", async function () {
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
    let blocked;
    const waiting = new Promise((done) => (blocked = done));
    const events = [];
    const a = fakeHost(async (req) => {
      if (req.url.endsWith("/wait")) {
        blocked();
        await gate;
      }
      return ok({});
    });
    a.env.ID = "alice";
    let releaseB;
    const gateB = new Promise((done) => (releaseB = done));
    let blockedB;
    const waitingB = new Promise((done) => (blockedB = done));
    const b = fakeHost(async () => {
      blockedB();
      await gateB;
      return ok({});
    });
    b.env.ID = "bob";
    const first = runSpec({ tests: [{ steps: [{ httpRequest: "https://api.test/wait" }, { httpRequest: "https://api.test/$ID" }] }] }, { host: a, onEvent: (e) => events.push(`a ${e.type}`) });
    const second = runSpec({ tests: [{ steps: [{ httpRequest: "https://api.test/$ID" }] }] }, { host: b, onEvent: (e) => events.push(`b ${e.type}`) });
    try {
      await waiting;
      // B has had every chance to start: its run is queued, and A is mid-request.
      await new Promise((done) => setImmediate(done));
      assert.ok(!events.some((e) => e.startsWith("b")), events.join());
      release();
      await first;
      await waitingB;
      assert.ok(events.indexOf("a done") < events.indexOf("b test-start"), events.join());
    } finally {
      release();
      releaseB();
    }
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

  it("refuses a test that routes to other tests, and runs one whose handler only stops itself", async function () {
    const host = fakeHost(() => ok({}));
    const step = { httpRequest: { url: "https://api.test/a" } };
    for (const onFail of [[{ stop: "spec" }], [{ continue: true, if: "1 == 2" }, { goToTest: "two" }]])
      await assert.rejects(runSpec({ tests: [{ testId: "one", onFail, steps: [step] }, { testId: "two", steps: [step] }] }, { host }), {
        message: "Couldn't run the spec: test `one` has an `onFail` that routes to other tests (`goToTest` or `stop: \"spec\"`), which the fake host can't do.",
      });
    assert.equal(host.requests.length, 0);
    // What an Arazzo `dependsOn` translates to.
    const report = await runSpec({ tests: [{ testId: "one", onFail: [{ stop: "test" }], steps: [step] }] }, { host });
    assert.equal(report.result, "PASS");
  });

  it("ends a wait, and a link check's retry delay, once the signal aborts", async function () {
    for (const [step, reply] of [[{ wait: 60000 }], [{ checkLink: "https://api.test/busy" }, { status: 429, headers: { "retry-after": "10" }, data: "" }]]) {
      const controller = new AbortController();
      const host = fakeHost(() => reply);
      const started = Date.now();
      setTimeout(() => controller.abort(), 50);
      const report = await runSpec({ tests: [{ steps: [step, { httpRequest: "https://api.test/next" }] }] }, { host, signal: controller.signal });
      assert.ok(Date.now() - started < 5000);
      assert.deepEqual(report.tests[0].steps.map((s) => [s.result, s.resultDescription]), Array(2).fill(["SKIPPED", "Skipped: the run was stopped."]));
      assert.ok(host.requests.length <= 1);
    }
  });

  it("gives a page's author advice they can follow for a path with no origin", async function () {
    const host = { ...fakeHost(() => ok({})), name: "browser" };
    const report = await runSpec({ tests: [{ steps: [{ httpRequest: "/api/orders" }] }] }, { host });
    assert.equal(report.tests[0].steps[0].resultDescription, "Couldn't send the request: `/api/orders` is a path, and the widget has no `origin` to join it to. Use an absolute URL.");
  });

  it("doesn't start a retry once the signal aborts during the retry delay", async function () {
    const real = globalThis.setTimeout;
    const spec = { tests: [{ steps: [{ httpRequest: { url: "https://api.test/a", statusCodes: [204] }, onFail: [{ retry: { limit: 3, delay: 45_000 } }] }] }] };
    const controller = new AbortController();
    const host = fakeHost(() => ok({}));
    let delays = 0;
    // The delay's own timer never fires, so only the abort can end it.
    globalThis.setTimeout = (fn, ms, ...rest) => {
      if (ms !== 45_000) return real(fn, ms, ...rest);
      delays++;
      setImmediate(() => controller.abort());
      return undefined;
    };
    try {
      const report = await runSpec(spec, { host, signal: controller.signal });
      assert.equal(delays, 1);
      assert.equal(host.requests.length, 1);
      assert.equal(report.tests[0].steps[0].result, "FAIL");
      // An abort before the delay starts skips it.
      const early = new AbortController();
      await runSpec(spec, { host: fakeHost(() => (early.abort(), ok({}))), signal: early.signal });
      assert.equal(delays, 1);
    } finally {
      globalThis.setTimeout = real;
    }
  });

  it("skips a test its `runOn` limits, since a portable host can't check a context", async function () {
    const reason = "Skipped: `runOn` limits this test to certain contexts, which the fake host can't check.";
    const steps = [{ httpRequest: "https://api.test/" }];
    const runOn = [{ platforms: ["windows"] }];
    const run = async (spec, config) => {
      const host = fakeHost(() => ok({}));
      const { tests } = await runSpec(spec, { host, config });
      return [tests.map((t) => t.resultDescription ?? t.result), host.requests.length];
    };
    assert.deepEqual(await run({ tests: [{ runOn, steps }, { steps }] }), [[reason, "PASS"], 1]);
    assert.deepEqual(await run({ runOn, tests: [{ steps }, { runOn: [], steps }] }), [[reason, "PASS"], 1]);
    assert.deepEqual(await run({ tests: [{ steps }] }, { runOn }), [[reason], 0]);
    // An entry that limits nothing is the default context.
    assert.deepEqual(await run({ tests: [{ runOn: [{}], steps }, { runOn: [{ contextId: "x" }], steps }] }), [["PASS", "PASS"], 2]);
    for (const limit of [{ browsers: ["chrome"] }, { device: {} }, { requires: ["git"] }, { matrix: {} }])
      assert.equal((await import("../dist/core/portable/helpers.js")).limitsContexts([{}, limit]), true, JSON.stringify(limit));
  });

  it("fails a step whose variable refers back to itself, and routes on it", async function () {
    const host = fakeHost(() => ok({}));
    Object.assign(host.env, { LOOP: "$LOOP", A: "x$B", B: "$A", HOST: "api.test", TWICE: "$HOST/$HOST" });
    const steps = [
      { httpRequest: "https://$LOOP/", onFail: [{ continue: true }] },
      { httpRequest: "https://$A/", onFail: [{ continue: true }] },
      { httpRequest: { url: "https://$TWICE", request: { headers: { h: "$HOST" } } } },
    ];
    const ends = [];
    const report = await runSpec({ tests: [{ steps }] }, { host, onEvent: (e) => e.type === "step-end" && ends.push(e.result.result) });
    assert.deepEqual(ends, ["FAIL", "FAIL", "PASS"]);
    assert.equal(report.tests[0].steps[0].resultDescription, "Couldn't expand the variable `LOOP`: its value refers back to itself.");
    assert.equal(host.requests[0].url, "https://api.test/api.test");
  });

  it("doesn't retry when a subscriber stops the run on `step-retry`", async function () {
    const controller = new AbortController();
    const host = fakeHost(() => ok({}, 500));
    const spec = { tests: [{ steps: [{ httpRequest: "https://api.test/", onFail: [{ retry: { limit: 3 } }] }] }] };
    const { tests } = await runSpec(spec, { host, signal: controller.signal, onEvent: (e) => e.type === "step-retry" && controller.abort() });
    assert.equal(host.requests.length, 1);
    assert.equal(tests[0].steps[0].result, "FAIL");
    assert.equal(tests[0].steps[0].attempts, undefined);
  });

  it("runs assertions, conditions, and schema checks where compiling code is blocked", async function () {
    const host = fakeHost(() => ok({ id: "ord-42", card: "4" }));
    const spec = {
      tests: [
        {
          steps: [
            { stepId: "a", httpRequest: "https://api.test/", assertions: ["$$outputs.response.body.id matches /^ord-/", "$$outputs.response.statusCode == 200 && !($$outputs.response.statusCode > 300)"], variables: { N: 'extract($$response.body.id, "ord-([0-9]+)")' } },
            { if: "$N == 42", httpRequest: "https://api.test/" },
            { if: "$$steps.a.outputs.response.statusCode == 404", httpRequest: "https://api.test/" },
            { httpRequest: { url: "https://api.test/", response: { schema: { dependentRequired: { card: ["cvc"] } } } } },
          ],
        },
      ],
    };
    const real = globalThis.Function;
    globalThis.Function = function () {
      throw new EvalError("blocked");
    };
    let report;
    try {
      report = await runSpec(spec, { host });
    } finally {
      globalThis.Function = real;
    }
    assert.deepEqual(report.tests[0].steps.map((s) => s.result), ["PASS", "PASS", "SKIPPED", "FAIL"]);
    assert.match(report.tests[0].steps[3].resultDescription, /Couldn't match the response to the response schema.*dependentRequired/s);
  });

  describe("OpenAPI steps", function () {
    // One `POST /x`, changed by `operation` and `item`, and the step that calls it.
    const call = async ({ operation = {}, item = {}, request = {}, openApi = {}, respond = () => ok({}), load } = {}) => {
      const { getOperation } = await import("../dist/core/portable/openapi.js");
      const definition = { servers: [{ url: "https://global.test" }], paths: { "/x": { ...item, post: { operationId: "op", responses: { 200: { description: "OK" } }, ...operation } } } };
      const host = { ...fakeHost(respond), openApi: { loadDescription: load ?? (async () => definition), getOperation } };
      const steps = [{ httpRequest: { openApi: { operationId: "op", descriptionPath: "api.json", ...openApi }, ...request }, onFail: [{ continue: true }] }, { wait: 1 }];
      const { tests } = await runSpec({ tests: [{ steps }] }, { host });
      return { step: tests[0].steps[0], after: tests[0].steps[1], requests: host.requests };
    };
    const json = (schema, more = {}) => ({ description: "", content: { "application/json": { schema, ...more } } });

    it("fails the step, and routes on it, when its description or operation can't be read", async function () {
      const gone = await call({ load: async () => { throw new Error("Couldn't read https://x.test/api.json: the server returned 404."); } });
      assert.deepEqual([gone.step.result, gone.after.result], ["FAIL", "PASS"]);
      assert.equal(gone.step.resultDescription, "Couldn't read https://x.test/api.json: the server returned 404.");
      const empty = await call({ operation: { responses: {} } });
      assert.equal(empty.step.result, "FAIL");
      assert.match(empty.step.resultDescription, /^Couldn't /);
      assert.equal(empty.requests.length, 0);
    });

    it("keeps credentials and query tokens in a host's error out of the result", async function () {
      const secretUrl = "https://user:hunt)er'2@x.test/api.json?token=t0ken";
      const load = async () => { throw new Error(`Request to ${secretUrl} failed (${secretUrl}).`); };
      const { step } = await call({ load });
      assert.equal(step.resultDescription, "Couldn't load the OpenAPI description: Request to https://x.test/api.json failed (https://x.test/api.json).");
      const list = await call({ load: async () => { throw new Error('Tried ["https://safe.test/a.json","https://alice:pa55@private.test/b.json?token=t0ken"].'); } });
      assert.equal(list.step.resultDescription, 'Couldn\'t load the OpenAPI description: Tried ["https://safe.test/a.json","https://private.test/b.json"].');
      const host = { ...fakeHost(() => ok({})), openApi: { getOperation: () => null, loadDescription: load } };
      const spec = { openApi: [{ name: "bad", descriptionPath: "bad.json" }], tests: [{ steps: [{ httpRequest: { openApi: { operationId: "op", name: "bad" } } }] }] };
      assert.equal(
        (await runSpec(spec, { host })).tests[0].steps[0].resultDescription,
        "Couldn't find an OpenAPI description for the step. Set `openApi.descriptionPath`, or add one to `integrations.openApi`. Request to https://x.test/api.json failed (https://x.test/api.json)."
      );
    });

    it("says why an `openApi` entry the step needs is missing, and runs steps that don't need it", async function () {
      const { getOperation } = await import("../dist/core/portable/openapi.js");
      const good = { servers: [{ url: "https://api.test" }], paths: { "/x": { get: { operationId: "op", responses: { 200: { description: "" } } } } } };
      const host = {
        ...fakeHost(() => ok({})),
        openApi: { getOperation, loadDescription: async (p) => { if (p === "bad.json") throw new Error("Couldn't read bad.json: blocked."); return good; } },
      };
      const openApi = [{ name: "bad", descriptionPath: "bad.json" }, { name: "good", descriptionPath: "good.json" }];
      const step = (name, operationId = "op") => ({ httpRequest: { openApi: { operationId, ...(name ? { name } : {}) } }, onFail: [{ continue: true }] });
      const [named, fine, unnamed] = (await runSpec({ openApi, tests: [{ steps: [step("bad"), step("good"), step(undefined, "nope")] }] }, { host })).tests[0].steps;
      assert.equal(named.resultDescription, "Couldn't find the OpenAPI integration `bad` in `integrations.openApi`. Couldn't read bad.json: blocked.");
      assert.equal(fine.result, "PASS");
      assert.equal(unnamed.resultDescription, "Couldn't find an OpenAPI description for the step. Set `openApi.descriptionPath`, or add one to `integrations.openApi`. Couldn't read bad.json: blocked.");
    });

    it("loads no second description once the run is stopped during the first", async function () {
      const controller = new AbortController();
      const loads = [];
      const host = { ...fakeHost(() => ok({})), openApi: { getOperation: () => null, loadDescription: async (p) => (loads.push(p), controller.abort(), { paths: {} }) } };
      const openApi = [{ name: "a", descriptionPath: "a.json" }, { name: "b", descriptionPath: "b.json" }];
      const { tests } = await runSpec({ tests: [{ openApi, steps: [{ wait: 1 }] }] }, { host, signal: controller.signal });
      assert.deepEqual(loads, ["a.json"]);
      assert.equal(tests[0].steps[0].result, "SKIPPED");
    });

    it("sends nothing once the run is stopped while a step's description loads", async function () {
      const controller = new AbortController();
      const { getOperation } = await import("../dist/core/portable/openapi.js");
      const definition = { servers: [{ url: "https://api.test" }], paths: { "/x": { get: { operationId: "op", responses: { 200: { description: "" } } } } } };
      const host = { ...fakeHost(() => ok({})), openApi: { getOperation, loadDescription: async () => (controller.abort(), definition) } };
      const steps = [{ httpRequest: { openApi: { operationId: "op", descriptionPath: "a.json" } } }];
      const { tests } = await runSpec({ tests: [{ steps }] }, { host, signal: controller.signal });
      assert.equal(host.requests.length, 0);
      assert.deepEqual([tests[0].steps[0].result, tests[0].steps[0].resultDescription], ["SKIPPED", "Skipped: the run was stopped."]);
    });

    it("checks a response against the schema for its media type", async function () {
      const content = { "application/json": { schema: { type: "object" } }, "text/*": { schema: { type: "string" } } };
      const check = async (type, data, openApi, header = "content-type") =>
        (await call({ openApi, operation: { responses: { 200: { description: "", content } } }, respond: () => ({ ...ok(data), headers: { [header]: type } }) })).step.result;
      assert.equal(await check("text/plain; charset=utf-8", "hi"), "PASS");
      assert.equal(await check("text/plain", "hi", { statusCode: 200 }), "PASS");
      assert.equal(await check("text/plain", "hi", undefined, "Content-Type"), "PASS");
      assert.equal(await check("Application/JSON", "hi"), "FAIL");
      // Undeclared: the first one still applies.
      assert.equal(await check("image/png", "hi"), "FAIL");
    });

    it("leaves an assertion's variables to the assertion, not the request", async function () {
      const host = fakeHost(() => ok({}));
      host.env.CYC = "$CYC";
      const steps = [{ httpRequest: "https://x.test/", assertions: ["$CYC == 'other'"] }];
      const { tests } = await runSpec({ tests: [{ steps }] }, { host });
      assert.equal(host.requests.length, 1);
      assert.equal(tests[0].steps[0].result, "FAIL");
    });

    it("uses the nearest server, unless the step sets one", async function () {
      const url = async (options) => (await call(options)).requests[0].url;
      const servers = (host) => ({ servers: [{ url: `https://${host}.test` }] });
      assert.equal(await url(), "https://global.test/x");
      assert.equal(await url({ item: servers("path") }), "https://path.test/x");
      assert.equal(await url({ item: servers("path"), operation: servers("op") }), "https://op.test/x");
      assert.equal(await url({ operation: servers("op"), openApi: { server: "https://mine.test" } }), "https://mine.test/x");
    });

    it("inherits its path's parameters, and replaces one by name and place", async function () {
      const param = (example, where = "query") => ({ name: "id", in: where, example });
      const params = async (options) => (await call({ openApi: { useExample: "request" }, ...options })).requests[0].params;
      assert.deepEqual(await params({ item: { parameters: [param("a")] } }), { id: "a" });
      const both = (await call({ openApi: { useExample: "request" }, item: { parameters: [param("a")] }, operation: { parameters: [param("b"), param("h", "header")] } })).requests[0];
      assert.deepEqual([both.params, both.headers.id], [{ id: "b" }, "h"]);
    });

    it("keeps array and text example bodies as they are, and merges only objects", async function () {
      const sent = async (example, body) =>
        (await call({ operation: { requestBody: { content: { "application/json": { example } } } }, openApi: { useExample: "request" }, request: body === undefined ? {} : { request: { body } } })).requests[0].data;
      assert.deepEqual(await sent([1, 2]), [1, 2]);
      assert.deepEqual(await sent([1, 2], []), []);
      // An OpenAPI step has no default body, so `{}` is the step's own.
      assert.deepEqual(await sent([1, 2], {}), {});
      assert.deepEqual(await sent({ a: 1 }, {}), { a: 1 });
      assert.deepEqual(await sent({ a: 1, b: 1 }, { b: 2 }), { a: 1, b: 2 });
      assert.deepEqual(await sent({ a: 1 }, [3]), [3]);
      assert.equal(await sent("plain"), "plain");
      assert.equal(await sent(""), "");
      // A step that sets only headers or parameters still has no body of its own.
      for (const request of [{ headers: { A: "b" } }, { parameters: { p: 1 } }, {}])
        for (const example of [[1, 2], "plain", { a: 1 }]) {
          const { requests } = await call({ operation: { requestBody: { content: { "application/json": { example } } } }, openApi: { useExample: "request" }, request: { request } });
          assert.deepEqual(requests[0].data, example);
        }
      const responses = { 200: json({ type: "array" }, { example: [1, 2] }) };
      assert.equal((await call({ operation: { responses }, openApi: { useExample: "response" }, respond: () => ok([1, 2]) })).step.result, "PASS");
      const none = { 200: json({ type: "string" }, { example: "" }) };
      const gets = async (data) => (await call({ operation: { responses: none }, openApi: { useExample: "response" }, respond: () => ok(data) })).step.result;
      assert.deepEqual([await gets(""), await gets("unexpected")], ["PASS", "FAIL"]);
      const empty = await call({ operation: { responses }, openApi: { useExample: "response" }, request: { response: { body: {} } }, respond: () => ok([1, 2]) });
      assert.deepEqual(empty.step.httpRequest.response.body, {});
    });

    it("reads a `false` schema as one that allows no body", async function () {
      const request = await call({ operation: { requestBody: json(false) }, request: { request: { body: { a: 1 } } } });
      assert.deepEqual([request.step.result, request.requests.length], ["FAIL", 0]);
      assert.match((await call({ operation: { responses: { 200: json(false) } } })).step.resultDescription, /(Couldn't match the response to|doesn't match) the OpenAPI schema/);
    });

    it("gives a variable in a body the type its schema asks for, and leaves an authored literal", async function () {
      const schema = { type: "object", properties: { n: { type: "integer" }, on: { type: "boolean" }, list: { type: "array", items: { type: "number" } }, name: { type: "string" } } };
      const send = async (body, env) => {
        const { getOperation } = await import("../dist/core/portable/openapi.js");
        const definition = { servers: [{ url: "https://x.test" }], paths: { "/x": { post: { operationId: "op", requestBody: json(schema), responses: { 200: { description: "OK" } } } } } };
        const host = { ...fakeHost(() => ok({})), env, openApi: { loadDescription: async () => definition, getOperation } };
        const { tests } = await runSpec({ tests: [{ steps: [{ httpRequest: { openApi: { operationId: "op", descriptionPath: "a.json" }, request: { body } } }] }] }, { host });
        return { result: tests[0].steps[0].result, sent: host.requests[0]?.data, shown: tests[0].steps[0].httpRequest.request.body };
      };
      const typed = { n: 2, on: true, list: [1.5], name: "7" };
      assert.deepEqual(await send({ n: "$N", on: "$ON", list: ["$F"], name: "$S" }, { N: "2", ON: "true", F: "1.5", S: "7" }), { result: "PASS", sent: typed, shown: typed });
      // Not a variable, not the same text back, or still wrong once converted: the step fails, and sends nothing.
      assert.deepEqual((await send({ n: "2" }, {})).result, "FAIL");
      for (const N of ["007", "two", "12345678901234567890"]) {
        const { result, sent } = await send({ n: "$N" }, { N });
        assert.deepEqual([result, sent], ["FAIL", undefined], N);
      }
      assert.equal((await send({ n: "$N", on: "no" }, { N: "2" })).result, "FAIL");
    });

    it("redacts the URL of a description it can't load in the log", async function () {
      const lines = [];
      const load = async () => { throw new Error("Couldn't read it."); };
      const host = { ...fakeHost(() => ok({})), log: (_level, line) => lines.push(line), openApi: { loadDescription: load, getOperation: async () => null } };
      const entry = (name) => ({ name, descriptionPath: `https://u:pw@bucket.test/${name}.json?X-Amz-Signature=s3cr3t` });
      await runSpec({ openApi: [entry("b")], tests: [{ steps: [{ wait: 1 }] }] }, { host, config: { logLevel: "error", integrations: { openApi: [entry("a")] } } });
      const text = lines.join("\n");
      assert.doesNotMatch(text, /s3cr3t|pw@/);
      for (const name of ["a", "b"]) assert.match(text, new RegExp(`Couldn't load the OpenAPI description from https://bucket.test/${name}.json`));
    });

    it("waits for an async request schema, and sends nothing when a schema fails or can't compile", async function () {
      const schema = { $async: true, type: "object", required: ["a"] };
      const send = (requestSchema, body) => call({ operation: { requestBody: json(requestSchema) }, request: { request: { body } } });
      const bad = await send(schema, { b: 1 });
      assert.deepEqual([bad.step.result, bad.requests.length], ["FAIL", 0]);
      assert.match(bad.step.resultDescription, /(Couldn't match the response to|doesn't match) the OpenAPI schema/);
      assert.equal((await send(schema, { a: 1 })).step.result, "PASS");
      const broken = await send({ type: "object", minProperties: "x" }, { a: 1 });
      assert.deepEqual([broken.step.result, broken.requests.length], ["FAIL", 0]);
      assert.match(broken.step.resultDescription, /^Couldn't check the request body against the OpenAPI schema, so the request wasn't sent/);
    });

    it("checks a response against the schema for the status it has", async function () {
      const needs = (key) => json({ type: "object", required: [key] });
      const check = async (status, data, { responses = { 200: needs("a"), 201: needs("b"), "4XX": needs("c") }, openApi } = {}) =>
        (await call({ operation: { responses }, openApi, request: { statusCodes: [200, 201, 204, 404, 500] }, respond: () => ok(data, status) })).step.result;
      assert.equal(await check(201, { b: 1 }), "PASS");
      assert.equal(await check(201, { a: 1 }), "FAIL");
      assert.equal(await check(404, { c: 1 }), "PASS");
      // Undeclared: the first schema still applies. Picked by the step: that one does.
      assert.equal(await check(500, { b: 1 }), "FAIL");
      assert.equal(await check(201, { a: 1 }, { openApi: { statusCode: 200 } }), "PASS");
      assert.equal(await check(204, "", { responses: { 200: needs("a"), 204: { description: "" } } }), "PASS");
    });
  });

  it("refuses a v2 spec before anything runs", async function () {
    const host = fakeHost(() => ok({}));
    const spec = { tests: [{ steps: [{ action: "httpRequest", url: "https://api.test/", method: "post" }] }] };
    await assert.rejects(runSpec(spec, { host }), /^Error: Couldn't run the spec: it's a v2 spec, and only v3 specs run here\./);
    assert.equal(host.requests.length, 0);
  });

  it("stops loading OpenAPI descriptions once the run is stopped", async function () {
    const loads = [];
    const controller = new AbortController();
    const host = { ...fakeHost(() => (controller.abort(), ok({}))), openApi: { loadDescription: async (p) => (loads.push(p), { paths: {} }), getOperation: () => null } };
    const test = (name) => ({ openApi: [{ name, descriptionPath: `./${name}.json` }], steps: [{ httpRequest: "https://api.test/" }] });
    const report = await runSpec({ tests: [test("a"), test("b")] }, { host, signal: controller.signal });
    assert.deepEqual(loads, ["./a.json"]);
    assert.deepEqual(report.tests.map((t) => t.steps[0].result), ["PASS", "SKIPPED"]);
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
      // Only an array can match an expected array.
      [{ list: [[1]] }, { list: [null] }],
      [{ list: [[1]] }, { list: [5] }],
      [{ list: [[1]] }, { list: [{ length: 9 }] }],
      [{ list: [[]] }, { list: [null] }],
      [{ list: [[]] }, { list: ["long"] }],
      [{ list: [[null]] }, { list: [[null]] }],
      [{ list: [[[1]]] }, { list: [[null]] }],
      [{ list: [[{ id: 1 }]] }, { list: [[null]] }],
      [[[1]], [null]],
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
    assert.match(other.resultDescription, /no response came back/);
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

  it("checks an explicit `openApi.statusCode` against the description's response range", async function () {
    const { getOperation } = await import("../dist/core/portable/openapi.js");
    const schema = { type: "object", required: ["id"] };
    const definition = { servers: [{ url: "https://api.test" }], paths: { "/x": { post: { operationId: "make", responses: { "2XX": { description: "Made.", content: { "application/json": { schema } } } } } } } };
    const config = { integrations: { openApi: [{ name: "api", descriptionPath: "api.json" }] } };
    const run = async (status) => {
      const host = { ...fakeHost(() => ok({ id: 1 }, status)), openApi: { loadDescription: async () => definition, getOperation } };
      return (await runSpec({ tests: [{ steps: [{ httpRequest: { openApi: { operationId: "make", statusCode: 202 } } }] }] }, { host, config })).tests[0].steps[0];
    };
    assert.equal((await run(202)).result, "PASS");
    assert.equal((await run(201)).result, "FAIL");
  });

  it("runs an operation with a recursive schema, and checks the response against it", async function () {
    const { getOperation } = await import("../dist/core/portable/openapi.js");
    const node = { type: "object", required: ["name"], properties: { name: { type: "string" } } };
    node.properties.child = node;
    node.properties.properties = { type: "array", items: node };
    const content = { "application/json": { schema: node } };
    const definition = { servers: [{ url: "https://api.test" }], paths: { "/x": { post: { operationId: "tree", requestBody: { content }, responses: { 200: { description: "ok", content } } } } } };
    const config = { integrations: { openApi: [{ name: "api", descriptionPath: "api.json" }] } };
    const run = async (data) => {
      const host = { ...fakeHost(() => ok(data)), openApi: { loadDescription: async () => definition, getOperation } };
      const body = { name: "root", child: { name: "leaf" } };
      return (await runSpec({ tests: [{ steps: [{ httpRequest: { openApi: { operationId: "tree" }, request: { body } } }] }] }, { host, config })).tests[0].steps[0];
    };
    const good = await run({ name: "a", child: { name: "b", properties: [{ name: "c" }] } });
    assert.equal(good.result, "PASS", good.resultDescription);
    assert.equal((await run({ name: "a", child: { name: 5 } })).result, "FAIL");
    assert.equal((await run({ name: "a", properties: [{}] })).result, "FAIL");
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
      'MULTI="first',
      "# inside",
      'second" # after',
      "AFTER=1",
      "OPEN='never closed",
      "LAST=2",
      "",
    ].join("\r\n");
    assert.deepEqual(parseDotenv(text), dotenv.parse(text));
    for (const each of ['A="first\\"\nsecond"\nB=2', 'A="C:\\Temp\\"\nB="C:\\U\\"', "A='x\ny' # c\nB=1", 'A="x', 'A="a" b\nB=1'])
      assert.deepEqual(parseDotenv(each), dotenv.parse(each), each);
    assert.equal(parseDotenv(text).MULTI, "first\n# inside\nsecond");
    const files = { exists: (p) => p === ".env", read: () => text };
    const host = { ...fakeHost(() => ok({})), files };
    const [step] = (await runSpec({ tests: [{ steps: [{ loadVariables: ".env" }] }] }, { host })).tests[0].steps;
    assert.equal(step.result, "PASS");
    assert.equal(host.env.DOUBLE, "line\nnext");
  });

  it("fails loadVariables when its file can't be read, and routes on it", async function () {
    const read = () => {
      throw new Error("EACCES: permission denied");
    };
    const host = { ...fakeHost(() => ok({})), files: { exists: () => true, read } };
    const spec = { tests: [{ steps: [{ loadVariables: ".env", onFail: [{ goToStep: "end" }] }, { wait: 1 }, { stepId: "end", wait: 1 }] }] };
    const { steps } = (await runSpec(spec, { host })).tests[0];
    assert.deepEqual(steps.map((s) => s.result), ["FAIL", "PASS"]);
    assert.equal(steps[0].resultDescription, "Couldn't set variables from `.env`. Couldn't read the file: EACCES: permission denied.");
  });
});
