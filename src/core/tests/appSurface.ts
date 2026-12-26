// Native app surfaces (phase A1 of docs/design/native-app-surfaces.md).
// The top half is pure helpers — identifier classification, default surface
// naming, native-selector escape-hatch classification, and the per-platform
// semantic-locator mappings (A1 ships the Windows/UIA column) — unit-testable
// without a Windows host. The bottom half is the runtime: the per-context app
// session (its own Appium server, homed at the runtime cache with every
// other Appium server), the preflight that converts environment gaps into SKIPs, and
// the app-side implementations of startSurface / find / click / type /
// screenshot / closeSurface.

import fs from "node:fs";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import {
  resolveHeavyDepPathInCache,
  ensureRuntimeInstalled,
} from "../../runtime/loader.js";
import { getRuntimeDir } from "../../runtime/cacheDir.js";
import {
  applyManagedWdaCapabilities,
  locateManagedWda,
  type ManagedWdaHit,
} from "../../runtime/wdaProducts.js";
import { log, invalidStepMessage } from "../utils.js";
import {
  snapshotAppWindows,
  rewriteXPathForScopedFind,
  appWindowRect,
} from "./appWindows.js";
import { normalizeDeviceDescriptor } from "./androidEmulator.js";
import { iosMajorOfRuntime } from "./iosSimulator.js";
import { APP_GESTURES } from "./appGestures.js";
import { isMobileTargetPlatform } from "./mobilePlatform.js";
import {
  stepTargetsAppSurface,
  stepOpensAppSurface,
} from "../../runtime/browserStepKeys.js";
import {
  activateSurface,
  type ActiveSurfaceTracker,
} from "./activeSurface.js";
import { validate } from "../../common/src/validate.js";
import { restartNarration } from "../narration.js";

export {
  classifyAppIdentifier,
  defaultAppSurfaceName,
  classifyNativeSelector,
  buildUiaLocator,
  buildAxLocator,
  buildUiAutomator2Locator,
  buildXCUITestLocator,
  createAppSessionState,
  appSurfacePreflight,
  // Exported as a test seam: the JXA probe must return a definitive boolean
  // on a real macOS host (a null there means the AXIsProcessTrusted bind
  // regressed), which the injectable `deps.probeAccessibility` can't catch.
  probeMacAccessibility,
  probeMacScreenRecording,
  isAppDriverRequired,
  stepTargetsAppSurface,
  resolveAppSurfaceRef,
  ensureAppForeground,
  startAppSurface,
  findAppElement,
  findAppElements,
  appSelector,
  buildAppLocator,
  closeAppSurface,
  teardownAppSession,
  createAppServerPool,
  snapshotAppServerDescendants,
  reapConsoleOrphans,
  listWindowsDescendantPids,
  queryWindowsProcessTable,
  // Exported as test seams: the real ADR 01273 probes must work on their host.
  listTopLevelWindows,
  probeRunningMacApp,
  // Exported as a test seam: the manifest-staleness rules are load-bearing
  // (a stale manifest makes the lazily-installed driver invisible to Appium).
  invalidateStaleAppiumManifest,
  probeIosToolchain,
};
export type { AppSessionState, AppSurfaceEntry, AppServerPool };

type AppIdentifierKind = "path" | "aumid" | "id";

// Classify an `app` identifier by syntax — never by a user-supplied type enum:
// a path separator (or drive prefix) marks a filesystem path, even one with a
// `!` in a folder name; otherwise `!` plus `_` marks a UWP AppUserModelID (the
// same test NovaWindows applies), a reverse-DNS token marks a
// bundle/package/desktop-file id, and anything else is treated as a
// (relative) executable path, such as `Probe!Test.exe`.
function classifyAppIdentifier(app: string): AppIdentifierKind {
  if (/[\\/]/.test(app) || /^[A-Za-z]:/.test(app)) return "path";
  if (app.includes("!") && app.includes("_")) return "aumid";
  if (/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){2,}$/.test(app)) return "id";
  return "path";
}

// The default surface-registry name for an app: the executable basename
// without extension for paths (`notepad.exe` → `notepad`,
// `Calculator.app` → `Calculator`), the final dot-segment for reverse-DNS ids
// (`com.apple.TextEdit` → `TextEdit`), and the package family name's app token
// (before the publisher-hash suffix) for AUMIDs
// (`Microsoft.WindowsCalculator_8wekyb3d8bbwe!App` → `WindowsCalculator`).
function defaultAppSurfaceName(app: string): string {
  const kind = classifyAppIdentifier(app);
  if (kind === "aumid") {
    const familyName = app.split("!")[0];
    const lastSegment = familyName.split(".").pop() ?? familyName;
    return lastSegment.split("_")[0] || app;
  }
  if (kind === "id") {
    return app.split(".").pop() || app;
  }
  const basename = app.split(/[\\/]/).pop() ?? app;
  const withoutExtension = basename.replace(/\.[A-Za-z0-9]+$/, "");
  return withoutExtension || basename;
}

type NativeSelectorKind = "xpath" | "accessibilityId" | "css";

// The `selector` escape hatch on app surfaces accepts platform-native
// locators, detected by syntax: `/…`/`(…` is XPath (every native driver
// speaks it; `/` also covers the recorder's absolute `/*/…` paths, and no CSS
// selector starts with `/`), `~…` is an accessibility id. Anything else is
// CSS — browser-only, so callers reject it on app surfaces with a pointer to
// these forms.
function classifyNativeSelector(selector: string): NativeSelectorKind {
  if (selector.startsWith("/") || selector.startsWith("(")) return "xpath";
  if (selector.startsWith("~")) return "accessibilityId";
  return "css";
}

// Escape a value for embedding in an XPath string literal. Values without
// double quotes embed directly; values with them use concat() (XPath 1.0 has
// no character escaping inside literals).
function xpathLiteral(value: string): string {
  if (!value.includes('"')) return `"${value}"`;
  const parts = value
    .split('"')
    .map((part) => `"${part}"`)
    .join(`, '"', `);
  return `concat(${parts})`;
}

// A field value as the locator builders take it: one value, or (ADR 01279)
// every raw value a page-source pass resolved it to.
type FieldValue = string | string[];

// One XPath test: any of the attributes equals any of the values. A single
// attribute and value stays bare; anything more is a parenthesized or-group.
function attrEquals(attrs: string[], value: FieldValue): string {
  const tests = [value]
    .flat()
    .flatMap((v) => attrs.map((attr) => `@${attr}=${xpathLiteral(v)}`));
  return tests.length === 1 ? tests[0] : `(${tests.join(" or ")})`;
}

// Map an ARIA-ish role to a UIA ControlType tag (XPath element name in the
// Windows driver's XML view). Unknown roles pass through capitalized so new
// control types work without a table update.
function uiaControlType(role: string): string {
  const known: Record<string, string> = {
    button: "Button",
    checkbox: "CheckBox",
    combobox: "ComboBox",
    dialog: "Window",
    document: "Document",
    link: "Hyperlink",
    list: "List",
    listitem: "ListItem",
    menu: "Menu",
    menuitem: "MenuItem",
    radio: "RadioButton",
    slider: "Slider",
    tab: "TabItem",
    table: "Table",
    text: "Text",
    textbox: "Edit",
    toolbar: "ToolBar",
    tree: "Tree",
    treeitem: "TreeItem",
    window: "Window",
  };
  return (
    known[role.toLowerCase()] ?? role.charAt(0).toUpperCase() + role.slice(1)
  );
}

// Build a Windows (UIA) locator from the shared semantic element fields —
// the A1 column of the design's mapping table: elementText → @Name,
// elementId → AutomationId, elementAria → ControlType (+ @Name),
// elementTestId → AutomationId. Returns null when no supported field is
// present (the caller reports which fields ARE supported on app surfaces).
// A lone elementId/elementTestId uses the driver's "accessibility id"
// strategy (the AutomationId fast path); anything combined compiles to XPath.
function buildUiaLocator(criteria: {
  elementText?: FieldValue;
  elementId?: FieldValue;
  elementTestId?: FieldValue;
  elementAria?: { role?: string; name?: FieldValue } | string;
  [key: string]: any;
}): { strategy: string; value: string } | null {
  const automationId = criteria.elementId ?? criteria.elementTestId;
  const aria =
    typeof criteria.elementAria === "string"
      ? { name: criteria.elementAria }
      : criteria.elementAria;

  const predicates: string[] = [];
  if (automationId !== undefined)
    predicates.push(attrEquals(["AutomationId"], automationId));
  if (criteria.elementText !== undefined)
    predicates.push(attrEquals(["Name"], criteria.elementText));
  // elementText and elementAria's name both map to @Name on Windows; when
  // they carry the same value, one predicate suffices (two would be
  // redundant; two DIFFERENT values are rejected upstream in buildAppLocator
  // as an impossible match).
  if (aria?.name !== undefined && aria.name !== criteria.elementText)
    predicates.push(attrEquals(["Name"], aria.name));

  const tag = aria?.role ? uiaControlType(aria.role) : undefined;

  if (!tag && predicates.length === 0) return null;

  // Fast path: a lone AutomationId maps to the accessibility id strategy.
  // (predicates.length === 1 with automationId set already implies no
  // elementText/aria-name predicate joined it.)
  if (typeof automationId === "string" && predicates.length === 1 && !tag) {
    return { strategy: "accessibility id", value: automationId };
  }

  const predicate = predicates.length ? `[${predicates.join(" and ")}]` : "";
  return { strategy: "xpath", value: `//${tag ?? "*"}${predicate}` };
}

// Map an ARIA-ish role to an XCUIElementType tag (XPath element name in the
// Mac2 driver's XML view). Unknown roles pass through capitalized so new
// element types work without a table update (image → XCUIElementTypeImage).
function xcuiElementType(role: string): string {
  const known: Record<string, string> = {
    button: "Button",
    checkbox: "CheckBox",
    combobox: "ComboBox",
    dialog: "Dialog",
    link: "Link",
    list: "Table",
    listitem: "Cell",
    menu: "Menu",
    menuitem: "MenuItem",
    radio: "RadioButton",
    slider: "Slider",
    tab: "TabGroup",
    table: "Table",
    text: "StaticText",
    textbox: "TextField",
    toolbar: "Toolbar",
    tree: "Outline",
    treeitem: "OutlineRow",
    window: "Window",
  };
  const tag =
    known[role.toLowerCase()] ?? role.charAt(0).toUpperCase() + role.slice(1);
  return `XCUIElementType${tag}`;
}

