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
    const d = deps(fakeRunner([EVENTS]), { replay: async (file) => ((replayed = file), 3) });
    const output = path.join(dir, "o.json");
    assert.equal(await runRecording({ url: "http://a/", output, replay: true }, d), 3);
    assert.equal(replayed, output);
  });
});
