import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decisionUnavailable, resolveProviderSpec, semanticMatch, THRESHOLD } from "../dist/core/semanticMatch.js";

// The semantic-match engine (ADR 01312), over a fake decision provider so no
// library, weights, or network are needed.

const STATEMENT = "Says hello.";
const OPTIONS = ["entailment", "neutral", "contradiction"];

// A decision provider that answers from `decide(state)`: an option id
// (probability 1) or weights, normalized as the library's mock does.
const fakeProvider = (decide, { stateLimit = 8192 } = {}) => {
  const decideRequests = [];
  return {
    decideRequests,
    provider: () => "mock",
    modelName: () => "mock-decision",
    stateLimit: async () => stateLimit,
    decide: async (req) => {
      decideRequests.push(req);
      const answers = {};
      for (const id of Object.keys(req.questions)) {
        const d = decide(req.state);
        const weights = typeof d === "string" ? { [d]: 1 } : d;
        const total = OPTIONS.reduce((s, o) => s + (weights[o] ?? 0), 0);
        answers[id] = { probabilities: Object.fromEntries(OPTIONS.map((o) => [o, (weights[o] ?? 0) / total])) };
      }
      return { answers };
    },
  };
};
const mockFactory = (decide, options) => {
  const made = [];
  const factory = (spec) => {
    const provider = fakeProvider(decide, options);
    made.push({ spec, provider });
    return provider;
  };
  factory.made = made;
  return factory;
};
// A provider whose `decide` throws `error`.
const throwing = (error) => () => ({ ...fakeProvider(() => "neutral"), decide: async () => { throw error; } });
const libraryError = (message) => Object.assign(new Error(message), { name: "InferenceError" });

const streams = (stdout, stderr = "") => [
  { name: "stdout", text: stdout },
  { name: "stderr", text: stderr },
];

const silent = () => {};
const server = (baseUrl = "http://localhost:9", models = { decision: "m" }) => ({
  integrations: { inference: [{ name: "s", provider: "decision", baseUrl, models }] },
});

