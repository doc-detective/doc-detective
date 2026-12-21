// ADR 01300: the CLI (runTests -> runContext) and the portable runSpec run the
// same step loop. One spec goes through both against the same local server,
// and every test and step must come out the same: guard `if`, routing,
// retries, `goToStep` visits, the onX handlers, `unsafe`, and test/spec `if`.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { runTests } from "../dist/core/index.js";
import { runSpec } from "../dist/core/portable/index.js";

// Per-key call counts for /flaky/<key>?fails=N: 503 for the first N calls, then 200.
const calls = new Map();
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const flaky = url.pathname.match(/^\/flaky\/(.+)$/);
  if (flaky) {
    const n = (calls.get(flaky[1]) ?? 0) + 1;
    calls.set(flaky[1], n);
    return send(n > Number(url.searchParams.get("fails") ?? 2) ? 200 : 503, { n });
  }
  if (url.pathname === "/next") {
    const n = (calls.get("next") ?? 0) + 1;
    calls.set("next", n);
    return send(200, { n, to: n < 3 ? "page" : "end" });
  }
  if (url.pathname.startsWith("/page/")) {
    calls.set("pages", [...(calls.get("pages") ?? []), url.pathname.slice(6)]);
    const last = url.pathname.endsWith("/3");
    return send(last ? 200 : 503, {});
  }
  const status = url.pathname.match(/^\/status\/(\d+)$/);
  if (status) return send(Number(status[1]), {});
  send(200, { value: "abc" });
});

// An axios-shaped host over fetch, as the browser host is.
function fetchHost(env) {
  return {
    name: "fake",
    env,
    log: () => {},
    async http(req) {
      const url = new URL(req.url);
      for (const [k, v] of Object.entries(req.params ?? {})) url.searchParams.set(k, v);
      const res = await fetch(url, { method: (req.method ?? "get").toUpperCase(), headers: req.headers });
      const text = await res.text();
      let data = text;
      try {
        data = JSON.parse(text);
      } catch {}
      const out = { status: res.status, statusText: res.statusText, headers: Object.fromEntries(res.headers), data };
      if (req.validateStatus && !req.validateStatus(res.status)) throw Object.assign(new Error("status"), { response: out });
      return out;
    },
  };
}

function flowSpec(base) {
  const ok = { httpRequest: { url: `${base}/ok` } };
  return {
    specId: "parity",
    tests: [
      {
        testId: "guards",
        steps: [
          { stepId: "first", ...ok },
          { ...ok, if: "$$steps.first.outputs.response.statusCode == 200", description: "runs" },
          { ...ok, if: "$$steps.first.outputs.response.statusCode == 404", description: "skips" },
          { ...ok, description: "after the skip" },
        ],
      },
      {
        testId: "retry",
        steps: [
          { httpRequest: { url: `${base}/flaky/retry?fails=2` }, onFail: [{ retry: { limit: 3 } }] },
          { httpRequest: { url: `${base}/flaky/exhaust?fails=9` }, onFail: [{ retry: { limit: 1 } }, { continue: true }] },
          { ...ok, description: "after continue" },
        ],
      },
      {
        testId: "goto",
        steps: [
          { stepId: "poll", httpRequest: { url: `${base}/flaky/poll?fails=2` }, onFail: [{ goToStep: "poll" }] },
          { httpRequest: { url: `${base}/status/500` }, onFail: [{ goToStep: "cleanup" }] },
          { ...ok, description: "jumped over" },
          { stepId: "cleanup", ...ok },
        ],
      },
      {
        testId: "handlers",
        steps: [
          { ...ok, if: "$$steps.nothing.outputs.x == 1", onSkip: [{ goToStep: "target" }] },
          { ...ok, description: "jumped over by onSkip" },
          { stepId: "target", ...ok, onPass: [{ stop: "test" }] },
          { ...ok, description: "stopped by onPass" },
        ],
      },
      {
        testId: "unknown-target",
        steps: [{ ...ok, onPass: [{ goToStep: "nowhere" }] }, ok],
      },
      {
        testId: "failure-stops",
        steps: [{ httpRequest: { url: `${base}/status/404` } }, ok],
      },
      {
        testId: "unsafe",
        steps: [{ ...ok, unsafe: true }, { wait: false, onSkip: [{ retry: { limit: 1 } }] }, ok],
      },
      { testId: "test-if", if: "$DD_FLOW_GATE == on", steps: [ok] },
    ],
  };
}

