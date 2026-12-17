import assert from "node:assert/strict";
import axios from "axios";
import { runSpec } from "../dist/core/portable/index.js";
import { createBrowserHost, serializeParams } from "../dist/widget/browserHost.js";

// A fetch double: records each call and answers with `respond(url, init)`.
function fakeFetch(respond = () => new Response("{}", { status: 200 })) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetch, calls };
}

describe("widget browser host", function () {
  it("names itself and uses the env it's given", function () {
    const env = { A: "1" };
    const host = createBrowserHost({ fetch: async () => new Response(""), env });
    assert.equal(host.name, "browser");
    assert.equal(host.env, env);
  });

  it("logs errors and warnings to the browser console, and nothing else", function () {
    const host = createBrowserHost({ fetch: async () => new Response("") });
    const logged = [];
    const { error, warn } = console;
    console.error = (message) => logged.push(`error ${message}`);
    console.warn = (message) => logged.push(`warn ${message}`);
    try {
      for (const level of ["error", "warning", "info", "debug"]) host.log(level, level);
    } finally {
      Object.assign(console, { error, warn });
    }
    assert.deepEqual(logged, ["error doc-detective: error", "warn doc-detective: warning"]);
  });

  for (const API_KEY of ["hunter2-secret", 'hunter\t2"x', "hunter\\2\t\n\u2028y"]) it(`masks a secret in what it logs: ${JSON.stringify(API_KEY)}`, async function () {
    const host = createBrowserHost({ fetch: async () => new Response(JSON.stringify({ field: "hunter(", id: { a: 1, b: 2 } }), { status: 200 }), env: { API_KEY } });
    const logged = [];
    const { error } = console;
    console.error = (message) => logged.push(message);
    try {
      await runSpec({ tests: [{ steps: [{ httpRequest: { url: "https://api.test/", request: { headers: { Authorization: "$API_KEY" } } }, assertions: "outputs.none.field == $API_KEY" }] }, { steps: [{ httpRequest: "https://api.test/", variables: { X: "extract($$response.body.field, $$response.body.field)" } }, { httpRequest: "https://api.test/", variables: { ID: 'extract($$response.body.id, "[0-9]+")' }, assertions: "$$outputs.response.body.field matches hunter(" }] }] }, { host });
    } finally {
      console.error = error;
    }
    assert.deepEqual(logged, [
      "doc-detective: Error: Couldn't evaluate an expression: a value in it is missing, or isn't the type it needs.",
      "doc-detective: Error: Couldn't run `extract()`: a pattern in it isn't a valid regular expression.",
      "doc-detective: Error: Couldn't evaluate an expression: a pattern in it isn't a valid regular expression.",
      "doc-detective: Error: Couldn't run `extract()`: a value in it is missing, or isn't the type it needs.",
    ]);
    assert.ok(!logged.join("\n").includes("hunter"), logged.join("\n"));
  });

  it("serializes params into the query string the way axios does", async function () {
    const params = { a: 1, b: "x y", c: [1, 2], d: { e: 1, f: { g: 2 } }, n: null, u: undefined, t: true, s: "a:b,$[]&=/?", arr: [{ a: 1 }], dt: new Date(0) };
    for (const url of ["http://x/a", "http://x/a?z=9#frag"]) {
      const { fetch, calls } = fakeFetch();
      await createBrowserHost({ fetch }).http({ url, params });
      assert.equal(calls[0].url, axios.getUri({ url, params }));
    }
    // Suffixes on a parameter's own name, and arrays inside other values.
    for (const odd of [{ "t[]": ["a", "b"] }, { "f{}": { id: 1 } }, { "t[]": [[1, 2], 3] }, { "t[]": { x: 1 } }, { a: { "b[]": [1, 2], "c{}": { d: 1 } } }, { a: [[1], [2]] }, { "d{}": new Date(0) }, { "t[]": "x" }])
      assert.equal("http://x/?" + serializeParams(odd), axios.getUri({ url: "http://x/", params: odd }), JSON.stringify(odd));
  });

  it("defaults to GET and omits credentials", async function () {
    const { fetch, calls } = fakeFetch();
    await createBrowserHost({ fetch }).http({ url: "http://x/", method: "post", data: "raw" });
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.credentials, "omit");
    assert.equal(calls[0].init.body, "raw");
    await createBrowserHost({ fetch }).http({ url: "http://x/" });
    assert.equal(calls[1].init.method, "GET");
    assert.equal(calls[1].init.body, undefined);
  });

  it("JSON-serializes object data and sets the content type", async function () {
    const { fetch, calls } = fakeFetch();
    const host = createBrowserHost({ fetch });
    await host.http({ url: "http://x/", method: "POST", data: { a: [1] }, headers: { "X-Key": "k" } });
    assert.equal(calls[0].init.body, '{"a":[1]}');
    assert.equal(calls[0].init.headers["Content-Type"], "application/json");
    assert.equal(calls[0].init.headers["X-Key"], "k");
    await host.http({ url: "http://x/", method: "POST", data: { a: 1 }, headers: { "Content-Type": "application/vnd.api+json" } });
    assert.equal(calls[1].init.headers["Content-Type"], "application/vnd.api+json");
    assert.equal(calls[1].init.headers["content-type"], undefined);
  });

  it("encodes a body the way axios does, for each content type", async function () {
    const form = "application/x-www-form-urlencoded";
    const nested = { grant_type: "client_credentials", scope: ["a b", "c&d"], o: { x: 1, n: null }, t: true };
    const sent = async (data, type, method = "POST") => {
      const { fetch, calls } = fakeFetch();
      await createBrowserHost({ fetch }).http({ url: "http://x/", method, data, headers: type ? { "Content-Type": type } : {} });
      return calls[0].init;
    };
    const axiosSent = async (data, type, method = "POST") => {
      let seen;
      const adapter = async (config) => ((seen = config), { status: 200, data: "", headers: {}, config });
      await axios.request({ url: "http://x/", method, data, headers: type ? { "Content-Type": type } : {}, adapter });
      return { body: seen.data, type: seen.headers.getContentType() };
    };
    for (const [data, type] of [[nested, form], [nested, form + "; charset=utf-8"], [{ a: 1 }], ["a=1&b=2"], ["hello", "text/plain"], ["hello", "application/json"], [' {"a":1} ', "application/json"], [[1, 2], "application/json"]]) {
      const [ours, theirs] = [await sent(data, type), await axiosSent(data, type)];
      const decoded = (body) => (String(type).startsWith(form) ? [...new URLSearchParams(body)] : body);
      assert.deepEqual(decoded(ours.body), decoded(theirs.body), JSON.stringify([data, type]));
      assert.equal(ours.headers["Content-Type"], theirs.type, JSON.stringify([data, type]));
    }
    // Multipart: fetch writes the header itself, since only it knows the boundary.
    const multipart = await sent(nested, "multipart/form-data");
    assert.ok(multipart.body instanceof FormData);
    assert.deepEqual([...multipart.body], [["grant_type", "client_credentials"], ["scope[]", "a b"], ["scope[]", "c&d"], ["o[x]", "1"], ["t", "true"]]);
    assert.deepEqual(multipart.headers, {});
    // Two spellings of the header: either one left would hide the boundary.
    const { fetch, calls } = fakeFetch();
    await createBrowserHost({ fetch }).http({ url: "http://x/", method: "POST", data: { a: 1 }, headers: { "Content-Type": "multipart/form-data", "content-type": "multipart/form-data", "X-A": "1" } });
    assert.deepEqual(calls[0].init.headers, { "X-A": "1" });
  });

  it("sends no body or JSON content type on GET and HEAD, as axios's browser adapter does", async function () {
    // fetch() throws on a GET with a body, and the normalized step always
    // carries `body: {}`; a content type would also force a CORS preflight.
    const { fetch, calls } = fakeFetch();
    const host = createBrowserHost({ fetch });
    await host.http({ url: "http://x/", method: "get", data: {} });
    await host.http({ url: "http://x/", method: "HEAD", data: { a: 1 } });
    for (const call of calls) {
      assert.equal(call.init.body, undefined);
      assert.deepEqual(call.init.headers, {});
    }
  });

  it("parses a JSON response, else returns the text, with lower-cased header keys", async function () {
    let body = '{"ok":true}';
    const { fetch } = fakeFetch(() => new Response(body, { status: 201, statusText: "Created", headers: { "X-Thing": "y" } }));
    const host = createBrowserHost({ fetch });
    const res = await host.http({ url: "http://x/" });
    assert.deepEqual(res, { status: 201, statusText: "Created", headers: { "content-type": "text/plain;charset=UTF-8", "x-thing": "y" }, data: { ok: true } });
    body = "not json";
    assert.equal((await host.http({ url: "http://x/" })).data, "not json");
    body = "";
    assert.equal((await host.http({ url: "http://x/" })).data, "");
  });

  it("rejects a non-2xx status with .response, unless validateStatus accepts it", async function () {
    const { fetch } = fakeFetch(() => new Response('{"error":1}', { status: 404, statusText: "Not Found" }));
    const host = createBrowserHost({ fetch });
    await assert.rejects(host.http({ url: "http://x/" }), (err) => {
      assert.match(err.message, /404/);
      assert.equal(err.response.status, 404);
      assert.deepEqual(err.response.data, { error: 1 });
      return true;
    });
    const res = await host.http({ url: "http://x/", validateStatus: () => true });
    assert.equal(res.status, 404);
  });

  it("rejects a timeout with code ECONNABORTED", async function () {
    const fetch = (url, init) =>
      new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
    await assert.rejects(createBrowserHost({ fetch }).http({ url: "http://x/", timeout: 20 }), (err) => {
      assert.equal(err.code, "ECONNABORTED");
      assert.match(err.message, /timeout of 20ms exceeded/);
      return true;
    });
  });

  it("sends no abort signal when there's no timeout", async function () {
    const { fetch, calls } = fakeFetch();
    await createBrowserHost({ fetch }).http({ url: "http://x/", timeout: 0 });
    assert.equal(calls[0].init.signal, undefined);
  });

  it("rejects a fetch TypeError with code ERR_NETWORK, naming CORS or an unreachable server", async function () {
    const fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    await assert.rejects(createBrowserHost({ fetch }).http({ url: "http://u:pw@x/?token=s" }), (err) => {
      assert.equal(err.code, "ERR_NETWORK");
      assert.match(err.message, /^Couldn't reach http:\/\/x\/: /);
      assert.equal(err.response, undefined);
      assert.match(err.message, /blocked.*CORS.*unreachable|CORS.*unreachable/i);
      return true;
    });
  });

  it("rejects a timeout while it reads the body with code ECONNABORTED", async function () {
    const fetch = async () => ({
      status: 200,
      statusText: "OK",
      headers: new Headers(),
      text: () => Promise.reject(Object.assign(new Error("The operation timed out."), { name: "TimeoutError" })),
    });
    await assert.rejects(createBrowserHost({ fetch }).http({ url: "http://x/", timeout: 20 }), (err) => {
      assert.equal(err.code, "ECONNABORTED");
      return true;
    });
  });
});
