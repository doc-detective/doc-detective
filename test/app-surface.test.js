// Unit tests for the pure native-app-surface helpers (phase A1 of
// docs/design/native-app-surfaces.md): app-identifier classification, default
// surface naming, native-selector escape-hatch classification, and the UIA
// (Windows) semantic-locator mapping. Everything here is pure — no driver, no
// fs, no env.
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { getRuntimeDir } from "../dist/runtime/cacheDir.js";
import {
  classifyAppIdentifier,
  defaultAppSurfaceName,
  classifyNativeSelector,
  buildUiaLocator,
  buildAxLocator,
  buildUiAutomator2Locator,
  createAppSessionState,
  appSurfacePreflight,
  probeMacAccessibility,
  probeIosToolchain,
  isAppDriverRequired,
  stepTargetsAppSurface,
  resolveAppSurfaceRef,
  ensureAppForeground,
  startAppSurface,
  buildAppLocator,
  findAppElement,
  findAppElements,
  closeAppSurface,
  teardownAppSession,
  createAppServerPool,
  snapshotAppServerDescendants,
  reapConsoleOrphans,
  listWindowsDescendantPids,
  invalidateStaleAppiumManifest,
  listTopLevelWindows,
  probeRunningMacApp,
  APP_DRIVER_PLATFORMS,
} from "../dist/core/tests/appSurface.js";

describe("android buildCapabilities appWaitActivity (ADR 01280)", function () {
  const build = (descriptor) =>
    APP_DRIVER_PLATFORMS.android.buildCapabilities(descriptor, descriptor.app, {});

  it("waits for any of the app's activities when no activity is given", function () {
    // Chrome opens a first-run activity, not its launcher activity; the
    // session must still count as started.
    const caps = build({ app: "com.android.chrome" });
    assert.equal(caps["appium:appWaitActivity"], "*");
  });

  it("leaves appWaitActivity to the driver when an activity is given", function () {
    const caps = build({ app: "com.example", activity: ".Main" });
    assert.equal(caps["appium:appActivity"], ".Main");
    assert.equal(caps["appium:appWaitActivity"], undefined);
  });
});

describe("classifyAppIdentifier", function () {
  it("classifies absolute and relative paths", function () {
    assert.equal(classifyAppIdentifier("C:\\Windows\\notepad.exe"), "path");
    assert.equal(classifyAppIdentifier("C:/Windows/notepad.exe"), "path");
    assert.equal(classifyAppIdentifier("/Applications/Calculator.app"), "path");
    assert.equal(classifyAppIdentifier("./build/MyApp.exe"), "path");
  });

  it("classifies UWP AUMIDs by the ! separator", function () {
    assert.equal(
      classifyAppIdentifier("Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"),
      "aumid"
    );
  });

  it("classifies reverse-DNS identifiers (bundle/package/desktop-file ids)", function () {
    assert.equal(classifyAppIdentifier("com.apple.TextEdit"), "id");
    assert.equal(classifyAppIdentifier("org.gnome.TextEditor"), "id");
  });

  it("treats a bare token as a path (relative executable)", function () {
    assert.equal(classifyAppIdentifier("notepad.exe"), "path");
    assert.equal(classifyAppIdentifier("notepad"), "path");
  });
});

describe("defaultAppSurfaceName", function () {
  it("uses the executable basename without extension for paths", function () {
    assert.equal(defaultAppSurfaceName("C:\\Windows\\notepad.exe"), "notepad");
    assert.equal(
      defaultAppSurfaceName("/Applications/Calculator.app"),
      "Calculator"
    );
    assert.equal(defaultAppSurfaceName("./build/MyApp.exe"), "MyApp");
  });

  it("uses the final dot-segment for reverse-DNS ids", function () {
    assert.equal(defaultAppSurfaceName("com.apple.TextEdit"), "TextEdit");
  });

  it("uses the package family name's app token for AUMIDs", function () {
    assert.equal(
      defaultAppSurfaceName("Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"),
      "WindowsCalculator"
    );
  });

  it("falls back to the identifier itself when nothing better exists", function () {
    assert.equal(defaultAppSurfaceName("notepad"), "notepad");
  });
});

describe("classifyNativeSelector", function () {
  it("classifies XPath by // or ( prefix", function () {
    assert.equal(classifyNativeSelector('//Button[@Name="Save"]'), "xpath");
    assert.equal(
      classifyNativeSelector('(//Button)[last()]'),
      "xpath"
    );
  });

  it("classifies absolute positional XPaths (the recorder's /*/… form) as XPath (ADR 01280)", function () {
    assert.equal(classifyNativeSelector("/*/*[1]/*[2]"), "xpath");
    assert.equal(classifyNativeSelector("/hierarchy/android.widget.FrameLayout"), "xpath");
  });

  it("classifies ~ prefixed selectors as accessibility ids", function () {
    assert.equal(classifyNativeSelector("~SaveButton"), "accessibilityId");
  });

  it("classifies everything else as CSS (browser-only; caller rejects on app surfaces)", function () {
    assert.equal(classifyNativeSelector("#save"), "css");
    assert.equal(classifyNativeSelector("button.primary"), "css");
  });
});

describe("buildUiaLocator", function () {
  it("maps a lone elementId to the accessibility id strategy (AutomationId fast path)", function () {
    assert.deepEqual(buildUiaLocator({ elementId: "SaveButton" }), {
      strategy: "accessibility id",
      value: "SaveButton",
    });
  });

  it("maps elementText to an XPath @Name match", function () {
    assert.deepEqual(buildUiaLocator({ elementText: "Save" }), {
      strategy: "xpath",
      value: '//*[@Name="Save"]',
    });
  });

  it("ANDs combined semantic criteria into one XPath", function () {
    assert.deepEqual(
      buildUiaLocator({ elementId: "SaveButton", elementText: "Save" }),
      {
        strategy: "xpath",
        value: '//*[@AutomationId="SaveButton" and @Name="Save"]',
      }
    );
  });

  it("maps elementAria role+name to a ControlType tag with @Name", function () {
    assert.deepEqual(
      buildUiaLocator({ elementAria: { role: "button", name: "Save" } }),
      {
        strategy: "xpath",
        value: '//Button[@Name="Save"]',
      }
    );
  });

  it("maps a role-only elementAria to a bare ControlType tag", function () {
    assert.deepEqual(buildUiaLocator({ elementAria: { role: "button" } }), {
      strategy: "xpath",
      value: "//Button",
    });
  });

  it("escapes double quotes in values", function () {
    const { value } = buildUiaLocator({ elementText: 'Say "hi"' });
    assert.equal(value.includes('concat('), true);
  });

  it("returns null for criteria with no UIA mapping", function () {
    assert.equal(buildUiaLocator({}), null);
    assert.equal(buildUiaLocator({ elementClass: "x" }), null);
  });
});

describe("buildAxLocator", function () {
  it("maps a lone elementId to the accessibility id strategy (AXIdentifier fast path)", function () {
    assert.deepEqual(buildAxLocator({ elementId: "saveButton" }), {
      strategy: "accessibility id",
      value: "saveButton",
    });
    assert.deepEqual(buildAxLocator({ elementTestId: "saveButton" }), {
      strategy: "accessibility id",
      value: "saveButton",
    });
  });

  it("maps elementText to an XPath matching title OR label OR value", function () {
    // macOS controls split their visible text across AXTitle (buttons),
    // label (static text), and AXValue (text views, the Calculator display),
    // so the pragmatic contract matches any of them — CI-verified against
    // real apps in phase A2.
    assert.deepEqual(buildAxLocator({ elementText: "Save" }), {
      strategy: "xpath",
      value: '//*[@title="Save" or @label="Save" or @value="Save"]',
    });
  });

  it("ANDs combined semantic criteria into one XPath", function () {
    assert.deepEqual(
      buildAxLocator({ elementId: "saveButton", elementText: "Save" }),
      {
        strategy: "xpath",
        value:
          '//*[@identifier="saveButton" and (@title="Save" or @label="Save" or @value="Save")]',
      }
    );
  });

  it("maps elementAria role+name to an XCUIElementType tag with title/label", function () {
    assert.deepEqual(
      buildAxLocator({ elementAria: { role: "button", name: "Save" } }),
      {
        strategy: "xpath",
        value: '//XCUIElementTypeButton[@title="Save" or @label="Save"]',
      }
    );
  });

  it("maps a role-only elementAria to a bare XCUIElementType tag", function () {
    assert.deepEqual(buildAxLocator({ elementAria: { role: "button" } }), {
      strategy: "xpath",
      value: "//XCUIElementTypeButton",
    });
  });

  it("maps the aria-ish role names onto XCUIElementType tags", function () {
    const cases = [
      ["textbox", "XCUIElementTypeTextField"],
      ["text", "XCUIElementTypeStaticText"],
      ["checkbox", "XCUIElementTypeCheckBox"],
      ["menuitem", "XCUIElementTypeMenuItem"],
      ["window", "XCUIElementTypeWindow"],
    ];
    for (const [role, tag] of cases) {
      assert.deepEqual(buildAxLocator({ elementAria: { role } }), {
        strategy: "xpath",
        value: `//${tag}`,
      });
    }
    // Unknown roles pass through capitalized so new element types work
    // without a table update (XCUIElementTypeImage exists, for example).
    assert.deepEqual(buildAxLocator({ elementAria: { role: "image" } }), {
      strategy: "xpath",
      value: "//XCUIElementTypeImage",
    });
  });

  it("treats a string elementAria as a name-only match (no value — a name is not a value)", function () {
    assert.deepEqual(buildAxLocator({ elementAria: "Save" }), {
      strategy: "xpath",
      value: '//*[@title="Save" or @label="Save"]',
    });
  });

  it("escapes double quotes in values", function () {
    const { value } = buildAxLocator({ elementText: 'Say "hi"' });
    assert.equal(value.includes("concat("), true);
  });

  it("returns null for criteria with no AX mapping", function () {
    assert.equal(buildAxLocator({}), null);
    assert.equal(buildAxLocator({ elementClass: "x" }), null);
  });
});

describe("buildUiAutomator2Locator", function () {
  it("maps a lone fully-qualified elementId to the `id` strategy (resource-id, NOT accessibility id)", function () {
    // Critical A3b correction: on UiAutomator2 the WebDriver "accessibility id"
    // strategy is content-desc, so a lone resource-id must use the `id`
    // strategy. A `pkg:id/name` value is matched as-is (no auto-prefix).
    assert.deepEqual(buildUiAutomator2Locator({ elementId: "com.app:id/save_button" }), {
      strategy: "id",
      value: "com.app:id/save_button",
    });
    assert.deepEqual(buildUiAutomator2Locator({ elementTestId: "com.app:id/save_button" }), {
      strategy: "id",
      value: "com.app:id/save_button",
    });
  });

  it("maps a lone bare elementId to a resource-id XPath matching it exactly or as a package-scoped short name (ADR 01280)", function () {
    // The `id` strategy auto-prefixes the app package, so a WebView element's
    // bare resource-id (`username-input`) never matched. The XPath matches the
    // bare id and still matches the short form of a native `pkg:id/name`.
    const expected = {
      strategy: "xpath",
      value:
        '//*[@resource-id="save_button" or substring(@resource-id, string-length(@resource-id) - 14)=":id/save_button"]',
    };
    assert.deepEqual(buildUiAutomator2Locator({ elementId: "save_button" }), expected);
    assert.deepEqual(buildUiAutomator2Locator({ elementTestId: "save_button" }), expected);
  });

  it("maps elementText to an XPath @text match", function () {
    assert.deepEqual(buildUiAutomator2Locator({ elementText: "Save" }), {
      strategy: "xpath",
      value: '//*[@text="Save"]',
    });
  });

  it("maps elementAria.name to @content-desc (distinct from @text)", function () {
    assert.deepEqual(buildUiAutomator2Locator({ elementAria: "Save" }), {
      strategy: "xpath",
      value: '//*[@content-desc="Save"]',
    });
  });

  it("combines resource-id + text into one XPath (@resource-id, not id-strategy)", function () {
    assert.deepEqual(
      buildUiAutomator2Locator({ elementId: "com.app:id/save", elementText: "Save" }),
      {
        strategy: "xpath",
        value: '//*[@resource-id="com.app:id/save" and @text="Save"]',
      }
    );
  });

  it("coexists elementText (@text) and elementAria.name (@content-desc) — different attributes", function () {
    // Unlike Windows/macOS (one accessible-name attribute), these are distinct
    // on Android, so both apply — no conflict.
    assert.deepEqual(
      buildUiAutomator2Locator({ elementText: "Save", elementAria: "Persist" }),
      {
        strategy: "xpath",
        value: '//*[@text="Save" and @content-desc="Persist"]',
      }
    );
  });

  it("maps elementAria.role to a widget class tag", function () {
    assert.deepEqual(
      buildUiAutomator2Locator({ elementAria: { role: "button", name: "Save" } }),
      {
        strategy: "xpath",
        value: '//android.widget.Button[@content-desc="Save"]',
      }
    );
    assert.deepEqual(buildUiAutomator2Locator({ elementAria: { role: "textbox" } }), {
      strategy: "xpath",
      value: "//android.widget.EditText",
    });
  });

  it("returns null for criteria with no UiAutomator2 mapping", function () {
    assert.equal(buildUiAutomator2Locator({}), null);
    assert.equal(buildUiAutomator2Locator({ elementClass: "x" }), null);
  });
});

