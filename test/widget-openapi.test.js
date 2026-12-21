// OpenAPI in the browser host (ADR 01301): loadDescription over fetch, and
// parity with the CLI on the repo's OpenAPI specs.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createBrowserHost } from "../dist/widget/browserHost.js";
import { runSpec } from "../dist/core/portable/index.js";
import { runTests } from "../dist/core/index.js";

// A fetch double that serves `files` (URL → text) and records each call.
function filesFetch(files) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const text = files[String(url)];
    return text === undefined ? new Response("not found", { status: 404, statusText: "Not Found" }) : new Response(text, { status: 200 });
  };
  return { fetch, calls };
}

// Serves a folder at `base`, like a static server.
function dirFetch(base, dir) {
  return async (url) => {
    const file = path.join(dir, decodeURIComponent(String(url).slice(base.length)));
    if (!String(url).startsWith(base) || !fs.existsSync(file)) return new Response("not found", { status: 404 });
    return new Response(fs.readFileSync(file, "utf8"), { status: 200 });
  };
}

const description = (schema) =>
  JSON.stringify({
    openapi: "3.0.3",
    info: { title: "t", version: "1" },
    servers: [{ url: "https://api.test" }],
    paths: { "/w": { get: { operationId: "getW", responses: { 200: { description: "ok", content: { "application/json": { schema } } } } } } },
  });

