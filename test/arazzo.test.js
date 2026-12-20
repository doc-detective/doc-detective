// The Arazzo 1.0 → Doc Detective translator (ADR 01298), and the CLI input
// wiring that runs an Arazzo file as a spec.
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { arazzoToSpec, isArazzo, neededSources, ArazzoTranslationError, unknownWorkflow } from "../dist/core/portable/arazzo.js";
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
    assert.deepEqual(neededSources(arazzo).map((s) => s.name), ["shop"]);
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
    assert.deepEqual(neededSources(arazzo).map((s) => s.name), ["shop"]);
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
    // The step's action first, then the workflow's, which a step can't remove.
    assert.deepEqual(mid.onFail, [{ goToStep: "poll" }, { retry: { limit: 3, delay: 1500 } }]);
    assert.deepEqual(fin.onFail, [{ retry: { limit: 3, delay: 1500 } }]);
    assert.ok(validate({ schemaKey: "spec_v3", object: structuredClone(spec) }).valid);
  });

  it("lets a step's action replace the workflow's action of the same name, and an empty list replace none", function () {
    const retry = (retryLimit) => ({ name: "again", type: "retry", retryLimit });
    const { spec } = arazzoToSpec(
      doc([{ workflowId: "w", failureActions: [retry(5)], steps: [{ stepId: "a", operationId: "x", onFailure: [retry(1)] }, { stepId: "b", operationId: "y", onFailure: [] }] }])
    );
    assert.deepEqual(spec.tests[0].steps.map((s) => s.onFail), [[{ retry: { limit: 1 } }], [{ retry: { limit: 5 } }]]);
  });

  it("reports each reference that leads nowhere, rather than send its name", function () {
    const query = (value) => ({ name: "q", in: "query", value });
    const step = (stepId, value, more = {}) => ({ stepId, operationId: "x", parameters: [query(value)], ...more });
    const other = { workflowId: "other", steps: [{ stepId: "o", operationId: "x", outputs: { id: "$response.body#/id" } }], outputs: { id: "$steps.o.outputs.id" } };
    const translate = (value, more, options, dependsOn) =>
      arazzoToSpec(
        doc([{ workflowId: "w", dependsOn, inputs: { type: "object", properties: { known: {} } }, steps: [step("s", value, { outputs: { id: "$response.body#/id" }, ...more })] }, other]),
        options
      );
    for (const value of ["$steps.s.outputs.idd", "$steps.nope.outputs.id", "$inputs.missing", "$workflows.other.outputs.nope", "$workflows.nope.outputs.id", "id-{$steps.nope.outputs.id}"])
      unsupported(() => translate(value), /isn't (an output of|one of)/);
    unsupported(() => translate("$steps.s.outputs.id#/0"), /has a JSON pointer/);
    // Nothing says `other` runs first, whether every workflow runs or only this one.
    for (const options of [undefined, { workflowId: "w" }]) unsupported(() => translate("$workflows.other.outputs.id", {}, options), /needs workflow `other` to run first\. Add it to `dependsOn`/);
    assert.ok(translate("$workflows.other.outputs.id", {}, undefined, ["other"]).spec);
    unsupported(() => translate("1", { onSuccess: [{ name: "go", type: "goto", stepId: "nah" }] }), /`onSuccess` goes to `nah`, which isn't a step in this workflow/);
    for (const value of ["$steps.s.outputs.id", "$inputs.known"]) assert.ok(translate(value).spec);
    // A workflow without `inputs`, or one that composes them, reads the environment.
    for (const inputs of [undefined, { properties: { b: {} }, additionalProperties: { type: "string" } }, { allOf: [{ properties: { a: {} } }], properties: { b: {} } }])
      assert.ok(arazzoToSpec(doc([{ workflowId: "w", inputs, steps: [step("s", "$inputs.anything")] }])).spec);
  });

  it("lists a regex criterion with no context, and a pointer that can't be decoded, as problems", function () {
    unsupported(
      () =>
        arazzoToSpec(
          doc([{ workflowId: "w", steps: [{ stepId: "a", operationId: "x", successCriteria: [{ type: "regex", condition: "^a$" }] }, { stepId: "b", operationPath: "{$sourceDescriptions.api.url}#/paths/%zz/get" }] }]),
          { descriptions: { api: { paths: {} } } }
        ),
      /step `a`: the `regex` criterion `\^a\$` needs a `context`[\s\S]*step `b`: `operationPath`/
    );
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

  it("refuses two workflows with one `workflowId`", function () {
    const workflow = { workflowId: "w", steps: [{ stepId: "s", operationId: "x" }] };
    unsupported(() => arazzoToSpec(doc([workflow, structuredClone(workflow)])), /more than one workflow has the `workflowId` `w`/);
  });

  it("names a `parameters` that isn't a list of objects", function () {
    const step = { stepId: "s", operationId: "x" };
    unsupported(() => arazzoToSpec(doc([{ workflowId: "w", steps: [{ ...step, parameters: { name: "q" } }] }])), /workflow `w` step `s`'s `parameters` must be a list of objects\./);
    unsupported(() => arazzoToSpec(doc([{ workflowId: "w", parameters: 3, steps: [step] }])), /workflow `w`'s `parameters` must be a list of objects\./);
  });

  it("refuses two workflows that give one input different defaults, unless only one runs", function () {
    const wf = (workflowId, color) => ({ workflowId, inputs: { type: "object", properties: { color } }, steps: [{ stepId: "s", operationId: "x" }] });
    const both = doc([wf("plain", {}), wf("a", { default: "red" }), wf("b", { default: "blue" })]);
    unsupported(() => arazzoToSpec(both), /workflows `a` and `b` give the input `color` different defaults/);
    assert.equal(arazzoToSpec(both, { workflowId: "b" }).inputs[0].default, "blue");
    const same = arazzoToSpec(doc([wf("plain", {}), wf("a", { default: 5 }), wf("b", { default: "5" })]));
    assert.deepEqual(same.inputs.map((i) => i.default), [5]);
    const objects = (b) => doc([wf("plain", {}), wf("a", { default: { x: 1, y: [{ z: 1, w: 2 }] } }), wf("b", { default: b })]);
    assert.equal(arazzoToSpec(objects({ y: [{ w: 2, z: 1 }], x: 1 })).inputs.length, 1);
    unsupported(() => arazzoToSpec(objects({ x: 2 })), /different defaults/);
  });

  it("names each malformed list, and a repeated step ID, before it translates", function () {
    const wf = (more, step = {}) => doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "x", ...step }], ...more }]);
    for (const [bad, message] of [
      [wf({ dependsOn: {} }), /workflow `w`'s `dependsOn` must be a list of workflow IDs\./],
      [wf({ successActions: "end" }), /workflow `w`'s `successActions` must be a list of objects\./],
      [wf({ failureActions: {} }), /`failureActions` must/],
      [wf({}, { onSuccess: "end" }), /step `s`'s `onSuccess` must/],
      [wf({}, { onFailure: "end" }), /step `s`'s `onFailure` must/],
      [wf({}, { successCriteria: { condition: "x" } }), /`successCriteria` must/],
      [wf({}, { requestBody: { payload: {}, replacements: {} } }), /`replacements` must/],
      [wf({}, { onFailure: [{ name: "e", type: "end", criteria: {} }] }), /the `criteria` of an `onFailure` action must be a list of objects\./],
      [doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "x" }, { stepId: "s", operationId: "y" }] }]), /workflow `w` has more than one step with the `stepId` `s`\. Give each step its own\./],
    ]) unsupported(() => arazzoToSpec(bad), message);
    const step = { stepId: "s", operationId: "x" };
    assert.equal(arazzoToSpec(doc([{ workflowId: "a", steps: [step] }, { workflowId: "b", steps: [step] }])).spec.tests.length, 2);
  });

  it("builds a path URL from the operation's or the path's own server, else the description's", function () {
    const step = (operationId) => ({ stepId: operationId, operationId, parameters: [{ name: "id", in: "path", value: "7" }] });
    const op = (operationId, servers) => ({ get: { operationId, ...(servers ? { servers } : {}) } });
    const description = {
      servers: [{ url: "https://root.test" }],
      paths: {
        "/a/{id}": op("own", [{ url: "https://op.test/" }]),
        "/b/{id}": { ...op("item"), servers: [{ url: "https://path.test" }] },
        "/c/{id}": op("root"),
      },
    };
    const { spec } = arazzoToSpec(doc([{ workflowId: "w", steps: [step("own"), step("item"), step("root")] }]), { descriptions: { shop: description } });
    const requests = spec.tests[0].steps.map((s) => s.httpRequest);
    assert.deepEqual(requests.map((r) => r.url), ["https://op.test/a/7", "https://path.test/b/7", "https://root.test/c/7"]);
  });

  it("lets a regex criterion on `$statusCode` decide, within any status comparison", async function () {
    const translate = (...successCriteria) => arazzoToSpec(doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "x", successCriteria }] }])).spec.tests[0].steps[0];
    const regex = { context: "$statusCode", condition: "^404$", type: "regex" };
    assert.deepEqual(translate(regex).httpRequest.statusCodes, [404]);
    const success = { context: "$statusCode", condition: "^20", type: "regex" };
    const below = { condition: "$statusCode < 202" };
    for (const order of [[success, below], [below, success]]) assert.deepEqual(translate(...order).httpRequest.statusCodes, [200, 201]);
    assert.equal(translate(regex).assertions, undefined);
    // In an action's criteria too, where it becomes a condition.
    const { evaluateAssertion } = await import("../dist/core/expressions.js");
    const routed = doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "x", onFailure: [{ name: "end", type: "end", criteria: [{ ...regex, condition: "^4" }] }] }] }]);
    const [condition] = arazzoToSpec(routed).spec.tests[0].steps[0].onFail[0].if;
    for (const [statusCode, met] of [[404, true], [500, false]]) assert.equal(await evaluateAssertion(condition, { outputs: { response: { statusCode } } }), met);
    unsupported(() => translate({ ...regex, condition: "(" }), /the `regex` criterion `\(` isn't a valid regular expression/);
  });

  it("reads a replacement target as a bare JSON pointer to a key that's there", function () {
    const body = (payload, target) =>
      arazzoToSpec(doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "x", requestBody: { payload, replacements: [{ target, value: "new" }] } }] }])).spec.tests[0].steps[0].httpRequest.request.body;
    assert.deepEqual(body({ "a%20b": 1, "a b": 2 }, "/a%20b"), { "a%20b": "new", "a b": 2 });
    assert.deepEqual(body({ "50%": 1 }, "/50%"), { "50%": "new" });
    assert.deepEqual(body({ item: { id: 1 } }, "/item/id"), { item: { id: "new" } });
    unsupported(() => body({ item: { id: 1 } }, "/item/idd"), /replacement target `\/item\/idd` isn't in the payload/);
  });

  it("refuses an embedded expression whose variable would run into the text after it", function () {
    const url = { servers: [{ url: "https://api.test" }], paths: { "/u/{id}x": { get: { operationId: "joined" } } } };
    const q = (value) => arazzoToSpec(doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "x", parameters: [{ name: "q", in: "query", value }] }] }])).spec.tests[0].steps[0].httpRequest.request.parameters.q;
    assert.equal(q("pre-{$inputs.id}-post"), "pre-$id-post");
    unsupported(() => q("prefix-{$inputs.id}suffix"), /nothing separates `\{\$inputs\.id\}` from the text after it/);
    unsupported(() => q("{$inputs.a}{$inputs.b}"), /nothing separates `\{\$inputs\.a\}`/);
    const joined = doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "joined", parameters: [{ name: "id", in: "path", value: "$inputs.id" }] }] }]);
    unsupported(() => arazzoToSpec(joined, { descriptions: { shop: url } }), /nothing separates the path parameter `\{id\}`/);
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
      // Only where the document is, so a wrong base can't find the description.
      if (!req.url.startsWith("/flows/") || !fs.existsSync(file)) return res.writeHead(404).end();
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
    const previous = process.env.ARAZZO_STAGED_DEFAULT;
    delete process.env.ARAZZO_STAGED_DEFAULT;
    try {
      const file = path.join(dir, "invalid.arazzo.json");
      const inputs = { type: "object", properties: { ARAZZO_STAGED_DEFAULT: { type: "string", default: "leaked" } } };
      fs.writeFileSync(file, JSON.stringify(doc([{ workflowId: "w", inputs, steps: [{ stepId: { not: "a string" }, operationId: "x" }] }])));
      const config = { input: [file], logLevel: "silent", fileTypes: [] };
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
      assert.equal(process.env.ARAZZO_STAGED_DEFAULT, undefined);
    } finally {
      if (previous === undefined) delete process.env.ARAZZO_STAGED_DEFAULT;
      else process.env.ARAZZO_STAGED_DEFAULT = previous;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("input defaults across files", function () {
    const VAR = "ARAZZO_SHARED_DEFAULT";
    let dir;
    let previous;
    beforeEach(function () {
      previous = process.env[VAR];
      delete process.env[VAR];
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-arazzo-"));
    });
    afterEach(function () {
      if (previous === undefined) delete process.env[VAR];
      else process.env[VAR] = previous;
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const file = (name, value) => {
      const p = path.join(dir, `${name}.arazzo.json`);
      const inputs = { type: "object", properties: { [VAR]: { type: "string", default: value } } };
      fs.writeFileSync(p, JSON.stringify(doc([{ workflowId: name, inputs, steps: [{ stepId: "s", operationId: "x" }] }])));
      return p;
    };
    const detect = async (...input) => {
      const config = { input, logLevel: "silent", fileTypes: [] };
      const specs = await detectTests({ config });
      return { ran: specs.map((s) => s.tests[0].testId), invalid: config._invalidSpecs ?? [] };
    };

    it("skips a file whose default differs from one this run applied, and says to set the variable", async function () {
      const [a, b, c] = [file("a", "red"), file("b", "blue"), file("c", "red")];
      const { ran, invalid } = await detect(a, b, c);
      assert.deepEqual(ran, ["a", "c"]);
      assert.equal(invalid.length, 1);
      assert.equal(invalid[0].path, b);
      assert.equal(invalid[0].reason, `Couldn't set the default for the input \`${VAR}\`: \`${a}\` gives it a different default. Set the \`${VAR}\` variable to choose the value for both.`);
      assert.equal(process.env[VAR], "red");
    });

    it("lets a value the caller set win, with no error", async function () {
      process.env[VAR] = "mine";
      assert.deepEqual(await detect(file("a", "red"), file("b", "blue")), { ran: ["a", "b"], invalid: [] });
      assert.equal(process.env[VAR], "mine");
    });

    it("doesn't take an earlier run's default for the caller's value", async function () {
      await detect(file("a", "red"));
      assert.deepEqual(await detect(file("b", "blue")), { ran: ["b"], invalid: [] });
      assert.equal(process.env[VAR], "blue");
    });

    // ADR 01298: a run's defaults are its own.
    const waits = (p, ms = 1) => {
      const d = JSON.parse(fs.readFileSync(p, "utf8"));
      d.sourceDescriptions = [{ name: "shop", url: "./shop.json" }];
      fs.writeFileSync(path.join(dir, "shop.json"), JSON.stringify({ servers: [{ url: `http://127.0.0.1:${slow.address().port}` }], paths: { "/x": { get: { operationId: "x", responses: { 200: { description: "" } } } } } }));
      d.workflows[0].steps[0].parameters = [{ name: "v", in: "query", value: `$inputs.${VAR}` }];
      fs.writeFileSync(p, JSON.stringify(d));
      return p;
    };
    let slow;
    let seen;
    let onRequest;
    before(async function () {
      const http = await import("node:http");
      slow = http.createServer(async (req, res) => {
        seen.push(new URL(req.url, "http://x").searchParams.get("v"));
        await onRequest?.();
        res.setHeader("content-type", "application/json");
        res.end("{}");
      });
      await new Promise((done) => slow.listen(0, "127.0.0.1", done));
    });
    after(() => slow.close());
    beforeEach(() => ((seen = []), (onRequest = undefined)));
    const run = async (input, more = {}) => (await import("../dist/core/index.js")).runTests({ input, logLevel: "silent", autoScreenshot: false, autoRecord: false, telemetry: { send: false }, ...more });

    it("leaves process.env as it was once a run settles, however it does", async function () {
      this.timeout(30000);
      const good = waits(file("a", "red"));
      await run([good]);
      assert.deepEqual(seen, ["red"]);
      assert.equal(process.env[VAR], undefined, "after a run");
      await run([good], { dryRun: true });
      assert.equal(process.env[VAR], undefined, "after a dry run");
      await run([good], { testFilter: ["nothing-matches"] });
      assert.equal(process.env[VAR], undefined, "after a run with no specs");
      // The second file's default conflicts, so a strict run rejects after the first one applied.
      await assert.rejects(run([good, file("b", "blue")]), /different default/);
      assert.equal(process.env[VAR], undefined, "after a rejected run");
      process.env[VAR] = "mine";
      await run([good]);
      assert.equal(process.env[VAR], "mine");
    });

    it("doesn't take an active run's default when another run or detection starts and ends", async function () {
      this.timeout(30000);
      const good = waits(file("a", "red"));
      const plain = path.join(dir, "plain.spec.json");
      fs.writeFileSync(plain, JSON.stringify({ tests: [{ steps: [{ wait: 1 }] }] }));
      let during;
      onRequest = async () => {
        onRequest = undefined;
        await detectTests({ config: { input: [plain], logLevel: "silent", fileTypes: [] } });
        await run([plain]);
        await run([good]);
        during = process.env[VAR];
      };
      await run([good]);
      assert.equal(during, "red");
      assert.deepEqual(seen, ["red", "red"]);
      assert.equal(process.env[VAR], undefined);
    });

    it("keeps a detection's defaults for a run given its resolved tests", async function () {
      this.timeout(30000);
      const { detectAndResolveTests, runTests } = await import("../dist/core/index.js");
      const config = { input: [waits(file("a", "red"))], logLevel: "silent", autoScreenshot: false, autoRecord: false, telemetry: { send: false } };
      const resolvedTests = await detectAndResolveTests({ config });
      await runTests(config, { resolvedTests });
      assert.deepEqual(seen, ["red"]);
    });
  });

  it("translates with the description the run reads: from the working directory under `relativePathBase: \"cwd\"`, else from the file's folder", async function () {
    const description = (server) => JSON.stringify({ openapi: "3.0.3", servers: [{ url: server }], paths: { "/users/{id}": { get: { operationId: "getUser", responses: { 200: { description: "ok" } } } } } });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-arazzo-"));
    const cwd = process.cwd();
    try {
      const file = path.join(dir, "flows", "a.arazzo.json");
      fs.mkdirSync(path.dirname(file));
      fs.writeFileSync(file, JSON.stringify(doc([{ workflowId: "w", steps: [{ stepId: "s", operationId: "getUser", parameters: [{ name: "id", in: "path", value: "1" }] }] }])));
      fs.writeFileSync(path.join(dir, "shop.openapi.json"), description("https://cwd.test"));
      fs.writeFileSync(path.join(dir, "flows", "shop.openapi.json"), description("https://file.test"));
      process.chdir(dir);
      for (const [relativePathBase, server, at] of [["cwd", "https://cwd.test", dir], ["file", "https://file.test", path.dirname(file)]]) {
        const config = { input: [file], logLevel: "silent", fileTypes: [], relativePathBase };
        const [spec] = await detectTests({ config });
        assert.equal(spec?.tests[0].steps[0].httpRequest.url, `${server}/users/1`, JSON.stringify(config._invalidSpecs));
        assert.equal(fs.realpathSync(spec.openApi[0].descriptionPath), fs.realpathSync(path.join(at, "shop.openapi.json")));
      }
    } finally {
      process.chdir(cwd);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
