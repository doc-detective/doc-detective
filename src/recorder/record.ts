// `doc-detective record [url]`: record clicks and typing in headed Chrome and
// save them as a spec (ADR 01288), reviewed in the Recorder window (ADR 01270).
// With `--app`, record a Windows app or an Android emulator app (ADR 01272).
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { drainPage, buildSpec, preloadRecorder, checkLocators, followTab } from "./session.js";
import { eventsToSteps, passwordVariables, variablesNotice, type RecorderEvent } from "./steps.js";
import type { EditorServer } from "./server.js";
import type { InspectEngine } from "./inspect/engine.js";
import type { OpenedTest } from "./inspect/session.js";
import { readSpecFile, saveArazzoTo, savesOver, chooseTest, testChoices, severalTests, writeSpecFile, type OpenedSpec, type TestChoice } from "./specFile.js";
import { stepOpenApi } from "./openApi.js";
import { DEFAULT_OUTPUT } from "./command.js";
import { openingSteps } from "./runControl.js";
import type { HelperEvent } from "./native/events.js";
import { NO_DESKTOP } from "./native/windows.js";
import { macosFailureMessage } from "./native/macos.js";
import { diag, isInteractive } from "../cliOutput.js";
import { maskString } from "../core/masking.js";

export interface RecordArgv {
  url?: string;
  app?: string;
  device?: string;
  platform?: string;
  // Unset with `--input` and no `--output`: the opened spec file, or the default for an Arazzo document.
  output?: string;
  yes?: boolean;
  replay?: boolean;
  editor?: boolean;
  stdio?: boolean;
  quiet?: boolean;
  json?: boolean;
  input?: string;
  test?: string;
  // Set by runRecording from `--input` and `--test`, for `--stdio`.
  opened?: OpenedTest;
}

export type AppTarget = Awaited<ReturnType<InspectEngine["appTarget"]>>;

/** A running native capture: the Windows helper or the Android getevent stream. */
export interface NativeCapture {
  pause(): void;
  resume(): void;
  stop(): Promise<void>;
  setWindows?(handles: number[]): void;
}

interface RecordDeps {
  // The real runner also returns the core's runStep, for the Recorder window's Try it (ADR 01283).
  getRunner: (options: any) => Promise<{ runner: any; cleanup: () => Promise<void>; runStep?: (args: any) => Promise<any> }>;
  waitForStop: (signal: AbortSignal) => Promise<void>;
  interactive: boolean;
  select?: (steps: any[]) => Promise<any[]>;
  // Asks which test to open, for `--input` with several tests and no `--test` (ADR 01284).
  selectTest?: (choices: TestChoice[]) => Promise<number>;
  replay?: (file: string, options: { json: boolean }) => Promise<number>;
  startEditor: (options: {
    output: string;
    inspect?: any;
    recording?: boolean;
    run?: (step: any, options?: { tryIt?: boolean; test?: number }) => Promise<{ ok: boolean; message?: string }>;
  }) => Promise<EditorServer>;
  // Result on stdout; progress and errors on stderr.
  log: (message: string) => void;
  diag: (message: string) => void;
  pollMs?: number;
  // App recording (ADR 01272).
  createEngine: (options: { headless: boolean; config?: any; opened?: OpenedSpec }) => Promise<InspectEngine>;
  // Resolves once the capture is ready; a capture that fails first sends an `error` event or throws.
  startCapture: (
    target: AppTarget,
    options: {
      onEvent: (event: HelperEvent) => void;
      pageSource: () => Promise<string>;
      // macOS and iOS: called before the helper's first-use build (ADR 01282).
      onBuild: () => void;
    }
  ) => Promise<NativeCapture>;
  // Opens the Recorder window at this URL; resolves to a function that closes it.
  openWindow?: (url: string) => Promise<() => Promise<void>>;
  hostPlatform?: string;
  // How often a Windows app's windows are checked: new ones, or all closed.
  windowsPollMs?: number;
  // `--stdio` (ADR 01281): the agent protocol, on any surface `startSurface` opens.
  runStdio: (args: RecordArgv & { output: string }) => Promise<number>;
}

// Debugging aid, not a feature: with DOC_DETECTIVE_RECORDER_TRACE=<file>, `record --app` appends
// each raw helper event, conversion result, window-handle update, and pause or resume to that
// file as JSON lines. The Windows helper adds a `trace` event per queue item.
const trace = (entry: object) => {
  const file = process.env.DOC_DETECTIVE_RECORDER_TRACE;
  if (!file) return;
  try {
    fs.appendFileSync(file, JSON.stringify({ at: Date.now(), ...entry }) + "\n");
  } catch {
    // A debugging aid must never break a recording, so a trace that can't be written is dropped.
  }
};

const UNSUPPORTED =
  "Couldn't start recording: recording an app works on Windows, macOS, Android emulators, and iOS simulators.";
const BUILDING = "Building the macOS app recorder. This happens once, and again after an upgrade that changes it.";

/**
 * Resolve on Enter, Ctrl+C, SIGTERM, or abort. Handling the signals keeps the
 * process alive long enough for the browser cleanup to run.
 */
