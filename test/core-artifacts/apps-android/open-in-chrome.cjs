// Opens a URL in Chrome on every running emulator, past Chrome's first-run
// screens, for apps-android/android-chrome-webview.spec.json (ADR 01280).
//
//   node test/core-artifacts/apps-android/open-in-chrome.cjs <url>
//
// Chrome reads its command line from /data/local/tmp when it's the debug app,
// the same way chromedriver skips first run. Every adb call names an
// `emulator-NNNN` serial, so a phone on the same machine is never touched.
const { spawnSync } = require("child_process");

async function main() {
  const url = process.argv[2];
  // 10.0.2.2 is the host from inside the emulator. Fail here, not as a later
  // find miss, when the job didn't start the test server.
  const hostUrl = url.replace("//10.0.2.2", "//localhost");
  await fetch(hostUrl).then(
    (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    },
    (error) => {
      throw new Error(`${hostUrl} isn't reachable (${error.cause?.code ?? error.message}); start the test server (node test/server/start.js).`);
    }
  );
  const { detectAndroidSdk } = await import("../../../dist/runtime/androidSdk.js");
  const adbPath = detectAndroidSdk()?.adb || "adb";
  const adb = (...args) => {
    const result = spawnSync(adbPath, args, { encoding: "utf8", timeout: 60000 });
    if (result.status !== 0) throw new Error(`adb ${args.join(" ")}: ${result.stderr || result.error}`);
    return result.stdout;
  };
  const serials = adb("devices")
    .split(/\r?\n/)
    .map((line) => line.split(/\s+/))
    .filter(([serial, state]) => /^emulator-\d+$/.test(serial) && state === "device")
    .map(([serial]) => serial);
  if (!serials.length) throw new Error("No running emulator.");
  for (const serial of serials) {
    const shell = (command) => adb("-s", serial, "shell", command);
    shell("am set-debug-app --persistent com.android.chrome");
    // --disable-features=Vulkan: on the API 34 image under SwiftShader (CI's
    // `-gpu swiftshader_indirect`), Chrome 113's GPU process segfaults on
    // Vulkan, and the repeated crashes raise a "Chrome keeps stopping" dialog
    // that takes focus from the page, so finds miss.
    shell(
      "echo '_ --disable-fre --no-default-browser-check --no-first-run --disable-features=Vulkan' > /data/local/tmp/chrome-command-line"
    );
    // Android 13+ asks for notifications on first launch; older images have
    // no such permission, so a refusal here is fine.
    spawnSync(adbPath, ["-s", serial, "shell", "pm grant com.android.chrome android.permission.POST_NOTIFICATIONS"]);
    shell("am force-stop com.android.chrome");
    shell(`am start -a android.intent.action.VIEW -d ${url} com.android.chrome`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
