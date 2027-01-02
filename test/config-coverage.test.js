// Hermetic unit coverage for src/core/config.ts (compiled dist/core/config.js).
// Phase 9 coverage-ratchet: no network, no real browser/driver spawns, fully
// deterministic. Environment-probe functions are driven through their public
// entry points against fresh empty tmpdir cache dirs (so the read-only browser
// scan and `appium driver list` resolve to "nothing installed" quickly and
// offline). Where a branch keys off installed.json contents, we write a real
// record into the temp cache dir. os/fs helpers reached through the imported
// namespace objects are stubbed with sinon and restored in afterEach.

import assert from "node:assert/strict";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import sinon from "sinon";

import {
  setConfig,
  getAvailableApps,
  getBrowserDiagnostics,
  getEnvironment,
  resolveConcurrentRunners,
  clearAppCache,
  patchAppCache,
  verifyAppDrivers,
  detectInstalledBrowserDrivers,
  selectInstalledBuild,
  fileTypeObject,
  renameDeprecatedConfigKeys,
} from "../dist/core/config.js";
import { defaultFileTypes } from "../dist/common/src/fileTypes.js";
import { schemas } from "../dist/common/src/schemas/index.js";
import { captureConsoleError } from "./capture-errors.js";

// A throwaway cache dir per test keeps getAvailableApps / getBrowserDiagnostics
// isolated from any real install and from each other's module-level cache.
function freshCacheDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dd-config-cov-"));
}

const tmpDirs = [];
function trackedTmpDir() {
  const d = freshCacheDir();
  tmpDirs.push(d);
  return d;
}

afterEach(function () {
  sinon.restore();
  // Ensure module-level app cache never leaks across tests.
  clearAppCache();
  delete process.env.DOC_DETECTIVE;
  delete process.env.DOC_DETECTIVE_CACHE_DIR;
});

after(function () {
  for (const d of tmpDirs) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      // best-effort cleanup
    }
  }
});

describe("config.ts — pure helpers", function () {
  describe("resolveConcurrentRunners", function () {
    it("returns the integer value for a valid positive number", function () {
      assert.equal(resolveConcurrentRunners({ concurrentRunners: 3 }), 3);
    });

    it("floors a fractional value", function () {
      assert.equal(resolveConcurrentRunners({ concurrentRunners: 2.9 }), 2);
    });

    it("caps the boolean-true convenience option at 4 and floors at 1", function () {
      const n = resolveConcurrentRunners({ concurrentRunners: true });
      assert.ok(Number.isInteger(n));
      assert.ok(n >= 1 && n <= 4);
    });

    it("floors the boolean option at 1 even when os.cpus() reports 0", function () {
      sinon.stub(os, "cpus").returns([]);
      assert.equal(resolveConcurrentRunners({ concurrentRunners: true }), 1);
    });

    it("falls back to 1 for invalid values (0, NaN, string, undefined)", function () {
      assert.equal(resolveConcurrentRunners({ concurrentRunners: 0 }), 1);
      assert.equal(resolveConcurrentRunners({ concurrentRunners: NaN }), 1);
      assert.equal(resolveConcurrentRunners({ concurrentRunners: "nope" }), 1);
      assert.equal(resolveConcurrentRunners({}), 1);
      assert.equal(resolveConcurrentRunners({ concurrentRunners: -5 }), 1);
    });
  });

  describe("selectInstalledBuild", function () {
    // Two builds of one browser can coexist in the cache (an old one the
    // installer failed to prune). The scan lists them in directory order, so
    // the stale build came first and won (ADR 01118).
    const scanned = [
      { browser: "firefox", buildId: "nightly_154.0a1", executablePath: "old" },
      { browser: "chrome", buildId: "150.0.7871.115", executablePath: "c" },
      { browser: "firefox", buildId: "nightly_160.0a1", executablePath: "new" },
    ];

    it("prefers the build installed.json records over scan order", function () {
      assert.equal(
        selectInstalledBuild(scanned, "firefox", "nightly_160.0a1").executablePath,
        "new"
      );
    });

    it("falls back to the first scanned build when the record is absent or names no scanned build", function () {
      assert.equal(selectInstalledBuild(scanned, "firefox", undefined).executablePath, "old");
      assert.equal(selectInstalledBuild(scanned, "firefox", "nightly_999").executablePath, "old");
    });

    it("returns undefined when the browser isn't installed", function () {
      assert.equal(selectInstalledBuild(scanned, "chromedriver", "1"), undefined);
    });
  });

  describe("getEnvironment", function () {
    it("reports arch and a mapped platform string", function () {
      const env = getEnvironment();
      assert.equal(env.arch, os.arch());
      // platform is mapped through platformMap; on any supported CI OS it
      // resolves to one of these three.
      assert.ok(["mac", "linux", "windows"].includes(env.platform));
    });

    it("reports the Doc Detective, Node.js, and OS release versions", function () {
      const env = getEnvironment();
      const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
      assert.equal(env.docDetectiveVersion, pkg.version);
      assert.equal(env.nodeVersion, process.versions.node);
      assert.equal(env.osRelease, os.release());
      assert.equal(env.workingDirectory, undefined);
    });

    it("maps darwin/linux/win32 to common terms", function () {
      const platforms = { darwin: "mac", linux: "linux", win32: "windows" };
      for (const [nodePlat, expected] of Object.entries(platforms)) {
        sinon.stub(process, "platform").value(nodePlat);
        assert.equal(getEnvironment().platform, expected);
        sinon.restore();
      }
    });

    it("yields undefined platform for an unmapped process.platform", function () {
      sinon.stub(process, "platform").value("aix");
      assert.equal(getEnvironment().platform, undefined);
    });
  });

  describe("verifyAppDrivers (Layer 2 gate)", function () {
    // Complements test/available-apps-verify.test.js; kept minimal here.
    it("passes through descriptors that have no driver path", async function () {
      const apps = await verifyAppDrivers([{ app: { name: "safari" } }], {
        verify: async () => {
          throw new Error("must not be called");
        },
      });
      assert.deepEqual(apps.map((a) => a.name), ["safari"]);
    });

    it("excludes a broken driver and uses driverName in the warning when app has no name", async function () {
      const warnings = [];
      const apps = await verifyAppDrivers(
        [{ app: {}, driverName: "geckodriver", driverPath: "/x/geckodriver" }],
        {
          verify: async () => ({ ok: false }),
          logger: (msg) => warnings.push(msg),
        }
      );
      assert.deepEqual(apps, []);
      assert.match(warnings.join("\n"), /geckodriver/);
      // "no error reported" fallback when res.error is absent.
      assert.match(warnings.join("\n"), /no error reported/);
    });

    it("silently drops a broken driver when no logger is supplied", async function () {
      const apps = await verifyAppDrivers(
        [{ app: { name: "chrome" }, driverName: "chromedriver", driverPath: "/x/cd" }],
        { verify: async () => ({ ok: false, error: "boom" }) }
      );
      assert.deepEqual(apps, []);
    });
  });
});

