// The inspector's engine (ADR 01271): starts surfaces, runs ordinary steps on
// them, and reads their state. Steps go through the runner's own runStep with
// the same app session, browser session registry, and active-surface tracker a
// test context builds, so a step the inspector runs is the step the test runs.
import fs from "node:fs";
import path from "node:path";
import { stepOpenApi } from "../openApi.js";
import type { OpenedSpec } from "../specFile.js";

export interface EngineSurface {
  name: string;
  kind: "browser" | "app";
  platform: "windows" | "mac" | "linux" | "android" | "ios" | "browser";
}

export interface FoundElement {
  x: number;
  y: number;
  width: number;
  height: number;
  role: string;
  // Only on a password field: its id and name, which name its variable (ADR 01272).
  password?: { id: string | null; name: string | null };
}

export interface StepResult {
  status: string;
  description: string;
  outputs?: any;
}

export interface InspectEngine {
  // Surfaces started so far and still open, in start order.
  surfaces(): EngineSurface[];
  // Runs a real `startSurface` step with this value.
  start(surface: any): Promise<{ status: string; description: string; name?: string }>;
  // Opens Chrome on this page, as the `chrome` surface.
  openPage(url: string): Promise<{ status: string; description: string; name: string }>;
  // `test` is the index of the step's test in the opened spec, whose `openApi` it reads (ADR 01298).
  run(step: any, test?: number | null): Promise<StepResult>;
  // `surface` names a surface; omitted means the active one (ADR 01081).
  pageSource(surface?: string): Promise<string>;
  // `frame` runs it inside that iframe, as a step's `frame` reaches one (ADR 01289).
  // `args` reach the script as `arguments`, so values never become code.
  execute(script: string, surface?: string, frame?: string | string[], args?: any[]): Promise<any>;
  // The surface's WebdriverIO driver, for code that needs the runner's own find.
  driver(surface?: string): any;
  // Every element the runner's find matches for these criteria on the named
  // surface, with its bounds and role (ADR 01271). Inside `frame`, bounds are the frame's.
  find(criteria: any, surface: string, frame?: string | string[]): Promise<FoundElement[]>;
  // A browser surface's tabs in creation order, without internal ones such as
  // the Recorder window (ADR 01289). `active` is the tab reads use.
  tabs(surface: string): Promise<{ tab: number; title: string; url: string; active: boolean }[]>;
  // The index, as `tabs` gives it, of the tab reads use, read without switching windows.
  currentTab(surface: string): Promise<number>;
  // Makes the tab a step's `surface.tab` selector picks the one reads use; null when none matches.
  tab(selector: any, surface: string): Promise<{ tab: number; title: string; url: string } | null>;
  // Runs `fn` in the tab a step's `surface.tab` picks, within its `window` when given, then puts focus back.
  // Throws when none matches.
  inTab<T>(target: { window?: any; tab: any }, surface: string, fn: () => Promise<T>): Promise<T>;
  screenshot(file: string, surface?: string): Promise<void>;
  // What a recorder watches on an app surface (ADR 01272): the emulator's
  // serial on Android, the top-level window handles on Windows.
  appTarget(
    surface: string
  ): Promise<{ platform: string; serial?: string; udid?: string; device?: string; app?: string; handles?: number[] }>;
  // Closes every surface. Safe to call twice.
  close(): Promise<void>;
}

