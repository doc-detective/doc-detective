// `doc-detective inspect --app` through the real CLI (ADR 01272, 01282), run by
// cli/record-app.spec.json and apps-ios/record-ios.spec.json.
//
//   node test/core-artifacts/cli/record-app.cjs <case>
//
// Writes under .tmp/rec-app/<case>/, outside test/core-artifacts/ so the saved
// spec never runs as a fixture itself. Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const root = path.resolve(__dirname, "../../..");
const bin = path.join(root, "bin", "doc-detective.js");
const name = process.argv[2];
const dir = path.join(root, ".tmp", "rec-app", name || "none");
const output = path.join(dir, "recording.spec.json");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

let failed = false;
const check = (ok, what) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
  if (!ok) failed = true;
};
const cli = (args) => {
  const run = spawnSync(process.execPath, [bin, ...args], { encoding: "utf8", timeout: 300000, cwd: dir });
  console.log(run.stdout, run.stderr);
  return run;
};
const UNSUPPORTED =
  "Couldn't start recording: recording an app works on Windows, macOS, Android emulators, and iOS simulators.";

// Starts `inspect` with these arguments and resolves once it prints its Recording line.
function startRecording(args, out = output) {
  const traceFile = path.join(dir, "trace.jsonl");
  const child = spawn(process.execPath, [bin, "inspect", ...args, "--yes", "-o", out], {
    cwd: dir,
    env: { ...process.env, DOC_DETECTIVE_RECORDER_TRACE: traceFile },
  });
  process.on("exit", () => {
    if (failed && fs.existsSync(traceFile)) console.log(`Recorder trace:\n${fs.readFileSync(traceFile, "utf8")}`);
  });
  const io = { stdout: "", stderr: "" };
  child.stdout.on("data", (c) => (io.stdout += c));
  const recording = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no Recording line in 900 s")), 900000);
    child.stderr.on("data", (c) => {
      io.stderr += c;
      if (/^Recording\./m.test(io.stderr)) clearTimeout(timer), resolve();
    });
    child.on("exit", () => reject(new Error(`inspect exited early: ${io.stderr}`)));
  });
  const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
  return { child, io, recording, exited };
}

// Runs cli/record-app-act.swift with these arguments; true when it acted.
function act(...args) {
  const run = spawnSync("xcrun", ["swift", path.join(__dirname, "record-app-act.swift"), ...args], { encoding: "utf8", timeout: 300000 });
  console.log(run.stdout, run.stderr);
  try {
    return JSON.parse(run.stdout.trim().split(/\r?\n/).pop()).ok === true;
  } catch {
    return false;
  }
}

// Stops a recording with Enter, then checks the exit code and returns the saved spec.
async function stopRecording({ child, io, exited }, out = output) {
  // The field's value settles before the recording stops.
  await new Promise((r) => setTimeout(r, 2000));
  child.stdin.write("\n");
  const code = await exited;
  console.log(io.stdout, io.stderr);
  check(code === 0, `exit code 0 (got ${code})`);
  if (!fs.existsSync(out)) return check(false, "spec saved"), null;
  const spec = JSON.parse(fs.readFileSync(out, "utf8"));
  console.log(JSON.stringify(spec, null, 2));
  return spec;
}

// `--input` with `--app` and --yes (ADR 01284): the app starts with no startSurface step added,
// the opened test runs to the end before the Recording line, and Enter saves the whole spec
// back over the file: its fields, the other test as read, and the opened test. The opened test
// starts with its own startSurface for the app, which counts as already run: running it again
// would fail with "An app surface named ... is already open", and nothing would be saved.
async function inputApp(appArgs, steps) {
  const input = path.join(dir, "app.spec.json");
  const spec = {
    specId: "opened-app",
    tests: [
      { testId: "other", description: "Kept as read", steps: [{ find: "Not run" }] },
      { testId: "app", steps },
    ],
  };
  fs.writeFileSync(input, JSON.stringify(spec, null, 2));
  const session = startRecording(["--input", input, "--test", "app", ...appArgs], input);
  try {
    await session.recording;
  } catch (error) {
    check(false, error.message);
    session.child.kill();
    return;
  }
  check(true, "the opened test ran to the end, then recording started");
  const saved = await stopRecording(session, input);
  if (!saved) return;
  check(JSON.stringify(saved) === JSON.stringify(spec), "the whole spec is saved back, with no startSurface step added");
  check(session.io.stdout.includes(`Saved ${steps.length + 1} steps to \`${input}\`, 0 of them new.`), "the save line counts no new steps");
}

