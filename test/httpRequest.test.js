import http from "node:http";
import path from "node:path";
import assert from "node:assert/strict";
import { httpRequest } from "../dist/core/tests/httpRequest.js";
import { loadDescription } from "../dist/core/openapi.js";
import { validate } from "../dist/common/src/validate.js";

let server;
let serverPort;

before(async function () {
  const { expect } = await import("chai");
  global.expect = expect;

  // Create a local HTTP server that returns various status codes based on URL path
  server = http.createServer((req, res) => {
    const statusCode = parseInt(req.url.replace("/", ""), 10) || 200;
    res.writeHead(statusCode, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: statusCode }));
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

describe("httpRequest non-2xx status code regression", function () {
  this.timeout(30000);

  it("should PASS for a 200 response with default statusCodes", async function () {
    const result = await httpRequest({
      config: {},
      step: {
        httpRequest: {
          url: `http://localhost:${serverPort}/200`,
          method: "get",
        },
      },
    });
    assert.equal(result.status, "PASS");
    assert.match(result.description, /Returned 200/);
  });

  it("should PASS for a 429 response when 429 is in statusCodes", async function () {
    const result = await httpRequest({
      config: {},
      step: {
        httpRequest: {
          url: `http://localhost:${serverPort}/429`,
          method: "get",
          statusCodes: [200, 429],
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 429/);
  });

  it("should FAIL for a 429 response when 429 is NOT in statusCodes", async function () {
    const result = await httpRequest({
      config: {},
      step: {
        httpRequest: {
          url: `http://localhost:${serverPort}/429`,
          method: "get",
          statusCodes: [200],
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /returned 429, not one of \[200\]/);
  });

  it("should PASS for a 403 response when 403 is in statusCodes", async function () {
    const result = await httpRequest({
      config: {},
      step: {
        httpRequest: {
          url: `http://localhost:${serverPort}/403`,
          method: "get",
          statusCodes: [200, 403],
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 403/);
  });

  it("should PASS for a 500 response when 500 is in statusCodes", async function () {
    const result = await httpRequest({
      config: {},
      step: {
        httpRequest: {
          url: `http://localhost:${serverPort}/500`,
          method: "get",
          statusCodes: [200, 500],
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 500/);
  });

  it("treats a scalar statusCodes as a one-element list (PASS on match)", async function () {
    const result = await httpRequest({
      config: {},
      step: {
        httpRequest: {
          url: `http://localhost:${serverPort}/404`,
          method: "get",
          statusCodes: 404,
        },
      },
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 404/);
  });

  it("treats a scalar statusCodes as a one-element list (FAIL on mismatch)", async function () {
    const result = await httpRequest({
      config: {},
      step: {
        httpRequest: {
          url: `http://localhost:${serverPort}/201`,
          method: "get",
          statusCodes: 200,
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /not one of \[200\]/);
  });

  it("should FAIL for unresolvable URL", async function () {
    const result = await httpRequest({
      config: {},
      step: {
        httpRequest: {
          url: "http://this-domain-does-not-exist-12345.invalid",
          method: "get",
          statusCodes: [200],
        },
      },
    });
    assert.equal(result.status, "FAIL");
  });
});

describe("httpRequest openApi string shorthand", function () {
  this.timeout(30000);
  let definition;

  before(async function () {
    definition = await loadDescription(
      path.resolve("test/core-artifacts/http/reqres.openapi.json")
    );
  });

  // A registered openApi entry that mocks the response so the test never
  // touches the network. The dereferenced definition is deep-cloned per call
  // so one test's resolution can't mutate the shared object another test reads.
  const definitions = () => [
    {
      name: "reqres",
      definition: JSON.parse(JSON.stringify(definition)),
      server: "https://reqres.in/api",
      useExample: "none",
      mockResponse: true,
      validateAgainstSchema: "none",
    },
  ];

  // Handlers get the effective step, where validate() has already expanded the
  // string shorthand (ADR 01167).
  const run = (openApi) =>
    httpRequest({
      config: {},
      step: validate({
        schemaKey: "step_v3",
        object: { httpRequest: { openApi, statusCodes: [200], response: {} } },
      }).object,
      openApiDefinitions: definitions(),
    });

  it("resolves an operation when openApi is a bare operationId string", async function () {
    const result = await run("getUsers");
    assert.doesNotMatch(
      result.description || "",
      /Couldn't find an OpenAPI description/,
      "string shorthand should resolve the operation, not fall through to 'not found'"
    );
    assert.equal(
      result.status,
      "PASS",
      `Expected PASS but got: ${result.description}`
    );
  });

  it("merges a scalar statusCodes with openApi.statusCode", async function () {
    const result = await httpRequest({
      config: {},
      step: {
        httpRequest: {
          openApi: { operationId: "getUsers", statusCode: 200 },
          statusCodes: 404,
          response: {},
        },
      },
      openApiDefinitions: definitions(),
    });
    assert.equal(result.status, "PASS", `Expected PASS but got: ${result.description}`);
    assert.match(result.description, /Returned 200/);
  });

  it("string shorthand matches the object form { operationId }", async function () {
    const stringResult = await run("getUsers");
    const objectResult = await run({ operationId: "getUsers" });
    assert.equal(stringResult.status, objectResult.status);
    assert.equal(stringResult.description, objectResult.description);
  });
});