export interface EngineDeps {
  getRunner: (options: any) => Promise<{ runner: any; appium?: { pid?: number } }>;
  runStep: (args: any) => Promise<any>;
  appSurfacePreflight: (args: { config: any; platform: string }) => Promise<any>;
  teardownAppSession: (appSession: any, killServer: (pid?: number) => Promise<void>) => Promise<void>;
  killTree: (pid?: number) => Promise<void>;
  // Live process ids, to tell an app the driver launched from one the user
  // already had open. Empty where app surfaces carry no pid (not Windows).
  listPids?: () => Promise<Set<number>>;
  // The runner's Android context preflight: toolchain, device plan, driver.
  androidPreflight?: (args: { config: any; context: any; clog: (level: string, message: string) => void }) => Promise<any>;
  // Shuts down the emulators the engine booted.
  teardownDevices?: (registry: any) => Promise<void>;
  // The runner's iOS context preflight: toolchain and simulator plan (ADR 01282).
  iosPreflight?: (args: { config: any; context: any; clog: (level: string, message: string) => void }) => Promise<any>;
  // Shuts down the simulators the engine booted.
  teardownSimulators?: (registry: any) => Promise<void>;
  // A Windows app surface's top-level window handles, adopting new ones.
  appWindows?: (entry: any) => Promise<string[]>;
}

/* c8 ignore start - real Chrome, Appium, and app drivers; exercised by the
   smoke in the inspect fixtures. Unit tests inject fakes. */
async function defaultDeps(): Promise<EngineDeps> {
  const core = await import("../../core/tests.js");
  const app = await import("../../core/tests/appSurface.js");
  const emulator = await import("../../core/tests/androidEmulator.js");
  const simulator = await import("../../core/tests/iosSimulator.js");
  const windows = await import("../../core/tests/appWindows.js");
  const { log } = await import("../../core/utils.js");
  const { default: kill } = await import("tree-kill");
  return {
    getRunner: core.getRunner,
    runStep: core.runStep,
    appSurfacePreflight: app.appSurfacePreflight,
    androidPreflight: core.androidContextPreflight,
    teardownDevices: (registry) =>
      emulator.teardownDeviceRegistry(registry, async (entry: any) => {
        log({}, "debug", `Shutting down emulator "${entry.name}" (${entry.udid}).`);
        await emulator.shutdownEmulator(entry);
      }),
    iosPreflight: core.iosContextPreflight,
    teardownSimulators: (registry) => {
      const simDeps = simulator.buildAcquireSimulatorDeps();
      return simulator.teardownSimulatorRegistry(registry, async (entry: any) => {
        log({}, "debug", `Shutting down simulator "${entry.name}" (${entry.udid}).`);
        await simDeps.shutdown(entry);
      });
    },
    appWindows: async (entry) => {
      await windows.syncWindowsHandles(entry);
      return entry.knownWindows ?? [];
    },
    teardownAppSession: app.teardownAppSession,
    killTree: (pid) =>
      new Promise<void>((resolve) => (pid ? kill(pid, "SIGTERM", () => resolve()) : resolve())),
    listPids: async () =>
      process.platform === "win32"
        ? new Set((await app.queryWindowsProcessTable()).map((row) => row.pid))
        : new Set(),
  };
}
/* c8 ignore stop */

const HOST_PLATFORMS: Record<string, EngineSurface["platform"]> = {
  win32: "windows",
  darwin: "mac",
  linux: "linux",
};