describe("semanticMatch: provider spec (ADR 01312)", function () {
  let cacheDir;
  beforeEach(function () {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-cache-"));
  });
  afterEach(function () {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });

  it("with no inference entry, runs the default model in process, under the cache directory", function () {
    const { spec, inProcess, model } = resolveProviderSpec({ cacheDir });
    assert.equal(inProcess, true);
    assert.equal(model, "nemotron-3.5-decision-8b");
    assert.deepEqual(spec, {
      provider: "decision",
      llamaCpp: { modelsDirectory: path.join(cacheDir, "inference", "models") },
    });
  });

  it("uses the first entry whose provider is decision", function () {
    const config = {
      cacheDir,
      integrations: {
        inference: [
          { name: "other", provider: "jev", baseUrl: "http://unused:1" },
          { name: "gpu-box", provider: "decision", baseUrl: "http://gpu-box:8080", models: { decision: "nemotron-x" } },
          { name: "later", provider: "decision", models: { decision: "other" } },
        ],
      },
    };
    const { spec, inProcess, model } = resolveProviderSpec(config);
    assert.equal(inProcess, false);
    assert.equal(model, "nemotron-x");
    assert.deepEqual(spec, { provider: "decision", model: "nemotron-x", baseUrl: "http://gpu-box:8080" });
  });

  it("an entry with baseUrl and no models sends the library's server model name", function () {
    const { spec, inProcess, model, integration } = resolveProviderSpec({
      cacheDir,
      integrations: { inference: [{ name: "srv", provider: "decision", baseUrl: "http://srv:8080" }] },
    });
    assert.equal(inProcess, false);
    // The library fills the model in; the spec leaves it to the library.
    assert.deepEqual(spec, { provider: "decision", baseUrl: "http://srv:8080" });
    assert.equal(model, "nemotron-3.5-decision:8b-gguf-nvfp4");
    assert.equal(integration, "srv");
  });

  it("leaves a .gguf model as written when it goes to a server", function () {
    const { spec } = resolveProviderSpec({
      cacheDir,
      configPath: path.join(cacheDir, "conf", ".doc-detective.json"),
      integrations: { inference: [{ name: "srv", provider: "decision", baseUrl: "http://srv:8080", models: { decision: "models/n.gguf" } }] },
    });
    assert.equal(spec.model, "models/n.gguf");
  });

  it("an entry with neither baseUrl nor models runs the default model in process", function () {
    const { spec, inProcess, model } = resolveProviderSpec({ cacheDir, integrations: { inference: [{ name: "local", provider: "decision" }] } });
    assert.equal(inProcess, true);
    assert.equal(model, "nemotron-3.5-decision-8b");
    assert.equal(spec.model, undefined);
  });

  it("resolves a relative .gguf model against the config file's folder", function () {
    const configPath = path.join(cacheDir, "conf", ".doc-detective.json");
    const config = {
      cacheDir,
      configPath,
      integrations: { inference: [{ name: "file", provider: "decision", models: { decision: "models/n.gguf" } }] },
    };
    const { spec, inProcess } = resolveProviderSpec(config);
    assert.equal(inProcess, true);
    assert.equal(spec.model, path.join(cacheDir, "conf", "models", "n.gguf"));
    assert.deepEqual(spec.llamaCpp, { modelsDirectory: path.join(cacheDir, "inference", "models") });
  });

  it("leaves an alias, an hf: URI, and an absolute .gguf path as written", function () {
    const abs = path.join(cacheDir, "abs.gguf");
    for (const decision of ["nemotron-3.5-decision-8b", "hf:org/repo/file.gguf", abs]) {
      const { spec } = resolveProviderSpec({
        cacheDir,
        configPath: path.join(cacheDir, "c.json"),
        integrations: { inference: [{ name: "x", provider: "decision", models: { decision } }] },
      });
      assert.equal(spec.model, decision);
    }
  });

  it("resolving, or judging with an injected provider, never writes INFERENCE_RUNTIME_DIR", async function () {
    const saved = process.env.INFERENCE_RUNTIME_DIR;
    delete process.env.INFERENCE_RUNTIME_DIR;
    try {
      resolveProviderSpec({ cacheDir });
      await semanticMatch({ statement: STATEMENT, streams: streams("hello"), config: { cacheDir } }, { makeProvider: mockFactory(() => "entailment"), log: silent });
      assert.equal(process.env.INFERENCE_RUNTIME_DIR, undefined);
    } finally {
      if (saved !== undefined) process.env.INFERENCE_RUNTIME_DIR = saved;
    }
  });
});

