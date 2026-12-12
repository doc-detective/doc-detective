// Records a user's taps and typing in an app on an iOS simulator (ADR 01282). The macOS helper
// reports clicks on the target Simulator window with the device screen's frame; this maps them to
// device points and hit-tests the XCUITest page source, as Android does (ADR 01272). Typing is the
// tapped field's value once it stops changing. Secure fields are never read, only their length.
import { execFile } from "node:child_process";
import { parsePageSource, hitTest, flatten, type InspectNode } from "../inspect/tree.js";
import type { HelperEvent, MacosHelperEvent, NativeElement } from "./events.js";

export type { HelperEvent, NativeElement };

export type Rect = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };

/**
 * A global display point on the Simulator window to device points: subtract
 * the device screen's origin, then scale by device size over frame size.
 * Null when the point is outside the screen (the toolbar, a bezel).
 */
export function toDevicePoint(point: { x: number; y: number }, screen: Rect, deviceSize: Size): { x: number; y: number } | null {
  if (!(screen.width > 0 && screen.height > 0)) return null;
  const dx = point.x - screen.x;
  const dy = point.y - screen.y;
  if (dx < 0 || dy < 0 || dx >= screen.width || dy >= screen.height) return null;
  return { x: Math.round((dx * deviceSize.width) / screen.width), y: Math.round((dy * deviceSize.height) / screen.height) };
}

/** The device's size in points: the page source's root `XCUIElementTypeApplication` frame. */
export function deviceSizeOf(xml: string): Size | null {
  let nodes: InspectNode[];
  try {
    nodes = parsePageSource(xml, "ios");
  } catch {
    return null;
  }
  const app = nodes.find((n) => n.role === "XCUIElementTypeApplication");
  const b = app?.bounds;
  return b && b.width > 0 && b.height > 0 ? { width: b.width, height: b.height } : null;
}

