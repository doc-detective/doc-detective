// Records a user's taps, swipes, and typing on an Android emulator (ADR 01272, 01277). No
// helper process: taps come from `getevent` on the emulator's touchscreen and
// are hit-tested against the UiAutomator2 page source, drags become swipes; typing is the focused
// field's text once it stops changing. Password fields are never read.
import { execFile, spawn as spawnProcess } from "node:child_process";
import readline from "node:readline";
import { parsePageSource, hitTest, flatten, type InspectNode } from "../inspect/tree.js";
import { detectAndroidSdk } from "../../runtime/androidSdk.js";
import type { HelperEvent, NativeElement } from "./events.js";

export type { HelperEvent, NativeElement };

interface Axis {
  min: number;
  max: number;
}
export interface InputDevice {
  path: string;
  name: string;
  x?: Axis;
  y?: Axis;
}
type Rect = { x: number; y: number; width: number; height: number };

/** Devices from `getevent -lp`, with the multi-touch axis ranges where present. */
export function parseInputDevices(text: string): InputDevice[] {
  const devices: InputDevice[] = [];
  for (const line of text.split(/\r?\n/)) {
    const add = line.match(/^add device \d+: (\S+)/);
    if (add) devices.push({ path: add[1], name: "" });
    const device = devices.at(-1);
    if (!device) continue;
    const name = line.match(/^\s+name:\s+"(.*)"/);
    if (name) device.name = name[1];
    const axis = line.match(/ABS_MT_POSITION_([XY])\s*: value -?\d+, min (-?\d+), max (-?\d+)/);
    if (axis) device[axis[1].toLowerCase() as "x" | "y"] = { min: +axis[2], max: +axis[3] };
  }
  return devices;
}

/** `wm size`: the override size when set, else the physical size. */
export function parseWmSize(text: string): { width: number; height: number } | null {
  const m = text.match(/Override size: (\d+)x(\d+)/) || text.match(/Physical size: (\d+)x(\d+)/);
  return m ? { width: +m[1], height: +m[2] } : null;
}

/**
 * Touchscreen units to screen pixels. `size` is the natural (rotation 0)
 * size; `rotation` is the page source's 0–3, Android's Surface.ROTATION_*.
 */
export function toScreen(
  raw: { x: number; y: number },
  axes: { x: Axis; y: Axis },
  size: { width: number; height: number },
  rotation: number
): { x: number; y: number } {
  const nx = ((raw.x - axes.x.min) * size.width) / (axes.x.max - axes.x.min + 1);
  const ny = ((raw.y - axes.y.min) * size.height) / (axes.y.max - axes.y.min + 1);
  return rotate({ x: nx, y: ny }, size, rotation);
}

/** Natural-orientation pixels to the page source's, rounded. */
function rotate({ x: nx, y: ny }: { x: number; y: number }, size: { width: number; height: number }, rotation: number) {
  const [x, y] =
    rotation === 1 ? [ny, size.width - nx] : rotation === 2 ? [size.width - nx, size.height - ny] : rotation === 3 ? [size.height - ny, nx] : [nx, ny];
  return { x: Math.round(x), y: Math.round(y) };
}

/** The on-screen keyboard's touchable rectangles, from `dumpsys window InputMethod`; none when hidden. */
export function parseImeRegion(text: string): Rect[] {
  if (!/isVisible=true/.test(text)) return [];
  const region = text.match(/touchable region=SkRegion\(((?:\(-?\d+,-?\d+,-?\d+,-?\d+\))*)\)/);
  if (!region) return [];
  return [...region[1].matchAll(/\((-?\d+),(-?\d+),(-?\d+),(-?\d+)\)/g)].map((m) => ({
    x: +m[1],
    y: +m[2],
    width: +m[3] - +m[1],
    height: +m[4] - +m[2],
  }));
}

/**
 * The touch-down at `eventTime` (getevent's timestamp, in ns) from
 * `dumpsys input`'s RecentQueue, in natural-orientation pixels.
 */