// Build a macOS (AX) locator from the shared semantic element fields — the A2
// column of the design's mapping table: elementText → AXTitle, elementId →
// AXIdentifier, elementAria → AXRole (+ AXTitle), elementTestId →
// AXIdentifier. Returns null when no supported field is present. A lone
// elementId/elementTestId uses the driver's "accessibility id" strategy (the
// AXIdentifier fast path); anything combined compiles to XPath. Accessible
// names deviate from the pure-AXTitle column on purpose: macOS controls split
// their name across the Mac2 view's `title` and `label` attributes (buttons
// carry title, static text carries label), so name predicates match either.
function buildAxLocator(
  criteria: {
    elementText?: FieldValue;
    elementId?: FieldValue;
    elementTestId?: FieldValue;
    elementAria?: { role?: string; name?: FieldValue } | string;
    [key: string]: any;
  },
  // The attribute the page source writes the accessibility identifier to.
  idAttribute = "identifier"
): { strategy: string; value: string } | null {
  const identifier = criteria.elementId ?? criteria.elementTestId;
  const aria =
    typeof criteria.elementAria === "string"
      ? { name: criteria.elementAria }
      : criteria.elementAria;

  const namePredicate = (value: FieldValue) =>
    attrEquals(["title", "label"], value);
  // elementText means "the element's visible text", which macOS controls
  // expose as AXTitle (buttons), label (static text), or AXValue (text
  // views, value displays) — so text matching also covers @value, while
  // elementAria's accessible-NAME matching deliberately does not.
  const textPredicate = (value: FieldValue) =>
    attrEquals(["title", "label", "value"], value);

  const predicates: string[] = [];
  if (identifier !== undefined)
    predicates.push(attrEquals([idAttribute], identifier));
  if (criteria.elementText !== undefined)
    predicates.push(textPredicate(criteria.elementText));
  // elementText and elementAria's name both map to the accessible name on
  // macOS; when they carry the same value, one predicate suffices (two
  // DIFFERENT values are rejected upstream in buildAppLocator as an
  // impossible match).
  if (aria?.name !== undefined && aria.name !== criteria.elementText)
    predicates.push(namePredicate(aria.name));

  const tag = aria?.role ? xcuiElementType(aria.role) : undefined;

  if (!tag && predicates.length === 0) return null;

  // Fast path: a lone AXIdentifier maps to the accessibility id strategy.
  if (typeof identifier === "string" && predicates.length === 1 && !tag) {
    return { strategy: "accessibility id", value: identifier };
  }

  const joined = predicates
    .map((p, i) =>
      // The or-group already carries its own parens; a lone or-group drops
      // the redundant outer pair when it is the only predicate.
      predicates.length === 1 && p.startsWith("(") && i === 0
        ? p.slice(1, -1)
        : p
    )
    .join(" and ");
  const predicate = predicates.length ? `[${joined}]` : "";
  return { strategy: "xpath", value: `//${tag ?? "*"}${predicate}` };
}

// Map an ARIA-ish role to an Android widget class (the fully-qualified class
// name UiAutomator2 exposes as an element's tag / `class` attribute). Unknown
// roles pass through under the android.widget package, capitalized, so new
// widgets work without a table update.
function androidWidgetClass(role: string): string {
  const known: Record<string, string> = {
    button: "android.widget.Button",
    checkbox: "android.widget.CheckBox",
    combobox: "android.widget.Spinner",
    dialog: "android.app.Dialog",
    image: "android.widget.ImageView",
    link: "android.widget.TextView",
    list: "android.widget.ListView",
    listitem: "android.widget.TextView",
    menu: "android.widget.Menu",
    menuitem: "android.widget.MenuItem",
    radio: "android.widget.RadioButton",
    slider: "android.widget.SeekBar",
    spinner: "android.widget.Spinner",
    switch: "android.widget.Switch",
    tab: "android.widget.TabWidget",
    text: "android.widget.TextView",
    textbox: "android.widget.EditText",
    toolbar: "android.widget.Toolbar",
    window: "android.widget.FrameLayout",
  };
  return (
    known[role.toLowerCase()] ??
    `android.widget.${role.charAt(0).toUpperCase() + role.slice(1)}`
  );
}

// Build an Android (UiAutomator2) locator from the shared semantic element
// fields — the A3 column of the design's mapping table: elementText → @text,
// elementId/elementTestId → resource-id, elementAria → widget class (+
// content-desc), and the accessible name → @content-desc. Returns null when no
// supported field is present.
//
// Two Android-specific rules distinguish this column from the desktop ones:
//   1. A lone elementId/elementTestId uses the driver's `id` strategy
//      (resource-id, auto-prefixed with the current appPackage) — NOT the
//      "accessibility id" strategy, which on UiAutomator2 means content-desc.
//   2. elementText (@text) and elementAria's name (@content-desc) are DISTINCT
//      attributes, so both can apply at once — no name collision (that rule
//      lives per-platform in buildAppLocator and does not fire for android).
function buildUiAutomator2Locator(criteria: {
  elementText?: FieldValue;
  elementId?: FieldValue;
  elementTestId?: FieldValue;
  elementAria?: { role?: string; name?: FieldValue } | string;
  [key: string]: any;
}): { strategy: string; value: string } | null {
  const resourceId = criteria.elementId ?? criteria.elementTestId;
  const aria =
    typeof criteria.elementAria === "string"
      ? { name: criteria.elementAria }
      : criteria.elementAria;

  const predicates: string[] = [];
  if (resourceId !== undefined)
    predicates.push(attrEquals(["resource-id"], resourceId));
  if (criteria.elementText !== undefined)
    predicates.push(attrEquals(["text"], criteria.elementText));
  if (aria?.name !== undefined)
    predicates.push(attrEquals(["content-desc"], aria.name));

  const tag = aria?.role ? androidWidgetClass(aria.role) : undefined;

  if (!tag && predicates.length === 0) return null;

  // A lone resource-id: a `pkg:id/name` uses the `id` strategy as-is. A bare
  // one can't: `id` prefixes the app package, which never matches a WebView
  // element's bare id (ADR 01280). Match it exactly, or as a native id's
  // short name (what the prefix used to match).
  if (typeof resourceId === "string" && predicates.length === 1 && !tag) {
    if (resourceId.includes(":id/")) return { strategy: "id", value: resourceId };
    const suffix = `:id/${resourceId}`;
    return {
      strategy: "xpath",
      value: `//*[${attrEquals(["resource-id"], resourceId)} or substring(@resource-id, string-length(@resource-id) - ${suffix.length - 1})=${xpathLiteral(suffix)}]`,
    };
  }

  const predicate = predicates.length ? `[${predicates.join(" and ")}]` : "";
  return { strategy: "xpath", value: `//${tag ?? "*"}${predicate}` };
}

// Build an iOS (XCUITest) locator from the shared semantic element fields.
// XCUITest shares the XCUI role taxonomy with Mac2, so this column reuses the
// AX/XCUI mapping semantics for role/name/text while running against iOS.
// XCUITest writes the accessibility identifier as `name`, not `identifier`.
function buildXCUITestLocator(criteria: {
  elementText?: FieldValue;
  elementId?: FieldValue;
  elementTestId?: FieldValue;
  elementAria?: { role?: string; name?: FieldValue } | string;
  [key: string]: any;
}): { strategy: string; value: string } | null {
  return buildAxLocator(criteria, "name");
}

// ---------------------------------------------------------------------------
// Runtime: app sessions, preflight, and app-side step implementations.
// ---------------------------------------------------------------------------

// Per-platform native-driver table — the adapter seam from
// docs/design/native-app-surfaces.md §Driver architecture. Driver choice is
// an implementation detail behind this table: descriptors never name a
// driver, so swapping one is a code change here, not a schema change. Each
// platform phase adds its row (A1 windows/NovaWindows, A2 mac/Mac2).
interface AppDriverPlatform {
  driverPackage: string;
  // Human label for skip/fail guidance ("the Windows app driver (…)").
  driverLabel: string;
  platformName: string;
  automationName: string;
  // The platform's semantic-locator column (UIA on Windows, AX on macOS,
  // UiAutomator2 on Android).
  buildLocator(criteria: {
    [key: string]: any;
  }): { strategy: string; value: string } | null;
  // Session capabilities for launching `appId` with this platform's driver.
  // `extras` carries platform-specific runtime context (e.g. the android
  // device udid); desktop rows ignore it.
  buildCapabilities(
    descriptor: any,
    appId: string,
    extras?: {
      udid?: string;
      // iOS only: locate managed prebuilt WDA products (injected by the
      // caller so config-resolved cache context and test stubs both flow).
      locateWda?: () => ManagedWdaHit | null;
      // iOS only: the simulator's iOS major version, when known (picks the
      // WDA launch mode; ADR 01110).
      iosMajor?: number;
    }
  ): Record<string, any>;
  // Whether elementText and elementAria's accessible name map to the SAME
  // underlying attribute (Windows @Name, macOS title/label) — so two different
  // values are an impossible match and should be rejected. False on Android,
  // where @text and @content-desc are distinct attributes that can co-occur.
  nameFieldsCollide: boolean;
  // The page-source attributes `buildLocator` compares each field kind
  // against (ADR 01279): text is elementText, name is elementAria's name, id
  // is elementId/elementTestId.
  sourceAttributes: { text: string[]; name: string[]; id: string[] };
  // Descriptor fields this platform's driver cannot honor — FAIL with the
  // alternative named rather than silently ignoring what the author asked
  // for. `isSet` distinguishes an authored value from a schema default.
  unsupportedFields: {
    field: string;
    isSet(value: any, descriptor: any): boolean;
    guidance: string;
  }[];
}

// Only NovaWindows honors a launch folder (appium:appWorkingDir, fixed in
// 1.5.0; ADR 01309). Every other app driver rejects `workingDirectory`.
const WORKING_DIRECTORY_UNSUPPORTED = {
  field: "workingDirectory",
  isSet: (value: any) => value !== undefined,
  guidance:
    "Only the Windows app driver starts an app in a chosen folder. To start it in a folder, launch the app with a `runShell` step instead.",
};

// `device`, `install`, and `activity` are Android-only descriptor fields. Now
// that Android ships (phase A3), the desktop rows reject them here — moved out
// of a blanket phase-gate in startAppSurface — so the rejection travels with
// the platform table like every other unsupported field.
const DESKTOP_UNSUPPORTED_MOBILE_FIELDS = ["device", "install", "activity"].map(
  (field) => ({
    field,
    isSet: (value: any) => value !== undefined,
    guidance:
      field === "activity"
        ? "It applies only to Android app surfaces. Gate the test with `runOn` platforms `android`."
        : "It applies only to mobile app surfaces. Gate the test with `runOn` platforms `android` or `ios`.",
  })
);

// buildAxLocator's attributes, shared by macOS and iOS.
const AX_SOURCE_ATTRIBUTES = {
  text: ["title", "label", "value"],
  name: ["title", "label"],
  id: ["identifier"],
};
// iOS reads the identifier from `name`, as buildXCUITestLocator does.
const IOS_SOURCE_ATTRIBUTES = { ...AX_SOURCE_ATTRIBUTES, id: ["name"] };