const cases = {
  // Windows: `--input` with `--app` Character Map.
  async inputWindows() {
    const charmap = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "charmap.exe");
    await inputApp(["--app", charmap], [{ startSurface: { app: charmap } }, { find: { elementId: "103" } }, { find: { elementId: "104" } }]);
  },
  // macOS: `--input` with `--app` TextEdit.
  async inputMacos() {
    await inputApp(["--app", "com.apple.TextEdit"], [
      { startSurface: { app: "com.apple.TextEdit" } },
      { find: { selector: "//XCUIElementTypeWindow", timeout: 30000 } },
    ]);
  },
  // iOS: `--input` with `--app` Settings on a simulator.
  async inputIos() {
    const device = process.env.DD_FIXTURES_IOS_DEVICE || "iPhone 16";
    await inputApp(["--app", "com.apple.Preferences", "--platform", "ios", "--device", device], [
      { startSurface: { app: "com.apple.Preferences", device: { platform: "ios", name: device } } },
      { find: { elementText: "General", timeout: 30000 } },
    ]);
  },
  // Windows: record Character Map while a script clicks and types in it, then replay.
  async windows() {
    const charmap = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "charmap.exe");
    const since = Date.now();
    // The recorder's trace (see record.ts), printed when a check fails.
    const traceFile = path.join(dir, "trace.jsonl");
    const child = spawn(process.execPath, [bin, "inspect", "--app", charmap, "--yes", "-o", output], {
      cwd: dir,
      env: { ...process.env, DOC_DETECTIVE_RECORDER_TRACE: traceFile },
    });
    process.on("exit", () => {
      if (failed && fs.existsSync(traceFile)) console.log(`Recorder trace:\n${fs.readFileSync(traceFile, "utf8")}`);
    });
    let stderr = "";
    let stdout = "";
    child.stdout.on("data", (c) => (stdout += c));
    const recording = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("no Recording line in 300 s")), 300000);
      child.stderr.on("data", (c) => {
        stderr += c;
        if (/^Recording\./m.test(stderr)) clearTimeout(timer), resolve();
      });
      child.on("exit", () => reject(new Error(`inspect exited early: ${stderr}`)));
    });
    const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
    try {
      await recording;
    } catch (error) {
      check(false, error.message);
      child.kill();
      return;
    }
    check(/^Recording\. Use the app, then press Enter here or close the app to stop\.$/m.test(stderr), "the --yes prompt");
    const act = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "record-app.ps1"), "act", String(since)], {
      encoding: "utf8",
      timeout: 120000,
    });
    console.log(act.stdout, act.stderr);
    let acted = {};
    try {
      acted = JSON.parse(act.stdout.trim().split(/\r?\n/).pop());
    } catch {}
    check(acted.ok === true, `clicked and typed in the recorded Character Map (${act.stdout.trim()})`);
    // The field's value settles before the recording stops.
    await new Promise((r) => setTimeout(r, 1500));
    child.stdin.write("\n");
    const code = await exited;
    console.log(stdout, stderr);
    check(code === 0, `exit code 0 (got ${code})`);
    if (!fs.existsSync(output)) return check(false, "spec saved");
    const spec = JSON.parse(fs.readFileSync(output, "utf8"));
    const steps = spec.tests[0].steps;
    console.log(JSON.stringify(spec, null, 2));
    check(steps[0]?.startSurface?.app === charmap, "first step starts Character Map");
    check(steps.some((s) => s.click?.elementId === "103"), "the Select click uses its AutomationId");
    const typed = steps.find((s) => s.type?.elementId === "104");
    check(!!typed && [].concat(typed.type.keys).some((k) => /abc$/.test(k)), "the field's typing is one type step ending in abc");
    // Select put "!" in the field before the typing, so the step clears that one character first.
    const keys = [].concat(typed?.type?.keys);
    check(keys[0] === "$DELETE$" && keys[1] === "$BACKSPACE$" && /^!abc$/.test(keys[2]), `the type step clears the field's "!" first (${JSON.stringify(keys)})`);
    // ADR 01285: the script's Enter folds into the step, and replay presses it.
    check(keys[3] === "$ENTER$" && keys.length === 4, `the type step ends in the Enter the script pressed (${JSON.stringify(keys)})`);
    check(!/\r/.test(JSON.stringify(steps)), "no trailing CR in typed text");
    const replay = cli(["run", output]);
    check(replay.status === 0, `the saved spec replays and passes (exit ${replay.status})`);
  },
  // macOS: record TextEdit while cli/record-app-act.swift clicks its text view and types, then replay.
  async macos() {
    const session = startRecording(["--app", "com.apple.TextEdit"]);
    try {
      await session.recording;
    } catch (error) {
      check(false, error.message);
      session.child.kill();
      return;
    }
    check(/^Recording\. Use the app, then press Enter here or close the app to stop\.$/m.test(session.io.stderr), "the --yes prompt");
    check(act("textedit", "Hello\n"), "clicked, typed, and pressed Return in the recorded TextEdit");
    const spec = await stopRecording(session);
    if (!spec) return;
    const test = spec.tests[0];
    check(test.steps[0]?.startSurface?.app === "com.apple.TextEdit", "first step starts TextEdit");
    check(test.runOn === undefined, "no runOn, as on Windows");
    const typed = test.steps.find((s) => s.type);
    const keys = [].concat(typed?.type?.keys);
    // ADR 01285: Return folds into the step as $ENTER$, and replay presses it.
    check(JSON.stringify(keys.slice(-2)) === JSON.stringify(["Hello", "$ENTER$"]), `the typing is one type step ending in Hello and $ENTER$ (${JSON.stringify(keys)})`);
    const replay = cli(["run", output]);
    check(replay.status === 0, `the saved spec replays and passes (exit ${replay.status})`);
  },
  // iOS: record Settings on a simulator while cli/record-app-act.swift taps its first row, then replay.
  async ios() {
    // DD_FIXTURES_IOS_DEVICE must be an iPhone with a 393 by 852 point screen, such as an
    // iPhone 16 or iPhone 15: the tap below is in those points.
    const device = process.env.DD_FIXTURES_IOS_DEVICE || "iPhone 16";
    const session = startRecording(["--app", "com.apple.Preferences", "--platform", "ios", "--device", device]);
    try {
      await session.recording;
    } catch (error) {
      check(false, error.message);
      session.child.kill();
      return;
    }
    // An iPhone 16 is 393 by 852 points; (196, 300) lands on a row of Settings' first group.
    await new Promise((r) => setTimeout(r, 3000));
    check(act("simulator", device, "393", "852", "196", "300"), "tapped the Simulator window");
    const spec = await stopRecording(session);
    if (!spec) return;
    const test = spec.tests[0];
    check(JSON.stringify(test.runOn) === JSON.stringify([{ platforms: "ios" }]), "runOn ios");
    check(test.steps[0]?.startSurface?.device?.platform === "ios", "startSurface carries the ios device");
    check(test.steps.some((s) => s.click), "the tap is a click step");
    const replay = cli(["run", output]);
    check(replay.status === 0, `the saved spec replays and passes (exit ${replay.status})`);
  },
  // Linux: --app without --platform android is a usage error.
  unsupported() {
    const run = cli(["inspect", "--app", "com.example.notes", "-o", output, "--yes"]);
    check(run.status === 2, `exit code 2 (got ${run.status})`);
    check(run.stderr.trim() === UNSUPPORTED, "says which hosts record apps");
    check(!fs.existsSync(output), "nothing saved");
  },
  // Every host: the usage errors.
  usage() {
    const bare = cli(["inspect"]);
    check(bare.status === 2 && bare.stderr.trim() === "Couldn't start recording: give a URL or `--app`, or use `--stdio`.", "bare inspect");
    const device = cli(["inspect", "http://localhost:8092/", "--device", "Pixel_8"]);
    check(device.status === 2 && device.stderr.trim() === "Couldn't start recording: `--device` and `--platform` need `--app`.", "--device without --app");
    // On macOS, --platform ios records, so only other hosts refuse it.
    if (process.platform !== "darwin") {
      const ios = cli(["inspect", "--app", "com.example.notes", "--platform", "ios"]);
      check(ios.status === 2 && ios.stderr.trim() === UNSUPPORTED, "--platform ios");
    }
    const web = cli(["inspect", "--app", "x", "--platform", "web"]);
    check(web.status === 2 && /argument 'web' is invalid\. Allowed choices are android, ios\./.test(web.stderr), "--platform web");
    const stdio = cli(["inspect", "--device", "Pixel_8", "--stdio"]);
    check(stdio.status === 2 && stdio.stderr.trim() === "Couldn't start recording: `--device` and `--platform` need `--app`.", "--stdio --device without --app");
  },
};

if (!cases[name]) {
  console.error(`Unknown case '${name}'. Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(1);
}
Promise.resolve(cases[name]()).then(() => process.exit(failed ? 1 : 0));
