// Building the macOS app-recording helper on first use (ADR 01281): the binary
// is keyed by the source's hash, reused when present, and built through a rename.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let buildMacosHelper, MACOS_HELPER_SOURCE;

const TOOLS_MESSAGE =
  "Couldn't build the macOS app recorder: it needs the Xcode command-line tools. Run `xcode-select --install`, then rerun.";

describe("macOS helper build (ADR 01281)", function () {
  let dir;
  let source;
  let expected;

  before(async function () {
    ({ buildMacosHelper, MACOS_HELPER_SOURCE } = await import("../dist/recorder/native/macosBuild.js"));
  });
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-macos-build-"));
    source = path.join(dir, "macos-recorder.swift");
    fs.writeFileSync(source, "print(\"hi\")\n");
    const hash = crypto.createHash("sha256").update(fs.readFileSync(source)).digest("hex").slice(0, 12);
    expected = path.join(dir, "cache", "recorder", `macos-recorder-${hash}`);
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // A fake swiftc: writes the `-o` file, or fails as told.
  function fakeExec({ fail } = {}) {
    const calls = [];
    const exec = async (cmd, args) => {
      calls.push({ cmd, args });
      if (fail) throw fail;
      fs.writeFileSync(args[args.indexOf("-o") + 1], "binary");
      return { stdout: "", stderr: "" };
    };
    return { exec, calls };
  }
  const tmpLeft = () => fs.readdirSync(path.dirname(expected)).filter((f) => f !== path.basename(expected));

  it("ships the Swift source next to the compiled module", function () {
    assert.ok(MACOS_HELPER_SOURCE.endsWith(path.join("recorder", "native", "macos-recorder.swift")));
    assert.ok(fs.existsSync(MACOS_HELPER_SOURCE), `${MACOS_HELPER_SOURCE} should ship in dist`);
  });

  it("builds with `swiftc -O` to a temporary name, renames it to the hash-keyed path, and says so", async function () {
    const f = fakeExec();
    let built = 0;
    const out = await buildMacosHelper({ cacheDir: path.join(dir, "cache"), source, exec: f.exec, onBuild: () => built++ });
    assert.equal(out, expected);
    assert.equal(fs.readFileSync(out, "utf8"), "binary");
    assert.equal(built, 1);
    assert.equal(f.calls.length, 1);
    const { cmd, args } = f.calls[0];
    assert.equal(cmd, "swiftc");
    assert.deepEqual(args.slice(0, 2), ["-O", source]);
    assert.equal(args[2], "-o");
    const tmp = args[3];
    assert.notEqual(tmp, expected, "the build writes a temporary file first");
    assert.equal(path.dirname(tmp), path.dirname(expected), "the rename stays on one volume");
    assert.equal(fs.existsSync(tmp), false);
    assert.deepEqual(tmpLeft(), []);
  });

  it("reuses an existing binary without calling swiftc", async function () {
    fs.mkdirSync(path.dirname(expected), { recursive: true });
    fs.writeFileSync(expected, "old");
    const f = fakeExec();
    let built = 0;
    const out = await buildMacosHelper({ cacheDir: path.join(dir, "cache"), source, exec: f.exec, onBuild: () => built++ });
    assert.equal(out, expected);
    assert.equal(f.calls.length, 0);
    assert.equal(built, 0);
  });

  it("keys the binary by the source's contents", async function () {
    const f = fakeExec();
    const first = await buildMacosHelper({ cacheDir: path.join(dir, "cache"), source, exec: f.exec });
    fs.writeFileSync(source, "print(\"changed\")\n");
    const second = await buildMacosHelper({ cacheDir: path.join(dir, "cache"), source, exec: f.exec });
    assert.notEqual(first, second);
    assert.equal(f.calls.length, 2);
  });

  it("names the command-line tools when swiftc is missing", async function () {
    const f = fakeExec({ fail: Object.assign(new Error("spawn swiftc ENOENT"), { code: "ENOENT" }) });
    await assert.rejects(buildMacosHelper({ cacheDir: path.join(dir, "cache"), source, exec: f.exec }), { message: TOOLS_MESSAGE });
  });

  for (const stderr of [
    "xcrun: error: invalid active developer path (/Library/Developer/CommandLineTools), missing xcrun at: /Library/Developer/CommandLineTools/usr/bin/xcrun\n",
    "error: No developer tools were found, requesting install.\nIf developer tools are located at a non-default location on disk, use `sudo xcode-select --switch path/to/Xcode.app` to specify the Xcode that you wish to use for command line developer tools.\n",
  ]) {
    it(`names the command-line tools when the shim reports none: ${stderr.slice(0, 30)}…`, async function () {
      const f = fakeExec({ fail: Object.assign(new Error("Command failed"), { code: 1, stderr }) });
      await assert.rejects(buildMacosHelper({ cacheDir: path.join(dir, "cache"), source, exec: f.exec }), { message: TOOLS_MESSAGE });
    });
  }

  it("gives the first compiler error line and removes the partial file", async function () {
    const stderr = [
      "/x/macos-recorder.swift:3:5: warning: unused variable",
      "/x/macos-recorder.swift:10:1: error: cannot find 'foo' in scope.  ",
      "/x/macos-recorder.swift:11:1: error: second error",
    ].join("\n");
    const exec = async (cmd, args) => {
      fs.writeFileSync(args[args.indexOf("-o") + 1], "partial");
      throw Object.assign(new Error("Command failed"), { code: 1, stderr });
    };
    await assert.rejects(buildMacosHelper({ cacheDir: path.join(dir, "cache"), source, exec }), {
      message: "Couldn't build the macOS app recorder: /x/macos-recorder.swift:10:1: error: cannot find 'foo' in scope.",
    });
    assert.equal(fs.existsSync(expected), false);
    assert.deepEqual(tmpLeft(), []);
  });

  it("names the exit when the compiler fails without an error line", async function () {
    const exec = async () => {
      throw Object.assign(new Error("Command failed"), { code: 134, stderr: "Segmentation fault\n" });
    };
    await assert.rejects(buildMacosHelper({ cacheDir: path.join(dir, "cache"), source, exec }), {
      message: "Couldn't build the macOS app recorder: `swiftc` exited with code 134.",
    });
  });
});
