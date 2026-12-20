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
  this.timeout(10000);

  it("kills an extractor that hangs and rejects with a timeout", async function () {
    const { runExtractor } = await import("../dist/runtime/archiveUtils.js");
    const started = Date.now();
    await assert.rejects(
      runExtractor(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], 200),
      /timed out after 200 ms/
    );
    assert.ok(Date.now() - started < 5000, "must not wait for the child to finish");
  });
});
