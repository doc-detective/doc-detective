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
import type { OpenedSpec } from "../specFile.js";

export const existsMessage = (output: string) =>
  `Couldn't save the recording: \`${output}\` already exists. Choose another file with \`--output\`.`;

/** A spec opened with `--input`, and the index of the test `--test` chose, or null (ADR 01284). */
export interface OpenedTest extends OpenedSpec {
  test: number | null;
}

export type InspectResponse = { ok: true; result: any } | { ok: false; message: string };

export interface InspectSession {
  handle(request: any): Promise<InspectResponse>;
  // Opens Chrome on a page; the page joins the test as a `goTo` step.
  open(url: string): Promise<InspectResponse>;
  // The open surfaces, for the Recorder window's list. Not a protocol op.
  surfaces(): EngineSurface[];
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

const OPS = ["start", "tree", "query", "screenshot", "suggest", "do", "steps", "save", "close"];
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

export function createInspectSession({ engine, output }: { engine: InspectEngine; output: string }): InspectSession {
  output = path.resolve(output);
  const kept: { step: any; surface: EngineSurface | null }[] = [];
  const seen = new Set<string>();
  let active: EngineSurface | null = null;
  let current: { surface: EngineSurface; nodes: any[] } | null = null;
  let shots: string | null = null;
  let shotCount = 0;
  let closed = false;
  let wrote = false;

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
    return {
      tests: [
        {
          steps: kept.map(({ step, surface }) => {
            const [action] = Object.keys(step);
            const value = step[action];
            const targets = value && typeof value === "object" && !Array.isArray(value) && LOCATOR_KEYS.some((k) => k in value);
            if (!tag || !targets || !surface || "surface" in value) return step;
            return { [action]: { ...value, surface: surfaceValue(surface) } };
          }),
        },
      ],
    };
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
    const nodes =
      surface.kind === "browser"
        ? await engine.execute(DESCRIBE, surface.name)
        : parsePageSource(await engine.pageSource(surface.name), surface.platform as any);
    current = { surface, nodes };
    return current;
  };

  // A `type` step into a password field keeps a variable, not the password
  // (ADR 01272). Names come from record's own eventsToSteps, fed one
  // navigate and one password input per field typed into.
  const passwordEvents: RecorderEvent[] = [];
  const passwordVariable = async (typed: any): Promise<string | null> => {
    const surface = active as EngineSurface | null;
    const keys = typeof typed === "object" && !Array.isArray(typed) ? typed.keys : typed;
    if (!surface || !hasText(keys)) return null;
    const criteria: any = {};
    for (const key of FIND_KEYS) if (typed?.[key] !== undefined) criteria[key] = typed[key];
    const browser = surface.kind === "browser";
    const field = await (Object.keys(criteria).length
      ? engine.find(criteria, surface.name).then((hits) => hits[0]?.password)
      : browser
        ? engine.execute(FOCUSED_PASSWORD, surface.name)
        : Promise.resolve(null)
    ).catch(() => null);
    if (!field) return null;
    const url = browser ? await engine.execute("return location.href;", surface.name).catch(() => "") : `app:${surface.name}`;
    passwordEvents.push(
      { type: "navigate", url: String(url), direct: true },
      { type: "input", locator: Object.keys(criteria).length ? criteria : { focused: JSON.stringify(field) }, value: "", password: true, field }
    );
    return String(eventsToSteps(passwordEvents).at(-1).type.keys).slice(1);
  };

  const nodeFor = (ref: string) =>
    (current && (findRef(current.nodes, ref) as any)) ?? refuse(`Couldn't find element \`${ref}\`: the screen changed. Call \`tree\` again.`);

