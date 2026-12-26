import {
  ensureBrowserInstalled,
  getInstalledBrowsers,
  BROWSER_CHANNELS,
  requiredBrowserAssets,
  verifyDriverBinary,
  geckodriverBinaryInCache,
  foreignExecutableImageReason,
  driverExecOptions,
  browserRefreshDue,
} from "../dist/runtime/browsers.js";
import {
  readInstalledRecord,
  writeInstalledRecord,
} from "../dist/runtime/cacheDir.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";

before(async function () {
  const { expect } = await import("chai");
  global.expect = expect;
});

function makeFakeBrowsersModule({ latest = "100.0.0", onInstall, onUninstall } = {}) {
  const installs = [];
  const uninstalls = [];
  return {
    detectBrowserPlatform: () => "linux",
    resolveBuildId: async (browser, _platform, _channel) => latest,
    install: async (opts) => {
      installs.push(opts);
      if (onInstall) await onInstall(opts);
    },
    uninstall: async (opts) => {
      uninstalls.push(opts);
      if (onUninstall) await onUninstall(opts);
    },
    computeExecutablePath: ({ browser, buildId, cacheDir }) =>
      path.join(cacheDir, browser, buildId, "exe"),
    _calls: { installs, uninstalls },
  };
}

describe("runtime/browsers", function () {
  let originalEnv;
  let tmpRoot;
  beforeEach(function () {
    originalEnv = process.env.DOC_DETECTIVE_CACHE_DIR;
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dd-browsers-"));
    process.env.DOC_DETECTIVE_CACHE_DIR = tmpRoot;
  });
  afterEach(function () {
    if (originalEnv === undefined) delete process.env.DOC_DETECTIVE_CACHE_DIR;
    else process.env.DOC_DETECTIVE_CACHE_DIR = originalEnv;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  describe("requiredBrowserAssets", function () {
    it("maps chrome to its browser + driver assets", function () {
      expect(requiredBrowserAssets("chrome")).to.deep.equal([
        "chrome",
        "chromedriver",
      ]);
    });

    it("returns no assets for chromium (not a runner-supported browser name)", function () {
      // "chromium" isn't in KNOWN_BROWSERS, so installing Chrome for it
      // wouldn't make a context runnable end-to-end — it maps to nothing.
      expect(requiredBrowserAssets("chromium")).to.deep.equal([]);
    });

    it("maps firefox to its browser + driver assets", function () {
      expect(requiredBrowserAssets("firefox")).to.deep.equal([
        "firefox",
        "geckodriver",
      ]);
    });

    it("returns no installable assets for safari (ships with the OS)", function () {
      expect(requiredBrowserAssets("safari")).to.deep.equal([]);
    });

    it("returns no installable assets for webkit (safari alias)", function () {
      expect(requiredBrowserAssets("webkit")).to.deep.equal([]);
    });

    it("is case-insensitive about the browser name", function () {
      expect(requiredBrowserAssets("FireFox")).to.deep.equal([
        "firefox",
        "geckodriver",
      ]);
    });

    it("returns no assets for an unknown or missing name", function () {
      expect(requiredBrowserAssets("edge")).to.deep.equal([]);
      expect(requiredBrowserAssets(undefined)).to.deep.equal([]);
      expect(requiredBrowserAssets("")).to.deep.equal([]);
    });
  });

  it("exports BROWSER_CHANNELS with the expected channel names", function () {
    expect(BROWSER_CHANNELS).to.deep.equal({
      chrome: "stable",
      firefox: "latest",
      chromedriver: "stable",
      geckodriver: "latest",
    });
  });

  it("ensureBrowserInstalled installs when nothing is recorded and records the install", async function () {
    const browsersModule = makeFakeBrowsersModule({ latest: "121.0.0" });
    const result = await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger: () => {} },
    });
    expect(result.version).to.equal("121.0.0");
    expect(result.outdated).to.equal(false);
    expect(browsersModule._calls.installs).to.have.lengthOf(1);
    expect(browsersModule._calls.uninstalls).to.deep.equal([]);
    const record = readInstalledRecord({});
    expect(record.browsers.chrome.installedVersion).to.equal("121.0.0");
    expect(record.browsers.chrome.latestKnownVersion).to.equal("121.0.0");
  });

  it("ensureBrowserInstalled returns the fast-path cached result when freshness is current and versions match", async function () {
    // Pre-seed installed.json with a fresh latestCheckedAt and matching versions.
    writeInstalledRecord({
      npmPackages: {},
      browsers: {
        chrome: {
          installedVersion: "121.0.0",
          installedAt: "2026-01-01T00:00:00Z",
          latestKnownVersion: "121.0.0",
          latestCheckedAt: new Date().toISOString(),
        },
      },
    }, {});
    const browsersModule = makeFakeBrowsersModule({ latest: "999.0.0" });
    const result = await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger: () => {} },
    });
    expect(result.version).to.equal("121.0.0");
    expect(result.outdated).to.equal(false);
    // Fast path: no install AND no resolveBuildId call.
    expect(browsersModule._calls.installs).to.deep.equal([]);
  });

  function seedChrome(installedVersion, extra = {}) {
    writeInstalledRecord({
      npmPackages: {},
      browsers: {
        chrome: {
          installedVersion,
          installedAt: "2026-01-01T00:00:00Z",
          latestKnownVersion: installedVersion,
          latestCheckedAt: "2020-01-01T00:00:00Z", // stale → resolves channel
          ...extra,
        },
      },
    }, {});
  }

  function collectWarnings() {
    const warnings = [];
    const logger = (msg, level) => {
      if (level === "warning") warnings.push(msg);
    };
    return { warnings, logger };
  }

  it("ensureBrowserInstalled replaces an outdated build, records it, and prunes the old one", async function () {
    seedChrome("100.0.0");
    const browsersModule = makeFakeBrowsersModule({ latest: "124.0.0" });
    const result = await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger: () => {} },
    });
    expect(result.version).to.equal("124.0.0");
    expect(result.outdated).to.equal(false);
    expect(browsersModule._calls.installs.map((i) => i.buildId)).to.deep.equal(["124.0.0"]);
    expect(browsersModule._calls.uninstalls.map((u) => u.buildId)).to.deep.equal(["100.0.0"]);
    const record = readInstalledRecord({});
    expect(record.browsers.chrome.installedVersion).to.equal("124.0.0");
    expect(record.browsers.chrome.latestKnownVersion).to.equal("124.0.0");
  });

  it("ensureBrowserInstalled re-checks a fresh record that already knows it's outdated", async function () {
    seedChrome("100.0.0", {
      latestKnownVersion: "124.0.0",
      latestCheckedAt: new Date().toISOString(),
    });
    const browsersModule = makeFakeBrowsersModule({ latest: "124.0.0" });
    const result = await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger: () => {} },
    });
    expect(result.version).to.equal("124.0.0");
    expect(browsersModule._calls.uninstalls.map((u) => u.buildId)).to.deep.equal(["100.0.0"]);
  });

  // ADR 01310: with updates off, an installed build makes no network call at all.
  it("ensureBrowserInstalled makes no channel check for an installed browser when DOC_DETECTIVE_SKIP_BROWSER_UPDATE is on", async function () {
    process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE = "1";
    try {
      seedChrome("100.0.0"); // stale latestCheckedAt: a check would be due
      const browsersModule = makeFakeBrowsersModule({ latest: "124.0.0" });
      let resolves = 0;
      browsersModule.resolveBuildId = async () => {
        resolves++;
        return "124.0.0";
      };
      const { warnings, logger } = collectWarnings();
      const before = readInstalledRecord({}).browsers.chrome;
      const result = await ensureBrowserInstalled("chrome", {
        deps: { browsersModule, logger },
      });
      expect(resolves).to.equal(0);
      expect(result.version).to.equal("100.0.0");
      expect(result.outdated).to.equal(false);
      expect(browsersModule._calls.installs).to.deep.equal([]);
      expect(warnings).to.deep.equal([]);
      expect(readInstalledRecord({}).browsers.chrome).to.deep.equal(before);
    } finally {
      delete process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE;
    }
  });

  it("ensureBrowserInstalled keeps a build it already knows is outdated, with a warning and no network call, when DOC_DETECTIVE_SKIP_BROWSER_UPDATE is on", async function () {
    process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE = "1";
    try {
      seedChrome("100.0.0", { latestKnownVersion: "124.0.0" });
      const browsersModule = makeFakeBrowsersModule({ latest: "124.0.0" });
      let resolves = 0;
      browsersModule.resolveBuildId = async () => {
        resolves++;
        return "124.0.0";
      };
      const { warnings, logger } = collectWarnings();
      const result = await ensureBrowserInstalled("chrome", {
        deps: { browsersModule, logger },
      });
      expect(resolves).to.equal(0);
      expect(result.version).to.equal("100.0.0");
      expect(result.outdated).to.equal(true);
      expect(browsersModule._calls.installs).to.deep.equal([]);
      expect(warnings).to.have.lengthOf(1);
      expect(warnings[0]).to.include("DOC_DETECTIVE_SKIP_BROWSER_UPDATE");
      expect(warnings[0]).to.include("doc-detective install browsers chrome --force");
    } finally {
      delete process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE;
    }
  });

  it("ensureBrowserInstalled still reinstalls with force when DOC_DETECTIVE_SKIP_BROWSER_UPDATE is on", async function () {
    process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE = "1";
    try {
      seedChrome("100.0.0");
      const browsersModule = makeFakeBrowsersModule({ latest: "124.0.0" });
      const result = await ensureBrowserInstalled("chrome", {
        force: true,
        deps: { browsersModule, logger: () => {} },
      });
      expect(result.version).to.equal("124.0.0");
      expect(browsersModule._calls.installs.map((i) => i.buildId)).to.deep.equal(["124.0.0"]);
    } finally {
      delete process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE;
    }
  });

  it("ensureBrowserInstalled still installs a missing browser when DOC_DETECTIVE_SKIP_BROWSER_UPDATE is on", async function () {
    process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE = "1";
    try {
      const browsersModule = makeFakeBrowsersModule({ latest: "124.0.0" });
      const result = await ensureBrowserInstalled("chrome", {
        deps: { browsersModule, logger: () => {} },
      });
      expect(result.version).to.equal("124.0.0");
    } finally {
      delete process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE;
    }
  });

  // ADR 01310: a runner that reaches the version check but not the download host.
  it("ensureBrowserInstalled keeps the installed build quietly when the update download can't reach the network", async function () {
    seedChrome("100.0.0");
    const browsersModule = makeFakeBrowsersModule({
      latest: "124.0.0",
      onInstall: async () => {
        throw Object.assign(new Error("getaddrinfo ENOTFOUND storage.googleapis.com"), { code: "ENOTFOUND" });
      },
    });
    const messages = [];
    const logger = (msg, level) => messages.push({ msg, level });
    const result = await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger },
    });
    expect(result.version).to.equal("100.0.0");
    expect(messages.filter((m) => m.level === "warning")).to.deep.equal([]);
    expect(messages.some((m) => m.level === "debug" && /Couldn't reach the network to update `chrome`/.test(m.msg))).to.equal(true);
  });

  it("ensureBrowserInstalled keeps the installed build with a warning when the update download fails", async function () {
    seedChrome("100.0.0");
    const browsersModule = makeFakeBrowsersModule({
      latest: "124.0.0",
      onInstall: async () => {
        throw new Error("connection reset");
      },
    });
    const { warnings, logger } = collectWarnings();
    const now = new Date("2026-11-15T12:00:00Z");
    const result = await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger, now: () => now },
    });
    expect(result.version).to.equal("100.0.0");
    expect(result.outdated).to.equal(true);
    expect(warnings).to.have.lengthOf(1);
    expect(warnings[0]).to.match(/^Couldn't update `chrome` to 124\.0\.0/);
    expect(warnings[0]).to.include("connection reset");
    // The failed build is cleaned up; the installed one is untouched.
    expect(browsersModule._calls.uninstalls.map((u) => u.buildId)).to.deep.equal(["124.0.0"]);
    const record = readInstalledRecord({});
    expect(record.browsers.chrome.installedVersion).to.equal("100.0.0");
    expect(record.browsers.chrome.installedAt).to.equal("2026-01-01T00:00:00Z");
    // Throttled: the next attempt waits for the TTL.
    expect(record.browsers.chrome.latestCheckedAt).to.equal(now.toISOString());
    // A second call inside the TTL doesn't download again.
    await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger: () => {}, now: () => now },
    });
    expect(browsersModule._calls.installs).to.have.lengthOf(1);
  });

  it("ensureBrowserInstalled waits out the TTL after a failed update of a record already known to be outdated", async function () {
    const now = new Date("2026-11-15T12:00:00Z");
    // An earlier run with updates off recorded the newer build.
    seedChrome("100.0.0", {
      latestKnownVersion: "124.0.0",
      latestCheckedAt: new Date(now.getTime() - 60_000).toISOString(),
    });
    const browsersModule = makeFakeBrowsersModule({
      latest: "124.0.0",
      onInstall: async () => {
        throw new Error("connection reset");
      },
    });
    const deps = { browsersModule, logger: () => {}, now: () => now };
    const first = await ensureBrowserInstalled("chrome", { deps });
    expect(first.version).to.equal("100.0.0");
    expect(browsersModule._calls.installs).to.have.lengthOf(1);
    const second = await ensureBrowserInstalled("chrome", { deps });
    expect(second.version).to.equal("100.0.0");
    expect(second.outdated).to.equal(true);
    expect(browsersModule._calls.installs).to.have.lengthOf(1);
  });

  it("ensureBrowserInstalled waits out the TTL after a failed check of a record already known to be outdated", async function () {
    const now = new Date("2026-11-15T12:00:00Z");
    seedChrome("100.0.0", { latestKnownVersion: "124.0.0" }); // stale check
    let resolves = 0;
    const browsersModule = makeFakeBrowsersModule();
    browsersModule.resolveBuildId = async () => {
      resolves++;
      throw new Error("network down");
    };
    const deps = { browsersModule, logger: () => {}, now: () => now };
    await ensureBrowserInstalled("chrome", { deps });
    const second = await ensureBrowserInstalled("chrome", { deps });
    expect(resolves).to.equal(1);
    expect(second.version).to.equal("100.0.0");
    expect(browsersModule._calls.installs).to.deep.equal([]);
  });

  it("ensureBrowserInstalled doesn't report outdated after a failed check that never learned a newer build", async function () {
    const now = new Date("2026-11-15T12:00:00Z");
    seedChrome("100.0.0", { latestKnownVersion: undefined }); // stale check, no known version
    let resolves = 0;
    const browsersModule = makeFakeBrowsersModule();
    browsersModule.resolveBuildId = async () => {
      resolves++;
      throw new Error("network down");
    };
    const deps = { browsersModule, logger: () => {}, now: () => now };
    await ensureBrowserInstalled("chrome", { deps });
    const second = await ensureBrowserInstalled("chrome", { deps });
    expect(second.outdated).to.equal(false);
    expect(resolves).to.equal(1);
  });

  it("ensureBrowserInstalled keeps another asset's entry written while it was checking", async function () {
    seedChrome("124.0.0");
    const browsersModule = makeFakeBrowsersModule({ latest: "124.0.0" });
    // Another asset's install lands between this call's read and its write.
    browsersModule.resolveBuildId = async () => {
      const current = readInstalledRecord({});
      current.browsers.firefox = {
        installedVersion: "140.0",
        installedAt: "2026-11-15T00:00:00Z",
      };
      writeInstalledRecord(current, {});
      return "124.0.0";
    };
    await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger: () => {} },
    });
    expect(readInstalledRecord({}).browsers.firefox?.installedVersion).to.equal("140.0");
  });

  it("ensureBrowserInstalled leaves installedVersion and installedAt alone when the build is current", async function () {
    seedChrome("124.0.0");
    const browsersModule = makeFakeBrowsersModule({ latest: "124.0.0" });
    const now = new Date("2026-11-15T12:00:00Z");
    await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger: () => {}, now: () => now },
    });
    const entry = readInstalledRecord({}).browsers.chrome;
    expect(entry.installedVersion).to.equal("124.0.0");
    expect(entry.installedAt).to.equal("2026-01-01T00:00:00Z");
    expect(entry.latestCheckedAt).to.equal(now.toISOString());
    expect(browsersModule._calls.installs).to.deep.equal([]);
  });

  describe("browserRefreshDue", function () {
    const now = new Date("2026-11-15T12:00:00Z");
    afterEach(function () {
      delete process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE;
    });
    it("is false for an asset the cache doesn't record", function () {
      expect(browserRefreshDue("chrome", {}, now)).to.equal(false);
    });
    it("is true once the last check is older than a day", function () {
      seedChrome("124.0.0", { latestCheckedAt: "2026-11-14T11:00:00Z" });
      expect(browserRefreshDue("chrome", {}, now)).to.equal(true);
    });
    it("is false within a day of the last check", function () {
      seedChrome("124.0.0", { latestCheckedAt: "2026-11-15T01:00:00Z" });
      expect(browserRefreshDue("chrome", {}, now)).to.equal(false);
    });
    it("is false when DOC_DETECTIVE_SKIP_BROWSER_UPDATE is on", function () {
      process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE = "1";
      seedChrome("124.0.0");
      expect(browserRefreshDue("chrome", {}, now)).to.equal(false);
    });
  });

  it("ensureBrowserInstalled with force replaces the old buildId and prunes it", async function () {
    writeInstalledRecord({
      npmPackages: {},
      browsers: {
        chrome: {
          installedVersion: "100.0.0",
          installedAt: "2026-01-01T00:00:00Z",
          latestKnownVersion: "100.0.0",
          latestCheckedAt: new Date().toISOString(),
        },
      },
    }, {});
    const browsersModule = makeFakeBrowsersModule({ latest: "124.0.0" });
    const result = await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger: () => {} },
      force: true,
    });
    expect(result.version).to.equal("124.0.0");
    expect(browsersModule._calls.installs).to.have.lengthOf(1);
    expect(browsersModule._calls.uninstalls).to.have.lengthOf(1);
    expect(browsersModule._calls.uninstalls[0].buildId).to.equal("100.0.0");
    const record = readInstalledRecord({});
    expect(record.browsers.chrome.installedVersion).to.equal("124.0.0");
  });

  it("ensureBrowserInstalled('chromedriver') skips validation (stays best-effort) when computeExecutablePath is unavailable", async function () {
    // locateExecutable falls back to the bare cacheDir on older/alternate
    // @puppeteer/browsers shapes; validating that directory path would always
    // fail and turn a best-effort install into a hard failure. Guard skips it.
    let verifyCalled = false;
    const browsersModule = {
      detectBrowserPlatform: () => "linux",
      resolveBuildId: async () => "124.0.0",
      install: async () => {},
      uninstall: async () => {},
      // No computeExecutablePath.
    };
    const verifyExec = async () => {
      verifyCalled = true;
      return { code: 0, stdout: "ChromeDriver 124.0.0\n", stderr: "" };
    };
    const result = await ensureBrowserInstalled("chromedriver", {
      deps: { browsersModule, logger: () => {}, verifyExec },
    });
    expect(result.version).to.equal("124.0.0");
    expect(
      verifyCalled,
      "validation must be skipped when no real executable path is located"
    ).to.equal(false);
  });

  it("ensureBrowserInstalled with no record but resolveBuildId fails surfaces the error", async function () {
    const browsersModule = makeFakeBrowsersModule();
    browsersModule.resolveBuildId = async () => {
      throw new Error("network down");
    };
    try {
      await ensureBrowserInstalled("chrome", {
        deps: { browsersModule, logger: () => {} },
      });
      throw new Error("expected throw");
    } catch (err) {
      expect(String(err.message)).to.match(/network down/);
    }
  });

  it("ensureBrowserInstalled with stale freshness but resolveBuildId failing falls back to the installed version", async function () {
    writeInstalledRecord({
      npmPackages: {},
      browsers: {
        chrome: {
          installedVersion: "100.0.0",
          installedAt: "2026-01-01T00:00:00Z",
          latestKnownVersion: "100.0.0",
          latestCheckedAt: "2020-01-01T00:00:00Z",
        },
      },
    }, {});
    const browsersModule = makeFakeBrowsersModule();
    browsersModule.resolveBuildId = async () => {
      throw new Error("network down");
    };
    const { warnings, logger } = collectWarnings();
    const now = new Date("2026-11-15T12:00:00Z");
    const result = await ensureBrowserInstalled("chrome", {
      deps: { browsersModule, logger, now: () => now },
    });
    expect(result.version).to.equal("100.0.0");
    expect(result.outdated).to.equal(false);
    expect(warnings).to.have.lengthOf(1);
    expect(warnings[0]).to.match(/^Couldn't check for a newer `chrome` build/);
    expect(warnings[0]).to.include("network down");
    const entry = readInstalledRecord({}).browsers.chrome;
    expect(entry.installedVersion).to.equal("100.0.0");
    expect(entry.latestCheckedAt).to.equal(now.toISOString());
  });

  // ADR 01310: an unreachable network skips the check quietly.
  for (const [label, makeError] of [
    ["getaddrinfo ENOTFOUND", () => Object.assign(new Error("getaddrinfo ENOTFOUND storage.googleapis.com"), { code: "ENOTFOUND" })],
    ["a refused connection in the cause", () => new Error("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) })],
    ["the check's own timeout", () => new Error("resolveBuildId(chrome, stable) timed out after 5000ms")],
  ]) {
    it(`ensureBrowserInstalled skips the channel check quietly when it can't reach the network: ${label}`, async function () {
      seedChrome("100.0.0");
      const browsersModule = makeFakeBrowsersModule();
      browsersModule.resolveBuildId = async () => {
        throw makeError();
      };
      const messages = [];
      const logger = (msg, level) => messages.push({ msg, level });
      const now = new Date("2026-11-15T12:00:00Z");
      const result = await ensureBrowserInstalled("chrome", {
        deps: { browsersModule, logger, now: () => now },
      });
      expect(result.version).to.equal("100.0.0");
      expect(result.outdated).to.equal(false);
      expect(messages.filter((m) => m.level === "warning")).to.deep.equal([]);
      expect(messages.some((m) => m.level === "debug" && /Couldn't reach the network/.test(m.msg))).to.equal(true);
      // Still waits out the TTL before the next check.
      expect(readInstalledRecord({}).browsers.chrome.latestCheckedAt).to.equal(now.toISOString());
    });
  }

  it("getInstalledBrowsers reads from the cache record", function () {
    writeInstalledRecord({
      npmPackages: {},
      browsers: {
        chrome: {
          installedVersion: "121.0.0",
          installedAt: "2026-01-01T00:00:00Z",
          latestKnownVersion: "124.0.0",
        },
        firefox: {
          installedVersion: "133.0",
          installedAt: "2026-01-01T00:00:00Z",
        },
      },
    }, {});
    const installed = getInstalledBrowsers({});
    expect(installed.map((b) => b.name).sort()).to.deep.equal(["chrome", "firefox"]);
    const chrome = installed.find((b) => b.name === "chrome");
    expect(chrome.installedVersion).to.equal("121.0.0");
    expect(chrome.latestKnownVersion).to.equal("124.0.0");
  });

  it("ensureBrowserInstalled('geckodriver') uses the geckodriver module and writes the record", async function () {
    const downloads = [];
    const geckodriverModule = {
      GECKODRIVER_VERSION: "0.36.0",
      path: path.join(tmpRoot, "browsers", "geckodriver"),
      download: async () => {
        downloads.push("ok");
        return { version: "0.36.0" };
      },
    };
    // A driver that executes and reports a version passes validation.
    const verifyExec = async () => ({
      code: 0,
      stdout: "geckodriver 0.36.0\n",
      stderr: "",
    });
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(downloads).to.have.lengthOf(1);
    expect(result.version).to.equal("0.36.0");
    const record = readInstalledRecord({});
    expect(record.browsers.geckodriver.installedVersion).to.equal("0.36.0");
  });

  it("ensureBrowserInstalled('geckodriver') unwraps a module whose exports sit on `default`", async function () {
    // geckodriver 8's CommonJS entry is `module.exports = require('../index.js')`
    // (require of ESM). import() of it exposes only `default`, so a bare
    // `gecko.download` is undefined and every install failed.
    const browsersDir = path.join(tmpRoot, "browsers");
    fs.mkdirSync(browsersDir, { recursive: true });
    const binPath = path.join(
      browsersDir,
      process.platform === "win32" ? "geckodriver.exe" : "geckodriver"
    );
    const geckodriverModule = {
      default: {
        download: async () => {
          fs.writeFileSync(binPath, "#!/bin/sh\n");
          return binPath;
        },
      },
    };
    const verifyExec = async () => ({ code: 0, stdout: "geckodriver 0.37.0\n", stderr: "" });
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(result.path).to.equal(binPath);
    expect(result.version).to.equal("0.37.0");
  });

  it("ensureBrowserInstalled('geckodriver') probes the cache for the binary when the module exposes no `.path`", async function () {
    // Regression: when gecko.path is empty, resolveBinaryPath used to fall back
    // to the bare cache dir, which then failed driver-binary validation and
    // broke `install all`. It must locate the downloaded binary instead.
    const browsersDir = path.join(tmpRoot, "browsers");
    fs.mkdirSync(browsersDir, { recursive: true });
    const binName =
      process.platform === "win32" ? "geckodriver.exe" : "geckodriver";
    const binPath = path.join(browsersDir, binName);
    const geckodriverModule = {
      // No `path` field.
      download: async () => {
        fs.writeFileSync(binPath, "#!/bin/sh\n"); // simulate the extracted binary
      },
    };
    let verifiedPath;
    const verifyExec = async (p) => {
      verifiedPath = p;
      return { code: 0, stdout: "geckodriver 0.37.0\n", stderr: "" };
    };
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(verifiedPath).to.equal(binPath);
    expect(result.path).to.equal(binPath);
    expect(result.version).to.equal("0.37.0");
  });

  it("ensureBrowserInstalled('geckodriver') resolves the version-suffixed binary the package writes", async function () {
    // Regression (containerized install): geckodriver v6 exposes no `.path` and
    // writes `geckodriver-<version>` at the cache root, so both the cache probe
    // and the driver allowlist have to recognize that name. Previously this
    // fell back to the cache DIRECTORY and failed the functional gate with
    // "Refusing to execute '<cacheDir>': not a recognized driver binary path."
    const browsersDir = path.join(tmpRoot, "browsers");
    fs.mkdirSync(browsersDir, { recursive: true });
    const binPath = path.join(
      browsersDir,
      `geckodriver-0.37.1${process.platform === "win32" ? ".exe" : ""}`
    );
    const geckodriverModule = {
      // No `path` field — matches geckodriver >= 6.
      download: async () => {
        fs.writeFileSync(binPath, "#!/bin/sh\n");
        return binPath;
      },
    };
    let verifiedPath;
    const verifyExec = async (p) => {
      verifiedPath = p;
      return { code: 0, stdout: "geckodriver 0.37.1\n", stderr: "" };
    };
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(verifiedPath).to.equal(binPath);
    expect(result.path).to.equal(binPath);
    expect(result.version).to.equal("0.37.1");
    expect(readInstalledRecord({}).browsers.geckodriver.installedVersion).to.equal(
      "0.37.1"
    );
  });

  it("ensureBrowserInstalled('geckodriver') reports no path rather than the cache dir when the binary can't be located", async function () {
    // Honest failure: an unlocatable binary must not be laundered into the
    // cache DIRECTORY masquerading as a driver path. The record is fresh, so
    // no download runs; callers degrade to the runtime fallback (Layer 4).
    const record = readInstalledRecord({});
    record.browsers.geckodriver = {
      installedVersion: "0.37.1",
      installedAt: new Date().toISOString(),
      latestKnownVersion: "0.37.1",
      latestCheckedAt: new Date().toISOString(),
    };
    writeInstalledRecord(record, {});
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule: {}, logger: () => {}, verifyExec: async () => {
        throw new Error("must not verify — nothing to verify");
      } },
    });
    expect(result.path).to.equal(undefined);
    expect(result.version).to.equal("0.37.1");
  });

  it("ensureBrowserInstalled('geckodriver') ignores a `.path` pointing outside the current cache dir (import-cached module)", async function () {
    // The geckodriver module is import-cached, so a non-empty `.path` can point
    // at a different cache dir. resolveBinaryPath must reject it and use the
    // binary in the current cache instead.
    const browsersDir = path.join(tmpRoot, "browsers");
    fs.mkdirSync(browsersDir, { recursive: true });
    const binName =
      process.platform === "win32" ? "geckodriver.exe" : "geckodriver";
    const binPath = path.join(browsersDir, binName);
    const geckodriverModule = {
      // Stale path from another cache dir entirely.
      path: path.join(os.tmpdir(), "some-other-cache", binName),
      download: async () => {
        fs.writeFileSync(binPath, "#!/bin/sh\n");
      },
    };
    let verifiedPath;
    const verifyExec = async (p) => {
      verifiedPath = p;
      return { code: 0, stdout: "geckodriver 0.37.0\n", stderr: "" };
    };
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(verifiedPath).to.equal(binPath);
    expect(result.path).to.equal(binPath);
  });

  it("serializes GECKODRIVER_CACHE_DIR across concurrent geckodriver installs for different cache dirs", async function () {
    // Without serialization, two concurrent installs for different cache dirs
    // would clobber the process-wide env and one download() would see the
    // other's path. Drop DOC_DETECTIVE_CACHE_DIR so ctx.cacheDir is honored.
    const savedEnv = process.env.DOC_DETECTIVE_CACHE_DIR;
    const savedGeckoCacheDir = process.env.GECKODRIVER_CACHE_DIR;
    delete process.env.DOC_DETECTIVE_CACHE_DIR;
    const dirA = fs.mkdtempSync(path.join(os.tmpdir(), "dd-gkA-"));
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), "dd-gkB-"));
    const binName =
      process.platform === "win32" ? "geckodriver.exe" : "geckodriver";
    const seen = {};
    const makeModule = (cacheDir, key) => {
      const browsersDir = path.join(cacheDir, "browsers");
      const binPath = path.join(browsersDir, binName);
      return {
        path: binPath,
        download: async () => {
          // Yield so the two downloads would interleave if not serialized,
          // then record what the env points at during this download.
          await new Promise((r) => setTimeout(r, 15));
          seen[key] = process.env.GECKODRIVER_CACHE_DIR;
          fs.mkdirSync(browsersDir, { recursive: true });
          fs.writeFileSync(binPath, "x");
        },
      };
    };
    const verifyExec = async () => ({
      code: 0,
      stdout: "geckodriver 0.37.0\n",
      stderr: "",
    });
    try {
      await Promise.all([
        ensureBrowserInstalled("geckodriver", {
          ctx: { cacheDir: dirA },
          deps: { geckodriverModule: makeModule(dirA, "A"), verifyExec, logger: () => {} },
        }),
        ensureBrowserInstalled("geckodriver", {
          ctx: { cacheDir: dirB },
          deps: { geckodriverModule: makeModule(dirB, "B"), verifyExec, logger: () => {} },
        }),
      ]);
      // Each download saw its OWN cache dir, not the other's.
      expect(seen.A).to.equal(path.join(dirA, "browsers"));
      expect(seen.B).to.equal(path.join(dirB, "browsers"));
    } finally {
      if (savedEnv === undefined) delete process.env.DOC_DETECTIVE_CACHE_DIR;
      else process.env.DOC_DETECTIVE_CACHE_DIR = savedEnv;
      // Restore GECKODRIVER_CACHE_DIR too — ensureBrowserInstalled mutates it,
      // and a leaked value would taint later tests.
      if (savedGeckoCacheDir === undefined) delete process.env.GECKODRIVER_CACHE_DIR;
      else process.env.GECKODRIVER_CACHE_DIR = savedGeckoCacheDir;
      fs.rmSync(dirA, { recursive: true, force: true });
      fs.rmSync(dirB, { recursive: true, force: true });
    }
  });

  describe("geckodriverBinaryInCache", function () {
    const binName =
      process.platform === "win32" ? "geckodriver.exe" : "geckodriver";
    const versioned = (version) =>
      `geckodriver-${version}${process.platform === "win32" ? ".exe" : ""}`;

    it("finds the binary at the cache root", function () {
      const bin = path.join(tmpRoot, binName);
      fs.writeFileSync(bin, "x");
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(bin);
    });

    it("finds the binary nested one level deep (version dir)", function () {
      const nestedDir = path.join(tmpRoot, "0.37.0");
      fs.mkdirSync(nestedDir, { recursive: true });
      const bin = path.join(nestedDir, binName);
      fs.writeFileSync(bin, "x");
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(bin);
    });

    it("returns undefined when the binary isn't present", function () {
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(undefined);
    });

    // The geckodriver npm package writes `geckodriver-<version>` (plus `.exe`
    // on Windows) at the cache root — never the bare `geckodriver` name the
    // original probe looked for. See ADR: geckodriver version-suffixed binary.
    it("finds the version-suffixed binary the geckodriver package actually writes", function () {
      const bin = path.join(tmpRoot, versioned("0.37.1"));
      fs.writeFileSync(bin, "x");
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(bin);
    });

    it("picks the highest version when several version-suffixed binaries are cached", function () {
      for (const v of ["0.9.0", "0.37.1", "0.36.0"]) {
        fs.writeFileSync(path.join(tmpRoot, versioned(v)), "x");
      }
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(
        path.join(tmpRoot, versioned("0.37.1"))
      );
    });

    it("prefers a version-suffixed binary over a bare-named sibling", function () {
      // The current package only ever writes versioned names, so a versioned
      // file is the authoritative managed artifact AND carries a comparable
      // version. A bare `geckodriver` is a legacy or hand-placed artifact whose
      // version is unknowable without executing it, so it is the fallback, not
      // the winner — otherwise a stale bare binary left by an older layout
      // silently outranks the freshly installed one.
      const bare = path.join(tmpRoot, binName);
      fs.writeFileSync(bare, "x");
      const suffixed = path.join(tmpRoot, versioned("0.37.1"));
      fs.writeFileSync(suffixed, "x");
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(suffixed);
    });

    it("falls back to the bare name when no version-suffixed binary exists", function () {
      const bare = path.join(tmpRoot, binName);
      fs.writeFileSync(bare, "x");
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(bare);
    });

    it("picks the newest version across BOTH the root and nested layouts", function () {
      // Mixed layouts: scanning must complete before selecting, or a root
      // 0.36.0 wins over a nested 0.37.1 purely because the root is checked
      // first.
      fs.writeFileSync(path.join(tmpRoot, versioned("0.36.0")), "x");
      const nestedDir = path.join(tmpRoot, "0.37.1");
      fs.mkdirSync(nestedDir, { recursive: true });
      const newest = path.join(nestedDir, versioned("0.37.1"));
      fs.writeFileSync(newest, "x");
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(newest);
    });

    it("prefers a nested version-suffixed binary over a bare one at the root", function () {
      fs.writeFileSync(path.join(tmpRoot, binName), "x");
      const nestedDir = path.join(tmpRoot, "0.37.1");
      fs.mkdirSync(nestedDir, { recursive: true });
      const nested = path.join(nestedDir, versioned("0.37.1"));
      fs.writeFileSync(nested, "x");
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(nested);
    });

    it("ignores a leftover `geckodriver-*` staging directory and finds the real binary", function () {
      // download() extracts through `fs.mkdtemp(<cacheDir>/geckodriver-)`, so a
      // crashed run can leave a DIRECTORY whose name matches the binary pattern.
      fs.mkdirSync(path.join(tmpRoot, "geckodriver-8fj2k1"), { recursive: true });
      const bin = path.join(tmpRoot, versioned("0.37.1"));
      fs.writeFileSync(bin, "x");
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(bin);
    });

    it("ignores a DIRECTORY named exactly like the bare binary", function () {
      // The sibling assets (chrome/, chromedriver/, firefox/) are directories at
      // this level, so a `geckodriver/` directory is a plausible layout. Handing
      // it back would reproduce the very bug this probe exists to prevent: a
      // directory passed off as an executable, accepted by the allowlist because
      // it ends in `geckodriver`, and only failing at execFile.
      fs.mkdirSync(path.join(tmpRoot, binName), { recursive: true });
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(undefined);
    });

    it("ignores a FIFO named like the binary (it would hang the run)", function () {
      // Not merely wrong, but a HANG: verifyDriverBinary opens the candidate to
      // read its ELF header, and opening a FIFO with no writer blocks forever.
      // `!isDirectory()` admits a FIFO; only a regular-file check excludes it.
      if (process.platform === "win32") return this.skip();
      const fifo = path.join(tmpRoot, versioned("0.37.1"));
      try {
        execFileSync("mkfifo", [fifo]);
      } catch {
        return this.skip(); // no mkfifo on this box
      }
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(undefined);
    });

    it("ignores a FIFO named like the bare binary", function () {
      if (process.platform === "win32") return this.skip();
      const fifo = path.join(tmpRoot, binName);
      try {
        execFileSync("mkfifo", [fifo]);
      } catch {
        return this.skip();
      }
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(undefined);
    });

    it("still accepts a symlink that resolves to a regular file", function () {
      // Tightening to "regular file" must not silently stop finding a binary
      // someone linked into the cache: readdir reports the entry as a symlink,
      // so the check has to resolve it rather than reject it outright.
      if (process.platform === "win32") return this.skip();
      const real = path.join(tmpRoot, "real-geckodriver");
      fs.writeFileSync(real, "x");
      const link = path.join(tmpRoot, versioned("0.37.1"));
      try {
        fs.symlinkSync(real, link);
      } catch {
        return this.skip(); // symlinks unavailable (permissions)
      }
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(link);
    });

    it("ignores a bare-named DIRECTORY nested one level deep", function () {
      const nestedDir = path.join(tmpRoot, "0.37.1");
      fs.mkdirSync(path.join(nestedDir, binName), { recursive: true });
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(undefined);
    });

    it("returns undefined when only a `geckodriver-*` staging directory is present", function () {
      fs.mkdirSync(path.join(tmpRoot, "geckodriver-8fj2k1"), { recursive: true });
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(undefined);
    });

    it("finds a version-suffixed binary nested one level deep", function () {
      const nestedDir = path.join(tmpRoot, "0.37.1");
      fs.mkdirSync(nestedDir, { recursive: true });
      const bin = path.join(nestedDir, versioned("0.37.1"));
      fs.writeFileSync(bin, "x");
      expect(geckodriverBinaryInCache(tmpRoot)).to.equal(bin);
    });
  });

  describe("verifyDriverBinary", function () {
    it("returns ok with the parsed version when the driver executes and reports a version", async function () {
      for (const [driver, output] of [
        ["geckodriver", "geckodriver 0.36.0\n"],
        ["chromedriver", "ChromeDriver 124.0.6367.207 (abc)\n"],
        ["safaridriver", "Included with Safari 17.4 (19618.1.15.11.14)\n"],
      ]) {
        const res = await verifyDriverBinary(driver, "/fake/" + driver, {
          exec: async () => ({ code: 0, stdout: output, stderr: "" }),
        });
        expect(res.ok, `${driver}: ${res.error}`).to.equal(true);
        expect(res.version).to.be.a("string");
      }
    });

    it("returns not-ok when the driver exits non-zero", async function () {
      const res = await verifyDriverBinary("geckodriver", "/fake/geckodriver", {
        exec: async () => ({ code: 1, stdout: "", stderr: "boom" }),
      });
      expect(res.ok).to.equal(false);
      expect(res.error).to.be.a("string");
    });

    it("returns not-ok when the driver exits 0 but reports no parseable version (partial download)", async function () {
      // The Windows partial-download symptom: the binary runs but emits
      // nothing version-shaped, so presence must not be mistaken for health.
      const res = await verifyDriverBinary("geckodriver", "/fake/geckodriver", {
        exec: async () => ({ code: 0, stdout: "", stderr: "" }),
      });
      expect(res.ok).to.equal(false);
    });

    it("returns not-ok when the driver cannot be executed at all", async function () {
      const res = await verifyDriverBinary("geckodriver", "/fake/geckodriver", {
        exec: async () => {
          throw Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
        },
      });
      expect(res.ok).to.equal(false);
    });

    it("returns not-ok when given no binary path", async function () {
      const res = await verifyDriverBinary("geckodriver", "");
      expect(res.ok).to.equal(false);
    });

    // The geckodriver package names its binary `geckodriver-<version>`, so the
    // allowlist has to admit that shape or every containerized install fails
    // the functional gate with "not a recognized driver binary path".
    it("accepts a version-suffixed driver filename", async function () {
      const suffixed =
        process.platform === "win32"
          ? "C:\\cache\\browsers\\geckodriver-0.37.1.exe"
          : "/opt/doc-detective/browsers/geckodriver-0.37.1";
      const res = await verifyDriverBinary("geckodriver", suffixed, {
        exec: async () => ({ code: 0, stdout: "geckodriver 0.37.1\n", stderr: "" }),
      });
      expect(res.ok, res.error).to.equal(true);
      expect(res.version).to.equal("0.37.1");
    });

    it("still refuses the bare cache directory even though it is an absolute path", async function () {
      let execCalled = false;
      const res = await verifyDriverBinary(
        "geckodriver",
        process.platform === "win32" ? "C:\\cache\\browsers" : "/opt/doc-detective/browsers",
        {
          exec: async () => {
            execCalled = true;
            return { code: 0, stdout: "geckodriver 0.37.1\n", stderr: "" };
          },
        }
      );
      expect(res.ok).to.equal(false);
      expect(execCalled).to.equal(false);
    });

    it("does not extend the version suffix to chromedriver or safaridriver", async function () {
      // Only geckodriver is ever written with a version-suffixed filename.
      // @puppeteer/browsers writes a bare `chromedriver`, and safaridriver is a
      // fixed OS path, so admitting those shapes would widen the exec allowlist
      // for no functional gain.
      for (const name of ["chromedriver-99.9.9", "safaridriver-1.2"]) {
        let execCalled = false;
        const res = await verifyDriverBinary(
          name.split("-")[0],
          process.platform === "win32" ? "C:" + String.fromCharCode(92) + "cache" + String.fromCharCode(92) + name : "/opt/dd/browsers/" + name,
          {
            exec: async () => {
              execCalled = true;
              return { code: 0, stdout: "x 1.2.3", stderr: "" };
            },
          }
        );
        expect(res.ok, name).to.equal(false);
        expect(execCalled, name).to.equal(false);
      }
    });

    it("refuses a look-alike name that merely starts with a driver name", async function () {
      let execCalled = false;
      const res = await verifyDriverBinary(
        "geckodriver",
        process.platform === "win32" ? "C:\\tmp\\geckodriver-evil.sh" : "/tmp/geckodriver-evil.sh",
        {
          exec: async () => {
            execCalled = true;
            return { code: 0, stdout: "geckodriver 0.37.1\n", stderr: "" };
          },
        }
      );
      expect(res.ok).to.equal(false);
      expect(execCalled).to.equal(false);
    });

    it("refuses to execute a path that isn't a recognized driver binary", async function () {
      let execCalled = false;
      const exec = async () => {
        execCalled = true;
        return { code: 0, stdout: "geckodriver 0.36.0\n", stderr: "" };
      };
      // A non-driver basename — must be rejected before any child process runs.
      const res = await verifyDriverBinary("geckodriver", "/tmp/evil.sh", { exec });
      expect(res.ok).to.equal(false);
      expect(res.error).to.match(/recognized driver/i);
      expect(execCalled, "exec must not run for a disallowed path").to.equal(false);
    });

    it("refuses a relative driver path (must be absolute)", async function () {
      const res = await verifyDriverBinary("geckodriver", "geckodriver", {
        exec: async () => ({ code: 0, stdout: "geckodriver 0.36.0\n", stderr: "" }),
      });
      expect(res.ok).to.equal(false);
    });

    it("reports a spawn failure (code null) as a spawn error, not 'exited with code null'", async function () {
      const res = await verifyDriverBinary(
        "geckodriver",
        path.join(os.tmpdir(), "geckodriver"),
        { exec: async () => ({ code: null, stdout: "", stderr: "ENOENT" }) }
      );
      expect(res.ok).to.equal(false);
      expect(res.error).to.match(/^Couldn't start `geckodriver`/);
      expect(res.error).to.not.match(/code null/i);
    });
  });

  function geckoBin(dir, version) {
    return path.join(dir, `geckodriver-${version}${process.platform === "win32" ? ".exe" : ""}`);
  }

  function seedGecko(installedVersion) {
    writeInstalledRecord({
      npmPackages: {},
      browsers: {
        geckodriver: {
          installedVersion,
          installedAt: "2026-01-01T00:00:00Z",
          latestKnownVersion: installedVersion,
          latestCheckedAt: "2020-01-01T00:00:00Z",
        },
      },
    }, {});
  }

  it("ensureBrowserInstalled('geckodriver') replaces an outdated binary and deletes the old one", async function () {
    const browsersDir = path.join(tmpRoot, "browsers");
    fs.mkdirSync(browsersDir, { recursive: true });
    const oldBin = geckoBin(browsersDir, "0.36.0");
    const newBin = geckoBin(browsersDir, "0.37.1");
    fs.writeFileSync(oldBin, "old");
    seedGecko("0.36.0");
    const geckodriverModule = {
      download: async () => {
        fs.writeFileSync(newBin, "new");
        return newBin;
      },
    };
    const verifyExec = async () => ({ code: 0, stdout: "geckodriver 0.37.1\n", stderr: "" });
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(result.version).to.equal("0.37.1");
    expect(fs.existsSync(newBin)).to.equal(true);
    expect(fs.existsSync(oldBin)).to.equal(false);
    expect(readInstalledRecord({}).browsers.geckodriver.installedVersion).to.equal("0.37.1");
  });

  it("ensureBrowserInstalled('geckodriver') keeps installedAt when the check finds the same version", async function () {
    const browsersDir = path.join(tmpRoot, "browsers");
    fs.mkdirSync(browsersDir, { recursive: true });
    const bin = geckoBin(browsersDir, "0.37.1");
    fs.writeFileSync(bin, "same");
    seedGecko("0.37.1");
    const geckodriverModule = { download: async () => bin };
    const verifyExec = async () => ({ code: 0, stdout: "geckodriver 0.37.1\n", stderr: "" });
    await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(readInstalledRecord({}).browsers.geckodriver.installedAt).to.equal("2026-01-01T00:00:00Z");
    expect(fs.existsSync(bin)).to.equal(true);
  });

  it("ensureBrowserInstalled('geckodriver') keeps the installed binary quietly when the update can't reach the network", async function () {
    const browsersDir = path.join(tmpRoot, "browsers");
    fs.mkdirSync(browsersDir, { recursive: true });
    const bin = geckoBin(browsersDir, "0.36.0");
    fs.writeFileSync(bin, "old");
    seedGecko("0.36.0");
    const geckodriverModule = {
      download: async () => {
        throw Object.assign(new Error("getaddrinfo ENOTFOUND github.com"), { code: "ENOTFOUND" });
      },
    };
    const warnings = [];
    const logger = (msg, level) => {
      if (level === "warning") warnings.push(msg);
    };
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger },
    });
    expect(result.version).to.equal("0.36.0");
    expect(result.path).to.equal(bin);
    expect(warnings).to.deep.equal([]);
  });

  it("ensureBrowserInstalled('geckodriver') keeps the installed binary with a warning when the update fails", async function () {
    const browsersDir = path.join(tmpRoot, "browsers");
    fs.mkdirSync(browsersDir, { recursive: true });
    const bin = geckoBin(browsersDir, "0.36.0");
    fs.writeFileSync(bin, "old");
    seedGecko("0.36.0");
    const geckodriverModule = {
      download: async () => {
        throw new Error("checksum mismatch");
      },
    };
    const warnings = [];
    const logger = (msg, level) => {
      if (level === "warning") warnings.push(msg);
    };
    const now = new Date("2026-11-15T12:00:00Z");
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger, now: () => now },
    });
    expect(result.version).to.equal("0.36.0");
    expect(result.path).to.equal(bin);
    expect(warnings).to.have.lengthOf(1);
    expect(warnings[0]).to.match(/^Couldn't update `geckodriver`/);
    expect(warnings[0]).to.include("checksum mismatch");
    const entry = readInstalledRecord({}).browsers.geckodriver;
    expect(entry.installedVersion).to.equal("0.36.0");
    expect(entry.latestCheckedAt).to.equal(now.toISOString());
  });

  it("ensureBrowserInstalled('geckodriver') returns the kept binary and removes a newer one that failed validation", async function () {
    const browsersDir = path.join(tmpRoot, "browsers");
    fs.mkdirSync(browsersDir, { recursive: true });
    const oldBin = geckoBin(browsersDir, "0.36.0");
    const badBin = geckoBin(browsersDir, "0.37.1");
    fs.writeFileSync(oldBin, "old");
    seedGecko("0.36.0");
    const geckodriverModule = {
      download: async () => {
        fs.writeFileSync(badBin, "broken");
        return badBin;
      },
    };
    // Both validation attempts fail.
    const verifyExec = async () => ({ code: 1, stdout: "", stderr: "boom" });
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(result.version).to.equal("0.36.0");
    expect(result.path).to.equal(oldBin);
    expect(fs.existsSync(oldBin)).to.equal(true);
    expect(fs.existsSync(badBin)).to.equal(false);
  });

  it("ensureBrowserInstalled('geckodriver') doesn't download when DOC_DETECTIVE_SKIP_BROWSER_UPDATE is on", async function () {
    process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE = "1";
    try {
      const browsersDir = path.join(tmpRoot, "browsers");
      fs.mkdirSync(browsersDir, { recursive: true });
      const bin = geckoBin(browsersDir, "0.36.0");
      fs.writeFileSync(bin, "old");
      seedGecko("0.36.0");
      let downloads = 0;
      const geckodriverModule = {
        download: async () => {
          downloads++;
        },
      };
      const result = await ensureBrowserInstalled("geckodriver", {
        deps: { geckodriverModule, logger: () => {} },
      });
      expect(downloads).to.equal(0);
      expect(result.version).to.equal("0.36.0");
      expect(result.path).to.equal(bin);
    } finally {
      delete process.env.DOC_DETECTIVE_SKIP_BROWSER_UPDATE;
    }
  });

  it("ensureBrowserInstalled('geckodriver') records the binary-reported version, never 'unknown'", async function () {
    // Even when the module/download don't expose a version, the validated
    // binary's own --version output is the source of truth.
    const geckodriverModule = {
      path: path.join(tmpRoot, "browsers", "geckodriver"),
      download: async () => ({}),
    };
    const verifyExec = async () => ({
      code: 0,
      stdout: "geckodriver 0.35.0\n",
      stderr: "",
    });
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(result.version).to.equal("0.35.0");
    const record = readInstalledRecord({});
    expect(record.browsers.geckodriver.installedVersion).to.equal("0.35.0");
    expect(record.browsers.geckodriver.installedVersion).to.not.equal("unknown");
  });

  it("ensureBrowserInstalled('geckodriver') re-downloads once when the first download fails validation, then succeeds", async function () {
    let downloads = 0;
    const geckodriverModule = {
      path: path.join(tmpRoot, "browsers", "geckodriver"),
      download: async () => {
        downloads++;
        return {};
      },
    };
    let verifyCalls = 0;
    const verifyExec = async () => {
      verifyCalls++;
      // First validation fails (partial download), second succeeds.
      return verifyCalls === 1
        ? { code: 0, stdout: "", stderr: "" }
        : { code: 0, stdout: "geckodriver 0.36.0\n", stderr: "" };
    };
    const result = await ensureBrowserInstalled("geckodriver", {
      deps: { geckodriverModule, logger: () => {}, verifyExec },
    });
    expect(downloads).to.equal(2);
    expect(result.version).to.equal("0.36.0");
  });

  it("ensureBrowserInstalled('geckodriver') throws when the driver is non-functional after a re-download", async function () {
    let downloads = 0;
    const geckodriverModule = {
      path: path.join(tmpRoot, "browsers", "geckodriver"),
      download: async () => {
        downloads++;
        return {};
      },
    };
    // Always broken — exits 0 but never reports a version.
    const verifyExec = async () => ({ code: 0, stdout: "", stderr: "" });
    let threw = false;
    try {
      await ensureBrowserInstalled("geckodriver", {
        deps: { geckodriverModule, logger: () => {}, verifyExec },
      });
    } catch (err) {
      threw = true;
      expect(String(err.message)).to.match(/non-functional|partial/i);
    }
    expect(threw).to.equal(true);
    expect(downloads).to.equal(2); // initial + one re-download
  });
});