// --- runtime helpers (hermetic: injected deps, fake drivers, temp dirs) ---

describe("isAppDriverRequired / stepTargetsAppSurface", function () {
  it("counts startSurface steps and object-form app surfaces", function () {
    assert.equal(
      isAppDriverRequired({ test: { steps: [{ startSurface: { app: "x" } }] } }),
      true
    );
    assert.equal(
      isAppDriverRequired({
        test: { steps: [{ find: { elementText: "a", surface: { app: "x" } } }] },
      }),
      true
    );
    assert.equal(
      isAppDriverRequired({
        test: { steps: [{ goTo: "https://example.com" }] },
      }),
      false
    );
    assert.equal(isAppDriverRequired({ test: {} }), false);
  });

  it("ignores browser/process startSurface descriptors (Phase 6 narrowing)", function () {
    // A browser- or process-only startSurface must not trigger the app
    // preflight (Appium server + native driver install probe).
    assert.equal(
      isAppDriverRequired({
        test: { steps: [{ startSurface: { browser: "chrome" } }] },
      }),
      false
    );
    assert.equal(
      isAppDriverRequired({
        test: { steps: [{ startSurface: { process: "node", name: "repl" } }] },
      }),
      false
    );
    // The parallel array form counts only when a descriptor is an app.
    assert.equal(
      isAppDriverRequired({
        test: {
          steps: [
            { startSurface: [{ browser: "chrome" }, { app: "com.example.x" }] },
          ],
        },
      }),
      true
    );
    assert.equal(
      isAppDriverRequired({
        test: {
          steps: [
            {
              startSurface: [
                { browser: "chrome" },
                { process: "node", name: "repl" },
              ],
            },
          ],
        },
      }),
      false
    );
  });

  it("does not count string surfaces or browser surfaces", function () {
    assert.equal(
      stepTargetsAppSurface({ find: { elementText: "a", surface: "chrome" } }),
      false
    );
    assert.equal(
      stepTargetsAppSurface({
        find: { elementText: "a", surface: { browser: "chrome" } },
      }),
      false
    );
    assert.equal(stepTargetsAppSurface(null), false);
  });
});

describe("resolveAppSurfaceRef", function () {
  it("resolves object refs against the registry and errors on unknown names", function () {
    const appSession = createAppSessionState();
    appSession.surfaces.set("calc", { name: "calc", appId: "x", driver: {} });
    const hit = resolveAppSurfaceRef({ app: "calc", window: -1 }, appSession);
    assert.equal(hit.entry.name, "calc");
    assert.equal(hit.window, -1);
    const miss = resolveAppSurfaceRef({ app: "nope" }, appSession);
    assert.match(miss.error, /No app surface named "nope"/);
  });

  it("resolves bare strings only when registered, and never without a session", function () {
    const appSession = createAppSessionState();
    appSession.surfaces.set("calc", { name: "calc", appId: "x", driver: {} });
    assert.equal(resolveAppSurfaceRef("calc", appSession).entry.name, "calc");
    assert.equal(resolveAppSurfaceRef("web", appSession), null);
    assert.equal(resolveAppSurfaceRef({ app: "calc" }, undefined), null);
  });
});

describe("buildAppLocator", function () {
  it("refuses elementText.semanticMatch, which works in browsers only (ADR 01314)", function () {
    for (const platform of ["windows", "mac", "android", "ios"]) {
      assert.deepEqual(buildAppLocator({ elementId: "reply", elementText: { semanticMatch: "Says hi." } }, platform), {
        error: "Couldn't find an element: `elementText.semanticMatch` works in browsers only.",
      });
    }
  });

  it("passes through native selectors and rejects CSS", function () {
    assert.deepEqual(buildAppLocator({ selector: '//Edit[@Name="x"]' }), {
      strategy: "xpath",
      value: '//Edit[@Name="x"]',
    });
    assert.deepEqual(buildAppLocator({ selector: "~SaveButton" }), {
      strategy: "accessibility id",
      value: "SaveButton",
    });
    assert.match(buildAppLocator({ selector: "#save" }).error, /CSS selectors/);
  });

  it("names unsupported fields and empty criteria", function () {
    assert.match(
      buildAppLocator({ elementClass: "x" }).error,
      /elementClass/
    );
    assert.match(buildAppLocator({}).error, /No app-mappable/);
  });

  it("image-browser-only: rejects elementImage even beside a native selector", function () {
    assert.match(buildAppLocator({ selector: "//Button[@Name='Save']", elementImage: "save.png" }).error, /elementImage/);
    assert.match(buildAppLocator({ selector: "~Save", elementImage: { base64: "aGk=" } }).error, /elementImage/);
  });

  it("selects the platform's locator column (mac → AX, default → UIA)", function () {
    assert.deepEqual(buildAppLocator({ elementText: "Save" }, "mac"), {
      strategy: "xpath",
      value: '//*[@title="Save" or @label="Save" or @value="Save"]',
    });
    // No platform argument stays the Windows/UIA column (A1 behavior).
    assert.deepEqual(buildAppLocator({ elementText: "Save" }), {
      strategy: "xpath",
      value: '//*[@Name="Save"]',
    });
    // The escape hatch and the shared guards are platform-independent.
    assert.match(
      buildAppLocator({ selector: "#save" }, "mac").error,
      /CSS selectors/
    );
    assert.match(
      buildAppLocator({ elementText: "Save", elementAria: "Cancel" }, "mac")
        .error,
      /compile to conflicting predicates/
    );
  });

  it("rejects conflicting elementText/elementAria names and dedupes equal ones", function () {
    // Different values: both map to @Name, so no element can match — error.
    const conflict = buildAppLocator({
      elementText: "Save",
      elementAria: "Cancel",
    });
    assert.match(conflict.error, /compile to conflicting predicates/);
    // Equal values: one predicate, not a redundant AND.
    const merged = buildAppLocator({ elementText: "Save", elementAria: "Save" });
    assert.deepEqual(merged, { strategy: "xpath", value: '//*[@Name="Save"]' });
  });

  it("routes android to the UiAutomator2 column", function () {
    assert.deepEqual(buildAppLocator({ elementText: "Save" }, "android"), {
      strategy: "xpath",
      value: '//*[@text="Save"]',
    });
    assert.deepEqual(buildAppLocator({ elementId: "com.app:id/save_button" }, "android"), {
      strategy: "id",
      value: "com.app:id/save_button",
    });
  });

  it("routes ios to the XCUITest column", function () {
    assert.deepEqual(buildAppLocator({ elementText: "Save" }, "ios"), {
      strategy: "xpath",
      value: '//*[@title="Save" or @label="Save" or @value="Save"]',
    });
  });

  it("does NOT flag elementText/elementAria as conflicting on android", function () {
    // On Android the two map to distinct attributes (@text vs @content-desc),
    // so different values are a legal AND, not a conflict — the per-platform
    // conflict rule must not fire here.
    assert.deepEqual(
      buildAppLocator({ elementText: "Save", elementAria: "Persist" }, "android"),
      {
        strategy: "xpath",
        value: '//*[@text="Save" and @content-desc="Persist"]',
      }
    );
  });
});

describe("invalidateStaleAppiumManifest", function () {
  const manifestDir = (home) =>
    path.join(home, "node_modules", ".cache", "appium");

  it("deletes a manifest that predates the driver so Appium rescans", function () {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "dd-home-"));
    fs.mkdirSync(manifestDir(home), { recursive: true });
    fs.writeFileSync(
      path.join(manifestDir(home), "extensions.yaml"),
      "drivers:\n  chromium: {}\n"
    );
    invalidateStaleAppiumManifest(home, "appium-novawindows-driver");
    assert.equal(fs.existsSync(manifestDir(home)), false);
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("keeps a manifest that already lists the driver, and no-ops when absent", function () {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "dd-home-"));
    fs.mkdirSync(manifestDir(home), { recursive: true });
    fs.writeFileSync(
      path.join(manifestDir(home), "extensions.yaml"),
      "drivers:\n  novawindows:\n    pkgName: appium-novawindows-driver\n"
    );
    invalidateStaleAppiumManifest(home, "appium-novawindows-driver");
    assert.equal(fs.existsSync(manifestDir(home)), true);
    fs.rmSync(home, { recursive: true, force: true });

    // Absent manifest: nothing to do, nothing thrown.
    invalidateStaleAppiumManifest(
      fs.mkdtempSync(path.join(os.tmpdir(), "dd-home-")),
      "appium-novawindows-driver"
    );
  });

  it("checks for the PLATFORM'S driver: a novawindows-only manifest is stale for mac2", function () {
    // A2: the staleness check is per-driver, not hard-coded to novawindows —
    // a home whose manifest lists only the Windows driver must rescan when
    // the mac driver installs into it, and vice versa.
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "dd-home-"));
    fs.mkdirSync(manifestDir(home), { recursive: true });
    fs.writeFileSync(
      path.join(manifestDir(home), "extensions.yaml"),
      "drivers:\n  novawindows:\n    pkgName: appium-novawindows-driver\n"
    );
    invalidateStaleAppiumManifest(home, "appium-mac2-driver");
    assert.equal(fs.existsSync(manifestDir(home)), false);
    fs.rmSync(home, { recursive: true, force: true });

    const freshHome = fs.mkdtempSync(path.join(os.tmpdir(), "dd-home-"));
    fs.mkdirSync(manifestDir(freshHome), { recursive: true });
    fs.writeFileSync(
      path.join(manifestDir(freshHome), "extensions.yaml"),
      "drivers:\n  mac2:\n    pkgName: appium-mac2-driver\n"
    );
    invalidateStaleAppiumManifest(freshHome, "appium-mac2-driver");
    assert.equal(fs.existsSync(manifestDir(freshHome)), true);
    fs.rmSync(freshHome, { recursive: true, force: true });
  });
});

