// What the recorder's inspector recommends for a picked element, and plain
// summaries of steps (ADR 01270).
//
// Shared by the CLI's editor page and the browser extension, which serialize
// these functions with `.toString()`. Each must stay self-contained: no
// imports, no references to module-level helpers.

export interface PickedElement {
  tag: string;
  text?: string;
  type?: string;
  value?: string;
  href?: string;
  field?: boolean;
  attributes?: Record<string, string>;
  locators: { kind: string; locator: Record<string, any>; matches: number }[];
}

export function suggestUses(element: PickedElement) {
  const RANK: Record<string, [string, string]> = {
    testId: ["Recommended", "Test IDs exist for testing and rarely change."],
    id: ["Good", "Stable unless the page generates IDs."],
    text: ["Readable", "Breaks when the wording changes, which a docs test may want to catch."],
    aria: ["Good", "The accessible name screen readers announce."],
    name: ["Good", "Form field names rarely change."],
    class: ["Fragile", "Styling classes change often."],
    css: ["Fragile", "Breaks when the page structure changes."],
  };
  const order = Object.keys(RANK);
  const locators = (element.locators || [])
    .filter((l) => RANK[l.kind])
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .map((l) => ({
      ...l,
      rating: RANK[l.kind][0],
      note:
        RANK[l.kind][1] +
        (l.matches > 1 ? ` Matches ${l.matches} elements, so Doc Detective uses the first.` : ""),
    }));
  const best = (locators.find((l) => l.matches === 1) || locators[0] || { locator: {} }).locator;
  const bestKind = (locators.find((l) => l.locator === best) || { kind: "" }).kind;
  const text = (element.text || "").trim();
  const slug =
    (text || element.tag || "element")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "element";

  const recommended = [
    {
      title: "Check it's on the page",
      why: "Fails the test if the element is missing, so the docs can't drift from the page.",
      step: { find: { ...best } },
    },
    element.field
      ? {
          title: "Type into it",
          why: "Types the field's current value. Change `keys` to what the docs tell readers to type.",
          step: { type: { keys: element.value || "text", ...best } },
        }
      : { title: "Click it", why: "Does what a reader does.", step: { click: { ...best } } },
  ];

  const more: { title: string; why: string; step: any }[] = [];
  if (text && bestKind !== "text" && text.length <= 80)
    more.push({
      title: "Check its text too",
      why: "Also fails if the wording changes.",
      step: { find: { ...best, elementText: text } },
    });
  more.push(
    {
      title: "Wait longer for it",
      why: "Waits up to 10 seconds instead of 5, for content that loads slowly.",
      step: { find: { ...best, timeout: 10000 } },
    },
    {
      title: "Scroll to it and click it in one step",
      why: "Moves the cursor to it first, which shows up in recordings.",
      step: { find: { ...best, moveTo: true, click: true } },
    },
    {
      title: "Screenshot only this element",
      why: "Saves a cropped image for the docs, and flags visual changes on later runs.",
      step: { screenshot: { path: `${slug}.png`, crop: { ...best } } },
    }
  );
  if (element.href && /^https?:/.test(element.href))
    more.push({
      title: "Check that the link works",
      why: "Fails if the link's URL doesn't respond with a success status.",
      step: { checkLink: element.href } as any,
    });

  return { locator: best, locators, recommended, more };
}

export function describeStep(step: any): string {
  const target = (t: any): string => {
    if (typeof t === "string") return `“${t}”`;
    if (!t || typeof t !== "object") return "the element";
    if (t.elementText) return `“${t.elementText}”`;
    if (t.elementTestId) return `test ID \`${t.elementTestId}\``;
    if (t.elementId) return `ID \`${t.elementId}\``;
    if (t.elementAria) return `label “${t.elementAria}”`;
    if (t.selector) return `\`${t.selector}\``;
    if (t.elementClass) return `class \`${[].concat(t.elementClass).join(" ")}\``;
    return "the element";
  };
  const KEYS: Record<string, string> = { $ENTER$: "Enter", $TAB$: "Tab", $ESCAPE$: "Escape" };
  const keys = (k: any): string =>
    ([] as string[])
      .concat(k)
      .map((part, i) =>
        KEYS[part]
          ? `${i ? "then " : ""}${KEYS[part]}`
          : part === "$PASSWORD"
            ? "the `PASSWORD` variable"
            : `“${part}”`
      )
      .join(", ");
  const action = Object.keys(step || {}).find((k) => !/^(stepId|description|variables|outputs)$/.test(k)) || "";
  const value = step && step[action];
  switch (action) {
    case "goTo":
      return `Go to ${typeof value === "string" ? value : value.url}`;
    case "click":
      return `Click ${target(value)}`;
    case "type":
      return typeof value === "object" && !Array.isArray(value)
        ? `Type ${keys(value.keys)}${Array.isArray(value.keys) && value.keys.length > 1 ? "," : ""} into ${target(value)}`
        : `Type ${keys(value)}`;
    case "find":
      return `Find ${target(value)}${value && value.click ? " and click it" : ""}`;
    case "screenshot":
      return "Take a screenshot";
    case "checkLink":
      return `Check the link ${typeof value === "string" ? value : value.url}`;
    default:
      return `${action || "Empty"} step`;
  }
}
