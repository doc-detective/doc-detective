// Turn raw recorder events into Doc Detective v3 steps (ADR 01288).
//
// Shared by the `record` CLI command and the browser extension. The extension
// build serializes this function with `.toString()`, so it must stay
// self-contained: no imports, no references to module-level helpers.

export type Locator = Record<string, string>;

// Every event may carry `at`, the page's Date.now() when it happened.
export type RecorderEvent = (
  // `direct`: the page wasn't opened from another page (address bar, reload,
  // back/forward), so no recorded click or key caused it. `newTab`: the first
  // page of a tab the user opened, not one a recorded click or script opened, and
  // that tab's blank page before it.
  | { type: "navigate"; url: string; direct?: boolean; newTab?: boolean }
  | { type: "click"; locator: Locator }
  // `before`: how many characters the field held before this edit. `field`:
  // a password field's id and name, which name its variable (ADR 01272).
  | {
      type: "input";
      locator: Locator;
      value: string;
      password?: boolean;
      before?: number;
      field?: { id?: string | null; name?: string | null };
    }
  // No locator: the key went to something other than a text field.
  | { type: "key"; key: string; locator?: Locator }
  // A drag on an app surface (ADR 01287): the finger's direction, and its
  // travel as a fraction of the surface.
  | { type: "swipe"; direction: string; distance: number; surface?: any }
  // A step run from the Recorder window chose its own `surface` (ADR 01289),
  // so the next step names its tab even if it's the one before.
  | { type: "surface" }
  // The event's `tab` closed: a `closeSurface` step closes it, and later steps count tabs, as the runner does, without it.
  | { type: "close" }
  | { type: "closing" }
) & {
  at?: number;
  // On a click or Enter: whether its target navigates by itself (a link, a
  // form submit). Set by the capture alongside `at`.
  navigates?: boolean;
  // Becomes the step's `description`.
  note?: string;
  // Inside an iframe (ADR 01289): the iframe selectors from outer to inner, as
  // the runner's `frame` takes them. The step carries it next to its locator.
  frame?: string | string[];
  // The tab it happened in (ADR 01289): an index in the order the recording
  // first saw each tab, kept when a tab closes (a `close` event marks it). Absent is the first tab.
  tab?: number;
};

