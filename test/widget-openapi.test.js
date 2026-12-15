// OpenAPI in the browser host (ADR 01292): loadDescription over fetch, and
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
    // A failed load isn't kept.
    let up = false;
    const flaky = createBrowserHost({ baseUrl: "https://docs.test/", fetch: async () => (up ? Response.json(description("get")) : new Response("", { status: 503 })) });
    await assert.rejects(flaky.openApi.loadDescription("api.json"), /503/);
    up = true;
    assert.ok(await flaky.openApi.loadDescription("api.json"));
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
    [null, "levels.spec.json"],
  ];
  for (const [dirOrNull, name] of cases) {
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

      assert.deepEqual(fromBrowser, fromCli);
      assert.ok(fromCli.flat().length > 0);
    });
  }
});
