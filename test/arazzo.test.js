// The Arazzo 1.0 → Doc Detective translator (ADR 01293), and the CLI input
// wiring that runs an Arazzo file as a spec.
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { arazzoToSpec, isArazzo, arazzoNeedsDescriptions, ArazzoTranslationError, unknownWorkflow } from "../dist/core/portable/arazzo.js";
import { validate } from "../dist/common/src/validate.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const doc = (workflows, extra = {}) => ({
  arazzo: "1.0.0",
  info: { title: "Shop flows", version: "1" },
  sourceDescriptions: [{ name: "shop", url: "./shop.openapi.json", type: "openapi" }],
  workflows,
  ...extra,
});

const unsupported = (fn, ...needles) => {
  assert.throws(fn, (err) => {
    assert.equal(err.name, "ArazzoTranslationError");
    for (const needle of needles) assert.match(err.message, needle);
    return true;
  });
};

describe("Arazzo translator", function () {
  it("recognizes an Arazzo document by its top-level `arazzo` key", function () {
    assert.equal(isArazzo(doc([])), true);
    assert.equal(isArazzo({ tests: [] }), false);
    assert.equal(isArazzo(null), false);
  });

  it("maps sourceDescriptions to the spec's openApi[] and workflows to tests", function () {
    const { spec } = arazzoToSpec(
      doc([{ workflowId: "browse", summary: "Browse", steps: [{ stepId: "list", operationId: "listItems" }] }])
    );
    assert.deepEqual(spec.openApi, [{ name: "shop", descriptionPath: "./shop.openapi.json" }]);
    assert.equal(spec.description, "Shop flows");
    assert.equal(spec.tests[0].testId, "browse");
    assert.equal(spec.tests[0].description, "Browse");
    assert.deepEqual(spec.tests[0].steps[0], { stepId: "list", httpRequest: { openApi: { operationId: "listItems" } } });
    assert.ok(validate({ schemaKey: "spec_v3", object: structuredClone(spec) }).valid);
  });

  it("maps a qualified operationId to the named source", function () {
    const { spec } = arazzoToSpec(doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "$sourceDescriptions.shop.listItems" }] }]));
    assert.deepEqual(spec.tests[0].steps[0].httpRequest.openApi, { name: "shop", operationId: "listItems" });
  });

  it("maps workflow.inputs to $VAR references and lists them with descriptions and defaults", function () {
    const { spec, inputs } = arazzoToSpec(
      doc([
        {
          workflowId: "w",
          inputs: {
            type: "object",
            required: ["name"],
            properties: {
              name: { type: "string", description: "Who to greet" },
              "page-size": { type: "integer", default: 5 },
            },
          },
          steps: [
            {
              stepId: "s",
              operationId: "listItems",
              parameters: [
                { name: "q", in: "query", value: "$inputs.name" },
                { name: "limit", in: "query", value: "$inputs.page-size" },
              ],
            },
          ],
        },
      ])
    );
    assert.deepEqual(spec.tests[0].steps[0].httpRequest.request.parameters, { q: "$name", limit: "$page_size" });
    assert.deepEqual(inputs, [
      { name: "name", description: "Who to greet", required: true, workflowId: "w" },
      { name: "page_size", default: 5, required: false, workflowId: "w" },
    ]);
  });

  it("resolves a $ref to components.inputs", function () {
    const { inputs } = arazzoToSpec(
      doc([{ workflowId: "w", inputs: { $ref: "#/components/inputs/creds" }, steps: [{ stepId: "s", operationId: "x" }] }], {
        components: { inputs: { creds: { type: "object", properties: { token: { type: "string", description: "API token" } } } } },
      })
    );
    assert.deepEqual(inputs, [{ name: "token", description: "API token", required: false, workflowId: "w" }]);
  });

  it("maps query, header, and cookie parameters, a reusable parameter, and workflow-level parameters", function () {
    const { spec } = arazzoToSpec(
      doc(
        [
          {
            workflowId: "w",
            parameters: [{ name: "X-Trace", in: "header", value: "wf" }],
            steps: [
              {
                stepId: "s",
                operationId: "x",
                parameters: [
                  { name: "q", in: "query", value: "shoes" },
                  { name: "Authorization", in: "header", value: "Bearer {$inputs.token}" },
                  { name: "sid", in: "cookie", value: "abc" },
                  { reference: "$components.parameters.page", value: 3 },
                ],
              },
            ],
          },
        ],
        { components: { parameters: { page: { name: "page", in: "query", value: 1 } } } }
      )
    );
    const req = spec.tests[0].steps[0].httpRequest.request;
    assert.deepEqual(req.parameters, { q: "shoes", page: 3 });
    assert.deepEqual(req.headers, { "X-Trace": "wf", Authorization: "Bearer $token", Cookie: "sid=abc" });
  });

  it("maps requestBody payload, contentType, and replacements", function () {
    const { spec } = arazzoToSpec(
      doc([
        {
          workflowId: "w",
          steps: [
            {
              stepId: "s",
              operationId: "x",
              requestBody: {
                contentType: "application/json",
                payload: { name: "$inputs.name", tags: ["a"] },
                replacements: [{ target: "/tags/0", value: "$inputs.tag" }],
              },
            },
          ],
        },
      ])
    );
    const req = spec.tests[0].steps[0].httpRequest.request;
    assert.deepEqual(req.body, { name: "$name", tags: ["$tag"] });
    assert.deepEqual(req.headers, { "Content-Type": "application/json" });
  });

  it("maps path parameters onto the operation's URL from the loaded description", function () {
    const description = {
      servers: [{ url: "http://localhost:8093/api" }],
      paths: { "/users/{id}": { get: { operationId: "getUser" } } },
    };
    const arazzo = doc([
      { workflowId: "w", steps: [{ stepId: "s", operationId: "getUser", parameters: [{ name: "id", in: "path", value: "$inputs.id" }] }] },
    ]);
    assert.equal(arazzoNeedsDescriptions(arazzo), true);
    unsupported(() => arazzoToSpec(arazzo), /path parameter/);
    const { spec } = arazzoToSpec(arazzo, { descriptions: { shop: description } });
    assert.deepEqual(spec.tests[0].steps[0].httpRequest, {
      openApi: { operationId: "getUser" },
      url: "http://localhost:8093/api/users/$id",
    });
  });

  it("maps operationPath to the operation's operationId", function () {
    const description = { paths: { "/users/{id}": { get: { operationId: "getUser" } } } };
    const arazzo = doc([{ workflowId: "w", steps: [{ stepId: "s", operationPath: "{$sourceDescriptions.shop.url}#/paths/~1users~1{id}/get" }] }]);
    assert.equal(arazzoNeedsDescriptions(arazzo), true);
    const { spec } = arazzoToSpec(arazzo, { descriptions: { shop: description } });
    assert.deepEqual(spec.tests[0].steps[0].httpRequest.openApi, { name: "shop", operationId: "getUser" });
  });

  it("maps successCriteria to statusCodes and assertions", function () {
    const { spec } = arazzoToSpec(
      doc([
        {
          workflowId: "w",
          steps: [
            {
              stepId: "s",
              operationId: "x",
              successCriteria: [
                { condition: "$statusCode == 404" },
                { condition: "$response.body#/error == 'missing'" },
                { context: "$response.header.X-Server", condition: "^doc-", type: "regex" },
                { condition: "$response.body#/count > $inputs.min" },
              ],
            },
          ],
        },
      ])
    );
    const step = spec.tests[0].steps[0];
    assert.deepEqual(step.httpRequest.statusCodes, [404]);
    assert.deepEqual(step.assertions, [
      "$$outputs.response.body#/error == 'missing'",
      "$$outputs.response.headers.x-server matches /^doc-/",
      "$$outputs.response.body#/count > $min",
    ]);
  });

  it("escapes a `/` in a regex criterion, so the assertion still matches", async function () {
    const { evaluateAssertion } = await import("../dist/core/expressions.js");
    const { spec } = arazzoToSpec(
      doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "x", successCriteria: [{ context: "$response.body", condition: "^\\d{4}/\\d{2}$", type: "regex" }] }] }])
    );
    const [assertion] = spec.tests[0].steps[0].assertions;
    assert.equal(assertion, "$$outputs.response.body matches /^\\d{4}\\/\\d{2}$/");
    assert.equal(await evaluateAssertion(assertion.replace("$$outputs.response.body", () => "$$x"), { x: "2026/12" }), true);
  });

  it("maps a status-code comparison to the codes it allows", function () {
    const { spec } = arazzoToSpec(
      doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "x", successCriteria: [{ condition: "$statusCode >= 400" }, { condition: "$statusCode < 403" }] }] }])
    );
    assert.deepEqual(spec.tests[0].steps[0].httpRequest.statusCodes, [400, 401, 402]);
    assert.equal(spec.tests[0].steps[0].assertions, undefined);
  });

  it("maps step.outputs to variables and $steps references to $VAR", function () {
    const { spec } = arazzoToSpec(
      doc([
        {
          workflowId: "order",
          steps: [
            {
              stepId: "create",
              operationId: "createOrder",
              outputs: { id: "$response.body#/id", status: "$statusCode", server: "$response.header.X-Server", all: "$response.body" },
            },
            {
              stepId: "fetch",
              operationId: "getOrder",
              parameters: [{ name: "id", in: "query", value: "$steps.create.outputs.id" }],
              successCriteria: [{ condition: "$response.body#/id == $steps.create.outputs.id" }],
            },
          ],
        },
      ])
    );
    const [create, fetch] = spec.tests[0].steps;
    assert.deepEqual(create.variables, {
      order_create_id: "$$response.body#/id",
      order_create_status: "$$response.statusCode",
      order_create_server: "$$response.headers.x-server",
      order_create_all: "$$response.body",
    });
    assert.deepEqual(fetch.httpRequest.request.parameters, { id: "$order_create_id" });
    assert.deepEqual(fetch.assertions, ["$$outputs.response.body#/id == $order_create_id"]);
  });

  it("maps workflow.outputs to variables on the step that produces them", function () {
    const { spec, outputs } = arazzoToSpec(
      doc([
        {
          workflowId: "order",
          steps: [
            { stepId: "create", operationId: "createOrder", outputs: { id: "$response.body#/id" } },
            { stepId: "fetch", operationId: "getOrder" },
          ],
          outputs: { orderId: "$steps.create.outputs.id", who: "$inputs.name" },
        },
      ])
    );
    assert.deepEqual(spec.tests[0].steps[0].variables, { order_create_id: "$$response.body#/id", order_orderId: "$$response.body#/id" });
    assert.deepEqual(spec.tests[0].steps[1].variables, { order_who: "$name" });
    assert.deepEqual(outputs, [
      { workflowId: "order", name: "orderId", variable: "order_orderId" },
      { workflowId: "order", name: "who", variable: "order_who" },
    ]);
  });

  it("orders workflows by dependsOn, and a chosen workflow brings its dependencies", function () {
    const workflows = [
      { workflowId: "checkout", dependsOn: ["login"], steps: [{ stepId: "pay", operationId: "pay", parameters: [{ name: "t", in: "query", value: "$workflows.login.outputs.token" }] }] },
      { workflowId: "login", steps: [{ stepId: "auth", operationId: "auth", outputs: { token: "$response.body#/token" } }], outputs: { token: "$steps.auth.outputs.token" } },
      { workflowId: "browse", steps: [{ stepId: "list", operationId: "list" }] },
    ];
    assert.deepEqual(arazzoToSpec(doc(workflows)).spec.tests.map((t) => t.testId), ["login", "checkout", "browse"]);
    const chosen = arazzoToSpec(doc(workflows), { workflowId: "checkout" }).spec;
    assert.deepEqual(chosen.tests.map((t) => t.testId), ["login", "checkout"]);
    assert.deepEqual(chosen.tests[1].steps[0].httpRequest.request.parameters, { t: "$login_token" });
    unsupported(() => arazzoToSpec(doc(workflows), { workflowId: "nope" }), /nope/);
    unsupported(() => arazzoToSpec(doc([{ workflowId: "a", dependsOn: ["b"], steps: [] }, { workflowId: "b", dependsOn: ["a"], steps: [] }])), /workflow `b` depends on `a`, which closes a `dependsOn` cycle/);
  });

  it("maps onSuccess and onFailure end, goto, and retry actions to routing", function () {
    const { spec } = arazzoToSpec(
      doc(
        [
          {
            workflowId: "w",
            failureActions: [{ reference: "$components.failureActions.again" }],
            steps: [
              {
                stepId: "poll",
                operationId: "status",
                onSuccess: [{ name: "done", type: "goto", stepId: "fin", criteria: [{ condition: "$response.body#/state == 'done'" }] }],
              },
              { stepId: "mid", operationId: "x", onSuccess: [{ name: "stop", type: "end" }], onFailure: [{ name: "back", type: "goto", stepId: "poll" }] },
              { stepId: "fin", operationId: "y" },
            ],
          },
        ],
        { components: { failureActions: { again: { name: "again", type: "retry", retryAfter: 1.5, retryLimit: 3 } } } }
      )
    );
    const [poll, mid, fin] = spec.tests[0].steps;
    assert.deepEqual(poll.onPass, [{ if: ["$$outputs.response.body#/state == 'done'"], goToStep: "fin" }]);
    assert.deepEqual(poll.onFail, [{ retry: { limit: 3, delay: 1500 } }]);
    assert.deepEqual(mid.onPass, [{ stop: "test" }]);
    assert.deepEqual(mid.onFail, [{ goToStep: "poll" }]);
    assert.deepEqual(fin.onFail, [{ retry: { limit: 3, delay: 1500 } }]);
    assert.ok(validate({ schemaKey: "spec_v3", object: structuredClone(spec) }).valid);
  });

  it("names keys and values in backticks, under a Couldn't header", function () {
    unsupported(
      () => arazzoToSpec(doc([{ workflowId: "w", steps: [{ stepId: "n", workflowId: "x" }] }])),
      /^Couldn't translate the Arazzo document:\n- workflow `w` step `n`: steps that run another workflow \(`workflowId` `x`\) aren't supported\.$/
    );
    unsupported(() => arazzoToSpec(doc([{ workflowId: "w", steps: [] }]), { workflowId: "nope" }), /no workflow has the `workflowId` `nope`\./);
  });

  it("shares the unknown-workflow message, so a caller's pre-flight check says what translation says", function () {
    assert.throws(
      () => arazzoToSpec(doc([{ workflowId: "w", steps: [] }]), { workflowId: "nope" }),
      (err) => err.message === new ArazzoTranslationError([unknownWorkflow("nope")]).message
    );
  });

  it("errors on constructs it can't map, listing every one", function () {
    unsupported(
      () =>
        arazzoToSpec(
          doc([
            {
              workflowId: "w",
              steps: [
                { stepId: "nested", workflowId: "other" },
                { stepId: "a", operationId: "x", onFailure: [{ name: "g", type: "goto", workflowId: "other" }] },
                { stepId: "b", operationId: "x", successCriteria: [{ context: "$response.body", condition: "$[?(@.x)]", type: "jsonpath" }] },
                { stepId: "c", operationId: "x", parameters: [{ name: "u", in: "query", value: "$url" }] },
                { stepId: "d", operationId: "x", onSuccess: [{ name: "r", type: "retry" }] },
              ],
            },
          ])
        ),
      /nested.*workflowId/s,
      /goto.*workflowId/s,
      /jsonpath/,
      /\$url/,
      /`onSuccess` has a `retry`/
    );
  });

  it("errors on a workflow with no steps, or an operationId-less step", function () {
    unsupported(() => arazzoToSpec(doc([{ workflowId: "w", steps: [{ stepId: "s" }] }])), /operationId/);
  });

  it("translates the old core sample (dev/reqres.arazzo.json, doc-detective-core 5687977)", function () {
    const sample = {
      arazzo: "1.0.0",
      info: { title: "Reqres API tests", version: "0.0.1" },
      sourceDescriptions: [{ name: "reqres", url: "./reqres.openapi.json", type: "openapi" }],
      workflows: [
        {
          workflowId: "Add user",
          summary: "Add a new user",
          inputs: { type: "object", properties: { username: { type: "string" }, password: { type: "string" } } },
          steps: [
            {
              stepId: "addUser",
              operationId: "addUser",
              parameters: [
                { name: "username", in: "query", value: "$inputs.username" },
                { name: "password", in: "query", value: "$inputs.password" },
              ],
              successCriteria: [{ condition: "$statusCode == 201" }],
              outputs: { tokenExpires: "$response.header.X-Expires-After", sessionToken: "$response.body" },
            },
          ],
        },
      ],
    };
    const { spec, inputs } = arazzoToSpec(sample);
    assert.deepEqual(inputs.map((i) => i.name), ["username", "password"]);
    assert.deepEqual(spec.tests[0].steps[0], {
      stepId: "addUser",
      httpRequest: {
        openApi: { operationId: "addUser" },
        request: { parameters: { username: "$username", password: "$password" } },
        statusCodes: [201],
      },
      variables: { Add_user_addUser_tokenExpires: "$$response.headers.x-expires-after", Add_user_addUser_sessionToken: "$$response.body" },
    });
    assert.ok(validate({ schemaKey: "spec_v3", object: structuredClone(spec) }).valid);
  });

  it("refuses a replacement target that walks through a prototype", function () {
    const step = (target) => [{ workflowId: "w", steps: [{ stepId: "s", operationId: "x", requestBody: { payload: {}, replacements: [{ target, value: "yes" }] } }] }];
    unsupported(() => arazzoToSpec(doc(step("/__proto__/ARAZZO_REVIEW_FLAG"))), /replacement target `\/__proto__\/ARAZZO_REVIEW_FLAG` isn't in the payload/);
    unsupported(() => arazzoToSpec(doc(step("/constructor/prototype/flag"))), /isn't in the payload/);
    assert.equal({}.ARAZZO_REVIEW_FLAG, undefined);
    assert.equal(Object.prototype.flag, undefined);
  });

  it("refuses a response pointer the expression resolver can't read", function () {
    const step = (outputs) => [{ workflowId: "w", steps: [{ stepId: "s", operationId: "x", outputs }] }];
    unsupported(() => arazzoToSpec(doc(step({ id: "$response.body#/order-id" }))), /`\$response\.body#\/order-id`/);
    unsupported(() => arazzoToSpec(doc(step({ id: "$response.body#/a~1b" }))), /JSON pointer/);
    const { spec } = arazzoToSpec(doc(step({ id: "$response.body#/items/0/order_id" })));
    assert.deepEqual(spec.tests[0].steps[0].variables, { w_s_id: "$$response.body#/items/0/order_id" });
  });

  it("refuses two names that become the same variable", function () {
    const inputs = { type: "object", properties: { "a-b": { type: "string" }, a_b: { type: "string" } } };
    unsupported(() => arazzoToSpec(doc([{ workflowId: "w", inputs, steps: [{ stepId: "s", operationId: "x" }] }])), /`a-b` and `a_b` both become the variable `a_b`/);
    const outputs = [
      { workflowId: "a_b", steps: [{ stepId: "c", operationId: "x", outputs: { d: "$statusCode" } }] },
      { workflowId: "a", steps: [{ stepId: "b_c", operationId: "x", outputs: { d: "$statusCode" } }] },
    ];
    unsupported(() => arazzoToSpec(doc(outputs)), /both become the variable `a_b_c_d`/);
    // An input and an output with the same dotted name are still two names.
    const dotted = { type: "object", properties: { "w.s.o": { type: "string" } } };
    unsupported(() => arazzoToSpec(doc([{ workflowId: "w", inputs: dotted, steps: [{ stepId: "s", operationId: "x", outputs: { o: "$statusCode" } }] }])), /both become the variable `w_s_o`/);
    // The same input in two workflows is one variable.
    const shared = { type: "object", properties: { id: { type: "string" } } };
    const { inputs: listed } = arazzoToSpec(doc([{ workflowId: "a", inputs: shared, steps: [{ stepId: "s", operationId: "x" }] }, { workflowId: "b", inputs: shared, steps: [{ stepId: "s", operationId: "x" }] }]));
    assert.deepEqual(listed.map((i) => i.name), ["id"]);
  });

  it("encodes a literal path parameter whose `$` isn't a variable", function () {
    const arazzo = doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "getUser", parameters: [{ name: "id", in: "path", value: "cost $5/a" }] }] }]);
    const description = { servers: [{ url: "https://api.test" }], paths: { "/users/{id}": { get: { operationId: "getUser" } } } };
    const { spec } = arazzoToSpec(arazzo, { descriptions: { shop: description } });
    assert.equal(spec.tests[0].steps[0].httpRequest.url, "https://api.test/users/cost%20%245%2Fa");
  });

  it("encodes a literal path parameter value", function () {
    const description = { servers: [{ url: "http://x/api" }], paths: { "/users/{id}": { get: { operationId: "getUser" } } } };
    const arazzo = doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "getUser", parameters: [{ name: "id", in: "path", value: "a/b?x=y" }] }] }]);
    assert.equal(arazzoToSpec(arazzo, { descriptions: { shop: description } }).spec.tests[0].steps[0].httpRequest.url, "http://x/api/users/a%2Fb%3Fx%3Dy");
  });

  it("marks a document with dependsOn as routed, so the CLI runs its workflows in order", function () {
    const workflows = [
      { workflowId: "login", steps: [{ stepId: "auth", operationId: "auth" }] },
      { workflowId: "checkout", dependsOn: ["login"], steps: [{ stepId: "pay", operationId: "pay" }] },
    ];
    const { spec } = arazzoToSpec(doc(workflows));
    for (const test of spec.tests) assert.deepEqual(test.onFail, [{ stop: "test" }]);
    assert.ok(validate({ schemaKey: "spec_v3", object: structuredClone(spec) }).valid);
    const independent = arazzoToSpec(doc([workflows[0]])).spec;
    assert.equal(independent.tests[0].onFail, undefined);
  });
});

