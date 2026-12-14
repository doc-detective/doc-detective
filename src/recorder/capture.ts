// Browser-side capture for the recorder (ADR 01288).
//
// Runs in the page: the `record` CLI command injects it over WebDriver
// (`execute`), and the browser extension's content script is generated from
// it. Both serialize this function with `.toString()`, so it must stay
// self-contained: no imports, no references to module-level helpers.
//
// Without `emit`, events buffer in sessionStorage (so a same-origin navigation
// keeps them) until `window.__ddRecorder.drain()` takes them. With `emit`, each
// event goes straight to the callback. With `checked` (the CLI), each event
// keeps the references the CLI's locator check needs, however it's delivered.
//
// It runs in every frame (ADR 01289). Inside an iframe, an event goes to the
// parent's capture by `postMessage`, which crosses origins where reading the
// parent can't. Each parent puts the iframe's selector in front and passes it
// on, so the top frame records the event with its `frame`, outer to inner.

/* c8 ignore start - runs only inside the browser (serialized and injected), so
   Node's V8 coverage can't see it; test/recorder-e2e.test.js exercises it in Chrome. */
export function installRecorder(emit?: (event: any) => void, checked = false): void {
  const w = window as any;
  if (w.__ddRecorder) return;
  const KEY = "__ddRecorderEvents";
  let memory: any[] = []; // When sessionStorage is unavailable (data: URLs, sandboxing).
  const framed = window.top !== window;
  const MSG = "__ddRecorder"; // Marks the messages frames send each other.

  const read = (): any[] => {
    try {
      return JSON.parse(sessionStorage.getItem(KEY) || "[]");
    } catch {
      return [];
    }
  };
  const push = (event: any) => {
    // Lets eventsToSteps tell a click's navigation from a later one. An iframe's event keeps its own.
    event.at ??= Date.now();
    // An iframe's own page load isn't a step.
    if (framed) {
      if (event.type !== "navigate") window.parent.postMessage({ [MSG]: "event", event, frame: [] }, "*");
      return;
    }
    if (emit) return emit(event);
    try {
      const buffer = read();
      buffer.push(event);
      sessionStorage.setItem(KEY, JSON.stringify(buffer));
    } catch {
      memory.push(event);
    }
  };

  const quote = (value: string) => JSON.stringify(value);
  const count = (selector: string) => {
    try {
      return document.querySelectorAll(selector).length;
    } catch {
      return 0;
    }
  };
  const normalize = (text: string) => (text || "").replace(/\s+/g, " ").trim();
  // Mirrors the runner's exact elementText match: innermost elements whose
  // whole normalized text equals the string.
  const textMatches = (text: string): Node[] => {
    const lit = text.includes('"') ? `'${text}'` : `"${text}"`;
    if (text.includes('"') && text.includes("'")) return [];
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
      const siblings = parent
        ? Array.from(parent.children).filter((c) => c.tagName === node!.tagName)
        : [];
      parts.unshift(
        siblings.length > 1 ? `${tag}:nth-of-type(${siblings.indexOf(node) + 1})` : tag
      );
      if (count(parts.join(" > ")) === 1) break;
      node = parent;
    }
    return parts.join(" > ");
  };
  // How the runner's `frame` names an iframe in this document (ADR 01289): the
  // first of these that matches only it.
  const frameSelector = (f: Element): string => {
    const tag = f.tagName.toLowerCase();
    const tries = [f.id ? `#${CSS.escape(f.id)}` : ""].concat(
      ["name", "title", "src"].map((a) => (f.getAttribute(a) ? `${tag}[${a}=${quote(f.getAttribute(a)!)}]` : ""))
    );
    return tries.find((t) => t && count(t) === 1) || cssPath(f);
  };
  // Every locator that finds the element, with how many elements the page
  // itself finds by it when the event happens (0: the page can't tell), in the
  // recorder's order of preference (ADR 01270). The CLI recounts them with the
  // runner's find, skipping any that matched more than one here (ADR 01288).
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
      // Text the page can't match by source (CSS `text-transform`) is left to
      // the runner's find, which reads rendered text. Hidden twins don't count.
      if (matches.some((m) => m === el || el.contains(m)))
        found.push({
          kind: "text",
          locator: { elementText: text },
          matches: matches.filter((m: any) => !m.checkVisibility || m.checkVisibility()).length,
        });
      else if (checked || !emit) found.push({ kind: "text", locator: { elementText: text }, matches: 0 });
    }
    const aria = el.getAttribute("aria-label");
    // ponytail: the runner's `elementAria` finds nothing inside a cross-origin frame, so it isn't
    // offered there; drop this guard once the runner's find works across origins.
    let crossOrigin = false;
    for (let w: Window = window; w !== w.parent && !crossOrigin; w = w.parent) {
      try {
        void w.parent.document;
      } catch {
        crossOrigin = true;
      }
    }
    if (aria && !crossOrigin) found.push({ kind: "aria", locator: { elementAria: aria }, matches: count(`[aria-label=${quote(aria)}]`) });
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
  // A reference to an element that `take()` hands back while this page lives,
  // so the CLI can check locators against it.
  const page = Math.random().toString(36).slice(2);
  let refs = 0;
  const targets = new Map<string, Element>();
  const hold = (el: Element) => {
    const ref = `${page}:${refs++}`;
    targets.set(ref, el);
    return ref;
  };
  // The page's choice, plus the candidates and target the CLI checks it with.
  const locate = (el: Element) => {
    // Text locates controls only, not decorative wrappers such as role="presentation";
    // never a styling class.
    const named =
      /^(a|button|summary|label|option)$/i.test(el.tagName) ||
      /^(button|link|menuitem|menuitemcheckbox|menuitemradio|option|tab|checkbox|radio|switch|combobox|listbox|slider|spinbutton|textbox|searchbox|gridcell|columnheader|rowheader|treeitem)$/.test(
        el.getAttribute("role") || ""
      );
    const all = candidates(el).filter((c) => c.kind !== "class" && (c.kind !== "text" || named));
    const locator = (all.find((c) => c.matches === 1) || all[all.length - 1]).locator;
    // In the extension (`emit` without `checked`) nothing checks it, so hold no element.
    if (!checked && emit) return { locator };
    return { locator, ref: hold(el), candidates: all.map((c) => c.locator), counts: all.map((c) => c.matches) };
  };
  const NON_TEXT = /^(checkbox|radio|button|submit|reset|file|image|color|range|hidden)$/;
  const isTextField = (el: any) =>
    !!el &&
    ((el.tagName === "INPUT" && !NON_TEXT.test(el.type)) ||
      el.tagName === "TEXTAREA" ||
      el.isContentEditable);
  const ACTIONABLE =
    "a,button,input,select,textarea,label,summary,option,[role],[onclick],[tabindex]";

  // A label click or an Enter in a form makes the browser fire a second,
  // pointer-less click (detail 0) on the control or submit button. Replaying
  // both would toggle or submit twice, so drop those follow-ups.
  let lastActivation = 0;
  let labelControl: Element | null = null;

  // Inspector picking (ADR 01270): while on, the page doesn't see pointer
  // events; the next click selects an element and emits a `pick` event.
  let picking = false;
  let overlay: HTMLElement | null = null;
  // A password, card, or one-time-code field: its value is never kept, and typing in it becomes a variable.
  const secret = (el: Element) =>
    (el.tagName === "INPUT" && (el as HTMLInputElement).type === "password") ||
    /\b(cc-(number|csc|exp\S*)|one-time-code|(current|new)-password)\b/.test(el.getAttribute("autocomplete") || "");
  const describe = (el: Element) => {
    const field = isTextField(el);
    const password = secret(el);
    const attributes: Record<string, string> = {};
    for (const name of ["id", "name", "class", "data-testid", "aria-label", "role", "placeholder", "title", "alt", "href"]) {
      const value = el.getAttribute(name);
      if (value) attributes[name] = value;
    }
    return {
      tag: el.tagName.toLowerCase(),
      text: normalize((el as HTMLElement).innerText || "").slice(0, 80),
      ...((el as HTMLInputElement).type && el.tagName === "INPUT" ? { type: (el as HTMLInputElement).type } : {}),
      ...((el as HTMLAnchorElement).href && el.tagName === "A" ? { href: (el as HTMLAnchorElement).href } : {}),
      ...(field && !password ? { value: (el as any).isContentEditable ? (el as HTMLElement).innerText : (el as any).value } : {}),
      field,
      attributes,
      locators: candidates(el),
    };
  };
  // Picking runs in every frame. The top frame starts and ends it everywhere.
  const down = (what: string) => {
    for (let i = 0; i < window.frames.length; i++) window.frames[i].postMessage({ [MSG]: what }, "*");
  };
  const stopPicking = () => {
    picking = false;
    overlay?.remove();
    overlay = null;
  };
  const endPick = () => {
    stopPicking();
    if (framed) window.parent.postMessage({ [MSG]: "ended" }, "*");
    else down("end");
  };
  const onMessage = (e: MessageEvent) => {
    const what = e.data && e.data[MSG];
    if (typeof what !== "string") return;
    // Only messages with the recorder's key are hidden from the page's other listeners; the page's own pass.
    e.stopImmediatePropagation();
    if (what === "pick" || what === "end") {
      if (!framed || e.source !== window.parent) return;
      if (what === "pick") picking = true;
      else stopPicking();
      return down(what);
    }
    // From one of this document's iframes only.
    const f = Array.from(document.querySelectorAll("iframe,frame")).find((x: any) => x.contentWindow === e.source);
    if (!f) return;
    if (what === "ended") return endPick();
    if (what !== "event" || !e.data.event || !Array.isArray(e.data.frame)) return;
    const event = e.data.event;
    const frame = [frameSelector(f), ...e.data.frame];
    if (framed) return window.parent.postMessage({ [MSG]: "event", event, frame }, "*");
    // A pick's frame goes on its element, which the element panel shows and builds steps from.
    if (event.type === "pick") event.element.frame = frame.length === 1 ? frame[0] : frame;
    else event.frame = frame.length === 1 ? frame[0] : frame;
    push(event);
  };
  const onMove = (e: MouseEvent) => {
    if (!picking || !(e.target instanceof Element)) return;
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.style.cssText =
        "position:fixed;pointer-events:none;z-index:2147483647;outline:2px solid #e8590c;background:rgba(232,89,12,.15)";
      document.documentElement.appendChild(overlay);
    }
    const r = (e.target.closest(ACTIONABLE) || e.target).getBoundingClientRect();
    Object.assign(overlay.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  };
  const block = (e: Event) => {
    if (!picking) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const POINTER = ["pointerdown", "pointerup", "mousedown", "mouseup", "dblclick", "auxclick"];

  // Whether activating `target` navigates by itself: a real link, or a submit
  // control in a form. A script's own navigation doesn't count.
  const navigates = (target: Element): boolean => {
    // An iframe's own page load isn't a step, so nothing in one waits for it.
    if (framed) return false;
    // A link or form that opens a new tab leaves this page where it is.
    const newTab = (el: Element | null) => (el?.getAttribute("target") || "").toLowerCase() === "_blank";
    const link = target.closest("a[href]");
    if (link) return !newTab(link) && !/^\s*(#|javascript:)/i.test(link.getAttribute("href") || "");
    const control: any = target.closest("button,input");
    if (!control || !control.form) return false;
    if (control.hasAttribute("formtarget") ? control.getAttribute("formtarget").toLowerCase() === "_blank" : newTab(control.form)) return false;
    if (control.tagName === "BUTTON") return (control.getAttribute("type") || "submit").toLowerCase() === "submit";
    return /^(submit|image)$/i.test(control.type);
  };
  // A click or Enter that would navigate is pushed once the page's handlers
  // have run, so a handler that cancels it (or the click or submit it sets
  // off) leaves `navigates: false`. It's flushed on the next task, or at
  // pagehide if the page unloads first.
  let followers: Event[] | null = null;
  const pending = new Set<() => void>();
  const pushAfterDispatch = (e: Event, event: any) => {
    const seen: Event[] = (followers = [e]);
    const flush = () => {
      if (!pending.delete(flush)) return;
      if (followers === seen) followers = null;
      event.navigates = !seen.some((f) => f.defaultPrevented);
      push(event);
    };
    pending.add(flush);
    setTimeout(flush, 0);
  };
  // Whether Enter in `field` submits its form, per HTML's implicit
  // submission: the form's default button, if any, decides; without one, the
  // form submits only when it has exactly one field that blocks it.
  const submitsOnEnter = (field: any): boolean => {
    const form = field.form;
    if (field.tagName !== "INPUT" || !form) return false;
    const controls: any[] = Array.from(form.elements);
    // `form.elements` leaves out image inputs, so look for the default
    // button among every submit control the form owns, in tree order.
    const button = Array.from(document.querySelectorAll("button, input[type=submit], input[type=image]")).find(
      (c: any) =>
        c.form === form && (c.tagName !== "BUTTON" || (c.getAttribute("type") || "submit").toLowerCase() === "submit")
    ) as any;
    if (button) return !button.matches(":disabled"); // A disabled fieldset counts.
    const blocking = /^(text|search|url|tel|email|password|date|month|week|time|datetime-local|number)$/i;
    return controls.filter((c) => c.tagName === "INPUT" && blocking.test(c.type)).length === 1;
  };
  const onSubmit = (e: Event) => followers?.push(e);
  const onClick = (e: MouseEvent) => {
    // A pick click is blocked, so it mustn't cancel a pending navigation.
    if (!picking) followers?.push(e);
    if (!e.isTrusted || !(e.target instanceof Element)) return;
    const el = e.target.closest(ACTIONABLE) || e.target;
    if (picking) {
      block(e);
      endPick();
      push({ type: "pick", element: describe(el), ...(!checked && emit ? {} : { ref: hold(el) }) });
      return;
    }
    const recent = Date.now() - lastActivation < 100;
    if (recent && (e.detail === 0 || el === labelControl)) return;
    lastActivation = Date.now();
    labelControl = el.tagName === "LABEL" ? (el as HTMLLabelElement).control : null;
    // `type` steps click their field themselves.
    if (isTextField(el)) return;
    const event = { type: "click", ...locate(el), navigates: navigates(e.target) };
    if (event.navigates) pushAfterDispatch(e, event);
    else push(event);
  };
  // Each field's text before the current edit, so replay can delete it first.
  const textOf = (el: any): string => (el.isContentEditable ? el.innerText : el.value) || "";
  const prior = new WeakMap<Element, string>();
  const onBeforeInput = (e: Event) => {
    if (e.isTrusted && isTextField(e.target)) prior.set(e.target as Element, textOf(e.target));
  };
  const onInput = (e: Event) => {
    const el: any = e.target;
    if (!e.isTrusted || !isTextField(el)) return;
    const password = secret(el);
    const before = (prior.get(el) || "").length;
    // Input without a beforeinput (autofill) starts from the last value seen.
    prior.set(el, textOf(el));
    push({
      type: "input",
      ...locate(el),
      // Never store a password, not even in the page's sessionStorage.
      value: password ? "" : textOf(el),
      before,
      // A password field's id and name, which name its variable (ADR 01272).
      ...(password
        ? { password: true, field: { id: el.id || null, name: el.name || el.getAttribute("aria-label") || null } }
        : {}),
    });
  };
  const onKey = (e: KeyboardEvent) => {
    if (!e.isTrusted || !/^(Enter|Tab|Escape)$/.test(e.key)) return;
    if (picking && e.key === "Escape") {
      block(e);
      return endPick();
    }
    if (e.key === "Enter") lastActivation = Date.now();
    // Outside a text field, replay presses the key wherever focus is: a
    // located `type` step would click the element first. Inside an iframe, the
    // step needs a locator to carry its `frame`, so the focused element goes with it.
    const target: any = e.target instanceof Element ? e.target : null;
    const event: any =
      isTextField(target) || (framed && target) ? { type: "key", key: e.key, ...locate(target) } : { type: "key", key: e.key };
    // Enter submits a field's form, or activates a focused link or submit button.
    if (e.key === "Enter")
      event.navigates = !!target && (isTextField(target) ? submitsOnEnter(target) : navigates(target));
    if (event.navigates) pushAfterDispatch(e, event);
    else push(event);
  };

  document.addEventListener("click", onClick, true);
  document.addEventListener("beforeinput", onBeforeInput, true);
  document.addEventListener("input", onInput, true);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("mousemove", onMove, true);
  for (const type of POINTER) document.addEventListener(type, block, true);
  document.addEventListener("submit", onSubmit, true);
  // Leaving the page: record what's still waiting on its handlers.
  const onPageHide = () => pending.forEach((flush) => flush());
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("message", onMessage, true);
  // The page closing its own tab: replay's same action closes it too, so the close is no step of its own.
  const nativeClose = window.close;
  if (!framed)
    window.close = function () {
      // Stamped at the call, but reported only once the browser accepted it: it can refuse, and
      // a refused call leaves the tab open for the user to close.
      const at = Date.now();
      const result = nativeClose.call(window);
      if (window.closed) push({ type: "closing", at });
      return result;
    };
  w.__ddRecorder = {
    pick() {
      picking = true;
      down("pick");
    },
    // Whether this document is picking: a frame starts once the top frame's message reaches it.
    get picking() {
      return picking;
    },
    // The element an event's `ref` names, once; null after this page is gone.
    take(ref: string): Element | null {
      const el = targets.get(ref) || null;
      targets.delete(ref);
      return el;
    },
    drain(): any[] {
      const events = read().concat(memory);
      memory = [];
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        // Nothing buffered there.
      }
      return events;
    },
    stop() {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("beforeinput", onBeforeInput, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousemove", onMove, true);
      for (const type of POINTER) document.removeEventListener(type, block, true);
      endPick();
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("message", onMessage, true);
      if (!framed) window.close = nativeClose;
      delete w.__ddRecorder;
    },
  };
  // A page with no referrer, or a reload or back/forward, wasn't opened by a
  // recorded click or key, so it replays as `goTo`.
  const entry: any = performance.getEntriesByType("navigation")[0];
  const direct = !document.referrer || (!!entry && entry.type !== "navigate");
  push({ type: "navigate", url: location.href, ...(direct ? { direct: true } : {}) });
}
/* c8 ignore stop */
