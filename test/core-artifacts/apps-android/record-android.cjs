// `doc-detective inspect --app <package> --platform android` through the real
// CLI (ADR 01272), run by apps-android/record-android.spec.json.
//
//   node test/core-artifacts/apps-android/record-android.cjs [device]
//   node test/core-artifacts/apps-android/record-android.cjs input [device]
//
// Records Settings on an emulator while this script taps a row, then swipes, through the
// emulator console, then replays the saved spec. Every adb call names the
// emulator's serial, so a phone on the same machine is never touched. Writes
// under .tmp/rec-android/, or .tmp/rec-android-input/ for `input`, as the
// previous run's emulator teardown can still hold the other. Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const root = path.resolve(__dirname, "../../..");
const bin = path.join(root, "bin", "doc-detective.js");
const dir = path.join(root, ".tmp", process.argv[2] === "input" ? "rec-android-input" : "rec-android");
const output = path.join(dir, "recording.spec.json");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

let failed = false;
const check = (ok, what) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
  if (!ok) failed = true;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// `--input` with `--app` (ADR 01284), as `record-android.cjs input [device]`: Settings starts
// with no startSurface step added, the opened test runs to the end before the Recording line,
// and Enter saves the whole spec back over the file. The opened test starts with its own
// startSurface for Settings, which counts as already run instead of failing as "already open".
async function input() {
  const file = path.join(dir, "settings.spec.json");
  const spec = {
    specId: "opened-settings",
    tests: [
      { testId: "other", description: "Kept as read", steps: [{ find: "Not run" }] },
      {
        testId: "settings",
        steps: [
          { startSurface: { app: "com.android.settings", device: { platform: "android" } } },
          { find: { elementText: "Network & internet", timeout: 30000 } },
        ],
      },
    ],
  };
  fs.writeFileSync(file, JSON.stringify(spec, null, 2));
  const device = process.argv[3] ? ["--device", process.argv[3]] : [];
  const args = [bin, "inspect", "--input", file, "--test", "settings", "--app", "com.android.settings", "--platform", "android", ...device, "--yes"];
  const child = spawn(process.execPath, args, { cwd: dir });
  let stderr = "";
  let stdout = "";
  child.stdout.on("data", (c) => (stdout += c));
  child.stderr.on("data", (c) => (stderr += c));
  let code = null;
  const exited = new Promise((resolve) => child.on("exit", (c) => resolve((code = c))));
  // The first run may boot the emulator: allow it time.
  const deadline = Date.now() + 15 * 60 * 1000;
  while (!/^Recording\./m.test(stderr) && code === null && Date.now() < deadline) await sleep(500);
  if (!/^Recording\./m.test(stderr)) {
    console.log(stdout, stderr);
    child.kill();
    return check(false, "the opened test ran to the end, then recording started");
  }
  check(true, "the opened test ran to the end, then recording started");
  await sleep(2000);
  child.stdin.write("\n");
  await exited;
  console.log(stdout, stderr);
  check(code === 0, `exit code 0 (got ${code})`);
  check(JSON.stringify(JSON.parse(fs.readFileSync(file, "utf8"))) === JSON.stringify(spec), "the whole spec is saved back, with no startSurface step added");
  check(stdout.includes(`Saved 3 steps to \`${file}\`, 0 of them new.`), "the save line counts no new steps");
}

