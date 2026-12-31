// Unit-coverage tests for src/core/openapi.ts (imported from the compiled
// dist/core/openapi.js). The module exposes only `getOperation` (a pure
// OpenAPI -> example/schema extractor) and `loadDescription` (file/URL loader
// + dereferencer). `getOperation` drives the whole internal pipeline —
// compileExample, getExample, getExampleParameters, generateObjectExample,
// generateArrayExample, checkForExamples, and getSchemas — so crafting minimal
// OpenAPI `definition` objects inline exercises nearly every branch with no
// I/O. The only I/O path tested is loadDescription's success case, which is
// kept hermetic by writing a tiny spec to an OS temp dir (cleaned up in
// afterEach). No network calls are made.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import sinon from "sinon";
import { getOperation, loadDescription } from "../dist/core/openapi.js";
import { requireYaml } from "../dist/core/lazyYaml.js";
import { HTTPResolver } from "@apidevtools/json-schema-ref-parser";

// Helper: wrap an operation under a path + method and attach a server.
function defWith(operation, { server = "https://api.example.com", paths } = {}) {
  return {
    servers: server ? [{ url: server }] : undefined,
    paths: paths || { "/widgets": { get: { operationId: "getWidgets", ...operation } } },
  };
}

// A minimal response so getSchemas / compileExample don't throw.
function jsonResponse(schema, extra = {}) {
  return {
    "200": {
      content: { "application/json": { schema } },
      ...extra,
    },
  };
}