describe("browser host openApi", function () {
  it("loads a description once per host, so a run uses the one its confirmation checked", async function () {
    let loads = 0;
    const description = (method) => ({ openapi: "3.0.3", servers: [{ url: "https://api.test" }], paths: { "/x": { [method]: { operationId: "op", responses: { 200: { description: "ok" } } } } } });
    const fetch = async () => Response.json(description(loads++ ? "post" : "get"));
    const { openApi } = createBrowserHost({ fetch, baseUrl: "https://docs.test/" });
    const [first, again] = [await openApi.loadDescription("api.json"), await openApi.loadDescription("https://docs.test/api.json")];
    assert.ok(first.paths["/x"].get && again.paths["/x"].get);
    assert.equal(loads, 1);
    // A failed load is kept too: the confirmation and the run it's for agree.
    let up = false;
    const flaky = createBrowserHost({ baseUrl: "https://docs.test/", fetch: async () => (up ? Response.json(description("get")) : new Response("", { status: 503 })) });
    await assert.rejects(flaky.openApi.loadDescription("api.json"), /503/);
    up = true;
    await assert.rejects(flaky.openApi.loadDescription("api.json"), /503/);
  });

  it("resolves relative servers against where the description ended, and leaves the rest", async function () {
    const operation = (id, servers) => ({ operationId: id, ...(servers ? { servers } : {}), responses: { 200: { description: "ok" } } });
    const api = {
      openapi: "3.0.3",
      servers: [{ url: "/api/v3" }],
      paths: {
        "/a": { get: operation("a") },
        "/b": { servers: [{ url: "../v2/" }], get: operation("b"), post: operation("root", [{ url: "/" }]) },
        "/c": { get: operation("absolute", [{ url: "https://other.test" }]), post: operation("templated", [{ url: "{scheme}://x.test" }]) },
      },
    };
    const fetch = async () => Object.defineProperty(Response.json(api), "url", { value: "https://api.test/docs/openapi.json" });
    const { openApi } = createBrowserHost({ fetch, baseUrl: "https://docs.test/" });
    const definition = await openApi.loadDescription("old.json");
    const url = async (id) => (await openApi.getOperation(definition, id)).example.url;
    assert.equal(await url("a"), "https://api.test/api/v3/a");
    assert.equal(await url("b"), "https://api.test/v2/b");
    assert.equal(await url("root"), "https://api.test/b");
    assert.equal(await url("absolute"), "https://other.test/c");
    assert.equal(await url("templated"), "{scheme}://x.test/c");
  });

  it("gives up on a description or $ref that never finishes, headers or body", async function () {
    const real = AbortSignal.timeout;
    const limits = [];
    AbortSignal.timeout = (ms) => (limits.push(ms), real.call(AbortSignal, 20));
    const stalls = (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    const message = (file) => ({ message: `Couldn't read https://docs.test/${file}: the server didn't finish answering within 60 seconds.` });
    try {
      const noHeaders = createBrowserHost({ baseUrl: "https://docs.test/", fetch: (_url, { signal }) => stalls(signal) });
      await assert.rejects(noHeaders.openApi.loadDescription("api.json"), message("api.json"));
      const noBody = createBrowserHost({ baseUrl: "https://docs.test/", fetch: async (_url, { signal }) => ({ ok: true, url: "", text: () => stalls(signal) }) });
      await assert.rejects(noBody.openApi.loadDescription("api.json"), message("api.json"));
      const ref = createBrowserHost({
        baseUrl: "https://docs.test/",
        fetch: async (url, { signal }) => (String(url).endsWith("ref.json") ? stalls(signal) : new Response(description({ $ref: "./ref.json" }))),
      });
      await assert.rejects(ref.openApi.loadDescription("api.json"), /ref\.json: the server didn't finish answering/);
      assert.deepEqual([...new Set(limits)], [60000]);
    } finally {
      AbortSignal.timeout = real;
    }
  });

  it("resolves a relative description against the base URL, omits credentials, and fetches remote $refs", async function () {
    const { fetch, calls } = filesFetch({
      "https://docs.test/specs/api.json": description({ $ref: "./schemas.json#/W" }),
      "https://docs.test/specs/schemas.json": JSON.stringify({ W: { type: "object", properties: { n: { $ref: "https://cdn.test/n.json" } } } }),
      "https://cdn.test/n.json": JSON.stringify({ type: "integer", default: 7 }),
    });
    const host = createBrowserHost({ fetch, baseUrl: "https://docs.test/specs/page.html" });
    const definition = await host.openApi.loadDescription("api.json");
    assert.deepEqual(calls.map((c) => c.url), ["https://docs.test/specs/api.json", "https://docs.test/specs/schemas.json", "https://cdn.test/n.json"]);
    assert.ok(calls.every((c) => c.init.credentials === "omit"));
    assert.deepEqual(definition.paths["/w"].get.responses[200].content["application/json"].schema, {
      type: "object",
      properties: { n: { type: "integer", default: 7 } },
    });
    const operation = await host.openApi.getOperation(definition, "getW");
    assert.equal(operation.example.url, "https://api.test/w");
    assert.deepEqual(operation.example.response.body, { n: 7 });
  });

  it("resolves a redirected description's $refs against the URL it ended at", async function () {
    const { fetch, calls } = filesFetch({
      "https://docs.test/v2/api.json": description({ $ref: "./schemas.json#/W" }),
      "https://docs.test/v2/schemas.json": JSON.stringify({ W: { type: "object", properties: { n: { type: "integer", example: 3 } } } }),
    });
    const redirecting = async (url, init) => {
      if (String(url) !== "https://docs.test/alias/api.json") return fetch(url, init);
      const res = await fetch("https://docs.test/v2/api.json", init);
      Object.defineProperty(res, "url", { value: "https://docs.test/v2/api.json" });
      return res;
    };
    const host = createBrowserHost({ fetch: redirecting, baseUrl: "https://docs.test/" });
    const definition = await host.openApi.loadDescription("alias/api.json");
    assert.equal(definition.paths["/w"].get.responses[200].content["application/json"].schema.properties.n.example, 3);
    assert.ok(!calls.some((c) => c.url === "https://docs.test/alias/schemas.json"));
  });

  it("says which description it couldn't read, and why", async function () {
    const host = createBrowserHost({ fetch: filesFetch({}).fetch, baseUrl: "https://docs.test/" });
    await assert.rejects(host.openApi.loadDescription("missing.json"), {
      message: "Couldn't read https://docs.test/missing.json: the server returned 404 Not Found.",
    });
    const offline = createBrowserHost({ fetch: async () => { throw new TypeError("Failed to fetch"); }, baseUrl: "https://docs.test/" });
    await assert.rejects(offline.openApi.loadDescription("https://api.test/openapi.json"), {
      message: "Couldn't read https://api.test/openapi.json: the request was blocked (often CORS: the server must allow this page's origin) or the server was unreachable.",
    });
  });
});

describe("OpenAPI specs: CLI and browser host give the same step results", function () {
  this.timeout(60000);
  const httpDir = path.resolve("test/core-artifacts/http");
  const BASE = "http://fixtures.test/";
  let tmp;
  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-widget-openapi-"));
    fs.copyFileSync(path.join(httpDir, "reqres.openapi.json"), path.join(tmp, "reqres.openapi.json"));
    fs.copyFileSync(path.join(httpDir, "widgets-defaults.openapi.json"), path.join(tmp, "widgets-defaults.openapi.json"));
    // Test-level openApi, a config integration, and a description that isn't there.
    fs.writeFileSync(
      path.join(tmp, "levels.spec.json"),
      JSON.stringify({
        specId: "openapi-levels",
        openApi: [{ name: "gone", descriptionPath: "./missing.openapi.json" }],
        tests: [
          {
            openApi: [{ name: "reqres", descriptionPath: "./reqres.openapi.json", server: "https://reqres.in/api", mockResponse: true, validateAgainstSchema: "none" }],
            steps: [
              { httpRequest: { openApi: "getUsers", statusCodes: [200], response: {} } },
              { httpRequest: { openApi: { name: "reqres", operationId: "getUsers" }, statusCodes: [200], response: {} } },
              { httpRequest: { openApi: { operationId: "getWidgetDefaults", mockResponse: true } } },
            ],
          },
          { steps: [{ httpRequest: { openApi: { name: "gone", operationId: "getUsers" } } }] },
          { steps: [{ httpRequest: { openApi: { operationId: "nowhere" } } }] },
        ],
      })
    );
  });
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const cases = [
    [httpDir, "openapi-string-shorthand.spec.json"],
    [httpDir, "openapi-shared-description-multitest.spec.json"],
    [httpDir, "openapi-mock-defaults.spec.json"],
    [null, "levels.spec.json", [["PASS", "PASS", "PASS"], ["FAIL"], ["FAIL"]]],
  ];
  for (const [dirOrNull, name, expected] of cases) {
    it(name, async function () {
      const dir = dirOrNull ?? tmp;
      const integration = { name: "widgets", descriptionPath: path.join(tmp, "widgets-defaults.openapi.json"), mockResponse: true };
      const cli = await runTests({ input: path.join(dir, name), logLevel: "silent", integrations: { openApi: [integration] } });
      const fromCli = cli.specs[0].tests.map((test) => test.contexts[0].steps.map((s) => [s.result, s.resultDescription]));

      const spec = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      const fetch = async (url) =>
        String(url).startsWith(BASE + "integration/") ? dirFetch(BASE + "integration/", tmp)(url) : dirFetch(BASE, dir)(url);
      const host = createBrowserHost({ fetch, baseUrl: BASE + name });
      const config = { logLevel: "silent", integrations: { openApi: [{ ...integration, descriptionPath: BASE + "integration/widgets-defaults.openapi.json" }] } };
      const report = await runSpec(spec, { host, config });
      const fromBrowser = report.tests.map((test) => test.steps.map((s) => [s.result, s.resultDescription]));

      // The CLI logs why a description is missing. A page has no log, so its step says it.
      const why = " Couldn't read http://fixtures.test/missing.openapi.json: the server returned 404.";
      assert.equal(fromBrowser.flat().filter(([, text]) => text.endsWith(why)).length, name === "levels.spec.json" ? 2 : 0);
      assert.deepEqual(fromBrowser.map((steps) => steps.map(([result, text]) => [result, text.replace(why, "")])), fromCli);
      const results = fromCli.map((steps) => steps.map(([result]) => result));
      // Both hosts could be wrong the same way, so each case has an outcome of its own.
      assert.deepEqual(results, expected ?? results.map((steps) => steps.map(() => "PASS")));
      assert.ok(results.flat().length > 0);
    });
  }
});
