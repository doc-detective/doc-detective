// loadSpec, the one way every host opens a document (ADR 01297): an Arazzo
// document translates, a spec comes back as it is.
import assert from "node:assert/strict";
import { loadSpec, applyInputDefaults, runSpec } from "../dist/core/portable/index.js";
import { getOperation } from "../dist/core/portable/openapi.js";
import { shadowedInputs } from "../dist/core/portable/loadSpec.js";
import { ArazzoTranslationError, unknownWorkflow } from "../dist/core/portable/arazzo.js";

// `read` needs the description (a path parameter); `list` doesn't.
const read = {
  workflowId: "read",
  inputs: { type: "object", properties: { id: { type: "string", default: "42" } } },
  steps: [{ stepId: "get", operationId: "getUser", parameters: [{ name: "id", in: "path", value: "$inputs.id" }] }],
};
const list = { workflowId: "list", steps: [{ stepId: "all", operationId: "listUsers" }] };
const doc = (workflows = [read, list], url = "./api.yaml") => ({
  arazzo: "1.0.0",
  sourceDescriptions: [
    { name: "api", url },
    { name: "other", url: "./other.arazzo.yaml", type: "arazzo" },
  ],
  workflows,
});
const API = {
  servers: [{ url: "https://api.test" }],
  paths: { "/users": { get: { operationId: "listUsers", responses: { 200: { description: "OK" } } } }, "/users/{id}": { get: { operationId: "getUser", responses: { 200: { description: "OK" } } } } },
};
function fakeHost({ openApi = true } = {}) {
  const host = { name: "fake", env: {}, loaded: [], requests: [], log: () => {} };
  host.http = async (req) => (host.requests.push(req), { status: 200, statusText: "OK", headers: {}, data: {} });
  if (openApi)
    host.openApi = {
      loadDescription: async (path) => (host.loaded.push(path), API),
      getOperation,
    };
  return host;
}