/* c8 ignore start - real xcrun; the unit suite injects it. */
const defaultSimctl = (args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile("xcrun", ["simctl", ...args], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  );
/* c8 ignore stop */

/** True when `udid` is a booted simulator in `xcrun simctl list devices booted -j`. */
export async function isSimulator(udid: string, simctl: (args: string[]) => Promise<string> = defaultSimctl): Promise<boolean> {
  try {
    const listed = JSON.parse(await simctl(["list", "devices", "booted", "-j"]));
    return Object.values<any>(listed?.devices || {}).some(
      (devices) => Array.isArray(devices) && devices.some((d) => d && d.udid === udid)
    );
  } catch {
    return false;
  }
}

interface Tree {
  nodes: InspectNode[];
  // Raw attributes per node, by ref: parsePageSource drops `placeholderValue`.
  attrs: Map<string, Record<string, string>>;
  // Nodes on the on-screen keyboard.
  keyboard: Set<InspectNode>;
  // How many actions were reported when this source was requested.
  seq: number;
}

function readTree(xml: string, seq: number): Tree {
  const nodes = parsePageSource(xml, "ios");
  // Start tags in document order are the refs' depth-first order; the first is `AppiumAUT`.
  const tags = [...xml.matchAll(/<([A-Za-z_][\w.$-]*)((?:\s+[\w:.-]+="[^"]*")*)\s*\/?>/g)];
  const attrsOf = (s: string) => Object.fromEntries([...s.matchAll(/([\w:.-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const attrs = new Map<string, Record<string, string>>();
  flatten(nodes).forEach((n, i) => attrs.set(n.ref, tags[i + 1] ? attrsOf(tags[i + 1][2]) : {}));
  const keyboard = new Set<InspectNode>();
  for (const n of flatten(nodes)) if (n.role === "XCUIElementTypeKeyboard") flatten([n]).forEach((k) => keyboard.add(k));
  return { nodes, attrs, keyboard, seq };
}

const FIELDS = new Set([
  "XCUIElementTypeTextField",
  "XCUIElementTypeTextView",
  "XCUIElementTypeSearchField",
  "XCUIElementTypeSecureTextField",
]);
const isSecure = (n: InspectNode) => n.role === "XCUIElementTypeSecureTextField";
const isKeyboard = (tree: Tree, n: InspectNode) => n.role === "XCUIElementTypeKey" || tree.keyboard.has(n);

// A secure field's text never leaves this module.
const elementOf = (n: InspectNode): NativeElement => ({
  role: n.role,
  name: n.name,
  text: isSecure(n) ? null : n.text,
  id: n.id,
  bounds: n.bounds,
});

const fieldKey = (n: InspectNode) => n.id || n.name || `${n.role}@${n.bounds?.x},${n.bounds?.y}`;

// What typing compares: a secure field's length only, and nothing for a placeholder.
function fieldValue(tree: Tree, n: InspectNode): string {
  const a = tree.attrs.get(n.ref) || {};
  const placeholder = a.placeholderValue !== undefined && a.value === a.placeholderValue;
  const text = placeholder ? "" : n.text || "";
  return isSecure(n) ? String([...text].length) : text;
}

/** The macOS helper wrapper, started on the target Simulator window. */
export type StartHelper = (
  target: { simulator: string; deviceSize: Size },
  onRaw: (event: MacosHelperEvent) => void
) => { ready: Promise<void>; pause(): void; resume(): void; stop(): Promise<void> };

export interface IosCaptureOptions {
  /** The simulator's udid, checked against `xcrun simctl list devices booted`. */
  udid: string;
  /** The device's name: the Simulator window's title starts with it, and messages use it. */
  device?: string;
  /** The live XCUITest session's page source. */
  pageSource: () => Promise<string>;
  onEvent: (event: HelperEvent) => void;
  startHelper: StartHelper;
  /** Runs `xcrun simctl` with these arguments and resolves with its stdout. */
  simctl?: (args: string[]) => Promise<string>;
  now?: () => number;
  /** How often the page source refreshes while idle. */
  pollMs?: number;
  /** How long a field's value must hold still to count as typed. */
  typingPauseMs?: number;
}

export interface IosCapture {
  pause(): void;
  resume(): void;
  /** Stops the helper, reports typing still pending, and resolves when done. */
  stop(): Promise<void>;
  /** Resolves when capture ends: stopped, or after an `error` or `closed` event. */
  done: Promise<void>;
}

/**
 * Starts capturing on a simulator. Events go to `onEvent`: the helper's
 * `ready`, then `click`, `input`, and `key`. A failure is an `error` event,
 * after which capture has ended. Resolves after `ready` or that `error`.
 * Throws, before the page source or the helper is touched, when the udid
 * isn't a booted simulator's.
 */
export async function startIosCapture(options: IosCaptureOptions): Promise<IosCapture> {
  const { udid, pageSource, onEvent, startHelper, simctl, now = Date.now } = options;
  const pollMs = options.pollMs ?? 1000;
  const typingPauseMs = options.typingPauseMs ?? 700;
  const label = options.device || udid;
  if (!(await isSimulator(udid, simctl))) throw new Error(`Couldn't record on \`${label}\`: recording works on iOS simulators only.`);

  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  const ended = { pause() {}, resume() {}, stop: async () => {}, done };
  let stopped = false;
  let paused = false;
  let timer: NodeJS.Timeout | undefined;
  let helper: ReturnType<StartHelper> | undefined;
  const end = (event?: HelperEvent) => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    if (event) onEvent(event);
    helper?.stop().catch(() => {});
    finish();
  };

  const sizeError = `Couldn't record on \`${label}\`: Doc Detective couldn't read the simulator's screen size.`;
  let tree: Tree | null = null;
  let deviceSize: Size | null = null;
  try {
    const xml = await pageSource();
    deviceSize = deviceSizeOf(xml);
    tree = readTree(xml, 0);
  } catch {
    // Reported below.
  }
  if (!deviceSize) {
    end({ event: "error", message: sizeError });
    return ended;
  }

  // --- The page source, refreshed after every event and while idle. ---
  let actions = 0;
  let inFlight: Promise<void> | null = null;
  let again = false;
  const refresh = (): Promise<void> => {
    if (paused || stopped) return Promise.resolve();
    if (inFlight) {
      again = true;
      return inFlight;
    }
    const seq = actions;
    inFlight = pageSource()
      .then((xml) => {
        if (paused || stopped) return;
        tree = readTree(xml, seq);
        checkTyping();
      })
      .catch(() => {})
      .finally(() => {
        inFlight = null;
        if (again && !stopped) {
          again = false;
          refresh();
        }
      });
    return inFlight;
  };
  const poll = () => {
    if (stopped || paused) return;
    refresh().finally(() => {
      if (!stopped && !paused) timer = setTimeout(poll, pollMs);
    });
  };

  // --- Typing: the watched field's value once it holds still. ---
  // The field the user last tapped, until a tap elsewhere.
  let watched: { key: string; node: InspectNode } | null = null;
  // Values seen per field before the user changed them; a secure field's is its length.
  const baseline = new Map<string, string>();
  let pending: { key: string; value: string; since: number; node: InspectNode } | null = null;
  const flush = () => {
    if (!pending) return;
    const { key, value, node } = pending;
    pending = null;
    const prior = baseline.get(key) ?? "";
    baseline.set(key, value);
    if (isSecure(node)) onEvent({ event: "input", password: true, before: Number(prior) || 0, element: elementOf(node) });
    else onEvent({ event: "input", value, before: prior.length, element: { ...elementOf(node), text: value } });
  };
  function checkTyping() {
    if (paused || stopped || !watched || !tree) return;
    const t = tree;
    const key = watched.key;
    const node = flatten(t.nodes).find((n) => FIELDS.has(n.role || "") && fieldKey(n) === key);
    if (!node) return flush();
    watched.node = node;
    const value = fieldValue(t, node);
    // After a resume, the driver may have typed: the field's value now is its starting value.
    if (!baseline.has(key)) baseline.set(key, value);
    if (value === baseline.get(key)) {
      pending = null;
      return;
    }
    if (pending && pending.value === value) {
      if (now() - pending.since >= typingPauseMs) flush();
      return;
    }
    pending = { key, value, since: now(), node };
  }

  // --- Raw events from the helper. ---
  const emitAction = (event: HelperEvent) => {
    actions++;
    onEvent(event);
    refresh();
  };
  const onClick = (raw: Extract<MacosHelperEvent, { event: "simulator-click" }>) => {
    const t = tree;
    const point = toDevicePoint(raw, raw.screen, deviceSize!);
    if (!t || !point) return refresh();
    const node = hitTest(t.nodes, point.x, point.y);
    if (!node || isKeyboard(t, node)) return refresh();
    flush();
    if (FIELDS.has(node.role || "")) {
      const key = fieldKey(node);
      watched = { key, node };
      // The field's value as it was at the tap: typing that lands before the
      // next page source would otherwise count as its starting value.
      if (!baseline.has(key)) baseline.set(key, fieldValue(t, node));
    } else watched = null;
    const event: Extract<HelperEvent, { event: "click" }> = { event: "click", ...point, element: elementOf(node) };
    if (t.seq < actions) event.stale = true;
    emitAction(event);
  };
  const onRaw = (raw: MacosHelperEvent) => {
    if (stopped) return;
    try {
      switch (raw.event) {
        case "simulator-click":
          if (!paused) onClick(raw);
          return;
        case "key":
          if (paused) return;
          flush();
          return emitAction({ event: "key", key: raw.key, element: watched ? elementOf(watched.node) : null });
        case "ready":
          return onEvent(raw);
        case "error":
          return end(raw);
        case "closed":
          if (!paused) flush();
          return end(raw);
      }
    } catch {
      // An event that can't be handled is dropped; it must never end the recording.
    }
  };

  helper = startHelper({ simulator: options.device || udid, deviceSize }, onRaw);
  const ready = helper.ready.catch((error: any) =>
    end({ event: "error", message: /^Couldn't /.test(error?.message || "") ? error.message : "Couldn't start the app recorder." })
  );
  await Promise.race([ready, done]);
  if (stopped) return ended;
  timer = setTimeout(poll, pollMs);

  return {
    pause() {
      if (stopped) return;
      paused = true;
      pending = null;
      clearTimeout(timer);
      helper!.pause();
    },
    resume() {
      if (stopped || !paused) return;
      // The driver may have typed while paused: take the fields as they are now.
      baseline.clear();
      paused = false;
      helper!.resume();
      poll();
    },
    async stop() {
      if (stopped) return done;
      clearTimeout(timer);
      if (inFlight) await inFlight;
      if (!paused) flush();
      stopped = true;
      await helper!.stop().catch(() => {});
      finish();
      return done;
    },
    done,
  };
}