// Exported for the warm-phase planner (buildWarmPlanDeps in tests.ts): the
// platform → driver-package mapping is this table's single source of truth.
export const APP_DRIVER_PLATFORMS: Record<string, AppDriverPlatform> = {
  windows: {
    driverPackage: "appium-novawindows-driver",
    driverLabel: "Windows app driver",
    platformName: "Windows",
    automationName: "NovaWindows",
    buildLocator: (criteria) => buildUiaLocator(criteria),
    nameFieldsCollide: true,
    sourceAttributes: { text: ["Name"], name: ["Name"], id: ["AutomationId"] },
    buildCapabilities(descriptor, appId) {
      const capabilities: Record<string, any> = {
        platformName: "Windows",
        "appium:automationName": "NovaWindows",
        "appium:app": appId,
        "appium:newCommandTimeout": 0, // re-applied after driverOptions (ADR 01273)
        "wdio:enforceWebDriverClassic": true,
      };
      if (Array.isArray(descriptor.args) && descriptor.args.length) {
        // NovaWindows (like WinAppDriver) takes appArguments as one string.
        capabilities["appium:appArguments"] = descriptor.args.join(" ");
      }
      // NovaWindows 1.5.0 starts the app in appWorkingDir (ADR 01309). It's
      // absolute because the driver's PowerShell session has its own folder.
      if (descriptor.workingDirectory !== undefined) {
        capabilities["appium:appWorkingDir"] = path.resolve(descriptor.workingDirectory);
      }
      return capabilities;
    },
    unsupportedFields: [
      ...DESKTOP_UNSUPPORTED_MOBILE_FIELDS,
      {
        // A Store app launches through explorer.exe, so it never sees the folder.
        field: "workingDirectory",
        isSet: (value, descriptor) =>
          value !== undefined && classifyAppIdentifier(String(descriptor?.app ?? "").trim()) === "aumid",
        guidance:
          "The Windows app driver starts an AppUserModelID app through `explorer.exe`, which ignores the folder. Use the app's executable path, or launch it with a `runShell` step instead.",
      },
      {
        field: "env",
        isSet: (value) => value !== undefined,
        guidance:
          "Set environment variables in the shell that launches Doc Detective, or launch the app with `runShell` instead.",
      },
    ],
  },
  mac: {
    driverPackage: "appium-mac2-driver",
    driverLabel: "macOS app driver",
    platformName: "mac",
    automationName: "Mac2",
    buildLocator: (criteria) => buildAxLocator(criteria),
    nameFieldsCollide: true,
    sourceAttributes: AX_SOURCE_ATTRIBUTES,
    buildCapabilities(descriptor, appId) {
      const capabilities: Record<string, any> = {
        platformName: "mac",
        "appium:automationName": "Mac2",
        "appium:newCommandTimeout": 600,
        "wdio:enforceWebDriverClassic": true,
      };
      // Reverse-DNS identifiers launch by bundle id; everything else is a
      // filesystem path to the .app (or its executable).
      if (classifyAppIdentifier(appId) === "id") {
        capabilities["appium:bundleId"] = appId;
      } else {
        capabilities["appium:appPath"] = appId;
      }
      if (Array.isArray(descriptor.args) && descriptor.args.length) {
        // Mac2 takes launch arguments as an array (unlike NovaWindows).
        capabilities["appium:arguments"] = descriptor.args;
      }
      if (descriptor.env && Object.keys(descriptor.env).length) {
        capabilities["appium:environment"] = descriptor.env;
      }
      // The first-ever session builds WebDriverAgentMac via xcodebuild —
      // minutes on a cold CI runner — so the WDA startup ceiling gets a
      // floor above the driver's default even when the descriptor keeps
      // its 60s step timeout.
      const timeout = descriptor.timeout ?? 60000;
      capabilities["appium:serverStartupTimeout"] = Math.max(timeout, 120000);
      return capabilities;
    },
    unsupportedFields: [...DESKTOP_UNSUPPORTED_MOBILE_FIELDS, WORKING_DIRECTORY_UNSUPPORTED],
  },
  android: {
    driverPackage: "appium-uiautomator2-driver",
    driverLabel: "Android app driver",
    platformName: "Android",
    automationName: "UiAutomator2",
    buildLocator: (criteria) => buildUiAutomator2Locator(criteria),
    // @text and @content-desc are distinct attributes — they can co-occur.
    nameFieldsCollide: false,
    sourceAttributes: { text: ["text"], name: ["content-desc"], id: ["resource-id"] },
    buildCapabilities(descriptor, appId, extras) {
      const capabilities: Record<string, any> = {
        platformName: "Android",
        "appium:automationName": "UiAutomator2",
        // The app under test is addressed by its package name; the launcher
        // activity is inferred unless `activity` overrides it.
        "appium:appPackage": appId,
        "appium:newCommandTimeout": 600,
        // adb operations (install, activity start) can be slow on a cold
        // emulator — give them room above the driver's default.
        "appium:adbExecTimeout": 120000,
        "wdio:enforceWebDriverClassic": true,
      };
      // Pin the session to the specific booted device/emulator.
      if (extras?.udid) capabilities["appium:udid"] = extras.udid;
      // An `install` artifact means the driver installs the .apk before launch
      // (appium:app); without it the app must already be on the device.
      if (descriptor.install) {
        capabilities["appium:app"] = path.resolve(descriptor.install);
      }
      if (descriptor.activity) {
        capabilities["appium:appActivity"] = descriptor.activity;
      } else {
        // The launcher activity may hand off to another (Chrome's first run),
        // so any activity counts as started (ADR 01280).
        capabilities["appium:appWaitActivity"] = "*";
      }
      return capabilities;
    },
    unsupportedFields: [
      {
        field: "args",
        isSet: (value) => Array.isArray(value) && value.length > 0,
        guidance:
          "The Android driver launches apps by package and activity, not a command line. Pass intent extras or launch flags in `driverOptions`, such as `appium:optionalIntentArguments`.",
      },
      {
        field: "env",
        isSet: (value) => value !== undefined,
        guidance:
          "The Android driver can't set app environment variables. Use `driverOptions` for driver-specific launch controls.",
      },
      WORKING_DIRECTORY_UNSUPPORTED,
    ],
  },
  ios: {
    driverPackage: "appium-xcuitest-driver",
    driverLabel: "iOS app driver",
    platformName: "iOS",
    automationName: "XCUITest",
    buildLocator: (criteria) => buildXCUITestLocator(criteria),
    // iOS maps text/name through the same XCUI naming surface as macOS.
    nameFieldsCollide: true,
    sourceAttributes: IOS_SOURCE_ATTRIBUTES,
    buildCapabilities(descriptor, appId, extras) {
      const capabilities: Record<string, any> = {
        platformName: "iOS",
        "appium:automationName": "XCUITest",
        "appium:newCommandTimeout": 600,
        "wdio:enforceWebDriverClassic": true,
        // Doc Detective never reads device logs; starting the capture costs
        // 5-12 s per session (ADR 01112). driverOptions can turn it back on.
        "appium:skipLogCapture": true,
      };
      if (classifyAppIdentifier(appId) === "id") {
        capabilities["appium:bundleId"] = appId;
      } else {
        capabilities["appium:app"] = path.resolve(appId);
      }
      // Installable payload overrides app path for install-before-launch.
      if (descriptor.install) {
        capabilities["appium:app"] = path.resolve(descriptor.install);
      }
      if (extras?.udid) capabilities["appium:udid"] = extras.udid;
      const timeout = descriptor.timeout ?? 60000;
      capabilities["appium:wdaLaunchTimeout"] = Math.max(timeout, 120000);
      capabilities["appium:wdaConnectionTimeout"] = Math.max(timeout, 120000);
      // WDA derived-data: env override wins (historical contract), else the
      // managed products `install ios` prebuilt for this exact toolchain are
      // consumed read-only (docs/design/ios-wda-prebuild.md). The precedence
      // and capability pair live in applyManagedWdaCapabilities so this
      // builder and the mobile-web one cannot drift. No bare locator default
      // here: the caller threads a config-aware locator via extras, and its
      // absence means "no managed consumption", never "guess a cache root".
      applyManagedWdaCapabilities(capabilities, extras?.locateWda, extras?.iosMajor);
      return capabilities;
    },
    unsupportedFields: [
      {
        field: "activity",
        isSet: (value) => value !== undefined,
        guidance:
          "`activity` is Android-only; iOS launches by bundle identifier or installed app payload.",
      },
      {
        field: "args",
        isSet: (value) => Array.isArray(value) && value.length > 0,
        guidance:
          "The iOS driver doesn't pass desktop-style process arguments to the app it launches.",
      },
      {
        field: "env",
        isSet: (value) => value !== undefined,
        guidance:
          "The iOS driver can't set app environment variables. Use `driverOptions` for iOS-specific launch controls.",
      },
      WORKING_DIRECTORY_UNSUPPORTED,
    ],
  },
};

// The System Settings walkthrough for macOS Accessibility (TCC) — used by
// both the preflight probe and accessibility-shaped launch failures.
const MAC_TCC_WALKTHROUGH =
  "Open System Settings → Privacy & Security → Accessibility and enable the app that launches Doc Detective (your terminal, IDE, or CI runner process), then rerun.";

interface AppSurfaceEntry {
  name: string;
  appId: string;
  driver: any;
  launchedByUs: boolean;
  // Which platform column the entry's locators compile against. Optional for
  // pre-A2 callers/tests; absent means the Windows/UIA column.
  platform?: string;
  // Android: the device whose shared driver session this surface rides on
  // (multiple app surfaces on one device share one UiAutomator2 session).
  // Absent for desktop surfaces (one driver per app).
  deviceName?: string;
  // --- Window-selector state (ADR 01036, desktop only; managed by
  // appWindows.ts). Sticky active window; the Windows baseline (main handle,
  // best-effort pid, adopted vs foreign desktop-global handles); the macOS
  // (title, frame) baseline for `-1` newest-window diffs.
  activeWindow?: { handle?: string; element?: any; title?: string };
  mainWindowHandle?: string;
  appPid?: number | null;
  knownWindows?: string[];
  foreignWindows?: Set<string>;
  // Desktop windows that already existed at the surface snapshot (Windows).
  // Unprobed until the first selector use; a same-pid one adopts as OLD
  // (right after main) so it never shadows a genuinely new dialog under -1.
  baselineWindowHandles?: Set<string>;
  windowBaseline?: string[];
}

// Per-context app-session state, created by runContext and threaded through
// runStep. The app session owns its own Appium server because the native
// driver may be lazy-installed into the runtime cache, whose APPIUM_HOME
// differs from the browser pool's (shim) home. `recordingHost` gives
// recordings a `driver.state.recordings`-shaped home in app-only contexts
// (no browser driver), so ffmpeg captures — including autoRecord — ride the
// existing per-session recording machinery unchanged.
interface AppSessionState {
  // `release` is set when the server came from the run's app server pool
  // (ADR 01115): teardown hands it back instead of killing it.
  server?: { port: number; process: any; release?: () => void };
  appiumEntry?: string;
  appiumHome?: string;
  surfaces: Map<string, AppSurfaceEntry>;
  activeApp?: string;
  // Cross-kind active-surface tracker (ADR 01081), shared with the context's
  // browser session registry: app activations mark the app as the context's
  // active surface, so surface-less steps route here after an app opens or
  // is explicitly targeted.
  tracker?: ActiveSurfaceTracker;
  recordingHost: { state: { recordings: any[] } };
  // Android (phase A3b): one shared driver session per device, keyed by device
  // name. Multiple app surfaces on the same device reuse its session and switch
  // by activateApp. `defaultDevice` is the context's default device descriptor
  // (from runOn `device`), used when a startSurface omits `device`.
  deviceSessions?: Map<
    string,
    { driver: any; udid: string; foregroundApp?: string }
  >;
  defaultDevice?: any;
  // Android device-layer wiring stashed by runContext for runStep's
  // serverDeps.acquireDevice closure: the run-level device registry (shared
  // across contexts), the resolved SDK root (for the Appium server's
  // ANDROID_HOME), and the injected effect bundle acquireDevice runs on.
  androidSdkRoot?: string;
  androidDeviceRegistry?: any;
  androidDeviceDeps?: any;
  // iOS simulator-layer wiring (phase A4), the simctl analogue of the Android
  // fields above: the run-level simulator registry and the injected simctl
  // effect bundle acquireSimulator runs on. iOS shares one XCUITest session per
  // simulator (keyed in deviceSessions like Android), so no SDK-root env is
  // needed — simctl/xcrun are on PATH.
  iosSimulatorRegistry?: any;
  // The run's app server pool (ADR 01115). Set for iOS contexts; Android
  // contexts keep a server per context.
  appServerPool?: AppServerPool;
  // Set when a session on this context's app server outside `surfaces` /
  // `deviceSessions` (the mobile-web browser session) failed to close, so
  // teardown kills a pooled server instead of returning it.
  sessionLeftOpen?: boolean;
  iosSimulatorDeps?: any;
}