describe("config.ts — clearAppCache", function () {
  this.timeout(30000);

  it("clears all cached entries when called with no argument", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "windows" } };
    const first = await getAvailableApps({ config });
    assert.deepEqual(first, []);
    // Second call should hit the module-level cache (same array reference).
    const cached = await getAvailableApps({ config });
    assert.strictEqual(cached, first);
    clearAppCache();
    // After a global clear, a fresh probe runs and returns a new array.
    const afterClear = await getAvailableApps({ config });
    assert.notStrictEqual(afterClear, first);
    assert.deepEqual(afterClear, []);
  });

  it("clears only the entry for a specific config's cache dir", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "windows" } };
    const first = await getAvailableApps({ config });
    clearAppCache(config);
    const afterClear = await getAvailableApps({ config });
    assert.notStrictEqual(afterClear, first);
  });
});

// 2.1: driver presence is a filesystem question, not an `appium driver list`
// spawn. detectInstalledBrowserDrivers maps each managed browser driver to its
// npm package name — the coverage the old table-regex parsing recognized.
describe("config.ts — detectInstalledBrowserDrivers (2.1)", function () {
  it("maps chromium/gecko/safari to their appium-*-driver packages", function () {
    const probed = [];
    const drivers = detectInstalledBrowserDrivers({ cacheDir: "/nonexistent" }, (name) => {
      probed.push(name);
      return name === "appium-chromium-driver";
    });
    assert.deepEqual(drivers, { chromium: true, gecko: false, safari: false });
    assert.deepEqual(
      probed.slice().sort(),
      ["appium-chromium-driver", "appium-geckodriver", "appium-safari-driver"]
    );
  });

  it("reports gecko and safari present when their packages resolve", function () {
    const drivers = detectInstalledBrowserDrivers({}, (name) => name !== "appium-chromium-driver");
    assert.deepEqual(drivers, { chromium: false, gecko: true, safari: true });
  });

  it("reports all absent when nothing resolves", function () {
    const drivers = detectInstalledBrowserDrivers({}, () => false);
    assert.deepEqual(drivers, { chromium: false, gecko: false, safari: false });
  });
});

