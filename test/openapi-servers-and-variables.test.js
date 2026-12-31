// ADR 01304: the CLI (runTests) and runSpec with the browser host, on one spec
// against one local server. Each case compares the requests the server got, the
// results, and the descriptions, and then what they should be, since both hosts
// could be wrong the same way.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import axios from "axios";
import { runTests } from "../dist/core/index.js";
import { runSpec, prepareStep, replaceEnvs } from "../dist/core/portable/index.js";
import { runStepLoop } from "../dist/core/portable/loop.js";
import { createBrowserHost } from "../dist/widget/browserHost.js";

const ok = { 200: { description: "ok" } };
const describeApi = (servers) => ({
  openapi: "3.0.3",
  info: { title: "t", version: "1" },
  servers,
  paths: {
    "/users": { get: { operationId: "list", responses: ok } },
    "/users/{id}": { get: { operationId: "one", parameters: [{ name: "id", in: "path", required: true, example: "7" }], responses: ok } },
  },
});

describe("OpenAPI servers and variables, in the CLI and runSpec (ADR 01304)", function () {
  this.timeout(60000);
  let server, base, dir;
  let hits = [];
  let next = 0;
  const descriptions = {};
  const bodies = {};
  before(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://x");
      let text = "";
      req.on("data", (chunk) => (text += chunk));
      req.on("end", () => {
        const send = (status, body, headers = {}) => {
          res.writeHead(status, { "content-type": "application/json", ...headers });
          res.end(JSON.stringify(body));
        };
        const api = descriptions[url.pathname.replace(/^\/docs\//, "")];
        if (api) return send(200, api);
        if (url.pathname === "/moved.json") return send(302, {}, { location: "/docs/relative.json" });
        // A GET's body isn't part of the comparison: axios sends `{}`, and fetch can't send one.
        hits.push(req.url + (req.method === "POST" ? ` ${text}` : "") + (req.headers["x-note"] === undefined ? "" : ` [${req.headers["x-note"]}]`));
        if (url.pathname === "/next") return send(200, { n: ++next });
        if (bodies[url.pathname]) return send(200, bodies[url.pathname]);
        send(200, req.method === "POST" ? JSON.parse(text) : {});
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    base = `http://127.0.0.1:${port}`;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-openapi-servers-"));
    Object.assign(descriptions, {
      "variables.json": describeApi([{ url: "http://{host}:{port}/{version}", variables: { host: { default: "127.0.0.1" }, port: { default: port }, version: { default: "v1", enum: ["v1", "v2"] } } }]),
      "relative.json": describeApi([{ url: "/v2" }]),
      "tenant.json": { ...describeApi([{ url: `${base}/{tenant}`, variables: { tenant: { default: "demo" } } }]), paths: { "/users": { get: { operationId: "list", parameters: [{ name: "tenant", in: "path", required: true, example: "acme" }], responses: ok } } } },
      "env.json": describeApi([{ url: "$DD_API_URL/v5" }]),
      "clash.json": describeApi([{ url: `${base}/{id}`, variables: { id: { default: "tenant" } } }]),
    });
    for (const [name, api] of Object.entries(descriptions)) fs.writeFileSync(path.join(dir, name), JSON.stringify(api));
  });
  after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const shape = (steps) => steps.map((s) => [s.result, s.resultDescription]);
  let files = 0;
  async function cli(spec, { env = {}, name = "spec.json", ...config } = {}) {
    const file = path.join(dir, `case-${++files}.${name}`);
    fs.writeFileSync(file, JSON.stringify(spec));
    const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
    Object.assign(process.env, env);
    hits = [];
    next = 0;
    try {
      const report = await runTests({ input: file, logLevel: "silent", autoScreenshot: false, autoRecord: false, ...config });
      const steps = report.specs[0].tests.flatMap((t) => t.contexts[0].steps);
      return { steps: shape(steps), hits };
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }
  async function portable(spec, { env = {} } = {}) {
    hits = [];
    next = 0;
    const report = await runSpec(structuredClone(spec), { host: createBrowserHost({ baseUrl: `${base}/docs/`, env: { ...env } }) });
    return { steps: shape(report.tests.flatMap((t) => t.steps)), hits };
  }
  async function both(spec, options) {
    const [fromCli, fromRunSpec] = [await cli(spec, options), await portable(spec, options)];
    assert.deepEqual(fromRunSpec, fromCli);
    return fromCli;
  }
  const step = (httpRequest) => ({ tests: [{ steps: [{ httpRequest }] }] });
  const list = (descriptionPath, openApi = {}) => step({ openApi: { descriptionPath, operationId: "list", ...openApi } });
  const remote = (name) => `${base}/docs/${name}`;

  describe("server variables and relative servers", function () {
    // The ADR's table is the expected result, so the two can't disagree. Its hosts
    // are made up: axios's adapter and the widget's fetch answer in their place.
    it("sends each server shape where ADR 01304's table says", async function () {
      const API = "https://api.example.test/docs/openapi.json";
      const shapes = [
        "https://other.example.test/v1", "https://{region}.example.test/v1", "other.example.test/v1", "/v2", "/{version}", "./v1", "../v1", "./", "/",
        "//other.example.test/v1", "$API_URL/v1",
      ];
      const savedAdapter = axios.defaults.adapter;
      const observe = async (url) => {
        const api = describeApi([{ url, variables: { region: { default: "eu" }, version: { default: "v4" } } }]);
        const file = path.join(dir, "shape.json");
        fs.writeFileSync(file, JSON.stringify(api));
        const sent = [];
        const answer = (to) => {
          // A copy each time: the loader resolves its servers in place.
          if (to === API) return structuredClone(api);
          sent.push(new URL(to).href);
          return {};
        };
        axios.defaults.adapter = async (config) => ({ data: answer(config.url), status: 200, statusText: "OK", headers: {}, config });
        const cell = ({ result, resultDescription, httpRequest }) => {
          if (sent.length) return `\`${sent.splice(0).join(" ")}\``;
          if (result === "PASS") return `Passes, \`${httpRequest.url}\``;
          assert.match(resultDescription, /^Couldn't send the request: the server in the OpenAPI description is relative.*Set `server`/);
          return "Fails";
        };
        const run = async (descriptionPath, { mockResponse, ...config } = {}) => {
          const file = path.join(dir, `case-${++files}.spec.json`);
          fs.writeFileSync(file, JSON.stringify(list(descriptionPath, mockResponse ? { mockResponse } : {})));
          const report = await runTests({ input: file, logLevel: "silent", autoScreenshot: false, autoRecord: false, ...config });
          return cell(report.specs[0].tests[0].contexts[0].steps[0]);
        };
        const origin = "https://staging.example.test";
        const joined = await run(API, { origin });
        assert.equal(await run(file, { origin }), joined, "an `origin` wins wherever the description came from");
        const cells = [joined, await run(API), await run(file), await run(file, { mockResponse: true })];
        const fetch = async (to) => Response.json(answer(String(to)));
        const report = await runSpec(list(API), { host: createBrowserHost({ fetch, baseUrl: API, env: { API_URL: "" } }) });
        return `| \`${url}\` | ${[...cells, cell(report.tests[0].steps[0])].join(" | ")} |`;
      };
      const saved = { API_URL: process.env.API_URL, DOC_DETECTIVE_ALLOW_LOCAL_URLS: process.env.DOC_DETECTIVE_ALLOW_LOCAL_URLS };
      // The plain loader looks up no names, so nothing here needs a network.
      Object.assign(process.env, { API_URL: "", DOC_DETECTIVE_ALLOW_LOCAL_URLS: "1" });
      const rows = [];
      try {
        for (const url of shapes) rows.push(await observe(url));
      } finally {
        axios.defaults.adapter = savedAdapter;
        for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : (process.env[key] = value);
      }
      const adr = fs.readFileSync("adrs/01304-follow-openapi-servers-and-read-current-variables.md", "utf8").split(/\r?\n/);
      const start = adr.findIndex((line) => line.startsWith("| `servers` URL |")) + 2;
      assert.deepEqual(adr.slice(start, start + rows.length), rows);
      assert.equal(adr[start + rows.length], "");
    });

    it("fills a variable that has a value in a server, in both", async function () {
      assert.deepEqual((await both(list(remote("env.json")), { env: { DD_API_URL: base } })).hits, ["/v5/users"]);
    });

    it("resolves a relative server against where a redirect ended, in both", async function () {
      descriptions["relative.json"].servers[0].url = "./v2";
      try {
        assert.deepEqual((await both(list(`${base}/moved.json`))).hits, ["/docs/v2/users"]);
      } finally {
        descriptions["relative.json"].servers[0].url = "/v2";
      }
    });

    it("lets the step's or the integration's `server` win, in both", async function () {
      assert.deepEqual((await both(list(remote("relative.json"), { server: `${base}/mine` }))).hits, ["/mine/users"]);
      const integration = { ...step({ openApi: { name: "api", operationId: "list" } }), openApi: [{ name: "api", descriptionPath: remote("variables.json"), server: `${base}/theirs` }] };
      assert.deepEqual((await both(integration)).hits, ["/theirs/users"]);
    });

    it("fills a path parameter that shares a server variable's name, in both", async function () {
      const { hits } = await both(list(remote("clash.json"), { operationId: "one", useExample: "request" }));
      assert.deepEqual(hits, ["/tenant/users/7"]);
    });

    it("keeps a path parameter that only the server uses, in both", async function () {
      assert.deepEqual((await both(list(remote("tenant.json")))).hits, ["/acme/users"]);
    });

    it("keeps it for that operation alone, when others share its server, in both", async function () {
      const servers = [{ url: `${base}/{region}`, variables: { region: { default: "eu" } } }];
      const parameter = { name: "region", in: "path", required: true, example: "west" };
      // `first` declares a parameter its path doesn't use, which isn't valid OpenAPI.
      descriptions["shared.json"] = {
        ...describeApi(servers),
        paths: {
          "/a": { get: { operationId: "first", parameters: [parameter], responses: ok } },
          "/b/{region}": { get: { operationId: "second", parameters: [parameter], responses: ok } },
          "/c": { get: { operationId: "third", responses: ok } },
        },
      };
      for (const [operationId, expected] of [["first", "/west/a"], ["second", "/eu/b/west"], ["third", "/eu/c"]]) {
        assert.deepEqual((await both(list(remote("shared.json"), { operationId }))).hits, [expected]);
      }
    });

    it("resolves a server once, however many paths share it", async function () {
      // Each path resolved it again, and this default doubles every time.
      descriptions["twice.json"] = describeApi([{ url: `${base}/{v}`, variables: { v: { default: "x{v}" } } }]);
      assert.deepEqual((await both(list(remote("twice.json")))).hits, ["/x%7Bv%7D/users"]);
    });

    it("builds an Arazzo step's URL from the same servers, in both", async function () {
      const doc = (name) => ({
        arazzo: "1.0.1",
        info: { title: "t", version: "1" },
        sourceDescriptions: [{ name: "api", type: "openapi", url: remote(name) }],
        workflows: [{ workflowId: "w", steps: [{ stepId: "s", operationId: "one", parameters: [{ name: "id", in: "path", value: "9" }], successCriteria: [{ condition: "$statusCode == 200" }] }] }],
      });
      for (const [name, expected] of [["variables.json", "/v1/users/9"], ["relative.json", "/v2/users/9"]]) {
        assert.deepEqual((await both(doc(name), { name: "arazzo.json" })).hits, [expected]);
      }
      // The CLI's `origin` still comes first.
      assert.deepEqual((await cli(doc("relative.json"), { name: "arazzo.json", origin: `${base}/staging` })).hits, ["/staging/v2/users/9"]);
    });

    it("keeps the CLI's `origin` first, for a step's, a spec's, and the config's description", async function () {
      const origin = `${base}/staging`;
      const named = step({ openApi: { name: "api", operationId: "list" } });
      const entry = { name: "api", descriptionPath: remote("relative.json") };
      assert.deepEqual((await cli({ ...named, openApi: [entry] }, { origin })).hits, ["/staging/v2/users"]);
      assert.deepEqual((await cli(named, { origin, integrations: { openApi: [entry] } })).hits, ["/staging/v2/users"]);
      assert.deepEqual((await cli({ ...named, openApi: [entry] })).hits, ["/v2/users"]);
      assert.deepEqual((await cli(named, { integrations: { openApi: [entry] } })).hits, ["/v2/users"]);
    });

    it("names `server` for a local file's relative server, unless the author set the path", async function () {
      const { steps, hits } = await cli(list(path.join(dir, "relative.json")));
      assert.deepEqual(hits, []);
      assert.deepEqual(steps, [
        ["FAIL", "Couldn't send the request: the server in the OpenAPI description is relative, and the config has no `origin` to join `/v2/users` to. Set `server` in the step's `openApi`, or set `origin` in the config."],
      ]);
      // `server` is set already, so the message doesn't say to set it.
      const relative = await cli(list(path.join(dir, "variables.json"), { server: "/mine" }));
      assert.match(relative.steps[0][1], /^Couldn't send the request: `\/mine\/users` is a path, and the config has no `origin`\./);
      // A path the step sets is the author's, so it gets the message about the config.
      const own = await cli(step({ url: "/mine", openApi: { descriptionPath: path.join(dir, "relative.json"), operationId: "list" } }));
      assert.match(own.steps[0][1], /^Couldn't send the request: `\/mine` is a path, and the config has no `origin`\. Set `origin` in the config, or use an absolute URL\.$/);
    });
  });

  describe("`allowAdditionalFields: false` with arrays", function () {
    const rows = [
      ["a root item, by index", [{ id: 1 }], [{ id: 1, secret: "x" }, { id: 2 }], ["[0].secret"]],
      ["an extra root item isn't a field", [{ id: 1 }], [{ id: 1 }, { id: 2, secret: "x" }], []],
      ["a nested item, wherever it is", { items: [{ id: 1 }] }, { items: [{ id: 9 }, { id: 1, secret: "x" }] }, ["items[1].secret"]],
      ["a nested item with an exact match", { items: [{ id: 1 }] }, { items: [{ id: 1, secret: "x" }, { id: 1 }] }, []],
      ["an array in a root array, by containment", [[{ id: 1 }]], [[{ id: 2 }, { id: 1, secret: "x" }]], ["[0][1].secret"]],
      ["an object in a nested item", { items: [{ user: { id: 1 } }] }, { items: [{ user: { id: 1, secret: "x" } }] }, ["items[0].user.secret"]],
      ["two expected items that match one", { items: [{ id: 1 }, { id: 1 }] }, { items: [{ id: 1, secret: "x" }] }, ["items[0].secret"]],
      ["an empty object in an array allows no keys", [{}], [{ id: 1 }], ["[0].id"]],
      ["a nested array under an empty key", { "": [{ id: 1 }] }, { "": [{ id: 2, secret: "x" }, { id: 1 }] }, []],
      ["an empty root array sets no constraint", [], [{ id: 1 }], []],
      ["items that aren't objects", { tags: ["a", null] }, { tags: [null, "b", "a"] }, []],
    ];
    for (const [name, expected, actual, fields] of rows) {
      it(`${name}, in both`, async function () {
        bodies["/body"] = actual;
        const { steps } = await both(step({ url: `${base}/body`, allowAdditionalFields: false, response: { body: expected } }));
        const matched = "Expected response body was present in actual response body.";
        assert.deepEqual(steps, [[fields.length ? "FAIL" : "PASS", `Returned 200. ${fields.length ? `Couldn't match the response body: it has unexpected fields ${fields.map((field) => `\`${field}\``).join(", ")}. Set \`allowAdditionalFields\` to \`true\` to allow them. ` : ""}${matched}`]]);
      });
    }

    it("leaves an item nothing matches to the body check, in both", async function () {
      bodies["/body"] = { items: [{ id: 2, secret: "x" }] };
      const { steps } = await both(step({ url: `${base}/body`, allowAdditionalFields: false, response: { body: { items: [{ id: 1 }] } } }));
      assert.equal(steps[0][0], "FAIL");
      assert.doesNotMatch(steps[0][1], /unexpected fields/);
    });
  });

  describe("empty variables", function () {
    const env = { DD_EMPTY: "", DD_ALIAS: "$DD_EMPTY" };

    it("become empty text in a request and its checks, and an unset one stays, in both", async function () {
      const body = { whole: "$DD_EMPTY", part: "a$DD_EMPTY", alias: "$DD_ALIAS", list: ["$DD_EMPTY"], unset: "$DD_NEVER_SET" };
      const { steps, hits } = await both(
        step({
          url: `${base}/echo?q=$DD_EMPTY.`,
          method: "post",
          request: { headers: { "x-note": "n$DD_EMPTY" }, body },
          response: { body: { whole: "$DD_EMPTY" } },
        }),
        { env }
      );
      assert.deepEqual(hits, ['/echo?q=. {"whole":"","part":"a","alias":"","list":[""],"unset":"$DD_NEVER_SET"} [n]']);
      assert.equal(steps[0][0], "PASS");
    });

    it("come from a step that exported an empty value, in both", async function () {
      const spec = {
        tests: [
          {
            steps: [
              { httpRequest: { url: `${base}/echo`, method: "post", request: { body: { cursor: "" } } }, variables: { DD_CURSOR: "$$response.body.cursor" } },
              { httpRequest: { url: `${base}/page?after=$DD_CURSOR` } },
            ],
          },
        ],
      };
      try {
        assert.deepEqual((await both(spec)).hits, ['/echo {"cursor":""}', "/page?after="]);
      } finally {
        delete process.env.DD_CURSOR;
      }
    });

    it("are empty in an integration's headers and server, in both", async function () {
      const spec = {
        ...step({ openApi: { name: "api", operationId: "list" } }),
        openApi: [{ name: "api", descriptionPath: remote("relative.json"), server: `${base}/s$DD_EMPTY`, headers: { "x-note": "n$DD_EMPTY" } }],
      };
      assert.deepEqual((await both(spec, { env })).hits, ["/s/users [n]"]);
    });

    // Each sent nothing before ADR 01304 too. Filled in, the first three would go
    // to the description's server or the config's origin, which the author didn't choose.
    for (const [name, httpRequest] of [
      ["server", { openApi: { descriptionPath: "relative.json", operationId: "list", server: "$DD_EMPTY" } }],
      ["url beside openApi", { url: "$DD_EMPTY", openApi: { descriptionPath: "relative.json", operationId: "list" } }],
      ["url with a path", { url: "$DD_EMPTY/users" }],
      ["url after a scheme", { url: "http://$DD_EMPTY/users" }],
      // A URL parser skips extra slashes before the host.
      ["url after extra slashes", { url: "http:///$DD_EMPTY/localhost/users" }],
    ]) {
      it(`never choose where a request goes: ${name}, in both`, async function () {
        if (httpRequest.openApi) httpRequest.openApi.descriptionPath = remote("relative.json");
        for (const { steps, hits } of [await cli(step(httpRequest), { env, origin: base }), await portable(step(httpRequest), { env })]) {
          assert.deepEqual(hits, []);
          assert.equal(steps[0][0], "FAIL");
          assert.match(steps[0][1], /\$dd_empty/i);
        }
      });
    }

    it("stay as written in a file path", async function () {
      const { steps } = await cli(step({ url: `${base}/echo`, path: "$DD_EMPTY" }), { env });
      assert.deepEqual(steps, [["PASS", "Returned 200. Saved output to file."]]);
      assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith("$")), ["$DD_EMPTY"]);
    });

    it("stay as written in every other action, so a check can't pass on nothing", async function () {
      const { steps } = await cli({ tests: [{ steps: [{ runShell: { command: "echo hi", stdio: "$DD_EMPTY" } }] }] }, { env });
      assert.equal(steps[0][0], "FAIL");
      const saved = process.env.DD_EMPTY;
      process.env.DD_EMPTY = "";
      try {
        assert.match(JSON.stringify(await prepareStep({ find: "$DD_EMPTY" })), /\$DD_EMPTY/);
        assert.equal(replaceEnvs("$DD_EMPTY"), "$DD_EMPTY");
      } finally {
        if (saved === undefined) delete process.env.DD_EMPTY;
        else process.env.DD_EMPTY = saved;
      }
    });
  });

  describe("steps that run again", function () {
    it("read current variables when `goToTest` revisits their test", async function () {
      const spec = {
        tests: [
          { testId: "read", steps: [{ httpRequest: `${base}/next`, variables: { DD_N: "$$response.body.n" } }, { httpRequest: `${base}/use/$DD_N` }] },
          { testId: "again", steps: [{ wait: 1 }], onPass: [{ if: "$DD_N < 3", goToTest: "read" }] },
        ],
      };
      try {
        assert.deepEqual((await cli(spec)).hits, ["/next", "/use/1", "/next", "/use/2", "/next", "/use/3"]);
      } finally {
        delete process.env.DD_N;
      }
    });

    it("are as authored after the loop, and reports keep the values they ran with", async function () {
      const steps = [{ stepId: "a", wait: { for: "$N" } }, { stepId: "never", wait: 1, if: "1 == 2" }];
      Object.defineProperty(steps[0], "_fromAfter", { value: true });
      const authored = structuredClone(steps);
      const reports = [];
      for (const n of [1, 2]) {
        await runStepLoop(steps, {
          allowUnsafe: true,
          unsafeDescription: "",
          push: (report) => reports.push(report),
          failRouted: () => {},
          runStep: async (s) => {
            s.wait.for = s.wait.for.replace("$N", n);
            return { status: "PASS", description: "" };
          },
        });
        assert.deepEqual(steps, authored);
        assert.equal(steps[0]._fromAfter, true);
      }
      assert.deepEqual(reports.filter((r) => r.stepId === "a").map((r) => r.wait.for), ["1", "2"]);
    });
  });
});