function createAppSessionState(): AppSessionState {
  return {
    surfaces: new Map(),
    recordingHost: { state: { recordings: [] } },
    deviceSessions: new Map(),
  };
}

// Steps that provision or (by object form) target an app surface. Used by
// runContext to decide whether the app preflight must run for this test.
// Phase 6 narrowing: startSurface counts only when a descriptor actually
// opens an APP — a browser/process-only startSurface must not boot the app
// preflight (Appium server + native driver probe).
function isAppDriverRequired({ test }: { test: any }): boolean {
  if (!Array.isArray(test?.steps)) return false;
  return test.steps.some(
    (step: any) => stepOpensAppSurface(step) || stepTargetsAppSurface(step)
  );
}

// `stepTargetsAppSurface` (imported from ../../runtime/browserStepKeys.js and
// re-exported above) decides whether an action payload names an app surface
// with the object form — shared with the runtime's browser-need inference so
// the two never drift.

// Resolve a step's `surface` reference to a registered app surface, or null
// when the reference isn't an app reference (browser/process/engine) or names
// nothing in the registry. Object form is authoritative; a bare string only
// matches when the registry actually holds that name.
function resolveAppSurfaceRef(
  surface: any,
  appSession?: AppSessionState
): { entry?: AppSurfaceEntry; window?: any; error?: string } | null {
  if (!appSession) return null;
  if (surface && typeof surface === "object" && typeof surface.app === "string") {
    const entry = appSession.surfaces.get(surface.app.trim());
    if (!entry) {
      return {
        error: `Couldn't find an open app surface named \`${surface.app}\`. Open it first with \`startSurface\`.`,
      };
    }
    return { entry, window: surface.window };
  }
  if (typeof surface === "string") {
    const entry = appSession.surfaces.get(surface.trim());
    if (entry) return { entry };
  }
  return null;
}

// Appium discovers extensions by scanning <APPIUM_HOME>/node_modules — but
// only when its manifest cache (node_modules/.cache/appium/extensions.yaml)
// doesn't exist yet; an existing manifest is trusted as-is. A driver
// lazy-installed into a home whose manifest predates it is therefore
// invisible ("Could not find a driver for automationName …") even though the
// package is right there. Deleting the manifest cache makes the next server
// start rebuild it from what's actually installed. No-op when the manifest
// is absent or already lists the driver.
function invalidateStaleAppiumManifest(
  home: string,
  driverPackage: string
): void {
  const cacheDir = path.join(home, "node_modules", ".cache", "appium");
  try {
    const manifest = fs.readFileSync(
      path.join(cacheDir, "extensions.yaml"),
      "utf8"
    );
    if (!manifest.includes(driverPackage)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    }
  } catch {
    // Manifest absent/unreadable — appium builds it fresh on start.
  }
}

// Probe macOS Accessibility (TCC) without prompting: JXA can reach
// AXIsProcessTrusted through the ObjC bridge. The verdict applies to the
// probing process's TCC attribution (usually the launching terminal/runner),
// which approximates — but does not guarantee — what WebDriverAgentMac gets;
// an inconclusive or wrong-way-trusted probe is therefore never fatal, and
// the session-start error path carries the same walkthrough as a backstop.
//
// AXIsProcessTrusted is a plain C function, not an Objective-C method, so
// ObjC.import() alone does NOT expose it on `$` — it must be registered with
// ObjC.bindFunction (name + [returnType, [argTypes]]) first. Without the bind
// the call throws inside osascript, which exits non-zero and collapses every
// verdict to null (inconclusive) — making the definitive-denied SKIP path
// unreachable.
async function probeMacAccessibility(): Promise<boolean | null> {
  return await new Promise((resolve) => {
    execFile(
      "osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        "ObjC.import('ApplicationServices'); ObjC.bindFunction('AXIsProcessTrusted', ['bool', []]); $.AXIsProcessTrusted()",
      ],
      { timeout: 10000 },
      (error, stdout) => {
        if (error) return resolve(null);
        const verdict = String(stdout).trim();
        resolve(verdict === "true" ? true : verdict === "false" ? false : null);
      }
    );
  });
}

// Whether the app that runs Doc Detective may capture the screen on macOS
// (Screen Recording permission), via CGPreflightScreenCaptureAccess, which
// asks without prompting. null when the probe itself fails: inconclusive, so a
// recording preflight never skips on it (ADR 01177).
async function probeMacScreenRecording(): Promise<boolean | null> {
  return await new Promise((resolve) => {
    execFile(
      "osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        "ObjC.import('CoreGraphics'); ObjC.bindFunction('CGPreflightScreenCaptureAccess', ['bool', []]); $.CGPreflightScreenCaptureAccess()",
      ],
      { timeout: 10000 },
      (error, stdout) => {
        if (error) return resolve(null);
        const verdict = String(stdout).trim();
        resolve(verdict === "true" ? true : verdict === "false" ? false : null);
      }
    );
  });
}

// Probe the iOS simulator toolchain: a macOS host, a configured Xcode
// (`xcode-select -p`), and a working `xcrun simctl`. Effects are injected
// (platform + a command runner) so every branch is unit-testable on any host —
// the same seam iosInstaller uses. The default runner gives `xcrun simctl` a
// generous timeout: the FIRST cold `simctl` call on a runner with many Xcodes
// and simulator runtimes launches CoreSimulatorService and can take far longer
// than a warm call (a 20s ceiling spuriously reported it "unavailable" on
// hosted macos-latest). A failure surfaces the selected developer dir and the
// command's own diagnostic so the skip is actionable, not opaque.
function probeIosToolchain(
  deps: {
    platform?: NodeJS.Platform;
    run?: (
      command: string,
      args: string[]
    ) => { status: number | null; stdout?: string; stderr?: string };
  } = {}
): { ok: true } | { ok: false; reason: string } {
  const platform = deps.platform ?? process.platform;
  const run =
    deps.run ??
    ((command: string, args: string[]) => {
      const result = spawnSync(command, args, {
        encoding: "utf8",
        windowsHide: true,
        // xcrun/simctl gets 2 minutes for the cold CoreSimulator warm-up;
        // xcode-select is a cheap path lookup.
        timeout: command === "xcrun" ? 120000 : 15000,
        maxBuffer: 32 * 1024 * 1024,
      });
      return {
        status: result.status,
        stdout: typeof result.stdout === "string" ? result.stdout : "",
        stderr: typeof result.stderr === "string" ? result.stderr : "",
      };
    });

  if (platform !== "darwin") {
    return {
      ok: false,
      reason:
        "Skipped: iOS app surfaces need a macOS host with Xcode and Simulator tooling.",
    };
  }
  const xcodeSelect = run("xcode-select", ["-p"]);
  if (xcodeSelect.status !== 0) {
    return {
      ok: false,
      reason:
        "Skipped: Xcode command-line tools aren't configured. Install Xcode and run `xcode-select --install`.",
    };
  }
  const developerDir = String(xcodeSelect.stdout ?? "").trim();
  const simctl = run("xcrun", ["simctl", "list", "devices", "available"]);
  if (simctl.status !== 0) {
    const detail =
      String(simctl.stderr ?? "")
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .pop() ||
      (simctl.status === null
        ? "the command timed out"
        : `exit ${simctl.status}`);
    return {
      ok: false,
      reason: `Skipped: \`xcrun simctl\` is unavailable (developer dir: ${developerDir || "unset"}; ${detail}). If \`xcode-select -p\` points at CommandLineTools, run \`sudo xcode-select -s /Applications/Xcode.app\`; otherwise open Xcode once to finish simulator components and rerun.`,
    };
  }
  return { ok: true };
}

// Preflight for app surfaces: platform support, driver availability, and (on
// macOS) the Accessibility permission. Returns { ok: true } or a skip reason
// — an unmet environment is a gating fact (SKIPPED), never a FAIL, matching
// the `requires` gate semantics. Installing the driver (and, when needed, an
// Appium copy in the same home) happens here so the failure mode is a clean
// skip before any step runs.
async function appSurfacePreflight({
  config,
  platform,
  deps = {},
}: {
  config: any;
  platform: string;
  deps?: {
    resolvePathInCache?: typeof resolveHeavyDepPathInCache;
    ensureInstalled?: typeof ensureRuntimeInstalled;
    probeAccessibility?: () => Promise<boolean | null>;
    probeIosToolchain?: () => { ok: true } | { ok: false; reason: string };
  };
}): Promise<
  | { ok: true; appiumEntry: string; appiumHome: string }
  | { ok: false; reason: string }
> {
  const platformDriver = APP_DRIVER_PLATFORMS[platform];
  if (!platformDriver) {
    return {
      ok: false,
      reason: `Skipped: native app surfaces don't run on \`${platform}\`. They run on Windows, macOS, Android, and iOS. Gate the test with \`runOn\` platforms so this skip is intentional.`,
    };
  }
  if (platform === "ios") {
    const probe = deps.probeIosToolchain ?? probeIosToolchain;
    const ios = probe();
    if (!ios.ok) {
      return {
        ok: false,
        reason: ios.reason,
      };
    }
  }
  if (platform === "mac") {
    const probe = deps.probeAccessibility ?? probeMacAccessibility;
    let trusted: boolean | null = null;
    try {
      trusted = await probe();
    } catch {
      // Inconclusive probes never skip — a real TCC gap still surfaces at
      // session start with the same walkthrough.
      trusted = null;
    }
    if (trusted === false) {
      return {
        ok: false,
        reason: `Skipped: macOS Accessibility (TCC) permission isn't granted, so the macOS app driver can't control apps. ${MAC_TCC_WALKTHROUGH}`,
      };
    }
  }
  const driverPackage = platformDriver.driverPackage;
  const driverLabel = platformDriver.driverLabel;
  const ctx = { cacheDir: config?.cacheDir };
  const resolvePathInCache =
    deps.resolvePathInCache ?? resolveHeavyDepPathInCache;
  const ensureInstalled = deps.ensureInstalled ?? ensureRuntimeInstalled;

  // Every Appium server is homed at <cacheDir>/runtime (ADR 01111): the
  // driver and Appium itself must both live there.
  const needed = [driverPackage, "appium"];
  const missing = needed.filter((name) => !resolvePathInCache(name, ctx));
  if (missing.length > 0) {
    try {
      await ensureInstalled(missing, { ctx });
    } catch (error: any) {
      return {
        ok: false,
        reason: `Skipped: the ${driverLabel} (${driverPackage}) needs ${missing.join(" and ")}, which couldn't be installed (${error?.message ?? error}). Install with \`doc-detective install runtime ${missing.join(" ")}\` or check network access.`,
      };
    }
  }
  const appiumEntry = resolvePathInCache("appium", ctx);
  if (!appiumEntry || !resolvePathInCache(driverPackage, ctx)) {
    return {
      ok: false,
      reason: `Skipped: the ${driverLabel} (${driverPackage}) or Appium didn't resolve from the runtime cache after install. Reinstall with \`doc-detective install runtime ${needed.join(" ")}\`.`,
    };
  }
  const appiumHome = getRuntimeDir(ctx);
  invalidateStaleAppiumManifest(appiumHome, driverPackage);
  return { ok: true, appiumEntry, appiumHome };
}

