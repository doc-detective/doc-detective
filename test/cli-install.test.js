import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

before(async function () {
  const { expect } = await import("chai");
  global.expect = expect;
});

function runCli(args, env = {}) {
  return spawnSync(process.execPath, [path.resolve("bin/doc-detective.js"), ...args], {
    env: {
      ...process.env,
      // Always skip self-update for these CLI smoke tests — they should be
      // deterministic and not hit the network.
      DOC_DETECTIVE_SKIP_AUTO_UPDATE: "1",
      ...env,
    },
    encoding: "utf8",
  });
}

describe("CLI install commands", function () {
  this.timeout(20000);

  it("`--help` lists the install command group", function () {
    const r = runCli(["--help"]);
    expect(r.status).to.equal(0);
    expect(r.stdout).to.match(/^\s*install\b/m);
  });

  it("`install --help` lists all subcommands (agents, runtime, browsers, android, ios, status, all)", function () {
    const r = runCli(["install", "--help"]);
    expect(r.status).to.equal(0);
    expect(r.stdout).to.match(/^\s*agents\b/m);
    expect(r.stdout).to.match(/^\s*runtime\b/m);
    expect(r.stdout).to.match(/^\s*browsers\b/m);
    expect(r.stdout).to.match(/^\s*android\b/m);
    expect(r.stdout).to.match(/^\s*ios\b/m);
    expect(r.stdout).to.match(/^\s*status\b/m);
    expect(r.stdout).to.match(/^\s*all\b/m);
  });

  it("`install ios --dry-run` previews checks without requiring macOS", function () {
    const r = runCli(["install", "ios", "--dry-run"]);
    expect(r.status).to.equal(0);
    expect(r.stderr + r.stdout).to.not.include("unknown option");
    expect(r.stdout).to.match(/ios-toolchain|simctl|XCUITest/i);
    // The WDA prebuild (docs/design/ios-wda-prebuild.md) is part of the
    // preview: dry-run must disclose that a real run would build/verify WDA.
    expect(r.stdout).to.match(/prebuild/i);
  });

  it("`install android --reset-snapshot` deletes the clean boot snapshot and installs nothing (ADR 01106)", function () {
    // Isolate os.homedir() (→ ~/.android/avd) so the real AVDs are never touched.
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "dd-cli-reset-"));
    try {
      const avdHome = path.join(tmpHome, ".android", "avd");
      const snap = path.join(avdHome, "pixel.avd", "snapshots", "doc-detective-clean");
      fs.mkdirSync(snap, { recursive: true });
      fs.writeFileSync(path.join(avdHome, "pixel.ini"), "target=android-36\n");
      const r = runCli(["install", "android", "--reset-snapshot"], {
        HOME: tmpHome,
        USERPROFILE: tmpHome,
        DOC_DETECTIVE_CACHE_DIR: path.join(tmpHome, "cache"),
      });
      expect(r.status).to.equal(0);
      expect(r.stderr + r.stdout).to.not.include("unknown option");
      expect(r.stdout).to.match(/pixel/);
      expect(fs.existsSync(snap)).to.equal(false);
      // A pure reset: no install plan, no --yes gate, no download.
      expect(r.stdout).to.not.match(/Android install plan|--yes/);
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it("`install android --reset-snapshot --dry-run` previews the reset and deletes nothing", function () {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "dd-cli-reset-dry-"));
    try {
      const avdHome = path.join(tmpHome, ".android", "avd");
      const snap = path.join(avdHome, "pixel.avd", "snapshots", "doc-detective-clean");
      fs.mkdirSync(snap, { recursive: true });
      fs.writeFileSync(path.join(avdHome, "pixel.ini"), "target=android-36\n");
      const r = runCli(["install", "android", "--reset-snapshot", "--dry-run"], {
        HOME: tmpHome,
        USERPROFILE: tmpHome,
        DOC_DETECTIVE_CACHE_DIR: path.join(tmpHome, "cache"),
      });
      expect(r.status).to.equal(0);
      expect(r.stdout).to.match(/Would reset the clean boot snapshot for: pixel/);
      expect(fs.existsSync(snap)).to.equal(true);
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  // `--json` says what happened, one report per AVD (ADR 01193).
  for (const [args, action] of [
    [[], "reset"],
    [["--dry-run"], "dry-run"],
  ]) {
    it(`\`install android --reset-snapshot ${[...args, "--json"].join(" ")}\` prints a ${action} report per AVD`, function () {
      const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "dd-cli-reset-json-"));
      try {
        const avdHome = path.join(tmpHome, ".android", "avd");
        fs.mkdirSync(path.join(avdHome, "pixel.avd", "snapshots", "doc-detective-clean"), { recursive: true });
        fs.writeFileSync(path.join(avdHome, "pixel.ini"), "target=android-36\n");
        const r = runCli(["install", "android", "--reset-snapshot", ...args, "--json"], {
          HOME: tmpHome,
          USERPROFILE: tmpHome,
          DOC_DETECTIVE_CACHE_DIR: path.join(tmpHome, "cache"),
        });
        expect(r.status, r.stderr).to.equal(0);
        expect(JSON.parse(r.stdout)).to.deep.equal([{ kind: "tool", assetId: "pixel", action }]);
      } finally {
        fs.rmSync(tmpHome, { recursive: true, force: true });
      }
    });
  }

  it("`install android --reset-snapshot --json` prints [] with nothing to reset", function () {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "dd-cli-reset-none-"));
    try {
      const r = runCli(["install", "android", "--reset-snapshot", "--json"], {
        HOME: tmpHome,
        USERPROFILE: tmpHome,
        DOC_DETECTIVE_CACHE_DIR: path.join(tmpHome, "cache"),
      });
      expect(r.status, r.stderr).to.equal(0);
      expect(JSON.parse(r.stdout)).to.deep.equal([]);
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it("reports a snapshot it couldn't reset as failed, with the cause in notes", async function () {
    const { snapshotResetReports } = await import("../dist/runtime/installCommand.js");
    expect(snapshotResetReports({ reset: ["a"], failed: [{ name: "b", error: "EBUSY" }] }, false)).to.deep.equal([
      { kind: "tool", assetId: "a", action: "reset" },
      { kind: "tool", assetId: "b", action: "failed", notes: ["EBUSY"] },
    ]);
  });

  it("`install android --dry-run` previews a plan without java/network (native app phase A3)", function () {
    // Dry-run is a pure preview: it must never require java, hit the network,
    // or spawn sdkmanager. It runs on every host regardless of SDK presence —
    // an SDK found prints the augment plan, otherwise the bootstrap plan.
    // Either way it exits cleanly and is never an unknown-command error.
    const r = runCli(["install", "android", "--dry-run"]);
    expect(r.status).to.equal(0);
    expect(r.stderr + r.stdout).to.not.include("unknown option");
    expect(r.stdout).to.match(
      /Android install plan|accept Android SDK licenses|create AVD|bootstrap Android/
    );
  });

  it("`install` with no subcommand prints a clear error and exits non-zero", function () {
    const r = runCli(["install"]);
    expect(r.status).to.not.equal(0);
    expect(r.stderr + r.stdout).to.match(/Couldn't tell which asset to install/);
  });

  it("`install agents` parses and runs", function () {
    // We don't actually run agent install — invoke with --dry-run and use
    // --agent claude --scope project to bypass interactive picker / detect.
    const r = runCli(["install", "agents", "--dry-run", "--agent", "claude", "--scope", "project"]);
    // We don't assert success/exit code — adapters may or may not detect a
    // real Claude binary on this machine. Just assert the command isn't an
    // unknown-subcommand error.
    expect(r.stderr + r.stdout).to.not.include("unknown option");
    expect(r.stderr + r.stdout).to.not.include("not enough non-option arguments");
  });

  it("`install runtime --dry-run pngjs` reports a dry-run install", function () {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-cli-runtime-"));
    try {
      const r = runCli([
        "install",
        "runtime",
        "pngjs",
        "--dry-run",
        "--cache-dir",
        tmp,
      ]);
      expect(r.status).to.equal(0);
      expect(r.stdout).to.include("pngjs");
      expect(r.stdout).to.include("dry-run");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("`install browsers --dry-run chrome` reports a dry-run install for chrome", function () {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-cli-browsers-"));
    try {
      const r = runCli([
        "install",
        "browsers",
        "chrome",
        "--dry-run",
        "--cache-dir",
        tmp,
      ]);
      expect(r.status).to.equal(0);
      expect(r.stdout).to.include("chrome");
      expect(r.stdout).to.include("dry-run");
      expect(r.stdout).to.include("channel: stable");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("`install status` reports rows for runtime + browsers", function () {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-cli-status-"));
    try {
      const r = runCli(["install", "status", "--cache-dir", tmp]);
      expect(r.status).to.equal(0);
      // Empty cache → every row is installed=— (an em-dash placeholder).
      expect(r.stdout).to.match(/\[npm\] webdriverio: installed=/);
      expect(r.stdout).to.match(/\[browser\] chrome: installed=/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
