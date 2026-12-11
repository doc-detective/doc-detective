// `doc-detective inspect` wiring, with a fake engine (ADR 01271).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";

let runInspect, buildInspectCommand;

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

describe("inspect command", function () {
  let dir;
  before(async function () {
    ({ runInspect } = await import("../dist/recorder/inspect/run.js"));
    ({ buildInspectCommand } = await import("../dist/recorder/inspect/command.js"));
  });
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-inspect-command-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("takes global flags written before `inspect`", async function () {
    const { buildProgram } = await import("../dist/cliProgram.js");
    const { inspectArgv } = await import("../dist/recorder/inspect/command.js");
    const program = buildProgram({ runTests: () => {} });
    let argv;
    program.commands.find((c) => c.name() === "inspect").action((url, _o, c) => (argv = inspectArgv(url, c)));
    await program.parseAsync(["node", "x", "--json", "--quiet", "inspect", "http://a/", "--stdio"]);
    assert.equal(argv.url, "http://a/");
    assert.equal(argv.json, true);
    assert.equal(argv.quiet, true);
    assert.equal(argv.stdio, true);
    assert.equal(argv.output, "inspection.spec.json");
  });

  const deps = (engine, extra = {}) => {
    const state = { out: "", err: "", engineOptions: null, windows: [] };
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
      startEditor: async (options) => {
        state.editorOptions = options;
        return {
          url: "http://127.0.0.1:1/?token=t",
          saved: extra.saved ?? new Promise(() => {}),
          close: async () => (state.editorClosed = true),
        };
      },
      openWindow: async (url) => {
        state.windows.push(url);
        return async () => (state.windowClosed = true);
      },
      waitForEnter: extra.waitForEnter ?? (() => new Promise(() => {})),
      log: (m) => (state.out += m + "\n"),
      diag: (m) => (state.err += m + "\n"),
    };
  };

  it("declares `inspect [url]` with --app, --output, --stdio, and the global flags", function () {
    const cmd = buildInspectCommand();
    assert.equal(cmd.name(), "inspect");
    assert.deepEqual(cmd.registeredArguments.map((a) => [a.name(), a.required]), [["url", false]]);
    const longs = cmd.options.map((o) => o.long);
    for (const flag of ["--app", "--output", "--stdio", "--quiet", "--json", "--no-input"]) assert.ok(longs.includes(flag), flag);
    assert.equal(cmd.options.find((o) => o.long === "--output").defaultValue, "inspection.spec.json");
  });

  it("declares --device and --platform with the record command's choices (ADR 01272)", function () {
    const cmd = buildInspectCommand();
    assert.ok(cmd.options.find((o) => o.long === "--device"));
    assert.deepEqual(cmd.options.find((o) => o.long === "--platform").argChoices, ["android", "ios"]);
  });

  for (const flags of [{ device: "Pixel_8" }, { platform: "android" }])
    it(`refuses ${Object.keys(flags)[0]} without --app, and exits 2`, async function () {
      const engine = fakeEngine();
      const d = deps(engine);
      assert.equal(await runInspect({ stdio: true, output: path.join(dir, "o.json"), ...flags }, d), 2);
      assert.equal(d.state.err, "Couldn't start inspecting: `--device` and `--platform` need `--app`.\n");
      assert.equal(d.state.engineOptions, null);
    });

  it("starts --app on the --platform device", async function () {
    const engine = fakeEngine();
    const stdin = new PassThrough();
    stdin.end();
    const d = deps(engine, { stdin });
    await runInspect({ app: "com.example.notes", platform: "android", device: "Pixel_8", stdio: true, output: path.join(dir, "o.json") }, d);
    assert.deepEqual(engine.calls.started.map(({ timeout, ...s }) => s), [
      { app: "com.example.notes", device: { platform: "android", name: "Pixel_8" } },
    ]);
  });

  it("needs a URL or --app without --stdio, and exits 2", async function () {
    const d = deps(fakeEngine());
    assert.equal(await runInspect({ output: path.join(dir, "a.json") }, d), 2);
    assert.equal(d.state.err, "Couldn't start inspecting: give a URL or `--app`, or use `--stdio`.\n");
    assert.equal(d.state.engineOptions, null);
  });

  it("refuses an --output that exists, and exits 2", async function () {
    const output = path.join(dir, "taken.json");
    fs.writeFileSync(output, "{}");
    const d = deps(fakeEngine());
    assert.equal(await runInspect({ url: "http://a/", output, stdio: true }, d), 2);
    assert.equal(
      d.state.err,
      `Couldn't save the inspection: \`${output}\` already exists. Choose another file with \`--output\`.\n`
    );
  });

  it("with --stdio, runs headless and speaks the protocol on stdout until close", async function () {
    const engine = fakeEngine();
    const stdin = new PassThrough();
    const d = deps(engine, { stdin });
    const output = path.join(dir, "out.json");
    const done = runInspect({ url: "http://a/", app: "calc.exe", output, stdio: true }, d);
    stdin.end('{"id":1,"op":"save"}\n{"id":2,"op":"close"}\n');
    assert.equal(await done, 0);
    assert.equal(d.state.engineOptions.headless, true);
    assert.deepEqual(engine.calls.opened, ["http://a/"]);
    assert.deepEqual(engine.calls.started, [{ app: "calc.exe", timeout: 60000 }]);
    assert.equal(engine.calls.closed, 1);
    assert.deepEqual(d.state.stdio.trim().split("\n").map((l) => JSON.parse(l)), [
      { event: "ready" },
      { id: 1, ok: true, result: { output, steps: 2, variables: [] } },
      { id: 2, ok: true, result: {} },
    ]);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [
      { goTo: "http://a/" },
      { startSurface: { app: "calc.exe" } },
    ]);
    assert.equal(d.state.out, "");
  });

  it("with --stdio, sends stray stdout writes (a just-in-time install's progress) to stderr", async function () {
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
    const done = runInspect({ app: "calc.exe", output: path.join(dir, "out.json"), stdio: true }, d);
    stdin.end('{"id":1,"op":"close"}\n');
    assert.equal(await done, 0);
    for (const line of d.state.stdio.trim().split("\n")) assert.doesNotThrow(() => JSON.parse(line), line);
    assert.equal(errText, "Installing dependencies…\nInstalling dependencies…\n");
    assert.equal(d.stdout.write, writeBefore);
  });

  it("without --stdio, an `--output` that appears during the session isn't overwritten, and exits 2", async function () {
    const output = path.join(dir, "late.json");
    const d = deps(fakeEngine(), { waitForEnter: () => Promise.resolve() });
    const create = d.createEngine;
    d.createEngine = async (options) => {
      fs.writeFileSync(output, "theirs");
      return create(options);
    };
    assert.equal(await runInspect({ url: "http://a/", output, quiet: true }, d), 2);
    assert.equal(fs.readFileSync(output, "utf8"), "theirs");
    assert.equal(
      d.state.err.trim(),
      `Couldn't save the inspection: \`${output}\` already exists. Choose another file with \`--output\`.`
    );
  });

  it("with --stdio and nothing to open, waits for a `start`", async function () {
    const engine = fakeEngine();
    const stdin = new PassThrough();
    const d = deps(engine, { stdin });
    const done = runInspect({ output: path.join(dir, "out.json"), stdio: true }, d);
    stdin.end();
    assert.equal(await done, 0);
    assert.deepEqual(engine.calls.opened, []);
  });

  it("without --stdio, a surface that can't start fails with its message and exits 1", async function () {
    const engine = fakeEngine({ failApp: true });
    const d = deps(engine);
    assert.equal(await runInspect({ app: "calc.exe", output: path.join(dir, "out.json") }, d), 1);
    assert.equal(d.state.err, "Couldn't start the app: it isn't installed.\n");
    assert.equal(engine.calls.closed, 1);
  });

  it("opens headed surfaces and the Recorder window, and saves what the window saves", async function () {
    const engine = fakeEngine();
    const spec = { tests: [{ steps: [{ goTo: "http://a/" }, { find: { elementText: "Hi" } }] }] };
    const d = deps(engine, { saved: Promise.resolve(spec) });
    const output = path.join(dir, "out.json");
    assert.equal(await runInspect({ url: "http://a/", output }, d), 0);
    assert.equal(d.state.engineOptions.headless, false);
    assert.equal(d.state.editorOptions.output, output);
    assert.equal(typeof d.state.editorOptions.inspect.handle, "function");
    assert.deepEqual(d.state.windows, ["http://127.0.0.1:1/?token=t"]);
    assert.equal(d.state.err, "Inspecting. Pick elements and add steps in the Recorder window, then save there.\n");
    assert.equal(d.state.out, `Saved 2 steps to \`${output}\`. Run them with \`npx doc-detective run ${output}\`.\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")), spec);
    assert.ok(d.state.editorClosed && d.state.windowClosed);
    assert.equal(engine.calls.closed, 1);
  });

  it("stops waiting for Enter once the window saves", async function () {
    let signal;
    const d = deps(fakeEngine(), {
      saved: Promise.resolve({ tests: [{ steps: [{ goTo: "http://a/" }] }] }),
      waitForEnter: (s) => {
        signal = s;
        return new Promise(() => {});
      },
    });
    assert.equal(await runInspect({ url: "http://a/", output: path.join(dir, "out.json") }, d), 0);
    assert.equal(signal?.aborted, true);
  });

  it("saves the steps so far when Enter is pressed, quietly with --quiet", async function () {
    const engine = fakeEngine();
    const d = deps(engine, { waitForEnter: () => Promise.resolve() });
    const output = path.join(dir, "out.json");
    assert.equal(await runInspect({ url: "http://a/", output, quiet: true }, d), 0);
    assert.equal(d.state.err, "");
    assert.equal(d.state.out, `Saved 1 step to \`${output}\`. Run them with \`npx doc-detective run ${output}\`.\n`);
  });

  it("prints the save as JSON with --json", async function () {
    const d = deps(fakeEngine(), { waitForEnter: () => Promise.resolve() });
    const output = path.join(dir, "out.json");
    assert.equal(await runInspect({ url: "http://a/", output, json: true }, d), 0);
    assert.deepEqual(JSON.parse(d.state.out), { output, steps: 1, variables: [] });
  });

  it("names the password variables the saved test types, even with --quiet (ADR 01272)", async function () {
    const spec = { tests: [{ steps: [{ goTo: "http://a/" }, { type: { keys: "$PASSWORD", elementId: "pw" } }] }] };
    const d = deps(fakeEngine(), { saved: Promise.resolve(spec) });
    const output = path.join(dir, "out.json");
    assert.equal(await runInspect({ url: "http://a/", output, quiet: true, json: true }, d), 0);
    assert.deepEqual(JSON.parse(d.state.out), { output, steps: 2, variables: ["PASSWORD"] });
    assert.equal(
      d.state.err,
      "Set `PASSWORD` before you run the test. The recording kept no password, so its step types that variable. Set it in your shell or in the project's `.env` file.\n"
    );
  });
});