// 2.2: after a JIT preflight install, patch the app cache with the just-installed
// descriptors so the next getAvailableApps() is a cache HIT (no re-probe). The
// functional verifyDriverBinary (Layer 2) gate is preserved; fail-open on error.
describe("config.ts — patchAppCache (2.2)", function () {
  this.timeout(30000);

  const chromeDesc = {
    name: "chrome",
    version: "123",
    path: "/fake/chrome",
    driverPath: "/fake/chromedriver",
  };

  it("adds a verified just-installed chrome so getAvailableApps hits the patched cache", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "windows" } };
    // Pre-install probe result (empty) is cached first.
    assert.deepEqual(await getAvailableApps({ config }), []);
    await patchAppCache(config, [chromeDesc], {
      verify: async () => ({ ok: true }),
      detectDrivers: () => ({ chromium: true, gecko: false, safari: false }),
    });
    const after = await getAvailableApps({ config });
    assert.equal(after.length, 1);
    assert.equal(after[0].name, "chrome");
    assert.equal(after[0].version, "123");
    assert.equal(after[0].driver, "/fake/chromedriver");
  });

  // Firefox needs its driver path on the app object, not just on the
  // descriptor: getDriverCapabilities reads `app.driver` to pin the managed
  // geckodriver, and appium-geckodriver otherwise falls back to PATH.
  it("carries the resolved geckodriver path onto the firefox app", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "linux" } };
    await getAvailableApps({ config });
    await patchAppCache(
      config,
      [
        {
          name: "firefox",
          version: "141",
          path: "/fake/firefox",
          driverPath: "/fake/browsers/geckodriver-0.37.1",
        },
      ],
      {
        verify: async () => ({ ok: true }),
        detectDrivers: () => ({ chromium: false, gecko: true, safari: false }),
      }
    );
    const after = await getAvailableApps({ config });
    assert.equal(after.length, 1);
    assert.equal(after[0].name, "firefox");
    assert.equal(after[0].driver, "/fake/browsers/geckodriver-0.37.1");
  });

  it("leaves the firefox app driverless when no geckodriver path was resolved", async function () {
    // Layer 4: firefox still passes through so the session can try a PATH
    // geckodriver; it just carries no path to pin.
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "linux" } };
    await getAvailableApps({ config });
    await patchAppCache(
      config,
      [{ name: "firefox", version: "141", path: "/fake/firefox" }],
      {
        verify: async () => ({ ok: true }),
        detectDrivers: () => ({ chromium: false, gecko: true, safari: false }),
      }
    );
    const after = await getAvailableApps({ config });
    assert.equal(after.length, 1);
    assert.equal(after[0].name, "firefox");
    assert.equal(after[0].driver, undefined);
  });

  it("excludes a browser whose driver fails the functional gate (Layer 2 preserved)", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "windows" } };
    await getAvailableApps({ config });
    await patchAppCache(config, [chromeDesc], {
      verify: async () => ({ ok: false, error: "did not validate" }),
      detectDrivers: () => ({ chromium: true, gecko: false, safari: false }),
    });
    assert.deepEqual(await getAvailableApps({ config }), []);
  });

  it("skips a browser whose appium driver package is absent (presence gate)", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "windows" } };
    await getAvailableApps({ config });
    await patchAppCache(config, [chromeDesc], {
      verify: async () => ({ ok: true }),
      detectDrivers: () => ({ chromium: false, gecko: false, safari: false }),
    });
    assert.deepEqual(await getAvailableApps({ config }), []);
  });

  it("fails open (invalidates the cache) when verification throws", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "windows" } };
    const primed = await getAvailableApps({ config });
    // Confirm the entry is cached (same reference on a hit).
    assert.strictEqual(await getAvailableApps({ config }), primed);
    await patchAppCache(config, [chromeDesc], {
      verify: async () => {
        throw new Error("boom");
      },
      detectDrivers: () => ({ chromium: true, gecko: false, safari: false }),
    });
    // The entry was deleted → next call re-probes into a NEW array.
    const after = await getAvailableApps({ config });
    assert.notStrictEqual(after, primed);
    assert.deepEqual(after, []);
  });

  it("merges into the existing cache entry without duplicating browsers", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "windows" } };
    await getAvailableApps({ config });
    await patchAppCache(config, [chromeDesc], {
      verify: async () => ({ ok: true }),
      detectDrivers: () => ({ chromium: true, gecko: false, safari: false }),
    });
    // A second patch for the same browser must not add a duplicate entry.
    await patchAppCache(config, [chromeDesc], {
      verify: async () => ({ ok: true }),
      detectDrivers: () => ({ chromium: true, gecko: false, safari: false }),
    });
    const after = await getAvailableApps({ config });
    assert.equal(after.filter((a) => a.name === "chrome").length, 1);
  });
});

describe("config.ts — getAvailableApps (empty cache dir)", function () {
  this.timeout(30000);

  it("returns [] when no browsers/drivers are installed and caches the result", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "windows" } };
    const apps = await getAvailableApps({ config });
    assert.deepEqual(apps, []);
    // Cache hit returns the identical array.
    const again = await getAvailableApps({ config });
    assert.strictEqual(again, apps);
  });

  it("exercises the mac Safari branch without a real Safari (defaults spawn fails on non-mac)", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "mac" } };
    // On a non-mac host `defaults` errors, so Safari is dropped and the result
    // is []. On the macOS CI cell Safari + its appium driver may actually be
    // present, so an app CAN surface — assert only the structural contract so
    // the mac branch is walked without baking in a host-specific outcome.
    const apps = await getAvailableApps({ config });
    assert.ok(Array.isArray(apps));
  });

  // Regression: tests resolved by the DOC_DETECTIVE_API orchestration path
  // arrive with resolvedTests.config as-is — it never passes through
  // setConfig(), so config.environment is never populated the way a locally
  // resolved run's config is. getAvailableApps must tolerate that instead of
  // throwing "Cannot read properties of undefined (reading 'platform')".
  it("does not throw when config.environment is absent (pre-resolved API config)", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir };
    const apps = await getAvailableApps({ config });
    assert.ok(Array.isArray(apps));
  });
});