describe("appSurfacePreflight", function () {
  it("skips unsupported platforms with gating guidance naming the supported set", async function () {
    const outcome = await appSurfacePreflight({
      config: {},
      platform: "linux",
    });
    assert.equal(outcome.ok, false);
    assert.equal(
      outcome.reason,
      "Skipped: native app surfaces don't run on `linux`. They run on Windows, macOS, Android, and iOS. Gate the test with `runOn` platforms so this skip is intentional."
    );
  });

  it("skips ios on non-mac hosts with toolchain guidance", async function () {
    const outcome = await appSurfacePreflight({
      config: {},
      platform: "ios",
      deps: {
        probeIosToolchain: () => ({
          ok: false,
          reason: "Skipped: iOS app surfaces require a macOS host.",
        }),
      },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /macOS/);
  });

  // Every Appium server is homed at <cacheDir>/runtime (ADR 01111). The
  // runtime resolver is stubbed and the cacheDir is a scratch dir so these
  // tests never touch (or install into) the real runtime cache.
  let scratchCache;
  beforeEach(function () {
    scratchCache = fs.mkdtempSync(path.join(os.tmpdir(), "dd-preflight-"));
  });
  afterEach(function () {
    fs.rmSync(scratchCache, { recursive: true, force: true });
  });
  const inRuntime = (name) => `/runtime/node_modules/${name}/index.js`;
  const noInstall = async () => {
    throw new Error("test must not install anything");
  };

  it("resolves the macOS driver (appium-mac2-driver) on mac", async function () {
    // A2: the preflight is platform-tabled — on mac it must resolve/install
    // the Mac2 driver, never the Windows one.
    const requested = [];
    const outcome = await appSurfacePreflight({
      config: { cacheDir: scratchCache },
      platform: "mac",
      deps: {
        resolvePathInCache: (name) => {
          requested.push(name);
          return inRuntime(name);
        },
        ensureInstalled: noInstall,
        probeAccessibility: async () => true,
      },
    });
    assert.equal(outcome.ok, true);
    assert.ok(requested.includes("appium-mac2-driver"));
    assert.ok(!requested.includes("appium-novawindows-driver"));
  });

  it("skips when the driver cannot be installed", async function () {
    const outcome = await appSurfacePreflight({
      config: { cacheDir: scratchCache },
      platform: "windows",
      deps: {
        resolvePathInCache: () => null,
        ensureInstalled: async () => {
          throw new Error("offline");
        },
      },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /^Skipped: .* could not be installed/);
    assert.match(outcome.reason, /offline/);
  });

  it("homes the server at <cacheDir>/runtime with the runtime's appium", async function () {
    const outcome = await appSurfacePreflight({
      config: { cacheDir: scratchCache },
      platform: "windows",
      deps: { resolvePathInCache: inRuntime, ensureInstalled: noInstall },
    });
    assert.equal(outcome.ok, true);
    assert.equal(outcome.appiumHome, getRuntimeDir({ cacheDir: scratchCache }));
    assert.equal(outcome.appiumEntry, inRuntime("appium"));
  });

  it("skips on mac when TCC accessibility is definitively denied, with the settings walkthrough", async function () {
    const outcome = await appSurfacePreflight({
      config: { cacheDir: scratchCache },
      platform: "mac",
      deps: {
        resolvePathInCache: inRuntime,
        ensureInstalled: noInstall,
        probeAccessibility: async () => false,
      },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /Accessibility/);
    assert.match(outcome.reason, /Privacy & Security/);
  });

  it("proceeds on mac when the TCC probe is inconclusive, and never probes on Windows", async function () {
    // An erroring/unknown probe must NOT false-skip — a real TCC failure
    // still surfaces at session start with the same walkthrough.
    const hermeticDeps = {
      resolvePathInCache: inRuntime,
      ensureInstalled: noInstall,
    };
    const inconclusive = await appSurfacePreflight({
      config: { cacheDir: scratchCache },
      platform: "mac",
      deps: {
        ...hermeticDeps,
        probeAccessibility: async () => {
          throw new Error("osascript unavailable");
        },
      },
    });
    assert.equal(inconclusive.ok, true);

    let probed = 0;
    const win = await appSurfacePreflight({
      config: { cacheDir: scratchCache },
      platform: "windows",
      deps: {
        ...hermeticDeps,
        probeAccessibility: async () => {
          probed++;
          return false;
        },
      },
    });
    assert.equal(win.ok, true);
    assert.equal(probed, 0);
  });

  it("the real macOS probe returns a definitive boolean (AXIsProcessTrusted is bound)", async function () {
    // The deps-injected probe tests above never exercise the real JXA script,
    // so a broken AXIsProcessTrusted bind is invisible to them. On a real
    // macOS host osascript exists and the (correctly bound) call runs cleanly,
    // so the verdict must be a real boolean — a null means the script errored
    // (e.g. the C function was never bound via ObjC.bindFunction), which is
    // exactly the regression that makes the definitive-denied SKIP unreachable.
    // Skipped off-macOS, where osascript is absent and null is expected.
    if (process.platform !== "darwin") this.skip();
    const verdict = await probeMacAccessibility();
    assert.equal(
      typeof verdict,
      "boolean",
      `expected a definitive boolean from the JXA probe, got ${verdict}`
    );
  });

  it("installs only what the runtime is missing (driver and/or appium)", async function () {
    const installed = [];
    const present = new Set(["appium-novawindows-driver"]);
    const outcome = await appSurfacePreflight({
      config: { cacheDir: scratchCache },
      platform: "windows",
      deps: {
        resolvePathInCache: (name) => (present.has(name) ? inRuntime(name) : null),
        ensureInstalled: async (pkgs) => {
          installed.push(...pkgs);
          for (const p of pkgs) present.add(p);
        },
      },
    });
    assert.equal(outcome.ok, true);
    assert.deepEqual(installed, ["appium"]);
  });

  it("skips when the install succeeds but the runtime still can't resolve appium", async function () {
    const outcome = await appSurfacePreflight({
      config: { cacheDir: scratchCache },
      platform: "windows",
      deps: { resolvePathInCache: () => null, ensureInstalled: async () => {} },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /^Skipped: .* did not resolve/);
  });
});

describe("probeIosToolchain", function () {
  it("skips on a non-mac host without probing commands", function () {
    let probed = false;
    const outcome = probeIosToolchain({
      platform: "win32",
      run: () => {
        probed = true;
        return { status: 0 };
      },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /macOS/);
    assert.equal(probed, false);
  });

  it("skips when xcode-select is not configured", function () {
    const outcome = probeIosToolchain({
      platform: "darwin",
      run: (command) =>
        command === "xcode-select" ? { status: 1 } : { status: 0 },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /Xcode command-line tools/);
  });

  it("skips with the developer dir + diagnostic when simctl fails", function () {
    const outcome = probeIosToolchain({
      platform: "darwin",
      run: (command, args) => {
        if (command === "xcode-select")
          return { status: 0, stdout: "/Applications/Xcode.app/Contents/Developer\n" };
        // xcrun simctl
        return { status: 72, stderr: "xcrun: error: unable to find utility \"simctl\"" };
      },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /simctl/);
    assert.match(outcome.reason, /Xcode\.app\/Contents\/Developer/);
    assert.match(outcome.reason, /unable to find utility/);
  });

  it("reports a timed-out simctl (null status) distinctly", function () {
    const outcome = probeIosToolchain({
      platform: "darwin",
      run: (command) =>
        command === "xcode-select"
          ? { status: 0, stdout: "/dev" }
          : { status: null, stderr: "" },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /timed out/);
  });

  it("passes when xcode-select and simctl both succeed", function () {
    const outcome = probeIosToolchain({
      platform: "darwin",
      run: () => ({ status: 0, stdout: "/Applications/Xcode.app/Contents/Developer" }),
    });
    assert.deepEqual(outcome, { ok: true });
  });

  it("the real probe returns a definitive ok/not-ok shape on macOS", async function () {
    // Exercise the real spawnSync path (default runner) so a broken invocation
    // is visible; on non-mac hosts the early return already covers this.
    if (process.platform !== "darwin") this.skip();
    // probeIosToolchain is synchronous and the first cold `xcrun simctl` call on
    // a fresh macOS runner can take much longer than mocha's 2s default before
    // it returns — give it the same 2-minute ceiling the probe itself uses.
    this.timeout(130000);
    const outcome = probeIosToolchain();
    assert.equal(typeof outcome.ok, "boolean");
  });
});

describe("startAppSurface", function () {
  const fakeDriver = () => ({
    deleted: false,
    async deleteSession() {
      this.deleted = true;
    },
  });
  const okServerDeps = (driver) => ({
    startServer: async () => ({ port: 4999, process: { pid: 1 } }),
    startDriver: async () => driver,
  });
  const preflighted = () => {
    const appSession = createAppSessionState();
    appSession.appiumEntry = "/x/appium/index.js";
    appSession.appiumHome = "/x";
    return appSession;
  };

  it("launches, names, and registers the surface", async function () {
    const appSession = preflighted();
    const driver = fakeDriver();
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\Windows\\System32\\charmap.exe" } },
      appSession,
      platform: "windows",
      serverDeps: okServerDeps(driver),
    });
    assert.equal(result.status, "PASS");
    assert.equal(appSession.surfaces.get("charmap").driver, driver);
    assert.equal(appSession.activeApp, "charmap");
  });

  it("fails reserved fields, env, unsupported platforms, and name collisions with guidance", async function () {
    const appSession = preflighted();
    const cases = [
      // device/install/activity are Android-only; the Windows driver rejects
      // them via its unsupported-fields rules (A3b moved this off a blanket gate).
      [{ app: "x", device: "phone" }, /not supported by the Windows app driver/],
      [{ app: "x", install: "./a.apk" }, /not supported by the Windows app driver/],
      [{ app: "x", activity: ".Main" }, /not supported by the Windows app driver/],
      [{ app: "x", env: { A: "1" } }, /not supported by the Windows app driver/],
    ];
    for (const [descriptor, pattern] of cases) {
      const result = await startAppSurface({
        config: {},
        step: { startSurface: descriptor },
        appSession,
        platform: "windows",
        serverDeps: okServerDeps(fakeDriver()),
      });
      assert.equal(result.status, "FAIL");
      assert.match(result.description, pattern);
    }

    const unsupportedPlatform = await startAppSurface({
      config: {},
      step: { startSurface: { app: "x" } },
      appSession,
      platform: "linux",
      serverDeps: okServerDeps(fakeDriver()),
    });
    assert.match(unsupportedPlatform.description, /iOS/);

    appSession.surfaces.set("x", { name: "x", appId: "x", driver: {} });
    const collision = await startAppSurface({
      config: {},
      step: { startSurface: { app: "x" } },
      appSession,
      platform: "windows",
      serverDeps: okServerDeps(fakeDriver()),
    });
    assert.match(collision.description, /already open/);
  });

  it("fails cleanly on a malformed descriptor (missing app) instead of throwing", async function () {
    const appSession = preflighted();
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { name: "calc" } },
      appSession,
      platform: "windows",
      serverDeps: okServerDeps(fakeDriver()),
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't run the step: its definition isn't valid\./);
  });

  it("windows: snapshots the window baseline on open (main handle, pid, lazy baseline)", async function () {
    const appSession = preflighted();
    const driver = {
      ...fakeDriver(),
      async getWindowHandles() {
        return ["0xA", "0xF"];
      },
      async getWindowHandle() {
        return "0xA";
      },
      async $() {
        return {
          async getAttribute(name) {
            return name === "ProcessId" ? "123" : null;
          },
        };
      },
    };
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\app.exe" } },
      appSession,
      platform: "windows",
      serverDeps: okServerDeps(driver),
    });
    assert.equal(result.status, "PASS");
    const entry = appSession.surfaces.get("app");
    assert.equal(entry.mainWindowHandle, "0xA");
    assert.equal(entry.appPid, 123);
    assert.deepEqual(entry.knownWindows, ["0xA"]);
    // Other baseline windows are recorded, not pre-damned as foreign — the
    // first selector use pid-probes them (the app may own some of them).
    assert.equal(entry.foreignWindows.size, 0);
    assert.ok(entry.baselineWindowHandles.has("0xF"));
  });

  it("late-binds pending window crops from the first opened app surface", async function () {
    const appSession = preflighted();
    // A synthetic autoRecord capture started before any app window existed:
    // full-display with a pending marker.
    const handle = { type: "ffmpeg", pendingAppWindowCrop: true };
    appSession.recordingHost.state.recordings.push(handle);
    const driver = {
      async deleteSession() {},
      async getWindowRect() {
        return { x: 10, y: 20, width: 800, height: 600 };
      },
      async execute() {
        // NovaWindows: execute is unimplemented — which is exactly why the
        // crop is stored unscaled with a pending-scale marker instead of
        // being scaled through a DOM devicePixelRatio probe here.
        throw new Error("Method is not implemented");
      },
    };
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\app.exe" } },
      appSession,
      platform: "windows",
      serverDeps: okServerDeps(driver),
    });
    assert.equal(result.status, "PASS");
    // Unscaled driver units + pending-scale marker: stopRecording derives the
    // physical-pixel scale from the capture frame size at stop time.
    assert.deepEqual(handle.cropRect, { x: 10, y: 20, w: 800, h: 600 });
    assert.equal(handle.cropPendingScale, true);
    assert.equal(handle.crop, undefined);
    assert.equal(handle.pendingAppWindowCrop, false);
  });

  it("mac: late-binds the pending crop from the window ELEMENT rect", async function () {
    // Mac2's getWindowRect() is the whole main screen — the late-bound
    // autoRecord crop must come from the window element instead (ADR 01036).
    const appSession = preflighted();
    const handle = { type: "ffmpeg", pendingAppWindowCrop: true };
    appSession.recordingHost.state.recordings.push(handle);
    const windowEl = {
      elementId: "w1",
      async getAttribute(name) {
        return name === "title" ? "Untitled" : null;
      },
      async isExisting() {
        return true;
      },
    };
    const driver = {
      async deleteSession() {},
      async getWindowRect() {
        return { x: 0, y: 0, width: 3840, height: 2160 };
      },
      async $$() {
        return [windowEl];
      },
      async getElementRect() {
        return { x: 40, y: 50, width: 800, height: 600 };
      },
    };
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.apple.TextEdit" } },
      appSession,
      platform: "mac",
      serverDeps: okServerDeps(driver),
    });
    assert.equal(result.status, "PASS");
    assert.deepEqual(handle.cropRect, { x: 40, y: 50, w: 800, h: 600 });
    assert.equal(handle.cropPendingScale, true);
  });

  it("waits for element readiness, and tears the session down when readiness never comes", async function () {
    // Readiness success: waitUntil.find resolves -> surface registers.
    const readyDriver = {
      async deleteSession() {},
      $: async () => ({ async waitForExist() {}, async isExisting() { return true; } }),
    };
    const okSession = preflighted();
    const ok = await startAppSurface({
      config: {},
      step: {
        startSurface: {
          app: "C:\\x\\app.exe",
          waitUntil: { delayMs: 1, find: { elementText: "Ready" } },
          timeout: 50,
        },
      },
      appSession: okSession,
      platform: "windows",
      serverDeps: okServerDeps(readyDriver),
    });
    assert.equal(ok.status, "PASS");
    assert.equal(okSession.surfaces.size, 1);

    // Readiness failure: the launched session is deleted and the step FAILs.
    let deleted = 0;
    const neverReady = {
      async deleteSession() {
        deleted++;
      },
      $: async () => ({
        async waitForExist() {
          throw new Error("nope");
        },
        async isExisting() {
          return false;
        },
      }),
    };
    const failSession = preflighted();
    const fail = await startAppSurface({
      config: {},
      step: {
        startSurface: {
          app: "C:\\x\\app.exe",
          waitUntil: { find: { elementText: "Ready" } },
          timeout: 10,
        },
      },
      appSession: failSession,
      platform: "windows",
      serverDeps: okServerDeps(neverReady),
    });
    assert.equal(fail.status, "FAIL");
    assert.match(fail.description, /never became ready/);
    assert.equal(deleted, 1);
    assert.equal(failSession.surfaces.size, 0);
  });

  it("fails cleanly when the app automation server can't start", async function () {
    const appSession = preflighted();
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\app.exe" } },
      appSession,
      platform: "windows",
      serverDeps: {
        startServer: async () => {
          throw new Error("port already bound");
        },
        startDriver: async () => fakeDriver(),
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't start the app automation server/);
    assert.match(result.description, /port already bound/);
  });

  it("fails cleanly when the session can't start", async function () {
    const appSession = preflighted();
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\missing.exe" } },
      appSession,
      platform: "windows",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async () => {
          throw new Error("no window");
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't launch app/);
    assert.equal(appSession.surfaces.size, 0);
  });

  it("launches macOS apps with Mac2 capabilities (bundleId form)", async function () {
    const appSession = preflighted();
    let caps;
    const result = await startAppSurface({
      config: {},
      step: {
        startSurface: {
          app: "com.apple.TextEdit",
          args: ["/tmp/dd-a2.txt"],
          env: { DD_A2: "1" },
          timeout: 300000,
          driverOptions: { "appium:skipAppKill": true },
        },
      },
      appSession,
      platform: "mac",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async (capabilities) => {
          caps = capabilities;
          return fakeDriver();
        },
      },
    });
    assert.equal(result.status, "PASS");
    assert.equal(appSession.surfaces.get("TextEdit").platform, "mac");
    assert.equal(caps.platformName, "mac");
    assert.equal(caps["appium:automationName"], "Mac2");
    assert.equal(caps["appium:bundleId"], "com.apple.TextEdit");
    assert.equal(caps["appium:appPath"], undefined);
    // Mac2 takes launch arguments as an ARRAY (NovaWindows joins a string).
    assert.deepEqual(caps["appium:arguments"], ["/tmp/dd-a2.txt"]);
    assert.deepEqual(caps["appium:environment"], { DD_A2: "1" });
    // The descriptor timeout must also cover WebDriverAgentMac's startup
    // (first session builds it via xcodebuild).
    assert.equal(caps["appium:serverStartupTimeout"], 300000);
    assert.equal(caps["appium:skipAppKill"], true);
  });

  it("launches macOS apps by .app path with a forgiving default WDA startup timeout", async function () {
    const appSession = preflighted();
    let caps;
    await startAppSurface({
      config: {},
      step: {
        startSurface: { app: "/System/Applications/Calculator.app" },
      },
      appSession,
      platform: "mac",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async (capabilities) => {
          caps = capabilities;
          return fakeDriver();
        },
      },
    });
    assert.equal(
      caps["appium:appPath"],
      "/System/Applications/Calculator.app"
    );
    assert.equal(caps["appium:bundleId"], undefined);
    // Default descriptor timeout is 60s, but the first-ever session builds
    // WebDriverAgentMac (minutes on CI) — the WDA startup floor is higher.
    assert.equal(caps["appium:serverStartupTimeout"], 120000);
    assert.equal(appSession.surfaces.get("Calculator").platform, "mac");
  });

  // ADR 01309: NovaWindows 1.5.0 honors appWorkingDir, so Windows accepts
  // workingDirectory again. Every other app driver still can't, so it fails there.
  it("passes workingDirectory to appium:appWorkingDir on Windows", async function () {
    const appSession = preflighted();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-app-wd-"));
    try {
      let caps;
      const result = await startAppSurface({
        config: {},
        step: { startSurface: { app: "C:\\x\\app.exe", workingDirectory: dir } },
        appSession,
        platform: "windows",
        serverDeps: {
          startServer: async () => ({ port: 1, process: {} }),
          startDriver: async (capabilities) => {
            caps = capabilities;
            return fakeDriver();
          },
        },
      });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(caps["appium:appWorkingDir"], path.resolve(dir));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves a relative workingDirectory before it reaches the driver", function () {
    const caps = APP_DRIVER_PLATFORMS.windows.buildCapabilities({ app: "C:\\x\\app.exe", workingDirectory: "." }, "C:\\x\\app.exe");
    assert.equal(caps["appium:appWorkingDir"], path.resolve("."));
  });

  it("fails a Windows app whose workingDirectory folder doesn't exist", async function () {
    const appSession = preflighted();
    const missing = path.join(os.tmpdir(), "dd-app-wd-missing-folder");
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\app.exe", workingDirectory: missing } },
      appSession,
      platform: "windows",
      serverDeps: okServerDeps(fakeDriver()),
    });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, `Couldn't start the app: the \`workingDirectory\` folder \`${path.resolve(missing)}\` doesn't exist.`);
  });

  it("fails a Windows app whose workingDirectory is a file, naming that cause", async function () {
    const appSession = preflighted();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-app-wd-file-"));
    const file = path.join(dir, "not-a-folder.txt");
    fs.writeFileSync(file, "x");
    try {
      const result = await startAppSurface({
        config: {},
        step: { startSurface: { app: "C:\\x\\app.exe", workingDirectory: file } },
        appSession,
        platform: "windows",
        serverDeps: okServerDeps(fakeDriver()),
      });
      assert.equal(result.status, "FAIL");
      assert.equal(result.description, `Couldn't start the app: \`workingDirectory\` \`${path.resolve(file)}\` isn't a folder.`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // The driver's PowerShell Set-Location reads [ and ] as wildcards.
  it("fails a Windows app whose workingDirectory has square brackets", async function () {
    const appSession = preflighted();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-app-wd-[x]-"));
    try {
      const result = await startAppSurface({
        config: {},
        step: { startSurface: { app: "C:\\x\\app.exe", workingDirectory: dir } },
        appSession,
        platform: "windows",
        serverDeps: okServerDeps(fakeDriver()),
      });
      assert.equal(result.status, "FAIL");
      assert.match(result.description, /^Couldn't start the app: the Windows app driver can't start an app in a folder whose path has `\[` or `\]`\./);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("treats an executable path that contains ! as a path, not an AppUserModelID", function () {
    const windows = APP_DRIVER_PLATFORMS.windows.unsupportedFields.find((f) => f.field === "workingDirectory");
    assert.equal(windows.isSet(".", { app: "C:/Apps/My!App/app.exe" }), false);
    assert.equal(windows.isSet(".", { app: "C:\\Apps\\My!App\\app.exe" }), false);
    // NovaWindows treats an identifier as an AppUserModelID only with both ! and _.
    assert.equal(windows.isSet(".", { app: "Probe!Test.exe" }), false);
    assert.equal(windows.isSet(".", { app: "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App" }), true);
  });

  // NovaWindows replaces %NAME% in appWorkingDir with the environment variable.
  it("fails a Windows app whose workingDirectory has a %NAME% sequence", async function () {
    const appSession = preflighted();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-app-wd-%DD_UNSET%-"));
    try {
      const result = await startAppSurface({
        config: {},
        step: { startSurface: { app: "C:\\x\\app.exe", workingDirectory: dir } },
        appSession,
        platform: "windows",
        serverDeps: okServerDeps(fakeDriver()),
      });
      assert.equal(result.status, "FAIL");
      assert.match(result.description, /^Couldn't start the app: the Windows app driver replaces `%NAME%` in a folder path/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists workingDirectory as unsupported on every app driver but Windows", function () {
    for (const platform of ["mac", "android", "ios"]) {
      const row = APP_DRIVER_PLATFORMS[platform].unsupportedFields.find((f) => f.field === "workingDirectory");
      assert.ok(row, platform);
      assert.equal(row.isSet("."), true);
      assert.equal(row.isSet(undefined), false);
    }
    // Windows rejects it only for an AppUserModelID.
    const windows = APP_DRIVER_PLATFORMS.windows.unsupportedFields.find((f) => f.field === "workingDirectory");
    assert.equal(windows.isSet(".", { app: "C:\\x\\app.exe" }), false);
    assert.equal(windows.isSet(".", { app: "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App" }), true);
  });

  it("fails workingDirectory on a Windows AppUserModelID, and on macOS, with guidance", async function () {
    const appSession = preflighted();
    for (const [platform, app, label] of [
      ["windows", "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App", "Windows app driver"],
      ["mac", "com.apple.TextEdit", "macOS app driver"],
    ]) {
      const result = await startAppSurface({
        config: {},
        step: { startSurface: { app, workingDirectory: "." } },
        appSession,
        platform,
        serverDeps: okServerDeps(fakeDriver()),
      });
      assert.equal(result.status, "FAIL", platform);
      assert.match(result.description, new RegExp(`startSurface.workingDirectory is not supported by the ${label}`));
      assert.match(result.description, /runShell/);
    }
  });

  it("appends the TCC walkthrough when a mac launch fails with an accessibility-shaped error", async function () {
    const appSession = preflighted();
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.apple.TextEdit" } },
      appSession,
      platform: "mac",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async () => {
          throw new Error(
            "WebDriverAgentMac process is not trusted for Accessibility"
          );
        },
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /Couldn't launch app/);
    assert.match(result.description, /Privacy & Security/);
  });

  it("maps args and driverOptions into driver capabilities", async function () {
    const appSession = preflighted();
    let caps;
    await startAppSurface({
      config: {},
      step: {
        startSurface: {
          app: "C:\\x\\app.exe",
          args: ["--a", "--b"],
          driverOptions: { "nova:smoothMouseMove": true },
        },
      },
      appSession,
      platform: "windows",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async (capabilities) => {
          caps = capabilities;
          return fakeDriver();
        },
      },
    });
    assert.equal(caps["appium:appArguments"], "--a --b");
    assert.equal(caps["nova:smoothMouseMove"], true);
    assert.equal(caps["appium:automationName"], "NovaWindows");
    // No workingDirectory, no appWorkingDir: the driver's folder applies.
    assert.equal(caps["appium:appWorkingDir"], undefined);
  });

  // --- Android (phase A3b): shared device session + activateApp switching ---

  it("android: first app creates a device session and registers the surface with deviceName", async function () {
    const appSession = preflighted();
    const driver = fakeDriver();
    let caps;
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.android.settings" } },
      appSession,
      platform: "android",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async (c) => {
          caps = c;
          return driver;
        },
        acquireDevice: async () => ({
          entry: { name: "pixel7", udid: "emulator-5554" },
        }),
      },
    });
    assert.equal(result.status, "PASS");
    const entry = appSession.surfaces.get("settings");
    assert.equal(entry.deviceName, "pixel7");
    assert.equal(entry.driver, driver);
    assert.equal(caps["appium:udid"], "emulator-5554");
    assert.equal(caps["appium:appPackage"], "com.android.settings");
    assert.equal(appSession.deviceSessions.get("pixel7").foregroundApp, "com.android.settings");
  });

  it("android: late-starts a pending device recording once the device session exists", async function () {
    const appSession = preflighted();
    const driver = fakeDriver();
    let recordingOpts = null;
    driver.startRecordingScreen = async (opts) => {
      recordingOpts = opts;
    };
    // An autoRecord step in a mobile app-only context ran before any device
    // session existed, leaving a pending handle.
    const handle = {
      type: "appium-pending",
      synthetic: true,
      targetPath: "ctx.mp4",
    };
    appSession.recordingHost.state.recordings.push(handle);
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.example.chat" } },
      appSession,
      platform: "android",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async () => driver,
        acquireDevice: async () => ({
          entry: { name: "pixel7", udid: "emulator-5554" },
        }),
      },
    });
    assert.equal(result.status, "PASS");
    assert.equal(handle.type, "appium");
    assert.equal(handle.driver, driver);
    assert.equal(recordingOpts.timeLimit, 1800);
    // Device recordings capture the device frame whole — no window crop.
    assert.equal(handle.cropRect, undefined);
  });

  it("android: a late-start missing-host-ffmpeg error marks the handle as a skip", async function () {
    const appSession = preflighted();
    const driver = fakeDriver();
    driver.startRecordingScreen = async () => {
      throw new Error("'ffmpeg' binary is not found in PATH.");
    };
    const handle = {
      type: "appium-pending",
      synthetic: true,
      targetPath: "ctx.mp4",
    };
    appSession.recordingHost.state.recordings.push(handle);
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.example.chat" } },
      appSession,
      platform: "android",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async () => driver,
        acquireDevice: async () => ({
          entry: { name: "pixel7", udid: "emulator-5554" },
        }),
      },
    });
    assert.equal(result.status, "PASS");
    assert.match(handle.startError, /ffmpeg/);
    assert.equal(
      handle.startSkip,
      "Skipped: couldn't start the pending device recording: 'ffmpeg' binary is not found in PATH."
    );
  });

  it("android: a failed late-start stashes the error on the pending handle", async function () {
    const appSession = preflighted();
    const driver = fakeDriver();
    driver.startRecordingScreen = async () => {
      throw new Error("screenrecord unavailable");
    };
    const handle = {
      type: "appium-pending",
      synthetic: true,
      targetPath: "ctx.mp4",
    };
    appSession.recordingHost.state.recordings.push(handle);
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.example.chat" } },
      appSession,
      platform: "android",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async () => driver,
        acquireDevice: async () => ({
          entry: { name: "pixel7", udid: "emulator-5554" },
        }),
      },
    });
    // The surface still opens — the recording failure is a warning, and the
    // stored error surfaces as a FAIL when stopRecording drains the handle.
    assert.equal(result.status, "PASS");
    assert.equal(handle.type, "appium-pending");
    assert.match(handle.startError, /screenrecord unavailable/);
  });

  it("android: a second app on the same device reuses the session and activates it", async function () {
    const appSession = preflighted();
    const driver = fakeDriver();
    driver.activated = [];
    driver.installed = [];
    driver.activateApp = async (id) => driver.activated.push(id);
    driver.installApp = async (p) => driver.installed.push(p);
    let startDriverCalls = 0;
    const serverDeps = {
      startServer: async () => ({ port: 1, process: {} }),
      startDriver: async () => {
        startDriverCalls++;
        return driver;
      },
      acquireDevice: async () => ({
        entry: { name: "pixel7", udid: "emulator-5554" },
      }),
    };
    await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.example.a", name: "a" } },
      appSession,
      platform: "android",
      serverDeps,
    });
    await startAppSurface({
      config: {},
      step: {
        startSurface: {
          app: "com.example.b",
          name: "b",
          install: "./b.apk",
        },
      },
      appSession,
      platform: "android",
      serverDeps,
    });
    // One driver session for the device, shared by both apps.
    assert.equal(startDriverCalls, 1);
    assert.equal(appSession.deviceSessions.size, 1);
    // The second app was installed + activated on the shared session.
    assert.deepEqual(driver.activated, ["com.example.b"]);
    assert.equal(driver.installed.length, 1);
    assert.equal(appSession.surfaces.get("b").deviceName, "pixel7");
  });

  it("android: a reused app with an activity launches it via mobile: startActivity", async function () {
    const appSession = preflighted();
    const driver = fakeDriver();
    driver.activated = [];
    driver.execArgs = [];
    driver.activateApp = async (id) => driver.activated.push(id);
    driver.execute = async (cmd, arg) => driver.execArgs.push([cmd, arg]);
    const serverDeps = {
      startServer: async () => ({ port: 1, process: {} }),
      startDriver: async () => driver,
      acquireDevice: async () => ({
        entry: { name: "pixel7", udid: "emulator-5554" },
      }),
    };
    // First app creates the session (no reuse).
    await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.example.a", name: "a" } },
      appSession,
      platform: "android",
      serverDeps,
    });
    // Second app on the same device WITH an activity -> startActivity, not activateApp.
    await startAppSurface({
      config: {},
      step: {
        startSurface: { app: "com.example.b", name: "b", activity: ".Main" },
      },
      appSession,
      platform: "android",
      serverDeps,
    });
    assert.deepEqual(driver.execArgs, [
      ["mobile: startActivity", { appPackage: "com.example.b", appActivity: ".Main" }],
    ]);
    // The second app was NOT brought up via the plain activateApp path.
    assert.deepEqual(driver.activated, []);
  });

  it("android: an acquire skip becomes a step FAIL naming the reason", async function () {
    const appSession = preflighted();
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.example.a" } },
      appSession,
      platform: "android",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async () => fakeDriver(),
        acquireDevice: async () => ({ skip: "no image installed" }),
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /no image installed/);
  });

  // --- iOS (phase A4): shared simulator session + activateApp switching ---

  it("ios: first app creates a simulator session with XCUITest udid/bundleId capabilities", async function () {
    const appSession = preflighted();
    const driver = fakeDriver();
    let caps;
    const result = await startAppSurface({
      config: {},
      step: {
        startSurface: { app: "com.apple.Preferences", name: "settings", timeout: 300000 },
      },
      appSession,
      platform: "ios",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async (c) => {
          caps = c;
          return driver;
        },
        acquireDevice: async () => ({
          entry: { name: "iPhone 15", udid: "SIM-UDID-1" },
        }),
        // Hermeticity: never let a unit test fall through to the real
        // managed-WDA locator (test/AGENTS.md stubbing rule).
        locateWda: () => null,
      },
    });
    assert.equal(result.status, "PASS");
    const entry = appSession.surfaces.get("settings");
    assert.equal(entry.deviceName, "iPhone 15");
    assert.equal(entry.platform, "ios");
    assert.equal(caps.platformName, "iOS");
    assert.equal(caps["appium:automationName"], "XCUITest");
    assert.equal(caps["appium:udid"], "SIM-UDID-1");
    assert.equal(caps["appium:bundleId"], "com.apple.Preferences");
    // The descriptor timeout floors the WDA build/connect timeouts.
    assert.equal(caps["appium:wdaLaunchTimeout"], 300000);
    assert.equal(caps["appium:wdaConnectionTimeout"], 300000);
    // Doc Detective never reads device logs, so don't pay to start them
    // (ADR 01112).
    assert.equal(caps["appium:skipLogCapture"], true);
    assert.equal(
      appSession.deviceSessions.get("iPhone 15").foregroundApp,
      "com.apple.Preferences"
    );
  });

  it("ios: a failed session start marks the session left open (ADR 01115)", async function () {
    // A client-side timeout can abort while Appium is still creating the
    // session, so a pooled server must not be reused after it.
    const appSession = preflighted();
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.apple.Preferences", name: "s" } },
      appSession,
      platform: "ios",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {}, release: () => {} }),
        startDriver: async () => {
          throw new Error("Request aborted due to timeout");
        },
        acquireDevice: async () => ({ entry: { name: "iPhone 15", udid: "U" } }),
        locateWda: () => null,
      },
    });
    assert.equal(result.status, "FAIL");
    assert.equal(appSession.sessionLeftOpen, true);
  });

  it("ios: driverOptions can turn device log capture back on (ADR 01112)", async function () {
    let caps;
    await startAppSurface({
      config: {},
      step: {
        startSurface: {
          app: "com.apple.Preferences",
          name: "settings",
          driverOptions: { "appium:skipLogCapture": false },
        },
      },
      appSession: preflighted(),
      platform: "ios",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async (c) => {
          caps = c;
          return fakeDriver();
        },
        acquireDevice: async () => ({ entry: { name: "iPhone 15", udid: "U" } }),
        locateWda: () => null,
      },
    });
    assert.equal(caps["appium:skipLogCapture"], false);
  });

  it("ios: sets appium:derivedDataPath only when the WDA-cache env var is set", async function () {
    const prev = process.env.DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH;
    const launch = async (locateWda) => {
      let caps;
      await startAppSurface({
        config: {},
        step: { startSurface: { app: "com.apple.Preferences", name: "s" } },
        appSession: preflighted(),
        platform: "ios",
        serverDeps: {
          startServer: async () => ({ port: 1, process: {} }),
          startDriver: async (c) => {
            caps = c;
            return fakeDriver();
          },
          acquireDevice: async () => ({ entry: { name: "iPhone 15", udid: "U" } }),
          locateWda,
        },
      });
      return caps;
    };
    try {
      delete process.env.DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH;
      const bare = await launch(() => null);
      assert.equal(bare["appium:derivedDataPath"], undefined);
      assert.equal(bare["appium:usePrebuiltWDA"], undefined);
      // Env override wins, unchanged — the managed locator is not consulted.
      process.env.DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH = "/tmp/dd-wda";
      const env = await launch(() => {
        throw new Error("managed locator must not be consulted under the env override");
      });
      assert.equal(env["appium:derivedDataPath"], "/tmp/dd-wda");
      assert.equal(env["appium:usePrebuiltWDA"], undefined);
    } finally {
      if (prev === undefined)
        delete process.env.DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH;
      else process.env.DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH = prev;
    }
  });

  it("ios: consumes managed prebuilt WDA products when the locator hits (no env override)", async function () {
    const prev = process.env.DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH;
    try {
      delete process.env.DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH;
      let caps;
      await startAppSurface({
        config: {},
        step: { startSurface: { app: "com.apple.Preferences", name: "s" } },
        appSession: preflighted(),
        platform: "ios",
        serverDeps: {
          startServer: async () => ({ port: 1, process: {} }),
          startDriver: async (c) => {
            caps = c;
            return fakeDriver();
          },
          acquireDevice: async () => ({
            entry: { name: "iPhone 15", udid: "U", runtime: "com.apple.CoreSimulator.SimRuntime.iOS-26-0" },
          }),
          locateWda: () => ({
            key: "xcode-16.4-16F6-driver-10.8.1",
            derivedDataPath: "/dd-cache/ios/wda/xcode-16.4-16F6-driver-10.8.1/DerivedData",
            runnerAppPath: "/dd-cache/runner.app",
          }),
        },
      });
      assert.equal(
        caps["appium:derivedDataPath"],
        "/dd-cache/ios/wda/xcode-16.4-16F6-driver-10.8.1/DerivedData"
      );
      // Read-only consumption: the session must not rebuild into the shared dir.
      assert.equal(caps["appium:usePrebuiltWDA"], true);
      // Launch the prebuilt runner app directly instead of through xcodebuild
      // on every session (ADR 01110).
      assert.equal(caps["appium:usePreinstalledWDA"], true);
      assert.equal(
        caps["appium:prebuiltWDAPath"],
        "/dd-cache/runner.app"
      );
    } finally {
      if (prev === undefined)
        delete process.env.DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH;
      else process.env.DOC_DETECTIVE_IOS_WDA_DERIVED_DATA_PATH = prev;
    }
  });

  it("ios: uses the prebuilt (not direct) WDA launch on a pre-iOS-17 simulator (ADR 01110)", async function () {
    let caps;
    await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.apple.Preferences", name: "s" } },
      appSession: preflighted(),
      platform: "ios",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async (c) => {
          caps = c;
          return fakeDriver();
        },
        acquireDevice: async () => ({
          entry: { name: "iPhone 14", udid: "U", runtime: "com.apple.CoreSimulator.SimRuntime.iOS-16-4" },
        }),
        locateWda: () => ({ key: "k", derivedDataPath: "/dd", runnerAppPath: "/dd-cache/runner.app" }),
      },
    });
    assert.equal(caps["appium:usePrebuiltWDA"], true);
    assert.equal(caps["appium:usePreinstalledWDA"], undefined);
  });

  it("ios: a second app on the same simulator reuses the session and activates it", async function () {
    const appSession = preflighted();
    const driver = fakeDriver();
    driver.activated = [];
    driver.activateApp = async (id) => driver.activated.push(id);
    let startDriverCalls = 0;
    const serverDeps = {
      startServer: async () => ({ port: 1, process: {} }),
      startDriver: async () => {
        startDriverCalls++;
        return driver;
      },
      acquireDevice: async () => ({
        entry: { name: "iPhone 15", udid: "SIM-UDID-1" },
      }),
      // Hermeticity: never let a unit test fall through to the real
      // managed-WDA locator (test/AGENTS.md stubbing rule).
      locateWda: () => null,
    };
    await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.apple.Preferences", name: "a" } },
      appSession,
      platform: "ios",
      serverDeps,
    });
    await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.apple.mobilecal", name: "b" } },
      appSession,
      platform: "ios",
      serverDeps,
    });
    // One XCUITest session for the simulator, shared by both apps.
    assert.equal(startDriverCalls, 1);
    assert.equal(appSession.deviceSessions.size, 1);
    assert.deepEqual(driver.activated, ["com.apple.mobilecal"]);
    assert.equal(appSession.surfaces.get("b").deviceName, "iPhone 15");
  });

  it("ios: rejects Android-only/desktop-only fields with iOS-specific guidance", async function () {
    const appSession = preflighted();
    const cases = [
      [{ app: "com.apple.Preferences", activity: ".Main" }, /Android-only/],
      [{ app: "com.apple.Preferences", args: ["--x"] }, /does not honor desktop-style process arguments/],
      [{ app: "com.apple.Preferences", env: { A: "1" } }, /not supported by the iOS app driver/],
      // ADR 01309: only the Windows driver honors workingDirectory.
      [{ app: "com.apple.Preferences", workingDirectory: "/tmp" }, /startSurface.workingDirectory is not supported by the iOS app driver/],
    ];
    for (const [descriptor, pattern] of cases) {
      const result = await startAppSurface({
        config: {},
        step: { startSurface: descriptor },
        appSession,
        platform: "ios",
        serverDeps: {
          startServer: async () => ({ port: 1, process: {} }),
          startDriver: async () => fakeDriver(),
          acquireDevice: async () => ({ entry: { name: "iPhone 15", udid: "SIM-UDID-1" } }),
        },
      });
      assert.equal(result.status, "FAIL");
      assert.match(result.description, pattern);
    }
  });

  it("ios: an acquire skip becomes a step FAIL naming the reason", async function () {
    const appSession = preflighted();
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "com.apple.Preferences" } },
      appSession,
      platform: "ios",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async () => fakeDriver(),
        acquireDevice: async () => ({ skip: "no iOS runtime installed" }),
      },
    });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /no iOS runtime installed/);
  });
});

