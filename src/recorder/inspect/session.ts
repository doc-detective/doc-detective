// The inspector's session core (ADR 01271): one request handler behind both
// front ends, the `--stdio` protocol and the Recorder window's `/api/inspect`.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { InspectEngine, EngineSurface } from "./engine.js";
import { parsePageSource, describePage, flatten, findRef, appLocators, LOCATOR_KEYS, type InspectNode } from "./tree.js";
import { suggestUses, actionsFor } from "../suggest.js";
import { saveProblem } from "../server.js";
import { eventsToSteps, passwordVariables, type RecorderEvent } from "../steps.js";
import { validate } from "../../common/src/validate.js";
import { toEditorErrors } from "../../common/src/editor/model.js";
import { testChoices, chooseTest, savesOver, writeSpecFile, type OpenedSpec } from "../specFile.js";
import { createRunControl, openingSteps, type RunControl } from "../runControl.js";

export const existsMessage = (output: string) =>
  `Couldn't save the recording: \`${output}\` already exists. Choose another file with \`--output\`.`;

/** A spec opened with `--input`, and the index of the test `--test` chose, or null (ADR 01284). */
export interface OpenedTest extends OpenedSpec {
  test: number | null;
}

export type InspectResponse = { ok: true; result: any } | { ok: false; message: string };

export interface InspectSession {
  handle(request: any): Promise<InspectResponse>;
  // Opens Chrome on a page; the page joins the test as a `goTo` step, unless a spec was opened.
  open(url: string): Promise<InspectResponse>;
  // The open surfaces, for the Recorder window's list. Not a protocol op.
  surfaces(): EngineSurface[];
  // `ready`'s fields: the spec's tests, and the chosen test's `testId` or label, or null (ADR 01284).
  ready(): { tests: any[]; test: string | null };
  // Whether a step is a `startSurface` for the surface `--app` started (`start` with `add: false`),
  // which an opened test's opening run counts as already run (ADR 01284).
  alreadyOpen(step: any): boolean;
}

// A `device` value as its platform and name.
const deviceOf = (device: any) => (typeof device === "string" ? { name: device } : device && typeof device === "object" ? device : {});

/** Whether `step` would start the surface `started` already is: same app, surface name, and, where the step gives them, device platform and name. */
export function startsSameSurface(step: any, started: { surface: any; name: string }): boolean {
  const value = step?.startSurface;
  if (!value || typeof value !== "object" || Array.isArray(value) || typeof value.app !== "string") return false;
  if (value.app.trim() !== String(started.surface.app).trim()) return false;
  // Without a `name`, the same app gets the same default name `--app`'s surface got.
  if (value.name !== undefined && String(value.name).trim() !== started.name) return false;
  const want = deviceOf(value.device);
  const have = deviceOf(started.surface.device);
  if (want.platform !== undefined && want.platform !== have.platform) return false;
  if (want.name !== undefined && want.name !== have.name) return false;
  return true;
}

// The `find` locator fields `query` takes.
const QUERY_KEYS = ["elementText", "elementId", "elementTestId", "elementAria", "elementClass", "selector"];

// The locator fields a `type` step finds its field by.
const FIND_KEYS = [...QUERY_KEYS, "elementAttribute"];
// The focused element's id and name when it's a password field, as capture.ts names it.
const FOCUSED_PASSWORD = `const e = document.activeElement;
return e && e.tagName === "INPUT" && e.type === "password" ? { id: e.id || null, name: e.name || e.getAttribute("aria-label") || null } : null;`;
// `$ENTER$` and `$NAME` aren't typed text; everything else is.
const isText = (key: unknown) => typeof key === "string" && !/^\$\w+\$?$/.test(key);
const hasText = (keys: unknown) => ([] as unknown[]).concat(keys ?? []).some(isText);
// The keys with their typed text replaced by one `$<variable>`, as record writes them.
function masked(keys: any, variable: string) {
  const out: any[] = [];
  for (const key of [].concat(keys)) {
    if (!isText(key)) out.push(key);
    else if (!out.includes(`$${variable}`)) out.push(`$${variable}`);
  }
  return out.length === 1 ? out[0] : out;
}

const OPS = ["start", "tree", "query", "screenshot", "suggest", "do", "tabs", "tab", "use", "run", "step", "seek", "breakpoints", "edit", "remove", "steps", "save", "close"];
const DESCRIBE = `return (${describePage.toString()})();`;

