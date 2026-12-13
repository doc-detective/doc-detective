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
      // NovaWindows tags elements with their ControlType and emits no value;
      // other UIA drivers may.
      return {
        role: tag || a.LocalizedControlType,
        name: a.Name,
        text: a["Value.Value"] || a.Value || a.Name,
        id: a.AutomationId,
      };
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

/**
 * The tree for a browser page. Runs in the page: callers pass it to
 * `runner.execute`, which serializes it, so it must stay self-contained.
 *
 * Keeps visible elements that are interactive or hold text of their own, and
 * nests each under its nearest kept ancestor; wrappers that are neither drop
 * out. Each node also carries `locators`, built like the capture script's
 * `pick()` (capture.ts) so `suggestUses` rates them.
 */
/* c8 ignore start - runs only inside the browser; test/inspect-page-e2e.test.js exercises it in Chrome. */
export function describePage(): any[] {
  const INTERACTIVE = "a,button,input,select,textarea,[role],[onclick],[tabindex]";
  const quote = (value: string) => JSON.stringify(value);
  const normalize = (text: string) => (text || "").replace(/\s+/g, " ").trim();
  const count = (selector: string) => {
    try {
      return document.querySelectorAll(selector).length;
    } catch {
      return 0;
    }
  };
  // Same as capture.ts: innermost elements whose whole normalized text matches.
  const textMatches = (text: string): Node[] => {
    if (text.includes('"') && text.includes("'")) return [];
    const lit = text.includes('"') ? `'${text}'` : `"${text}"`;
    const cond = `normalize-space(.)=${lit}`;
    const result = document.evaluate(
      `//body//*[${cond} and not(.//*[${cond}])]`,
      document,
      null,
      XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
      null
    );
    const nodes: Node[] = [];
    for (let i = 0; i < result.snapshotLength; i++) nodes.push(result.snapshotItem(i)!);
    return nodes;
  };
  const cssPath = (el: Element): string => {
    const parts: string[] = [];
    let node: Element | null = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      if (node.id && count(`#${CSS.escape(node.id)}`) === 1) {
        parts.unshift(`#${CSS.escape(node.id)}`);
        break;
      }
      const tag = node.tagName.toLowerCase();
      const parent: Element | null = node.parentElement;
      const siblings = parent ? Array.from(parent.children).filter((c) => c.tagName === node!.tagName) : [];
      parts.unshift(siblings.length > 1 ? `${tag}:nth-of-type(${siblings.indexOf(node) + 1})` : tag);
      if (count(parts.join(" > ")) === 1) break;
      node = parent;
    }
    return parts.join(" > ");
  };
  // Same as capture.ts's `frameSelector`, so the tree's `frame` is the one a
  // recorded step takes (ADR 01289). Both run serialized in the page, so
  // neither can import the other; test/recorder-e2e.test.js checks they agree.
  const frameSelector = (f: Element): string => {
    const tag = f.tagName.toLowerCase();
    const tries = [f.id ? `#${CSS.escape(f.id)}` : ""].concat(
      ["name", "title", "src"].map((a) => (f.getAttribute(a) ? `${tag}[${a}=${quote(f.getAttribute(a)!)}]` : ""))
    );
    return tries.find((t) => t && count(t) === 1) || cssPath(f);
  };
  const candidates = (el: Element) => {
    const found: { kind: string; locator: Record<string, any>; matches: number }[] = [];
    const tag = el.tagName.toLowerCase();
    const testId = el.getAttribute("data-testid");
    if (testId)
      found.push({ kind: "testId", locator: { elementTestId: testId }, matches: count(`[data-testid=${quote(testId)}]`) });
    if (el.id) found.push({ kind: "id", locator: { elementId: el.id }, matches: count(`#${CSS.escape(el.id)}`) });
    const text = normalize((el as HTMLElement).innerText || "");
    if (text && text.length <= 60) {
      const matches = textMatches(text);
      // `suggest` recounts with the runner's find, which also matches
      // rendered text such as CSS `text-transform`'s (ADR 01271).
      found.push({ kind: "text", locator: { elementText: text }, matches: matches.some((m) => m === el || el.contains(m)) ? matches.length : 0 });
    }
    const aria = el.getAttribute("aria-label");
    if (aria) found.push({ kind: "aria", locator: { elementAria: aria }, matches: count(`[aria-label=${quote(aria)}]`) });
    const name = el.getAttribute("name");
    if (name) {
      const selector = `${tag}[name=${quote(name)}]`;
      found.push({ kind: "name", locator: { selector }, matches: count(selector) });
    }
    const classes = Array.from(el.classList)
      .filter((c) => /^[A-Za-z_-][\w-]*$/.test(c))
      .slice(0, 3);
    if (classes.length)
      found.push({ kind: "class", locator: { elementClass: classes }, matches: count(`.${classes.join(".")}`) });
    const path = cssPath(el);
    found.push({ kind: "css", locator: { selector: path }, matches: count(path) });
    return found;
  };
  const accessibleName = (el: Element, text: string): string | null => {
    const labelledBy = (el.getAttribute("aria-labelledby") || "")
      .split(/\s+/)
      .map((id) => normalize(document.getElementById(id)?.textContent || ""))
      .filter(Boolean)
      .join(" ");
    const label = el.id ? document.querySelector(`label[for=${quote(el.id)}]`) : null;
    return (
      el.getAttribute("aria-label") ||
      labelledBy ||
      el.getAttribute("alt") ||
      el.getAttribute("title") ||
      normalize((label && label.textContent) || "") ||
      text ||
      null
    );
  };
  let next = 0;
  const walk = (el: Element): any[] => {
    // No client rects means display: none here or above.
    if (!el.getClientRects().length) return [];
    const style = getComputedStyle(el);
    const iframe = /^i?frame$/i.test(el.tagName);
    const ownText = !iframe && Array.from(el.childNodes).some((c) => c.nodeType === 3 && /\S/.test(c.textContent || ""));
    const keep = (iframe || el.matches(INTERACTIVE) || ownText) && style.visibility !== "hidden";
    if (!keep) return Array.from(el.children).flatMap(walk);
    const r = el.getBoundingClientRect();
    if (iframe) {
      // The caller reads the frame's own document through WebDriver, which
      // crosses origins: `inner` is the `frame` that enters it, and `offset`
      // where its content starts on this page.
      return [
        {
          ref: `e${++next}`,
          role: "iframe",
          name: accessibleName(el, ""),
          text: null,
          id: el.id || null,
          testId: el.getAttribute("data-testid") || null,
          bounds: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
          children: [],
          locators: candidates(el),
          inner: frameSelector(el),
          offset: {
            x: r.x + el.clientLeft + (parseFloat(style.paddingLeft) || 0),
            y: r.y + el.clientTop + (parseFloat(style.paddingTop) || 0),
          },
        },
      ];
    }
    const text = normalize(el.textContent || "").slice(0, 200);
    const node = {
      ref: `e${++next}`,
      role: el.getAttribute("role") || el.tagName.toLowerCase(),
      name: accessibleName(el, text),
      text: text || null,
      id: el.id || null,
      testId: el.getAttribute("data-testid") || null,
      bounds: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
      children: [] as any[],
      locators: candidates(el),
    };
    node.children = Array.from(el.children).flatMap(walk);
    return [node];
  };
  return Array.from(document.body.children).flatMap(walk);
}
/* c8 ignore stop */

