// The portable OpenAPI code (ADR 01301): operation lookup and examples that
// every host shares, and the URL loader the browser host uses. Compared with
// the Node loader on the repo's OpenAPI fixtures.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as portable from "../dist/core/portable/openapi.js";
import * as node from "../dist/core/openapi.js";

const dir = path.resolve("test/core-artifacts/http");
const fixtures = fs.readdirSync(dir).filter((name) => name.endsWith(".openapi.json"));
const BASE = "http://fixtures.test/http/";

// Reads a fixture URL from disk, as a server would serve it.
const readText = async (url) => fs.readFileSync(path.join(dir, decodeURIComponent(new URL(url).pathname.replace("/http/", ""))), "utf8");

const operationIds = (definition) =>
  Object.values(definition.paths ?? {}).flatMap((item) => Object.values(item).map((op) => op?.operationId).filter(Boolean));

describe("portable openapi", function () {
  it("is the getOperation the Node module exports", function () {
    assert.equal(node.getOperation, portable.getOperation);
  });

  for (const name of fixtures) {
    it(`loads ${name} over a URL exactly as the Node loader reads the file`, async function () {
      const fromNode = await node.loadDescription(path.join(dir, name));
      const fromUrl = await portable.loadDescriptionFromUrl(BASE + name, readText);
      assert.deepEqual(fromUrl, fromNode);
      for (const operationId of operationIds(fromNode)) {
        const settle = (promise) => promise.then((value) => ({ value }), (error) => ({ error: String(error) }));
        const a = await settle(portable.getOperation(fromUrl, operationId, "", "", "http://api.test"));
        // An outcome of its own, so both sides can't be wrong the same way.
        assert.equal(a.error, undefined, operationId);
        assert.ok(a.value.example.url.startsWith("http://api.test/"), a.value.example.url);
        const b = await settle(node.getOperation(fromNode, operationId, "", "", "http://api.test"));
        assert.equal(a.error, b.error, operationId);
        if (a.error) continue;
        for (const key of ["path", "method", "definition", "schemas"]) assert.deepEqual(a.value[key], b.value[key], `${operationId}.${key}`);
        // A path parameter with no example gets a random value.
        assert.doesNotMatch(a.value.example.url + b.value.example.url, /[{}]/);
        if (!a.value.path.includes("{")) assert.equal(a.value.example.url, b.value.example.url);
      }
    });
  }

  it("parses a YAML description by its extension and resolves a relative remote $ref", async function () {
    const files = {
      "http://x.test/api/desc.yaml": "openapi: 3.0.3\ninfo: { title: t, version: '1' }\npaths:\n  /a:\n    get:\n      operationId: getA\n      responses:\n        '200':\n          description: ok\n          content:\n            application/json:\n              schema: { $ref: 'schemas/a.json#/A' }\n",
      "http://x.test/api/schemas/a.json": JSON.stringify({ A: { type: "object", properties: { id: { type: "integer", default: 3 } } } }),
    };
    const read = [];
    const definition = await portable.loadDescriptionFromUrl("http://x.test/api/desc.yaml", async (url) => {
      read.push(url);
      if (!(url in files)) throw new Error(`no ${url}`);
      return files[url];
    });
    assert.deepEqual(read, ["http://x.test/api/desc.yaml", "http://x.test/api/schemas/a.json"]);
    assert.deepEqual(definition.paths["/a"].get.responses["200"].content["application/json"].schema, {
      type: "object",
      properties: { id: { type: "integer", default: 3 } },
    });
  });

  it("resolves a redirected $ref document's own relative $refs where the redirect ended", async function () {
    const files = {
      "http://x.test/desc.json": JSON.stringify({ openapi: "3.0.3", components: { schemas: { M: { $ref: "alias/model.json" } } } }),
      "http://x.test/v2/model.json": JSON.stringify({ type: "object", properties: { child: { $ref: "./child.json" } } }),
      "http://x.test/v2/child.json": JSON.stringify({ type: "string" }),
    };
    const definition = await portable.loadDescriptionFromUrl("http://x.test/desc.json", async (url) => {
      if (url === "http://x.test/alias/model.json") return { text: files["http://x.test/v2/model.json"], url: "http://x.test/v2/model.json" };
      if (!(url in files)) throw new Error(`no ${url}`);
      return files[url];
    });
    assert.deepEqual(definition.components.schemas.M, { type: "object", properties: { child: { type: "string" } } });
  });

  it("keeps a YAML alias cycle in a redirected $ref document", async function () {
    const definition = await portable.loadDescriptionFromUrl("http://x.test/desc.json", async (url) =>
      url.endsWith("desc.json")
        ? JSON.stringify({ openapi: "3.0.3", components: { schemas: { N: { $ref: "alias/node.yaml" } } } })
        : { text: "&n\ntype: object\nproperties:\n  next: *n\n", url: "http://x.test/v2/node.yaml" }
    );
    const node = definition.components.schemas.N;
    assert.equal(node.properties.next, node);
  });

  it("picks the format by the URL a redirect ended at, then by the one asked for", async function () {
    const read = (url) => async () => ({ text: "openapi: 3.0.3\npaths: {}\n", url });
    assert.equal((await portable.loadDescriptionFromUrl("http://x.test/api", read("http://x.test/v2/openapi.yaml"))).openapi, "3.0.3");
    assert.equal((await portable.loadDescriptionFromUrl("http://x.test/api.yaml", read("http://cdn.test/blob/1"))).openapi, "3.0.3");
  });

  it("names the URL and the cause when a description isn't an object or isn't valid", async function () {
    await assert.rejects(portable.loadDescriptionFromUrl("http://x.test/a.json", async () => "[1]"), {
      message: "Couldn't read http://x.test/a.json: it's empty or isn't a JSON or YAML object.",
    });
    await assert.rejects(portable.loadDescriptionFromUrl("http://x.test/a.json", async () => "{nope"), /^Error: Couldn't read http:\/\/x\.test\/a\.json: it isn't valid JSON \(/);
    await assert.rejects(portable.loadDescriptionFromUrl("http://x.test/a.yaml", async () => "a: [1"), /^Error: Couldn't read http:\/\/x\.test\/a\.yaml: it isn't valid YAML \(/);
    await assert.rejects(portable.loadDescriptionFromUrl("", async () => "{}"), { message: "Couldn't load the OpenAPI description: the URL is required." });
  });

  describe("getOperation edge cases", function () {
    const definitionWith = (responses) => ({ servers: [{ url: "https://api.test" }], paths: { "/x": { delete: { operationId: "op", responses } } } });

    it("accepts a response with no content, and leaves its schema unset", async function () {
      const operation = await portable.getOperation(definitionWith({ 204: { description: "Gone." } }), "op");
      assert.equal(operation.method, "delete");
      assert.equal(operation.schemas.response, undefined);
    });

    it("reads a schema with a property named hasOwnProperty", async function () {
      const schema = { type: "object", properties: { hasOwnProperty: { type: "string", example: "x" } } };
      const operation = await portable.getOperation(definitionWith({ 200: { description: "ok", content: { "application/json": { schema } } } }), "op");
      assert.deepEqual(operation.example.response.body, { hasOwnProperty: "x" });
    });

    it("resolves a status code by itself, then its range, then `default`", async function () {
      const body = (id) => ({ description: "ok", headers: { "X-Id": { example: id } }, content: { "application/json": { schema: { title: id }, example: { id } } } });
      const definition = definitionWith({ 201: body("exact"), "2XX": body("range"), default: body("default") });
      for (const [code, id] of [[201, "exact"], [202, "range"], ["404", "default"]]) {
        const operation = await portable.getOperation(definition, "op", code);
        assert.deepEqual([operation.example.response.body.id, operation.example.response.headers["X-Id"], operation.schemas.response.title], [id, id, id]);
      }
      await assert.rejects(portable.getOperation(definitionWith({ 200: body("ok") }), "op", 404), { message: "Couldn't find a response for status code `404` in operation `op`." });
    });

    it("substitutes variables into a copy of an example, not the description", async function () {
      const { getHost, setHost } = await import("../dist/core/portable/host.js");
      const definition = definitionWith({ 200: { description: "ok", content: { "application/json": { example: { id: "$ID" } } } } });
      const before = getHost();
      try {
        for (const ID of ["one", "two"]) {
          setHost({ name: "fake", env: { ID }, http: async () => {} });
          assert.equal((await portable.getOperation(definition, "op")).example.response.body.id, ID);
        }
      } finally {
        setHost(before);
      }
    });

    it("finds examples in a recursive schema without overflowing the stack", async function () {
      const node = { type: "object", properties: { name: { type: "string", example: "root" } } };
      node.properties.child = node;
      const operation = await portable.getOperation(definitionWith({ 200: { description: "ok", content: { "application/json": { schema: node } } } }), "op");
      assert.ok(operation);
    });
  });
});