const shape = (tests) =>
  tests.map((t) => ({
    testId: t.testId,
    result: t.result,
    steps: t.steps.map((s) => [s.stepId, s.result, s.resultDescription, s.attempts, s.visit]),
  }));

describe("step loop parity: CLI runContext and portable runSpec (ADR 01300)", function () {
  this.timeout(60000);
  let base;
  let tempDir;
  before(async () => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-loop-parity-"));
  });
  after(() => {
    server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("gives the same tests and steps in both", async function () {
    const spec = flowSpec(base);
    const file = path.join(tempDir, "parity.spec.json");
    fs.writeFileSync(file, JSON.stringify(spec));

    calls.clear();
    const gate = process.env.DD_FLOW_GATE;
    process.env.DD_FLOW_GATE = "off";
    let cli;
    try {
      cli = await runTests({ input: file, logLevel: "silent", autoScreenshot: false, autoRecord: false });
    } finally {
      if (gate === undefined) delete process.env.DD_FLOW_GATE;
      else process.env.DD_FLOW_GATE = gate;
    }
    const cliTests = cli.specs[0].tests.map((t) => ({
      testId: t.testId,
      result: t.result,
      steps: t.contexts[0].steps,
    }));

    calls.clear();
    const portable = await runSpec(structuredClone(spec), { host: fetchHost({ DD_FLOW_GATE: "off" }) });

    // Unsafe-skip wording names each host's switch; the result is the same.
    const unsafe = (tests) =>
      tests.map((t) => ({
        ...t,
        steps: t.steps.map((s) => [...s.slice(0, 2), /unsafe/.test(s[2] ?? "") ? "unsafe" : s[2], ...s.slice(3)]),
      }));
    const expected = unsafe(shape(cliTests));
    assert.deepEqual(unsafe(shape(portable.tests)), expected);

    // The parity is about the right behavior, not shared mistakes.
    const byId = Object.fromEntries(expected.map((t) => [t.testId, t]));
    assert.deepEqual(byId.guards.steps.map((s) => s[1]), ["PASS", "PASS", "SKIPPED", "PASS"]);
    assert.deepEqual(byId.retry.steps.map((s) => [s[1], s[3]]), [["PASS", 3], ["FAIL", 2], ["PASS", undefined]]);
    assert.deepEqual(byId.goto.steps.map((s) => [s[1], s[4]]), [
      ["FAIL", undefined],
      ["FAIL", 2],
      ["PASS", 3],
      ["FAIL", undefined],
      ["PASS", undefined],
    ]);
    assert.deepEqual(byId.handlers.steps.map((s) => s[1]), ["SKIPPED", "PASS", "SKIPPED"]);
    assert.deepEqual(byId["unknown-target"].steps.map((s) => s[1]), ["FAIL", "SKIPPED"]);
    assert.deepEqual(byId["failure-stops"].steps.map((s) => s[1]), ["FAIL", "SKIPPED"]);
    assert.deepEqual(byId.unsafe.steps.map((s) => [s[1], s[3]]), [["SKIPPED", undefined], ["SKIPPED", 2], ["PASS", undefined]]);
    assert.equal(byId["test-if"].result, "SKIPPED");
    // Generated stepIds match too: the steps with no stepId got the same one.
    assert.match(byId.guards.steps[1][0], /^guards~s[0-9a-f]{8}$/);
  });

  it("reads a variable's current value on each visit, in the request and the routing, in both", async function () {
    const steps = [
      { stepId: "page", httpRequest: { url: `${base}/next` }, variables: { DD_CURSOR: "$$response.body.n", DD_TO: "$$response.body.to" } },
      // 503 until the cursor reaches 3, so the step's routing decides.
      { stepId: "follow", httpRequest: { url: `${base}/page/$DD_CURSOR` }, onFail: [{ goToStep: "$DD_TO" }] },
      { stepId: "end", wait: 1 },
    ];
    const spec = { tests: [{ testId: "cursor", steps }] };
    const file = path.join(tempDir, "cursor.spec.json");
    fs.writeFileSync(file, JSON.stringify(spec));
    const results = (list) => list.map((s) => [s.result, s.visit]);
    const url = (list) => list.filter((s) => s.stepId === "follow").map((s) => s.httpRequest.url.split("/").pop());

    calls.clear();
    let cli;
    try {
      cli = await runTests({ input: file, logLevel: "silent", autoScreenshot: false, autoRecord: false });
    } finally {
      delete process.env.DD_CURSOR;
      delete process.env.DD_TO;
    }
    const cliSteps = cli.specs[0].tests[0].contexts[0].steps;
    assert.deepEqual(calls.get("pages"), ["1", "2", "3"]);
    assert.deepEqual(url(cliSteps), ["1", "2", "3"]);

    calls.clear();
    const portable = await runSpec(structuredClone(spec), { host: fetchHost({}) });
    assert.deepEqual(calls.get("pages"), ["1", "2", "3"]);
    assert.deepEqual(url(portable.tests[0].steps), ["1", "2", "3"]);
    assert.deepEqual(results(portable.tests[0].steps), results(cliSteps));
  });

  it("fails only the step whose variable refers back to itself, in both", async function () {
    const spec = { tests: [{ testId: "loop", steps: [{ checkLink: `${base}/$DD_LOOP`, onFail: [{ continue: true }] }, { wait: 1 }] }] };
    const file = path.join(tempDir, "loop.spec.json");
    fs.writeFileSync(file, JSON.stringify(spec));
    process.env.DD_LOOP = "$DD_LOOP";
    let cli;
    try {
      cli = await runTests({ input: file, logLevel: "silent", autoScreenshot: false, autoRecord: false });
    } finally {
      delete process.env.DD_LOOP;
    }
    const portable = await runSpec(structuredClone(spec), { host: fetchHost({ DD_LOOP: "$DD_LOOP" }) });
    for (const steps of [cli.specs[0].tests[0].contexts[0].steps, portable.tests[0].steps]) {
      assert.deepEqual(steps.map((s) => s.result), ["FAIL", "PASS"]);
      assert.equal(steps[0].resultDescription, "Couldn't expand the variable `DD_LOOP`: its value refers back to itself.");
    }
  });

  it("skips every test of a spec whose own `if` is false, in both, with no requests", async function () {
    const spec = {
      specId: "spec-if",
      if: "$DD_SPEC_GATE == on",
      tests: [
        { testId: "one", steps: [{ httpRequest: { url: `${base}/flaky/spec-if-one` } }] },
        { testId: "two", steps: [{ httpRequest: { url: `${base}/flaky/spec-if-two` } }] },
      ],
    };
    const file = path.join(tempDir, "spec-if.spec.json");
    fs.writeFileSync(file, JSON.stringify(spec));

    calls.clear();
    const gate = process.env.DD_SPEC_GATE;
    process.env.DD_SPEC_GATE = "off";
    let cli;
    try {
      cli = await runTests({ input: file, logLevel: "silent", autoScreenshot: false, autoRecord: false });
    } finally {
      if (gate === undefined) delete process.env.DD_SPEC_GATE;
      else process.env.DD_SPEC_GATE = gate;
    }
    assert.deepEqual(cli.specs[0].tests.map((t) => t.result), ["SKIPPED", "SKIPPED"]);
    assert.equal(calls.size, 0);

    const portable = await runSpec(structuredClone(spec), { host: fetchHost({ DD_SPEC_GATE: "off" }) });
    assert.deepEqual(portable.tests.map((t) => t.result), ["SKIPPED", "SKIPPED"]);
    assert.equal(calls.size, 0);
  });
});
