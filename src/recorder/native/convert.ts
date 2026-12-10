// Native recorder events to the recorder's own events (ADR 01272): each
// element gets the locator `inspect` recommends, so `eventsToSteps` writes the
// same steps for an app as the inspector would.
import { appLocators, flatten, type InspectNode } from "../inspect/tree.js";
import { suggestUses } from "../suggest.js";
import type { RecorderEvent, Locator } from "../steps.js";
import type { HelperEvent, NativeElement } from "./events.js";

export const STALE_NOTE = "Checked against the screen before this tap.";

export interface ConvertOptions {
  /** The surface's latest element tree, for match counts. Empty when unknown. */
  tree: () => InspectNode[];
  /** The step's `surface`, when the test has more than one surface. */
  surface?: () => any;
  now?: () => number;
}

const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);

/** Returns a function from one helper event to a RecorderEvent, or null for events that aren't steps. */
export function createEventConverter({ tree, surface, now = Date.now }: ConvertOptions) {
  // A field's locator, fixed at first sight: its text changes as the user types.
  const fieldLocators = new Map<string, Locator | null>();
  // Each field's last recorded value, so a later edit clears it first.
  const known = new Map<string, string>();
  const keyOf = (e: NativeElement) => e.id || e.name || `${e.role}@${e.bounds?.x},${e.bounds?.y}`;

  const locate = (element: NativeElement, field: boolean): Locator | null => {
    const nodes = tree();
    const all = flatten(nodes);
    const match =
      all.find((n) => n.role === element.role && n.id === element.id && n.name === element.name && same(n.bounds, element.bounds)) ||
      all.find((n) => n.role === element.role && n.id === element.id && n.name === element.name && (n.id || n.name));
    const node: InspectNode = match || { ...element, ref: "", testId: null, children: [] };
    // A node not in the tree has no XPath of its own.
    let locators = match ? appLocators(node, nodes) : appLocators(node, [...nodes, node]).filter((l) => l.kind !== "xpath");
    if (field) locators = locators.filter((l) => l.kind !== "elementText");
    if (!locators.length) return null;
    const { locator } = suggestUses({ role: node.role, text: node.text || "", locators });
    const tag = surface?.();
    return tag ? { ...locator, surface: tag } : locator;
  };
  const fieldLocator = (element: NativeElement) => {
    const key = keyOf(element);
    if (!fieldLocators.has(key)) fieldLocators.set(key, locate(element, true));
    return fieldLocators.get(key)!;
  };

  return (event: HelperEvent): RecorderEvent | null => {
    if (event.event === "click") {
      const locator = locate(event.element, false);
      if (!locator) return null;
      return { type: "click", locator, at: now(), ...(event.stale ? { note: STALE_NOTE } : {}) };
    }
    if (event.event === "input") {
      const locator = fieldLocator(event.element);
      if (!locator) return null;
      const key = keyOf(event.element);
      const before = event.before ?? known.get(key)?.length ?? 0;
      if (event.password) {
        const { id, name } = event.element;
        return { type: "input", locator, value: "", password: true, field: { id, name }, before };
      }
      // Windows edit controls can end their value with a line break.
      const value = event.value.replace(/[\r\n]+$/, "");
      known.set(key, value);
      return { type: "input", locator, value, before };
    }
    if (event.event === "key") {
      const e = event.element;
      const field = e && (fieldLocators.has(keyOf(e)) || /edit|text ?field|textbox|searchbox/i.test(e.role || ""));
      const locator = field ? fieldLocator(e!) : null;
      return { type: "key", key: event.key, ...(locator ? { locator } : {}), at: now() };
    }
    return null;
  };
}