describe("config.ts — getBrowserDiagnostics", function () {
  this.timeout(30000);

  function writeInstalled(cacheDir, record) {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(
      path.join(cacheDir, "installed.json"),
      JSON.stringify(record, null, 2),
      "utf8"
    );
  }

  // Appium drivers resolve only from <cacheDir>/runtime (ADR 01111), so a
  // test that wants a browser available seeds its driver there.
  function seedRuntimeDriver(cacheDir, name) {
    const runtimeDir = path.join(cacheDir, "runtime");
    const pkgDir = path.join(runtimeDir, "node_modules", name);
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(path.join(runtimeDir, "package.json"), "{}");
    fs.writeFileSync(
      path.join(pkgDir, "package.json"),
      JSON.stringify({ name, version: "1.0.0", main: "index.js" })
    );
    fs.writeFileSync(path.join(pkgDir, "index.js"), "");
  }

  it("reports all three browsers unavailable with an empty cache on non-mac", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "windows" } };
    const { browsers, detectionFailed } = await getBrowserDiagnostics({ config });
    assert.equal(detectionFailed, false);
    const byName = Object.fromEntries(browsers.map((b) => [b.name, b]));
    assert.equal(byName.chrome.available, false);
    assert.equal(byName.firefox.available, false);
    // Safari unsupported off mac, with the explanatory note.
    assert.equal(byName.safari.supported, false);
    assert.equal(byName.safari.available, false);
    assert.match(byName.safari.note, /only available on macOS/i);
  });

  it("marks chrome available when the browser + chromedriver record exists and the appium driver resolves", async function () {
    const cacheDir = trackedTmpDir();
    writeInstalled(cacheDir, {
      npmPackages: {},
      browsers: {
        chrome: { installedVersion: "124.0.0" },
        chromedriver: { installedVersion: "124.0.0" },
      },
    });
    seedRuntimeDriver(cacheDir, "appium-chromium-driver");
    const config = { cacheDir, environment: { platform: "windows" } };
    const { browsers } = await getBrowserDiagnostics({ config });
    const chrome = browsers.find((b) => b.name === "chrome");
    // With the driver in the runtime and both browser components recorded,
    // chrome is available and its component details echo the recorded versions.
    assert.equal(chrome.available, true);
    const browserComp = chrome.components.find((c) => c.label === "chrome browser");
    assert.equal(browserComp.installed, true);
    assert.equal(browserComp.detail, "124.0.0");
  });

  it("marks firefox available when firefox + geckodriver are recorded", async function () {
    const cacheDir = trackedTmpDir();
    writeInstalled(cacheDir, {
      npmPackages: {},
      browsers: {
        firefox: { installedVersion: "126.0" },
        geckodriver: { installedVersion: "0.34.0" },
      },
    });
    seedRuntimeDriver(cacheDir, "appium-geckodriver");
    const config = { cacheDir, environment: { platform: "windows" } };
    const { browsers } = await getBrowserDiagnostics({ config });
    const firefox = browsers.find((b) => b.name === "firefox");
    assert.equal(firefox.available, true);
  });

  it("walks the mac Safari branch (probeSafariVersion) when platform is mac", async function () {
    const cacheDir = trackedTmpDir();
    const config = { cacheDir, environment: { platform: "mac" } };
    const { browsers } = await getBrowserDiagnostics({ config });
    const safari = browsers.find((b) => b.name === "safari");
    assert.equal(safari.supported, true);
    // No note when supported.
    assert.equal(safari.note, undefined);
    // On a non-mac host the `defaults` probe errors -> Safari app reported
    // absent. On a real mac it may be present; either way the branch executes
    // and `available` is a boolean.
    assert.equal(typeof safari.available, "boolean");
    const appComp = safari.components.find((c) => c.label === "Safari app");
    assert.ok(appComp);
  });

  it("degrades to an empty record (detectionFailed false) when installed.json is corrupt", async function () {
    // readInstalledRecord never throws — a corrupt/unparseable file degrades
    // to an empty record internally, so getBrowserDiagnostics's defensive
    // try/catch around it does not fire. This locks that contract: a bad
    // record still produces a clean, all-unavailable diagnostic.
    const cacheDir = trackedTmpDir();
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, "installed.json"), "{ not json", "utf8");
    const config = { cacheDir, environment: { platform: "windows" } };
    const { detectionFailed, browsers } = await getBrowserDiagnostics({ config });
    assert.equal(detectionFailed, false);
    assert.equal(browsers.find((b) => b.name === "chrome").available, false);
  });
});