export function flatten(nodes: InspectNode[]): InspectNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}

export function findRef(nodes: InspectNode[], ref: string): InspectNode | null {
  return flatten(nodes).find((n) => n.ref === ref) || null;
}

/** The smallest node whose bounds contain the point; on equal area, the later one in depth-first order (so the deeper one when the bounds are the same). */
export function hitTest(nodes: InspectNode[], x: number, y: number): InspectNode | null {
  let best: InspectNode | null = null;
  for (const n of flatten(nodes)) {
    const b = n.bounds;
    if (!b || x < b.x || y < b.y || x >= b.x + b.width || y >= b.y + b.height) continue;
    if (!best || b.width * b.height <= best.bounds!.width * best.bounds!.height) best = n;
  }
  return best;
}

// Step keys that point a step at an element, so a step can name its surface.
export const LOCATOR_KEYS = ["elementText", "elementId", "elementTestId", "elementAria", "elementClass", "elementAttribute", "selector", "crop"];

// UiAutomator2's accessibility id is content-desc; elsewhere it's the id.
const accessibilityKey = (node: InspectNode): "id" | "name" => (/^android\./.test(node.role || "") ? "name" : "id");

// Every node's XPath, in one walk: each step indexed among its same-role
// siblings, under `/*`, the page source's document root. A node with a
// roleless ancestor (or no role) has none.
function appXpaths(nodes: InspectNode[], prefix = "/*", into = new Map<InspectNode, string>()): Map<InspectNode, string> {
  const seen: Record<string, number> = {};
  for (const n of nodes) {
    if (!n.role) continue;
    seen[n.role] = (seen[n.role] || 0) + 1;
    const xpath = `${prefix}/${n.role}[${seen[n.role]}]`;
    into.set(n, xpath);
    appXpaths(n.children, xpath, into);
  }
  return into;
}

/** Every app node's `selector` locators (`~id`, then XPath), from one walk of the tree. */
export function appSelectors(nodes: InspectNode[]): Map<InspectNode, string[]> {
  const xpaths = appXpaths(nodes);
  const out = new Map<InspectNode, string[]>();
  for (const n of flatten(nodes)) {
    const id = n[accessibilityKey(n)];
    const list = [...(id ? [`~${id}`] : []), ...(xpaths.has(n) ? [xpaths.get(n)!] : [])];
    if (list.length) out.set(n, list);
  }
  return out;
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
  const key = accessibilityKey(node);
  if (node[key]) found.push({ kind: "accessibilityId", locator: { selector: `~${node[key]}` }, matches: count(key) });
  const xpath = appXpaths(nodes).get(node);
  if (xpath) found.push({ kind: "xpath", locator: { selector: xpath }, matches: 1 });
  return found;
}