// Build a driver locator from a step's element criteria (the shared semantic
// fields) or the native `selector` escape hatch, compiled against the
// platform's locator column (UIA on Windows, AX on macOS; Windows when
// unspecified, the pre-A2 behavior). Returns the locator or an error message
// naming what is unsupported on app surfaces.
function buildAppLocator(
  criteria: {
    selector?: string;
    [key: string]: any;
  },
  platform?: string
): { strategy: string; value: string } | { error: string } {
  // An image can't be matched here, and a native selector beside it mustn't hide that.
  if (typeof criteria.selector === "string" && criteria.elementImage === undefined) {
    const kind = classifyNativeSelector(criteria.selector);
    if (kind === "xpath") return { strategy: "xpath", value: criteria.selector };
    if (kind === "accessibilityId")
      return {
        strategy: "accessibility id",
        value: criteria.selector.slice(1),
      };
    return {
      error: `Couldn't use a CSS selector on an app surface: CSS selectors work only in browsers. Use \`elementText\`, \`elementId\`, or \`elementAria\`, or a native locator: an XPath (\`//Button[@Name="Save"]\`) or an accessibility id (\`~SaveButton\`).`,
    };
  }
  const unsupported = ["elementClass", "elementAttribute", "elementImage"].filter(
    (field) => criteria[field] !== undefined
  );
  if (unsupported.length) {
    return {
      error: `Couldn't find an element on an app surface: app surfaces don't support ${unsupported.map((field) => `\`${field}\``).join(" or ")}. Use \`elementText\`, \`elementId\`, \`elementAria\`, or a native selector.`,
    };
  }
  const platformDriver =
    APP_DRIVER_PLATFORMS[platform ?? "windows"] ?? APP_DRIVER_PLATFORMS.windows;
  // On platforms where elementText and elementAria's accessible name map to the
  // SAME attribute (@Name on Windows; title/label — and @value for text — on
  // macOS), two different values compile to contradictory predicates that
  // all-but-never co-occur on one element. Surface the conflict instead of
  // failing silently as not-found. Android is exempt: there @text and
  // @content-desc are distinct attributes that legitimately co-occur.
  if (platformDriver.nameFieldsCollide) {
    const ariaName =
      typeof criteria.elementAria === "string"
        ? criteria.elementAria
        : criteria.elementAria?.name;
    if (
      criteria.elementText !== undefined &&
      ariaName !== undefined &&
      criteria.elementText !== ariaName
    ) {
      return {
        error: `Couldn't find an element on an app surface: \`elementText\` (\`${criteria.elementText}\`) and \`elementAria\` (\`${ariaName}\`) give it two different accessible names. Set only one of them.`,
      };
    }
  }
  const locator = platformDriver.buildLocator(criteria);
  if (!locator) {
    return {
      error:
        "Couldn't find an element on an app surface: the step sets no field an app surface can match. Use `elementText`, `elementId`, `elementTestId`, `elementAria`, or a native selector.",
    };
  }
  return locator;
}

// Locate an element on an app surface's driver session. Waits up to `timeout`
// for existence. Returns the wdio element or an error string.
// Upper bound on find auto-scroll attempts per element (phase A6). Exported
// (inline — the top-of-file export list predates this const) as a test seam
// and so fixtures can reason about worst-case scroll depth.
export const MAX_FIND_SCROLLS = 5;

// A compiled locator as the string `driver.$()` takes. WebdriverIO reads a
// bare string as CSS, so the `id` strategy needs its `id=` prefix.
function appSelector(locator: { strategy: string; value: string }): string {
  if (locator.strategy === "accessibility id") return `~${locator.value}`;
  if (locator.strategy === "id") return `id=${locator.value}`;
  return locator.value;
}

async function findAppElement({
  driver,
  criteria,
  timeout = 5000,
  platform,
  root,
}: {
  driver: any;
  criteria: any;
  timeout?: number;
  platform?: string;
  // A window element to scope the find to (macOS window selectors, ADR
  // 01036). Compiled `//…` locators are re-anchored to `.//` so they stay
  // inside the window subtree.
  root?: any;
}): Promise<{ element?: any; error?: string }> {
  const prepared = prepareAppFind(criteria, platform);
  if ("error" in prepared) return { error: prepared.error };
  const { locator, row, fields } = prepared;
  const scope = (s: string) => (root ? rewriteXPathForScopedFind(s) : s);
  const at = root ?? driver;
  // A pattern never matches as a literal, so its locator isn't queried; the
  // message shows the locator without it.
  const hasPattern = fields.some((f) => isPattern(f.value));
  const plain = hasPattern
    ? null
    : scope(appSelector(locator));
  let selector =
    plain ??
    scope(
      appSelector(
        row.buildLocator(withoutPatterns(criteria)) ?? { strategy: "xpath", value: "//*" }
      )
    );
  const driverError = (error: any) => ({
    error: `Couldn't locate an element (locator: \`${selector}\`): the app driver failed: ${error?.message ?? error}`,
  });
  // Locate and wait in separate try blocks: driver.$() normally returns a
  // lazy handle without touching the session, so a throw there means the
  // session itself is broken (app crash, dead server) — a driver error, not
  // a criteria miss. Only the waitForExist timeout is the not-found path.
  let element: any;
  if (!fields.length) {
    try {
      element = await at.$(selector);
    } catch (error: any) {
      return driverError(error);
    }
  }
  // Text and patterns (ADR 01279): the compiled locator first, then the raw
  // values in the page source that match. `sourced` keeps the last read for
  // the miss message.
  let sourced: Record<string, string>[] | null = null;
  const check = async (): Promise<any> => {
    if (!fields.length) return (await element.isExisting()) ? element : null;
    if (plain) {
      const found = await at.$(plain);
      if (await found.isExisting()) return found;
    }
    // A failed read is a driver error, not a miss: pollFor passes it on.
    sourced = sourceElements(String(await driver.getPageSource()));
    const resolved = resolveCriteria(criteria, row, fields, sourced);
    if (!resolved) return null;
    const next = scope(appSelector(row.buildLocator(resolved)!));
    if (next === plain) return null;
    selector = next;
    const found = await at.$(selector);
    return (await found.isExisting()) ? found : null;
  };
  // Auto-scroll (phase A6): on mobile app surfaces a miss scrolls toward
  // content below and re-checks, matching web find's scroll-into-view
  // behavior — so click and element-targeted type gain it too (they delegate
  // here). Desktop surfaces don't scroll: UIA/AX expose off-screen elements
  // in the accessibility tree, and blind wheel-scrolling risks disturbing
  // state. The initial wait shortens only when scrolling is available.
  const start = Date.now();
  const gestures = APP_GESTURES[platform ?? "windows"];
  const canAutoScroll = typeof gestures?.scrollStep === "function";
  const initialTimeout = canAutoScroll ? Math.min(timeout, 1500) : timeout;
  let scrolls = 0;
  if (!fields.length) {
    try {
      await element.waitForExist({ timeout: initialTimeout });
      return { element };
    } catch {
      // fall through to the scroll loop / final error below
    }
  } else {
    try {
      const found = await pollFor(check, initialTimeout);
      if (found) return { element: found };
    } catch (error: any) {
      return driverError(error);
    }
  }
  if (canAutoScroll) {
    while (scrolls < MAX_FIND_SCROLLS && Date.now() - start < timeout) {
      let canScrollMore: boolean;
      try {
        canScrollMore = await gestures!.scrollStep!(driver);
      } catch (error: any) {
        return {
          error: `Couldn't scroll to find an element (locator: \`${selector}\`): the app driver failed: ${error?.message ?? error}`,
        };
      }
      scrolls += 1;
      try {
        const found = await check();
        if (found) return { element: found };
      } catch {
        break;
      }
      if (!canScrollMore) break;
    }
    // Scrolling stopped early, but the element may still arrive (Chrome's URL
    // bar mid-animation): wait out the rest of the timeout (ADR 01280).
    const remaining = timeout - (Date.now() - start);
    if (remaining > 0) {
      try {
        if (!fields.length) {
          await element.waitForExist({ timeout: remaining });
          return { element };
        }
        const found = await pollFor(check, remaining);
        if (found) return { element: found };
      } catch {
        // still missing: the error below
      }
    }
  }
  return {
    error: `Couldn't find an element matching \`${JSON.stringify(criteria)}\` on the app surface within ${timeout} ms (locator: \`${selector}\`${scrolls ? `; scrolled ${scrolls} time(s) looking for it` : ""}).${nearMiss(criteria, row, fields, sourced)}`,
  };
}

// Every element on an app surface that matches the criteria, found the way
// findAppElement finds one, with no wait. The inspector counts with it, so
// its counts agree with `find` (ADR 01271, ADR 01279).
async function findAppElements({
  driver,
  criteria,
  platform,
}: {
  driver: any;
  criteria: any;
  platform?: string;
}): Promise<{ elements?: any[]; error?: string }> {
  const prepared = prepareAppFind(criteria, platform);
  if ("error" in prepared) return { error: prepared.error };
  const { locator, row, fields } = prepared;
  if (!fields.length) return { elements: await driver.$$(appSelector(locator)) };
  // The exact locator first, as findAppElement queries it; normalized and
  // pattern matches only when nothing matches exactly. A pattern never
  // matches as a literal, so it skips the exact query.
  if (!fields.some((f) => isPattern(f.value))) {
    const exact = await driver.$$(appSelector(locator));
    if (exact.length) return { elements: exact };
  }
  const resolved = resolveCriteria(
    criteria,
    row,
    fields,
    sourceElements(String(await driver.getPageSource()))
  );
  if (!resolved) return { elements: [] };
  return { elements: await driver.$$(appSelector(row.buildLocator(resolved)!)) };
}

// --- Text and pattern resolution (ADR 01279) -------------------------------

// A `/pattern/` value, as web find reads one (findStrategies' isRegexPattern).
function isPattern(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/") && value.endsWith("/");
}

