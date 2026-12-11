// `doc-detective record <url>` wiring, with a fake browser (ADR 01269).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let runRecording, buildRecordCommand;

// A runner whose page "records" one click, then reports the given events.
function fakeRunner(batches) {
  const calls = { url: [] };
  return {
    calls,
    url: async (u) => calls.url.push(u),
    execute: async (script) => {
      if (script.startsWith("return window.__ddRecorder ?")) return batches.length ? batches.shift() : [];
      return [];
    },
    getWindowHandles: async () => ["w"],
  };
}

describe("record command", function () {
  let dir;
  before(async function () {
    ({ runRecording } = await import("../dist/recorder/record.js"));
    ({ buildRecordCommand } = await import("../dist/recorder/command.js"));
  });
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-record-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const deps = (runner, extra = {}) => {
    const state = { cleaned: false, opts: null };
    return {
      state,
      getRunner: async (opts) => {
        state.opts = opts;
        return { runner, cleanup: async () => (state.cleaned = true) };
      },
      waitForStop: () => new Promise((r) => setTimeout(r, 50)),
      interactive: false,
      log: (m) => (state.out = (state.out || "") + m + "\n"),
      diag: (m) => (state.err = (state.err || "") + m + "\n"),
      pollMs: 5,
      ...extra,
    };
  };

  const EVENTS = [
    { type: "navigate", url: "http://a/" },
    { type: "click", locator: { elementText: "Go" } },
  ];

  it("declares `record <url>` with output, yes, and replay options", function () {
    const cmd = buildRecordCommand();
    assert.equal(cmd.name(), "record");
    assert.deepEqual(cmd.registeredArguments.map((a) => a.name()), ["url"]);
    const longs = cmd.options.map((o) => o.long);
    for (const flag of ["--output", "--replay", "--yes"]) assert.ok(longs.includes(flag), flag);
    // Like every other command, it takes the global flags.
    for (const flag of ["--quiet", "--json", "--no-input"]) assert.ok(longs.includes(flag), flag);
    assert.equal(cmd.options.find((o) => o.long === "--output").defaultValue, "recording.spec.json");
  });

  it("opens headed Chrome at the URL, records until stopped, writes the spec, and cleans up", async function () {
    const runner = fakeRunner([EVENTS]);
    const d = deps(runner);
    const output = path.join(dir, "out.spec.json");
    const code = await runRecording({ url: "http://a/", output }, d);
    assert.equal(code, 0);
    assert.equal(d.state.opts.headless, false);
    assert.deepEqual(runner.calls.url, ["http://a/"]);
    assert.equal(d.state.cleaned, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [
      { goTo: "http://a/" },
      { click: { elementText: "Go" } },
    ]);
    assert.match(d.state.err, /^Recording\. Click and type in Chrome/);
    assert.equal(
      d.state.out,
      `Saved 2 steps to \`${output}\`. Run them with \`npx doc-detective run ${output}\`.\n`
    );
  });

  it("prints one JSON document with --json", async function () {
    const d = deps(fakeRunner([EVENTS]));
    const output = path.join(dir, "out.spec.json");
    await runRecording({ url: "http://a/", output, json: true }, d);
    assert.deepEqual(JSON.parse(d.state.out), { output, steps: 2 });
  });

  it("lets an interactive user deselect steps before saving", async function () {
    const d = deps(fakeRunner([EVENTS]), {
      interactive: true,
      select: async (steps) => steps.filter((s) => !s.click),
    });
    const output = path.join(dir, "out.spec.json");
    await runRecording({ url: "http://a/", output }, d);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [{ goTo: "http://a/" }]);
  });

  it("skips the checklist with --yes", async function () {
    const d = deps(fakeRunner([EVENTS]), {
      interactive: true,
      select: async () => assert.fail("select must not run with --yes"),
    });
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json"), yes: true }, d);
  });

  it("refuses to overwrite an existing file, before opening the browser", async function () {
    const output = path.join(dir, "exists.json");
    fs.writeFileSync(output, "keep");
    const d = deps(fakeRunner([EVENTS]));
    const code = await runRecording({ url: "http://a/", output }, d);
    assert.equal(code, 2);
    assert.equal(d.state.opts, null);
    assert.equal(fs.readFileSync(output, "utf8"), "keep");
    assert.equal(
      d.state.err,
      `Couldn't save the recording: \`${output}\` already exists. Choose another file with \`--output\`.\n`
    );
  });

  it("stops when the browser window is closed", async function () {
    const runner = fakeRunner([EVENTS]);
    runner.execute = async () => {
      throw new Error("no such window");
    };
    runner.getWindowHandles = async () => {
      throw new Error("invalid session id");
    };
    const d = deps(runner, { waitForStop: () => new Promise(() => {}) });
    const code = await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
    assert.equal(code, 1, "nothing recorded, so nothing saved");
    assert.equal(d.state.cleaned, true);
    assert.match(d.state.err, /Couldn't save the recording: no steps were recorded\.\n$/);
  });

  it("is registered on the CLI", async function () {
    const { execFileSync } = await import("node:child_process");
    const out = execFileSync(process.execPath, ["bin/doc-detective.js", "record", "--help"], { encoding: "utf8" });
    assert.match(out, /doc-detective record \[options\] <url>/);
    assert.match(out, /--replay/);
  });

  it("replays the saved spec with --replay and returns its exit code", async function () {
    let replayed;
    const d = deps(fakeRunner([EVENTS]), { replay: async (file, opts) => ((replayed = [file, opts]), 3) });
    const output = path.join(dir, "o.json");
    assert.equal(await runRecording({ url: "http://a/", output, replay: true }, d), 3);
    assert.deepEqual(replayed, [output, { json: false }]);
  });

  it("keeps the replay's output off stdout with --json", async function () {
    let opts;
    const d = deps(fakeRunner([EVENTS]), { replay: async (_file, o) => ((opts = o), 0) });
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json"), replay: true, json: true }, d);
    assert.deepEqual(opts, { json: true });
  });

  it("takes global flags written before `record`", async function () {
    const { buildProgram } = await import("../dist/cliProgram.js");
    const { recordArgv } = await import("../dist/recorder/command.js");
    const program = buildProgram({ runTests: () => {} });
    let argv;
    program.commands.find((c) => c.name() === "record").action((url, _o, c) => (argv = recordArgv(url, c)));
    await program.parseAsync(["node", "x", "--json", "--quiet", "record", "http://a/", "-y"]);
    assert.equal(argv.url, "http://a/");
    assert.equal(argv.json, true);
    assert.equal(argv.quiet, true);
    assert.equal(argv.yes, true);
    assert.equal(argv.output, "recording.spec.json");
  });

  it("leaves out the Recording line with --quiet", async function () {
    const d = deps(fakeRunner([EVENTS]));
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json"), quiet: true }, d);
    assert.equal(d.state.err, undefined);
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    it(`stops recording on ${signal}, so cleanup runs`, async function () {
      const { waitForStop } = await import("../dist/recorder/record.js");
      const count = () => process.listenerCount("SIGINT") + process.listenerCount("SIGTERM");
      const before = count();
      const stopped = waitForStop(new AbortController().signal);
      process.emit(signal);
      await stopped;
      assert.equal(count(), before);
    });
  }

  it("won't overwrite a file created while recording", async function () {
    const output = path.join(dir, "late.json");
    const d = deps(fakeRunner([EVENTS]), {
      waitForStop: () => new Promise((r) => setTimeout(() => (fs.writeFileSync(output, "keep"), r()), 50)),
    });
    const code = await runRecording({ url: "http://a/", output }, d);
    assert.equal(code, 2);
    assert.equal(fs.readFileSync(output, "utf8"), "keep");
    assert.match(
      d.state.err,
      new RegExp(`Couldn't save the recording: \`${output.replace(/[\\.]/g, "\\$&")}\` already exists\\. Choose another file with \`--output\`\\.\\n$`)
    );
  });

  it("installs the capture in every new document before opening the URL", async function () {
    const runner = fakeRunner([EVENTS]);
    const order = [];
    runner.scriptAddPreloadScript = async ({ functionDeclaration }) => order.push(["preload", functionDeclaration]);
    const url = runner.url;
    runner.url = async (u) => (order.push(["url"]), url(u));
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, deps(runner));
    assert.deepEqual(order.map((o) => o[0]), ["preload", "url"]);
    assert.match(order[0][1], /window\.top/);
    assert.match(order[0][1], /__ddRecorder/);
  });

  it("records events the page sends over the BiDi channel", async function () {
    const runner = fakeRunner([]);
    let handler;
    runner.scriptAddPreloadScript = async () => {};
    runner.sessionSubscribe = async () => {};
    runner.on = (_name, fn) => (handler = fn);
    const send = (event) => handler({ channel: "doc-detective-recorder", data: { type: "string", value: JSON.stringify(event) } });
    const output = path.join(dir, "o.json");
    const d = deps(runner, {
      waitForStop: () =>
        new Promise((r) => {
          send(EVENTS[0]);
          send(EVENTS[1]);
          setTimeout(r, 30);
        }),
    });
    assert.equal(await runRecording({ url: "http://a/", output }, d), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [
      { goTo: "http://a/" },
      { click: { elementText: "Go" } },
    ]);
  });

  it("retries the last collection, then saves and says steps may be missing", async function () {
    const runner = fakeRunner([EVENTS]);
    let stopped = false;
    let tries = 0;
    const execute = runner.execute;
    runner.execute = async (script) => {
      if (stopped) {
        tries++;
        throw new Error("page is navigating");
      }
      return execute(script);
    };
    const output = path.join(dir, "o.json");
    const d = deps(runner, { waitForStop: () => new Promise((r) => setTimeout(() => ((stopped = true), r()), 50)) });
    assert.equal(await runRecording({ url: "http://a/", output, quiet: true }, d), 0);
    assert.ok(tries > 1, `tries: ${tries}`);
    assert.equal(
      d.state.err,
      "Couldn't collect the last steps: the page didn't answer. The saved test may be missing them.\n"
    );
    assert.ok(fs.existsSync(output));
  });

  // A runner whose page sends events over the channel; `send` delivers one.
  function channelRunner() {
    const runner = fakeRunner([]);
    let handler;
    runner.scriptAddPreloadScript = async () => {};
    runner.sessionSubscribe = async () => {};
    runner.on = (_name, fn) => (handler = fn);
    runner.send = (event) =>
      handler({ channel: "doc-detective-recorder", data: { type: "string", value: JSON.stringify(event) } });
    return runner;
  }

  it("keeps sent events when the page's drain fails, with no warning after a later success", async function () {
    const runner = channelRunner();
    let stopped = false;
    let failures = 0;
    const execute = runner.execute;
    // The first drain after Stop fails; the retry succeeds.
    runner.execute = async (script) => {
      if (stopped && failures++ === 0) throw new Error("page is navigating");
      return execute(script);
    };
    const output = path.join(dir, "o.json");
    const d = deps(runner, {
      waitForStop: () =>
        new Promise((r) =>
          setTimeout(() => {
            runner.send(EVENTS[0]);
            runner.send(EVENTS[1]);
            stopped = true;
            r();
          }, 30)
        ),
    });
    assert.equal(await runRecording({ url: "http://a/", output, quiet: true }, d), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [
      { goTo: "http://a/" },
      { click: { elementText: "Go" } },
    ]);
    assert.equal(d.state.err, undefined);
  });

  const NO_CHANNEL =
    "Couldn't open the event channel to Chrome, so a form that submits to another site may lose its last click.";

  it("warns once when the event channel can't be opened", async function () {
    const d = deps(fakeRunner([EVENTS]));
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
    assert.equal(d.state.err.split(NO_CHANNEL).length - 1, 1, d.state.err);
  });

  it("doesn't warn about the channel when it opens", async function () {
    const runner = channelRunner();
    runner.url = async () => runner.send(EVENTS[0]);
    const d = deps(runner);
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json") }, d);
    assert.ok(!d.state.err.includes(NO_CHANNEL), d.state.err);
  });

  it("checks the locators of events that arrive during the last collection", async function () {
    const runner = channelRunner();
    let stopped = false;
    const taken = [];
    runner.execute = async (script, arg) => {
      if (typeof script === "function") return taken.push(arg), null; // take(ref)
      // An event arrives while the last drain runs.
      if (stopped && script.startsWith("return window.__ddRecorder ?"))
        runner.send({ type: "click", locator: { elementText: "Late" }, ref: "p:9", candidates: [{ elementText: "Late" }] });
      return [];
    };
    runner.url = async () => runner.send(EVENTS[0]);
    const d = deps(runner, { waitForStop: () => new Promise((r) => setTimeout(() => ((stopped = true), r()), 30)) });
    await runRecording({ url: "http://a/", output: path.join(dir, "o.json"), quiet: true }, d);
    assert.deepEqual(taken, ["p:9"]);
  });

  it("keeps an event that arrives while the last events' locators are checked", async function () {
    const runner = channelRunner();
    let stopped = false;
    runner.execute = async (script, arg) => {
      if (typeof script === "function") {
        // take(ref) for the late event: another event arrives meanwhile.
        if (arg === "p:9") runner.send({ type: "click", locator: { elementText: "Later" } });
        return null;
      }
      if (stopped && script.startsWith("return window.__ddRecorder ?"))
        runner.send({ type: "click", locator: { elementText: "Late" }, ref: "p:9", candidates: [{ elementText: "Late" }] });
      return [];
    };
    runner.url = async () => runner.send(EVENTS[0]);
    const output = path.join(dir, "o.json");
    const d = deps(runner, { waitForStop: () => new Promise((r) => setTimeout(() => ((stopped = true), r()), 30)) });
    await runRecording({ url: "http://a/", output, quiet: true }, d);
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps.slice(-2), [
      { click: { elementText: "Late" } },
      { click: { elementText: "Later" } },
    ]);
  });

  it("saves events still arriving after five rounds of checks, and says they're unchecked", async function () {
    const runner = channelRunner();
    let stopped = false;
    let n = 0;
    const event = () => ({ type: "click", locator: { elementText: `E${n}` }, ref: `p:${n++}`, candidates: [] });
    runner.execute = async (script) => {
      // Every locator check sees one more event arrive.
      if (typeof script === "function") return runner.send(event()), null;
      if (stopped && script.startsWith("return window.__ddRecorder ?")) runner.send(event());
      return [];
    };
    runner.url = async () => runner.send(EVENTS[0]);
    const output = path.join(dir, "o.json");
    const d = deps(runner, { waitForStop: () => new Promise((r) => setTimeout(() => ((stopped = true), r()), 30)) });
    await runRecording({ url: "http://a/", output }, d);
    const steps = JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps;
    assert.deepEqual(steps.at(-1), { click: { elementText: `E${n - 1}` } });
    assert.match(
      d.state.err,
      /Couldn't check the locators of the last 1 step: the page kept sending events\. Check it before you run the test\.\n/
    );
  });

  it("warns that the last steps may be missing when Chrome closes", async function () {
    const runner = fakeRunner([EVENTS]);
    let closed = false;
    const execute = runner.execute;
    runner.execute = async (script) => {
      if (closed) throw new Error("no such window");
      const result = await execute(script);
      closed = true; // Chrome closes after the first poll.
      return result;
    };
    runner.getWindowHandles = async () => (closed ? [] : ["w"]);
    const output = path.join(dir, "o.json");
    const d = deps(runner, { waitForStop: () => new Promise(() => {}) });
    assert.equal(await runRecording({ url: "http://a/", output, quiet: true }, d), 0);
    assert.equal(
      d.state.err,
      "Couldn't collect the last steps: the page didn't answer. The saved test may be missing them.\n"
    );
    assert.ok(fs.existsSync(output));
  });

  it("still records where the session can't preload scripts", async function () {
    const runner = fakeRunner([EVENTS]);
    runner.scriptAddPreloadScript = async () => {
      throw new Error("unknown command");
    };
    const output = path.join(dir, "o.json");
    assert.equal(await runRecording({ url: "http://a/", output }, deps(runner)), 0);
  });
});
