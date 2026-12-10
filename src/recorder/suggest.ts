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
    text: ["Readable", "Breaks when the wording changes. A docs test often wants that."],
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
  return { locator: best, locators };
}

export interface InspectorAction {
  id: string;
  action: string;
  title: string;
  why: string;
  step: any;
  recommended?: boolean;
  unavailable?: string;
  needs?: "target";
}

/**
 * Every step action the inspector offers, grouped, built around the chosen
 * locator (ADR 01270). `element` is null before anything is picked; `extras`
 * carries the page URL and a picked drag-and-drop target.
 */
export function actionsFor(
  element: PickedElement | null,
  locator: Record<string, any> | null,
  extras: { url?: string; target?: Record<string, any> } = {}
): { name: string; actions: InspectorAction[] }[] {
  const L = { ...(locator || {}) };
  const text = ((element && element.text) || "").trim();
  const slug =
    (text || (element && element.tag) || "element")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "element";
  const attributes = (element && element.attributes) || {};
  const attribute = Object.keys(attributes).find((k) => !/^(id|class|data-testid|name|href|style)$/.test(k));
  const isLink = !!(element && element.href && /^https?:/.test(element.href));
  const isFile = !!(element && element.tag === "input" && element.type === "file");

  // [id, action, title, why, step or unavailable reason, flags]
  type Row = [string, string, string, string, any, { el?: boolean; rec?: boolean; needs?: "target" }?];
  const groups: [string, Row[]][] = [
    [
      "Check",
      [
        ["find", "find", "Check it's on the page", "Fails the test if the element is missing, so the docs can't drift from the page.", { find: L }, { el: true, rec: true }],
        ["findText", "find", "Check its text", "Also fails if the wording changes.", text ? { find: { ...L, elementText: text } } : "It has no text.", { el: true }],
        ["findAttribute", "find", "Check an attribute", "Checks state the page shows, such as `type` or `aria-expanded`.", attribute ? { find: { ...L, elementAttribute: { [attribute]: attributes[attribute] } } } : "It has no attributes to check.", { el: true }],
        ["findWait", "find", "Wait longer for it", "Waits up to 10 seconds instead of 5, for content that loads slowly.", { find: { ...L, timeout: 10000 } }, { el: true }],
      ],
    ],
    [
      "Act on it",
      [
        ["click", "click", "Click it", "Does what a reader does.", { click: L }, { el: true, rec: !(element && element.field) }],
        ["rightClick", "click", "Right-click it", "Opens the element's context menu.", { click: { ...L, button: "right" } }, { el: true }],
        ["hold", "click", "Press and hold", "Holds the mouse button down for one second.", { click: { ...L, duration: 1000 } }, { el: true }],
        ["dragAndDrop", "dragAndDrop", "Drag it to another element", "Drags it and drops it on a second element you pick.", extras.target ? { dragAndDrop: { source: L, target: { ...extras.target } } } : null, { el: true, needs: extras.target ? undefined : "target" }],
        ["scrollTo", "find", "Scroll to it", "Brings it into view and moves the cursor there.", { find: { ...L, moveTo: true } }, { el: true }],
        ["swipe", "swipe", "Swipe the page", "Scrolls like a finger on a touch screen.", { swipe: "up" }],
        ["type", "type", "Type into it", "Types the field's current value. Change `keys` to what the docs tell readers to type.", element && element.field ? { type: { keys: element.value || "text", ...L } } : "Text fields only.", { el: true, rec: !!(element && element.field) }],
        ["upload", "upload", "Upload a file", "Sets the file input's files without opening the file dialog.", isFile ? { upload: { ...L, path: "file.pdf" } } : "File inputs only.", { el: true }],
      ],
    ],
    [
      "Capture for the docs",
      [
        ["screenshot", "screenshot", "Screenshot it", "Saves a cropped image for the docs, and flags visual changes on later runs.", { screenshot: { path: `${slug}.png`, crop: L } }, { el: true, rec: true }],
        ["screenshotPage", "screenshot", "Screenshot the page", "Saves what the reader sees.", { screenshot: "page.png" }],
        ["outline", "annotate", "Highlight it", "Draws an outline that stays for the next screenshots.", { annotate: { add: [{ outline: L }] } }, { el: true }],
        ["callout", "annotate", "Add a callout", "Points at it with a label in screenshots.", { annotate: { add: [{ callout: L, label: text || "Look here" }] } }, { el: true }],
        ["blur", "annotate", "Blur it", "Hides private content in screenshots and videos.", { annotate: { add: [{ blur: L }] } }, { el: true }],
        ["record", "record", "Record a video", "Records the steps that follow until a `stopRecord` step.", { record: "recording.mp4" }],
        ["stopRecord", "stopRecord", "Stop recording", "Ends the video a `record` step started.", { stopRecord: true }],
      ],
    ],
    [
      "Page and session",
      [
        ["goTo", "goTo", "Open this page", "Starts the test on this page.", extras.url ? { goTo: extras.url } : "Open a page first."],
        ["checkLink", "checkLink", "Check that the link works", "Fails if the link's URL doesn't respond with a success status.", isLink ? { checkLink: element!.href } : "Links only.", { el: true }],
        ["saveState", "saveState", "Save sign-in state", "Saves cookies and storage so later tests start signed in.", { saveState: "auth.json" }],
        ["loadState", "loadState", "Load sign-in state", "Restores the cookies and storage a `saveState` step saved.", { loadState: "auth.json" }],
        ["saveCookie", "saveCookie", "Save a cookie", "Saves one cookie for later tests.", { saveCookie: "session" }],
        ["loadCookie", "loadCookie", "Load a cookie", "Restores a cookie a `saveCookie` step saved.", { loadCookie: "session" }],
        ["mockRequest", "mockRequest", "Fake a request", "Answers matching requests with fixed data, so the page is predictable.", { mockRequest: { url: "**/api/*", response: { body: {} } } }],
        ["runBrowserScript", "runBrowserScript", "Run a script in the page", "Runs JavaScript in the page and can save what it returns.", { runBrowserScript: "return document.title;" }],
      ],
    ],
    [
      "Beyond the browser",
      [
        ["runShell", "runShell", "Run a command", "Runs a terminal command and can check its output.", { runShell: { command: "echo", args: ["ready"] } }],
        ["runCode", "runCode", "Run code", "Runs a JavaScript, Python, or Bash snippet.", { runCode: { language: "javascript", code: "console.log('ready');" } }],
        ["httpRequest", "httpRequest", "Call an API", "Sends a request and checks the status and response.", { httpRequest: { url: "https://api.example.com/", method: "get" } }],
        ["checkFile", "checkFile", "Check a file", "Checks that a file exists, such as a download.", { checkFile: "download.csv" }],
        ["loadVariables", "loadVariables", "Load variables", "Reads variables from a `.env` file.", { loadVariables: ".env" }],
        ["includeSteps", "includeSteps", "Include steps", "Runs steps shared from another file.", { includeSteps: "shared.spec.json" }],
        ["startSurface", "startSurface", "Open an app", "Starts another surface, such as a desktop or mobile app, for a mixed test.", { startSurface: { app: "notes" } }],
        ["closeSurface", "closeSurface", "Close an app", "Closes a surface this test opened.", { closeSurface: { app: "notes" } }],
        ["wait", "wait", "Pause", "Waits a fixed time before the next step.", { wait: 1000 }],
      ],
    ],
  ];

  return groups.map(([name, rows]) => ({
    name,
    actions: rows.map(([id, action, title, why, built, flags = {}]) => {
      const out: InspectorAction = { id, action, title, why, step: null };
      if (flags.el && !element) out.unavailable = "Pick an element first.";
      else if (typeof built === "string") out.unavailable = built;
      else {
        out.step = built;
        if (flags.rec) out.recommended = true;
        if (flags.needs) out.needs = flags.needs;
      }
      return out;
    }),
  }));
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