// Unicode format characters apps put in accessible names, invisible on screen:
// soft hyphen, zero-width characters, bidi marks, embeddings, overrides, and
// isolates, word joiners, and the byte-order mark.
const INVISIBLE_FORMAT = /[­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

// Plain text compares like web find's (ADR 01061), minus invisible characters.
function normalizeAppText(value: string): string {
  return value.replace(INVISIBLE_FORMAT, "").replace(/\s+/g, " ").trim();
}

type SourceField = {
  field: "elementText" | "elementAria" | "elementId" | "elementTestId";
  kind: "text" | "name" | "id";
  value: string;
};

// The fields that resolve against the page source: text and accessible names
// always, ids only as patterns (a plain id compares raw). A native `selector`
// replaces the fields, so it resolves nothing.
function sourceFields(criteria: any): SourceField[] {
  if (typeof criteria.selector === "string") return [];
  const fields: SourceField[] = [];
  if (typeof criteria.elementText === "string")
    fields.push({ field: "elementText", kind: "text", value: criteria.elementText });
  const ariaName =
    typeof criteria.elementAria === "string" ? criteria.elementAria : criteria.elementAria?.name;
  if (typeof ariaName === "string")
    fields.push({ field: "elementAria", kind: "name", value: ariaName });
  for (const field of ["elementId", "elementTestId"] as const) {
    if (isPattern(criteria[field])) fields.push({ field, kind: "id", value: criteria[field] });
  }
  return fields;
}

// Validate the criteria and compile the plain locator; a pattern that isn't a
// valid regular expression is an error here, not a miss.
function prepareAppFind(
  criteria: any,
  platform?: string
):
  | { locator: { strategy: string; value: string }; row: AppDriverPlatform; fields: SourceField[] }
  | { error: string } {
  const locator = buildAppLocator(criteria, platform);
  if ("error" in locator) return { error: locator.error };
  const fields = sourceFields(criteria);
  for (const { field, value } of fields) {
    if (!isPattern(value)) continue;
    try {
      new RegExp(value.slice(1, -1));
    } catch (error: any) {
      return {
        error: `Couldn't read \`${field}\` \`${value}\` as a regular expression: ${String(error?.message ?? error).replace(/\.?$/, ".")}`,
      };
    }
  }
  const row = APP_DRIVER_PLATFORMS[platform ?? "windows"] ?? APP_DRIVER_PLATFORMS.windows;
  return { locator, row, fields };
}

function matchesAppValue(raw: string, wanted: string): boolean {
  if (isPattern(wanted)) return new RegExp(wanted.slice(1, -1)).test(raw.replace(INVISIBLE_FORMAT, ""));
  return normalizeAppText(raw) === normalizeAppText(wanted);
}

// The page source's elements as attribute maps, entities decoded. Every
// Appium driver writes attributes double-quoted.
function sourceElements(xml: string): Record<string, string>[] {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  const decode = (value: string) =>
    value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity: string) =>
      entity[0] !== "#"
        ? named[entity.toLowerCase()]
        : String.fromCodePoint(
            entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1))
          )
    );
  const elements: Record<string, string>[] = [];
  for (const tag of xml.matchAll(/<[A-Za-z_][^\s/>]*((?:\s+[^\s=/>]+="[^"]*")*)\s*\/?>/g)) {
    const attrs: Record<string, string> = {};
    for (const [, name, value] of tag[1].matchAll(/([^\s=]+)="([^"]*)"/g)) attrs[name] = decode(value);
    elements.push(attrs);
  }
  return elements;
}

// The criteria with each source field replaced by every raw value in the page
// source that matches it, or null when one field matches nothing.
function resolveCriteria(
  criteria: any,
  row: AppDriverPlatform,
  fields: SourceField[],
  elements: Record<string, string>[]
): any | null {
  const resolved = { ...criteria };
  for (const { field, kind, value } of fields) {
    const values = new Set<string>();
    for (const attrs of elements) {
      for (const attr of row.sourceAttributes[kind]) {
        const raw = attrs[attr];
        if (raw !== undefined && matchesAppValue(raw, value)) values.add(raw);
      }
    }
    if (!values.size) return null;
    const list = [...values];
    if (field === "elementAria") {
      resolved.elementAria =
        typeof criteria.elementAria === "string" ? { name: list } : { ...criteria.elementAria, name: list };
    } else {
      resolved[field] = list;
    }
  }
  return resolved;
}

// The criteria without their patterns, for the miss message's locator.
function withoutPatterns(criteria: any): any {
  const rest = { ...criteria };
  for (const field of ["elementText", "elementId", "elementTestId"]) {
    if (isPattern(rest[field])) delete rest[field];
  }
  const aria = rest.elementAria;
  if (isPattern(aria)) delete rest.elementAria;
  else if (aria && typeof aria === "object" && isPattern(aria.name)) {
    if (aria.role) rest.elementAria = { role: aria.role };
    else delete rest.elementAria;
  }
  return rest;
}

// When the criteria name an id and text, and elements with that id have other
// text, say what text they have: the step that should have set it didn't.
function nearMiss(
  criteria: any,
  row: AppDriverPlatform,
  fields: SourceField[],
  elements: Record<string, string>[] | null
): string {
  const idField = ["elementId", "elementTestId"].find((f) => typeof criteria[f] === "string");
  const text = fields.find((f) => f.kind !== "id");
  if (!elements || !idField || !text) return "";
  const id = criteria[idField];
  const texts = new Set<string>();
  for (const attrs of elements) {
    const hit = row.sourceAttributes.id.some(
      (attr) => attrs[attr] !== undefined && (isPattern(id) ? matchesAppValue(attrs[attr], id) : attrs[attr] === id)
    );
    if (!hit) continue;
    const value = row.sourceAttributes[text.kind].map((attr) => attrs[attr]).find((v) => v);
    if (value !== undefined) texts.add(value);
  }
  if (!texts.size) return "";
  const shown = [...texts].slice(0, 3).map((t) => JSON.stringify(t)).join(", ");
  return texts.size === 1
    ? ` The element with \`${idField}\` \`${id}\` has the text ${shown}.`
    : ` The elements with \`${idField}\` \`${id}\` have the texts ${shown}.`;
}

// Check until `check` finds an element or `ms` pass; at least once.
async function pollFor(check: () => Promise<any>, ms: number): Promise<any> {
  const end = Date.now() + ms;
  for (;;) {
    const found = await check();
    if (found) return found;
    const left = end - Date.now();
    if (left <= 0) return null;
    await new Promise((resolve) => setTimeout(resolve, Math.min(500, left)));
  }
}

// The startSurface step (app branch): launch the app through the native
// driver, wait for readiness, and register the surface. Starts the app
// session's Appium server on first use.
async function startAppSurface({
  config,
  step,
  appSession,
  platform,
  serverDeps,
}: {
  config: any;
  step: any;
  appSession: AppSessionState;
  platform: string;
  // Injected by tests.ts: starts an Appium server with an APPIUM_HOME
  // override and creates a wdio session on it (reuses the existing
  // startAppiumServer/driverStart machinery).
  serverDeps: {
    startServer: (
      appiumEntry: string,
      appiumHome: string
    ) => Promise<{ port: number; process: any }>;
    startDriver: (capabilities: any, port: number) => Promise<any>;
    // Android only (phase A3b): acquire (boot/create-and-boot, or reuse) the
    // device for this surface. Injected so the device layer's effects stay out
    // of appSurface. Absent for desktop platforms.
    acquireDevice?: (
      desc: any
    ) => Promise<{ entry: { name: string; udid: string } } | { skip: string }>;
    // iOS only: locate managed prebuilt WDA products. Injected by tests for
    // hermeticity; the default reads the cache under config.cacheDir.
    locateWda?: () => ManagedWdaHit | null;
    // ADR 01273 probes, injected by tests. Windows: the desktop's top-level
    // window handles. macOS: the bundle id of the app if it's running, else null.
    listTopLevelWindows?: () => Promise<Set<number>>;
    probeRunningMacApp?: (app: string) => Promise<string | null>;
  };
}): Promise<any> {
  const result: any = { status: "PASS", description: "", outputs: {} };

  // Validate the step payload like every other handler, so a malformed
  // descriptor (e.g. missing `app`) fails cleanly instead of throwing.
  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }
  step = isValidStep.object;
  const descriptor = step.startSurface;

  const platformDriver = APP_DRIVER_PLATFORMS[platform];
  if (!platformDriver) {
    result.status = "FAIL";
    result.description = `Couldn't open an app surface: \`startSurface\` with \`app\` runs only on Windows, macOS, Android, and iOS. Gate the test with \`runOn\` platforms (\`["windows"]\`, \`["mac"]\`, \`["android"]\`, or \`["ios"]\`).`;
    return result;
  }
  // Per-platform unsupported fields (desktop rows reject the mobile-only
  // device/install/activity; Android rejects args/env) — fail
  // with the alternative named rather than silently ignoring the author's ask.
  for (const { field, isSet, guidance } of platformDriver.unsupportedFields) {
    if (isSet(descriptor[field], descriptor)) {
      result.status = "FAIL";
      result.description = `Couldn't open an app surface: the ${platformDriver.driverLabel} doesn't support \`startSurface.${field}\`. ${guidance}`;
      return result;
    }
  }
  // A bad folder would only surface as a driver error, so check it first.
  if (descriptor.workingDirectory !== undefined) {
    const folder = path.resolve(descriptor.workingDirectory);
    let problem: string | undefined;
    if (!fs.existsSync(folder)) problem = `the \`workingDirectory\` folder \`${folder}\` doesn't exist.`;
    else if (!fs.statSync(folder).isDirectory()) problem = `\`workingDirectory\` \`${folder}\` isn't a folder.`;
    // NovaWindows runs Set-Location without -LiteralPath, which reads [ and ]
    // as wildcards. Windows paths can't hold * or ?.
    else if (/[[\]]/.test(folder))
      problem = `the Windows app driver can't start an app in a folder whose path has \`[\` or \`]\`. Rename the folder, or launch the app with a \`runShell\` step instead.`;
    // NovaWindows replaces %NAME% with that environment variable (or nothing),
    // so it would start the app in a different folder than the one checked here.
    else if (/%[^%]+%/.test(folder))
      problem = `the Windows app driver replaces \`%NAME%\` in a folder path with an environment variable, so it can't start an app in \`${folder}\`. Rename the folder, or launch the app with a \`runShell\` step instead.`;
    if (problem) {
      result.status = "FAIL";
      result.description = `Couldn't start the app: ${problem}`;
      return result;
    }
  }

  const appId = descriptor.app.trim();
  const name = (descriptor.name ?? defaultAppSurfaceName(appId)).trim();
  if (appSession.surfaces.has(name)) {
    result.status = "FAIL";
    result.description = `Couldn't open an app surface: one named \`${name}\` is already open. Set a different \`startSurface.name\`.`;
    return result;
  }

  // First app surface in this context: bring up the app Appium server.
  if (!appSession.server) {
    if (!appSession.appiumEntry || !appSession.appiumHome) {
      result.status = "FAIL";
      result.description =
        "Couldn't open an app surface: the app session wasn't preflighted. This is a Doc Detective bug (runContext must run appSurfacePreflight before app steps).";
      return result;
    }
    try {
      appSession.server = await serverDeps.startServer(
        appSession.appiumEntry,
        appSession.appiumHome
      );
    } catch (error: any) {
      // Post-preflight server-start failures (port race, resource pressure)
      // become a clean step FAIL instead of a context-level exception.
      result.status = "FAIL";
      result.description = `Couldn't start the app automation server: ${error?.message ?? error}`;
      return result;
    }
  }

  let driver: any;
  let deviceName: string | undefined;
  // Set when the driver attached to an app that was already running (ADR
  // 01273): the run must leave it open.
  let attached = false;

  if (isMobileTargetPlatform(platform)) {
    // Mobile (Android emulator / iOS simulator): multiple app surfaces on one
    // device share a single driver session (switch by activateApp), so the
    // driver is per-device, not per-app. Resolve the device (context default
    // merged with the step override) and acquire it (boot/create as needed).
    // `targetNoun` keeps guidance honest per platform.
    const targetNoun = platform === "ios" ? "simulator" : "device";
    const desc = normalizeDeviceDescriptor({
      contextDevice: appSession.defaultDevice,
      stepDevice: descriptor.device,
      platform,
    });
    if (!serverDeps.acquireDevice) {
      result.status = "FAIL";
      result.description = `Couldn't open an app surface: the ${platformDriver.driverLabel} session has no ${targetNoun} layer. This is a Doc Detective bug (runContext must wire serverDeps.acquireDevice).`;
      return result;
    }
    let acquired: any;
    try {
      acquired = await serverDeps.acquireDevice(desc);
    } catch (error: any) {
      result.status = "FAIL";
      result.description = `Couldn't acquire the ${targetNoun} for \`${appId}\`: ${error?.message ?? error}`;
      return result;
    }
    // The preflight already validated resolvability, so an acquire-time skip is
    // a real runtime failure (e.g. the device died between preflight and now).
    if ("skip" in acquired) {
      result.status = "FAIL";
      result.description = `Couldn't acquire the ${targetNoun} for \`${appId}\`: ${acquired.skip}`;
      return result;
    }
    deviceName = acquired.entry.name;
    const sessions =
      appSession.deviceSessions ?? (appSession.deviceSessions = new Map());
    const deviceSession = sessions.get(deviceName);
    if (!deviceSession) {
      // First app on this device: create the shared session, which launches
      // (and installs, when `install` is set) the app.
      const capabilities = platformDriver.buildCapabilities(descriptor, appId, {
        udid: acquired.entry.udid,
        iosMajor: iosMajorOfRuntime(acquired.entry.runtime),
        locateWda:
          serverDeps.locateWda ??
          (() => locateManagedWda({ ctx: { cacheDir: config?.cacheDir } })),
      });
      Object.assign(capabilities, descriptor.driverOptions ?? {});
      try {
        driver = await serverDeps.startDriver(
          capabilities,
          appSession.server.port
        );
      } catch (error: any) {
        // A client-side timeout can abort while the server is still creating
        // the session, so treat it as possibly open (ADR 01115).
        appSession.sessionLeftOpen = true;
        result.status = "FAIL";
        result.description = `Couldn't launch app \`${appId}\` on the ${targetNoun} \`${deviceName}\`: ${error?.message ?? error}.`;
        return result;
      }
      sessions.set(deviceName, {
        driver,
        udid: acquired.entry.udid,
        foregroundApp: appId,
      });
    } else {
      // Subsequent app on the same device: install it if requested, then bring
      // it to the foreground on the existing session. Honor an explicit
      // `activity` here too (activateApp alone launches the default/last
      // activity) — mirroring appActivity in the first app's capabilities.
      driver = deviceSession.driver;
      try {
        if (descriptor.install)
          await driver.installApp(path.resolve(descriptor.install));
        if (descriptor.activity) {
          await driver.execute("mobile: startActivity", {
            appPackage: appId,
            appActivity: descriptor.activity,
          });
        } else {
          await driver.activateApp(appId);
        }
      } catch (error: any) {
        result.status = "FAIL";
        result.description = `Couldn't bring app \`${appId}\` to the foreground on device \`${deviceName}\`: ${error?.message ?? error}.`;
        return result;
      }
      deviceSession.foregroundApp = appId;
    }
  } else {
    // Desktop (Windows/macOS): one driver session per app.
    const capabilities = platformDriver.buildCapabilities(descriptor, appId);
    // Before the attach caps below, so driverOptions can't undo them.
    Object.assign(capabilities, descriptor.driverOptions ?? {});
    // Set a cap the run relies on, and drop any `appium:options` copy, which
    // Appium would otherwise prefer over the flat one.
    const enforce = (key: string, value: unknown) => {
      const nested = capabilities["appium:options"];
      if (nested && typeof nested === "object") {
        capabilities["appium:options"] = { ...nested };
        delete capabilities["appium:options"][key];
      }
      if (value === undefined) delete capabilities[`appium:${key}`];
      else capabilities[`appium:${key}`] = value;
    };
    // No idle expiry on Windows: Appium ends an idle session with
    // deleteSession, and NovaWindows then closes the window, even one the run
    // attached to. The run ends every session itself.
    if (platform === "windows") enforce("newCommandTimeout", 0);
    // ADR 01273: notice an app that's already running, so the run never
    // closes or restarts it. Only a positive match counts; a failed probe
    // keeps the old behavior.
    let windowsBefore: Set<number> | null = null;
    if (platform === "windows") {
      const list =
        serverDeps.listTopLevelWindows ??
        (process.platform === "win32" ? listTopLevelWindows : undefined);
      windowsBefore = list ? await list().catch(() => null) : null;
    } else if (platform === "mac") {
      const probe =
        serverDeps.probeRunningMacApp ??
        (process.platform === "darwin" ? probeRunningMacApp : undefined);
      const bundleId = probe ? await probe(appId).catch(() => null) : null;
      if (bundleId) {
        // Mac2 relaunches the app at session start unless noReset, and
        // terminates it at session end unless skipAppKill (bundle id only).
        attached = true;
        enforce("appPath", undefined);
        enforce("bundleId", bundleId);
        enforce("noReset", true);
        enforce("skipAppKill", true);
      }
    }
    try {
      driver = await serverDeps.startDriver(
        capabilities,
        appSession.server.port
      );
      if (windowsBefore) {
        // NovaWindows closes the window it attached to; if that window was
        // already open, it isn't ours.
        try {
          attached = windowsBefore.has(Number(await driver.getWindowHandle()));
        } catch {
          // Unreadable handle: treat the app as launched by the run.
        }
      }
    } catch (error: any) {
      const message = `${error?.message ?? error}`;
      result.status = "FAIL";
      result.description = `Couldn't launch app \`${appId}\`: ${message}. Check the app identifier and that the session is interactive.`;
      // A TCC-shaped launch failure on macOS gets the settings walkthrough —
      // the probe can miss (it reports on the probing process, not
      // WebDriverAgentMac), so the session error is the backstop.
      if (platform === "mac" && /accessib|trusted|tcc/i.test(message)) {
        result.description += ` ${MAC_TCC_WALKTHROUGH}`;
      }
      return result;
    }
  }

  // Startup readiness: fixed delay and/or an element that must exist.
  const timeout = descriptor.timeout ?? 60000;
  if (descriptor.waitUntil?.delayMs) {
    await new Promise((resolve) =>
      setTimeout(resolve, descriptor.waitUntil.delayMs)
    );
  }
  if (descriptor.waitUntil?.find) {
    const found = await findAppElement({
      driver,
      criteria: descriptor.waitUntil.find,
      timeout,
      platform,
    });
    if (found.error) {
      // On desktop the session is this app's alone, so end it. On mobile
      // (Android emulator / iOS simulator) the session is shared across the
      // device's apps — deleting it would kill sibling surfaces — so leave it;
      // the run-end device sweep handles the emulator/simulator, and no surface
      // was registered for this failed app.
      // An attached Windows window must stay open (ADR 01273); its session
      // ends with the server.
      if (!isMobileTargetPlatform(platform) && !(attached && platform === "windows")) {
        try {
          await driver.deleteSession();
        } catch {
          // best-effort: the launch failed readiness; don't mask that error
        }
      }
      result.status = "FAIL";
      result.description = `Couldn't use app \`${appId}\`: it launched but never became ready. ${found.error}`;
      return result;
    }
  }

  appSession.surfaces.set(name, {
    name,
    appId,
    driver,
    launchedByUs: !attached,
    platform,
    deviceName,
  });
  appSession.activeApp = name;
  activateSurface(appSession.tracker, { kind: "app", name });

  // Window-selector baseline (ADR 01036, desktop): capture the main window
  // handle / pid / known-vs-foreign handles (Windows) or the (title, frame)
  // baseline (macOS) so `-1` "newest window" diffs and pid-filtered adoption
  // have a reference point. Best-effort — a driver without the needed
  // endpoints just degrades the -1 semantics (documented).
  await snapshotAppWindows(appSession.surfaces.get(name));

  if (!isMobileTargetPlatform(platform)) {
    // Late-bind window crops (desktop): an autoRecord capture in an app-only
    // context starts before any app window exists, so it records the full
    // display with a pending marker. The first app surface to open supplies
    // its window rect as the crop — scoping the recording to the app under
    // test. The rect is stored UNSCALED with a pending-scale marker: native
    // drivers can't answer a devicePixelRatio probe, so stopRecording derives
    // the physical-pixel scale from the capture frame size instead (phase A7).
    const pendingHandles = (
      appSession.recordingHost?.state?.recordings ?? []
    ).filter(
      (handle: any) =>
        handle?.pendingAppWindowCrop && !handle.crop && !handle.cropRect
    );
    for (const handle of pendingHandles) {
      try {
        // Platform-aware (ADR 01036): macOS uses the window ELEMENT rect —
        // Mac2's getWindowRect is the whole main screen.
        const rect = await appWindowRect(appSession.surfaces.get(name));
        if (rect) {
          handle.cropRect = rect;
          handle.cropPendingScale = true;
        } else {
          log(
            config,
            "warning",
            "Couldn't read the app window's size for the active recording: the window rect is malformed. The recording stays full-display."
          );
        }
        handle.pendingAppWindowCrop = false;
      } catch (error: any) {
        log(
          config,
          "warning",
          `Couldn't read the app window's size for the active recording, so it stays full-display: ${error?.message ?? error}`
        );
      }
    }
  } else {
    // Late-start pending device recordings (mobile): an autoRecord (or early
    // record) step in a mobile app-only context ran before any device session
    // existed. Now that one does, start the device recording on it. A handle
    // that never gets a session is drained as SKIPPED by stopRecording.
    const pendingDeviceHandles = (
      appSession.recordingHost?.state?.recordings ?? []
    ).filter((handle: any) => handle?.type === "appium-pending");
    for (const handle of pendingDeviceHandles) {
      const options =
        platform === "ios"
          ? { videoType: "h264", timeLimit: 1800 }
          : { timeLimit: 1800 };
      try {
        await driver.startRecordingScreen(options);
        handle.type = "appium";
        handle.driver = driver;
        // Narration timing starts with the capture (ADR 01311).
        if (handle.narration) restartNarration(handle.narration);
      } catch (error: any) {
        // Stash the real error on the handle so stopRecording surfaces it as
        // a FAIL instead of the misleading "never started" skip. A missing
        // host ffmpeg (the XCUITest encoder dependency) is an environment
        // gap, so it degrades to a SKIP instead, with its reason worded here.
        const cause = String(error?.message ?? error).replace(/\.\s*$/, "");
        const message = `Couldn't start the pending device recording: ${cause}.`;
        handle.startError = message;
        if (/ffmpeg.*not found/i.test(message)) {
          handle.startSkip = `Skipped: couldn't start the pending device recording: ${cause}.`;
        }
        log(config, "warning", message);
      }
    }
  }

  log(config, "debug", `Opened app surface "${name}" (${appId}).`);
  result.description = `Opened app surface "${name}" (${appId}).`;
  if (attached) {
    let warning = `App "${appId}" was already running, so the test attached to it. Doc Detective will leave it open.`;
    if (platform === "mac" && (descriptor.args?.length || Object.keys(descriptor.env ?? {}).length)) {
      warning += " The app didn't relaunch, so its args and env were ignored.";
    }
    log(config, "warning", warning);
    result.description += ` ${warning}`;
  }
  result.outputs = { name, app: appId };
  return result;
}