// ---------------------------------------------------------------------------
// Foreign-architecture driver images (ADR 01096).
//
// Google publishes no native linux-arm64 chromedriver, and @puppeteer/browsers
// maps BrowserPlatform.LINUX_ARM to the x64 asset — so on a native arm64 Linux
// host the "installed" chromedriver is an x86-64 ELF. Handing that to
// execFile() is not a benign failure: execve() returns ENOEXEC, glibc's execvp
// retries the file through /bin/sh, and the shell then interprets 21 MB of
// binary as a shell script *in the caller's working directory*. That is how the
// arm64 Docker build ended up with an undecodable filename in /app.
//
// The guard is a header check that runs BEFORE any child process.
// ---------------------------------------------------------------------------

// Minimal 20-byte ELF header prefix: magic, class, data, version, ABI, then
// e_type/e_machine. Enough for the check under test; nothing executes it.
function elfHeader({ machine, class64 = true, littleEndian = true }) {
  const h = Buffer.alloc(64);
  h.write("\x7fELF", 0, "binary");
  h[4] = class64 ? 2 : 1; // EI_CLASS
  h[5] = littleEndian ? 1 : 2; // EI_DATA
  h[6] = 1; // EI_VERSION
  h.writeUInt16LE(2, 16); // e_type = ET_EXEC
  if (littleEndian) h.writeUInt16LE(machine, 18);
  else h.writeUInt16BE(machine, 18);
  return h;
}
const EM_X86_64 = 0x3e;
const EM_AARCH64 = 0xb7;