export function waitForStop(signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    const rl = readline.createInterface({ input: process.stdin });
    const done = () => {
      rl.close();
      // A piped stdin that stays open would otherwise keep the process alive.
      (process.stdin as any).unref?.();
      process.off("SIGINT", done);
      process.off("SIGTERM", done);
      resolve();
    };
    rl.once("line", done);
    process.once("SIGINT", done);
    process.once("SIGTERM", done);
    signal.addEventListener("abort", done);
  });
}

/* c8 ignore start - real Chrome, Appium, helpers, stdin, prompts, and a child
   run; exercised out of process by the cli/record.spec.json and
   cli/record-app.spec.json fixtures. Unit tests inject fakes. */
const defaultDeps = (): RecordDeps => ({
  getRunner: async (options) => (await import("../core/index.js")).getRunner(options),
  waitForStop,
  // --no-input (DOC_DETECTIVE_NO_INPUT) skips the checklist like --yes.
  interactive: isInteractive() && Boolean(process.stdout.isTTY),
  select: async (steps) => {
    const { checkbox } = await import("@inquirer/prompts");
    return checkbox({
      message: "Steps to keep",
      pageSize: 20,
      choices: steps.map((step) => ({ name: JSON.stringify(step), value: step, checked: true })),
    });
  },
  selectTest: async (choices) => {
    const { select } = await import("@inquirer/prompts");
    return select({
      message: "Which test?",
      choices: choices.map((c) => ({
        name: `${c.label} (${c.steps} step${c.steps === 1 ? "" : "s"})`,
        value: c.index,
        ...(c.description ? { description: c.description } : {}),
      })),
    });
  },
  replay: (file, { json }) =>
    new Promise((resolve) => {
      const bin = fileURLToPath(new URL("../../bin/doc-detective.js", import.meta.url));
      // With --json, stdout holds only the record result, so the run reports on stderr.
      const stdio: any = ["inherit", json ? process.stderr : "inherit", "inherit"];
      spawn(process.execPath, [bin, "run", file], { stdio }).on("close", (code) => resolve(code ?? 1));
    }),
  startEditor: async (options) => (await import("./server.js")).startEditorServer(options),
  log: (message) => console.log(maskString(message)),
  diag,
  createEngine: async (options) => (await import("./inspect/engine.js")).createEngine(options),
  startCapture: async (target, { onEvent, pageSource, onBuild }) => {
    if (target.platform === "android") {
      const { startAndroidCapture } = await import("./native/android.js");
      return startAndroidCapture({ serial: target.serial ?? "", device: target.device, pageSource, onEvent });
    }
    if (target.platform === "mac" || target.platform === "ios") {
      const [{ buildMacosHelper }, { startMacosCapture }, { getCacheDir }] = await Promise.all([
        import("./native/macosBuild.js"),
        import("./native/macos.js"),
        import("../runtime/cacheDir.js"),
      ]);
      const binary = await buildMacosHelper({ cacheDir: getCacheDir(), onBuild });
      if (target.platform === "ios") {
        const { startIosCapture } = await import("./native/ios.js");
        return startIosCapture({
          udid: target.udid ?? "",
          device: target.device,
          pageSource,
          onEvent,
          startHelper: (helperTarget, onRaw) => startMacosCapture({ binary, target: helperTarget, onEvent: onRaw as any }),
        });
      }
      // The engine gives every macOS surface its app; without one the helper couldn't find it.
      if (!target.app) throw new Error("Couldn't start the app recorder: the surface has no bundle id or `.app` path.");
      const capture = startMacosCapture({ binary, target: { app: target.app }, onEvent: onEvent as any });
      await capture.ready;
      return capture;
    }
    const { startWindowsCapture } = await import("./native/windows.js");
    const capture = startWindowsCapture({ handles: target.handles ?? [], onEvent });
    await capture.ready;
    return capture;
  },
  openWindow: async (url) => {
    const { runner, cleanup } = await (await import("../core/index.js")).getRunner({ headless: false });
    await runner.url(url);
    return cleanup;
  },
  hostPlatform: process.platform,
  runStdio: async (args) => (await import("./inspect/run.js")).runInspect(args),
});
/* c8 ignore stop */

// Whether the page window is gone (window closed, session ended).
async function browserClosed(runner: any, page?: string): Promise<boolean> {
  try {
    const handles = await runner.getWindowHandles();
    return page ? !handles.includes(page) : handles.length === 0;
  } catch {
    return true;
  }
}