describe("config.ts — setConfig", function () {
  this.timeout(30000);

  const created = [];
  afterEach(function () {
    while (created.length) {
      const d = created.pop();
      try {
        fs.rmSync(d, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  });

  function tmp() {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "dd-setconfig-"));
    created.push(d);
    return d;
  }

  it("loads environment variables from a loadVariables file before validating", async function () {
    const dir = tmp();
    const envFile = path.join(dir, ".env");
    const varName = "DD_COV_TEST_VAR_" + Date.now();
    fs.writeFileSync(envFile, `${varName}=hello-from-env\n`, "utf8");
    try {
      const config = await setConfig({
        config: {
          logLevel: "silent",
          dryRun: true,
          input: ["./README.md"],
          loadVariables: envFile,
        },
      });
      assert.ok(config.environment);
      assert.equal(process.env[varName], "hello-from-env");
    } finally {
      delete process.env[varName];
    }
  });

  it("validates a minimal config, resolves environment + concurrentRunners on a dry run", async function () {
    const config = await setConfig({
      config: { logLevel: "silent", dryRun: true, input: ["./README.md"] },
    });
    assert.ok(config.environment);
    assert.ok(["mac", "linux", "windows"].includes(config.environment.platform));
    // dryRun short-circuits app detection.
    assert.deepEqual(config.environment.apps, []);
    assert.ok(config.concurrentRunners >= 1);
  });

  // ADR 01251: unset autoRecord resolves off in CI, and stays unset (lenient on)
  // elsewhere. An explicit value always wins.
  describe("autoRecord CI default", function () {
    let savedCI;
    beforeEach(function () {
      savedCI = process.env.CI;
    });
    afterEach(function () {
      if (savedCI === undefined) delete process.env.CI;
      else process.env.CI = savedCI;
    });
    const run = (extra = {}) =>
      setConfig({ config: { logLevel: "silent", dryRun: true, input: ["./README.md"], ...extra } });

    it("turns an unset autoRecord off in CI", async function () {
      process.env.CI = "true";
      assert.equal((await run()).autoRecord, false);
    });
    it("leaves an unset autoRecord unset outside CI", async function () {
      delete process.env.CI;
      assert.equal((await run()).autoRecord, undefined);
    });
    it("keeps an explicit autoRecord in CI and out", async function () {
      for (const ci of ["true", undefined]) {
        if (ci === undefined) delete process.env.CI;
        else process.env.CI = ci;
        assert.equal((await run({ autoRecord: true })).autoRecord, true);
        assert.equal((await run({ autoRecord: false })).autoRecord, false);
      }
    });
  });

  it("throws on an invalid config object", async function () {
    await assert.rejects(
      () =>
        setConfig({
          config: { logLevel: "silent", concurrentRunners: "not-a-number-or-bool-or-int" },
        }),
      /Couldn't load the config: it isn't valid\.\nconcurrentRunners: must be auto/
    );
  });

  it("expands string fileType keywords into their default objects", async function () {
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        fileTypes: ["markdown"],
      },
    });
    assert.equal(typeof config.fileTypes[0], "object");
    assert.equal(config.fileTypes[0].name, "markdown");
  });

  it("expands fileType keywords from common's default table", async function () {
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        fileTypes: ["markdown", "asciidoc", "html", "dita", "rst", "gherkin"],
      },
    });
    assert.deepEqual(config.fileTypes, [
      defaultFileTypes.markdown,
      defaultFileTypes.asciidoc,
      defaultFileTypes.html,
      defaultFileTypes.dita,
      defaultFileTypes.rst,
      defaultFileTypes.gherkin,
    ]);
  });

  it("detects capitalized typing instructions in Markdown", async function () {
    const config = await setConfig({
      config: { logLevel: "silent", dryRun: true, input: ["./README.md"], fileTypes: ["markdown"] },
    });
    const typeText = config.fileTypes[0].markup.find((markup) => markup.name === "typeText");
    const pattern = new RegExp(typeText.regex[0]);
    assert.equal(pattern.exec('Type "hello" in the box.')?.[1], "hello");
    assert.equal(pattern.exec('Press "Enter" to search.')?.[1], "Enter");
    assert.equal(pattern.exec('then type "kittens" here.')?.[1], "kittens");
  });

  it("gives each run its own copy of a default fileType", async function () {
    const options = () => ({
      config: { logLevel: "silent", dryRun: true, input: ["./README.md"], fileTypes: ["markdown"] },
    });
    const before = JSON.stringify(defaultFileTypes.markdown);
    const first = await setConfig(options());
    first.fileTypes[0].markup.length = 0;
    const second = await setConfig(options());
    assert.ok(second.fileTypes[0].markup.length > 0, "a later run still gets the default markup");
    assert.equal(JSON.stringify(defaultFileTypes.markdown), before);
  });

  it("leaves the caller's config and fileType objects unchanged", async function () {
    const fileType = {
      extends: "markdown",
      extensions: ["mdextra"],
      inlineStatements: { in: ["comment"], step: "CUSTOMSTEP" },
      markup: [{ name: "brandNew", regex: "X", actions: ["find"] }],
    };
    const varName = "DD_COV_UNMUTATED_" + Date.now();
    process.env[varName] = "./README.md";
    const input = { logLevel: "silent", dryRun: true, input: [`$${varName}`], beforeAny: "", fileTypes: [fileType] };
    const snapshot = structuredClone(input);
    try {
      const first = await setConfig({ config: input });
      assert.deepEqual(first.input, ["./README.md"]);
      assert.deepEqual(input, snapshot);
      const second = await setConfig({ config: input });
      assert.deepEqual(second.fileTypes, first.fileTypes);
    } finally {
      delete process.env[varName];
    }
  });

  it("names an unknown fileType string, should the schema and the table drift", function () {
    assert.throws(() => fileTypeObject("not-a-filetype"), /Unknown fileType "not-a-filetype"/);
    const markdown = fileTypeObject("markdown");
    assert.notEqual(markdown, defaultFileTypes.markdown);
    assert.deepEqual(markdown, defaultFileTypes.markdown);
    const custom = { name: "x", extensions: ["x"] };
    assert.equal(fileTypeObject(custom), custom);
  });

  it("rejects an unknown fileType keyword string at the schema layer", async function () {
    // AJV's config_v3 enum guard fires before setConfig's own
    // defaultFileTypes[fileType] undefined check, so an unknown fileType
    // string surfaces as a "Couldn't load the config" schema error.
    await assert.rejects(
      () =>
        setConfig({
          config: {
            logLevel: "silent",
            dryRun: true,
            input: ["./README.md"],
            fileTypes: ["totally-not-a-filetype"],
          },
        }),
      /Couldn't load the config: it isn't valid\.\nfileTypes\[0\]: must be one of markdown, asciidoc, html, dita/
    );
  });

  it("normalizes an empty-string beforeAll/afterAll to an empty array", async function () {
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        beforeAll: "",
        afterAll: "",
      },
    });
    assert.deepEqual(config.beforeAll, []);
    assert.deepEqual(config.afterAll, []);
  });

  it("wraps non-empty string beforeAll/afterAll/input into arrays", async function () {
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: "./README.md",
        beforeAll: "./setup.json",
        afterAll: "./cleanup.json",
      },
    });
    assert.deepEqual(config.input, ["./README.md"]);
    assert.deepEqual(config.beforeAll, ["./setup.json"]);
    assert.deepEqual(config.afterAll, ["./cleanup.json"]);
  });

  // #1352: a missing config-level loadVariables file used to be skipped
  // silently, leaving every $VAR unset with no sign of why.
  it("warns with the full path when the config loadVariables file doesn't exist", async function () {
    const missing = path.join(os.tmpdir(), `dd-missing-${process.pid}.env`);
    const { lines } = await captureConsoleError(() =>
      setConfig({
        config: { logLevel: "warning", dryRun: true, input: "./README.md", loadVariables: missing },
      })
    );
    const warnings = lines.filter((line) => /loadVariables/.test(line));
    assert.deepEqual(warnings, [
      `Warning: Couldn't load variables from ${path.resolve(missing)} (config \`loadVariables\`): The file doesn't exist.`,
    ]);
  });

  // ADR 01169: beforeAny is a deprecated alias for beforeAll.
  it("renames a deprecated beforeAny to beforeAll and warns once", async function () {
    const { result: config, lines } = await captureConsoleError(() =>
      setConfig({
        config: { logLevel: "warning", dryRun: true, input: "./README.md", beforeAny: "./setup.json" },
      })
    );
    assert.deepEqual(config.beforeAll, ["./setup.json"]);
    assert.equal("beforeAny" in config, false);
    const warnings = lines.filter((line) => /beforeAny/.test(line));
    assert.deepEqual(warnings, ["Warning: `beforeAny` is deprecated. Rename it to `beforeAll`."]);
  });

  // The runner reads only the config it's given (ADR 01152), so a DOC_DETECTIVE
  // override doesn't reach it. The CLI renames and merges each source; see
  // "beforeAll in the CLI config" in cli-output-units.
  it("renames the given config's beforeAny and ignores DOC_DETECTIVE", async function () {
    const saved = process.env.DOC_DETECTIVE;
    process.env.DOC_DETECTIVE = JSON.stringify({ config: { beforeAll: "./b.json" } });
    let config;
    let lines;
    try {
      ({ result: config, lines } = await captureConsoleError(() =>
        setConfig({
          config: { logLevel: "warning", dryRun: true, input: "./README.md", beforeAny: "./a.json" },
        })
      ));
    } finally {
      if (saved === undefined) delete process.env.DOC_DETECTIVE;
      else process.env.DOC_DETECTIVE = saved;
    }
    assert.deepEqual(config.beforeAll, ["./a.json"]);
    assert.equal("beforeAny" in config, false);
    assert.equal(lines.filter((line) => /beforeAny/.test(line)).length, 1);
  });

  it("treats a null beforeAny as absent, and drops it", function () {
    const warn = sinon.spy();
    const source = { beforeAny: null };
    const other = { beforeAll: "./a.json", beforeAny: null };
    renameDeprecatedConfigKeys([source, other], warn);
    assert.deepEqual(source, {});
    assert.deepEqual(other, { beforeAll: "./a.json" });
    assert.equal(warn.callCount, 0);
  });

  it("renames beforeAny in every source that uses it, and warns once", function () {
    const warn = sinon.spy();
    const file = { beforeAny: "./file.json" };
    const env = { beforeAny: "./env.json" };
    renameDeprecatedConfigKeys([file, env], warn);
    assert.deepEqual(file, { beforeAll: "./file.json" });
    assert.deepEqual(env, { beforeAll: "./env.json" });
    assert.equal(warn.callCount, 1);
  });

  // The deprecated `debug` key does nothing, so it's dropped with one warning (ADR 01308).
  it("drops debug from every source that sets it, and warns once", function () {
    const warn = sinon.spy();
    const file = { debug: true };
    const env = { debug: "stepThrough" };
    renameDeprecatedConfigKeys([file, env], warn);
    assert.deepEqual(file, {});
    assert.deepEqual(env, {});
    assert.equal(warn.callCount, 1);
    assert.equal(warn.firstCall.args[0], "`debug` is deprecated and does nothing. Remove it.");
  });

  it("warns about debug: false too", function () {
    const warn = sinon.spy();
    const source = { debug: false };
    renameDeprecatedConfigKeys([source], warn);
    assert.deepEqual(source, {});
    assert.equal(warn.callCount, 1);
  });

  // Validation coerces these to booleans, so they count as set.
  it("drops and warns about values validation coerces to a boolean", function () {
    for (const debug of ["true", "false", 1, 0]) {
      const warn = sinon.spy();
      const source = { debug };
      renameDeprecatedConfigKeys([source], warn);
      assert.deepEqual(source, {}, String(debug));
      assert.equal(warn.callCount, 1, String(debug));
    }
  });

  it("treats a null debug as absent, and drops it", function () {
    const warn = sinon.spy();
    const source = { debug: null };
    renameDeprecatedConfigKeys([source], warn);
    assert.deepEqual(source, {});
    assert.equal(warn.callCount, 0);
  });

  // The schema allows only a boolean or "stepThrough", so a bad value still fails validation.
  it("keeps an invalid debug value, so validation still rejects it", async function () {
    const warn = sinon.spy();
    for (const debug of [42, "banana"]) {
      const source = { debug };
      renameDeprecatedConfigKeys([source], warn);
      assert.deepEqual(source, { debug });
    }
    assert.equal(warn.callCount, 0);
    await assert.rejects(
      setConfig({ config: { logLevel: "silent", dryRun: true, input: "./README.md", debug: 42 } }),
      /debug/
    );
  });

  it("warns about beforeAny and debug separately", function () {
    const warn = sinon.spy();
    renameDeprecatedConfigKeys([{ beforeAny: "./a.json", debug: true }], warn);
    assert.equal(warn.callCount, 2);
  });

  it("warns once on stderr when the runner's config sets debug", async function () {
    const { result: config, lines } = await captureConsoleError(() =>
      setConfig({
        config: { logLevel: "warning", dryRun: true, input: "./README.md", debug: true, beforeAny: "./a.json" },
      })
    );
    assert.equal("debug" in config, false);
    assert.equal(lines.filter((line) => /`debug` is deprecated/.test(line)).length, 1);
    assert.equal(lines.filter((line) => /`beforeAny` is deprecated/.test(line)).length, 1);
  });

  it("accepts beforeAll beside a null beforeAny", async function () {
    const config = await setConfig({
      config: { logLevel: "silent", dryRun: true, input: "./README.md", beforeAll: "./a.json", beforeAny: null },
    });
    assert.equal("beforeAny" in config, false);
    assert.ok(config.beforeAll);
  });

  it("treats a null beforeAll as absent when beforeAny is set", function () {
    const warn = sinon.spy();
    const source = { beforeAll: null, beforeAny: "./x.json" };
    renameDeprecatedConfigKeys([source], warn);
    assert.deepEqual(source, { beforeAll: "./x.json" });
    assert.equal(warn.callCount, 1);
  });

  it("doesn't warn about beforeAny when the config is silent", async function () {
    const { result: config, lines } = await captureConsoleError(() =>
      setConfig({
        config: { logLevel: "silent", dryRun: true, input: "./README.md", beforeAny: "./a.json" },
      })
    );
    assert.deepEqual(config.beforeAll, ["./a.json"]);
    assert.deepEqual(lines.filter((line) => /beforeAny/.test(line)), []);
  });

  it("rejects a config that sets both beforeAll and beforeAny", async function () {
    await assert.rejects(
      setConfig({
        config: { logLevel: "silent", dryRun: true, input: "./README.md", beforeAll: "./a.json", beforeAny: "./b.json" },
      }),
      { message: "Couldn't load the config: set `beforeAll` or `beforeAny`, not both." }
    );
  });

  it("ends the both-set error with the schema's own message", async function () {
    const schemaMessage = schemas.config_v3.errorMessage.not;
    assert.equal(typeof schemaMessage, "string");
    await assert.rejects(
      setConfig({
        config: { logLevel: "silent", dryRun: true, input: "./README.md", beforeAll: "./a.json", beforeAny: "./b.json" },
      }),
      (error) => error.message === `Couldn't load the config: ${schemaMessage}`
    );
  });

  it("normalizes a custom object fileType's string inlineStatements and markup regex into arrays", async function () {
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        fileTypes: [
          {
            name: "custom",
            extensions: ["cst"],
            inlineStatements: {
              testStart: "STARTRE",
              testEnd: "ENDRE",
              ignoreStart: "IGSTART",
              ignoreEnd: "IGEND",
              step: "STEPRE",
            },
            markup: [{ name: "m", regex: "FOO", actions: ["find"] }],
          },
        ],
      },
    });
    const ft = config.fileTypes[0];
    assert.deepEqual(ft.inlineStatements.testStart, ["STARTRE"]);
    assert.deepEqual(ft.inlineStatements.testEnd, ["ENDRE"]);
    assert.deepEqual(ft.inlineStatements.ignoreStart, ["IGSTART"]);
    assert.deepEqual(ft.inlineStatements.ignoreEnd, ["IGEND"]);
    assert.deepEqual(ft.inlineStatements.step, ["STEPRE"]);
    assert.deepEqual(ft.markup[0].regex, ["FOO"]);
  });

  it("merges a fileType that extends a known default definition", async function () {
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        fileTypes: [
          {
            extends: "markdown",
            extensions: ["mdextra"],
            inlineStatements: { step: ["CUSTOMSTEP"] },
            markup: [{ name: "brandNew", regex: ["X"], actions: ["find"] }],
          },
        ],
      },
    });
    const ft = config.fileTypes[0];
    // name inherited from the extended definition.
    assert.equal(ft.name, "markdown");
    // extensions are unioned (markdown's + the custom one).
    assert.ok(ft.extensions.includes("md"));
    assert.ok(ft.extensions.includes("mdextra"));
    // custom step merged with inherited steps.
    assert.ok(ft.inlineStatements.step.includes("CUSTOMSTEP"));
    // the brand-new markup entry survives and inherited markup is appended.
    const names = ft.markup.map((m) => m.name);
    assert.ok(names.includes("brandNew"));
    assert.ok(names.includes("findOnscreenText"));
  });

  it("keeps statement containers and selector definitions through extends", async function () {
    const container = { element: { tag: ["meta"] }, value: "attributes.content" };
    const selector = { name: "runBash", codeBlock: "bash", actions: [{ runShell: "$1" }] };
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        fileTypes: [{ extends: "markdown", inlineStatements: { in: ["comment", container] }, markup: [selector] }],
      },
    });
    const ft = config.fileTypes[0];
    // The built-in's "comment" container and this one, once each.
    assert.deepEqual(ft.inlineStatements.in, ["comment", container]);
    assert.deepEqual(ft.markup[0], selector);
  });

  it("inherits the built-in's statement containers through extends", async function () {
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        fileTypes: [{ extends: "dita", inlineStatements: { step: ["STEP (.*)"] } }],
      },
    });
    const ft = config.fileTypes[0];
    assert.equal(ft.inlineStatements.in[0], "comment");
    assert.equal(ft.inlineStatements.in[1].element.tag[0], "data");
    assert.deepEqual(ft.inlineStatements.step, ["STEP (.*)"]);
  });

  it("normalizes a string includeStatements to an array, with and without extends", async function () {
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        fileTypes: [
          { extends: "markdown", includeStatements: "\\{% include \"([^\"]+)\" %\\}" },
          { name: "rst", extensions: ["rst"], includeStatements: ["^\\.\\. include:: (\\S+)"] },
        ],
      },
    });
    assert.deepEqual(config.fileTypes[0].includeStatements, ['\\{% include "([^"]+)" %\\}']);
    assert.deepEqual(config.fileTypes[1].includeStatements, ["^\\.\\. include:: (\\S+)"]);
    assert.equal(config.resolveIncludes, true);
  });

  it("extends a default definition when the extending fileType omits inlineStatements and markup", async function () {
    // Exercises the `fileType.inlineStatements === undefined` init branch and
    // the `fileType.markup = fileType.markup || []` init branch during merge.
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        fileTypes: [{ extends: "markdown", extensions: ["mdbare"] }],
      },
    });
    const ft = config.fileTypes[0];
    assert.equal(ft.name, "markdown");
    // inlineStatements were initialized and populated from the parent.
    assert.deepEqual(ft.inlineStatements.in, ["comment"]);
    // markup array initialized and populated from the parent.
    assert.ok(Array.isArray(ft.markup));
    assert.ok(ft.markup.some((m) => m.name === "findOnscreenText"));
    assert.ok(ft.extensions.includes("mdbare"));
  });

  it("normalizes a string `extensions` to an array, with and without `extends`", async function () {
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        fileTypes: [
          { name: "cjs", extensions: "cjs", runShell: "node $1" },
          { extends: "markdown", extensions: "mdbare" },
        ],
      },
    });
    assert.deepEqual(config.fileTypes[0].extensions, ["cjs"]);
    // Not spread into characters on merge.
    assert.equal(config.fileTypes[1].extensions.at(-1), "mdbare");
    assert.ok(!config.fileTypes[1].extensions.includes("m"));
  });

  it("rejects a fileType that extends an unknown definition", async function () {
    await assert.rejects(
      () =>
        setConfig({
          config: {
            logLevel: "silent",
            dryRun: true,
            input: ["./README.md"],
            fileTypes: [{ extends: "nope-nope", extensions: ["z"] }],
          },
        }),
      /fileTypes\[0\]\.extends: must be one of markdown, asciidoc, html, dita, rst, gherkin \(got "nope-nope"\)\./
    );
  });

  it("ignores DOC_DETECTIVE, which only the CLI reads (ADR 01165)", async function () {
    process.env.DOC_DETECTIVE = JSON.stringify({ config: { concurrentRunners: 3 }, container: "x" });
    const config = await setConfig({
      config: { logLevel: "silent", dryRun: true, input: ["./README.md"] },
    });
    assert.equal(config.concurrentRunners, 1);
  });

  it("loads an OpenAPI description into config.integrations.openApi", async function () {
    const dir = tmp();
    const oapi = path.join(dir, "api.json");
    fs.writeFileSync(
      oapi,
      JSON.stringify({ openapi: "3.0.0", info: { title: "T", version: "1.0.0" }, paths: {} }),
      "utf8"
    );
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        integrations: { openApi: [{ name: "api", descriptionPath: oapi }] },
      },
    });
    assert.equal(config.integrations.openApi.length, 1);
    assert.ok(config.integrations.openApi[0].definition);
  });

  it("drops an OpenAPI integration whose description fails to load", async function () {
    const dir = tmp();
    const config = await setConfig({
      config: {
        logLevel: "silent",
        dryRun: true,
        input: ["./README.md"],
        integrations: {
          openApi: [{ name: "bad", descriptionPath: path.join(dir, "missing.json") }],
        },
      },
    });
    assert.deepEqual(config.integrations.openApi, []);
  });

  it("performs real app detection (not dry run) against an empty tmp cache", async function () {
    const cacheDir = tmp();
    const config = await setConfig({
      config: {
        logLevel: "silent",
        input: ["./README.md"],
        cacheDir,
      },
    });
    // Exercises the non-dry-run getAvailableApps path with an empty cache. On
    // most hosts this yields [], but the macOS CI cell may surface a system
    // Safari, so assert only that detection ran and produced an array.
    assert.ok(Array.isArray(config.environment.apps));
  });
});
