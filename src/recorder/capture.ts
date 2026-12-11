// Browser-side capture for the recorder (ADR 01269).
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

/* c8 ignore start - runs only inside the browser (serialized and injected), so
   Node's V8 coverage can't see it; test/recorder-e2e.test.js exercises it in Chrome. */
export function installRecorder(emit?: (event: any) => void, checked = false): void {
  const w = window as any;
  if (w.__ddRecorder) return;
  const KEY = "__ddRecorderEvents";
  let memory: any[] = []; // When sessionStorage is unavailable (data: URLs, sandboxing).

  const read = (): any[] => {
    try {
      return JSON.parse(sessionStorage.getItem(KEY) || "[]");
    } catch {
      return [];
    }
  };
  const push = (event: any) => {
    event.at = Date.now(); // Lets eventsToSteps tell a click's navigation from a later one.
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
  // Every locator for the element, in order of preference, with how many
  // elements the page itself finds by it now (0: the page can't tell) and
  // whether that's only this one. The CLI re-checks the list with the runner's
  // find (ADR 01269), skipping any that matched more than one element here;
  // the extension keeps the page's answer.
  const candidates = (el: Element) => {
    const found: { locator: Record<string, string>; unique: boolean; count: number }[] = [];
    const add = (locator: Record<string, string>, n: number, unique = n === 1) =>
      found.push({ locator, unique, count: n });
    const testId = el.getAttribute("data-testid");
    if (testId) add({ elementTestId: testId }, count(`[data-testid=${quote(testId)}]`));
    if (el.id) add({ elementId: el.id }, count(`#${CSS.escape(el.id)}`));
    const tag = el.tagName.toLowerCase();
    // Text locates controls only, not decorative wrappers such as role="presentation".
    if (
      /^(a|button|summary|label|option)$/.test(tag) ||
      /^(button|link|menuitem|menuitemcheckbox|menuitemradio|option|tab|checkbox|radio|switch|combobox|listbox|slider|spinbutton|textbox|searchbox|gridcell|columnheader|rowheader|treeitem)$/.test(
        el.getAttribute("role") || ""
      )
    ) {
      const text = normalize((el as HTMLElement).innerText || "");
      if (text && text.length <= 60) {
        // Hidden twins don't count: the runner reads rendered text.
        const matches = textMatches(text).filter((m: any) => !m.checkVisibility || m.checkVisibility());
        add({ elementText: text }, matches.length, matches.length === 1 && (matches[0] === el || el.contains(matches[0])));
      }
    }
    const aria = el.getAttribute("aria-label");
    if (aria) add({ elementAria: aria }, count(`[aria-label=${quote(aria)}]`));
    const name = el.getAttribute("name");
    if (name) {
      const selector = `${tag}[name=${quote(name)}]`;
      add({ selector }, count(selector));
    }
    add({ selector: cssPath(el) }, 1);
    return found;
  };
  // The page's choice, plus what the CLI needs to check it: the candidates and
  // a reference to the element that `take()` hands back while this page lives.
  const page = Math.random().toString(36).slice(2);
  let refs = 0;
  const targets = new Map<string, Element>();
  const locate = (el: Element) => {
    const all = candidates(el);
    const locator = all.find((c) => c.unique)!.locator;
    // In the extension (`emit` without `checked`) nothing checks it, so hold no element.
    if (!checked && emit) return { locator };
    const ref = `${page}:${refs++}`;
    targets.set(ref, el);
    return { locator, ref, candidates: all.map((c) => c.locator), counts: all.map((c) => c.count) };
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
  // Whether activating `target` navigates by itself: a real link, or a submit
  // control in a form. A script's own navigation doesn't count.
  const navigates = (target: Element): boolean => {
    const link = target.closest("a[href]");
    if (link) return !/^\s*(#|javascript:)/i.test(link.getAttribute("href") || "");
    const control: any = target.closest("button,input");
    if (!control || !control.form) return false;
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
    followers?.push(e);
    if (!e.isTrusted || !(e.target instanceof Element)) return;
    const el = e.target.closest(ACTIONABLE) || e.target;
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
    const password = el.tagName === "INPUT" && el.type === "password";
    const before = (prior.get(el) || "").length;
    // Input without a beforeinput (autofill) starts from the last value seen.
    prior.set(el, textOf(el));
    push({
      type: "input",
      ...locate(el),
      // Never store a password, not even in the page's sessionStorage.
      value: password ? "" : textOf(el),
      before,
      ...(password ? { password: true } : {}),
    });
  };
  const onKey = (e: KeyboardEvent) => {
    if (!e.isTrusted || !/^(Enter|Tab|Escape)$/.test(e.key)) return;
    if (e.key === "Enter") lastActivation = Date.now();
    // Outside a text field, replay presses the key wherever focus is: a
    // located `type` step would click the element first.
    const target: any = e.target instanceof Element ? e.target : null;
    const event: any = isTextField(target) ? { type: "key", key: e.key, ...locate(target) } : { type: "key", key: e.key };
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
  document.addEventListener("submit", onSubmit, true);
  // Leaving the page: record what's still waiting on its handlers.
  const onPageHide = () => pending.forEach((flush) => flush());
  window.addEventListener("pagehide", onPageHide);
  w.__ddRecorder = {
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
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("pagehide", onPageHide);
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
