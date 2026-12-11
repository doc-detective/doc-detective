// Hermetic tests for the pinned runCode toolchains (ADR 01260). Downloads,
// extraction, and process runs are injected; the cache is a real temp dir.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import {
  resolveToolchain,
  installToolchain,
  ToolchainError,
  PLACEHOLDER_TOOLCHAINS,
  requiresToolchain,
} from "../dist/runtime/toolchains.js";

const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");
const MB = 1048576;

// A pin whose "archive" content is its own URL, so the fake extractor knows
// which layout to write.
const asset = (url, size = 10 * MB) => ({ url, sha256: sha(url), size });

const PINS = {
  go: { version: "1.27.4", platforms: { "linux-x64": [asset("https://x/go.tar.gz", 65 * MB)], "win32-x64": [asset("https://x/go.zip")] } },
  java: { version: "21.0.13.1+2", platforms: { "linux-x64": [asset("https://x/jdk.tar.gz")], "darwin-arm64": [asset("https://x/jdk-mac.tar.gz")] } },
  kotlin: { version: "2.5.0", platforms: { "linux-x64": [asset("https://x/kotlin.zip")] } },
  zig: { version: "0.17.1", platforms: { "linux-x64": [asset("https://x/zig.whl")] } },
  dotnet: { version: "10.0.404", platforms: { "linux-x64": [asset("https://x/dotnet.tar.gz")] } },
  rust: {
    version: "1.100.1",
    platforms: {
      "linux-x64": [asset("https://x/rustc.tar.gz"), asset("https://x/rust-std.tar.gz")],
      "darwin-arm64": [asset("https://x/rustc-mac.tar.gz")],
    },
  },
};

function write(file, text = "") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

// What each fake archive unpacks to.
const LAYOUTS = {
  "https://x/go.tar.gz": (d) => write(path.join(d, "go", "bin", "go")),
  "https://x/go.zip": (d) => write(path.join(d, "go", "bin", "go.exe")),
  "https://x/jdk.tar.gz": (d) => {
    write(path.join(d, "jdk-21", "bin", "java"));
    write(path.join(d, "jdk-21", "bin", "javac"));
  },
  "https://x/jdk-mac.tar.gz": (d) => {
    write(path.join(d, "jdk-21", "Contents", "Home", "bin", "java"));
    write(path.join(d, "jdk-21", "Contents", "Home", "bin", "javac"));
    write(path.join(d, "jdk-21", "Contents", "Info.plist"));
  },
  "https://x/kotlin.zip": (d) => write(path.join(d, "kotlinc", "bin", "kotlinc")),
  "https://x/zig.whl": (d) => {
    write(path.join(d, "ziglang", "zig"));
    write(path.join(d, "ziglang-0.17.1.dist-info", "METADATA"));
  },
  "https://x/dotnet.tar.gz": (d) => {
    write(path.join(d, "dotnet"));
    write(path.join(d, "sdk", "10.0.404", "x.dll"));
  },
  "https://x/rustc.tar.gz": (d) => {
    write(path.join(d, "rustc-1.100.1", "components"), "rustc\n");
    write(path.join(d, "rustc-1.100.1", "rustc", "bin", "rustc"));
    write(path.join(d, "rustc-1.100.1", "install.sh"));
  },
  "https://x/rust-std.tar.gz": (d) => {
    write(path.join(d, "rust-std-1.100.1", "components"), "rust-std-x86_64-unknown-linux-musl\n");
    write(path.join(d, "rust-std-1.100.1", "rust-std-x86_64-unknown-linux-musl", "lib", "rustlib", "x86_64-unknown-linux-musl", "lib", "libstd.rlib"));
  },
  "https://x/rustc-mac.tar.gz": (d) => {
    write(path.join(d, "rustc-1.100.1", "components"), "rustc\n");
    write(path.join(d, "rustc-1.100.1", "rustc", "bin", "rustc"));
  },
};