// Open the Recorder window: the page keeps the left 60% of the screen, the
// Recorder takes the right 40%. Returns the page window's handle.
async function openRecorderWindow(runner: any, url: string): Promise<string> {
  const page = await runner.getWindowHandle();
  const [x, y, width, height] = await runner.execute(
    "return [screen.availLeft || 0, screen.availTop || 0, screen.availWidth, screen.availHeight];"
  );
  const split = Math.round(width * 0.6);
  const { handle } = await runner.createWindow("window");
  // Internal, like the video recorder's tab: the runner's tab selectors (`tab: -1`
  // in Try it) skip it, and the recording never follows it (ADR 01289).
  const { seedWindowLead, registerOpenedHandle } = await import("../core/tests/browserSurface.js");
  seedWindowLead(runner, page);
  registerOpenedHandle(runner, { handle, internal: true });
  try {
    await runner.switchToWindow(handle);
    await runner.url(url);
    await runner.setWindowRect(x + split, y, width - split, height);
    await runner.switchToWindow(page);
    await runner.setWindowRect(x, y, split, height);
  } catch (err) {
    // Don't leave a blank window behind for the terminal fallback.
    await runner
      .switchToWindow(handle)
      .then(() => runner.closeWindow())
      .catch(() => {});
    await runner.switchToWindow(page).catch(() => {});
    throw err;
  }
  return page;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NO_WINDOW = "Couldn't open the Recorder window, so review the steps here when you stop.";

// A recorded spec, and whether the user already reviewed it in the Recorder window. With
// `--input` and no window, `spec` is the opened spec as read, and `fresh` the steps recorded
// for its chosen test, still to review (ADR 01284).
type Recorded = { spec: any; reviewed: boolean; fresh?: any[] };

// A runner's message as a sentence.
const sentence = (text: string) => String(text).trim().replace(/\.?$/, ".");
const testLabel = (opened: OpenedTest) => testChoices(opened.spec)[opened.test as number].label;
const runFailed = (opened: OpenedTest, index: number, reason: string) =>
  `Couldn't run step ${index + 1} of \`${testLabel(opened)}\`. ${reason} Nothing was saved.`;

async function recordPage(args: RecordArgv, output: string, deps: RecordDeps, opened?: OpenedTest): Promise<Recorded | number> {
  const { runner, cleanup, runStep } = await deps.getRunner({ headless: false });
  const events: any[] = [];
  const stopReader = new AbortController();
  const useEditor = args.editor !== false && deps.interactive && !args.yes && !!deps.startEditor;
  let editor: EditorServer | null = null;
  let editorSpec: any = null;
  try {
    // Events a preloaded page sends over BiDi as they happen; the page's own
    // buffer is the fallback for pages the preload missed.
    const sent: any[] = [];
    // The tabs recorded (ADR 01289): the page's, then each tab it opens, in the order first
    // seen. An event's `tab` is its index here, absent for the first; a closed tab keeps its
    // index. The Recorder window opens in the same session, and is never one of them.
    const pageContext: string | undefined = await runner.getWindowHandle?.().catch(() => undefined);
    const tabs: string[] = pageContext ? [pageContext] : [];
    // Tabs the user opened, not the page: BiDi gives them no `originalOpener`. Their first page
    // is marked `newTab`, so it replays as a `goTo` that opens a tab. A browser that doesn't
    // report `originalOpener` marks none.
    const userOpened = new Set<string>();
    // When the browser closed each tab, from BiDi: a poll finds a closed tab gone only later, and
    // a late time would make a page's own `window.close()` read as the user's. Without BiDi, the
    // poll's time stands in.
    const closedAt = new Map<string, number>();
    if (runner.sessionSubscribe && runner.on)
      await runner
        .sessionSubscribe({ events: ["browsingContext.contextCreated", "browsingContext.contextDestroyed"] })
        .then(() => {
          runner.on("browsingContext.contextCreated", (info: any) => {
            if (info && !info.parent && info.originalOpener === null) userOpened.add(info.context);
          });
          runner.on("browsingContext.contextDestroyed", (info: any) => {
            if (info && !info.parent && !closedAt.has(info.context)) closedAt.set(info.context, Date.now());
          });
        })
        .catch(() => {});
    const stamp = (events: any[], context?: string) => {
      const index = context ? tabs.indexOf(context) : 0;
      if (index > 0) for (const event of events) event.tab = index;
      // A new tab's blank page is no step, so the mark goes on its first real page. Its blank page
      // gets it too: no step opens the tab on replay, so it has no place in later `index` values.
      const user = index > 0 && userOpened.has(context!);
      if (user) for (const e of events) if (e?.type === "navigate" && /^about:/.test(e.url)) e.newTab = true;
      const first = user ? events.find((e) => e?.type === "navigate" && !/^about:/.test(e.url)) : undefined;
      if (first) {
        first.newTab = true;
        userOpened.delete(context!);
      }
      return events;
    };
    const channel = await preloadRecorder(runner, (event, context) => sent.push(...stamp([event], context)), tabs);
    // The session's window: the tab the user last acted in, so locator checks, picks, and
    // runs happen there. Never changed while a step runs, so a run's tab stays its own.
    let current = pageContext;
    let running = false;
    const focus = async (handle: string | undefined) => {
      if (running || !handle || handle === current) return;
      await runner.switchToWindow(handle);
      current = handle;
    };
    // Follow each tab the page opens. ponytail: needs the BiDi channel; without it only the
    // first tab records, since draining another tab would mean switching to it every poll.
    const gone = new Set<string>();
    const followTabs = async () => {
      if (!channel || !pageContext) return;
      const live: string[] = await runner.getWindowHandles();
      // Closing the first tab ends the recording, as it did before tabs were followed.
      if (!live.includes(pageContext)) throw new Error("The first tab closed.");
      const internal = new Set((runner.state?.surfaces?.windows ?? []).filter((w: any) => w.internal).map((w: any) => w.handle));
      for (const handle of live) {
        if (tabs.includes(handle) || internal.has(handle)) continue;
        tabs.push(handle);
        await followTab(runner, handle).catch(() => {});
      }
      // A tab that closed is marked once, after its own events, so later steps count tabs as the runner does.
      for (const [tab, handle] of tabs.entries()) {
        if (live.includes(handle) || gone.has(handle)) continue;
        gone.add(handle);
        sent.push({ type: "close", tab, at: closedAt.get(handle) ?? Date.now() });
      }
      // A closed tab records nothing; the session waits in the first tab.
      if (current && !live.includes(current)) {
        current = undefined;
        await focus(pageContext);
      }
    };
    // Says in the Recorder window when the user starts acting in another tab.
    let acting = 0;
    const announce = async (events: any[]) => {
      const acted = events.filter((e) => ["click", "input", "key"].includes(e?.type));
      if (muted || !editor || !acted.length) return;
      const tab = acted.at(-1).tab ?? 0;
      if (tab === acting) return;
      acting = tab;
      if (!tab) return editor.notice("Recording in the first tab.");
      const title =
        (await runner.getTitle().catch(() => "")) ||
        (await import("../core/utils.js")).redactUrlForOutput(await runner.getUrl().catch(() => ""));
      editor.notice(`Recording in a new tab: ${title}.`);
    };
    // While the Recorder window runs a step, what the step does on the page isn't recorded.
    let muted = false;
    let windowOpened: Promise<unknown> = Promise.resolve();
    // With `--input`, the URL's own page load isn't a step: the test has its own (ADR 01284).
    let skipNavigate = !!(opened && args.url);
    // When each run happened: an event the page stamped (`at`) during a run is the step's own,
    // even if it reaches us after the run's last drain, as a late BiDi message can.
    // `kept`: the run's step is in the test, as Run and add's and run control's are, and Try it's isn't.
    const runs: [number, number, boolean][] = [];
    const runAt = (e: any) => (typeof e?.at === "number" ? runs.find(([from, to]) => e.at >= from && e.at <= to) : undefined);
    // Close bookkeeping, apart from action events a run mutes: a tab a run closed stays closed when
    // the test replays, so its close is kept. The page's own `window.close()` during a run is kept
    // only for a step the test keeps, since replay's same step closes the tab.
    const bookkeeping = (e: any) => e?.type === "close" || (e?.type === "closing" && !!runAt(e)?.[2]);
    const take = (batch: any[]) => {
      if (muted) batch = batch.filter(bookkeeping);
      if (!batch.length) return;
      batch = batch.filter((e) => bookkeeping(e) || !runAt(e));
      // Chrome's blank page, where `--input` with no URL starts, is no step. Another tab's blank
      // page is kept: eventsToSteps tells its opening load from an address-bar visit by it.
      const blank = (e: any) => e?.type === "navigate" && /^about:/.test(e.url);
      batch = batch.filter((e) => !(blank(e) && !e.tab));
      const at = skipNavigate ? batch.findIndex((e) => e?.type === "navigate" && !blank(e)) : -1;
      if (at >= 0) {
        skipNavigate = false;
        batch = [...batch.slice(0, at), ...batch.slice(at + 1)];
      }
      events.push(...batch);
      editor?.addEvents(batch);
    };
    // The page may be gone by now, so locators it can't check keep the capture's choice.
    // Sent events are kept before the drain, so a failed drain can't lose them.
    // Each tab's events are checked in that tab, so the session moves to where the user acts.
    // While a step runs, events wait in `sent`: checking one would switch windows or frames under it.
    // Collecting and running a step take turns: a collection under way can switch windows or
    // frames, so a run waits for it, and a collection waits for a run.
    let turn: Promise<unknown> = Promise.resolve();
    const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
      const mine = turn.then(work, work);
      turn = mine.catch(() => {});
      return mine;
    };
    const collect = () => inTurn(collectNow);
    const collectNow = async () => {
      if (running) return;
      await followTabs();
      const batch = sent.splice(0);
      while (batch.length) {
        if (running) return void sent.unshift(...batch);
        const tab = batch[0].tab ?? 0;
        const end = batch.findIndex((e) => (e.tab ?? 0) !== tab);
        const group = batch.splice(0, end < 0 ? batch.length : end);
        if (!gone.has(tabs[tab])) await focus(tabs[tab]).catch(() => {});
        await announce(group);
        take(await checkLocators(runner, group).catch(() => group));
      }
      if (running) return;
      const drained = stamp(await drainPage(runner), current);
      await announce(drained);
      take(drained);
    };
    // Try it, Run and add (ADR 01283), and run control (ADR 01284): run one step on the page with
    // the runner's own runStep. `reason` is why it failed, for messages that name the step.
    // `tryIt`: Try it's step, which runs without being in the test. `test`: the test's index.
    const openApiFor = stepOpenApi(opened);
    const run = async (step: any, { tryIt = false, test }: { tryIt?: boolean; test?: number } = {}): Promise<{ ok: boolean; message?: string; reason?: string }> => {
      // The window's page asks to run `--input`'s opening steps as it loads, which can be
      // before the runner is back on the page. Run nothing, and read nothing, until it is.
      await windowOpened;
      const [{ validate }, { toEditorErrors }, { getEnvironment }] = await Promise.all([
        import("../common/src/validate.js"),
        import("../common/src/editor/model.js"),
        import("../core/config.js"),
      ]);
      const checked = validate({ schemaKey: "step_v3", object: step, structuredErrors: true });
      if (!checked.valid) {
        const [first] = toEditorErrors(checked.errorObjects || []);
        const why = first ? first.message : "It doesn't match the step schema.";
        return { ok: false, message: `Couldn't run the step: it isn't valid. ${why}`, reason: `It isn't valid. ${why}` };
      }
      return inTurn(() => runNow(checked, getEnvironment, !tryIt, test ?? opened?.test));
    };
    const runNow = async (checked: any, getEnvironment: () => any, inTest: boolean, test?: number | null): Promise<{ ok: boolean; message?: string; reason?: string }> => {
      // What the user did before the run stays recorded.
      await collectNow().catch(() => {});
      muted = true;
      running = true;
      const from = Date.now();
      // Whether the test keeps the step: a step that fails isn't added either.
      let kept = false;
      try {
        const { step, openApiDefinitions, config } = await openApiFor(checked.object, test);
        const result = await runStep!({ config: { ...config, environment: getEnvironment() }, context: { platform: ({ win32: "windows", darwin: "mac" } as any)[process.platform] ?? process.platform }, step, driver: runner, options: { openApiDefinitions } });
        if (result?.status === "PASS" || result?.status === "WARNING") {
          kept = inTest;
          return { ok: true };
        }
        const reason = sentence(result?.description || "It failed");
        return { ok: false, message: `Couldn't run the step. ${reason}`, reason };
      } catch (error: any) {
        const why = sentence(error?.message || "the runner stopped");
        return { ok: false, message: `Couldn't run the step: ${why}`, reason: why.charAt(0).toUpperCase() + why.slice(1) };
      } finally {
        // A user's click during the run is dropped with the step's own.
        runs.push([from, Date.now(), kept]);
        running = false;
        // A step's `surface` may have moved the session to another tab: recording follows it
        // there. Anywhere else, such as the Recorder window, it goes back to the recorded tab.
        const now: string | undefined = await runner.getWindowHandle?.().catch(() => undefined);
        await followTabs().catch(() => {});
        if (now && tabs.includes(now)) current = now;
        else if (now !== current) {
          const back = current;
          current = undefined;
          await focus(back).catch(() => {});
        }
        await collectNow().catch(() => {});
        muted = false;
        // A step that chose its own `surface` leaves the recorded steps' tab unknown.
        if (Object.values(checked.object).some((v: any) => v && typeof v === "object" && "surface" in v)) take([{ type: "surface" }]);
      }
    };
    const LAST_STEPS =
      "Couldn't collect the last steps: the page didn't answer. The saved test may be missing them.";
    // Without a URL, Chrome stays on its blank page: an opened test's own goTo navigates.
    if (args.url) await runner.url(args.url);
    let page: string | undefined;
    if (useEditor) {
      try {
        editor = await deps.startEditor({ output, ...(runStep ? { run } : {}), ...(opened ? { opened } : {}) });
        const opening = openRecorderWindow(runner, editor.url);
        windowOpened = opening.catch(() => {});
        page = await opening;
      } catch {
        await editor?.close();
        editor = null;
        deps.diag(NO_WINDOW);
      }
    }
    if (opened && !editor) {
      // The window would have asked which test; the terminal asks instead.
      if (opened.test === null) opened.test = await deps.selectTest!(testChoices(opened.spec));
      // No one to step through the test, so it runs to the end before recording starts (ADR 01284).
      const steps = opened.spec.tests[opened.test].steps || [];
      for (let i = 0; i < steps.length; i++) {
        const result = await run(steps[i]);
        if (!result.ok) return deps.diag(runFailed(opened, i, result.reason ?? "")), 1;
      }
    }
    if (!args.quiet)
      deps.diag(
        editor
          ? "Recording. Click and type in Chrome, and edit the test in the Recorder window. Save there, or press Enter here, to finish."
          : "Recording. Click and type in Chrome, then press Enter here or close Chrome to stop."
      );
    if (!args.quiet && !channel)
      deps.diag(
        "Couldn't open the event channel to Chrome, so a form that submits to another site may lose its last click."
      );
    let stopped = false;
    let closed = false;
    deps.waitForStop(stopReader.signal).then(() => (stopped = true));
    editor?.saved.then((spec) => {
      editorSpec = spec;
      stopped = true;
    });
    while (!stopped) {
      try {
        await collect();
        if (editor?.takePickRequest()) await runner.execute("window.__ddRecorder && window.__ddRecorder.pick();");
      } catch {
        // A page mid-navigation or showing a dialog can't run scripts; only a
        // closed page window ends the recording.
        if ((closed = await browserClosed(runner, page ?? pageContext))) break;
      }
      await sleep(deps.pollMs ?? 250);
    }
    editor?.stop();
    // Without the channel, a closed page's buffer is gone with it.
    if (closed && !channel) deps.diag(LAST_STEPS);
    if (stopped && !editorSpec) {
      // A page mid-navigation answers shortly; give it a few tries.
      let collected = false;
      for (let attempt = 0; attempt < 5 && !collected; attempt++) {
        try {
          await collect();
          collected = true;
        } catch {
          await sleep(deps.pollMs ?? 250);
        }
      }
      if (!collected)
        deps.diag(LAST_STEPS);
    }
    // Events that arrived during the last collection get the same check. More
    // can arrive while it runs, so repeat until none are left.
    for (let round = 0; round < 5 && sent.length; round++) {
      const late = sent.splice(0);
      take(await checkLocators(runner, late).catch(() => late));
    }
    // A page still sending after that: keep its events, unchecked, and say so.
    if (sent.length) {
      const n = sent.length;
      take(sent.splice(0));
      if (!args.quiet)
        deps.diag(
          `Couldn't check the locators of the last ${n} step${n === 1 ? "" : "s"}: the page kept sending events. Check ${n === 1 ? "it" : "them"} before you run the test.`
        );
    }
  } finally {
    stopReader.abort();
    await editor?.close();
    await cleanup();
  }

  // ponytail: Enter saves the editor's last draft, so steps recorded in the
  // page's last poll (500 ms) before Enter can be missing from it.
  const reviewed = editorSpec || editor?.draft();
  if (opened && !reviewed) return { spec: opened.spec, reviewed: false, fresh: eventsToSteps(events) };
  return { spec: reviewed || buildSpec(events, args.url ?? ""), reviewed: !!editor };
}

