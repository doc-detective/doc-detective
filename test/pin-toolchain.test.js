// Pure parts of scripts/pin-toolchain.cjs (ADR 01260): version lines and
// picking each vendor's assets from a sample API response. No network.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  compareVersions,
  newestInLine,
  pickGo,
  pickGithubRelease,
  pickPython,
  pickPhp,
  pickTemurin,
  pickDotnet,
  pickZig,
  parseRustManifest,
  rustAssets,
  checkPins,
  formatCheck,
} = require("../scripts/pin-toolchain.cjs");

const gh = (name, digest = "sha256:" + "a".repeat(64)) => ({
  name,
  browser_download_url: `https://github.com/x/y/releases/download/t/${name}`,
  digest,
});

describe("pin-toolchain", function () {
  describe("versions", function () {
    it("compares numerically, not as strings", function () {
      assert.ok(compareVersions("1.10.0", "1.9.9") > 0);
      assert.ok(compareVersions("2.0", "2.0.0") < 0);
      assert.equal(compareVersions("3.13.18", "3.13.18"), 0);
    });

    it("picks the newest version inside a line", function () {
      const versions = ["8.4.23", "8.5.8", "8.5.10", "9.0.0", "8.50.1"];
      assert.equal(newestInLine(versions, "8.5"), "8.5.10");
      assert.equal(newestInLine(versions, "8"), "8.50.1");
      assert.equal(newestInLine(versions, null), "9.0.0");
      assert.equal(newestInLine(versions, "7"), undefined);
    });
  });

  it("picks Go's archives for each platform", function () {
    const file = (os, arch, ext) => ({
      filename: `go1.27.4.${os}-${arch}.${ext}`, os, arch, kind: "archive", sha256: `${os}${arch}`,
    });
    const list = [
      { version: "go1.28rc1", stable: false, files: [] },
      {
        version: "go1.27.4",
        stable: true,
        files: [
          file("windows", "amd64", "zip"), file("darwin", "arm64", "tar.gz"),
          file("linux", "amd64", "tar.gz"), file("linux", "arm64", "tar.gz"),
          { ...file("windows", "amd64", "msi"), kind: "installer" },
        ],
      },
      { version: "go1.26.11", stable: true, files: [] },
    ];
    const picked = pickGo(list, "1");
    assert.equal(picked.version, "1.27.4");
    assert.deepEqual(picked.platforms["win32-x64"], [
      { url: "https://go.dev/dl/go1.27.4.windows-amd64.zip", sha256: "windowsamd64" },
    ]);
    assert.equal(picked.platforms["linux-arm64"][0].sha256, "linuxarm64");
  });

  describe("GitHub releases", function () {
    const releases = [
      { tag_name: "4.1.0-preview1", prerelease: true, assets: [] },
      { tag_name: "4.0.10", prerelease: false, assets: [gh("a")] },
      { tag_name: "4.0.10-2", prerelease: false, assets: [gh("b")] },
      { tag_name: "4.0.9-3", prerelease: false, assets: [] },
      { tag_name: "3.4.8", prerelease: false, assets: [] },
    ];

    it("takes the newest stable tag in the line and its latest rebuild", function () {
      const picked = pickGithubRelease(releases, "4");
      assert.equal(picked.version, "4.0.10-2");
      assert.equal(picked.base, "4.0.10");
      assert.equal(picked.release.tag_name, "4.0.10-2");
      assert.equal(pickGithubRelease(releases, "4", "4.0.10-2").release.tag_name, "4.0.10-2");
      assert.equal(pickGithubRelease(releases, "3").version, "3.4.8");
    });

    it("takes an exact version when asked, with or without a leading v", function () {
      assert.equal(pickGithubRelease(releases, "4", "4.0.9").release.tag_name, "4.0.9-3");
      const kotlin = [{ tag_name: "v2.5.0", assets: [] }, { tag_name: "v2.5.0-RC2", prerelease: true, assets: [] }];
      assert.equal(pickGithubRelease(kotlin, "2").version, "2.5.0");
    });
  });

  it("picks python-build-standalone install_only builds from the newest release with the line", function () {
    const triple = (t, v = "3.13.18", tag = "20261201") => gh(`cpython-${v}+${tag}-${t}-install_only.tar.gz`, "sha256:" + t);
    const releases = [
      { tag_name: "20261201", assets: [
        triple("x86_64-pc-windows-msvc"), triple("aarch64-apple-darwin"),
        triple("x86_64-unknown-linux-gnu"), triple("aarch64-unknown-linux-gnu"),
        triple("x86_64-unknown-linux-gnu", "3.14.2"),
        gh("cpython-3.13.18+20261201-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz"),
      ] },
    ];
    const picked = pickPython(releases, "3.13");
    assert.equal(picked.version, "3.13.18");
    assert.equal(picked.platforms["darwin-arm64"][0].sha256, "aarch64-apple-darwin");
    assert.match(picked.platforms["linux-x64"][0].url, /3\.13\.18%2B20261201-x86_64-unknown-linux-gnu-install_only\.tar\.gz$|3\.13\.18\+20261201-x86_64-unknown-linux-gnu-install_only\.tar\.gz$/);
  });

  it("picks the newest static-php version that every platform has", function () {
    const entry = (dir, name) => ({ is_dir: false, name, full_path: `/static-php-cli/${dir}/${name}` });
    const common = ["8.5.5", "8.5.8"].flatMap((v) => [
      entry("common", `php-${v}-cli-macos-aarch64.tar.gz`),
      entry("common", `php-${v}-cli-linux-x86_64.tar.gz`),
      entry("common", `php-${v}-cli-linux-aarch64.tar.gz`),
      entry("common", `php-${v}-fpm-linux-x86_64.tar.gz`),
    ]);
    const win = [entry("windows/spc-max", "php-8.5.5-cli-win.zip"), entry("windows/spc-max", "php-8.5.5-micro-win.zip")];
    const picked = pickPhp(common, win, "8.5");
    assert.equal(picked.version, "8.5.5");
    assert.deepEqual(picked.platforms["win32-x64"], [
      { url: "https://dl.static-php.dev/static-php-cli/windows/spc-max/php-8.5.5-cli-win.zip" },
    ]);
    assert.equal(
      picked.platforms["linux-arm64"][0].url,
      "https://dl.static-php.dev/static-php-cli/common/php-8.5.5-cli-linux-aarch64.tar.gz"
    );
  });

  it("picks Temurin JDK packages and refuses a mixed release", function () {
    const bin = (os, architecture, release_name = "jdk-21.0.13.1+2") => ({
      release_name,
      binary: { os, architecture, image_type: "jdk", jvm_impl: "hotspot", package: { link: `https://x/${os}-${architecture}`, checksum: os + architecture } },
    });
    const entries = [bin("windows", "x64"), bin("mac", "aarch64"), bin("linux", "x64"), bin("linux", "aarch64"), bin("windows", "aarch64", "jdk-21.0.12.1+1")];
    const picked = pickTemurin(entries);
    assert.equal(picked.version, "21.0.13.1+2");
    assert.deepEqual(picked.platforms["darwin-arm64"], [{ url: "https://x/mac-aarch64", sha256: "macaarch64" }]);
    entries[0] = bin("windows", "x64", "jdk-21.0.12.1+1");
    assert.throws(() => pickTemurin(entries), /different releases/);
  });

  it("picks the .NET SDK and keeps the vendor's sha512", function () {
    const file = (rid, ext) => ({ rid, name: `dotnet-sdk-${rid}.${ext}`, url: `https://x/${rid}.${ext}`, hash: rid });
    const json = {
      "latest-sdk": "10.0.404",
      releases: [{ sdks: [
        { version: "10.0.404", files: [file("win-x64", "zip"), file("win-x64", "exe"), file("osx-arm64", "tar.gz"), file("linux-x64", "tar.gz"), file("linux-arm64", "tar.gz")] },
        { version: "10.0.300", files: [] },
      ] }],
    };
    const picked = pickDotnet(json);
    assert.equal(picked.version, "10.0.404");
    assert.deepEqual(picked.platforms["win32-x64"], [{ url: "https://x/win-x64.zip", sha512: "win-x64" }]);
  });

  it("picks the ziglang wheels, skipping post releases and i686", function () {
    const wheel = (tag) => ({ filename: `ziglang-0.17.1-py3-none-${tag}.whl`, url: `https://x/${tag}`, digests: { sha256: tag } });
    const json = {
      releases: {
        "0.17.0.post0": [],
        "0.16.0": [],
        "0.17.1": [
          wheel("win_amd64"), wheel("win32"), wheel("macosx_13_0_arm64"), wheel("macosx_13_0_x86_64"),
          wheel("manylinux_2_12_i686.manylinux2010_i686.musllinux_1_1_i686"),
          wheel("manylinux_2_12_x86_64.manylinux2010_x86_64.musllinux_1_1_x86_64"),
          wheel("manylinux_2_17_aarch64.manylinux2014_aarch64.musllinux_1_1_aarch64"),
        ],
      },
    };
    const picked = pickZig(json, "0.17");
    assert.equal(picked.version, "0.17.1");
    assert.equal(picked.platforms["linux-x64"][0].sha256, "manylinux_2_12_x86_64.manylinux2010_x86_64.musllinux_1_1_x86_64");
    assert.equal(picked.platforms["win32-x64"][0].sha256, "win_amd64");
  });

  it("reads Rust's channel manifest and picks each platform's components", function () {
    const section = (pkg, target) =>
      `[pkg.${pkg}.target.${target}]\navailable = true\nurl = "https://x/${pkg}-${target}.tar.gz"\nhash = "${pkg}-${target}"\nxz_url = "https://x/${pkg}.tar.xz"\nxz_hash = "nope"\n`;
    const toml = [
      'manifest-version = "2"',
      '[pkg.rustc]\nversion = "1.100.1 (20ddd0171 2026-11-25)"',
      ...["x86_64-pc-windows-gnu", "aarch64-apple-darwin", "x86_64-unknown-linux-gnu", "aarch64-unknown-linux-gnu"].map((t) => section("rustc", t)),
      ...["x86_64-pc-windows-gnu", "aarch64-apple-darwin", "x86_64-unknown-linux-musl", "aarch64-unknown-linux-musl"].map((t) => section("rust-std", t)),
      section("rust-mingw", "x86_64-pc-windows-gnu"),
    ].join("\n");
    const manifest = parseRustManifest(toml);
    assert.equal(manifest.version, "1.100.1");
    const picked = rustAssets(manifest);
    assert.deepEqual(
      picked.platforms["win32-x64"].map((a) => a.sha256),
      ["rustc-x86_64-pc-windows-gnu", "rust-std-x86_64-pc-windows-gnu", "rust-mingw-x86_64-pc-windows-gnu"]
    );
    assert.deepEqual(
      picked.platforms["linux-arm64"].map((a) => a.sha256),
      ["rustc-aarch64-unknown-linux-gnu", "rust-std-aarch64-unknown-linux-musl"]
    );
  });

  it("lists tools whose newest release in the line is newer than the pin", function () {
    const pins = { go: { version: "1.27.4" }, zig: { version: "0.17.1" }, ruby: { version: "4.0.10" } };
    assert.deepEqual(checkPins(pins, { go: "1.27.5", zig: "0.17.1", ruby: "4.0.10-2" }), [
      { tool: "go", pinned: "1.27.4", newest: "1.27.5" },
      { tool: "ruby", pinned: "4.0.10", newest: "4.0.10-2" },
    ]);
  });

  it("prints the check for people, or as JSON with --json", function () {
    const stale = [{ tool: "go", pinned: "1.27.4", newest: "1.27.5" }];
    assert.equal(formatCheck(stale, false), "go: 1.27.4 -> 1.27.5");
    assert.equal(formatCheck([], false), "Every pin is current.");
    assert.deepEqual(JSON.parse(formatCheck(stale, true)), stale);
    assert.deepEqual(JSON.parse(formatCheck([], true)), []);
  });
});