class Refusal extends Error {}
const refuse = (message: string): never => {
  throw new Refusal(message);
};
const sentence = (text: string) => String(text).trim().replace(/\.?$/, ".");

// A `/pattern/` the runner's find would throw on is a usage error here.
function checkPattern(wanted: unknown) {
  for (const value of Array.isArray(wanted) ? wanted : [wanted]) {
    const m = typeof value === "string" ? /^\/(.+)\/$/.exec(value) : null;
    if (!m) continue;
    try {
      new RegExp(m[1]);
    } catch {
      refuse(`Couldn't read \`${value}\` as a regular expression.`);
    }
  }
}

const sameBox = (b: any, f: any) => !!b && b.x === f.x && b.y === f.y && b.width === f.width && b.height === f.height;

// Tree nodes without the fields that only feed `suggest`.
function bare(node: any, depth = Infinity): any {
  const { locators: _l, children, ...rest } = node;
  return { ...rest, children: depth > 1 ? children.map((c: any) => bare(c, depth - 1)) : [] };
}

// Frames (ADR 01289): a step's `frame` is one selector as a string, nested ones as a list.
const frameValue = (list: string[]) => (list.length === 1 ? list[0] : list);
const frameKey = (frame: any) => (frame === undefined ? "" : JSON.stringify(frameValue([frame].flat())));
const shift = (b: any, at: { x: number; y: number }) => b && { ...b, x: Math.round(b.x + at.x), y: Math.round(b.y + at.y) };
// A selector as the request sent it, for messages.
const shown = (value: any) => (typeof value === "string" ? value : JSON.stringify(value));
// Steps that take `surface`, so a suggested one can name its tab.
const TAKES_SURFACE = new Set(["find", "click", "type", "upload", "screenshot", "dragAndDrop", "goTo", "runBrowserScript"]);

type Entry = { step: any; surface: EngineSurface | null; added?: boolean };
type Frame = { x: number; y: number; path: string[] };

