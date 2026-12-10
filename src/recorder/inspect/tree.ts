// The inspector's element tree (ADR 01271): one shape for every surface.
import { XMLParser } from "fast-xml-parser";

export interface InspectNode {
  ref: string;
  role: string | null;
  name: string | null;
  text: string | null;
  id: string | null;
  testId: string | null;
  bounds: { x: number; y: number; width: number; height: number } | null;
  children: InspectNode[];
}

type Platform = "windows" | "mac" | "android" | "ios";

const nonEmpty = (value: any): string | null =>
  value === undefined || value === null || String(value) === "" ? null : String(value);

function boundsOf(a: Record<string, string>, platform: Platform): InspectNode["bounds"] {
  let n: number[] = [];
  if (platform === "android" && a.bounds) {
    const m = a.bounds.match(/^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/);
    if (m) n = [+m[1], +m[2], +m[3] - +m[1], +m[4] - +m[2]];
  } else if (a.x !== undefined) {
    n = [a.x, a.y, a.width, a.height].map(Number);
  } else if (a.BoundingRectangle) {
    // .NET Rect's string form: "x,y,width,height".
    n = a.BoundingRectangle.split(/[,\s]+/).map(Number);
  }
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v))) return null;
  const [x, y, width, height] = n;
  return { x, y, width, height };
}

// Per-platform attribute mapping (the ADR's table). The tag is the role where
// the driver's role attribute is missing or, on Mac2, numeric.
function fields(tag: string, a: Record<string, string>, platform: Platform) {
  switch (platform) {
    case "windows":
      return { role: tag, name: a.Name, text: a["Value.Value"] || a.Name, id: a.AutomationId };
    case "mac":
      return { role: tag, name: a.title || a.label, text: a.value, id: a.identifier };
    case "android":
      return { role: a.class || tag, name: a["content-desc"], text: a.text, id: a["resource-id"] };
    case "ios":
      return { role: a.type || tag, name: a.label, text: a.value, id: a.name };
  }
}

/**
 * Parses Appium's `getPageSource()` XML. The document root (the app's window,
 * Android's `hierarchy`, iOS's `AppiumAUT`) holds the returned top-level nodes.
 * Refs run `e1`, `e2`, … depth-first in document order.
 */
export function parsePageSource(xml: string, platform: Platform): InspectNode[] {
  const parsed = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "",
    preserveOrder: true,
    parseAttributeValue: false,
  }).parse(xml);
  let next = 0;
  const elements = (list: any[]) =>
    (list || []).filter((item) => {
      const tag = Object.keys(item).find((k) => k !== ":@");
      return tag && !tag.startsWith("?") && tag !== "#text";
    });
  const build = (item: any): InspectNode => {
    const tag = Object.keys(item).find((k) => k !== ":@")!;
    const f = fields(tag, item[":@"] || {}, platform);
    const node: InspectNode = {
      ref: `e${++next}`,
      role: nonEmpty(f.role),
      name: nonEmpty(f.name),
      text: nonEmpty(f.text),
      id: nonEmpty(f.id),
      testId: null,
      bounds: boundsOf(item[":@"] || {}, platform),
      children: [],
    };
    node.children = elements(item[tag]).map(build);
    return node;
  };
  const [root] = elements(parsed);
  if (!root) return [];
  const tag = Object.keys(root).find((k) => k !== ":@")!;
  return elements(root[tag]).map(build);
}

export function flatten(nodes: InspectNode[]): InspectNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}

export function findRef(nodes: InspectNode[], ref: string): InspectNode | null {
  return flatten(nodes).find((n) => n.ref === ref) || null;
}

/** The smallest node whose bounds contain the point; the deeper one on a tie. */
export function hitTest(nodes: InspectNode[], x: number, y: number): InspectNode | null {
  let best: InspectNode | null = null;
  for (const n of flatten(nodes)) {
    const b = n.bounds;
    if (!b || x < b.x || y < b.y || x >= b.x + b.width || y >= b.y + b.height) continue;
    if (!best || b.width * b.height <= best.bounds!.width * best.bounds!.height) best = n;
  }
  return best;
}

// Ancestors of `target`, root first, ending with the target itself.
function pathTo(nodes: InspectNode[], target: InspectNode): InspectNode[][] | null {
  for (const n of nodes) {
    if (n === target) return [nodes, [n]];
    const below = pathTo(n.children, target);
    if (below) return [nodes, [n], ...below];
  }
  return null;
}

/** Every app locator that finds `node`, with how many nodes each matches (ADR 01271). */
export function appLocators(
  node: InspectNode,
  nodes: InspectNode[]
): { kind: string; locator: Record<string, any>; matches: number }[] {
  const all = flatten(nodes);
  const count = (key: "id" | "name" | "text") => all.filter((n) => n[key] === node[key]).length;
  const found: { kind: string; locator: Record<string, any>; matches: number }[] = [];
  if (node.id) found.push({ kind: "elementId", locator: { elementId: node.id }, matches: count("id") });
  if (node.name) found.push({ kind: "elementAria", locator: { elementAria: node.name }, matches: count("name") });
  if (node.text) found.push({ kind: "elementText", locator: { elementText: node.text }, matches: count("text") });
  // UiAutomator2's accessibility id is content-desc; elsewhere it's the id.
  const android = /^android\./.test(node.role || "");
  const accessibilityKey = android ? "name" : "id";
  if (node[accessibilityKey])
    found.push({
      kind: "accessibilityId",
      locator: { selector: `~${node[accessibilityKey]}` },
      matches: count(accessibilityKey),
    });
  // pathTo yields [siblings, [node], siblings, [node], ...]; index each step
  // among its same-role siblings. `/*` is the page source's document root.
  const path = pathTo(nodes, node);
  if (path && path.every((_, i) => i % 2 === 0 || path[i][0].role)) {
    const steps: string[] = [];
    for (let i = 0; i < path.length; i += 2) {
      const n = path[i + 1][0];
      const same = path[i].filter((s) => s.role === n.role);
      steps.push(`${n.role}[${same.indexOf(n) + 1}]`);
    }
    found.push({ kind: "xpath", locator: { selector: `/*/${steps.join("/")}` }, matches: 1 });
  }
  return found;
}