describe("semanticMatch: verdicts (ADR 01312)", function () {
  const baseConfig = () => server("http://s:1");

  it("asks one question per non-empty stream, with the statement and the three criteria", async function () {
    const factory = mockFactory(() => "entailment");
    await semanticMatch({ statement: STATEMENT, streams: streams("hello"), config: baseConfig() }, { makeProvider: factory, log: silent });
    const requests = factory.made[0].provider.decideRequests;
    assert.equal(requests.length, 1, "the empty stderr isn't asked");
    assert.equal(requests[0].state, "hello");
    const [question] = Object.values(requests[0].questions);
    assert.deepEqual(question, {
      type: "choice",
      instructions: STATEMENT,
      criteria: {
        entailment: "The text says this.",
        neutral: "The text doesn't say this either way.",
        contradiction: "The text says the opposite.",
      },
    });
  });

  it("passes on entailment at or above the threshold, naming the stream and the model", async function () {
    assert.equal(THRESHOLD, 0.8);
    const factory = mockFactory(() => ({ entailment: 0.8, neutral: 0.15, contradiction: 0.05 }));
    const r = await semanticMatch({ statement: STATEMENT, streams: streams("hello"), config: baseConfig() }, { makeProvider: factory, log: silent });
    assert.equal(r.verdict, "entailment");
    assert.equal(r.stream, "stdout");
    assert.equal(r.provider, "mock");
    assert.equal(r.model, "mock-decision");
    assert.ok(Math.abs(r.probabilities.entailment - 0.8) < 1e-9);
    assert.equal(typeof r.durationMs, "number");
  });

  it("passes when only stderr entails", async function () {
    const factory = mockFactory((state) => (state === "warn: hello" ? "entailment" : "neutral"));
    const r = await semanticMatch({ statement: STATEMENT, streams: streams("nothing", "warn: hello"), config: baseConfig() }, { makeProvider: factory, log: silent });
    assert.equal(r.verdict, "entailment");
    assert.equal(r.stream, "stderr");
  });

  it("entailment anywhere wins over contradiction elsewhere", async function () {
    const factory = mockFactory((state) => (state === "yes" ? "entailment" : "contradiction"));
    const r = await semanticMatch({ statement: STATEMENT, streams: streams("no", "yes"), config: baseConfig() }, { makeProvider: factory, log: silent });
    assert.equal(r.verdict, "entailment");
  });

  it("fails as contradiction before neutral", async function () {
    const factory = mockFactory((state) => (state === "no" ? { contradiction: 0.9, neutral: 0.1 } : "neutral"));
    const r = await semanticMatch({ statement: STATEMENT, streams: streams("other", "no"), config: baseConfig() }, { makeProvider: factory, log: silent });
    assert.equal(r.verdict, "contradiction");
    assert.equal(r.stream, "stderr");
    assert.ok(Math.abs(r.probabilities.contradiction - 0.9) < 1e-9);
  });

  it("fails as neutral when only neutral reaches the threshold", async function () {
    const factory = mockFactory(() => ({ neutral: 0.91, entailment: 0.09 }));
    const r = await semanticMatch({ statement: STATEMENT, streams: streams("other"), config: baseConfig() }, { makeProvider: factory, log: silent });
    assert.equal(r.verdict, "neutral");
  });

  it("is unsure when no option reaches the threshold, reporting the most entailing window", async function () {
    const factory = mockFactory((state) =>
      state === "b" ? { entailment: 0.62, neutral: 0.3, contradiction: 0.08 } : { entailment: 0.4, neutral: 0.4, contradiction: 0.2 }
    );
    const r = await semanticMatch({ statement: STATEMENT, streams: streams("a", "b"), config: baseConfig() }, { makeProvider: factory, log: silent });
    assert.equal(r.verdict, "unsure");
    assert.equal(r.stream, "stderr");
    assert.ok(Math.abs(r.probabilities.entailment - 0.62) < 1e-9);
  });

  it("is neutral when both streams are empty, without building a provider or logging", async function () {
    const factory = mockFactory(() => "entailment");
    const lines = [];
    const r = await semanticMatch(
      { statement: STATEMENT, streams: streams(""), config: {} },
      { makeProvider: factory, log: (...a) => lines.push(a), loadLibrary: () => assert.fail("loaded the library") }
    );
    assert.equal(r.verdict, "neutral");
    assert.deepEqual(r.probabilities, { entailment: 0, neutral: 1, contradiction: 0 });
    assert.equal(factory.made.length, 0, "no provider built");
    assert.deepEqual(lines, [], "nothing logged");
    assert.equal(r.model, "nemotron-3.5-decision-8b", "names the model that would have run");
  });

  it("names the configured model for empty output, or the model the library sends a server", async function () {
    const named = { integrations: { inference: [{ name: "n", provider: "decision", baseUrl: "http://x", models: { decision: "m-1" } }] } };
    const bare = { integrations: { inference: [{ name: "b", provider: "decision", baseUrl: "http://x" }] } };
    const ask = (config) => semanticMatch({ statement: STATEMENT, streams: streams(""), config }, { log: silent, loadLibrary: () => assert.fail("loaded the library") });
    assert.equal((await ask(named)).model, "m-1");
    assert.equal((await ask(bare)).model, "nemotron-3.5-decision:8b-gguf-nvfp4");
  });

  it("splits a stream longer than stateLimit() into windows of whole lines, each asked on its own", async function () {
    const lines = Array.from({ length: 40 }, (_, i) => `line ${String(i).padStart(2, "0")} of the output`);
    lines[33] = "hello there";
    const factory = mockFactory((state) => (String(state).includes("hello there") ? "entailment" : "neutral"), { stateLimit: 300 });
    const r = await semanticMatch({ statement: STATEMENT, streams: streams(lines.join("\n")), config: baseConfig() }, { makeProvider: factory, log: silent });
    const states = factory.made[0].provider.decideRequests.map((q) => q.state);
    assert.ok(states.length > 1, `expected several windows, got ${states.length}`);
    // Whole lines, in order, nothing lost.
    assert.equal(states.join("\n"), lines.join("\n"));
    for (const s of states) for (const line of s.split("\n")) assert.ok(lines.includes(line), `split line: ${line}`);
    assert.equal(r.verdict, "entailment");
  });

  it("names the integration entry it used, and leaves it out with no entry", async function () {
    const withEntry = await semanticMatch({ statement: STATEMENT, streams: streams("hello"), config: baseConfig() }, { makeProvider: mockFactory(() => "entailment"), log: silent });
    assert.equal(withEntry.integration, "s");
    const without = await semanticMatch({ statement: STATEMENT, streams: streams("hello"), config: {} }, { makeProvider: mockFactory(() => "entailment"), log: silent });
    assert.equal("integration" in without, false);
  });

  it("reports the server model name for empty output", async function () {
    const r = await semanticMatch(
      { statement: STATEMENT, streams: streams(""), config: { integrations: { inference: [{ name: "srv", provider: "decision", baseUrl: "http://srv:1" }] } } },
      { log: silent }
    );
    assert.equal(r.model, "nemotron-3.5-decision:8b-gguf-nvfp4");
    assert.equal(r.integration, "srv");
  });

  it("masks registered secrets before the provider sees the output", async function () {
    const { registerEnvValue, resetMasking } = await import("../dist/core/masking.js");
    registerEnvValue("API_TOKEN", "sk-live-9f8e7d6c5b4a");
    try {
      const factory = mockFactory(() => "entailment");
      await semanticMatch({ statement: STATEMENT, streams: streams("token sk-live-9f8e7d6c5b4a here", "err sk-live-9f8e7d6c5b4a"), config: baseConfig() }, { makeProvider: factory, log: silent });
      const states = factory.made[0].provider.decideRequests.map((q) => q.state);
      assert.equal(states.length, 2);
      for (const state of states) {
        assert.ok(!state.includes("sk-live-9f8e7d6c5b4a"), state);
        assert.ok(state.includes("***API_TOKEN***"), state);
      }
    } finally {
      resetMasking();
    }
  });

  // A variable substituted into the statement is masked the same way, so both
  // sides carry the same placeholder and the raw value never leaves.
  it("masks a substituted variable in the statement too", async function () {
    const { registerEnvValue, resetMasking } = await import("../dist/core/masking.js");
    registerEnvValue("USER_NAME", "Wrenfield");
    try {
      const factory = mockFactory(() => "entailment");
      await semanticMatch({ statement: "Greets Wrenfield.", streams: streams("Hello, Wrenfield"), config: baseConfig() }, { makeProvider: factory, log: silent });
      const [req] = factory.made[0].provider.decideRequests;
      assert.equal(req.questions.match.instructions, "Greets ***USER_NAME***.");
      assert.equal(req.state, "Hello, ***USER_NAME***");
    } finally {
      resetMasking();
    }
  });

  it("hard-splits a line longer than the window budget, so no window exceeds it", async function () {
    const limit = 300;
    const long = "x".repeat(2000);
    const factory = mockFactory(() => "neutral", { stateLimit: limit });
    await semanticMatch({ statement: STATEMENT, streams: streams(`short\n${long}\nend`), config: baseConfig() }, { makeProvider: factory, log: silent });
    const states = factory.made[0].provider.decideRequests.map((q) => q.state);
    for (const s of states) assert.ok(s.length + STATEMENT.length < limit, `window of ${s.length} characters`);
    assert.equal(states.join("").replace(/\n/g, ""), `short${long}end`, "nothing lost");
  });
});