// Bring an app surface's app to the foreground on its shared Android device
// session before acting on it — the active-surface switch, mirroring browser
// tab focus. Desktop surfaces (one driver per app) need no driver-level
// foregrounding, but the ACTIVE-SURFACE pointer still moves (ADR 01081): a
// step that references an app surface makes it the surface later
// surface-less steps act on, uniformly across kinds. Returns an error string
// if activation fails.
async function ensureAppForeground(
  entry: AppSurfaceEntry,
  appSession?: AppSessionState
): Promise<{ error?: string }> {
  if (!appSession) return {};
  if (!entry.deviceName) {
    appSession.activeApp = entry.name;
    activateSurface(appSession.tracker, { kind: "app", name: entry.name });
    return {};
  }
  const session = appSession.deviceSessions?.get(entry.deviceName);
  // A surface carrying a deviceName must have a live device session. A missing
  // one is an internal inconsistency — fail loudly instead of skipping the
  // foreground switch and letting the next find/click act on the wrong app.
  if (!session) {
    return {
      error: `Couldn't switch to app surface \`${entry.name}\` (\`${entry.appId}\`): no session is active for device \`${entry.deviceName}\`.`,
    };
  }
  if (session.foregroundApp !== entry.appId) {
    try {
      await session.driver.activateApp(entry.appId);
    } catch (error: any) {
      return {
        error: `Couldn't switch to app surface \`${entry.name}\` (\`${entry.appId}\`) on device \`${entry.deviceName}\`: ${error?.message ?? error}`,
      };
    }
    session.foregroundApp = entry.appId;
  }
  appSession.activeApp = entry.name;
  activateSurface(appSession.tracker, { kind: "app", name: entry.name });
  return {};
}