describe("core/openapi coverage", function () {
  describe("loadDescription servers (ADR 01304)", function () {
    const api = { openapi: "3.0.3", servers: [{ url: "./v2" }], paths: { "/w": { get: { operationId: "w", servers: [{ url: "/{v}", variables: { v: { default: 3 } } }, { url: "/{none}" }] } } } };
    let server, base;
    before(async () => {
      server = http.createServer((req, res) => {
        if (req.url === "/old.json") res.writeHead(302, { location: "/docs/api.json" });
        res.end(JSON.stringify(api));
      });
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      base = `127.0.0.1:${server.address().port}`;
    });
    after(() => {
      server.closeAllConnections();
      server.close();
    });
    const urls = (loaded) => [loaded.servers[0].url, ...loaded.paths["/w"].get.servers.map((s) => s.url)];

    for (const mode of [undefined, "1"]) {
      it(`resolves servers where a redirect ended, with DOC_DETECTIVE_ALLOW_LOCAL_URLS=${mode}`, async function () {
        const saved = process.env.DOC_DETECTIVE_ALLOW_LOCAL_URLS;
        if (mode) process.env.DOC_DETECTIVE_ALLOW_LOCAL_URLS = mode;
        else delete process.env.DOC_DETECTIVE_ALLOW_LOCAL_URLS;
        try {
          assert.deepEqual(urls(await loadDescription(`http://${base}/old.json`)), [`http://${base}/docs/v2`, `http://${base}/3`, "/{none}"]);
        } finally {
          if (saved === undefined) delete process.env.DOC_DETECTIVE_ALLOW_LOCAL_URLS;
          else process.env.DOC_DETECTIVE_ALLOW_LOCAL_URLS = saved;
        }
      });
    }

    it("leaves a path to join the config's origin, when there is one", async function () {
      assert.deepEqual(urls(await loadDescription(`http://${base}/docs/api.json`, "https://staging.test")), ["/v2", "/3", "/{none}"]);
    });

    it("keeps the description's credentials out of its servers", async function () {
      assert.equal((await loadDescription(`http://user:secret@${base}/docs/api.json?token=t`)).servers[0].url, `http://${base}/docs/v2`);
    });
  });

  describe("getOperation error / lookup branches", function () {
    it("throws when definition is falsy", async function () {
      await assert.rejects(
        () => getOperation(null, "getWidgets"),
        /the OpenAPI description is missing\./
      );
    });

    it("throws when operationId is empty", async function () {
      await assert.rejects(
        () => getOperation({ paths: {} }, ""),
        /`operationId` is required\./
      );
    });

    it("returns null when the operationId is not found", async function () {
      const definition = defWith({
        responses: jsonResponse({ type: "object", properties: { id: { type: "string" } } }),
      });
      const result = await getOperation(definition, "doesNotExist");
      assert.equal(result, null);
    });

    it("throws when no server arg and no servers in definition", async function () {
      const definition = {
        // no servers
        paths: {
          "/widgets": {
            get: {
              operationId: "getWidgets",
              responses: jsonResponse({ type: "string", example: "x" }),
            },
          },
        },
      };
      await assert.rejects(
        () => getOperation(definition, "getWidgets"),
        /Couldn't build a URL for operation/
      );
    });

    it("uses definition.servers[0].url when no explicit server arg", async function () {
      const definition = defWith({
        responses: jsonResponse({ type: "string", example: "hello" }),
      });
      const result = await getOperation(definition, "getWidgets");
      assert.ok(result);
      assert.equal(result.path, "/widgets");
      assert.equal(result.method, "get");
      assert.equal(result.example.url, "https://api.example.com/widgets");
    });

    it("honors an explicit server arg over definition.servers", async function () {
      const definition = defWith({
        responses: jsonResponse({ type: "string", example: "hello" }),
      });
      const result = await getOperation(
        definition,
        "getWidgets",
        "",
        "",
        "https://override.test"
      );
      assert.equal(result.example.url, "https://override.test/widgets");
    });
  });

  describe("getSchemas via getOperation", function () {
    it("extracts request + response schemas using the first response code by default", async function () {
      const requestSchema = { type: "object", properties: { name: { type: "string" } } };
      const responseSchema = { type: "object", properties: { id: { type: "integer" } } };
      const definition = defWith({
        requestBody: { content: { "application/json": { schema: requestSchema } } },
        responses: {
          "201": { content: { "application/json": { schema: responseSchema } } },
        },
      });
      const result = await getOperation(definition, "getWidgets");
      assert.deepEqual(result.schemas.request, requestSchema);
      assert.deepEqual(result.schemas.response, responseSchema);
    });

    it("extracts the response schema for an explicit responseCode", async function () {
      const ok = { type: "object", properties: { ok: { type: "boolean" } } };
      const err = { type: "object", properties: { error: { type: "string" } } };
      const definition = defWith({
        responses: {
          "200": { content: { "application/json": { schema: ok } } },
          "404": { content: { "application/json": { schema: err } } },
        },
      });
      const result = await getOperation(definition, "getWidgets", "404");
      assert.deepEqual(result.schemas.response, err);
      assert.equal(result.schemas.request, undefined);
    });

    it("rejects with a TypeError when the operation has an empty responses object", async function () {
      // With `responses: {}` and no responseCode, compileExample sets
      // responseCode = Object.keys(responses)[0] (undefined), then reads
      // operation.responses[undefined].headers — a TypeError, raised before
      // getSchemas' own "No responses defined" branch is reached.
      const definition = defWith({ responses: {} });
      await assert.rejects(() => getOperation(definition, "getWidgets"), TypeError);
    });
  });

  describe("requestBody example generation", function () {
    it("generates an object body from a schema with varied property types", async function () {
      const requestSchema = {
        type: "object",
        required: ["name"],
        // Constraints keep the generated values non-falsy. Falsy values are kept
        // now (ADR 01247), but non-falsy ones keep these assertions simple.
        properties: {
          name: { type: "string", minLength: 1 },
          age: { type: "integer", minimum: 1 },
          score: { type: "number", minimum: 1 },
          active: { type: "boolean", enum: [true] },
          tags: { type: "array", items: { type: "string", minLength: 1 } },
          nested: {
            type: "object",
            properties: { inner: { type: "string", minLength: 1 } },
          },
        },
      };
      const definition = defWith({
        requestBody: { content: { "application/json": { schema: requestSchema } } },
        responses: jsonResponse({ type: "string", example: "ok" }),
      });
      const result = await getOperation(definition, "getWidgets");
      const body = result.example.request.body;
      assert.equal(typeof body, "object");
      assert.equal(typeof body.name, "string");
      assert.equal(typeof body.age, "number");
      assert.equal(typeof body.active, "boolean");
      assert.ok(Array.isArray(body.tags));
      assert.equal(typeof body.nested, "object");
    });

    it("uses an explicit `example` on the request media type", async function () {
      const definition = defWith({
        requestBody: {
          content: {
            "application/json": {
              schema: { type: "object", properties: { id: { type: "string" } } },
              example: { id: "fixed-id" },
            },
          },
        },
        responses: jsonResponse({ type: "string", example: "ok" }),
      });
      const result = await getOperation(definition, "getWidgets");
      assert.deepEqual(result.example.request.body, { id: "fixed-id" });
    });
  });

  describe("checkForExamples + examples/exampleKey selection", function () {
    it("selects a named example via exampleKey from response content", async function () {
      const definition = defWith({
        responses: {
          "200": {
            content: {
              "application/json": {
                schema: { type: "object", properties: { id: { type: "string" } } },
                examples: {
                  primary: { value: { id: "primary-id" } },
                  secondary: { value: { id: "secondary-id" } },
                },
              },
            },
          },
        },
      });
      const result = await getOperation(definition, "getWidgets", "", "secondary");
      assert.deepEqual(result.example.response.body, { id: "secondary-id" });
    });

    it("falls back to the media type `example` when exampleKey does not match", async function () {
      const definition = defWith({
        responses: {
          "200": {
            content: {
              "application/json": {
                schema: { type: "object", properties: { id: { type: "string" } } },
                example: { id: "from-example" },
                examples: { primary: { value: { id: "primary-id" } } },
              },
            },
          },
        },
      });
      const result = await getOperation(definition, "getWidgets", "", "nope");
      assert.deepEqual(result.example.response.body, { id: "from-example" });
    });
  });

  describe("parameters (path / query / header) via getExampleParameters", function () {
    it("substitutes path params, collects query + header params from examples", async function () {
      const definition = defWith(
        {},
        {
          paths: {
            "/widgets/{widgetId}": {
              get: {
                operationId: "getWidget",
                parameters: [
                  { name: "widgetId", in: "path", example: "w-123" },
                  { name: "verbose", in: "query", example: "true" },
                  { name: "X-Trace", in: "header", example: "trace-abc" },
                  // A parameter with no schema/example/type resolves to null from
                  // getExample, so getExampleParameters skips it (no push). (Uses
                  // null rather than an empty-string example, which is a valid
                  // OpenAPI value we shouldn't encode as "always dropped".)
                  { name: "noval", in: "query" },
                ],
                responses: jsonResponse({ type: "string", example: "ok" }),
              },
            },
          },
        }
      );
      const result = await getOperation(definition, "getWidget");
      assert.equal(result.example.url, "https://api.example.com/widgets/w-123");
      assert.equal(result.example.request.parameters.verbose, "true");
      assert.equal(result.example.request.headers["X-Trace"], "trace-abc");
      // The null-valued query param was dropped.
      assert.equal(result.example.request.parameters.noval, undefined);
    });

    it("generates a param value from a parameter schema (no example present)", async function () {
      const definition = defWith(
        {},
        {
          paths: {
            "/widgets": {
              get: {
                operationId: "getWidgets",
                parameters: [
                  // minimum:1 keeps the faked value non-falsy.
                  { name: "limit", in: "query", schema: { type: "integer", minimum: 1 } },
                ],
                responses: jsonResponse({ type: "string", example: "ok" }),
              },
            },
          },
        }
      );
      const result = await getOperation(definition, "getWidgets");
      assert.equal(typeof result.example.request.parameters.limit, "number");
    });
  });

  describe("response headers + arrays + nested objects", function () {
    it("includes response headers and generates an array-of-objects body", async function () {
      const definition = defWith({
        responses: {
          "200": {
            headers: {
              "X-Rate-Limit": { schema: { type: "integer" }, example: 100 },
            },
            content: {
              "application/json": {
                schema: {
                  type: "array",
                  items: {
                    type: "object",
                    required: ["id", "qty"],
                    // Non-falsy constraints, as in the requestBody test.
                    properties: {
                      id: { type: "string", minLength: 1 },
                      qty: { type: "integer", minimum: 1 },
                    },
                  },
                },
              },
            },
          },
        },
      });
      const result = await getOperation(definition, "getWidgets");
      assert.equal(result.example.response.headers["X-Rate-Limit"], 100);
      const body = result.example.response.body;
      assert.ok(Array.isArray(body));
      assert.equal(body.length, 1);
      assert.equal(typeof body[0].id, "string");
      assert.equal(typeof body[0].qty, "number");
    });

    it("handles enum + default + format properties in a generated object", async function () {
      const definition = defWith({
        responses: {
          "200": {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["status", "when"],
                  properties: {
                    status: { type: "string", enum: ["open", "closed"] },
                    when: { type: "string", format: "date-time" },
                    count: { type: "integer", default: 7 },
                  },
                },
              },
            },
          },
        },
      });
      const result = await getOperation(definition, "getWidgets");
      const body = result.example.response.body;
      assert.equal(typeof body, "object");
      assert.ok(["open", "closed"].includes(body.status));
      assert.equal(typeof body.when, "string");
    });

    it("uses a schema `default` instead of a random value in generated examples", async function () {
      // Mock responses (openApi.mockResponse) and request examples are built from
      // these examples, so a field with a `default` should carry it.
      const definition = defWith({
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { mode: { type: "string", default: "fast" } },
              },
            },
          },
        },
        responses: jsonResponse({
          type: "object",
          required: ["count", "label"],
          properties: {
            count: { type: "integer", default: 7 },
            label: { type: "string", default: "widget" },
          },
        }),
      });
      const result = await getOperation(definition, "getWidgets");
      assert.deepEqual(result.example.response.body, { count: 7, label: "widget" });
      assert.deepEqual(result.example.request.body, { mode: "fast" });
    });

    it("keeps falsy defaults (0, false, \"\") in bodies, array items, and parameters", async function () {
      // `null` stays the "no example" signal and is still dropped.
      const definition = defWith({
        parameters: [
          { name: "offset", in: "query", required: true, schema: { type: "integer", default: 0 } },
        ],
        responses: jsonResponse({
          type: "object",
          required: ["count", "active", "note", "flags"],
          properties: {
            count: { type: "integer", default: 0 },
            active: { type: "boolean", default: false },
            note: { type: "string", default: "" },
            flags: { type: "array", minItems: 1, items: { type: "boolean", default: false } },
          },
        }),
      });
      const result = await getOperation(definition, "getWidgets");
      const { flags, ...rest } = result.example.response.body;
      assert.deepEqual(rest, { count: 0, active: false, note: "" });
      // json-schema-faker sizes the array; each item carries the default.
      assert.ok(flags.length >= 1 && flags.every((f) => f === false));
      assert.equal(result.example.request.parameters.offset, 0);
    });

    it("returns an empty array body for an items-less array schema with no examples", async function () {
      const definition = defWith({
        responses: {
          "200": {
            content: {
              "application/json": {
                // array with no `items` -> generateArrayExample(undefined,...)
                schema: { type: "array" },
              },
            },
          },
        },
      });
      const result = await getOperation(definition, "getWidgets");
      assert.ok(Array.isArray(result.example.response.body));
      assert.equal(result.example.response.body.length, 0);
    });
  });

  describe("getExample top-level `type` generation (jsf path)", function () {
    it("generates a required parameter value directly from a top-level typed schema", async function () {
      // A required parameter with a top-level `type` (not nested under `schema`)
      // takes the `generateFromSchema && definition.type` branch and is faked by
      // json-schema-faker rather than the schema-walking fallback.
      const definition = defWith(
        {},
        {
          paths: {
            "/widgets": {
              get: {
                operationId: "getWidgets",
                parameters: [
                  // minimum:1 so the top-level-typed faked value is non-falsy.
                  { name: "n", in: "query", required: true, type: "integer", minimum: 1 },
                ],
                responses: jsonResponse({ type: "string", example: "ok" }),
              },
            },
          },
        }
      );
      const result = await getOperation(definition, "getWidgets");
      assert.equal(typeof result.example.request.parameters.n, "number");
    });
  });

  describe("getExample fallback branches", function () {
    it("returns the request body via the content-pattern with a primitive schema", async function () {
      // requestBody has no top-level example/examples; getExample walks into
      // `definition.content`, picks the media object, and recurses into a
      // primitive (string) schema (the non-object/non-array branch).
      const definition = defWith({
        requestBody: {
          content: {
            "application/json": {
              schema: { type: "string", example: "body-string" },
            },
          },
        },
        responses: jsonResponse({ type: "object", properties: { id: { type: "string" } } }),
      });
      const result = await getOperation(definition, "getWidgets");
      assert.equal(result.example.request.body, "body-string");
    });
  });

  describe("replaceEnvs integration in compileExample", function () {
    const KEY = "OPENAPI_COVERAGE_ENV_VALUE";
    afterEach(function () {
      delete process.env[KEY];
    });

    it("resolves $ENV references inside the generated example", async function () {
      process.env[KEY] = "resolved-token";
      const definition = defWith({
        responses: {
          "200": {
            content: {
              "application/json": {
                schema: { type: "object", properties: { token: { type: "string" } } },
                example: { token: "$" + KEY },
              },
            },
          },
        },
      });
      const result = await getOperation(definition, "getWidgets");
      assert.equal(result.example.response.body.token, "resolved-token");
    });
  });

  describe("loadDescription", function () {
    let tmpDir;
    afterEach(function () {
      if (tmpDir) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        tmpDir = undefined;
      }
    });

    it("rejects when descriptionPath is empty", async function () {
      await assert.rejects(() => loadDescription(""), /`descriptionPath` is required\./);
    });

    const unreadable = (location) =>
      `Couldn't read ${location}: it's empty or isn't a JSON or YAML object.`;

    // One message, naming the cause: readFile throws it instead of warning.
    it("fails a missing local description with one message that names the cause", async function () {
      const missing = "no-such-openapi-description.yaml";
      const logged = sinon.stub(console, "log");
      try {
        await assert.rejects(() => loadDescription(missing), {
          message: `Couldn't read ${path.resolve(missing)}: the file doesn't exist.`,
        });
        sinon.assert.notCalled(logged);
      } finally {
        logged.restore();
      }
    });

    // Empty YAML parses to null, and plain text stays a string, which the ref
    // parser would read as a path. An array parses but isn't a description
    // either.
    for (const [name, body] of [
      ["empty.yaml", ""],
      ["notes.txt", "plain text"],
      ["array.json", "[]"],
    ]) {
      it(`fails a local description that isn't an object (${name})`, async function () {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "openapi-cov-"));
        const file = path.join(tmpDir, name);
        fs.writeFileSync(file, body);
        await assert.rejects(() => loadDescription(file), { message: unreadable(file) });
      });
    }

    // One message naming the parser's cause, not a parse warning and then an
    // error. A YAML error's first line is the cause; a code frame follows.
    const parseError = (parse, body) => {
      try {
        parse(body);
      } catch (error) {
        return error.message.split("\n")[0].replace(/:$/, "");
      }
    };
    for (const [name, body, format, parse] of [
      ["empty.json", "", "JSON", JSON.parse],
      ["broken.json", "{ not json", "JSON", JSON.parse],
      ["broken.yaml", "key: : : broken\n  - nope", "YAML", (text) => requireYaml().parse(text)],
    ]) {
      it(`fails a local description that isn't valid ${format} with one message (${name})`, async function () {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "openapi-cov-"));
        const file = path.join(tmpDir, name);
        fs.writeFileSync(file, body);
        const logged = sinon.stub(console, "log");
        try {
          await assert.rejects(() => loadDescription(file), {
            message: `Couldn't read ${file}: it isn't valid ${format} (${parseError(parse, body)}).`,
          });
          sinon.assert.notCalled(logged);
        } finally {
          logged.restore();
        }
      });
    }

    // The guard overrides the ref parser's `http` resolver. If an update
    // reshapes it, loading fails loudly instead of skipping the guard.
    for (const [name, reshape] of [
      ["has no safeUrlResolver option", (resolver) => delete resolver.safeUrlResolver],
      ["has no read function", (resolver) => (resolver.read = undefined)],
    ]) {
      it(`refuses to load when json-schema-ref-parser's http resolver ${name}`, async function () {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "openapi-cov-"));
        const file = path.join(tmpDir, "spec.json");
        fs.writeFileSync(
          file,
          JSON.stringify({ openapi: "3.0.0", info: { title: "t", version: "1" }, paths: {} })
        );
        const saved = { ...HTTPResolver };
        reshape(HTTPResolver);
        try {
          await assert.rejects(() => loadDescription(file), {
            message:
              "Couldn't load the OpenAPI description: json-schema-ref-parser's http resolver has no read function or safeUrlResolver option, so Doc Detective can't guard its $refs.",
          });
        } finally {
          Object.assign(HTTPResolver, saved);
        }
      });
    }

    it("loads and dereferences a local OpenAPI JSON file", async function () {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "openapi-cov-"));
      const specPath = path.join(tmpDir, "spec.json");
      const spec = {
        openapi: "3.0.0",
        info: { title: "Test", version: "1.0.0" },
        servers: [{ url: "https://api.example.com" }],
        components: {
          schemas: {
            Widget: { type: "object", properties: { id: { type: "string" } } },
          },
        },
        paths: {
          "/widgets": {
            get: {
              operationId: "getWidgets",
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": {
                      // $ref must resolve after dereference
                      schema: { $ref: "#/components/schemas/Widget" },
                    },
                  },
                },
              },
            },
          },
        },
      };
      fs.writeFileSync(specPath, JSON.stringify(spec), "utf8");

      const loaded = await loadDescription(specPath);
      // The $ref should be resolved inline after dereferencing.
      const schema =
        loaded.paths["/widgets"].get.responses["200"].content["application/json"].schema;
      assert.equal(schema.type, "object");
      assert.deepEqual(schema.properties.id, { type: "string" });

      // And the dereferenced definition should drive getOperation end-to-end.
      const op = await getOperation(loaded, "getWidgets");
      assert.equal(op.path, "/widgets");
      assert.equal(op.method, "get");
    });

    // A relative $ref resolves against the file that holds it, not the folder
    // the run started in (ADR 01296).
    it("resolves a description's relative $refs from its own folder", async function () {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "openapi-cov-"));
      // A space, `#`, and `%` in a folder name are escaped in a URL.
      const dir = path.join(tmpDir, "my #1 100% api");
      fs.mkdirSync(path.join(dir, "models"), { recursive: true });
      const write = (file, value) => fs.writeFileSync(path.join(dir, file), JSON.stringify(value));
      write("api.json", { components: { A: { $ref: "./models/a.json#/A" }, Own: { $ref: "#/components/B" }, B: { type: "number" } } });
      write("models/a.json", { A: { properties: { next: { $ref: "b.json" }, back: { $ref: "../api.json#/components/B" } } } });
      write("models/b.json", { type: "string" });
      const expected = { A: { properties: { next: { type: "string" }, back: { type: "number" } } }, Own: { type: "number" }, B: { type: "number" } };

      assert.deepEqual((await loadDescription(path.join(dir, "api.json"))).components, expected);
      const relative = path.relative(process.cwd(), path.join(dir, "api.json"));
      assert.deepEqual((await loadDescription(relative)).components, expected);
    });
  });
});