export function eventsToSteps(events: RecorderEvent[]): any[] {
  const SPECIAL: Record<string, string> = {
    Enter: "$ENTER$",
    Tab: "$TAB$",
    Escape: "$ESCAPE$",
  };
  const steps: any[] = [];
  // A navigate within this long of a click or an Enter that navigates, with
  // nothing in between, is that interaction's result, so replay doesn't need
  // its goTo.
  const CAUSE_MS = 10000;
  let seenNavigate = false;
  // Per tab (ADR 01289), the click or Enter that may have caused the tab's next navigate: a
  // navigation lands in the tab its cause happened in, so another tab's can't take it.
  const causes: Record<number, { at?: number; navigates?: boolean } | null> = {};
  // The open `type` step, the field it belongs to, and the keys that delete
  // what the field held first, so later input into the same field replaces
  // its value instead of adding a step.
  let typing: { step: any; field: string; clear: string[] } | null = null;
  // Password variables (ADR 01272): the first field types $PASSWORD, later
  // ones a name from the field. A field is its locator and frame on one page
  // in one tab. Events before a tab's first navigate share page "", which is
  // one page: every page load records a navigate first.
  const variables: Record<string, string> = {};
  const taken: Record<string, boolean> = {};
  const variableFor = (event: any) => {
    const key = JSON.stringify([tabUrl[event.tab || 0] ?? "", event.tab || 0, event.frame ?? null, event.locator]);
    if (variables[key]) return variables[key];
    let base = "PASSWORD";
    if (Object.keys(variables).length) {
      const id = String(event.field?.id || "").replace(/^.*:id\//, "");
      const words = (id && !/^\d+$/.test(id) ? id : String(event.field?.name || ""))
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .replace(/[^A-Za-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .toUpperCase();
      if (words) base = words.includes("PASSWORD") ? words : `${words}_PASSWORD`;
      if (/^\d/.test(base)) base = `FIELD_${base}`;
    }
    let name = base;
    for (let i = 2; taken[name]; i++) name = `${base}_${i}`;
    taken[name] = true;
    return (variables[key] = name);
  };

  // An event's locator, with its `frame` when it happened inside an iframe.
  const where = (event: any) => event.locator && (event.frame ? { ...event.locator, frame: event.frame } : event.locator);
  // Tabs (ADR 01289): each step's tab, and the URL that tab showed then, for
  // the `surface` added once the steps are built.
  // `urls` is every open tab's URL then, to tell tabs whose URLs look the same apart. `index`
  // is the tab's position among the tabs still open, as the runner counts them.
  const tabOf = new Map<any, { tab: number; index: number; url?: string; urls?: Record<number, string> }>();
  const tabUrl: Record<number, string> = {};
  // Tabs replay has open: the first, and each one a step opens (its first page load follows a
  // recorded click or script, or a `goTo` with `newTab`). A blank tab the page opened is one, since
  // replay's same step opens it. A blank tab the user opened (`newTab`) that never loads a page isn't.
  const open: number[] = [0];
  let current: { tab: number; url?: string } = { tab: 0 };
  const push = (step: any) =>
    (tabOf.set(step, { ...current, index: open.filter((o) => o < current.tab).length, urls: { ...tabUrl } }), steps.push(step));
  // Where a `surface` event was: the active tab is unknown from there.
  const UNKNOWN = {};
  // A field is its locator in one tab.
  const fieldOf = (event: any) => JSON.stringify(where(event)) + "@" + (event.tab || 0);

  // Tabs whose page called `window.close()`, and when: replay's same action closes them too. The
  // capture reports only a call the browser accepted. It counts only when the tab's `close` follows
  // the call, within a second, with no event from the tab between. Without both times, it counts.
  const closing = new Map<number, number | undefined>();
  // When each tab showed its blank first page (`about:blank`), before any page loaded in it.
  const blankAt: Record<number, number | undefined> = {};
  for (const event of events || []) {
    current = { tab: event.tab || 0, url: tabUrl[event.tab || 0] };
    if (event.type === "closing") {
      closing.set(current.tab, event.at);
      continue;
    }
    if (event.type !== "close") closing.delete(current.tab);
    if (event.type === "close") {
      const asked = closing.get(current.tab);
      const selfClosed =
        closing.has(current.tab) && (asked === undefined || event.at === undefined || (event.at >= asked && event.at - asked < 1000));
      // The page closed it: a `closeSurface` could close another tab with the same URL. Any other
      // close is the user's, from the browser, and replays as a `closeSurface` named as the tab was.
      // A tab no step opened has nothing to close on replay.
      if (!selfClosed && open.includes(current.tab)) push({ closeSurface: true });
      causes[current.tab] = null;
      typing = null;
      if (open.includes(current.tab)) open.splice(open.indexOf(current.tab), 1);
      delete tabUrl[current.tab];
    } else if (event.type === "navigate" && current.tab > 0 && current.url === undefined && /^about:/.test(event.url)) {
      // A tab's blank first page is no step: note when it showed, to tell the opening action's
      // own load from one the user starts later from the address bar.
      if (!(current.tab in blankAt)) blankAt[current.tab] = event.at;
      if (!event.newTab && !open.includes(current.tab)) open.push(current.tab);
    } else if (event.type === "navigate") {
      const opening = current.tab > 0 && current.url === undefined;
      tabUrl[current.tab] = event.url;
      if (opening && !open.includes(current.tab)) open.push(current.tab);
      // A tab the user opened replays as a `goTo` that opens a new tab.
      if (opening && event.newTab) {
        push({ goTo: { url: event.url, newTab: true } });
        seenNavigate = true;
        causes[current.tab] = null;
        typing = null;
        continue;
      }
      // A blank tab's first page, typed into the address bar (no referrer) a second or more after
      // the tab showed blank, isn't the opening action's: it replays as a `goTo` in that tab.
      const blank = blankAt[current.tab];
      if (opening && event.direct && blank !== undefined && event.at !== undefined && event.at - blank >= 1000) {
        push({ goTo: event.url });
        seenNavigate = true;
        causes[current.tab] = null;
        typing = null;
        continue;
      }
      // Any other tab's first page load is the click or script that opened it.
      if (opening) continue;
      // Events with neither `navigates` nor `at` (lists recorded before
      // either existed) keep the old rule: any click or Enter is a cause.
      const cause = causes[current.tab];
      const canCause = cause && (cause.navigates || (cause.navigates == null && cause.at == null));
      const caused =
        canCause && !event.direct && (cause!.at == null || event.at == null || event.at - cause!.at <= CAUSE_MS);
      if (!seenNavigate || !caused) push({ goTo: event.url });
      seenNavigate = true;
      causes[current.tab] = null;
      typing = null;
    } else if (event.type === "click") {
      const click = { click: { ...where(event) } };
      push(event.note ? { description: event.note, ...click } : click);
      causes[current.tab] = event;
      typing = null;
    } else if (event.type === "input") {
      const field = fieldOf(event);
      if (!typing || typing.field !== field) {
        // `type` clicks the field, so the caret can land anywhere: one Delete
        // and one Backspace per character empties it.
        const n = event.before || 0;
        const clear = [...Array(n).fill("$DELETE$"), ...Array(n).fill("$BACKSPACE$")];
        typing = { step: { type: { ...where(event) } }, field, clear };
        push(typing.step);
      }
      // Typed text with a `$` goes in as separate entries, each `$` alone, so
      // replay can't read `$HOME$` as a key or `$PATH` as a variable.
      const text = event.password ? [`$${variableFor(event)}`] : event.value.split(/(\$)/).filter(Boolean);
      const keys = [...typing.clear, ...text];
      typing.step.type = { keys: keys.length === 1 ? keys[0] : keys, ...where(event) };
      causes[current.tab] = null;
    } else if (event.type === "key" && SPECIAL[event.key]) {
      const token = SPECIAL[event.key];
      if (typing && typing.field === fieldOf(event)) {
        typing.step.type.keys = [typing.step.type.keys, token].flat();
      } else {
        push({ type: { keys: token, ...where(event) } });
      }
      // Enter can submit a form; Tab and Escape don't navigate.
      causes[current.tab] = event.key === "Enter" ? event : null;
      typing = null;
    } else if (event.type === "swipe") {
      const { direction, distance, surface } = event;
      steps.push({ swipe: { direction, distance, ...(surface ? { surface } : {}) } });
      causes[current.tab] = null;
      typing = null;
    } else if (event.type === "surface") {
      steps.push(UNKNOWN);
      // The next edit is a new step, so it can name its tab.
      typing = null;
    }
  }
  // The first step in another tab selects it with `surface`, which stays
  // active for the steps after it: by URL, without query or hash, or `0` for
  // the first tab. `record` drives Chrome only (ADR 01288).
  const kept: any[] = [];
  let inTab = 0;
  for (const step of steps) {
    if (step === UNKNOWN) {
      inTab = -1;
      continue;
    }
    // Input into an empty field that ended empty has nothing to replay.
    if (step.type && step.type.keys?.length === 0) continue;
    kept.push(step);
    const at = tabOf.get(step);
    // A `closeSurface` always names its tab, and the runner's focus after it is unknown.
    if (!at || (at.tab === inTab && !step.closeSurface)) continue;
    inTab = step.closeSurface ? -1 : at.tab;
    // A `goTo` with `newTab` opens its tab and makes it active.
    if (step.goTo?.newTab) continue;
    const bare = (url?: string) => url?.split(/[?#]/)[0];
    const url = bare(at.url);
    // The runner takes the first tab whose URL contains this one, by substring: when another does, add the index.
    const shared = Object.entries(at.urls || {}).some(([t, u]) => Number(t) !== at.tab && url !== undefined && typeof u === "string" && u.includes(url));
    const tab = at.tab === 0 ? 0 : url === undefined ? at.index : shared ? { url, index: at.index } : { url };
    if (step.closeSurface) {
      step.closeSurface = { browser: "chrome", tab };
      continue;
    }
    const action = Object.keys(step).find((k) => k !== "description")!;
    // Only `goTo` is ever a bare string here.
    if (typeof step[action] === "string") step[action] = { url: step[action] };
    step[action].surface = { browser: "chrome", tab };
  }
  return kept;
}

/**
 * The password variables a spec's `type` steps type, in first-use order
 * (ADR 01272). Every name the recorder writes contains `PASSWORD`.
 * Self-contained: the Recorder window gets it with `.toString()`.
 */
export function passwordVariables(spec: any): string[] {
  const names: string[] = [];
  for (const test of spec?.tests || [])
    for (const step of test?.steps || [])
      // `type` may be its keys alone: a string or an array.
      for (const key of [].concat(
        (step?.type && typeof step.type === "object" && !Array.isArray(step.type) ? step.type.keys : step?.type) ?? []
      )) {
        const m = typeof key === "string" ? /^\$([A-Z0-9_]*PASSWORD[A-Z0-9_]*)$/.exec(key) : null;
        if (m && !names.includes(m[1])) names.push(m[1]);
      }
  return names;
}

/** What to tell the user about the variables the saved test types. Empty for none. */
export function variablesNotice(names: string[]): string {
  if (!names.length) return "";
  const q = names.map((n) => "`" + n + "`");
  const list = q.length < 3 ? q.join(" and ") : `${q.slice(0, -1).join(", ")}, and ${q[q.length - 1]}`;
  return names.length === 1
    ? `Set ${list} before you run the test. The recording kept no password, so its step types that variable. Set it in your shell or in the project's \`.env\` file.`
    : `Set ${list} before you run the test. The recording kept no passwords, so their steps type those variables. Set them in your shell or in the project's \`.env\` file.`;
}
