// The inspector's session core (ADR 01271): one request handler behind both
// front ends, the `--stdio` protocol and the Recorder window's `/api/inspect`.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { InspectEngine, EngineSurface } from "./engine.js";
import { parsePageSource, describePage, flatten, findRef, appLocators, appSelectors, LOCATOR_KEYS, type InspectNode } from "./tree.js";
import { suggestUses, actionsFor } from "../suggest.js";
import { saveProblem } from "../server.js";
import { validate } from "../../common/src/validate.js";
import { toEditorErrors } from "../../common/src/editor/model.js";

export type InspectResponse = { ok: true; result: any } | { ok: false; message: string };

export interface InspectSession {
  handle(request: any): Promise<InspectResponse>;
  // Opens Chrome on a page; the page joins the test as a `goTo` step.
  open(url: string): Promise<InspectResponse>;
  // The open surfaces, for the Recorder window's list. Not a protocol op.
  surfaces(): EngineSurface[];
}

const OPS = ["start", "tree", "query", "screenshot", "suggest", "do", "steps", "save", "close"];
const DESCRIBE = `return (${describePage.toString()})();`;

class Refusal extends Error {}
const refuse = (message: string): never => {
  throw new Refusal(message);
};
const sentence = (text: string) => String(text).trim().replace(/\.?$/, ".");

// The same whitespace and `/regex/` rules as `find`'s elementText.
function textMatches(value: string | null, wanted: string): boolean {
  const m = /^\/(.+)\/$/.exec(wanted);
  if (!m) return value !== null && value.replace(/\s+/g, " ").trim() === wanted.replace(/\s+/g, " ").trim();
  let pattern: RegExp;
  try {
    pattern = new RegExp(m[1]);
  } catch {
    return refuse(`Couldn't read \`${wanted}\` as a regular expression.`);
  }
  return value !== null && pattern.test(value);
}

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
      const { surface, nodes } = await readTree(request.surface);
      const all: any[] = flatten(nodes);
      let found = all;
      const { elementText, elementId, elementTestId, elementAria, elementClass, selector } = request;
      if (elementText !== undefined) found = found.filter((n) => textMatches(n.text, elementText));
      if (elementId !== undefined) found = found.filter((n) => n.id === elementId);
      if (elementTestId !== undefined) found = found.filter((n) => n.testId === elementTestId);
      if (elementAria !== undefined) found = found.filter((n) => textMatches(n.name, elementAria));
      if (elementClass !== undefined) {
        // ponytail: browser nodes carry at most three classes (their class
        // locator), so a fourth class never matches. Apps have no classes.
        const wanted = [elementClass].flat();
        found = found.filter((n) => {
          const classes = n.locators?.find((l: any) => l.kind === "class")?.locator.elementClass || [];
          return wanted.every((c: string) => classes.includes(c));
        });
      }
      if (selector !== undefined) {
        if (surface.kind === "browser") {
          // ponytail: the page's matches map back to tree nodes by role and
          // bounds; a match that isn't a tree node (a bare wrapper) drops out.
          const rects: any[] =
            (await engine.execute(
              `return Array.from(document.querySelectorAll(${JSON.stringify(selector)})).map((el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), role: el.getAttribute("role") || el.tagName.toLowerCase() }; });`,
              surface.name
            )) || [];
          const key = (b: any, role: any) => `${role}|${b?.x}|${b?.y}|${b?.width}|${b?.height}`;
          const keys = new Set(rects.map((r) => key(r, r.role)));
          found = found.filter((n) => keys.has(key(n.bounds, n.role)));
        } else {
          // ponytail: apps match `~id` and the XPath `suggest` builds; other
          // XPath would need the driver's own find.
          const selectors = appSelectors(nodes);
          found = found.filter((n) => selectors.get(n)?.includes(selector));
        }
      }
      return found.map(({ locators: _l, children: _c, ...element }) => ({ ref: element.ref, matches: found.length, element }));
    },
    screenshot: async ({ surface }) => {
      const target = surfaceNamed(surface);
      shots ??= fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "dd-inspect-"));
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
      const { locator, locators } = suggestUses(element);
      const url = app ? undefined : await engine.execute("return location.href;", surface.name);
      return { locator, locators, groups: actionsFor(element, locator, { surface: app ? "app" : "browser", url }) };
    },
    do: async ({ step, add = true }) => {
      const normalized = validStep(step);
      current = null;
      const result = await engine.run(normalized);
      noteStarted();
      noteStepSurface(step);
      if (result.status !== "PASS" && result.status !== "WARNING")
        refuse(`Couldn't run the step. ${sentence(result.description || "It failed")}`);
      if (!add) return { status: result.status };
      kept.push({ step, surface: active });
      return { status: result.status, index: kept.length - 1 };
    },
    steps: async () => buildSpec(),
    save: async ({ spec }) => {
      spec ??= buildSpec();
      const problem = saveProblem(spec);
      if (problem) refuse(problem);
      await fs.promises.mkdir(path.dirname(output), { recursive: true });
      await fs.promises.writeFile(output, JSON.stringify(spec, null, 2) + "\n");
      return { output, steps: spec.tests.flatMap((t: any) => t?.steps || []).length };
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
