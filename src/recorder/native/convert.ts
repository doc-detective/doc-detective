// Native recorder events to the recorder's own events (ADR 01272): each
// element gets its locator the way the inspector picks one. The candidates rank as
// `suggest` ranks them, and the first that the runner's find matches exactly
// once, on the element itself, wins.
import { appLocators, flatten, type InspectNode } from "../inspect/tree.js";
import { suggestUses } from "../suggest.js";
import type { FoundElement } from "../inspect/engine.js";
import type { RecorderEvent, Locator } from "../steps.js";
import type { HelperEvent, NativeElement } from "./events.js";

export const STALE_NOTE = "Checked against the screen before this tap.";

export interface ConvertOptions {
  /** Every element the runner's find matches for this locator on the app's surface. */
  find: (locator: Locator) => Promise<FoundElement[]>;
  /** The surface's latest element tree, when known: it gives an element its XPath. */
  tree?: () => InspectNode[];
  /** The step's `surface`, when the test has more than one surface. */
  surface?: () => any;
  now?: () => number;
}

// Both sides come from the same parser, so their keys are in the same order.
const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
const sameBox = (b: NativeElement["bounds"], f: FoundElement) =>
  !!b && b.x === f.x && b.y === f.y && b.width === f.width && b.height === f.height;

/** Returns a function from one helper event to a RecorderEvent, or null for events that aren't steps. */
export function createEventConverter({ find, tree = () => [], surface, now = Date.now }: ConvertOptions) {
  // A field's locator, fixed at first sight: its text changes as the user types.
  const fieldLocators = new Map<string, Promise<Locator | null>>();
  // Each field's last recorded value, so a later edit clears it first.
  const known = new Map<string, string>();
  // A field's locator is fixed at first sight under this key. Fields sharing an id or name share
  // a slot; `find` still checks the locator on the live surface, so the worst case is a weaker
  // locator, never a step on the wrong element.
  const keyOf = (e: NativeElement) => e.id || e.name || `${e.role}@${e.bounds?.x},${e.bounds?.y}`;

  const locate = async (element: NativeElement, field: boolean): Promise<Locator | null> => {
    const nodes = tree();
    const all = flatten(nodes);
    const match =
      all.find((n) => n.role === element.role && n.id === element.id && n.name === element.name && same(n.bounds, element.bounds)) ||
      all.find((n) => n.role === element.role && n.id === element.id && n.name === element.name && (n.id || n.name));
    const node: InspectNode = match || { ...element, ref: "", testId: null, children: [] };
    // A node not in the tree has no XPath of its own.
    let candidates = match ? appLocators(node, nodes) : appLocators(node, [node]).filter((l) => l.kind !== "xpath");
    if (field) candidates = candidates.filter((l) => l.kind !== "elementText");
    // `suggest`'s ranking, without its own counts.
    const ranked = suggestUses({ role: node.role, text: node.text || "", locators: candidates.map((l) => ({ ...l, matches: 1 })) }).locators;
    if (!ranked.length) return null;
    let unique: Locator | null = null;
    let chosen: Locator | null = null;
    for (const { locator } of ranked) {
      const hits = await find(locator).catch(() => []);
      if (hits.length !== 1) continue;
      if (sameBox(element.bounds, hits[0])) {
        chosen = locator;
        break;
      }
      unique ??= locator;
    }
    // ponytail: when no unique match sits on the element's own box (a driver
    // reporting other pixels), the first unique one, else the best-ranked.
    const locator = chosen || unique || ranked[0].locator;
    const tag = surface?.();
    return tag ? { ...locator, surface: tag } : { ...locator };
  };
  const fieldLocator = (element: NativeElement) => {
    const key = keyOf(element);
    if (!fieldLocators.has(key)) fieldLocators.set(key, locate(element, true));
    return fieldLocators.get(key)!;
  };

  return async (event: HelperEvent): Promise<RecorderEvent | null> => {
    if (event.event === "click") {
      const at = now();
      const locator = await locate(event.element, false);
      if (!locator) return null;
      return { type: "click", locator, at, ...(event.stale ? { note: STALE_NOTE } : {}) };
    }
    if (event.event === "input") {
      const key = keyOf(event.element);
      // Windows edit controls can end their value with a line break.
      const value = event.password ? "" : event.value.replace(/[\r\n]+$/, "");
      // The value is already recorded: a key such as Return only added a
      // trailing line break, as in a macOS text view. No change, so no step.
      if (!event.password && known.get(key) === value) return null;
      const before = event.before ?? known.get(key)?.length ?? 0;
      if (!event.password) known.set(key, value);
      const locator = await fieldLocator(event.element);
      if (!locator) return null;
      if (event.password) {
        const { id, name } = event.element;
        return { type: "input", locator, value: "", password: true, field: { id, name }, before };
      }
      return { type: "input", locator, value, before };
    }
    if (event.event === "swipe") {
      const tag = surface?.();
      return { type: "swipe", direction: event.direction, distance: event.distance, ...(tag ? { surface: tag } : {}), at: now() };
    }
    if (event.event === "key") {
      const at = now();
      const e = event.element;
      const field = e && (fieldLocators.has(keyOf(e)) || /edit|text ?field|textbox|searchbox/i.test(e.role || ""));
      const locator = field ? await fieldLocator(e!) : null;
      return { type: "key", key: event.key, ...(locator ? { locator } : {}), at };
    }
    return null;
  };
}