function makeDeps(overrides = {}) {
  const calls = { download: [], run: [], logs: [] };
  const deps = {
    pins: PINS,
    download: async (url, dest) => {
      calls.download.push(url);
      fs.writeFileSync(dest, url);
    },
    extract: async (archive, dest) => {
      fs.mkdirSync(dest, { recursive: true });
      LAYOUTS[fs.readFileSync(archive, "utf8")](dest);
    },
    run: async (cmd, args) => {
      calls.run.push([cmd, ...args]);
      return { code: 0, stdout: "ok", stderr: "" };
    },
    logger: (msg, level) => calls.logs.push([level, msg]),
    ...overrides,
  };
  return { deps, calls };
}

describe("runtime/toolchains", function () {
  it("maps a `requires` command to the toolchain that ships it on that platform", function () {
    assert.equal(requiresToolchain("go", "linux"), "go");
    assert.equal(requiresToolchain("python3", "darwin"), "python");
    // Windows Python has no python3.exe; Linux rustc can't link std on its own.
    assert.equal(requiresToolchain("python3", "win32"), undefined);
    assert.equal(requiresToolchain("rustc", "linux"), undefined);
    assert.equal(requiresToolchain("rustc", "win32"), "rust");
    assert.equal(requiresToolchain("docker", "linux"), undefined);
    assert.equal(requiresToolchain("constructor", "linux"), undefined);
  });

  let cacheDir;
  beforeEach(function () {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-toolchains-"));
  });
  afterEach(function () {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });

  const opts = (deps, extra = {}) => ({ cacheDir, platform: "linux", arch: "x64", deps, ...extra });
  const goDir = () => path.join(cacheDir, "tools", "go", "1.27.4");

  it("downloads, verifies, and installs a missing toolchain into the cache", async function () {
    const { deps, calls } = makeDeps();
    const go = await resolveToolchain("go", opts(deps));
    assert.equal(go.version, "1.27.4");
    assert.deepEqual(go.commands, { go: path.join(goDir(), "bin", "go") });
    assert.deepEqual(go.binDirs, [path.join(goDir(), "bin")]);
    assert.equal(go.env.GOTOOLCHAIN, "local");
    assert.deepEqual(calls.download, ["https://x/go.tar.gz"]);
    assert.deepEqual(calls.logs[0], [
      "info",
      "Couldn't find `go` on your PATH. Downloading Go 1.27.4 (about 65 MB) into the Doc Detective cache. This happens once.",
    ]);
    // Only the installed copy is left: no download, no side folder.
    assert.deepEqual(fs.readdirSync(path.join(cacheDir, "tools", "go")), ["1.27.4"]);
    const record = JSON.parse(fs.readFileSync(path.join(cacheDir, "installed.json"), "utf8"));
    assert.equal(record.tools.go.installedVersion, "1.27.4");
  });

  it("names the command that's missing in the download message", async function () {
    const { deps, calls } = makeDeps();
    await resolveToolchain("go", opts(deps, { command: "gofmt" }));
    assert.match(calls.logs[0][1], /^Couldn't find `gofmt` on your PATH\./);
  });

  // What an install leaves beside the toolchain: its pin's asset checksums.
  const stamp = (dir, assets) => write(path.join(dir, ".doc-detective-pin"), assets.map((a) => a.sha256).join(","));
  const stampGo = () => stamp(goDir(), PINS.go.platforms["linux-x64"]);

  it("uses a verified cache copy without downloading", async function () {
    write(path.join(goDir(), "bin", "go"));
    stampGo();
    const { deps, calls } = makeDeps({ download: async () => assert.fail("no download") });
    const go = await resolveToolchain("go", opts(deps));
    assert.equal(go.commands.go, path.join(goDir(), "bin", "go"));
    assert.deepEqual(calls.run, [[path.join(goDir(), "bin", "go"), "version"]]);
  });

  it("downloads again when the pin changes builds but keeps its version", async function () {
    const first = makeDeps();
    await resolveToolchain("go", opts(first.deps));
    const rebuilt = "https://x/go.tar.gz?build=2";
    LAYOUTS[rebuilt] = LAYOUTS["https://x/go.tar.gz"];
    const pins = { ...PINS, go: { version: "1.27.4", platforms: { "linux-x64": [asset(rebuilt)] } } };
    const second = makeDeps({ pins });
    await resolveToolchain("go", opts(second.deps));
    assert.deepEqual(second.calls.download, [rebuilt]);
  });

  it("downloads again when a cache copy has no pin stamp", async function () {
    write(path.join(goDir(), "bin", "go"), "unstamped");
    const { deps, calls } = makeDeps();
    const go = await resolveToolchain("go", opts(deps));
    assert.equal(calls.download.length, 1);
    assert.equal(fs.readFileSync(go.commands.go, "utf8"), "");
  });

  it("downloads again when only a later asset of the pin changes", async function () {
    const first = makeDeps();
    await resolveToolchain("rust", opts(first.deps));
    const std = "https://x/rust-std.tar.gz?build=2";
    LAYOUTS[std] = LAYOUTS["https://x/rust-std.tar.gz"];
    const pins = { ...PINS, rust: { version: "1.100.1", platforms: { "linux-x64": [asset("https://x/rustc.tar.gz"), asset(std)] } } };
    const second = makeDeps({ pins });
    await resolveToolchain("rust", opts(second.deps));
    assert.ok(second.calls.download.includes(std));
  });

  it("remembers a resolved toolchain for the rest of the process", async function () {
    const { deps, calls } = makeDeps();
    await resolveToolchain("go", opts(deps));
    const runs = calls.run.length;
    await resolveToolchain("go", opts(deps));
    assert.equal(calls.run.length, runs);
  });

  it("remembers a toolchain whose commands carry arguments, as Zig's do", async function () {
    const { deps, calls } = makeDeps();
    await resolveToolchain("zig", opts(deps));
    const runs = calls.run.length;
    await resolveToolchain("zig", opts(deps));
    assert.equal(calls.run.length, runs);
  });

  it("doesn't reuse a remembered toolchain whose executable is gone", async function () {
    const { deps, calls } = makeDeps();
    const go = await resolveToolchain("go", opts(deps));
    fs.rmSync(go.commands.go);
    const runs = calls.run.length;
    await resolveToolchain("go", opts(deps));
    // The cache copy is checked again, which sets it aside if it doesn't run.
    assert.ok(calls.run.length > runs);
  });

  it("shares one download between concurrent resolves", async function () {
    const { deps, calls } = makeDeps();
    const [a, b] = await Promise.all([resolveToolchain("go", opts(deps)), resolveToolchain("go", opts(deps))]);
    assert.deepEqual(a, b);
    assert.equal(calls.download.length, 1);
  });

  it("doesn't let a forced install join a resolve already under way", async function () {
    const { deps, calls } = makeDeps();
    await Promise.all([resolveToolchain("go", opts(deps)), installToolchain("go", opts(deps, { force: true }))]);
    assert.equal(calls.download.length, 2);
  });

  it("deletes a download whose checksum doesn't match", async function () {
    const { deps } = makeDeps({ download: async (url, dest) => fs.writeFileSync(dest, "tampered") });
    await assert.rejects(resolveToolchain("go", opts(deps)), (error) => {
      assert.ok(error instanceof ToolchainError);
      assert.equal(error.code, "CHECKSUM");
      assert.equal(
        error.message,
        "Couldn't install Go 1.27.4. The download's checksum doesn't match the expected one, so Doc Detective deleted it."
      );
      return true;
    });
    assert.deepEqual(fs.readdirSync(path.join(cacheDir, "tools", "go")).filter((f) => !f.endsWith(".lock")), []);
  });

  it("names the cause when a download fails", async function () {
    const { deps } = makeDeps({
      download: async (url) => {
        throw new Error(`download failed (HTTP 404) for ${url}`);
      },
    });
    await assert.rejects(resolveToolchain("go", opts(deps)), (error) => {
      assert.equal(error.code, "DOWNLOAD");
      assert.equal(
        error.message,
        "Couldn't download Go 1.27.4 from `https://x/go.tar.gz`: the server answered HTTP 404. Check your network, or install Go and add it to your PATH."
      );
      assert.equal(error.reason, "couldn't download Go 1.27.4: the server answered HTTP 404");
      return true;
    });
  });

  it("quarantines a broken cache copy and installs a fresh one", async function () {
    write(path.join(goDir(), "bin", "go"), "broken");
    stampGo();
    let first = true;
    const { deps, calls } = makeDeps({
      run: async () => {
        const code = first ? 1 : 0;
        first = false;
        return { code, stdout: "", stderr: "" };
      },
    });
    const go = await resolveToolchain("go", opts(deps));
    assert.equal(go.commands.go, path.join(goDir(), "bin", "go"));
    assert.equal(calls.download.length, 1);
    assert.equal(fs.readFileSync(go.commands.go, "utf8"), "");
    assert.ok(fs.readdirSync(path.join(cacheDir, "tools", "go")).some((f) => f.startsWith("1.27.4.broken-")));
    assert.ok(calls.logs.some(([level, msg]) => level === "warning" && /doesn't run, so Doc Detective set it aside at `.+1\.27\.4\.broken-\d+`/.test(msg)));
  });

  it("sets aside a fresh install that doesn't run", async function () {
    const { deps } = makeDeps({ run: async () => ({ code: 1, stdout: "", stderr: "boom" }) });
    await assert.rejects(resolveToolchain("go", opts(deps)), (error) => {
      assert.equal(error.code, "VERIFY");
      assert.match(error.message, /^Couldn't install Go 1\.27\.4\. `go version` failed after the download, so Doc Detective set the copy aside at `.+`\.$/);
      return true;
    });
    assert.ok(!fs.existsSync(goDir()));
  });

  // Windows briefly locks files a process just ran (antivirus, the indexer),
  // so moving the verified copy into place can fail with EPERM for a moment.
  const lockedFor = (failures, code = "EPERM") => {
    const tries = { count: 0 };
    const rename = (from, to) => {
      tries.count++;
      if (tries.count <= failures) throw Object.assign(new Error(`${code}: operation not permitted, rename '${from}' -> '${to}'`), { code });
      fs.renameSync(from, to);
    };
    return { rename, tries };
  };

  for (const code of ["EPERM", "EBUSY", "EACCES"]) {
    it(`retries moving the install into place while Windows holds it (${code})`, async function () {
      const { rename, tries } = lockedFor(3, code);
      const { deps } = makeDeps({ rename });
      const go = await resolveToolchain("go", opts(deps));
      assert.equal(tries.count, 4);
      assert.equal(go.commands.go, path.join(goDir(), "bin", "go"));
      assert.deepEqual(fs.readdirSync(path.join(cacheDir, "tools", "go")), ["1.27.4"]);
    });
  }

  it("gives up moving the install into place after about 2 seconds", async function () {
    const { rename, tries } = lockedFor(Infinity);
    const { deps } = makeDeps({ rename });
    const started = Date.now();
    await assert.rejects(resolveToolchain("go", opts(deps)), { code: "EPERM", message: /^EPERM: operation not permitted, rename/ });
    assert.ok(tries.count > 1 && tries.count < 10, `tried ${tries.count} times`);
    assert.ok(Date.now() - started < 5000);
    // Nothing is left behind: no side folder, no half-moved install.
    assert.deepEqual(fs.readdirSync(path.join(cacheDir, "tools", "go")), []);
  });

  it("doesn't retry a rename that fails for another reason", async function () {
    const { rename, tries } = lockedFor(Infinity, "ENOSPC");
    const { deps } = makeDeps({ rename });
    await assert.rejects(resolveToolchain("go", opts(deps)), { code: "ENOSPC" });
    assert.equal(tries.count, 1);
  });

  it("raises a recognizable error when there's no pin for the platform", async function () {
    const { deps } = makeDeps();
    await assert.rejects(resolveToolchain("go", opts(deps, { platform: "darwin", arch: "arm64" })), (error) => {
      assert.ok(error instanceof ToolchainError);
      assert.equal(error.code, "NO_PIN");
      assert.equal(error.message, "Couldn't download Go: Doc Detective has no Go build for darwin-arm64.");
      assert.equal(error.reason, "couldn't download Go: Doc Detective has no Go build for darwin-arm64");
      return true;
    });
  });

  it("reinstalls with installToolchain({ force })", async function () {
    write(path.join(goDir(), "bin", "go"), "old");
    const { deps, calls } = makeDeps();
    await installToolchain("go", opts(deps, { force: true }));
    assert.equal(calls.download.length, 1);
    assert.equal(fs.readFileSync(path.join(goDir(), "bin", "go"), "utf8"), "");
  });

  it("reinstalls Java when only its `java` is gone, though `javac` still runs", async function () {
    const { deps, calls } = makeDeps();
    const kotlin = await resolveToolchain("kotlin", opts(deps));
    fs.rmSync(kotlin.commands.java);
    await resolveToolchain("kotlin", opts(deps));
    assert.equal(calls.download.filter((u) => u === "https://x/jdk.tar.gz").length, 2);
  });

  it("doesn't reuse a remembered Kotlin whose Java is gone", async function () {
    const { deps, calls } = makeDeps();
    await resolveToolchain("kotlin", opts(deps));
    fs.rmSync(path.join(cacheDir, "tools", "java"), { recursive: true, force: true });
    await resolveToolchain("kotlin", opts(deps));
    assert.equal(calls.download.filter((u) => u === "https://x/jdk.tar.gz").length, 2);
  });

  it("forces Kotlin's Java too", async function () {
    const { deps } = makeDeps();
    await resolveToolchain("kotlin", opts(deps));
    const forced = makeDeps();
    await installToolchain("kotlin", opts(forced.deps, { force: true }));
    assert.ok(forced.calls.download.includes("https://x/jdk.tar.gz"));
  });

  it("uses Windows file names on Windows", async function () {
    const { deps } = makeDeps();
    const go = await resolveToolchain("go", opts(deps, { platform: "win32" }));
    assert.equal(go.commands.go, path.join(goDir(), "bin", "go.exe"));
  });

  it("gives Zig's C and C++ compilers and a cache inside Doc Detective's cache", async function () {
    const { deps, calls } = makeDeps();
    const zig = await resolveToolchain("zig", opts(deps));
    const bin = path.join(cacheDir, "tools", "zig", "0.17.1", "zig");
    assert.deepEqual(zig.commands, { cc: `"${bin}" cc`, cxx: `"${bin}" c++` });
    assert.equal(zig.env.ZIG_GLOBAL_CACHE_DIR, path.join(cacheDir, "tools", "zig-cache"));
    assert.match(calls.logs[0][1], /^Couldn't find `cc` on your PATH\. Downloading Zig 0\.17\.1/);
  });

  it("roots the JDK at Contents/Home on macOS and sets JAVA_HOME", async function () {
    const { deps } = makeDeps();
    const java = await resolveToolchain("java", opts(deps, { platform: "darwin", arch: "arm64" }));
    const root = path.join(cacheDir, "tools", "java", "21.0.13.1+2");
    assert.equal(java.env.JAVA_HOME, root);
    assert.equal(java.commands.javac, path.join(root, "bin", "javac"));
  });

  it("brings the JDK along with Kotlin", async function () {
    const { deps } = makeDeps();
    const kotlin = await resolveToolchain("kotlin", opts(deps));
    const jdk = path.join(cacheDir, "tools", "java", "21.0.13.1+2");
    assert.equal(kotlin.commands.kotlinc, path.join(cacheDir, "tools", "kotlin", "2.5.0", "bin", "kotlinc"));
    assert.equal(kotlin.commands.java, path.join(jdk, "bin", "java"));
    assert.equal(kotlin.env.JAVA_HOME, jdk);
    assert.ok(kotlin.binDirs.includes(path.join(jdk, "bin")));
  });

  it("sets .NET's environment", async function () {
    const { deps } = makeDeps();
    const dotnet = await resolveToolchain("dotnet", opts(deps));
    const root = path.join(cacheDir, "tools", "dotnet", "10.0.404");
    assert.deepEqual(dotnet.env, {
      DOTNET_ROOT: root,
      DOTNET_CLI_TELEMETRY_OPTOUT: "1",
      DOTNET_NOLOGO: "1",
      DOTNET_SKIP_FIRST_TIME_EXPERIENCE: "1",
      DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: "1",
    });
  });

  it("merges Rust's components into one prefix and links musl with rust-lld on Linux", async function () {
    const { deps } = makeDeps();
    const rust = await resolveToolchain("rust", opts(deps));
    const root = path.join(cacheDir, "tools", "rust", "1.100.1");
    const rustc = path.join(root, "bin", "rustc");
    assert.equal(rust.commands.rustc, `"${rustc}" --target x86_64-unknown-linux-musl -C link-self-contained=yes -C linker=rust-lld`);
    assert.ok(fs.existsSync(path.join(root, "lib", "rustlib", "x86_64-unknown-linux-musl", "lib", "libstd.rlib")));
    assert.ok(!fs.existsSync(path.join(root, "install.sh")));
  });

  it("needs the system cc for Rust on macOS", async function () {
    const { deps } = makeDeps({
      run: async (cmd) => ({ code: cmd === "cc" ? 1 : 0, stdout: "", stderr: "" }),
    });
    await assert.rejects(resolveToolchain("rust", opts(deps, { platform: "darwin", arch: "arm64" })), (error) => {
      assert.equal(error.code, "NEEDS_CC");
      assert.equal(
        error.message,
        "Couldn't find `cc`, which Rust needs on macOS to link programs. Install the Xcode command line tools with `xcode-select --install`."
      );
      return true;
    });
  });

  it("maps each runCode placeholder to the toolchain that provides it", function () {
    assert.equal(PLACEHOLDER_TOOLCHAINS.cc, "zig");
    assert.equal(PLACEHOLDER_TOOLCHAINS.rustc, "rust");
    assert.equal(PLACEHOLDER_TOOLCHAINS.pwsh, "powershell");
    assert.equal(PLACEHOLDER_TOOLCHAINS.kotlinc, "kotlin");
  });
});

describe("MISE_FALLBACKS", function () {
  it("follows each pin's version line, so a pin bump moves mise too", async function () {
    const { miseFallbacks } = await import("../dist/runtime/toolchains.js");
    const v = (version) => ({ version, platforms: {} });
    const pins = { python: v("3.14.1"), go: v("1.28.0"), java: v("25.0.1+8"), dotnet: v("11.0.100"), ruby: v("4.1.0"), rust: v("1.101.0") };
    assert.deepEqual(miseFallbacks(pins), {
      python: "python@3.14", go: "go@1.28", java: "java@temurin-25",
      dotnet: "dotnet@11", ruby: "ruby@4.1", rust: "rust@1.101",
    });
  });

  it("leaves out a tool the pins don't have", async function () {
    const { miseFallbacks } = await import("../dist/runtime/toolchains.js");
    assert.deepEqual(miseFallbacks({ go: { version: "1.28.0", platforms: {} } }), { go: "go@1.28" });
  });
});