export async function createEngine(
  options: { headless: boolean; config?: any; opened?: OpenedSpec },
  deps?: EngineDeps
): Promise<InspectEngine> {
  deps ??= await defaultDeps();
  const { createActiveSurfaceTracker, currentSurface } = await import("../../core/tests/activeSurface.js");
  const { createSessionRegistry, sweepSessions, activeDriver } = await import("../../core/tests/browserSessions.js");
  const { createAppSessionState } = await import("../../core/tests/appSurface.js");
  const { getEnvironment } = await import("../../core/config.js");
  const { createDeviceRegistry } = await import("../../core/tests/androidEmulator.js");
  const { createSimulatorRegistry } = await import("../../core/tests/iosSimulator.js");
  const { log } = await import("../../core/utils.js");

  const config = { ...options.config, environment: getEnvironment() };
  const platform = HOST_PLATFORMS[process.platform] ?? process.platform;
  // An Android app switches the context to `android`, as its test's runOn does.
  const context: { platform: string } = { platform };
  const tracker = createActiveSurfaceTracker();
  // Each Chrome comes from getRunner with its own Appium server, killed on close.
  const appiumPids: (number | undefined)[] = [];
  const browsers = createSessionRegistry({
    tracker,
    open: async (engine: string, overrides?: any) => {
      if (engine !== "chrome") throw new Error("The inspector opens Chrome only.");
      const { runner, appium } = await deps!.getRunner({
        config: options.config,
        headless: overrides?.headless ?? options.headless,
        width: overrides?.size?.width,
        height: overrides?.size?.height,
      });
      appiumPids.push(appium?.pid);
      return runner;
    },
  });
  // Steps reach the registry through `driver.state` (ADR 01019). Before any
  // browser opens, a stand-in carries it, as a closed default driver does in a
  // test context.
  const registryCarrier = { state: { sessionRegistry: browsers } };
  let appSession: any;
  let started: EngineSurface[] = [];
  let closed = false;

  const live = (s: EngineSurface) =>
    s.kind === "app" ? !!appSession?.surfaces.has(s.name) : browsers.sessions.has(s.name);

  // Note surfaces a step opened, in the order they appeared.
  const noteSurfaces = () => {
    const known = new Set(started.map((s) => `${s.kind}:${s.name}`));
    for (const name of browsers.sessions.keys()) {
      if (!known.has(`browser:${name}`)) started.push({ name, kind: "browser", platform: "browser" });
    }
    for (const [name, entry] of appSession?.surfaces ?? []) {
      if (!known.has(`app:${name}`)) started.push({ name, kind: "app", platform: entry.platform ?? platform });
    }
  };

  const descriptorsOf = (step: any): any[] =>
    step?.startSurface === undefined ? [] : [step.startSurface].flat();

  const openApiFor = stepOpenApi(options.opened);
  const run = async (step: any, test?: number | null): Promise<StepResult> => {
    const descriptors = descriptorsOf(step);
    if (descriptors.some((d) => d?.process !== undefined)) {
      return {
        status: "FAIL",
        description: "Couldn't start the surface: the inspector starts apps and browsers, not processes.",
      };
    }
    const mobile = descriptors.map((d) => (d?.app !== undefined ? d?.device?.platform : undefined));
    const ONE_PLATFORM = "Couldn't start the app: a test runs apps on one platform: the desktop, Android, or iOS.";
    // An iOS app needs the runner's iOS preflight and a simulator registry,
    // set up as runContext does for an ios context (ADR 01282).
    if (mobile.includes("ios") && !appSession?.iosSimulatorDeps) {
      if (appSession) return { status: "FAIL", description: ONE_PLATFORM };
      const pre = await deps!.iosPreflight!({
        config,
        context: { platform: "ios", steps: [step] },
        clog: (level, message) => log(config, level, message),
      });
      if (!pre.ok) {
        return { status: "FAIL", description: `Couldn't start the app: ${String(pre.reason).replace(/^Skipped: /, "")}` };
      }
      appSession = createAppSessionState();
      appSession.appiumEntry = pre.appiumEntry;
      appSession.appiumHome = pre.appiumHome;
      appSession.iosSimulatorRegistry = createSimulatorRegistry();
      appSession.iosSimulatorDeps = pre.simulatorDeps;
      appSession.tracker = tracker;
      context.platform = "ios";
    }
    // An Android app needs the runner's Android preflight and a device
    // registry, set up as runContext does for an android context.
    if (mobile.includes("android") && !appSession?.androidDeviceDeps) {
      if (appSession) return { status: "FAIL", description: ONE_PLATFORM };
      const pre = await deps!.androidPreflight!({
        config,
        context: { platform: "android", steps: [step] },
        clog: (level, message) => log(config, level, message),
      });
      if (!pre.ok) {
        return { status: "FAIL", description: `Couldn't start the app: ${String(pre.reason).replace(/^Skipped: /, "")}` };
      }
      appSession = createAppSessionState();
      appSession.appiumEntry = pre.appiumEntry;
      appSession.appiumHome = pre.appiumHome;
      appSession.androidSdkRoot = pre.sdkRoot;
      appSession.androidDeviceRegistry = createDeviceRegistry();
      appSession.androidDeviceDeps = pre.deviceDeps;
      appSession.tracker = tracker;
      context.platform = "android";
    }
    // An app needs the app session first, set up as runContext does.
    if (!appSession && descriptors.some((d) => d?.app !== undefined)) {
      const pre = await deps!.appSurfacePreflight({ config, platform });
      if (!pre.ok) {
        return { status: "FAIL", description: `Couldn't start the app: ${String(pre.reason).replace(/^Skipped: /, "")}` };
      }
      appSession = createAppSessionState();
      appSession.appiumEntry = pre.appiumEntry;
      appSession.appiumHome = pre.appiumHome;
      appSession.tracker = tracker;
    }
    const before = descriptors.some((d) => d?.app !== undefined) ? await deps!.listPids?.() : undefined;
    const known = new Set(appSession?.surfaces.keys() ?? []);
    try {
      const { step: ready, openApiDefinitions, config: origins } = await openApiFor(step, test);
      return await deps!.runStep({
        config: { ...config, ...origins },
        context,
        step: ready,
        options: { openApiDefinitions },
        driver: activeDriver(browsers) ?? registryCarrier,
        appSession,
        surfaceTracker: tracker,
      });
    } catch (error: any) {
      return { status: "FAIL", description: `Couldn't run the step: ${String(error?.message ?? error).replace(/\.?$/, ".")}` };
    } finally {
      // The driver attached to a process that was running before the step:
      // the user's own app, never ours to close.
      for (const [name, entry] of appSession?.surfaces ?? []) {
        if (!known.has(name) && entry.appPid != null && before?.has(entry.appPid)) entry.launchedByUs = false;
      }
      noteSurfaces();
    }
  };

  const driverFor = (surface?: string): any => {
    if (surface !== undefined) {
      const driver = appSession?.surfaces.get(surface)?.driver ?? browsers.sessions.get(surface)?.driver;
      if (!driver) throw new Error(`Couldn't find surface \`${surface}\`.`);
      return driver;
    }
    const handle = currentSurface(tracker, { browserRegistry: browsers, appSession });
    if (!handle) throw new Error("Couldn't find a surface: start one first.");
    return handle.kind === "app" ? appSession.surfaces.get(handle.name).driver : browsers.sessions.get(handle.name)!.driver;
  };

  // Runs `fn` with the page, or inside `frame` the way a step's `frame` enters it (ADR 01289).
  const within = async <T>(driver: any, frame: string | string[] | undefined, fn: (scope: any) => Promise<T>): Promise<T> => {
    if (frame === undefined) return fn(driver);
    /* c8 ignore start - a frame needs real Chrome; test/recorder-e2e.test.js enters one. */
    const { enterFrames } = await import("../../core/tests/frames.js");
    const entered = await enterFrames({ driver, frame, timeout: 0, scroll: false });
    if (entered.error !== undefined) throw new Error(entered.error);
    try {
      return await fn(entered.scope);
    } finally {
      await entered.leave();
    }
    /* c8 ignore stop */
  };

  const tabsOf = async (driver: any) => {
    const { syncHandles, userTabs } = await import("../../core/tests/browserSurface.js");
    return userTabs(await syncHandles(driver));
  };

  return {
    surfaces: () => started.filter(live),
    start: async (surface) => {
      const result = await run({ startSurface: surface });
      const name = result.outputs?.name;
      return { status: result.status, description: result.description, ...(name ? { name } : {}) };
    },
    openPage: async (url) => {
      const result = await run({ goTo: { url, surface: "chrome" } });
      return { status: result.status, description: result.description, name: "chrome" };
    },
    run,
    pageSource: async (surface) => driverFor(surface).getPageSource(),
    execute: async (script, surface, frame, args = []) => within(driverFor(surface), frame, (scope) => scope.execute(script, ...args)),
    driver: driverFor,
    tabs: async (surface) => {
      const driver = driverFor(surface);
      const list = await tabsOf(driver);
      const now = await driver.getWindowHandle();
      const read = new Map<string, { title: string; url: string }>();
      let landed: string | undefined;
      // Each tab's title and URL are read there; focus comes back after.
      try {
        for (const w of list) {
          try {
            await driver.switchToWindow(w.handle);
            read.set(w.handle, { title: await driver.getTitle(), url: await driver.getUrl() });
          } catch (error) {
            // A tab that closed mid-read drops out of the list; any other error still fails `tabs`.
            if ((await driver.getWindowHandles()).includes(w.handle)) throw error;
          }
        }
      } finally {
        try {
          await driver.switchToWindow(now);
          landed = now;
        } catch {
          // The tab that had focus closed meanwhile: land on the first tab still open, and
          // mark whichever tab focus is really on.
          for (const w of await tabsOf(driver).catch(() => [])) {
            if (await driver.switchToWindow(w.handle).then(() => true, () => false)) break;
          }
          landed = await driver.getWindowHandle().catch(() => undefined);
        }
      }
      // Indexes as the runner counts them now, without tabs that closed meanwhile; active is where focus landed.
      const live = await tabsOf(driver).catch(() => list);
      return live.flatMap((w, tab) => (read.has(w.handle) ? [{ tab, ...read.get(w.handle)!, active: w.handle === landed }] : []));
    },
    currentTab: async (surface) => {
      const driver = driverFor(surface);
      const now = await driver.getWindowHandle();
      return (await tabsOf(driver)).findIndex((w) => w.handle === now);
    },
    tab: async (selector, surface) => {
      const driver = driverFor(surface);
      const { resolveWindowTarget } = await import("../../core/tests/browserSurface.js");
      // The runner's own matcher, without its wait for a tab that hasn't opened yet.
      const found = await resolveWindowTarget(driver, { kind: "browser", tab: selector }, { maxWaitMs: 0 });
      if (!found.ok) return null;
      await driver.switchToWindow(found.handle);
      const tab = (await tabsOf(driver)).findIndex((w) => w.handle === found.handle);
      return { tab, title: await driver.getTitle(), url: await driver.getUrl() };
    },
    inTab: async ({ window, tab }, surface, fn) => {
      const driver = driverFor(surface);
      const { resolveWindowTarget } = await import("../../core/tests/browserSurface.js");
      // Read first: a URL or title matcher switches windows itself.
      const now = await driver.getWindowHandle();
      try {
        // The runner's rules and wait: within `window` when given, else across the browser.
        const ref = { kind: "browser" as const, ...(window !== undefined ? { window } : {}), tab };
        const found = await resolveWindowTarget(driver, ref);
        if (!found.ok) throw new Error(`Couldn't find tab \`${typeof tab === "string" ? tab : JSON.stringify(tab)}\`.`);
        await driver.switchToWindow(found.handle);
        return await fn();
      } finally {
        await driver.switchToWindow(now);
      }
    },
    /* c8 ignore start - real drivers; test/inspect-page-e2e.test.js runs it in Chrome. */
    // Inside a frame, the runner's find runs there, and bounds are the frame's.
    find: async (criteria, surface, frame) => within(driverFor(surface), frame, async (driver) => {
      const app = appSession?.surfaces.get(surface);
      let elements: any[];
      if (app) {
        // Every element a `find` step on this platform matches (ADR 01279).
        const { findAppElements } = await import("../../core/tests/appSurface.js");
        const found = await findAppElements({ driver, criteria, platform: app.platform ?? platform });
        if (found.error) throw new Error(`Couldn't find elements: ${found.error.replace(/\.?$/, ".")}`);
        elements = found.elements ?? [];
      } else {
        const { findElementByCriteria } = await import("../../core/tests/findStrategies.js");
        elements = (await findElementByCriteria({ ...criteria, driver, timeout: 0, all: true })).elements ?? [];
      }
      const found: FoundElement[] = [];
      for (const el of elements) {
        try {
          if (app) {
            const [rect, role] = await Promise.all([driver.getElementRect(el.elementId), el.getTagName()]);
            // A password field as record's helpers tell one (ADR 01272); none on macOS and iOS.
            const kind = app.platform ?? platform;
            const attr = (name: string) => el.getAttribute(name).catch(() => null);
            const secret =
              kind === "android" ? (await attr("password")) === "true" : kind === "windows" ? /^true$/i.test(String(await attr("IsPassword"))) : false;
            const password = secret
              ? kind === "android"
                ? { id: (await attr("resource-id")) || null, name: (await attr("content-desc")) || null }
                : { id: (await attr("AutomationId")) || null, name: (await attr("Name")) || null }
              : undefined;
            found.push({ ...rect, role, ...(password ? { password } : {}) });
          } else {
            found.push(
              await driver.execute((e: Element) => {
                const r = e.getBoundingClientRect();
                const round = Math.round;
                const input = e as HTMLInputElement;
                const password =
                  e.tagName === "INPUT" && input.type === "password"
                    ? { id: input.id || null, name: input.name || e.getAttribute("aria-label") || null }
                    : undefined;
                return {
                  x: round(r.x),
                  y: round(r.y),
                  width: round(r.width),
                  height: round(r.height),
                  role: e.getAttribute("role") || e.tagName.toLowerCase(),
                  ...(password ? { password } : {}),
                };
              }, el)
            );
          }
        } catch {
          // Gone since the find: it isn't a match now.
        }
      }
      return found;
    }),
    /* c8 ignore stop */
    screenshot: async (file, surface) => {
      const target = path.resolve(file);
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await driverFor(surface).saveScreenshot(target);
    },
    appTarget: async (surface) => {
      const entry = appSession?.surfaces.get(surface);
      if (!entry) throw new Error(`Couldn't find surface \`${surface}\`.`);
      const kind = entry.platform ?? platform;
      if (kind === "android") {
        const serial = appSession.deviceSessions?.get(entry.deviceName)?.udid;
        if (!serial) throw new Error(`Couldn't find the emulator for \`${surface}\`: its device session isn't registered.`);
        return { platform: kind, serial, device: entry.deviceName };
      }
      if (kind === "ios") {
        const udid = appSession.deviceSessions?.get(entry.deviceName)?.udid;
        if (!udid) throw new Error(`Couldn't find the simulator for \`${surface}\`: its device session isn't registered.`);
        return { platform: kind, udid, device: entry.deviceName };
      }
      // macOS: the helper finds the app's processes by bundle id or path.
      if (kind === "mac") return { platform: kind, app: entry.appId };
      // NovaWindows gives handles as hex strings.
      const handles = (await deps!.appWindows!(entry)).map((h) => Number(h)).filter((h) => Number.isFinite(h));
      return { platform: kind, handles };
    },
    close: async () => {
      if (closed) return;
      closed = true;
      await sweepSessions(browsers);
      // Ending an app driver session closes the app it holds. Drop the ones
      // the user already had open, so only the server kill ends their sessions.
      for (const [name, entry] of appSession?.surfaces ?? []) {
        if (entry.launchedByUs === false) {
          appSession.surfaces.delete(name);
          appSession.sessionLeftOpen = true;
        }
      }
      if (appSession) await deps!.teardownAppSession(appSession, deps!.killTree);
      // Only emulators the engine booted; one the user had running stays up.
      if (appSession?.androidDeviceRegistry) await deps!.teardownDevices!(appSession.androidDeviceRegistry);
      if (appSession?.iosSimulatorRegistry) await deps!.teardownSimulators!(appSession.iosSimulatorRegistry);
      for (const pid of appiumPids) await deps!.killTree(pid);
      started = [];
    },
  };
}