describe("semanticMatch: the Node host's capability (ADR 01312)", function () {
  it("the Node host judges through the engine", async function () {
    const { nodeHost } = await import("../dist/core/nodeHost.js");
    assert.equal(typeof nodeHost.semanticMatch, "function");
    // Empty output decides without loading the library.
    const r = await nodeHost.semanticMatch({ statement: STATEMENT, streams: streams(""), config: server() });
    assert.equal(r.verdict, "neutral");
  });
});

describe("semanticMatch: a host without the capability (ADR 01312)", function () {
  it("records the check SKIPPED, and the step passes on its exit code", async function () {
    this.timeout(60000);
    const { getHost, setHost } = await import("../dist/core/portable/host.js");
    const { runShell } = await import("../dist/core/tests/runShell.js");
    const previous = getHost();
    setHost({ ...previous, semanticMatch: undefined });
    try {
      const result = await runShell({ config: {}, step: { runShell: { command: "echo hello", stdio: { semanticMatch: STATEMENT } } } });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.description, "Returned exit code 0. Skipped: couldn't run the decision model, because this host can't run one.");
      assert.deepEqual(result.outputs.semanticMatch, { skipped: "this host can't run one" });
      assert.deepEqual(
        result.assertions.map((a) => a.result),
        ["PASS", "SKIPPED"]
      );
    } finally {
      setHost(previous);
    }
  });

  it("a host that throws fails the step, naming no raw error", async function () {
    this.timeout(60000);
    const { getHost, setHost } = await import("../dist/core/portable/host.js");
    const { runShell } = await import("../dist/core/tests/runShell.js");
    const previous = getHost();
    setHost({ ...previous, semanticMatch: async () => { throw new TypeError("x is not a function"); } });
    try {
      const result = await runShell({ config: { logLevel: "silent" }, step: { runShell: { command: "echo hello", stdio: { semanticMatch: STATEMENT } } } });
      assert.equal(result.status, "FAIL");
      assert.equal(result.description, "Returned exit code 0. Couldn't match `semanticMatch`: an unexpected error stopped the check.");
      assert.deepEqual(
        result.assertions.map((a) => a.result),
        ["PASS", "FAIL"]
      );
    } finally {
      setHost(previous);
    }
  });
});