export function createInspectSession({
  engine,
  output,
  opened,
}: {
  engine: InspectEngine;
  output: string;
  opened?: OpenedTest;
}): InspectSession {
  output = path.resolve(output);
  // Each test's steps. Without `--input`, the one test being built (ADR 01284).
  const tests: Entry[][] = opened ? (opened.spec.tests || []).map((t: any) => (t.steps || []).map((step: any) => ({ step, surface: null }))) : [[]];
  let chosen: number | null = opened ? opened.test : 0;
  const kept = () => tests[chosen as number];
  const needTest = (op: string) => {
    if (chosen === null) refuse(`Couldn't run \`${op}\`: choose a test first with \`use\`.`);
  };
  const checkIndex = (op: string, index: unknown, last: number) => {
    if (!Number.isInteger(index) || (index as number) < 0 || (index as number) > last) refuse(`Couldn't run \`${op}\`: the test has no step ${index}.`);
  };
  const seen = new Set<string>();
  let active: EngineSurface | null = null;
  // The latest tree, and each frame by `frameKey`: where its content starts on the page, its
  // selectors, and its iframe's bounds on the page.
  let current: { surface: EngineSurface; nodes: any[]; frames: Map<string, Frame> } | null = null;
  let shots: string | null = null;
  let shotCount = 0;
  let closed = false;
  let wrote = false;
  let saving: Promise<void> = Promise.resolve();

  // Note surfaces a step started; the newest becomes active.
  const noteStarted = () => {
    for (const s of engine.surfaces()) {
      const key = `${s.kind}:${s.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        active = s;
      }
    }
  };

  const surfaceNamed = (name?: string): EngineSurface => {
    if (name === undefined) return active ?? refuse("Couldn't find a surface: start one first.");
    return engine.surfaces().find((s) => s.name === name) ?? refuse(`Couldn't find surface \`${name}\`.`);
  };

  // A step's own `surface` makes that surface active, as it does in a test.
  const noteStepSurface = (step: any) => {
    const value = Object.values(step || {})[0] as any;
    const target = value && typeof value === "object" ? value.surface : undefined;
    if (target === undefined) return;
    const name = typeof target === "string" ? target : target.app ?? target.name ?? target.browser;
    active = engine.surfaces().find((s) => s.name === name) ?? active;
  };

  // Browser surfaces are Chrome: the inspector opens Chrome only.
  const surfaceValue = (s: EngineSurface) => (s.kind === "app" ? { app: s.name } : s.name === "chrome" ? "chrome" : { browser: "chrome", name: s.name });

  const buildSpec = () => {
    // Every surface the session has seen, closed ones too: once a second
    // surface joined, earlier steps keep the tag that says where they ran,
    // and the Recorder window copies those tags onto its steps (ADR 01271).
    const tag = seen.size > 1;
    const stepsOf = (entries: Entry[]) =>
      entries.map(({ step, surface }) => {
        const [action] = Object.keys(step);
        const value = step[action];
        const targets = value && typeof value === "object" && !Array.isArray(value) && LOCATOR_KEYS.some((k) => k in value);
        if (!tag || !targets || !surface || "surface" in value) return step;
        return { [action]: { ...value, surface: surfaceValue(surface) } };
      });
    if (!opened) return { tests: [{ steps: stepsOf(tests[0]) }] };
    // The whole spec as read, with each test's steps as they are now.
    const spec = structuredClone(opened.spec);
    spec.tests.forEach((t: any, i: number) => (t.steps = stepsOf(tests[i])));
    return spec;
  };
  const choices = () => testChoices(buildSpec());
  const chosenLabel = () => (chosen === null ? null : choices()[chosen].label);

  // A `goTo` that names no surface opens Chrome when no browser is open, as a URL argument does.
  // The step is kept as written.
  const inBrowser = (normalized: any) => {
    const go = normalized.goTo;
    if (!go || typeof go !== "object" || go.surface !== undefined) return normalized;
    if (engine.surfaces().some((s) => s.kind === "browser")) return normalized;
    return { ...normalized, goTo: { ...go, surface: "chrome" } };
  };

  // Run control (ADR 01284) runs the chosen test's steps without keeping them, as `do` with "add":false does.
  // The surface `--app` started for an opened test (`start` with `add: false`).
  let started: { surface: any; name: string } | null = null;
  const alreadyOpen = (step: any) => !!started && startsSameSurface(step, started);
  // An opening step that starts that surface again counts as already run (ADR 01284).
  const skipped = (step: any, index: number) => alreadyOpen(step) && index < openingSteps(kept().map((e) => e.step));
  const runStep = async (step: any, index: number) => {
    if (skipped(step, index)) return { status: "PASS" };
    const normalized = inBrowser(validStep(step));
    current = null;
    noteStepSurface(step);
    const result = await engine.run(normalized, chosen);
    noteStarted();
    noteStepSurface(step);
    return { status: result.status, message: result.description };
  };
  const newControl = () => {
    const made = createRunControl({ steps: () => kept().map((e) => e.step), runStep });
    // Leading steps that already happened show as passed, with the step after them next.
    let done = 0;
    while (chosen !== null && done < kept().length && skipped(kept()[done].step, done)) done++;
    if (done) made.ranAlready(done);
    return made;
  };
  let control: RunControl = newControl();
  // A kept step goes to `at`, or to the insertion point: before the next step during a run, else at the end.
  const keep = (entry: Entry, at = control.insertionIndex()) => {
    kept().splice(at, 0, { ...entry, added: true });
    control.inserted(at, { ran: true });
    return at;
  };

  // On a page, where a step left it, so an agent can tell whether it navigated.
  const pageNow = async () => {
    if (active?.kind !== "browser") return {};
    const [url, title] = await engine.execute("return [location.href, document.title];", active.name).catch(() => []);
    return typeof url === "string" ? { url, title: title ?? "" } : {};
  };

  const validStep = (step: any) => {
    const result = validate({ schemaKey: "step_v3", object: step, structuredErrors: true });
    if (result.valid) return result.object;
    const [first] = toEditorErrors(result.errorObjects || []);
    return refuse(`Couldn't run the step: it isn't valid. ${sentence(first ? first.message : "It doesn't match the step schema")}`);
  };

  const readTree = async (name?: string) => {
    const surface = surfaceNamed(name);
    if (surface.kind !== "browser" && !["windows", "mac", "android", "ios"].includes(surface.platform))
      refuse(`Couldn't read the element tree: the inspector doesn't read \`${surface.platform}\` apps.`);
    const frames = new Map<string, Frame>([["", { x: 0, y: 0, path: [] }]]);
    const nodes =
      surface.kind === "browser"
        ? await readPage(surface.name, frames)
        : parsePageSource(await engine.pageSource(surface.name), surface.platform as any);
    current = { surface, nodes, frames };
    return current;
  };

  // A page's tree with each iframe's document inside its iframe node (ADR 01289),
  // read through WebDriver, which crosses origins. Nodes inside a frame carry its
  // `frame`, with bounds on the page. Refs run in order over the whole tree.
  const readPage = async (name: string, frames: Map<string, Frame>) => {
    const nodes = await engine.execute(DESCRIBE, name);
    const into = async (list: any[], path: string[], at: { x: number; y: number }) => {
      for (const n of flatten(list) as any[]) {
        if (path.length) {
          n.frame = frameValue(path);
          n.bounds = shift(n.bounds, at);
        }
        if (n.inner === undefined) continue;
        const frame = [...path, n.inner];
        const inside = { x: at.x + n.offset.x, y: at.y + n.offset.y };
        delete n.inner;
        delete n.offset;
        frames.set(frameKey(frameValue(frame)), { ...inside, path: frame });
        // A frame that's gone, or can't run scripts yet, shows as an empty iframe.
        n.children = await engine.execute(DESCRIBE, name, frameValue(frame)).catch(() => []);
        await into(n.children, frame, inside);
      }
    };
    await into(nodes, [], { x: 0, y: 0 });
    flatten(nodes).forEach((n, i) => (n.ref = `e${i + 1}`));
    return nodes;
  };

  // `tabs` and `tab` read a browser surface (ADR 01289).
  const browserNamed = (name?: string) => {
    const s = surfaceNamed(name);
    if (s.kind !== "browser") refuse(`Couldn't list tabs: \`${s.name}\` isn't a browser.`);
    return s;
  };

  // The tab a step's `surface.tab` picks, with the `window` it's in when the step names one (ADR 01289).
  const tabOf = (step: any): { window?: any; tab: any } | undefined => {
    const target = (Object.values(step || {})[0] as any)?.surface;
    if (active?.kind !== "browser" || !target || typeof target !== "object" || target.tab === undefined) return undefined;
    return { ...(target.window !== undefined ? { window: target.window } : {}), tab: target.tab };
  };

  // The focused window, read without switching; undefined when it can't be read.
  const focusedHandle = async (name: string) => {
    try {
      return await engine.driver(name).getWindowHandle();
    } catch {
      return undefined;
    }
  };

  // Where a step left the page, and, when its `surface` picks a tab, which one (ADR 01289). Both
  // come from the focused tab, without switching: when that tab is gone, neither is reported.
  const pageAfter = async (step: any) => {
    const page = await pageNow();
    if (tabOf(step) === undefined) return page;
    // A lookup that fails can't vouch for the page read before it: report neither.
    const tab = await engine.currentTab(active!.name).catch(() => -1);
    return tab === -1 ? {} : { ...page, tab };
  };

  // A `type` step into a password field keeps a variable, not the password
  // (ADR 01272). Names come from record's own eventsToSteps, fed one
  // navigate and one password input per field typed into.
  const passwordEvents: RecorderEvent[] = [];
  // A step whose `surface.tab` picks a tab is checked in that tab; one the check can't reach isn't safe to run.
  // `undefined` means the field couldn't be found to check, `null` that it isn't a password field.
  const passwordVariable = async (typed: any, inTab?: any): Promise<string | null | undefined> => {
    const surface = active as EngineSurface | null;
    const keys = typeof typed === "object" && !Array.isArray(typed) ? typed.keys : typed;
    if (!surface || !hasText(keys)) return null;
    // The inspector has no decision model, so it can't find the field to check (ADR 01314).
    // Before the tab switch, whose catch would replace this reason with its own.
    if ([typed?.elementText].flat().some((value) => value && typeof value === "object"))
      refuse("Couldn't run the step: the inspector can't check a field it would find by `elementText.semanticMatch` for a password.");
    if (inTab !== undefined)
      return engine
        .inTab(inTab, surface.name, () => passwordVariable(typed))
        .catch(() => refuse("Couldn't check the field for a password in the step's tab, so the step wasn't run."));
    const criteria: any = {};
    for (const key of FIND_KEYS) if (typed?.[key] !== undefined) criteria[key] = typed[key];
    const browser = surface.kind === "browser";
    const frame = typed?.frame;
    const field = await (Object.keys(criteria).length
      ? engine.find(criteria, surface.name, frame).then((hits) => (hits.length ? hits[0].password || null : undefined))
      : browser
        ? engine.execute(FOCUSED_PASSWORD, surface.name)
        : Promise.resolve(null)
    ).catch(() => undefined);
    if (!field) return field;
    const url = browser ? await engine.execute("return location.href;", surface.name).catch(() => "") : `app:${surface.name}`;
    // The same field in another frame or tab is another field. Read without switching windows,
    // so the check can't move the step to another tab.
    const tab = browser ? await engine.currentTab(surface.name).catch(() => undefined) : undefined;
    const where = { ...(tab !== undefined && tab > 0 ? { tab } : {}), ...(frame !== undefined ? { frame } : {}) };
    passwordEvents.push(
      { type: "navigate", url: String(url), direct: true, ...where },
      { type: "input", locator: Object.keys(criteria).length ? criteria : { focused: JSON.stringify(field) }, value: "", password: true, field, ...where }
    );
    const step = eventsToSteps(passwordEvents).at(-1);
    return step?.type ? String(step.type.keys).slice(1) : null;
  };

  // A `frame` spelled other than the tree's, such as `iframe#checkout` for `#checkout`: each
  // level's iframe is the tree's whose selector finds the same element in the parent document,
  // CSS or XPath, as the runner's first match. Unchanged when it matches no iframe in the tree.
  const treeFrame = async (frame: any, surface: string, frames: Map<string, Frame>) => {
    if (frame === undefined || frames.has(frameKey(frame))) return frame;
    let path: string[] = [];
    for (const selector of [frame].flat()) {
      let inner: Frame | undefined;
      for (const f of frames.values()) {
        if (f.path.length !== path.length + 1 || !path.every((s, i) => s === f.path[i])) continue;
        const same = await engine
          .execute(
            "const [a, b] = arguments; const q = (s) => /^([/(]|\\.\\.?\\/)/.test(s) ? document.evaluate(s, document, null, 9, null).singleNodeValue : document.querySelector(s); const x = q(a); return !!x && x === q(b);",
            surface,
            path.length ? frameValue(path) : undefined,
            [selector, f.path.at(-1)]
          )
          .catch(() => false);
        if (same === true) {
          inner = f;
          break;
        }
      }
      if (!inner) return frame;
      path = inner.path;
    }
    return frameValue(path);
  };

  const nodeFor = (ref: string) =>
    (current && (findRef(current.nodes, ref) as any)) ?? refuse(`Couldn't find element \`${ref}\`: the screen changed. Call \`tree\` again.`);

  const ops: Record<string, (r: any) => Promise<any>> = {
    start: async ({ surface, add = true }) => {
      if (add) needTest("start");
      const step = { startSurface: surface };
      const normalized = validStep(step);
      current = null;
      const result = await engine.start(normalized.startSurface);
      noteStarted();
      if (result.status !== "PASS") refuse(result.description);
      if (add) keep({ step, surface: null });
      else if (result.name) {
        started = { surface: normalized.startSurface, name: result.name };
        control = newControl();
      }
      return { name: result.name };
    },
    use: async ({ test }) => {
      const index = choices().findIndex((c) => c.label === test);
      // chooseTest words the error, naming the spec's tests.
      if (index < 0) chooseTest(buildSpec(), opened?.path ?? output, String(test));
      chosen = index;
      control = newControl();
      return { steps: kept().map((e) => e.step) };
    },
    run: async ({ to }) => {
      needTest("run");
      return { ...(await control.run(to === undefined ? {} : { to })), ...(await pageNow()) };
    },
    step: async () => {
      needTest("step");
      return { ...(await control.step()), ...(await pageNow()) };
    },
    seek: async ({ index }) => {
      needTest("seek");
      control.seek(index ?? null);
      return { next: control.state().next };
    },
    breakpoints: async ({ set }) => {
      needTest("breakpoints");
      return { breakpoints: control.setBreakpoints(set ?? []) };
    },
    edit: async ({ index, step }) => {
      needTest("edit");
      checkIndex("edit", index, kept().length - 1);
      validStep(step);
      kept()[index] = { ...kept()[index], step };
      return { index };
    },
    remove: async ({ index }) => {
      needTest("remove");
      checkIndex("remove", index, kept().length - 1);
      kept().splice(index, 1);
      control.removed(index);
      return { steps: kept().length };
    },
    tree: async ({ surface, depth }) => {
      const { nodes } = await readTree(surface);
      return nodes.map((n: any) => bare(n, depth ?? Infinity));
    },
    query: async (request) => {
      const criteria: any = {};
      for (const key of QUERY_KEYS) if (request[key] !== undefined) criteria[key] = request[key];
      // With no field, every node would "match"; `tree` already lists them.
      if (!Object.keys(criteria).length)
        refuse(`Couldn't run \`query\`: give at least one of ${QUERY_KEYS.slice(0, -1).map((k) => `\`${k}\``).join(", ")}, or \`${QUERY_KEYS.at(-1)}\`.`);
      // The inspector matches text as the page shows it, with no decision model (ADR 01314).
      if ([criteria.elementText].flat().some((value) => value && typeof value === "object"))
        refuse("Couldn't run `query`: `elementText` takes text or a `/pattern/` here, not `semanticMatch`.");
      checkPattern(criteria.elementText);
      checkPattern(criteria.elementAria);
      // Inside a `frame` only, when one is given (ADR 01289).
      const { frame } = request;
      const selector = (f: unknown) => typeof f === "string" && f.length > 0;
      if (frame !== undefined && !(selector(frame) || (Array.isArray(frame) && frame.length && frame.every(selector))))
        refuse("Couldn't run `query`: `frame` takes a selector or a list of them.");
      const { surface, nodes, frames } = await readTree(request.surface);
      const key = frameKey(await treeFrame(frame, surface.name, frames));
      const all: any[] = flatten(nodes).filter((n: any) => frameKey(n.frame) === key);
      // The runner's find on the live surface (ADR 01271), mapped back to
      // tree nodes by bounds, and role where bounds tie. A match that isn't
      // a tree node (a bare wrapper) counts but returns no row.
      const hits = await engine.find(criteria, surface.name, frame).catch((error: any) => {
        if (frame !== undefined && /^Couldn't find frame /.test(String(error?.message))) refuse(`Couldn't find frame \`${shown(frame)}\`.`);
        throw error;
      });
      // The runner found the frame, but rows map to the tree's frames: one the identity check can't place has none.
      if (!frames.has(key))
        refuse(`Couldn't match \`frame\` \`${shown(frame)}\` to a frame in \`tree\`. Use the frame as \`tree\` shows it.`);
      // Inside a frame, the find's bounds are the frame's; the tree's are the page's.
      const at = frames.get(key);
      const rows = new Set<any>();
      for (const hit of at ? hits : []) {
        const boxed = all.filter((n) => sameBox(n.bounds, shift(hit, at!)));
        const node = boxed.find((n) => n.role === hit.role) ?? (surface.kind === "app" ? boxed[0] : undefined);
        if (node) rows.add(node);
      }
      return all
        .filter((n) => rows.has(n))
        .map(({ locators: _l, children: _c, ...element }) => ({ ref: element.ref, matches: hits.length, element }));
    },
    screenshot: async ({ surface }) => {
      const target = surfaceNamed(surface);
      shots ??= await fs.promises.mkdtemp(path.join(await fs.promises.realpath(os.tmpdir()), "dd-inspect-"));
      const file = path.join(shots, `screenshot-${++shotCount}.png`);
      await engine.screenshot(file, target.name);
      return { path: file };
    },
    suggest: async ({ ref }) => {
      const node = nodeFor(String(ref));
      const { surface, nodes } = current!;
      // Reads below must all see one tab: when focus moves meanwhile, refs are stale and the suggestion would mix tabs.
      const before = surface.kind === "browser" ? await focusedHandle(surface.name) : undefined;
      let failed = false;
      try {
        const app = surface.kind === "app";
        const element: any = app
          ? { role: node.role, text: node.text || "", locators: appLocators(node, nodes) }
          : {
              tag: node.role,
              text: node.text || "",
              field: /^(input|textarea|select|textbox|searchbox|combobox)$/.test(node.role || ""),
              locators: node.locators || [],
              // Inside an iframe, its steps take `frame` (ADR 01289).
              ...(node.frame !== undefined ? { frame: node.frame } : {}),
            };
        // Each count is what the runner's find matches now (ADR 01271), in the element's frame.
        for (const l of element.locators) {
          l.matches = (await engine.find(l.locator, surface.name, node.frame).catch(() => [])).length;
        }
        const { locator, locators } = suggestUses(element);
        const url = app ? undefined : await engine.execute("return location.href;", surface.name);
        const groups = actionsFor(element, locator, { surface: app ? "app" : "browser", url });
        // With more than one tab, steps name theirs as a recorded step does (ADR 01289): `0` for the
        // first, else by URL without query or hash, and its index when another tab's URL is the same.
        // A listing that fails fails the suggestion: without it, steps can't name their tab.
        const tabs = app ? [] : await engine.tabs(surface.name);
        const tab = tabs.length > 1 ? tabs.find((t) => t.active) : undefined;
        let value: any;
        if (tab) {
          const named = surfaceValue(surface);
          const bare = (url: string) => url.split(/[?#]/)[0];
          const url = bare(tab.url);
          // The runner matches a tab's URL by substring: add the index when another tab's URL contains this one.
          const shared = tabs.some((t) => t.tab !== tab.tab && t.url.includes(url));
          value = { ...(typeof named === "string" ? { browser: named } : named), tab: tab.tab === 0 ? 0 : shared ? { url, index: tab.tab } : { url } };
          for (const a of groups.flatMap((g) => g.actions)) {
            const [action] = a.step ? Object.keys(a.step) : [];
            if (!TAKES_SURFACE.has(action)) continue;
            // Shorthand forms take the object form, which has room for `surface`.
            const short = typeof a.step[action] === "string" && ({ goTo: "url", screenshot: "path", runBrowserScript: "script" } as any)[action];
            const v = short ? { [short]: a.step[action] } : a.step[action];
            if (v && typeof v === "object") a.step = { [action]: { ...v, surface: value } };
          }
        }
        const framed = (l: any) => l && ({ ...l, ...(node.frame !== undefined ? { frame: node.frame } : {}), ...(value ? { surface: value } : {}) });
        return { locator: framed(locator), locators: locators.map((l: any) => ({ ...l, locator: framed(l.locator) })), groups };
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        if (surface.kind === "browser" && (await focusedHandle(surface.name)) !== before) {
          current = null;
          if (!failed) refuse(`Couldn't find element \`${ref}\`: the screen changed. Call \`tree\` again.`);
        }
      }
    },
    tabs: async ({ surface }) => {
      const { name } = browserNamed(surface);
      // Read without switching windows; listing lands elsewhere when the focused tab closes.
      const before = await focusedHandle(name);
      try {
        return await engine.tabs(name);
      } finally {
        // Reads now see another page, even when listing failed: refs from before are stale.
        if ((await focusedHandle(name)) !== before) current = null;
      }
    },
    tab: async ({ tab, surface }) => {
      const target = browserNamed(surface);
      if (tab === undefined) refuse("Couldn't run `tab`: give `tab`, a tab's index, name, `url`, or `title`.");
      let found;
      try {
        found = await engine.tab(tab, target.name);
      } catch (error) {
        // The switch may have happened before the failure: refs from before can't be trusted.
        current = null;
        throw error;
      }
      if (!found) refuse(`Couldn't find tab \`${shown(tab)}\`. Send \`tabs\` to list them.`);
      // Reads now see another page: refs from before are stale.
      current = null;
      active = target;
      return found;
    },
    // `test`: the Recorder window's test, by index. It keeps the steps itself, so the session's test isn't the one shown.
    do: async ({ step, add = true, at, test }) => {
      if (add) {
        needTest("do");
        if (at !== undefined) checkIndex("do", at, kept().length);
      }
      const normalized = inBrowser(validStep(step));
      current = null;
      noteStepSurface(step);
      // Looked up before the step runs: typing Enter can leave the page.
      const before = add && "type" in normalized ? await passwordVariable(normalized.type, tabOf(normalized)) : null;
      let variable = before;
      // When the check found no field, the page the step starts on, read in the step's tab: a recheck
      // on another page can find another field.
      const where = tabOf(normalized);
      const urlNow = async (): Promise<string | undefined> =>
        ((where ? await engine.inTab(where, active!.name, pageNow).catch(() => ({})) : await pageNow()) as any).url;
      const startedOn = add && before === undefined && active?.kind === "browser" ? await urlNow() : undefined;
      const result = await engine.run(normalized, Number.isInteger(test) ? test : chosen);
      const ran = result.status === "PASS" || result.status === "WARNING";
      // The runner waits for its field, so a password field can appear after that check: look again.
      if (add && !variable && "type" in normalized && ran)
        variable = await passwordVariable(normalized.type, tabOf(normalized)).catch(() => undefined);
      noteStarted();
      noteStepSurface(step);
      // WARNING steps are kept on purpose: screenshot variation and recording staleness warn but still ran.
      if (!ran) refuse(`Couldn't run the step. ${sentence(result.description || "It failed")}`);
      // Found neither before nor after (it appeared and was gone, as when Enter left the page): it
      // may have been a password field, so its keys aren't kept.
      // A recheck that isn't a password counts only on the page the step started on: after Enter
      // left it, the same locator can find a plain field on the next page.
      const leftPage = async () => {
        if (active?.kind !== "browser") return false;
        const after = (await pageNow()).url;
        return startedOn === undefined || after !== startedOn;
      };
      if (add && before === undefined && (variable === undefined || (!variable && (await leftPage()))))
        refuse("Couldn't check the field for a password, so the step ran but wasn't kept. Find the field with `tree`, then type into it.");
      const page = await pageAfter(step);
      if (!add) return { status: result.status, ...page };
      if (!variable) return { status: result.status, index: keep({ step, surface: active }, at), ...page };
      const value = step.type;
      const keys = typeof value === "object" && !Array.isArray(value) ? { ...value, keys: masked(value.keys, variable) } : masked(value, variable);
      const index = keep({ step: { ...step, type: keys }, surface: active }, at);
      return { status: result.status, index, ...page, variables: [variable] };
    },
    steps: async () => {
      const { next, breakpoints, results } = control.state();
      return { ...buildSpec(), test: chosenLabel(), next, breakpoints, results };
    },
    save: async ({ spec }) => {
      spec ??= buildSpec();
      const problem = saveProblem(spec);
      if (problem) refuse(problem);
      // Not overwritten until this session has saved once: a file that appeared
      // after the start is never overwritten, but a later save rewrites its own,
      // and an opened spec is the one to overwrite.
      // Saves write one at a time, so an overlapping save sees `wrote` from the one before it.
      const write = saving.then(() => writeSpecFile(output, spec, { overwrite: wrote || savesOver(opened, output) }));
      saving = write.then(() => { wrote = true; }, () => {});
      try {
        await write;
      } catch (error: any) {
        if (error?.code === "EEXIST") refuse(existsMessage(output));
        throw error;
      }
      const steps = spec.tests.flatMap((t: any) => t?.steps || []).length;
      const added = opened ? tests.flat().filter((e) => e.added).length : steps;
      return { output, steps, added, variables: passwordVariables(spec) };
    },
    close: async () => {
      if (closed) return {};
      closed = true;
      await engine.close();
      if (shots) await fs.promises.rm(shots, { recursive: true, force: true });
      return {};
    },
  };

  const answer = async (fn: () => Promise<any>): Promise<InspectResponse> => {
    try {
      return { ok: true, result: await fn() };
    } catch (error: any) {
      const message = String(error?.message ?? error);
      return { ok: false, message: error instanceof Refusal || /^Couldn't /.test(message) ? message : `Couldn't finish the request: ${sentence(message)}` };
    }
  };

  return {
    surfaces: () => engine.surfaces().map(({ name, kind, platform }) => ({ name, kind, platform })),
    handle: (request) => {
      const op = request?.op;
      if (!OPS.includes(op))
        return Promise.resolve({
          ok: false,
          message: `Couldn't run \`${op}\`: it isn't an operation. Use ${OPS.slice(0, -1).map((o) => `\`${o}\``).join(", ")}, or \`${OPS.at(-1)}\`.`,
        });
      return answer(() => ops[op](request));
    },
    open: (url) =>
      answer(async () => {
        current = null;
        const result = await engine.openPage(url);
        noteStarted();
        if (result.status !== "PASS") refuse(result.description);
        // An opened test has its own steps; the page only opens.
        if (!opened) keep({ step: { goTo: url }, surface: null });
        return { name: result.name };
      }),
    // Run state only when a step already counts as run: `--app` started the test's own surface (ADR 01284).
    ready: () => {
      const { next, results } = control.state();
      // Only an opened test: a new one's URL and `--app` steps are kept as already run, which `ready` doesn't report.
      const ran = opened && Object.keys(results).length ? { next, results } : {};
      return { tests: choices().map(({ index: _i, label: _l, ...rest }) => rest), test: chosenLabel(), ...ran };
    },
    alreadyOpen,
  };
}