// Close a registered app surface and deregister it. On desktop, ending the
// driver session terminates the app the driver launched. On Android the driver
// session is shared across the device's apps, so closing one surface only
// terminates THAT app (`terminateApp`) — the shared session and the device live
// until teardown.
async function closeAppSurface({
  entry,
  appSession,
}: {
  entry: AppSurfaceEntry;
  appSession: AppSessionState;
}): Promise<boolean> {
  // Resolves false when deleting the session failed (it may still be open).
  appSession.surfaces.delete(entry.name);
  if (appSession.activeApp === entry.name) appSession.activeApp = undefined;
  // Window selectors may have left the session rooted at a dialog (Windows
  // switch-then-act); deleteSession closes whatever the current root is, so
  // re-root to the app's main window first. Best-effort.
  if (entry.mainWindowHandle && typeof entry.driver?.switchToWindow === "function") {
    try {
      await entry.driver.switchToWindow(entry.mainWindowHandle);
    } catch {
      // Main window already gone — teardown proceeds on the current root.
    }
  }
  if (entry.deviceName) {
    // Android: terminate just this app on the shared device session.
    const session = appSession.deviceSessions?.get(entry.deviceName);
    try {
      await entry.driver.terminateApp(entry.appId);
    } catch {
      // Idempotent: the app may already be gone.
    }
    if (session?.foregroundApp === entry.appId) session.foregroundApp = undefined;
    return true;
  }
  // ADR 01273: NovaWindows' deleteSession closes the attached window, so an
  // app the run didn't launch keeps its session until the server stops. (A
  // macOS attach is protected by skipAppKill, so its session ends normally.)
  if (entry.launchedByUs === false && (entry.platform ?? "windows") === "windows") {
    return false;
  }
  try {
    await entry.driver.deleteSession();
    return true;
  } catch {
    // Idempotent: the app/session may already be gone.
    return false;
  }
}

// Injectable OS-process tools for the Windows console-orphan sweep. Real
// implementations shell out / probe the OS; tests substitute fakes so the
// hygiene logic is exercised without touching the machine.
interface ConsoleOrphanTools {
  /** Rows of the OS process table as {pid, ppid}. */
  runQuery?: () => Promise<Array<{ pid: number; ppid: number }>>;
  /** Descendant pids of `rootPid` (overrides runQuery-based walking). */
  listDescendants?: (rootPid: number) => Promise<Set<number>>;
  /** Whether a pid still refers to a live process. */
  isAlive?: (pid: number) => boolean;
  /** Force-terminate a single pid. */
  forceKill?: (pid: number) => void;
}

// Whether `pid` is a live process. `process.kill(pid, 0)` sends no signal — it
// throws ESRCH once the pid is gone; any other error (e.g. EPERM) means it
// exists but is unsignalable, so treat only ESRCH as dead.
function defaultIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error: any) {
    return error?.code !== "ESRCH";
  }
}

function defaultForceKill(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // already gone / unsignalable — best-effort
  }
}

// Read the Windows process table as (pid, ppid) rows via a CIM query. CSV output
// keeps parsing trivial and avoids wmic (removed on recent Windows). Best-effort:
// rejects on failure, which the caller swallows into "no descendants".
function queryWindowsProcessTable(): Promise<
  Array<{ pid: number; ppid: number }>
> {
  return new Promise((resolve, reject) => {
    const script =
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId)" }';
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 10000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        if (error) return reject(error);
        const rows: Array<{ pid: number; ppid: number }> = [];
        for (const line of String(stdout).split(/\r?\n/)) {
          const m = line.trim().match(/^(\d+),(\d+)$/);
          if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]) });
        }
        resolve(rows);
      }
    );
  });
}

// ADR 01273: the desktop's top-level window handles, read through UI Automation
// the way NovaWindows enumerates windows (about 270 ms). Rejects on failure.
function listTopLevelWindows(): Promise<Set<number>> {
  return new Promise((resolve, reject) => {
    const script =
      "Add-Type -AssemblyName UIAutomationClient; [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.NativeWindowHandle }";
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 10000 },
      (error, stdout) => {
        if (error) return reject(error);
        const handles = String(stdout)
          .split(/\r?\n/)
          .map((line) => Number(line.trim()))
          .filter((h) => Number.isInteger(h) && h > 0);
        resolve(new Set(handles));
      }
    );
  });
}

// ADR 01273: the bundle id of a macOS app (bundle id, name, or .app path) if
// it's running, else null. JXA's running() doesn't launch the app. Rejects when
// the app can't be resolved; the launch then reports that as before.
function probeRunningMacApp(app: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile(
      "osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        'function run(argv) { var a = Application(argv[0]); return a.running() ? a.id() : ""; }',
        app,
      ],
      { timeout: 10000 },
      (error, stdout) => {
        if (error) return reject(error);
        resolve(String(stdout).trim() || null);
      }
    );
  });
}

// All descendant pids of `rootPid`, walked from a (pid, ppid) table. Pure and
// unit-testable given an injected table.
async function listWindowsDescendantPids(
  rootPid: number,
  runQuery: () => Promise<Array<{ pid: number; ppid: number }>>
): Promise<Set<number>> {
  const out = new Set<number>();
  let table: Array<{ pid: number; ppid: number }>;
  try {
    table = await runQuery();
  } catch {
    return out;
  }
  const childrenByParent = new Map<number, number[]>();
  for (const { pid, ppid } of table) {
    const siblings = childrenByParent.get(ppid);
    if (siblings) siblings.push(pid);
    else childrenByParent.set(ppid, [pid]);
  }
  const stack = [rootPid];
  while (stack.length) {
    const parent = stack.pop()!;
    for (const child of childrenByParent.get(parent) ?? []) {
      if (!out.has(child)) {
        out.add(child);
        stack.push(child);
      }
    }
  }
  return out;
}

// #501 hygiene, phase 1: snapshot the app Appium server's descendant pids while
// the server is still alive, so a descendant that DETACHES from the tree during
// teardown (a reparented conhost/PowerShell the tree-kill then misses) is still
// attributable to us and reapable afterward. Windows-only; a no-op (empty set)
// elsewhere or when the server pid isn't live. Only ever records processes
// descended from OUR server — never image-name matches across the box.
async function snapshotAppServerDescendants(
  serverPid: number | undefined,
  tools: ConsoleOrphanTools = {}
): Promise<Set<number>> {
  if (process.platform !== "win32" || !serverPid) return new Set();
  const isAlive = tools.isAlive ?? defaultIsAlive;
  // Skip the (subprocess) table query when the server isn't even alive.
  if (!isAlive(serverPid)) return new Set();
  if (tools.listDescendants) return tools.listDescendants(serverPid);
  return listWindowsDescendantPids(
    serverPid,
    tools.runQuery ?? queryWindowsProcessTable
  );
}

// #501 hygiene, phase 2: force-terminate any snapshotted descendant still alive
// after the server tree-kill (i.e. it detached and survived). Returns the pids
// actually reaped. Safe: it only touches pids from a prior
// snapshotAppServerDescendants call, never a broad image-name sweep.
async function reapConsoleOrphans(
  pids: Iterable<number>,
  tools: ConsoleOrphanTools = {}
): Promise<number[]> {
  const isAlive = tools.isAlive ?? defaultIsAlive;
  const forceKill = tools.forceKill ?? defaultForceKill;
  const reaped: number[] = [];
  for (const pid of pids) {
    if (isAlive(pid)) {
      forceKill(pid);
      reaped.push(pid);
    }
  }
  return reaped;
}

interface PooledAppServer {
  port: number;
  process: any;
  key: string;
}

// Run-level pool of app Appium servers (ADR 01115). Starting a server and
// killing it again cost 5-15 s per context; contexts that run one after
// another on the same launch environment (`key`) reuse one instead. A held
// server is never handed to a second context, an idle one whose process
// exited is dropped, and `drain` gives the run-end teardown every server once.
function createAppServerPool() {
  const idle: PooledAppServer[] = [];
  const all = new Set<PooledAppServer>();
  const isAlive = (s: PooledAppServer) =>
    s.process?.exitCode == null && s.process?.signalCode == null;
  return {
    async acquire(
      key: string,
      start: () => Promise<{ port: number; process: any }>
    ): Promise<{ port: number; process: any; release: () => void }> {
      let server: PooledAppServer | undefined;
      // Most recently released first (LIFO), so the warmest server is reused.
      for (let i = idle.length - 1; i >= 0 && !server; i--) {
        if (idle[i].key !== key) continue;
        const [candidate] = idle.splice(i, 1);
        if (isAlive(candidate)) server = candidate;
        else all.delete(candidate);
      }
      if (!server) {
        server = { ...(await start()), key };
        all.add(server);
      }
      const held = server;
      let released = false;
      // Once per hand-out: a second release must not list the server as idle
      // twice. A drained server (no longer in `all`) never goes back.
      const release = () => {
        if (released || !all.has(held)) return;
        released = true;
        idle.push(held);
      };
      return { port: held.port, process: held.process, release };
    },
    drain(): PooledAppServer[] {
      const servers = [...all];
      all.clear();
      idle.length = 0;
      return servers;
    },
  };
}

type AppServerPool = ReturnType<typeof createAppServerPool>;

// Context teardown: close every remaining app surface, end each shared Android
// device session, then stop the app session's Appium server. Killing only what
// we launched is the driver's contract (deleteSession terminates driver-
// launched apps; the run-level device registry sweeps the emulators).
//
// On Windows the server kill is bracketed by the #501 console-orphan sweep:
// snapshot the server's descendants before the kill, then force-reap any that
// detached and survived it. Hygiene for lingering conhost processes
// (microsoft/terminal#4050), kept as defense-in-depth alongside the ConPTY
// guards in src/core/ptyWatchdog (ADR 01024).
async function teardownAppSession(
  appSession: AppSessionState | undefined,
  killServer: (pid: number | undefined) => Promise<void>,
  tools: ConsoleOrphanTools = {}
): Promise<void> {
  if (!appSession) return;
  let closedCleanly = !appSession.sessionLeftOpen;
  for (const entry of [...appSession.surfaces.values()]) {
    if (!(await closeAppSurface({ entry, appSession }))) closedCleanly = false;
  }
  // End the shared device sessions (one per device) after all their surfaces
  // are closed. The emulators/simulators themselves are swept at run level.
  for (const session of appSession.deviceSessions?.values() ?? []) {
    try {
      await session.driver.deleteSession();
    } catch {
      // best-effort
      closedCleanly = false;
    }
  }
  appSession.deviceSessions?.clear();
  // A pooled server stays up for the next context, but only if every session
  // closed: one left open could keep the device claimed. Skip the orphan sweep
  // too: it force-kills the server's live descendants. Otherwise the server
  // is killed below like a per-context one (ADR 01115).
  if (appSession.server?.release && closedCleanly) {
    const { release } = appSession.server;
    appSession.server = undefined;
    release();
    return;
  }
  if (appSession.server) {
    const serverPid = appSession.server.process?.pid;
    const orphanSnapshot = await snapshotAppServerDescendants(serverPid, tools);
    await killServer(serverPid);
    appSession.server = undefined;
    if (orphanSnapshot.size) {
      await reapConsoleOrphans(orphanSnapshot, tools);
    }
  }
}