  const ops: Record<string, (r: any) => Promise<any>> = {
    start: async ({ surface }) => {
      const step = { startSurface: surface };
      const normalized = validStep(step);
      current = null;
      const result = await engine.start(normalized.startSurface);
      noteStarted();
      if (result.status !== "PASS") refuse(result.description);
      kept.push({ step, surface: null });
      return { name: result.name };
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
      checkPattern(criteria.elementText);
      checkPattern(criteria.elementAria);
      const { surface, nodes } = await readTree(request.surface);
      const all: any[] = flatten(nodes);
      // The runner's find on the live surface (ADR 01271), mapped back to
      // tree nodes by bounds, and role where bounds tie. A match that isn't
      // a tree node (a bare wrapper) counts but returns no row.
      const hits = await engine.find(criteria, surface.name);
      const rows = new Set<any>();
      for (const hit of hits) {
        const boxed = all.filter((n) => sameBox(n.bounds, hit));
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
      const app = surface.kind === "app";
      const element: any = app
        ? { role: node.role, text: node.text || "", locators: appLocators(node, nodes) }
        : {
            tag: node.role,
            text: node.text || "",
            field: /^(input|textarea|select|textbox|searchbox|combobox)$/.test(node.role || ""),
            locators: node.locators || [],
          };
      // Each count is what the runner's find matches now (ADR 01271).
      for (const l of element.locators) {
        l.matches = (await engine.find(l.locator, surface.name).catch(() => [])).length;
      }
      const { locator, locators } = suggestUses(element);
      const url = app ? undefined : await engine.execute("return location.href;", surface.name);
      return { locator, locators, groups: actionsFor(element, locator, { surface: app ? "app" : "browser", url }) };
    },
    do: async ({ step, add = true }) => {
      const normalized = validStep(step);
      current = null;
      noteStepSurface(step);
      // Looked up before the step runs: typing Enter can leave the page.
      const variable = add && "type" in normalized ? await passwordVariable(normalized.type) : null;
      const result = await engine.run(normalized);
      noteStarted();
      noteStepSurface(step);
      // WARNING steps are kept on purpose: screenshot variation and recording staleness warn but still ran.
      if (result.status !== "PASS" && result.status !== "WARNING")
        refuse(`Couldn't run the step. ${sentence(result.description || "It failed")}`);
      // On a page, say where the step left it, so an agent can tell whether it navigated.
      let page = {};
      if (active?.kind === "browser") {
        const [url, title] = await engine
          .execute("return [location.href, document.title];", active.name)
          .catch(() => []);
        if (typeof url === "string") page = { url, title: title ?? "" };
      }
      if (!add) return { status: result.status, ...page };
      if (!variable) {
        kept.push({ step, surface: active });
        return { status: result.status, index: kept.length - 1, ...page };
      }
      const value = step.type;
      const keys = typeof value === "object" && !Array.isArray(value) ? { ...value, keys: masked(value.keys, variable) } : masked(value, variable);
      kept.push({ step: { ...step, type: keys }, surface: active });
      return { status: result.status, index: kept.length - 1, ...page, variables: [variable] };
    },
    steps: async () => buildSpec(),
    save: async ({ spec }) => {
      spec ??= buildSpec();
      const problem = saveProblem(spec);
      if (problem) refuse(problem);
      await fs.promises.mkdir(path.dirname(output), { recursive: true });
      // "wx" until this session has saved once: a file that appeared after the
      // start is never overwritten, but a later save rewrites its own.
      try {
        await fs.promises.writeFile(output, JSON.stringify(spec, null, 2) + "\n", { flag: wrote ? "w" : "wx" });
      } catch (error: any) {
        if (error?.code === "EEXIST") refuse(existsMessage(output));
        throw error;
      }
      wrote = true;
      return { output, steps: spec.tests.flatMap((t: any) => t?.steps || []).length, variables: passwordVariables(spec) };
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
          message: `Couldn't run \`${op}\`: it isn't an operation. Use \`start\`, \`tree\`, \`query\`, \`screenshot\`, \`suggest\`, \`do\`, \`steps\`, \`save\`, or \`close\`.`,
        });
      return answer(() => ops[op](request));
    },
    open: (url) =>
      answer(async () => {
        current = null;
        const result = await engine.openPage(url);
        noteStarted();
        if (result.status !== "PASS") refuse(result.description);
        kept.push({ step: { goTo: url }, surface: null });
        return { name: result.name };
      }),
  };
}