describe("findAppElement / closeAppSurface / teardownAppSession", function () {
  it("findAppElement returns the element or a criteria-naming error", async function () {
    const element = { async waitForExist() {}, async isExisting() { return true; } };
    const found = await findAppElement({
      driver: { $: async () => element },
      criteria: { elementText: "Save" },
    });
    assert.equal(found.element, element);

    const missing = await findAppElement({
      driver: {
        getPageSource: async () => "<Window />",
        $: async () => ({
          async waitForExist() {
            throw new Error("nope");
          },
          async isExisting() {
            return false;
          },
        }),
      },
      criteria: { elementText: "Save" },
      timeout: 10,
    });
    assert.match(
      missing.error,
      /^Couldn't find an element matching `\{"elementText":"Save"\}` on the app surface within 10 ms \(locator: `[^`]+`\)\.$/
    );

    const unmappable = await findAppElement({
      driver: {},
      criteria: { selector: "#css" },
    });
    assert.match(unmappable.error, /CSS selectors/);
  });

  it("findAppElement builds the locator for the requested platform", async function () {
    const selectors = [];
    const driver = {
      $: async (sel) => {
        selectors.push(sel);
        return { async waitForExist() {} };
      },
    };
    await findAppElement({
      driver,
      criteria: { elementText: "Save" },
      platform: "mac",
    });
    assert.match(selectors[0], /@title="Save"/);
  });

  it("findAppElement distinguishes a dead session from a criteria miss", async function () {
    // driver.$() itself throwing means the session is broken — the error
    // must say so, not blame the author's criteria.
    const broken = await findAppElement({
      driver: {
        $: async () => {
          throw new Error("invalid session id");
        },
      },
      criteria: { elementText: "Save" },
      timeout: 10,
    });
    assert.match(broken.error, /App driver error/);
    assert.match(broken.error, /invalid session id/);
  });

  // ADR 01279: regex and normalized text resolve against the page source.
  // A driver whose elements exist when `exists(selector)` says so. Records
  // every selector and page-source read.
  function sourceDriver(xml, exists) {
    const driver = {
      selectors: [],
      sourceReads: 0,
      async getPageSource() {
        driver.sourceReads += 1;
        return typeof xml === "function" ? xml() : xml;
      },
      async $(selector) {
        driver.selectors.push(selector);
        return {
          selector,
          async waitForExist() {
            if (!exists(selector)) throw new Error("not found");
          },
          async isExisting() {
            return exists(selector);
          },
        };
      },
      async $$(selector) {
        driver.selectors.push(selector);
        return exists(selector) ? [{ selector }, { selector }] : [];
      },
    };
    return driver;
  }

  const calc = (name) =>
    `<?xml version="1.0"?><Window Name="Calculator"><Text AutomationId="CalculatorResults" Name="${name}" /><Button AutomationId="num3Button" Name="Three" /></Window>`;

  it("matches a regex elementText against the Windows Name", async function () {
    const driver = sourceDriver(calc("Display is 3"), (s) => s.includes('@Name="Display is 3"'));
    const found = await findAppElement({
      driver,
      criteria: { elementId: "CalculatorResults", elementText: "/is 3$/" },
      timeout: 0,
      platform: "windows",
    });
    assert.ok(found.element, found.error);
    assert.equal(found.element.selector, '//*[@AutomationId="CalculatorResults" and @Name="Display is 3"]');
  });

  it("matches a regex elementId and elementAria name", async function () {
    const driver = sourceDriver(calc("Display is 3"), (s) => s.includes('@AutomationId="num3Button"'));
    const found = await findAppElement({
      driver,
      criteria: { elementId: "/^num\\d/", elementAria: "/^Thr/" },
      timeout: 0,
      platform: "windows",
    });
    assert.ok(found.element, found.error);
    assert.equal(found.element.selector, '//*[@AutomationId="num3Button" and @Name="Three"]');
  });

  it("ignores invisible format characters in exact text", async function () {
    const raw = "Display is ‭1‬";
    const driver = sourceDriver(calc(raw), (s) => s.includes(`@Name="${raw}"`));
    const found = await findAppElement({
      driver,
      criteria: { elementId: "CalculatorResults", elementText: "Display is 1" },
      timeout: 0,
      platform: "windows",
    });
    assert.ok(found.element, found.error);
    assert.equal(found.element.selector, `//*[@AutomationId="CalculatorResults" and @Name="${raw}"]`);
  });

  it("regex tests the value without invisible format characters", async function () {
    const raw = "Display is ‭12‬";
    const driver = sourceDriver(calc(raw), (s) => s.includes(`@Name="${raw}"`));
    const found = await findAppElement({
      driver,
      criteria: { elementText: "/^Display is 12$/" },
      timeout: 0,
      platform: "windows",
    });
    assert.ok(found.element, found.error);
  });

  it("collapses whitespace in exact text, as web find does", async function () {
    const driver = sourceDriver(calc("Display  is\n3"), (s) => s.includes('@Name="Display  is\n3"'));
    const found = await findAppElement({
      driver,
      criteria: { elementText: "Display is 3" },
      timeout: 0,
      platform: "windows",
    });
    assert.ok(found.element, found.error);
  });

  it("decodes XML entities in the page source", async function () {
    const driver = sourceDriver(calc("A &amp; B &#x202D;7&#x202C;"), (s) => s.includes('@Name="A & B ‭7‬"'));
    const found = await findAppElement({ driver, criteria: { elementText: "A & B 7" }, timeout: 0 });
    assert.ok(found.element, found.error);
  });

  it("keeps a raw-matching plain text find off the page source", async function () {
    const driver = sourceDriver(calc("Display is 3"), (s) => s.includes('@Name="Display is 3"'));
    const found = await findAppElement({ driver, criteria: { elementText: "Display is 3" }, timeout: 0 });
    assert.ok(found.element, found.error);
    assert.equal(driver.sourceReads, 0);
  });

  it("keeps a lone exact elementId on its fast path", async function () {
    const driver = sourceDriver(calc("x"), () => true);
    const found = await findAppElement({ driver, criteria: { elementId: "num3Button" }, timeout: 0 });
    assert.ok(found.element, found.error);
    assert.deepEqual(driver.selectors, ["~num3Button"]);
    assert.equal(driver.sourceReads, 0);
  });

  it("polls the page source until the text appears", async function () {
    let reads = 0;
    const driver = sourceDriver(
      () => calc(++reads > 2 ? "Display is 9" : "Display is 0"),
      (s) => s.includes('@Name="Display is 9"')
    );
    const found = await findAppElement({ driver, criteria: { elementText: "/9$/" }, timeout: 3000 });
    assert.ok(found.element, found.error);
    assert.ok(reads >= 3);
  });

  it("says what text the element with that id has when the text misses", async function () {
    const xml =
      '<Window><Text AutomationId="statusLabel" Name="Signed in as kitt" /></Window>';
    const driver = sourceDriver(xml, () => false);
    const found = await findAppElement({
      driver,
      criteria: { elementId: "statusLabel", elementText: "Signed in as kittens" },
      timeout: 0,
    });
    assert.match(found.error, /^Couldn't find an element matching/);
    assert.match(found.error, /The element with `elementId` `statusLabel` has the text "Signed in as kitt"\.$/);
  });

  it("reports a regex miss without a literal pattern locator", async function () {
    const driver = sourceDriver(calc("Display is 3"), () => false);
    const found = await findAppElement({ driver, criteria: { elementText: "/^nope$/" }, timeout: 0 });
    assert.match(found.error, /^Couldn't find an element matching/);
    assert.doesNotMatch(found.error, /@Name="\/\^nope\$\/"/);
  });

  it("maps macOS text to title, label, and value", async function () {
    const xml = '<XCUIElementTypeApplication><XCUIElementTypeStaticText label="Total: 42" /></XCUIElementTypeApplication>';
    const driver = sourceDriver(xml, (s) => s.includes('@label="Total: 42"'));
    const found = await findAppElement({ driver, criteria: { elementText: "/Total/" }, timeout: 0, platform: "mac" });
    assert.ok(found.element, found.error);
    assert.equal(found.element.selector, '//*[@title="Total: 42" or @label="Total: 42" or @value="Total: 42"]');
  });

  // Android runs in unit tests only: no emulator on the development host.
  it("maps Android text and resource-id", async function () {
    const xml =
      '<hierarchy><android.widget.TextView resource-id="com.x:id/total" text="Total: 42" content-desc="" /></hierarchy>';
    const driver = sourceDriver(xml, (s) => s.includes('@resource-id="com.x:id/total"'));
    const found = await findAppElement({
      driver,
      criteria: { elementId: "/:id\\/total$/", elementText: "/^Total/" },
      timeout: 0,
      platform: "android",
    });
    assert.ok(found.element, found.error);
    assert.equal(found.element.selector, '//*[@resource-id="com.x:id/total" and @text="Total: 42"]');
  });

  it("findAppElements returns every match through the same resolution", async function () {
    const driver = sourceDriver(calc("Display is 3"), (s) => s.includes('@Name="Display is 3"'));
    const found = await findAppElements({ driver, criteria: { elementText: "/is 3/" }, platform: "windows" });
    assert.equal(found.elements.length, 2);
    const none = await findAppElements({ driver, criteria: { elementText: "/zzz/" }, platform: "windows" });
    assert.deepEqual(none.elements, []);
    const bad = await findAppElements({ driver, criteria: { selector: "#css" }, platform: "windows" });
    assert.match(bad.error, /CSS selectors/);
  });

  it("findAppElements takes the exact matches first, as findAppElement does", async function () {
    // A normalized match before the exact one must not become the first hit:
    // the inspector reads the first hit to spot password fields.
    const xml = '<Window><Edit AutomationId="a" Name=" Password " /><Edit AutomationId="b" Name="Password" /></Window>';
    const driver = sourceDriver(xml, (s) => s.includes('@Name="Password"'));
    const found = await findAppElements({ driver, criteria: { elementText: "Password" }, platform: "windows" });
    assert.equal(found.elements.length, 2);
    assert.deepEqual(driver.selectors, ['//*[@Name="Password"]']);
    assert.equal(driver.sourceReads, 0);
  });

  it("findAppElements counts a macOS element whose text and name match only its value", async function () {
    const xml = '<XCUIElementTypeApplication><XCUIElementTypeStaticText value="Save" /></XCUIElementTypeApplication>';
    const driver = sourceDriver(xml, (s) => s.includes('@value="Save"'));
    const found = await findAppElements({ driver, criteria: { elementText: "Save", elementAria: "Save" }, platform: "mac" });
    assert.equal(found.elements.length, 2);
  });

  it("reports a page-source read failure as a driver error, not a miss", async function () {
    const driver = sourceDriver("", () => false);
    driver.getPageSource = async () => {
      throw new Error("invalid session id");
    };
    const found = await findAppElement({ driver, criteria: { elementText: "/Save/" }, timeout: 0, platform: "windows" });
    assert.match(found.error, /^App driver error/);
    assert.match(found.error, /invalid session id/);
  });

  it("matches an iOS elementId against the accessibility identifier XCUITest writes as `name`", async function () {
    const xml = '<XCUIElementTypeApplication><XCUIElementTypeTextField name="titleField" label="Title" /></XCUIElementTypeApplication>';
    const driver = sourceDriver(xml, (s) => s.includes('@name="titleField"'));
    const found = await findAppElement({ driver, criteria: { elementId: "/^titleField$/" }, timeout: 0, platform: "ios" });
    assert.ok(found.element, found.error);
    assert.equal(found.element.selector, '//*[@name="titleField"]');
    assert.deepEqual(buildAppLocator({ elementId: "titleField", elementText: "Title" }, "ios"), {
      strategy: "xpath",
      value: '//*[@name="titleField" and (@title="Title" or @label="Title" or @value="Title")]',
    });
    assert.deepEqual(buildAppLocator({ elementId: "titleField", elementText: "Title" }, "mac").value,
      '//*[@identifier="titleField" and (@title="Title" or @label="Title" or @value="Title")]');
  });

  it("closeAppSurface deregisters and ends the session idempotently", async function () {
    const appSession = createAppSessionState();
    let deleted = 0;
    const entry = {
      name: "a",
      appId: "x",
      driver: {
        async deleteSession() {
          deleted++;
          throw new Error("already gone");
        },
      },
    };
    appSession.surfaces.set("a", entry);
    appSession.activeApp = "a";
    await closeAppSurface({ entry, appSession });
    assert.equal(appSession.surfaces.size, 0);
    assert.equal(appSession.activeApp, undefined);
    assert.equal(deleted, 1);
  });

  it("closeAppSurface re-roots to the app's main window before deleting the session", async function () {
    // After window-switching (ADR 01036), the session may be rooted at a
    // dialog; deleteSession closes whatever the current root is, so the
    // close path must re-switch to the main window first.
    const appSession = createAppSessionState();
    const switches = [];
    const entry = {
      name: "a",
      appId: "x",
      platform: "windows",
      mainWindowHandle: "0xA",
      driver: {
        deleted: false,
        async switchToWindow(handle) {
          switches.push({ handle, afterDelete: this.deleted });
        },
        async deleteSession() {
          this.deleted = true;
        },
      },
    };
    appSession.surfaces.set("a", entry);
    await closeAppSurface({ entry, appSession });
    assert.deepEqual(switches, [{ handle: "0xA", afterDelete: false }]);
    assert.equal(entry.driver.deleted, true);
  });

  it("teardownAppSession closes every surface and kills the server", async function () {
    const appSession = createAppSessionState();
    const killed = [];
    let closed = 0;
    for (const name of ["a", "b"]) {
      appSession.surfaces.set(name, {
        name,
        appId: name,
        driver: {
          async deleteSession() {
            closed++;
          },
        },
      });
    }
    appSession.server = { port: 1, process: { pid: 42 } };
    await teardownAppSession(appSession, async (pid) => {
      killed.push(pid);
    });
    assert.equal(closed, 2);
    assert.deepEqual(killed, [42]);
    assert.equal(appSession.surfaces.size, 0);
    assert.equal(appSession.server, undefined);
    // No-ops safely on undefined.
    await teardownAppSession(undefined, async () => {});
  });

  it("closeAppSurface (android) terminates the app but leaves the shared session", async function () {
    const appSession = createAppSessionState();
    const terminated = [];
    let deleted = 0;
    const driver = {
      async terminateApp(id) {
        terminated.push(id);
      },
      async deleteSession() {
        deleted++;
      },
    };
    appSession.deviceSessions.set("pixel7", {
      driver,
      udid: "emulator-5554",
      foregroundApp: "com.example.a",
    });
    const entry = { name: "a", appId: "com.example.a", driver, deviceName: "pixel7" };
    appSession.surfaces.set("a", entry);
    await closeAppSurface({ entry, appSession });
    // The app was terminated, but the shared device session was NOT deleted.
    assert.deepEqual(terminated, ["com.example.a"]);
    assert.equal(deleted, 0);
    assert.equal(appSession.deviceSessions.get("pixel7").foregroundApp, undefined);
  });

  it("teardownAppSession (android) ends each device session after closing surfaces", async function () {
    const appSession = createAppSessionState();
    let sessionDeleted = 0;
    const driver = {
      async terminateApp() {},
      async deleteSession() {
        sessionDeleted++;
      },
    };
    appSession.deviceSessions.set("pixel7", { driver, udid: "emulator-5554" });
    appSession.surfaces.set("a", {
      name: "a",
      appId: "com.example.a",
      driver,
      deviceName: "pixel7",
    });
    await teardownAppSession(appSession, async () => {});
    assert.equal(sessionDeleted, 1);
    assert.equal(appSession.deviceSessions.size, 0);
  });

  it("ensureAppForeground activates only on a real switch (android)", async function () {
    const appSession = createAppSessionState();
    const activated = [];
    const driver = {
      async activateApp(id) {
        activated.push(id);
      },
    };
    appSession.deviceSessions.set("pixel7", {
      driver,
      udid: "emulator-5554",
      foregroundApp: "com.example.a",
    });
    // Already foreground -> no activate.
    await ensureAppForeground(
      { name: "a", appId: "com.example.a", deviceName: "pixel7" },
      appSession
    );
    assert.deepEqual(activated, []);
    // Different app on the device -> activate + update foreground.
    await ensureAppForeground(
      { name: "b", appId: "com.example.b", deviceName: "pixel7" },
      appSession
    );
    assert.deepEqual(activated, ["com.example.b"]);
    assert.equal(appSession.deviceSessions.get("pixel7").foregroundApp, "com.example.b");
    // Desktop surface (no deviceName) -> no-op.
    await ensureAppForeground({ name: "c", appId: "x" }, appSession);
    assert.deepEqual(activated, ["com.example.b"]);
  });

  it("ensureAppForeground errors when the device session is missing (android)", async function () {
    const appSession = createAppSessionState();
    // Surface carries a deviceName but no session was registered for it.
    const { error } = await ensureAppForeground(
      { name: "a", appId: "com.example.a", deviceName: "pixel7" },
      appSession
    );
    assert.match(error, /no active session for device "pixel7"/);
  });
});

describe("Windows console-orphan sweep (issue #501)", function () {
  it("listWindowsDescendantPids walks the whole descendant subtree", async function () {
    // 42 -> 100 -> 101, plus a sibling tree (200) that must NOT be included.
    const table = [
      { pid: 100, ppid: 42 },
      { pid: 101, ppid: 100 },
      { pid: 200, ppid: 1 },
      { pid: 201, ppid: 200 },
    ];
    const snap = await listWindowsDescendantPids(42, async () => table);
    assert.deepEqual([...snap].sort((a, b) => a - b), [100, 101]);
  });

  it("listWindowsDescendantPids returns empty when the table query fails", async function () {
    const snap = await listWindowsDescendantPids(42, async () => {
      throw new Error("no powershell");
    });
    assert.equal(snap.size, 0);
  });

  it("reapConsoleOrphans force-kills only the snapshotted pids still alive", async function () {
    const alive = new Set([1, 2, 3]);
    const killed = [];
    const reaped = await reapConsoleOrphans([1, 2, 4], {
      isAlive: (p) => alive.has(p),
      forceKill: (p) => killed.push(p),
    });
    // 4 was already dead -> not reaped; 3 wasn't in the snapshot -> untouched.
    assert.deepEqual(reaped, [1, 2]);
    assert.deepEqual(killed, [1, 2]);
  });

  it("snapshotAppServerDescendants only sweeps on Windows and skips a dead server", async function () {
    const table = [{ pid: 100, ppid: 42 }];
    const snap = await snapshotAppServerDescendants(42, {
      isAlive: () => true,
      runQuery: async () => table,
    });
    if (process.platform === "win32") {
      assert.deepEqual([...snap], [100]);
    } else {
      assert.equal(snap.size, 0);
    }
    // A dead server pid never triggers the (subprocess) table query.
    let queried = false;
    const snap2 = await snapshotAppServerDescendants(42, {
      isAlive: () => false,
      runQuery: async () => {
        queried = true;
        return table;
      },
    });
    assert.equal(snap2.size, 0);
    assert.equal(queried, false);
  });

  it("uses a real liveness probe by default (a long-dead pid is neither swept nor reaped)", async function () {
    // Exercises the default isAlive (process.kill(pid, 0) → ESRCH) without
    // injected fakes. An astronomically high pid is guaranteed dead.
    const deadPid = 2147483646;
    const snap = await snapshotAppServerDescendants(deadPid);
    assert.equal(snap.size, 0);
    const reaped = await reapConsoleOrphans([deadPid]);
    assert.deepEqual(reaped, []);
  });

  it("teardownAppSession returns a pooled server instead of killing it (ADR 01115)", async function () {
    const appSession = createAppSessionState();
    const released = [];
    appSession.server = { port: 1, process: { pid: 42 }, release: () => released.push(42) };
    const killed = [];
    let swept = false;
    await teardownAppSession(appSession, async (pid) => killed.push(pid), {
      // The orphan sweep force-kills the server's descendants; it must never
      // run against a server that stays alive for the next context.
      runQuery: async () => {
        swept = true;
        return [];
      },
    });
    assert.deepEqual(released, [42]);
    assert.deepEqual(killed, []);
    assert.equal(swept, false);
    assert.equal(appSession.server, undefined);
  });

  it("teardownAppSession kills a pooled server when a session failed to close (ADR 01115)", async function () {
    // A session left open could keep the simulator claimed on the next
    // context, so the server must not go back to the pool.
    const appSession = createAppSessionState();
    const released = [];
    appSession.server = { port: 1, process: { pid: 42 }, release: () => released.push(42) };
    appSession.deviceSessions.set("iPhone 15", {
      driver: {
        async deleteSession() {
          throw new Error("WDA crashed");
        },
      },
    });
    const killed = [];
    await teardownAppSession(appSession, async (pid) => killed.push(pid), {
      runQuery: async () => [],
    });
    assert.deepEqual(released, []);
    assert.deepEqual(killed, [42]);
    assert.equal(appSession.server, undefined);
  });

  it("teardownAppSession kills a pooled server when the context left another session open (ADR 01115)", async function () {
    // e.g. a mobile-web (Safari) session the browser sweep couldn't delete.
    const appSession = createAppSessionState();
    const released = [];
    appSession.server = { port: 1, process: { pid: 42 }, release: () => released.push(42) };
    appSession.sessionLeftOpen = true;
    const killed = [];
    await teardownAppSession(appSession, async (pid) => killed.push(pid), {
      runQuery: async () => [],
    });
    assert.deepEqual(released, []);
    assert.deepEqual(killed, [42]);
  });

  it("teardownAppSession snapshots before the kill, then reaps detached survivors", async function () {
    if (process.platform !== "win32") this.skip();
    const appSession = createAppSessionState();
    appSession.server = { port: 1, process: { pid: 42 } };
    const events = [];
    // 42 is the server; 500 -> 501 are descendants that detach and survive the
    // tree-kill (still alive afterward), so they must be force-reaped.
    const alive = new Set([42, 500, 501]);
    await teardownAppSession(
      appSession,
      async (pid) => {
        events.push(["kill", pid]);
        alive.delete(42);
      },
      {
        isAlive: (p) => alive.has(p),
        runQuery: async () => [
          { pid: 500, ppid: 42 },
          { pid: 501, ppid: 500 },
        ],
        forceKill: (p) => {
          events.push(["reap", p]);
          alive.delete(p);
        },
      }
    );
    assert.deepEqual(events, [
      ["kill", 42],
      ["reap", 500],
      ["reap", 501],
    ]);
    assert.equal(appSession.server, undefined);
  });
});

describe("createAppServerPool (one app Appium server reused across contexts, ADR 01115)", function () {
  let nextPid = 100;
  const starter = (log) => async () => {
    const server = { port: nextPid, process: { pid: nextPid, exitCode: null, signalCode: null } };
    nextPid++;
    log.push(server.process.pid);
    return server;
  };

  it("hands a released server to the next context with the same launch key", async function () {
    const pool = createAppServerPool();
    const started = [];
    const a = await pool.acquire("ios", starter(started));
    a.release();
    const b = await pool.acquire("ios", starter(started));
    assert.equal(b.port, a.port);
    assert.equal(started.length, 1);
  });

  it("never hands one server to two contexts at once", async function () {
    const pool = createAppServerPool();
    const started = [];
    const [a, b] = await Promise.all([
      pool.acquire("ios", starter(started)),
      pool.acquire("ios", starter(started)),
    ]);
    assert.notEqual(a.port, b.port);
    assert.equal(started.length, 2);
  });

  it("starts a separate server for a different launch key", async function () {
    const pool = createAppServerPool();
    const started = [];
    (await pool.acquire("ios", starter(started))).release();
    const other = await pool.acquire("ios-other-env", starter(started));
    assert.equal(started.length, 2);
    assert.equal(other.port, started[1]);
  });

  it("drops an idle server whose process exited and starts a fresh one", async function () {
    const pool = createAppServerPool();
    const started = [];
    const a = await pool.acquire("ios", starter(started));
    a.release();
    a.process.exitCode = 1;
    const b = await pool.acquire("ios", starter(started));
    assert.notEqual(b.port, a.port);
    assert.deepEqual(pool.drain().map((s) => s.port), [b.port]);
  });

  it("ignores a second release of the same hand-out", async function () {
    // A double release must not put one server in the idle list twice, or
    // two later contexts would share it.
    const pool = createAppServerPool();
    const started = [];
    const a = await pool.acquire("ios", starter(started));
    a.release();
    a.release();
    const b = await pool.acquire("ios", starter(started));
    const c = await pool.acquire("ios", starter(started));
    assert.notEqual(b.port, c.port);
  });

  it("drain returns every server once, held or idle, for the run-end shutdown", async function () {
    const pool = createAppServerPool();
    const started = [];
    const a = await pool.acquire("ios", starter(started));
    const b = await pool.acquire("ios", starter(started));
    a.release();
    assert.deepEqual(pool.drain().map((s) => s.port).sort(), [a.port, b.port].sort());
    assert.deepEqual(pool.drain(), []);
  });
});

// ADR 01273: a run never closes or restarts an app it didn't launch. The
// window/running probes are injected through serverDeps so these stay hermetic.
describe("apps that were already running (ADR 01273)", function () {
  const preflighted = () => {
    const appSession = createAppSessionState();
    appSession.appiumEntry = "/x/appium/index.js";
    appSession.appiumHome = "/x";
    return appSession;
  };
  // NovaWindows reports the attached window as a 0x-padded hex string.
  const windowsDriver = (handle) => ({
    deleted: 0,
    async deleteSession() {
      this.deleted++;
    },
    async getWindowHandle() {
      return `0x${handle.toString(16).padStart(8, "0")}`;
    },
  });
  const winDeps = (driver, before) => ({
    startServer: async () => ({ port: 1, process: {} }),
    startDriver: async () => driver,
    listTopLevelWindows: async () => new Set(before),
  });

  it("marks a Windows surface attached when its window existed before launch, warns, and never closes it", async function () {
    const appSession = preflighted();
    const driver = windowsDriver(0x1014c);
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\notepad.exe" } },
      appSession,
      platform: "windows",
      serverDeps: winDeps(driver, [0x1014c, 0x2000]),
    });
    assert.equal(result.status, "PASS");
    assert.match(result.description, /already running/);
    const entry = appSession.surfaces.get("notepad");
    assert.equal(entry.launchedByUs, false);
    await closeAppSurface({ entry, appSession });
    assert.equal(driver.deleted, 0);
    assert.equal(appSession.surfaces.size, 0);
  });

  it("turns off Appium's idle timeout for Windows sessions, whose expiry would close an attached window", async function () {
    const appSession = preflighted();
    let caps;
    const driver = windowsDriver(0x1014c);
    await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\notepad.exe" } },
      appSession,
      platform: "windows",
      serverDeps: {
        ...winDeps(driver, [0x1014c]),
        startDriver: async (c) => ((caps = c), driver),
      },
    });
    assert.equal(caps["appium:newCommandTimeout"], 0);
  });

  it("keeps the Windows idle timeout off even when driverOptions set one", async function () {
    const appSession = preflighted();
    let caps;
    const driver = windowsDriver(0x1014c);
    await startAppSurface({
      config: {},
      step: {
        startSurface: {
          app: "C:/x/notepad.exe",
          driverOptions: {
            "appium:newCommandTimeout": 300,
            "appium:options": { newCommandTimeout: 300 },
          },
        },
      },
      appSession,
      platform: "windows",
      serverDeps: {
        ...winDeps(driver, [0x1014c]),
        startDriver: async (c) => ((caps = c), driver),
      },
    });
    assert.equal(caps["appium:newCommandTimeout"], 0);
    assert.equal(caps["appium:options"].newCommandTimeout, undefined);
  });

  it("teardown leaves an attached Windows surface's window open", async function () {
    const appSession = preflighted();
    const driver = windowsDriver(0x1014c);
    await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\notepad.exe" } },
      appSession,
      platform: "windows",
      serverDeps: winDeps(driver, [0x1014c]),
    });
    await teardownAppSession(appSession, async () => {}, {
      isAlive: () => false,
    });
    assert.equal(driver.deleted, 0);
  });

  it("doesn't close an attached Windows window when readiness fails", async function () {
    const appSession = preflighted();
    const driver = windowsDriver(0x1014c);
    driver.$ = async () => ({
      async waitForExist() {
        throw new Error("nope");
      },
    });
    const result = await startAppSurface({
      config: {},
      step: {
        startSurface: {
          app: "C:\\x\\notepad.exe",
          waitUntil: { find: { elementText: "Ready" } },
          timeout: 10,
        },
      },
      appSession,
      platform: "windows",
      serverDeps: winDeps(driver, [0x1014c]),
    });
    assert.equal(result.status, "FAIL");
    assert.equal(driver.deleted, 0);
  });

  it("still closes a Windows window the launch created", async function () {
    const appSession = preflighted();
    const driver = windowsDriver(0x3000);
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\charmap.exe" } },
      appSession,
      platform: "windows",
      serverDeps: winDeps(driver, [0x1014c]),
    });
    assert.doesNotMatch(result.description, /already running/);
    const entry = appSession.surfaces.get("charmap");
    assert.equal(entry.launchedByUs, true);
    await closeAppSurface({ entry, appSession });
    assert.equal(driver.deleted, 1);
  });

  it("keeps the old behavior when the window snapshot fails", async function () {
    const appSession = preflighted();
    const driver = windowsDriver(0x1014c);
    await startAppSurface({
      config: {},
      step: { startSurface: { app: "C:\\x\\notepad.exe" } },
      appSession,
      platform: "windows",
      serverDeps: {
        ...winDeps(driver, []),
        listTopLevelWindows: async () => {
          throw new Error("UIA unavailable");
        },
      },
    });
    assert.equal(appSession.surfaces.get("notepad").launchedByUs, true);
  });

  const macStart = async (app, running, extra = {}) => {
    const appSession = preflighted();
    let caps;
    const result = await startAppSurface({
      config: {},
      step: { startSurface: { app, ...extra } },
      appSession,
      platform: "mac",
      serverDeps: {
        startServer: async () => ({ port: 1, process: {} }),
        startDriver: async (capabilities) => {
          caps = capabilities;
          return { async deleteSession() {} };
        },
        probeRunningMacApp: async () => running,
      },
    });
    return { result, caps, appSession };
  };

  it("attaches to a running macOS app by bundle id without relaunching or terminating it", async function () {
    const { result, caps, appSession } = await macStart(
      "/Applications/TextEdit.app",
      "com.apple.TextEdit",
      { args: ["/tmp/x.txt"] }
    );
    assert.equal(result.status, "PASS");
    assert.equal(caps["appium:bundleId"], "com.apple.TextEdit");
    assert.equal(caps["appium:appPath"], undefined);
    assert.equal(caps["appium:noReset"], true);
    assert.equal(caps["appium:skipAppKill"], true);
    assert.match(result.description, /already running/);
    assert.match(result.description, /args/);
    assert.equal(appSession.surfaces.get("TextEdit").launchedByUs, false);
  });

  it("keeps the macOS attach caps even when driverOptions try to override them", async function () {
    const { caps } = await macStart("/Applications/TextEdit.app", "com.apple.TextEdit", {
      driverOptions: {
        "appium:skipAppKill": false,
        "appium:noReset": false,
        "appium:appPath": "/Applications/TextEdit.app",
        "appium:bundleId": "com.example.other",
      },
    });
    assert.equal(caps["appium:skipAppKill"], true);
    assert.equal(caps["appium:noReset"], true);
    assert.equal(caps["appium:appPath"], undefined);
    assert.equal(caps["appium:bundleId"], "com.apple.TextEdit");
  });

  it("keeps the macOS attach caps when driverOptions nest overrides in appium:options", async function () {
    const { caps } = await macStart("/Applications/TextEdit.app", "com.apple.TextEdit", {
      driverOptions: {
        "appium:options": {
          skipAppKill: false,
          noReset: false,
          appPath: "/Applications/TextEdit.app",
          bundleId: "com.example.other",
          showServerLogs: true,
        },
      },
    });
    assert.deepEqual(caps["appium:options"], { showServerLogs: true });
    assert.equal(caps["appium:skipAppKill"], true);
  });

  it("leaves nested driverOptions alone for a macOS app that isn't running", async function () {
    const { caps } = await macStart("com.apple.TextEdit", null, {
      driverOptions: { "appium:options": { noReset: true } },
    });
    assert.deepEqual(caps["appium:options"], { noReset: true });
  });

  it("doesn't warn about ignored env when the macOS attach step's env is empty", async function () {
    const { result } = await macStart("/Applications/TextEdit.app", "com.apple.TextEdit", { env: {} });
    assert.match(result.description, /already running/);
    assert.doesNotMatch(result.description, /ignored/);
  });

  it("warns that env was ignored when a macOS attach step sets only env", async function () {
    const { result } = await macStart("/Applications/TextEdit.app", "com.apple.TextEdit", { env: { FOO: "bar" } });
    assert.match(result.description, /ignored/);
  });

  it("launches a macOS app that isn't running as before", async function () {
    const { result, caps, appSession } = await macStart(
      "com.apple.TextEdit",
      null
    );
    assert.equal(caps["appium:noReset"], undefined);
    assert.equal(caps["appium:skipAppKill"], undefined);
    assert.doesNotMatch(result.description, /already running/);
    assert.equal(appSession.surfaces.get("TextEdit").launchedByUs, true);
  });

  it("the real Windows window list resolves to a set of handles", async function () {
    if (process.platform !== "win32") this.skip();
    this.timeout(20000);
    const handles = await listTopLevelWindows();
    assert.ok(handles instanceof Set);
    for (const h of handles) assert.ok(Number.isInteger(h) && h > 0);
  });

  it("the real macOS probe reports Finder as running by bundle id", async function () {
    if (process.platform !== "darwin") this.skip();
    this.timeout(20000);
    assert.equal(await probeRunningMacApp("com.apple.finder"), "com.apple.finder");
  });
});