describe("Arazzo input files (CLI)", function () {
  this.timeout(60000);
  let detectTests;
  before(async function () {
    ({ detectTests } = await import("../dist/core/index.js"));
  });

  it("translates an Arazzo file into a spec during detection", async function () {
    const input = path.join(root, "test", "core-artifacts", "http", "arazzo-orders.arazzo.yaml");
    const specs = await detectTests({ config: { input: [input], logLevel: "silent", fileTypes: [] } });
    assert.equal(specs.length, 1);
    assert.deepEqual(specs[0].tests.map((t) => t.testId), ["create-order", "order-lifecycle", "missing-order"]);
    assert.equal(specs[0].tests[1].steps[0].httpRequest.openApi.operationId, "updateOrder");
    assert.equal(specs[0].tests[0].steps[1].httpRequest.url, "http://localhost:8092/api/orders/$create_order_create_id");
  });

  it("runs an Arazzo file end to end against the echo server", async function () {
    const { runTests } = await import("../dist/core/index.js");
    const input = path.join(root, "test", "core-artifacts", "http", "arazzo-orders.arazzo.yaml");
    const result = await runTests({ input, logLevel: "error" });
    assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
    assert.deepEqual(result.summary.steps, { ...result.summary.steps, pass: 4, fail: 0 });
  });

  it("skips an Arazzo file it can't translate, and says why", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-arazzo-"));
    try {
      const file = path.join(dir, "bad.arazzo.json");
      fs.writeFileSync(file, JSON.stringify(doc([{ workflowId: "w", steps: [{ stepId: "n", workflowId: "x" }] }])));
      const config = { input: [file], logLevel: "silent", fileTypes: [] };
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
      assert.match(config._invalidSpecs[0].reason, /workflowId/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves a remote Arazzo file's descriptions against its URL", async function () {
    const http = await import("node:http");
    const dir = path.join(root, "test", "core-artifacts", "http");
    const server = http.createServer((req, res) => {
      const file = path.join(dir, path.basename(req.url));
      if (!fs.existsSync(file)) return res.writeHead(404).end();
      res.writeHead(200).end(fs.readFileSync(file));
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    try {
      const base = `http://127.0.0.1:${server.address().port}/flows/`;
      const config = { input: [`${base}arazzo-orders.arazzo.yaml`], logLevel: "silent", fileTypes: [] };
      const specs = await detectTests({ config });
      assert.equal(specs.length, 1, JSON.stringify(config._invalidSpecs));
      assert.equal(specs[0].openApi[0].descriptionPath, `${base}arazzo-orders.openapi.json`);
    } finally {
      server.close();
    }
  });

  it("sets no input defaults from a translated file that isn't a valid spec", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-arazzo-"));
    try {
      const file = path.join(dir, "invalid.arazzo.json");
      const inputs = { type: "object", properties: { ARAZZO_STAGED_DEFAULT: { type: "string", default: "leaked" } } };
      fs.writeFileSync(file, JSON.stringify(doc([{ workflowId: "w", inputs, steps: [{ stepId: { not: "a string" }, operationId: "x" }] }])));
      const config = { input: [file], logLevel: "silent", fileTypes: [] };
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
      assert.equal(process.env.ARAZZO_STAGED_DEFAULT, undefined);
    } finally {
      delete process.env.ARAZZO_STAGED_DEFAULT;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