async function recordApp(args: RecordArgv & { app: string }, output: string, deps: RecordDeps, opened?: OpenedTest): Promise<Recorded | number> {
  const [{ createInspectSession }, { parsePageSource }, { createEventConverter }] = await Promise.all([
    import("./inspect/session.js"),
    import("./inspect/tree.js"),
    import("./native/convert.js"),
  ]);
  const engine = await deps.createEngine({ headless: false, ...(opened ? { opened } : {}), ...(args.quiet ? { config: { logLevel: "error" } } : {}) });
  const session = createInspectSession({ engine, output });
  const events: RecorderEvent[] = [];
  let capture: NativeCapture | null = null;
  // Run and add's step would otherwise be recorded a second time.
  let busy = 0;
  const inspect = {
    surfaces: () => session.surfaces(),
    handle: async (request: any) => {
      if (request?.op !== "do" && request?.op !== "start") return session.handle(request);
      busy++;
      trace({ pause: request.op });
      capture?.pause();
      try {
        return await session.handle(request);
      } finally {
        if (!--busy) trace({ resume: true }), capture?.resume();
      }
    },
  };
  const stopReader = new AbortController();
  let editor: EditorServer | null = null;
  let closeWindow: (() => Promise<void>) | undefined;
  let editorSpec: any = null;
  try {
    if (args.url) {
      const opened = await session.open(args.url);
      if (!opened.ok) return deps.diag(opened.message), 2;
    }
    const surface: any = { app: args.app };
    if (args.platform) surface.device = { platform: args.platform, ...(args.device ? { name: args.device } : {}) };
    else if (args.device) surface.device = args.device;
    // An opened test has its own startSurface, so the app's isn't added (ADR 01284).
    const started = await session.handle({ op: "start", surface, add: !opened });
    if (!started.ok) return deps.diag(started.message), 2;
    const name: string = started.result.name;
    const target = await engine.appTarget(name).catch((error: Error) => error);
    if (target instanceof Error) return deps.diag(target.message), 2;
    const android = target.platform === "android";
    const ios = target.platform === "ios";
    const windows = !android && !ios && target.platform !== "mac";

    // A capture that reads the page source (Android's does; Windows' helper
    // reports elements itself) gives elements their XPath from its tree.
    // Locators are checked with the runner's find either way.
    let nodes: any[] = [];
    const readTree = async () => {
      const xml = await engine.pageSource(name);
      nodes = parsePageSource(xml, android ? "android" : ios ? "ios" : windows ? "windows" : "mac");
      return xml;
    };
    const many = () => engine.surfaces().length > 1;
    const convert = createEventConverter({
      find: (locator) => engine.find(locator, name),
      tree: () => nodes,
      surface: () => (many() ? { app: name } : undefined),
    });
    // Conversion awaits the driver, so events queue to keep their order.
    let converting = Promise.resolve();
    const take = (event: RecorderEvent) => {
      events.push(event);
      editor?.addEvents([event]);
    };

    if (args.editor !== false && deps.interactive && !args.yes && deps.startEditor && deps.openWindow) {
      try {
        // The window's opening run counts the test's own startSurface for the app as already run (ADR 01284).
        const alreadyOpen = opened
          ? [...new Set((opened.spec.tests || []).flatMap((t: any) => t?.steps || []).filter((s: any) => session.alreadyOpen(s)).map((s: any) => JSON.stringify(s)))]
          : [];
        editor = await deps.startEditor({ output, inspect, recording: true, ...(opened ? { opened: { ...opened, alreadyOpen } } : {}) });
        closeWindow = await deps.openWindow(editor.url);
      } catch {
        await editor?.close();
        editor = null;
        deps.diag(NO_WINDOW);
      }
    }

    let ready = false;
    let failure = "";
    let helperStopped = false;
    let appClosed = false; // macOS: the helper saw the app quit
    const onEvent = (event: HelperEvent) => {
      trace({ helper: event });
      if (event.event === "ready") return void (ready = true);
      if (event.event === "error") {
        // A macOS helper's start failure names its cause in a code (ADR 01282).
        const message = event.code ? macosFailureMessage(event.code, { app: args.app, device: target.device }) : event.message;
        return void (ready ? (helperStopped = true) : (failure ||= message));
      }
      if (event.event === "closed") return void (appClosed = true);
      if (event.event === "elevated")
        return deps.diag(
          `Couldn't record clicks in \`${event.window}\`: it runs as administrator and Doc Detective doesn't. Run the terminal as administrator to record it.`
        );
      converting = converting.then(async () => {
        const converted = await convert(event).catch((error) => (trace({ convertError: String(error?.stack ?? error) }), null));
        trace({ converted });
        if (converted) take(converted);
      });
    };
    try {
      capture = await deps.startCapture(target, {
        onEvent,
        pageSource: readTree,
        onBuild: () => void (args.quiet || deps.diag(BUILDING)),
      });
    } catch (error: any) {
      failure ||= String(error?.message ?? error);
    }
    if (!ready) {
      // A message that names its cause stands as it is. A helper's bare error
      // (Windows, or macOS without a code) is the recorder failing to start.
      const START = "Couldn't start the app recorder";
      deps.diag(
        failure === NO_DESKTOP
          ? `Couldn't record \`${args.app}\`: recording an app needs a display, and none is available.`
          : /^Couldn't (start the app recorder|start recording|record|build|keep)\b/.test(failure)
            ? failure
            : failure
              ? `${START}: ${failure}`
              : android || ios
                ? UNSUPPORTED
                : `${START}.`
      );
      return 2;
    }
    if (opened && !editor) {
      if (opened.test === null) opened.test = await deps.selectTest!(testChoices(opened.spec));
      // As on a page: the test runs to the end first, with the capture paused, as Try it runs a step.
      const steps = opened.spec.tests[opened.test].steps || [];
      const opening = openingSteps(steps);
      for (let i = 0; i < steps.length; i++) {
        // The test's own startSurface for the app `--app` started already happened (ADR 01284).
        if (i < opening && session.alreadyOpen(steps[i])) continue;
        const result = await inspect.handle({ op: "do", step: steps[i], add: false, test: opened.test });
        if (!result.ok) return deps.diag(runFailed(opened, i, String(result.message).replace(/^Couldn't run the step[.:] /, ""))), 1;
      }
    }
    if (!args.quiet)
      deps.diag(
        editor
          ? "Recording. Use the app, and edit the test in the Recorder window. Save there, or press Enter here, to finish."
          : "Recording. Use the app, then press Enter here or close the app to stop."
      );

    let stopped = false;
    deps.waitForStop(stopReader.signal).then(() => (stopped = true));
    editor?.saved.then((spec) => {
      editorSpec = spec;
      stopped = true;
    });
    // With a URL too, Chrome's page records as it does without `--app`. Its
    // first page load is the session's own goTo. Its locators are re-checked
    // with Chrome's own driver, as `checkLocators` needs the runner's find.
    let firstPage = true;
    const takePage = async () => {
      for (const event of await drainPage(engine.driver("chrome"))) {
        if (event.type === "navigate" && firstPage) {
          firstPage = false;
          continue;
        }
        if ("locator" in event && event.locator && many()) event.locator = { ...event.locator, surface: "chrome" };
        take(event);
      }
    };
    let handles = JSON.stringify(target.handles ?? []);
    trace({ target });
    let checked = Date.now();
    let unreadable = 0; // window checks failed in a row
    let windowsLost = false;
    while (!stopped && !helperStopped && !appClosed) {
      if (args.url && !busy) await takePage().catch((error) => trace({ drainError: String(error?.stack ?? error) }));
      if (windows && !busy && Date.now() - checked >= (deps.windowsPollMs ?? 2000)) {
        checked = Date.now();
        // A failed check is retried at the next poll; only an app with no windows has closed.
        const now = await engine.appTarget(name).then((t) => t.handles ?? [], () => null);
        unreadable = now ? 0 : unreadable + 1;
        if (unreadable >= 5) {
          windowsLost = true;
          break;
        }
        if (now && !now.length) break; // The app closed.
        if (now && JSON.stringify(now) !== handles) {
          handles = JSON.stringify(now);
          trace({ setWindows: now });
          capture?.setWindows?.(now);
        }
      }
      await sleep(deps.pollMs ?? 250);
    }
    trace({ stopped, helperStopped, windowsLost });
    if (windowsLost) deps.diag(`Couldn't keep recording \`${args.app}\`: its windows couldn't be read. The steps so far are kept.`);
    if (helperStopped) deps.diag(`Couldn't keep recording \`${args.app}\`: the recorder stopped. The steps so far are kept.`);
    editor?.stop();
    await capture?.stop();
    capture = null;
    await converting;
    trace({ events });

    // An opened spec stays as written: no description or runOn added (ADR 01284).
    if (opened) {
      const reviewed = editorSpec || editor?.draft();
      return reviewed ? { spec: reviewed, reviewed: true } : { spec: opened.spec, reviewed: false, fresh: eventsToSteps(events) };
    }
    // Steps added with run and add reach the session only through the
    // Recorder window, whose draft keeps every step in order. Without that
    // draft, the session holds only its setup (goTo, startSurface), which ran
    // before recording, so it goes first.
    const kept = await session.handle({ op: "steps" });
    const spec = editorSpec ||
      editor?.draft() || { tests: [{ steps: [...(kept.ok ? kept.result.tests[0].steps : []), ...eventsToSteps(events)] }] };
    const test = spec.tests[0];
    spec.tests[0] = {
      description: `Recorded from \`${name}\``,
      ...(android ? { runOn: [{ platforms: "android" }] } : ios ? { runOn: [{ platforms: "ios" }] } : {}),
      ...test,
    };
    return { spec, reviewed: !!editor };
  } finally {
    stopReader.abort();
    await capture?.stop();
    await editor?.close();
    await closeWindow?.();
    await session.handle({ op: "close" });
  }
}

// How many of `after`'s steps `before` doesn't have, matched as JSON.
// ponytail: an edited step counts as new; tag steps in the editor if that matters.
function countNew(before: any, after: any): number {
  const all = (spec: any) => (spec.tests || []).flatMap((t: any) => t.steps || []).map((s: any) => JSON.stringify(s));
  const old = all(before);
  return all(after).filter((s: string) => {
    const i = old.indexOf(s);
    if (i >= 0) old.splice(i, 1);
    return i < 0;
  }).length;
}

export async function runRecording(args: RecordArgv, deps: RecordDeps = defaultDeps()): Promise<number> {
  // `--input` and `--test` (ADR 01284): the spec is read and the test checked before anything starts.
  if (args.test !== undefined && !args.input) {
    deps.diag("Couldn't start recording: `--test` needs `--input`.");
    return 2;
  }
  let opened: OpenedTest | undefined;
  let output = args.output ?? DEFAULT_OUTPUT;
  if (args.input) {
    try {
      const file = await readSpecFile(args.input);
      if (!args.quiet) for (const warning of file.warnings ?? []) deps.diag(`Warning: ${warning}`);
      if (file.arazzo) saveArazzoTo(file, output);
      else output = args.output ?? file.path;
      opened = { ...file, test: chooseTest(file.spec, file.path, args.test) };
    } catch (error: any) {
      deps.diag(error.message);
      return error.exitCode ?? 1;
    }
  }
  if (!args.url && !args.app && !args.stdio && !opened) {
    deps.diag("Couldn't start recording: give a URL or `--app`, or use `--stdio`.");
    return 2;
  }
  if (!args.app && (args.device !== undefined || args.platform !== undefined)) {
    deps.diag("Couldn't start recording: `--device` and `--platform` need `--app`.");
    return 2;
  }
  if (args.stdio) {
    const flag = args.yes ? "--yes" : args.replay ? "--replay" : args.editor === false ? "--no-editor" : "";
    if (flag) {
      deps.diag(`Couldn't start recording: \`--stdio\` can't be used with \`${flag}\`.`);
      return 2;
    }
    return deps.runStdio({ ...args, output, ...(opened ? { opened } : {}) });
  }
  const host = deps.hostPlatform ?? process.platform;
  if (args.app && ((args.platform === "ios" && host !== "darwin") || (!args.platform && host !== "win32" && host !== "darwin"))) {
    deps.diag(UNSUPPORTED);
    return 2;
  }
  output = path.resolve(output);
  const exists = () => {
    deps.diag(`Couldn't save the recording: \`${output}\` already exists. Choose another file with \`--output\`.`);
    return 2;
  };
  if (fs.existsSync(output) && !savesOver(opened, output)) return exists();
  // Several tests and no `--test`: the window asks, else the terminal, else it's a usage error.
  const windowAsks = args.editor !== false && deps.interactive && !args.yes && !!deps.startEditor;
  if (opened && opened.test === null && !windowAsks) {
    if (!deps.interactive || !deps.selectTest) {
      deps.diag(severalTests(opened.spec, opened.path));
      return 2;
    }
    opened.test = await deps.selectTest(testChoices(opened.spec));
  }

  const recorded = args.app
    ? await recordApp(args as RecordArgv & { app: string }, output, deps, opened)
    : await recordPage(args, output, deps, opened);
  if (typeof recorded === "number") return recorded;
  const { spec, reviewed } = recorded;

  let added: number;
  if (recorded.fresh) {
    // `--input` in the terminal: the checklist lists only the new steps, and the file's steps stay.
    let fresh = recorded.fresh;
    if (deps.interactive && !args.yes && deps.select && fresh.length) fresh = await deps.select(fresh);
    spec.tests[opened!.test as number].steps = [...(spec.tests[opened!.test as number].steps || []), ...fresh];
    added = fresh.length;
  } else if (opened) {
    added = countNew(opened.spec, spec);
  } else {
    let steps: any[] = spec.tests.flatMap((t: any) => t.steps || []);
    if (!reviewed && deps.interactive && !args.yes && deps.select && steps.length) {
      steps = await deps.select(steps);
      // The checklist covers every test's steps, so keep each test's own kept steps.
      const kept = new Set(steps);
      for (const test of spec.tests) test.steps = (test.steps || []).filter((s: any) => kept.has(s));
    }
    added = steps.length;
  }
  const steps = spec.tests.flatMap((t: any) => t.steps || []).length;
  if (!steps) {
    deps.diag("Couldn't save the recording: no steps were recorded.");
    return 1;
  }
  try {
    // A file that appeared while recording is never overwritten; the opened file is the one to overwrite.
    await writeSpecFile(output, spec, { overwrite: savesOver(opened, output) });
  } catch (error: any) {
    if (error.code === "EEXIST") return exists();
    throw error;
  }
  const variables = passwordVariables(spec);
  const run = `Run them with \`npx doc-detective run ${output}\`.`;
  deps.log(
    args.json
      ? JSON.stringify({ output, steps, added, variables })
      : `Saved ${steps} step${steps === 1 ? "" : "s"} to \`${output}\`${opened ? `, ${added} of them new` : ""}. ${run}`
  );
  // Even with --quiet: the test can't pass until these are set.
  const notice = variablesNotice(variables);
  if (notice) deps.diag(notice);
  if (args.replay && deps.replay) return deps.replay(output, { json: Boolean(args.json) });
  return 0;
}
