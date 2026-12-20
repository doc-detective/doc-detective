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

  it("kills an extractor that hangs, and rejects only once it has exited", async function () {
    const { runExtractor } = await import("../dist/runtime/archiveUtils.js");
    const fs = await import("node:fs");
    const os = await import("node:os");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-extractor-"));
    const pidFile = path.join(dir, "pid");
    try {
      const script = `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(() => {}, 60000)`;
      // A generous deadline so a slow runner's Node startup still writes the pid
      // before the kill.
      await assert.rejects(runExtractor(process.execPath, ["-e", script], 3000), /timed out after 3000 ms/);
      const pid = Number(fs.readFileSync(pidFile, "utf8"));
      // The next extractor reuses the same folder, so the hung one must be gone.
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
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
