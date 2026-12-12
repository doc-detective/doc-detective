// `inspect --stdio`'s runner, with a fake engine (ADR 01271, 01281). `runRecording`
// checks the flags first; test/recorder-command.test.js covers those.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";

let runInspect;

function fakeEngine({ failApp = false } = {}) {
  const calls = { opened: [], started: [], closed: 0 };
  const list = [];
  return {
    calls,
    surfaces: () => list,
    openPage: async (url) => {
      calls.opened.push(url);
      list.push({ name: "chrome", kind: "browser", platform: "browser" });
      return { status: "PASS", description: "", name: "chrome" };
    },
    start: async (surface) => {
      calls.started.push(surface);
      if (failApp) return { status: "FAIL", description: "Couldn't start the app: it isn't installed." };
      list.push({ name: "calc", kind: "app", platform: "windows" });
      return { status: "PASS", description: "", name: "calc" };
    },
    run: async () => ({ status: "PASS", description: "" }),
    close: async () => calls.closed++,
  };
}

describe("inspect --stdio runner", function () {
  let dir;
  before(async function () {
    ({ runInspect } = await import("../dist/recorder/inspect/run.js"));
  });
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-record-stdio-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const deps = (engine, extra = {}) => {
    const state = { err: "", engineOptions: null };
    const stdout = new PassThrough();
    stdout.on("data", (c) => (state.stdio = (state.stdio || "") + c));
    return {
      state,
      createEngine: async (options) => {
        state.engineOptions = options;
        return engine;
      },
      stdin: extra.stdin ?? new PassThrough(),
      stdout,
      diag: (m) => (state.err += m + "\n"),
    };
  };

  it("starts --app on the --platform device", async function () {
    const engine = fakeEngine();
    const stdin = new PassThrough();
    stdin.end();
    const d = deps(engine, { stdin });
    await runInspect({ app: "com.example.notes", platform: "android", device: "Pixel_8", output: path.join(dir, "o.json") }, d);
    assert.deepEqual(engine.calls.started.map(({ timeout, ...s }) => s), [
      { app: "com.example.notes", device: { platform: "android", name: "Pixel_8" } },
    ]);
  });

  it("refuses an --output that exists, and exits 2", async function () {
    const output = path.join(dir, "taken.json");
    fs.writeFileSync(output, "{}");
    const d = deps(fakeEngine());
    assert.equal(await runInspect({ url: "http://a/", output }, d), 2);
    assert.equal(
      d.state.err,
      `Couldn't save the recording: \`${output}\` already exists. Choose another file with \`--output\`.\n`
    );
    assert.equal(d.state.engineOptions, null);
  });

  it("runs headless and speaks the protocol on stdout until close", async function () {
    const engine = fakeEngine();
    const stdin = new PassThrough();
    const d = deps(engine, { stdin });
    const output = path.join(dir, "out.json");
    const done = runInspect({ url: "http://a/", app: "calc.exe", output }, d);
    stdin.end('{"id":1,"op":"save"}\n{"id":2,"op":"close"}\n');
    assert.equal(await done, 0);
    assert.equal(d.state.engineOptions.headless, true);
    assert.deepEqual(engine.calls.opened, ["http://a/"]);
    assert.deepEqual(engine.calls.started, [{ app: "calc.exe", timeout: 60000 }]);
    assert.equal(engine.calls.closed, 1);
    assert.deepEqual(d.state.stdio.trim().split("\n").map((l) => JSON.parse(l)), [
      { event: "ready", tests: [{ steps: 2 }], test: "Test 1" },
      { id: 1, ok: true, result: { output, steps: 2, added: 2, variables: [] } },
      { id: 2, ok: true, result: {} },
    ]);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [
      { goTo: "http://a/" },
      { startSurface: { app: "calc.exe" } },
    ]);
  });

  it("opens an --input spec over the file itself, and starts the page and app without adding their steps (ADR 01284)", async function () {
    const engine = fakeEngine();
    const stdin = new PassThrough();
    const d = deps(engine, { stdin });
    const input = path.join(dir, "cart.spec.json");
    const spec = { tests: [{ testId: "cart", steps: [{ wait: 1 }] }] };
    fs.writeFileSync(input, JSON.stringify(spec));
    const done = runInspect({ url: "http://a/", app: "calc.exe", output: input, opened: { spec, format: "json", path: input, test: 0 } }, d);
    stdin.end('{"id":1,"op":"steps"}\n');
    assert.equal(await done, 0);
    assert.deepEqual(engine.calls.opened, ["http://a/"]);
    assert.equal(engine.calls.started.length, 1);
    const [ready, steps] = d.state.stdio.trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(ready, { event: "ready", tests: [{ testId: "cart", steps: 1 }], test: "cart" });
    assert.deepEqual(steps.result.tests, spec.tests);
    assert.equal(d.state.err, "");
  });

  it("sends stray stdout writes (a just-in-time install's progress) to stderr", async function () {
    const engine = fakeEngine();
    const stdin = new PassThrough();
    const stderr = new PassThrough();
    let errText = "";
    stderr.on("data", (c) => (errText += c));
    const d = deps(engine, { stdin });
    d.stderr = stderr;
    const realStart = engine.start;
    engine.start = async (surface) => {
      d.stdout.write("Installing dependencies…\n");
      return realStart(surface);
    };
    d.createEngine = async (options) => {
      d.state.engineOptions = options;
      d.stdout.write("Installing dependencies…\n");
      return engine;
    };
    const writeBefore = d.stdout.write;
    const done = runInspect({ app: "calc.exe", output: path.join(dir, "out.json") }, d);
    stdin.end('{"id":1,"op":"close"}\n');
    assert.equal(await done, 0);
    for (const line of d.state.stdio.trim().split("\n")) assert.doesNotThrow(() => JSON.parse(line), line);
    assert.equal(errText, "Installing dependencies…\nInstalling dependencies…\n");
    assert.equal(d.stdout.write, writeBefore);
  });

  it("with nothing to open, waits for a `start`", async function () {
    const engine = fakeEngine();
    const stdin = new PassThrough();
    const d = deps(engine, { stdin });
    const done = runInspect({ output: path.join(dir, "out.json") }, d);
    stdin.end();
    assert.equal(await done, 0);
    assert.deepEqual(engine.calls.opened, []);
  });

  it("reports a surface that can't start, and keeps the session open for a `start`", async function () {
    const engine = fakeEngine({ failApp: true });
    const stdin = new PassThrough();
    const d = deps(engine, { stdin });
    const done = runInspect({ app: "calc.exe", output: path.join(dir, "out.json") }, d);
    stdin.end('{"id":1,"op":"close"}\n');
    assert.equal(await done, 0);
    assert.equal(d.state.err, "Couldn't start the app: it isn't installed.\n");
    assert.equal(JSON.parse(d.state.stdio.split("\n")[0]).event, "ready");
    assert.equal(engine.calls.closed, 1);
  });
});