export function parseRecentDown(text: string, eventTime: string): { x: number; y: number } | null {
  const line = text.split(/\r?\n/).find((l) => l.includes(`eventTime=${eventTime},`) && l.includes("action=DOWN,"));
  const m = line?.match(/pointers=\[0: \((-?[\d.]+), (-?[\d.]+)\)/);
  return m ? { x: +m[1], y: +m[2] } : null;
}

const inside = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;

interface Tree {
  nodes: InspectNode[];
  // Raw attributes per node, by ref: parsePageSource drops `focused`, `password`, and `showing-hint`.
  attrs: Map<string, Record<string, string>>;
  rotation: number;
  // How many actions were reported when this source was requested.
  seq: number;
}

function readTree(xml: string, seq: number): Tree {
  const nodes = parsePageSource(xml, "android");
  // Start tags in document order are the refs' depth-first order; the first is `hierarchy`.
  // This relies on `flatten` walking depth-first in document order, as `parsePageSource` builds refs.
  const tags = [...xml.matchAll(/<([A-Za-z_][\w.$-]*)((?:\s+[\w:.-]+="[^"]*")*)\s*\/?>/g)];
  const attrsOf = (s: string) => Object.fromEntries([...s.matchAll(/([\w:.-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const root = tags.length ? attrsOf(tags[0][2]) : {};
  const attrs = new Map<string, Record<string, string>>();
  flatten(nodes).forEach((n, i) => attrs.set(n.ref, tags[i + 1] ? attrsOf(tags[i + 1][2]) : {}));
  return { nodes, attrs, rotation: Number(root.rotation) || 0, seq };
}

const elementOf = (n: InspectNode): NativeElement => ({ role: n.role, name: n.name, text: n.text, id: n.id, bounds: n.bounds });

// A node as a text field. Anything with an input type takes text.
function fieldOf(tree: Tree, n: InspectNode) {
  const a = tree.attrs.get(n.ref) || {};
  const editable = /EditText/.test(n.role || "") || (a["input-type"] !== undefined && a["input-type"] !== "0");
  return { node: n, editable, password: a.password === "true", hint: a["showing-hint"] === "true" };
}

// The focused text field, if any.
function focusedField(tree: Tree | null) {
  if (!tree) return null;
  const n = flatten(tree.nodes).find((n) => tree.attrs.get(n.ref)?.focused === "true");
  return n ? fieldOf(tree, n) : null;
}

// What typing compares: a password field's length only, and nothing for a hint.
const fieldValue = (f: ReturnType<typeof fieldOf>) =>
  f.password ? String((f.node.text || "").length) : f.hint ? "" : f.node.text || "";

const KEYS: Record<string, "Enter" | "Tab" | "Escape"> = { KEY_ENTER: "Enter", KEY_KPENTER: "Enter", KEY_TAB: "Tab", KEY_ESC: "Escape" };
// Further than this between touch-down and touch-up is a swipe, not a tap.
const TAP_SLOP_PX = 24;

export interface AndroidCaptureOptions {
  /** The emulator's adb serial, `emulator-NNNN`. Nothing else is touched. */
  serial: string;
  /** The device's name for messages; the serial when absent. */
  device?: string;
  /** The live UiAutomator2 session's page source. */
  pageSource: () => Promise<string>;
  onEvent: (event: HelperEvent) => void;
  /** Runs adb with these arguments and resolves with its stdout. */
  adb?: (args: string[]) => Promise<string>;
  /** Starts a long-running adb with these arguments. */
  spawn?: (args: string[]) => { stdout: NodeJS.ReadableStream; kill(): void; on(event: "exit", cb: (code: number | null) => void): any };
  now?: () => number;
  /** How often the page source refreshes while idle. */
  pollMs?: number;
  /** How long a field's text must hold still to count as typed. */
  typingPauseMs?: number;
}

export interface AndroidCapture {
  pause(): void;
  resume(): void;
  /** Stops streaming, reports typing still pending, and resolves when done. */
  stop(): Promise<void>;
  /** Resolves when capture ends: stopped, or after an `error` event. */
  done: Promise<void>;
}

/* c8 ignore start - real adb; the unit suite injects both. */
function defaultAdbPath(): string {
  return detectAndroidSdk()?.adb ?? "adb";
}
const defaultAdb = (args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile(defaultAdbPath(), args, { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  );
const defaultSpawn = (args: string[]) => spawnProcess(defaultAdbPath(), args, { stdio: ["ignore", "pipe", "ignore"] }) as any;
/* c8 ignore stop */

/**
 * Starts capturing on an emulator. Events go to `onEvent`: `ready` once
 * getevent has opened the touchscreen, then `click`, `swipe`, `input`, and `key`. A
 * failure is an `error` event, after which capture has ended. Resolves after
 * `ready` or that `error`. Throws, before any adb call, when the serial isn't
 * an emulator's.
 */
export async function startAndroidCapture(options: AndroidCaptureOptions): Promise<AndroidCapture> {
  const { serial, pageSource, onEvent, adb = defaultAdb, spawn = defaultSpawn, now = Date.now } = options;
  const pollMs = options.pollMs ?? 1000;
  const typingPauseMs = options.typingPauseMs ?? 700;
  if (!/^emulator-\d+$/.test(serial))
    throw new Error("Couldn't start recording: recording an app works on Windows, macOS, Android emulators, and iOS simulators.");
  const shell = (...command: string[]) => adb(["-s", serial, "shell", ...command]);
  const touchError = `Couldn't record on \`${options.device || serial}\`: Doc Detective couldn't read the emulator's touchscreen.`;

  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  let stopped = false;
  let paused = false;
  let timer: NodeJS.Timeout | undefined;
  let child: ReturnType<typeof spawn> | undefined;
  const fail = (message: string) => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    child?.kill();
    onEvent({ event: "error", message });
    finish();
  };

  const [lp, wm] = await Promise.all([shell("getevent", "-lp").catch(() => ""), shell("wm", "size").catch(() => "")]);
  // The main display's multi-touch device, `virtio_input_multi_touch_1`, else
  // the first. API 34 lists the extra displays' touchscreens before it.
  const touchscreens = parseInputDevices(lp).filter((d) => d.x && d.y);
  const touchscreen = touchscreens.find((d) => d.name === "virtio_input_multi_touch_1") ?? touchscreens[0];
  const size = parseWmSize(wm);
  // The path goes into the emulator's shell command, so it must be a plain device path.
  if (!touchscreen || !size || !/^\/dev\/input\/[\w.-]+$/.test(touchscreen.path)) {
    fail(touchError);
    return { pause() {}, resume() {}, stop: async () => {}, done };
  }
  const axes = { x: touchscreen.x!, y: touchscreen.y! };

  // --- The page source, refreshed after every event and while idle. ---
  let tree: Tree | null = null;
  let actions = 0;
  let inFlight: Promise<void> | null = null;
  let again = false;
  const refresh = (): Promise<void> => {
    if (inFlight) {
      again = true;
      return inFlight;
    }
    const seq = actions;
    inFlight = pageSource()
      .then((xml) => {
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
    if (stopped) return;
    refresh().finally(() => {
      if (!stopped) timer = setTimeout(poll, pollMs);
    });
  };

  // --- Typing: the focused field's text once it holds still. ---
  // Values seen per field before the user changed them. A password field's
  // "value" is only its length, so its text never leaves this function.
  const baseline = new Map<string, string>();
  let pending: { key: string; value: string; since: number; node: InspectNode; password: boolean } | null = null;
  const fieldKey = (n: InspectNode) => n.id || n.name || `${n.role}@${n.bounds?.x},${n.bounds?.y}`;
  const flush = () => {
    if (!pending) return;
    const { key, value, node, password } = pending;
    pending = null;
    // The field's length before this edit: a password's baseline is already a length.
    const prior = baseline.get(key) ?? "";
    const before = password ? Number(prior) || 0 : prior.length;
    baseline.set(key, value);
    if (password) onEvent({ event: "input", password: true, before, element: { ...elementOf(node), text: null } });
    else onEvent({ event: "input", value, before, element: { ...elementOf(node), text: value } });
  };
  // When the last tap landed, and the last tap on the on-screen keyboard.
  let tappedAt = 0;
  let keyedAt = 0;
  function checkTyping() {
    if (paused || stopped) return;
    const field = focusedField(tree);
    if (!field?.editable) return flush();
    const key = fieldKey(field.node);
    if (pending && pending.key !== key) flush();
    // A password field's text is never kept, only its length, as the change signal. This relies
    // on the page source showing one mask character per typed character (verified on the API 34
    // and 36 emulators). A device that reports an empty text for every password never changes
    // that length, so typing there records no input event.
    const value = fieldValue(field);
    // A field first seen here that a tap moved focus to (Chrome's search box opens the URL bar)
    // starts empty when the keyboard was tapped since that tap: its text is typing that landed
    // before this page source came back. Otherwise its text now is its starting text, as for a
    // field that opens prefilled (ADR 01277).
    if (!baseline.has(key)) baseline.set(key, keyedAt > tappedAt ? (field.password ? "0" : "") : value);
    if (value === baseline.get(key)) {
      pending = null;
      return;
    }
    if (pending && pending.value === value) {
      if (now() - pending.since >= typingPauseMs) flush();
      return;
    }
    pending = { key, value, since: now(), node: field.node, password: field.password };
  }

  // --- Touches and keys from getevent. ---

  const emitAction = (event: HelperEvent) => {
    actions++;
    onEvent(event);
    refresh();
  };
  let active = false;
  // The kernel doesn't repeat an unchanged axis, and `getevent -lp` doesn't
  // know the last touch: a position is unknown until the stream reports it.
  // A tap where the last touch before recording ended (a mouse click on an
  // emulator, repeated) has none: Android's input queue has it, by timestamp.
  let raw = { x: NaN, y: NaN };
  let time = "";
  type Down = { raw: { x: number; y: number }; time: string; tree: Tree | null; ime: Promise<Rect[]>; moved: boolean };
  let down: Down | null = null;
  // A drag is a swipe the way the swipe step reads one: the finger's
  // direction, and its travel as a fraction of the screen along that axis.
  const onSwipe = async (d: Down, end: { x: number; y: number }) => {
    // A drag from an unreported start has no direction to replay.
    if (Number.isNaN(d.raw.x + d.raw.y)) return refresh();
    const rotation = d.tree?.rotation ?? 0;
    const a = toScreen(d.raw, axes, size, rotation);
    const b = toScreen(end, axes, size, rotation);
    if ((await d.ime).some((r) => inside(r, a.x, a.y)) || paused || stopped) return refresh();
    const [w, h] = rotation % 2 ? [size.height, size.width] : [size.width, size.height];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const vertical = Math.abs(dy) >= Math.abs(dx);
    const direction = vertical ? (dy < 0 ? "up" : "down") : dx < 0 ? "left" : "right" as const;
    const distance = Math.min(1, Math.max(0.01, Math.round((vertical ? Math.abs(dy) / h : Math.abs(dx) / w) * 100) / 100));
    flush();
    emitAction({ event: "swipe", direction, distance });
  };
  const onTouchUp = async (d: Down, end: { x: number; y: number }) => {
    if (paused) return refresh();
    if (d.moved) return onSwipe(d, end);
    const t = d.tree;
    if (!t) return refresh();
    let point: { x: number; y: number } | null = null;
    if (!Number.isNaN(d.raw.x + d.raw.y)) point = toScreen(d.raw, axes, size, t.rotation);
    else {
      const natural = parseRecentDown(await shell("dumpsys", "input").catch(() => ""), d.time);
      if (natural) point = rotate(natural, size, t.rotation);
    }
    if (point && (await d.ime).some((r) => inside(r, point.x, point.y))) {
      keyedAt = now();
      return refresh();
    }
    if (!point || paused || stopped) return refresh();
    tappedAt = now();
    flush();
    const node = hitTest(t.nodes, point.x, point.y);
    if (!node) return refresh();
    // A tapped field's text as it was at touch-down: typing that lands before the
    // next page source would otherwise count as the field's starting text.
    const field = fieldOf(t, node);
    if (field.editable && !baseline.has(fieldKey(node))) baseline.set(fieldKey(node), fieldValue(field));
    const event: Extract<HelperEvent, { event: "click" }> = { event: "click", ...point, element: elementOf(node) };
    if (t.seq < actions) event.stale = true;
    emitAction(event);
  };
  let opened!: () => void;
  const streaming = new Promise<void>((resolve) => (opened = resolve));
  const onLine = (line: string) => {
    if (stopped) return;
    // getevent lists each device as it opens it.
    if (line.trim().endsWith(`: ${touchscreen.path}`) && line.startsWith("add device")) return opened();
    const m = line.match(/^\[\s*(\d+)\.(\d+)\]\s*(\/dev\/input\/\S+): (EV_\w+)\s+(\w+)\s+(\S+)/);
    if (!m) return;
    const [, sec, usec, path, type, code, value] = m;
    // As `dumpsys input` writes it: nanoseconds.
    time = `${sec}${usec.padStart(6, "0")}000`;
    if (type === "EV_KEY" && KEYS[code]) {
      if (value !== "DOWN" || paused) return;
      flush();
      const field = focusedField(tree);
      return emitAction({ event: "key", key: KEYS[code], element: field ? elementOf(field.node) : null });
    }
    if (path !== touchscreen.path) return;
    if (code === "ABS_MT_TRACKING_ID") active = value !== "ffffffff";
    else if (code === "ABS_MT_POSITION_X") raw = { ...raw, x: parseInt(value, 16) };
    else if (code === "ABS_MT_POSITION_Y") raw = { ...raw, y: parseInt(value, 16) };
    else if (code === "SYN_REPORT") {
      if (active && !down) {
        down = { raw, time, tree, moved: false, ime: shell("dumpsys", "window", "InputMethod").then(parseImeRegion, () => []) };
      } else if (active && down) {
        const a = toScreen(down.raw, axes, size, 0);
        const b = toScreen(raw, axes, size, 0);
        // From an unknown start, any reported movement counts as a swipe.
        const unknown = Number.isNaN(a.x + a.y);
        if (unknown ? !Object.is(raw.x, down.raw.x) || !Object.is(raw.y, down.raw.y) : Math.hypot(a.x - b.x, a.y - b.y) > TAP_SLOP_PX)
          down.moved = true;
      } else if (!active && down) {
        const d = down;
        down = null;
        // A tap that can't be handled is dropped; it must never end the recording.
        onTouchUp(d, raw).catch(() => {});
      }
    }
  };

  await refresh();
  if (stopped) return { pause() {}, resume() {}, stop: async () => {}, done };
  // The grep runs on the emulator: no key but Enter, Tab, and Escape leaves it.
  // `touchscreen.path` already matched /^\/dev\/input\/[\w.-]+$/ above, so the
  // escaping below is defense in depth: only `.` in it can change.
  child = spawn(["-s", serial, "shell", `getevent -lt | grep -E '^add device|${touchscreen.path.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}: |EV_KEY +KEY_(ENTER|KPENTER|TAB|ESC) '`]);
  readline.createInterface({ input: child.stdout }).on("line", onLine);
  child.on("exit", () => fail(touchError));
  const startTimer = setTimeout(() => fail(touchError), 15_000);
  await Promise.race([streaming, done]);
  clearTimeout(startTimer);
  if (stopped) return { pause() {}, resume() {}, stop: async () => {}, done };
  onEvent({ event: "ready" });
  timer = setTimeout(poll, pollMs);

  return {
    pause() {
      paused = true;
      pending = null;
      down = null;
    },
    resume() {
      // The driver may have typed while paused: take the fields as they are now.
      baseline.clear();
      paused = false;
    },
    async stop() {
      if (stopped) return done;
      clearTimeout(timer);
      if (inFlight) await inFlight;
      if (!paused) flush();
      stopped = true;
      child?.kill();
      // Resolves without waiting for getevent to exit: `stopped` drops any
      // line still in flight, and an adb that hangs can't hold up the save.
      finish();
      return done;
    },
    done,
  };
}