describe("foreignExecutableImageReason", function () {
  it("flags an x86-64 ELF on linux/arm64 (the chromedriver-on-arm64 case)", function () {
    const reason = foreignExecutableImageReason(
      elfHeader({ machine: EM_X86_64 }),
      { platform: "linux", arch: "arm64" }
    );
    expect(reason).to.be.a("string");
    expect(reason).to.match(/x86-64/i);
    expect(reason).to.match(/arm64/i);
  });

  it("accepts a matching ELF for the host architecture", function () {
    expect(
      foreignExecutableImageReason(elfHeader({ machine: EM_AARCH64 }), {
        platform: "linux",
        arch: "arm64",
      })
    ).to.equal(undefined);
    expect(
      foreignExecutableImageReason(elfHeader({ machine: EM_X86_64 }), {
        platform: "linux",
        arch: "x64",
      })
    ).to.equal(undefined);
  });

  it("stays silent for a non-ELF image (no positive proof of a mismatch)", function () {
    expect(
      foreignExecutableImageReason(Buffer.from("#!/bin/sh\necho hi\n"), {
        platform: "linux",
        arch: "arm64",
      })
    ).to.equal(undefined);
    expect(
      foreignExecutableImageReason(Buffer.alloc(0), {
        platform: "linux",
        arch: "arm64",
      })
    ).to.equal(undefined);
  });

  it("stays silent off Linux — macOS and Windows on ARM emulate x64 transparently", function () {
    for (const platform of ["darwin", "win32"]) {
      expect(
        foreignExecutableImageReason(elfHeader({ machine: EM_X86_64 }), {
          platform,
          arch: "arm64",
        }),
        platform
      ).to.equal(undefined);
    }
  });

  it("stays silent for an architecture it has no mapping for (fail open)", function () {
    expect(
      foreignExecutableImageReason(elfHeader({ machine: EM_X86_64 }), {
        platform: "linux",
        arch: "sparc64",
      })
    ).to.equal(undefined);
  });

  it("decodes a big-endian header in its own byte order", function () {
    // s390x is the one big-endian architecture in the table, so the e_machine
    // field has to be read big-endian or every verdict on that host is noise.
    expect(
      foreignExecutableImageReason(
        elfHeader({ machine: 0x16, littleEndian: false }),
        { platform: "linux", arch: "s390x" }
      ),
      "a matching big-endian image must be accepted"
    ).to.equal(undefined);
    expect(
      foreignExecutableImageReason(
        elfHeader({ machine: EM_X86_64, littleEndian: false }),
        { platform: "linux", arch: "s390x" }
      ),
      "a foreign big-endian image must be refused"
    ).to.match(/x86-64/i);
  });

  it("stays silent when EI_DATA declares neither byte order (malformed header)", function () {
    // Only 1 (LE) and 2 (BE) define a byte order. Anything else means the
    // e_machine field can't be decoded, so there is no proof of a mismatch and
    // the normal execute-and-report path must still run.
    const header = elfHeader({ machine: EM_X86_64 });
    header[5] = 7;
    expect(
      foreignExecutableImageReason(header, { platform: "linux", arch: "arm64" })
    ).to.equal(undefined);
  });
});