describe("loadSpec (portable)", function () {
  it("returns a document with no `arazzo` key as it is, with no inputs", async function () {
    const spec = { tests: [{ steps: [{ wait: 1 }] }] };
    const loaded = await loadSpec(spec, { host: fakeHost() });
    assert.equal(loaded.spec, spec);
    assert.deepEqual(loaded.inputs, []);
  });

  it("translates an Arazzo document, loading only its OpenAPI descriptions, and only when it needs them", async function () {
    const host = fakeHost();
    const { spec, inputs } = await loadSpec(doc(), { host });
    assert.deepEqual(host.loaded, ["./api.yaml"]);
    assert.deepEqual(spec.tests.map((t) => t.testId), ["read", "list"]);
    assert.equal(spec.tests[0].steps[0].httpRequest.url, "https://api.test/users/$id");
    assert.deepEqual(inputs.map((i) => [i.name, i.default]), [["id", "42"]]);

    const plain = fakeHost();
    await loadSpec(doc([list]), { host: plain });
    assert.deepEqual(plain.loaded, []);
  });

  it("loads what `locate` returns, and keeps it as the `descriptionPath` only when it's an http(s) URL", async function () {
    const local = fakeHost();
    const kept = await loadSpec(doc(), { host: local, locate: (url) => `/docs/${url.slice(2)}` });
    assert.deepEqual(local.loaded, ["/docs/api.yaml"]);
    assert.equal(kept.spec.openApi[0].descriptionPath, "./api.yaml");

    const remote = fakeHost();
    const moved = await loadSpec(doc(), { host: remote, locate: (url) => new URL(url, "https://x.test/docs/a.arazzo.yaml").href });
    assert.deepEqual(remote.loaded, ["https://x.test/docs/api.yaml"]);
    assert.equal(moved.spec.openApi[0].descriptionPath, "https://x.test/docs/api.yaml");
  });

  it("keeps a chosen workflow's unused descriptions out of its spec, unless a step could need any of them", async function () {
    const two = (operationId) => ({
      ...doc([{ workflowId: "w", steps: [{ stepId: "s", operationId }] }, list]),
      sourceDescriptions: [{ name: "catalog", url: "./catalog.json" }, { name: "orders", url: "./orders.json" }],
    });
    const names = async (d, workflowId) => (await loadSpec(d, { host: fakeHost(), workflowId })).spec.openApi.map((e) => e.name);
    assert.deepEqual(await names(two("$sourceDescriptions.catalog.read"), "w"), ["catalog"]);
    assert.deepEqual(await names(two("read"), "w"), ["catalog", "orders"]);
    assert.deepEqual(await names(two("$sourceDescriptions.catalog.read")), ["catalog", "orders"]);
  });

  it("leaves no defaults behind in a host that runs again, and keeps what the caller set or a step exported", async function () {
    const host = fakeHost();
    const withDefault = (value) => doc([{ ...read, inputs: { type: "object", properties: { id: { type: "string", default: value } } } }]);
    await runSpec(withDefault("42"), { host });
    assert.deepEqual(host.env, {});
    await runSpec(withDefault("43"), { host });
    assert.deepEqual(host.requests.map((r) => r.url), ["https://api.test/users/42", "https://api.test/users/43"]);
    host.env.id = "mine";
    await runSpec(withDefault("44"), { host });
    assert.deepEqual([host.env.id, host.requests[2].url], ["mine", "https://api.test/users/mine"]);
  });

  it("sends an object or array default as JSON, not text", async function () {
    const host = fakeHost();
    const inputs = { type: "object", properties: { filter: { default: { id: 1 } }, tags: { default: ["a"] } } };
    const step = { stepId: "s", operationId: "listUsers", requestBody: { payload: { filter: "$inputs.filter", tags: "$inputs.tags" } } };
    await runSpec(doc([{ workflowId: "w", inputs, steps: [step] }]), { host });
    assert.deepEqual(host.requests[0].data, { filter: { id: 1 }, tags: ["a"] });
  });

  it("translates the chosen workflow, and refuses an unknown one before anything loads", async function () {
    const { spec } = await loadSpec(doc(), { host: fakeHost(), workflowId: "list" });
    assert.deepEqual(spec.tests.map((t) => t.testId), ["list"]);
    const host = fakeHost();
    await assert.rejects(
      loadSpec(doc(), { host, workflowId: "nope" }),
      (err) => err instanceof ArazzoTranslationError && err.message === new ArazzoTranslationError([unknownWorkflow("nope")]).message
    );
    assert.deepEqual(host.loaded, []);
  });

  it("loads descriptions only for the chosen workflow, what it depends on, and the sources they name", async function () {
    const down = { workflowId: "down", steps: [{ stepId: "s", operationId: "$sourceDescriptions.down.getUser", parameters: read.steps[0].parameters }] };
    const named = { ...read, workflowId: "named", steps: [{ ...read.steps[0], operationId: "$sourceDescriptions.api.getUser" }] };
    const document = doc([down, named, { ...list, dependsOn: ["named"] }, { ...list, workflowId: "broken", dependsOn: ["down"] }]);
    document.sourceDescriptions.push({ name: "down", url: "./down.yaml" });
    const host = () => {
      const fake = fakeHost();
      const load = fake.openApi.loadDescription;
      fake.openApi.loadDescription = async (path) => {
        if (path.includes("down")) throw new Error("Couldn't read down.yaml.");
        return load(path);
      };
      return fake;
    };
    const up = host();
    const { spec } = await loadSpec(document, { host: up, workflowId: "list" });
    assert.deepEqual(spec.tests.map((t) => t.testId), ["named", "list"]);
    assert.deepEqual(up.loaded, ["./api.yaml"]);
    await assert.rejects(loadSpec(document, { host: host(), workflowId: "broken" }), /Couldn't read down\.yaml/);
  });

  it("says when the host can't load the descriptions the document needs", async function () {
    await assert.rejects(loadSpec(doc(), { host: fakeHost({ openApi: false }) }), {
      message: "Couldn't load the OpenAPI descriptions the Arazzo document needs: the fake host can't read them.",
    });
    const { spec } = await loadSpec(doc([list]), { host: fakeHost({ openApi: false }) });
    assert.equal(spec.tests.length, 1);
  });

  it("applyInputDefaults sets only the variables `env` doesn't have", function () {
    const env = { set: "mine", empty: "" };
    applyInputDefaults([{ name: "set", default: "x" }, { name: "empty", default: "x" }, { name: "n", default: 3 }, { name: "none" }], env);
    assert.deepEqual(env, { set: "mine", empty: "", n: "3" });
  });
});

describe("shadowedInputs", function () {
  it("warns about a default that a variable of another case hides, as on Windows", function () {
    // Windows reads process.env in any case; this stands in for it on every platform.
    const windows = (vars) => new Proxy(vars, { get: (o, k) => o[Object.keys(o).find((name) => name.toUpperCase() === String(k).toUpperCase())] });
    const input = (name, value) => ({ name, default: value, required: false, workflowId: "w" });
    const inputs = [input("username", "demo"), input("orderId", "1"), input("path"), input("color", "red")];
    const env = { USERNAME: "someone", PATH: "/bin", color: "blue" };
    assert.deepEqual(shadowedInputs(inputs, windows(env)), [
      "The input `username` uses the value of the environment variable `USERNAME`, not its default, because Windows ignores case in variable names. Rename the input, or set `username` to the value you want.",
    ]);
    assert.deepEqual(shadowedInputs(inputs, env), []);
  });
});

describe("runSpec with an Arazzo document", function () {
  it("runs the chosen workflow, with its input defaults", async function () {
    const host = fakeHost();
    const report = await runSpec(doc(), { host, workflowId: "read", locate: (url) => new URL(url, "https://x.test/a.yaml").href });
    assert.equal(report.result, "PASS", JSON.stringify(report));
    assert.deepEqual(report.tests.map((t) => t.testId), ["read"]);
    assert.equal(host.requests[0].url, "https://api.test/users/42");
    assert.deepEqual([...new Set(host.loaded)], ["https://x.test/api.yaml"]);
  });

  it("reads nothing for a run stopped before its turn", async function () {
    const host = fakeHost();
    const options = { host, signal: AbortSignal.abort(), workflowId: "read" };
    await assert.rejects(runSpec(doc(), options), { message: "Couldn't run the spec: the run was stopped before its OpenAPI descriptions loaded." });
    const report = await runSpec(doc([list]), { ...options, workflowId: "list" });
    assert.equal(report.tests[0].steps[0].resultDescription, "Skipped: the run was stopped.");
    assert.deepEqual([host.loaded, host.requests], [[], []]);
  });

  it("sets no defaults when the translated spec isn't valid", async function () {
    const host = fakeHost();
    const invalid = { ...read, steps: [{ ...read.steps[0], description: { not: "text" } }] };
    await assert.rejects(runSpec(doc([invalid]), { host }), /^Error: Couldn't run the spec: it isn't a valid spec/);
    assert.deepEqual(host.env, {});
  });

  it("names what's malformed in an Arazzo document, not a JavaScript error", async function () {
    const host = { name: "test" };
    const problem = async (doc, needle) =>
      assert.rejects(loadSpec({ arazzo: "1.0.0", ...doc }, { host, workflowId: doc.pick }), (error) => {
        assert.equal(error.name, "ArazzoTranslationError");
        assert.match(error.message, needle);
        return true;
      });
    await problem({ workflows: 5 }, /`workflows` must be a list of objects\./);
    await problem({ workflows: 5, pick: "a" }, /`workflows` must be a list of objects\./);
    await problem({ workflows: [null] }, /`workflows` must be a list of objects\./);
    await problem({ workflows: [{ workflowId: "a", steps: 3 }] }, /workflow `a`'s `steps` must be a list of objects\./);
    await problem({ sourceDescriptions: 4, workflows: [{ workflowId: "a", steps: [] }] }, /`sourceDescriptions` must be a list of objects\./);
  });
});