async function main() {
  if (process.argv[2] === "input") return input();
  const { detectAndroidSdk } = await import("../../../dist/runtime/androidSdk.js");
  const adbPath = detectAndroidSdk()?.adb || "adb";
  const adb = (...args) => spawnSync(adbPath, args, { encoding: "utf8", timeout: 60000 }).stdout || "";

  // An optional device name, for a local run on a throwaway AVD.
  const device = process.argv[2] ? ["--device", process.argv[2]] : [];
  const args = [bin, "inspect", "--app", "com.android.settings", "--platform", "android", ...device, "--yes", "-o", output];
  const child = spawn(process.execPath, args, { cwd: dir });
  let stderr = "";
  let stdout = "";
  child.stdout.on("data", (c) => (stdout += c));
  child.stderr.on("data", (c) => (stderr += c));
  const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
  // The first run may boot the emulator: allow it time.
  const deadline = Date.now() + 15 * 60 * 1000;
  let code = null;
  exited.then((c) => (code = c));
  while (!/^Recording\./m.test(stderr) && code === null && Date.now() < deadline) await sleep(500);
  if (!/^Recording\./m.test(stderr)) {
    console.log(stdout, stderr);
    child.kill();
    return check(false, "recording started");
  }
  check(/^Recording\. Use the app, then press Enter here or close the app to stop\.$/m.test(stderr), "the --yes prompt");

  const serial = (adb("devices").match(/^(emulator-\d+)\s+device$/m) || [])[1];
  check(!!serial, `an emulator serial (${serial})`);
  if (serial) {
    const size = adb("-s", serial, "shell", "wm", "size").match(/(?:Override|Physical) size: (\d+)x(\d+)/);
    const [w, h] = size ? [+size[1], +size[2]] : [1080, 2400];
    // A row in the top half of Settings' first screen, in natural-orientation pixels.
    const [x, y] = [Math.round(w / 2), Math.round(h * 0.42)];
    adb("-s", serial, "emu", "event", "mouse", String(x), String(y), "0", "1");
    await sleep(150);
    adb("-s", serial, "emu", "event", "mouse", String(x), String(y), "0", "0");
    await sleep(4000);
    // A swipe up on the page the tap opened (ADR 01277): the button stays down while the pointer moves.
    const sx = Math.round(w / 2);
    for (let i = 0; i <= 5; i++) {
      adb("-s", serial, "emu", "event", "mouse", String(sx), String(Math.round(h * (0.75 - i * 0.08))), "0", "1");
      await sleep(30);
    }
    adb("-s", serial, "emu", "event", "mouse", String(sx), String(Math.round(h * 0.35)), "0", "0");
    await sleep(3000);
  }
  child.stdin.write("\n");
  await exited;
  console.log(stdout, stderr);
  check(code === 0, `exit code 0 (got ${code})`);
  if (!fs.existsSync(output)) return check(false, "spec saved");
  const spec = JSON.parse(fs.readFileSync(output, "utf8"));
  console.log(JSON.stringify(spec, null, 2));
  const test = spec.tests[0];
  check(JSON.stringify(test.runOn) === JSON.stringify([{ platforms: "android" }]), "the test runs on android");
  check(test.steps[0]?.startSurface?.app === "com.android.settings", "first step starts Settings");
  const clicked = test.steps.slice(1).some((s) => s.click && Object.keys(s.click).length);
  check(clicked, "the tap is a click with a locator");
  check(test.steps.some((s) => s.swipe?.direction === "up" && s.swipe.distance > 0.2), "the drag is a swipe up");
  if (!clicked && serial) {
    // Which touchscreens the recorder could pick from, and whether Android saw the tap, and where.
    console.log(adb("-s", serial, "shell", "getevent", "-lp").split(/\r?\n/).filter((l) => /add device|name:|MT_POSITION/.test(l)).join("\n"));
    console.log((adb("-s", serial, "shell", "dumpsys", "input").match(/RecentQueue:[\s\S]*?(?=\n\s*\n|\n  \w)/) || ["RecentQueue: none"])[0]);
  }
  const replay = spawnSync(process.execPath, [bin, "run", output], { encoding: "utf8", timeout: 900000, cwd: dir });
  console.log(replay.stdout, replay.stderr);
  check(replay.status === 0, `the saved spec replays and passes (exit ${replay.status})`);
}

main().then(
  () => process.exit(failed ? 1 : 0),
  (error) => (console.error(error), process.exit(1))
);
