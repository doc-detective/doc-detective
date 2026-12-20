// Tar resolution for runtime archive extraction (issue #591, ADR 01315).
// Pure: platform, env, and file existence are injected.
import assert from "node:assert/strict";
import path from "node:path";
import { tarBinary, zipExtractors } from "../dist/runtime/archiveUtils.js";

describe("runtime archiveUtils tar resolution", function () {
  const sys32 = path.join("D:\\Win", "System32", "tar.exe");

  it("uses System32 bsdtar on Windows when it exists", function () {
    const seen = [];
    const tar = tarBinary({
      platform: "win32",
      env: { SystemRoot: "D:\\Win" },
      exists: (p) => (seen.push(p), true),
    });
    assert.equal(tar, sys32);
    assert.deepEqual(seen, [sys32]);
  });

  it("defaults SystemRoot to C:\\Windows", function () {
    const tar = tarBinary({ platform: "win32", env: {}, exists: () => true });
    assert.equal(tar, path.join("C:\\Windows", "System32", "tar.exe"));
  });

  it("falls back to PATH tar on Windows when System32 tar.exe is missing", function () {
    assert.equal(tarBinary({ platform: "win32", env: {}, exists: () => false }), "tar");
  });

  it("uses PATH tar elsewhere without probing the filesystem", function () {
    const tar = tarBinary({
      platform: "linux",
      env: {},
      exists: () => assert.fail("should not probe"),
    });
    assert.equal(tar, "tar");
  });

  it("extractZip's tar attempts use the resolved tar", function () {
    const win = zipExtractors("C:\\a.zip", "C:\\out", { platform: "win32", tar: sys32 });
    assert.deepEqual(win[0], [sys32, ["-xf", "C:\\a.zip", "-C", "C:\\out"]]);
    assert.equal(win[1][0], "powershell");
    const posix = zipExtractors("/a.zip", "/out", { platform: "linux", tar: "tar" });
    assert.equal(posix[0][0], "unzip");
    assert.deepEqual(posix[1], ["tar", ["-xf", "/a.zip", "-C", "/out"]]);
  });
});

describe("runtime archiveUtils run timeout", function () {
  this.timeout(20000);

  // The timeout error carries the child's pid, so the test needs no startup
  // handshake: whatever the child got to run, it must be gone afterward.
  async function rejectsAndIsGone(script, timeoutMs) {
    const { runExtractor } = await import("../dist/runtime/archiveUtils.js");
    let error;
    try {
      await runExtractor(process.execPath, ["-e", script], timeoutMs);
    } catch (e) {
      error = e;
    }
    assert.ok(error, "runExtractor must reject");
    assert.match(error.message, new RegExp(`timed out after ${timeoutMs} ms`));
    assert.equal(typeof error.pid, "number");
    // The next extractor reuses the same folder, so the hung one must be gone.
    assert.throws(() => process.kill(error.pid, 0), { code: "ESRCH" });
  }

  it("kills an extractor that hangs, and rejects only once it has exited", async function () {
    await rejectsAndIsGone("setTimeout(() => {}, 60000)", 300);
  });

  it("force-kills an extractor that ignores SIGTERM", async function () {
    // A longer deadline so the child installs its SIGTERM handler first and
    // the SIGKILL path is what ends it.
    await rejectsAndIsGone("process.on('SIGTERM', () => {}); setTimeout(() => {}, 60000)", 2000);
  });
});

describe("runtime archiveUtils extractZip fallback", function () {
  it("doesn't fall through to the next extractor when one couldn't be stopped", async function () {
    const { isStuckExtractorError } = await import("../dist/runtime/archiveUtils.js");
    assert.equal(isStuckExtractorError(Object.assign(new Error("x"), { code: "EXTRACTOR_STUCK" })), true);
    assert.equal(isStuckExtractorError(new Error("tar exited with code 1")), false);
  });
});

describe("runtime archiveUtils extractor time limits", function () {
  it("gives Expand-Archive longer than tar and unzip, since it's the slow last resort", async function () {
    const { extractorTimeoutMs } = await import("../dist/runtime/archiveUtils.js");
    assert.equal(extractorTimeoutMs("powershell"), 600_000);
    assert.equal(extractorTimeoutMs("C:\\Windows\\System32\\tar.exe"), 120_000);
    assert.equal(extractorTimeoutMs("unzip"), 120_000);
  });
});