describe("verifyDriverBinary — foreign-architecture images", function () {
  let dir;
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-foreign-drv-"));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("refuses an x86-64 chromedriver on linux/arm64 WITHOUT spawning it", async function () {
    const bin = path.join(dir, "chromedriver");
    fs.writeFileSync(bin, elfHeader({ machine: EM_X86_64 }));
    let execCalled = false;
    const res = await verifyDriverBinary("chromedriver", bin, {
      imageEnv: { platform: "linux", arch: "arm64" },
      exec: async () => {
        execCalled = true;
        return { code: 0, stdout: "ChromeDriver 1.2.3\n", stderr: "" };
      },
    });
    expect(res.ok).to.equal(false);
    expect(res.error).to.match(/x86-64/i);
    // The whole point: never hand a foreign image to execFile, because the
    // ENOEXEC → /bin/sh fallback executes it as a shell script.
    expect(execCalled, "must not spawn a foreign-architecture image").to.equal(
      false
    );
  });

  it("still executes a matching-architecture driver", async function () {
    const bin = path.join(dir, "chromedriver");
    fs.writeFileSync(bin, elfHeader({ machine: EM_AARCH64 }));
    const res = await verifyDriverBinary("chromedriver", bin, {
      imageEnv: { platform: "linux", arch: "arm64" },
      exec: async () => ({ code: 0, stdout: "ChromeDriver 1.2.3\n", stderr: "" }),
    });
    expect(res.ok, res.error).to.equal(true);
    expect(res.version).to.equal("1.2.3");
  });

  it("falls open when the header can't be read (unreadable file, races)", async function () {
    // Missing file: the header probe fails, so the existing spawn path still
    // runs and reports the real failure rather than a bogus arch verdict.
    const res = await verifyDriverBinary(
      "chromedriver",
      path.join(dir, "chromedriver"),
      {
        imageEnv: { platform: "linux", arch: "arm64" },
        exec: async () => ({ code: null, stdout: "", stderr: "ENOENT" }),
      }
    );
    expect(res.ok).to.equal(false);
    expect(res.error).to.match(/^Couldn't start `chromedriver`/);
  });
});

describe("driverExecOptions", function () {
  it("runs the driver in a scratch directory, never the caller's cwd", function () {
    // Defense in depth for the ENOEXEC → /bin/sh fallback the header check
    // can't catch (a truncated but well-formed image, a missing loader): the
    // shell then interprets the binary in a temp dir instead of the user's
    // project, where its redirections would litter the input tree.
    const opts = driverExecOptions(5000);
    expect(opts.cwd).to.equal(os.tmpdir());
    expect(opts.cwd).to.not.equal(process.cwd());
    expect(opts.timeout).to.equal(5000);
    expect(opts.windowsHide).to.equal(true);
  });
});