describe("semanticMatch: errors (ADR 01312)", function () {
  let cacheDir;
  before(function () {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-skip-"));
  });
  after(function () {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });
  const inProcess = () => ({ cacheDir });
  const run = (config, deps) => semanticMatch({ statement: STATEMENT, streams: streams("hello"), config }, { log: silent, ...deps });

  // [title, config, error, expected outcome]
  const cases = [
    // Skips: this machine can't run a model.
    ["a server that refuses the connection", server, libraryError("No decision server answered at http://localhost:9 (ECONNREFUSED). Start one."), { skipped: "the decision server at `http://localhost:9/` didn't answer" }],
    ["a server whose name doesn't resolve", server, libraryError("No decision server answered at http://localhost:9 (ENOTFOUND). Start one."), { skipped: "the decision server at `http://localhost:9/` didn't answer" }],
    ["a server that times out", server, libraryError("The decision server at http://localhost:9 timed out after 120000ms."), { skipped: "the decision server at `http://localhost:9/` didn't answer" }],
    ["node-llama-cpp that can't be installed", inProcess, libraryError("Installing node-llama-cpp into /x failed (exit 1)."), { skipped: "`node-llama-cpp` couldn't be installed" }],
    ["node-llama-cpp that npm can't run for", inProcess, libraryError("Could not run npm to install node-llama-cpp (ENOENT)."), { skipped: "`node-llama-cpp` couldn't be installed" }],
    ["node-llama-cpp refused by INFERENCE_NO_AUTO_INSTALL", inProcess, libraryError("The decision provider needs node-llama-cpp, and INFERENCE_NO_AUTO_INSTALL is set."), { skipped: "`node-llama-cpp` couldn't be installed" }],
    ["weights that can't be downloaded (DNS)", inProcess, Object.assign(new Error("getaddrinfo ENOTFOUND huggingface.co"), { code: "ENOTFOUND" }), { skipped: "the model couldn't be downloaded" }],
    ["weights that can't be downloaded (fetch)", inProcess, new TypeError("fetch failed"), { skipped: "the model couldn't be downloaded" }],
    // Fails: the author's to fix.
    ["a server that rejects the request", server, libraryError("The decision server at http://localhost:9 rejected the request as invalid (HTTP 400)"), { failed: "the decision server at `http://localhost:9/` rejected the request as invalid" }],
    ["a server that refuses the key", server, libraryError("The decision server at http://localhost:9 refused the request (HTTP 401)."), { failed: "the decision server at `http://localhost:9/` refused the request; it needs a key" }],
    ["a server without the model", server, libraryError('The decision server at http://localhost:9 has no /v1/systemone endpoint, or does not serve model "m" (HTTP 404).'), { failed: "the decision server at `http://localhost:9/` doesn't serve the model, or isn't a decision server" }],
    ["a server that errors", server, libraryError("The decision server at http://localhost:9 failed with HTTP 503"), { failed: "the decision server at `http://localhost:9/` failed" }],
    // An HTTP error carries the server's own text, which mustn't read as a skip cause.
    ["a server error whose text names a timeout", server, libraryError("The decision server at http://localhost:9 failed with HTTP 500: upstream timed out after 120000ms"), { failed: "the decision server at `http://localhost:9/` failed" }],
    ["a 404 whose text names node-llama-cpp", server, libraryError('The decision server at http://localhost:9 has no /v1/systemone endpoint, or does not serve model "node-llama-cpp" (HTTP 404).'), { failed: "the decision server at `http://localhost:9/` doesn't serve the model, or isn't a decision server" }],
    ["a server model that isn't a decision model", server, libraryError("The decision server at http://localhost:9 is serving a model that is not a decision model (HTTP 501)"), { failed: "the model isn't a decision model" }],
    ["an in-process model that isn't a decision model", inProcess, new Error("This model is not a decision model, so the decision provider will not ask it."), { failed: "the model isn't a decision model" }],
    ["a server model name without baseUrl", inProcess, libraryError('The decision provider runs in process when it has no baseUrl, and "m" is not a local model.'), { failed: "the model isn't a local model; set `baseUrl` to call a decision server" }],
    ["an unreadable response", server, libraryError("The decision server at http://localhost:9 returned a response this library cannot read: the body is not JSON."), { failed: "the decision server at `http://localhost:9/` returned a response Doc Detective can't read" }],
    ["any other library error", inProcess, libraryError("llama.cpp crashed the local-model worker on every backend."), { failed: "the decision model couldn't answer" }],
  ];
  for (const [title, config, error, expected] of cases) {
    it(`${title}: ${expected.skipped ? "SKIPPED" : "FAIL"}`, async function () {
      const want = config === server ? { ...expected, integration: "s" } : expected;
      assert.deepEqual(await run(config(), { makeProvider: throwing(error) }), want);
    });
  }

  it("a factory that throws a library error maps the same way", async function () {
    const r = await run(inProcess(), {
      makeProvider: () => {
        throw libraryError('The decision provider runs in process when it has no baseUrl, and "m" is not a local model.');
      },
    });
    assert.deepEqual(r, { failed: "the model isn't a local model; set `baseUrl` to call a decision server" });
  });

  it("a library that can't be installed skips the check", async function () {
    for (const config of [server(), inProcess()]) {
      const r = await semanticMatch(
        { statement: STATEMENT, streams: streams("hello"), config },
        { log: silent, loadLibrary: async () => { throw new Error("npm ERR! network request to https://registry.npmjs.org failed"); } }
      );
      const want = { skipped: "`@hawkeyexl/inference` couldn't be installed" };
      assert.deepEqual(r, config.integrations ? { ...want, integration: "s" } : want);
    }
  });

  // Every config loads the library, a server's too, so the cause doesn't say "in process".
  it("says why a library can't serve, for a server or in process", function () {
    assert.equal(decisionUnavailable({ makeProvider: () => {}, DEFAULT_DECISION_MODEL: "m" }), undefined);
    assert.equal(
      decisionUnavailable({ makeProvider: () => {} }),
      "the `@hawkeyexl/inference` that loaded can't run a decision model; it needs version 0.8.0 or later."
    );
  });

  // The install worked, but the copy that loaded can't serve: the cause is
  // named, and the check fails instead of skipping as if offline.
  it("a library that loaded but can't serve fails the check, naming why", async function () {
    const { InferenceUnusableError } = await import("../dist/core/inferenceLibrary.js");
    const lines = [];
    const log = (_config, level, message) => lines.push([level, message]);
    const r = await semanticMatch(
      { statement: STATEMENT, streams: streams("hello"), config: server() },
      { log, loadLibrary: async () => { throw new InferenceUnusableError("Couldn't load it: it's too old.", "it's too old.", { cause: new Error("missing chunk") }); } }
    );
    assert.deepEqual(r, { failed: "it's too old", integration: "s" });
    // The import error behind it goes to the debug log, never the result.
    assert.ok(lines.some(([level, message]) => level === "debug" && message.includes("missing chunk")), JSON.stringify(lines));
  });

  // A bug, not a model or config problem: it fails instead of skipping, names
  // the entry like every other shape, and leaves the stack in the debug log.
  it("an error that isn't the library's is a bug: it fails, naming the entry", async function () {
    const lines = [];
    const log = (_config, level, message) => lines.push([level, message]);
    const r = await semanticMatch(
      { statement: STATEMENT, streams: streams("hello"), config: server() },
      { log, makeProvider: throwing(new TypeError("Cannot read properties of undefined (reading 'match')")) }
    );
    assert.deepEqual(r, { failed: "an unexpected error stopped the check", integration: "s" });
    assert.ok(lines.some(([level, message]) => level === "debug" && message.includes("TypeError")), JSON.stringify(lines));
  });

  it("logs the loading line once per run, in process only", async function () {
    const lines = [];
    const log = (_config, level, message) => lines.push([level, message]);
    const config = { cacheDir };
    const factory = mockFactory(() => "entailment");
    await semanticMatch({ statement: STATEMENT, streams: streams("hello"), config }, { makeProvider: factory, log });
    await semanticMatch({ statement: STATEMENT, streams: streams("hello"), config }, { makeProvider: factory, log });
    await semanticMatch({ statement: STATEMENT, streams: streams("hello"), config: server() }, { makeProvider: factory, log });
    await semanticMatch({ statement: STATEMENT, streams: streams("hello"), config: { cacheDir, integrations: { inference: [{ name: "local", provider: "decision" }] } } }, { makeProvider: factory, log });
    assert.deepEqual(lines, [
      [
        "info",
        `Loading the decision model \`nemotron-3.5-decision-8b\`. The first run downloads it into \`${path.join(cacheDir, "inference", "models")}\`.`,
      ],
      [
        "info",
        `Loading the decision model \`nemotron-3.5-decision-8b\` for \`integrations.inference\` entry \`local\`. The first run downloads it into \`${path.join(cacheDir, "inference", "models")}\`.`,
      ],
    ]);
  });
});
