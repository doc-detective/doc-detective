import { diag } from "../../cliOutput.js";
import { findByImage, isVisualMatch } from "./visualMatch.js";
import { distance } from "../../cliHelp.js";
import { getHost, type SemanticMatchResult } from "../portable/host.js";

export {
  findElementBySelectorAndText,
  findElementByShorthand,
  findElementByCriteria,
  setElementOutputs,
  rankNearMatches,
  collectNearMatches,
};

// Near matches (ADR 01194): after a browser find fails, list up to three
// visible elements whose text, id, test ID, or accessible name is closest to
// what the step asked for. Diagnostic only: it never changes the result.
type NearMatch = { text?: string; tag: string; id?: string; testId?: string; ariaLabel?: string };

// Runs in the page. Every visible element with its own text, an id, a test ID,
// or an accessible name, capped so a huge page stays one quick round trip.
function pageCandidates() {
  const out: any[] = [];
  for (const el of Array.from(document.querySelectorAll("body *")) as any[]) {
    if (out.length >= 1000) break;
    const ownText = Array.from(el.childNodes as ArrayLike<any>).some(
      (n: any) => n.nodeType === 3 && /\S/.test(n.nodeValue || "")
    );
    const id = el.id || undefined;
    const testId = el.getAttribute("data-testid") || undefined;
    const ariaLabel = el.getAttribute("aria-label") || undefined;
    if (!ownText && !id && !testId && !ariaLabel) continue;
    if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue;
    out.push({ text: String(el.innerText || "").slice(0, 200), tag: el.tagName.toLowerCase(), id, testId, ariaLabel });
  }
  return out;
}

// What the failed step looked for, as one string to compare against. A regex
// has no spelling to be close to, so it gets no near matches.
function nearMatchTarget(find: any): string | undefined {
  const target =
    typeof find === "string"
      ? find
      : find?.elementText ?? find?.elementAria ?? find?.elementId ?? find?.elementTestId ?? find?.selector?.replace(/^#/, "");
  return typeof target === "string" && target.trim() && !isRegexPattern(target) ? target : undefined;
}

// Lower is closer: [tier, edits]. Tier 0 is the same text, tier 1 contains the
// target as whole words ("Save" in "Save changes"), tier 2 is a close spelling
// (at most one edit per three letters, so "Go" never matches "No").
// ponytail: containment only counts for labels up to 40 characters (or 3x the
// target), so a paragraph that mentions the word doesn't outrank a button.
function nearness(target: string, value: string | undefined): [number, number] | undefined {
  const a = normalizeText(target).toLowerCase();
  const b = normalizeText(value).toLowerCase();
  if (!a || !b) return undefined;
  if (a === b) return [0, 0];
  const words = (s: string) => ` ${s.replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  if (b.length <= Math.max(40, a.length * 3) && words(b).includes(words(a))) {
    return [1, b.length - a.length];
  }
  // Edits are at least the length difference, so skip hopeless pairs cheaply.
  if (Math.abs(a.length - b.length) * 3 > a.length) return undefined;
  const d = distance(a, b);
  return d * 3 <= a.length ? [2, d] : undefined;
}

function rankNearMatches(target: string, candidates: any[]): NearMatch[] {
  if (!nearMatchTarget(target) || !Array.isArray(candidates)) return [];
  const ranked: { match: NearMatch; score: [number, number] }[] = [];
  for (const c of candidates) {
    let score: [number, number] | undefined;
    for (const value of [c?.text, c?.ariaLabel, c?.id, c?.testId]) {
      const s = nearness(target, value);
      if (s && (!score || s[0] < score[0] || (s[0] === score[0] && s[1] < score[1]))) score = s;
    }
    if (!score) continue;
    const match: NearMatch = { tag: String(c.tag ?? "") };
    const text = normalizeText(c.text);
    if (text) match.text = text;
    for (const key of ["id", "testId", "ariaLabel"] as const) if (c[key]) match[key] = String(c[key]);
    ranked.push({ match, score });
  }
  return ranked
    .sort((x, y) => x.score[0] - y.score[0] || x.score[1] - y.score[1])
    .slice(0, 3)
    .map((r) => r.match);
}

// Never throws: a page that can't run the script just has no near matches.
async function collectNearMatches({ driver, find }: { driver: any; find: any }): Promise<NearMatch[]> {
  const target = nearMatchTarget(find);
  if (!target) return [];
  try {
    return rankNearMatches(target, await driver.execute(pageCandidates));
  } catch {
    return [];
  }
}

// Set element outputs

async function setElementOutputs({ element }: { element: any }) {
  // Set element in outputs
  const outputs: any = { element: {}, rawElement: element };

  const [
    text,
    html,
    tag,
    value,
    location,
    size,
    clickable,
    enabled,
    selected,
    displayed,
    displayedInViewport,
  ] = await Promise.allSettled([
    element.getText(),
    element.getHTML(),
    element.getTagName(),
    element.getValue(),
    element.getLocation(),
    element.getSize(),
    element.isClickable(),
    element.isEnabled(),
    element.isSelected(),
    element.isDisplayed(),
    element.isDisplayed({ withinViewport: true }),
  ]).then((results) =>
    results.map((r) => (r.status === "fulfilled" ? r.value : null))
  );

  Object.assign(outputs.element, {
    text,
    html,
    tag,
    value,
    location,
    size,
    clickable,
    enabled,
    selected,
    displayed,
    displayedInViewport,
  });
  if (isVisualMatch(element)) outputs.element.matchScore = element.matchScore;

  return outputs;
}

// The four regex scans below each check the page ONCE; findElementByShorthand
// polls them up to the timeout (ADR 01131). Matching uses the driver's
// getText() (WebDriver Get Element Text: rendered text, so hidden content is
// dropped, whitespace collapsed, and CSS text-transform applied). In-page
// textContent/innerText would disagree on those cases, so it isn't used.
async function findElementByRegex({ pattern, driver }: { pattern: any; driver: any }) {
  // Find an element based on a regex pattern in text. Candidates are elements
  // with a non-empty DIRECT text node (`text()[normalize-space()]`), i.e. that
  // contribute their own text. This includes framework-fragmented elements
  // whose content lives in a non-first text node (`["", "Title", ""]`), which
  // the old first-text-node predicate `normalize-space(text())` missed, while
  // still excluding pure containers like `<body>` — matching on `.`/whole
  // subtree text would make the substring regex match `<body>` (the first
  // element in document order) instead of the real target (ADR 01061).
  const elements = await driver.$$("//*[text()[normalize-space()]]");
  for (const element of elements) {
    const text = await element.getText();
    if (text.match(pattern)) {
      return { element, foundBy: "regex" };
    }
  }
  return { element: null, foundBy: null };
}

async function findElementByAriaRegex({ pattern, driver }: { pattern: any; driver: any }) {
  // Find an element based on a regex pattern in accessible name
  // WebDriverIO's aria selector uses accessible name
  // Only ever runs right after findElementByRegex missed on the same pass, and
  // that scan already tested the getText() of every element with its own
  // text. So those elements only need their aria-label checked; the getText()
  // fallback below is for elements without their own text, e.g. a container
  // whose match spans children. Same first hit in document order as `//*`,
  // without a second getText() over every text element (#757).
  const elements = await driver.$$(
    "//*[@aria-label or not(text()[normalize-space()])]"
  );
  for (const element of elements) {
    try {
      // Try to get accessible name - this is an approximation
      // WebDriverIO's aria selector is better but we need to check all elements
      const ariaLabel = await element.getAttribute("aria-label");
      if (ariaLabel && ariaLabel.match(pattern)) {
        return { element, foundBy: "elementAria" };
      }
      // Also check text content as fallback
      const text = await element.getText();
      if (text && text.match(pattern)) {
        return { element, foundBy: "elementAria" };
      }
    } catch {
      continue;
    }
  }
  return { element: null, foundBy: null };
}

async function findElementByIdRegex({ pattern, driver }: { pattern: any; driver: any }) {
  // Find an element based on a regex pattern in id attribute
  const elements = await driver.$$("//*[@id]");
  for (const element of elements) {
    const id = await element.getAttribute("id");
    if (id && id.match(pattern)) {
      return { element, foundBy: "elementId" };
    }
  }
  return { element: null, foundBy: null };
}

async function findElementByTestIdRegex({ pattern, driver }: { pattern: any; driver: any }) {
  // Find an element based on a regex pattern in data-testid attribute
  const elements = await driver.$$("//*[@data-testid]");
  for (const element of elements) {
    const testId = await element.getAttribute("data-testid");
    if (testId && testId.match(pattern)) {
      return { element, foundBy: "elementTestId" };
    }
  }
  return { element: null, foundBy: null };
}

async function findElementByShorthand({ string, timeout = 5000, driver }: { string: any; timeout?: number; driver: any }) {
  // Find an element based on a string that could be a selector, text, aria
  // label, id, or test id.
  // - Exact match (ADR 01130): elementText > elementAria > elementId >
  //   elementTestId > selector. Text wins over the selector on purpose: a bare
  //   word like "Title" or "Search" is also a CSS type selector for an HTML
  //   element, and must keep finding the element with that text.
  // - `/regex/`: a regex match against an element's own text (reported as
  //   foundBy "selector") > aria-label, then text, of every element
  //   ("elementAria") > id ("elementId") > data-testid ("elementTestId").

  // If regex, find element by regex across all attribute types
  if (string.startsWith("/") && string.endsWith("/")) {
    const pattern = new RegExp(string.slice(1, -1));

    // Scans in precedence order. The text scan used to run twice, labeled
    // "selector" and then "elementText"; both were the same scan, so a text
    // hit always reported "selector". It runs once now and keeps that label.
    const scans = [
      { type: "selector", scan: findElementByRegex },
      { type: "elementAria", scan: findElementByAriaRegex },
      { type: "elementId", scan: findElementByIdRegex },
      { type: "elementTestId", scan: findElementByTestIdRegex },
    ];

    // Poll instead of sleeping the whole timeout before a single scan (ADR
    // 01131). Each pass runs the scans in order and stops at the first hit,
    // which is what running them all and applying precedence returned. A scan
    // that throws counts as no match on that pass, as Promise.allSettled did.
    // do/while so `timeout: 0` scans once, now (ADR 01090).
    // `run` reports each hit under `scans[i].type` and drops the scan's own
    // `foundBy` on purpose: the aria scan's text fallback says "elementAria",
    // and a text match must not surface under that label.
    const run = async (i: number) =>
      (await scans[i].scan({ pattern, driver }).catch(() => ({ element: null })))
        .element;
    const startTime = Date.now();
    do {
      for (let i = 0; i < scans.length; i++) {
        const element = await run(i);
        if (!element) continue;
        // A lower-precedence hit means the higher scans missed earlier in this
        // pass. Content can render (or a stale getText can clear) while the
        // pass is still running, and the aria scan's text fallback walks every
        // element, so it can match a late element's container. Re-check the
        // higher scans before settling; the first hit wins (ADR 01131).
        for (let h = 0; h < i; h++) {
          const higher = await run(h);
          if (higher) return { element: higher, foundBy: scans[h].type };
        }
        return { element, foundBy: scans[i].type };
      }
      // Both exits are needed: this `break` skips the sleep on the last pass,
      // and the `while` catches a sleep that overshot the timeout.
      if (Date.now() - startTime >= timeout) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    } while (Date.now() - startTime < timeout);

    return { element: null, foundBy: null };
  }

  // Exact match across all five strategies, polled together (ADR 01130). Each
  // poll looks every strategy up once without waiting, and the first poll that
  // finds anything returns the highest-precedence match present on it. A
  // per-strategy `waitForExist({ timeout })` would make every strategy that
  // never matches burn the whole timeout before precedence could be applied.
  const text = normalizeText(string);
  const textLiteral = xpathLiteral(text);
  const foldedText = foldedTextCondition(text);
  // Listed in lookup order; `precedence` below decides the winner. A strategy
  // with `displayed` looks up every candidate and keeps the first whose
  // displayed text is that string.
  const strategies: { foundBy: string; query: string; displayed?: string; dropped?: boolean }[] = [
    { foundBy: "selector", query: string },
    {
      foundBy: "elementText",
      // Match the element's FULL normalized text, not its first text node — a
      // framework-fragmented heading (e.g. text nodes ["", "Title", ""]) has an
      // empty first node and would never match `normalize-space(text())` (ADR 01061).
      // `not(.//*[…])` keeps the INNERMOST match: a wrapping ancestor whose whole
      // text also equals the string (a single-child container) must not shadow the
      // leaf, or clicks/`outputs.element` would target the container.
      query: `//*[normalize-space(.)=${textLiteral} and not(.//*[normalize-space(.)=${textLiteral}])]`,
    },
    { foundBy: "elementAria", query: `aria/${string}` },
    // xpathLiteral leaves a quote-free string as `"…"` (the old query) and
    // keeps a string containing `"` a valid XPath literal.
    { foundBy: "elementId", query: `//*[@id=${xpathLiteral(string)}]` },
    { foundBy: "elementTestId", query: `//*[@data-testid=${xpathLiteral(string)}]` },
  ];
  // Indexes into `strategies`, highest first: elementText > elementAria >
  // elementId > elementTestId > selector.
  const precedence = [1, 2, 3, 4, 0];
  if (foldedText) {
    // The text that CSS `text-transform` displays, right after the source text
    // (ADR 01258). The strategy above already covers an equal source text.
    const condition = `${foldedText} and not(normalize-space(.)=${textLiteral})`;
    strategies.push({
      foundBy: "elementText",
      query: `//*[${condition} and not(.//*[${condition}])]`,
      displayed: text,
    });
    precedence.splice(1, 0, strategies.length - 1);
  }
  // wdio's `$` resolves an element without an `elementId` when nothing matches
  // yet; that strategy is polled again. A lookup that throws gives that
  // strategy up for the rest of the call, as the old per-strategy `.catch`
  // did.
  const lookup = async (strategy: (typeof strategies)[number]) => {
    try {
      if (strategy.displayed !== undefined) {
        for (const el of await driver.$$(strategy.query)) {
          // An element that went stale isn't a match on this pass.
          const displayed = await el.getText().catch(() => "");
          if (normalizeText(displayed) === strategy.displayed) return el;
        }
        return null;
      }
      const el = await driver.$(strategy.query);
      return el.elementId ? el : null;
    } catch {
      strategy.dropped = true;
      return null;
    }
  };

  // Zero-timeout existence check: the element must still be there, as the old
  // `waitForExist` guaranteed. It doesn't wait.
  const confirmed = (el: any) =>
    el.waitForExist({ timeout: 0 }).then(
      () => true,
      () => false
    );

  const startTime = Date.now();
  // do/while so `timeout: 0` means "check once, now" (ADR 01090).
  do {
    const found = await Promise.all(
      strategies.map((s) => (s.dropped ? null : lookup(s)))
    );
    for (let p = 0; p < precedence.length; p++) {
      const i = precedence[p];
      if (!found[i] || !(await confirmed(found[i]))) continue;
      // A lower-precedence hit: look the higher strategies up once more
      // before accepting it, so one that rendered a moment later on this pass
      // still wins, as it did when every strategy waited out the timeout.
      // One extra lookup, never a wait.
      const above = precedence.slice(0, p);
      const higher = await Promise.all(
        above.map((j) => (strategies[j].dropped ? null : lookup(strategies[j])))
      );
      for (let h = 0; h < above.length; h++) {
        if (higher[h] && (await confirmed(higher[h]))) {
          return { element: higher[h], foundBy: strategies[above[h]].foundBy };
        }
      }
      return { element: found[i], foundBy: strategies[i].foundBy };
    }
    if (strategies.every((s) => s.dropped)) break;
    if (Date.now() - startTime >= timeout) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() - startTime < timeout);

  // No matching elements
  return { element: null, foundBy: null };
}

async function findElementBySelectorAndText({
  selector,
  text,
  timeout,
  driver,
}: {
  selector: any;
  text: any;
  timeout: any;
  driver: any;
}) {
  let element: any;
  let elements: any[] = [];
  if (!selector || !text) {
    return { element: null, foundBy: null }; // No selector or text
  }
  const startTime = Date.now();
  // do/while so `timeout: 0` means "check once, now" rather than "never check
  // at all". For any positive timeout this is unchanged: the first iteration
  // always ran anyway.
  do {
    const candidates = await driver.$$(selector);
    elements = [];
    for (const el of candidates) {
      const elementText = await el.getText();
      if (!elementText) {
        continue;
      }
      if (text.startsWith("/") && text.endsWith("/")) {
        const pattern = new RegExp(text.slice(1, -1));
        if (!pattern.test(elementText)) {
          continue;
        }
      } else if (normalizeText(elementText) !== normalizeText(text)) {
        // Whitespace-insensitive text match (ADR 01061): trim + collapse so a
        // driver's surrounding/collapsed whitespace can't reject an identical
        // on-screen string.
        continue;
      }
      elements.push(el);
    }
    if (elements.length > 0) {
      break;
    }
    // Budget already spent — return now rather than sleeping first, or
    // `timeout: 0` would mean "in 100ms" instead of "now".
    if (Date.now() - startTime >= timeout) break;
    // Wait 100ms before trying again
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() - startTime < timeout);
  if (elements.length === 0) {
    return { element: null, foundBy: null }; // No matching elements
  }
  // If multiple elements match, return the first one
  element = elements[0];
  return { element, foundBy: "selector and text" };
}

// One round trip on the element's own ID; a stale or removed element throws.
// The raw protocol command skips wdio's stale-element refetch, which would
// re-run the query. Drivers without it fall back to isExisting().
function stillExists(driver: any, element: any): Promise<boolean> {
  if (!element.elementId || typeof driver.getElementTagName !== "function") {
    return element.isExisting();
  }
  return driver.getElementTagName(element.elementId).then(
    () => true,
    () => false
  );
}

// Helper function to check if a string is a regex pattern
function isRegexPattern(str: any) {
  return typeof str === "string" && str.startsWith("/") && str.endsWith("/");
}

// Collapse every run of whitespace (spaces, tabs, newlines) to a single space
// and trim the ends — XPath `normalize-space` semantics. Used to compare
// on-screen text so driver-specific whitespace in `getText()` (geckodriver keeps
// surrounding newlines that chromedriver strips) doesn't decide a match. See
// ADR 01061.
function normalizeText(value: any) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

// Quote a string as an XPath 1.0 string literal. XPath 1.0 has no escape
// mechanism, so a value containing both quote kinds must be assembled with
// concat(). Used to embed author-supplied text safely into a match expression.
function xpathLiteral(value: string) {
  if (!value.includes('"')) return `"${value}"`;
  if (!value.includes("'")) return `'${value}'`;
  const parts = value.split('"').map((p) => `"${p}"`);
  return `concat(${parts.join(', \'"\', ')})`;
}

// An XPath condition for elements whose whole text equals `text` apart from
// letter case, or null when `text` has no letters to fold. CSS `text-transform`
// is invisible to XPath, so this only collects candidates: the caller compares
// the displayed text. The length check keeps translate() off big containers.
// It maps one letter to one letter, so displayed text that changes
// length with case (ß → SS) or a final ς isn't collected. The source text is.
function foldedTextCondition(text: string): string | null {
  const from = [...new Set(text.toLowerCase())].filter(
    (c) => c.length === 1 && c.toUpperCase().length === 1 && c.toUpperCase() !== c
  );
  if (from.length === 0) return null;
  const to = from.map((c) => c.toUpperCase());
  const folded = [...text].map((c) => to[from.indexOf(c)] ?? c).join("");
  return (
    `string-length(normalize-space(.))=${text.length} and ` +
    `translate(normalize-space(.),"${from.join("")}","${to.join("")}")=${xpathLiteral(folded)}`
  );
}

// How an element matches a plain-string `elementText` (ADR 01258): "full" when
// its displayed and source text both do, "partial" when only one does. The
// source counts only if the two differ just in letter case, which is what CSS
// `text-transform` does, so hidden text never matches. A selector's candidates
// weren't collected by source text, so there the displayed text is enough.
async function matchElementText(
  element: any,
  displayedText: any,
  wanted: string,
  hasSelector: boolean
): Promise<"full" | "partial" | null> {
  const displayed = normalizeText(displayedText);
  const text = normalizeText(wanted);
  if (!displayed || displayed.toUpperCase() !== text.toUpperCase()) return null;
  if (displayed === text && hasSelector) return "full";
  // A source that can't be read doesn't cost the element its displayed match.
  let source: string | undefined;
  try {
    source = normalizeText(await element.getProperty("textContent"));
  } catch {}
  if (displayed === text) return source === text ? "full" : "partial";
  return source === text ? "partial" : null;
}

// Match a driver-reported TEXT value (element text or accessible name) against a
// criterion. A `/regex/` criterion tests the raw value (so patterns that
// intentionally include whitespace keep working); a plain string is compared
// after normalizing whitespace on both operands.
function matchesText(value: any, pattern: any) {
  if (isRegexPattern(pattern)) {
    const regex = new RegExp(pattern.slice(1, -1));
    return regex.test(String(value ?? ""));
  }
  return normalizeText(value) === normalizeText(pattern);
}

// Helper function to match a value against a pattern (string or regex)
function matchesPattern(value: any, pattern: any) {
  if (isRegexPattern(pattern)) {
    const regex = new RegExp(pattern.slice(1, -1));
    return regex.test(String(value));
  }
  return String(value) === String(pattern);
}

// Helper function to check if element has all required classes
async function hasAllClasses(element: any, classes: any[]) {
  const classList = await element.getAttribute("class");
  if (!classList) return false;

  const elementClasses = classList.split(/\s+/).filter((c: any) => c.length > 0);

  for (const requiredClass of classes) {
    let found = false;
    if (isRegexPattern(requiredClass)) {
      const regex = new RegExp(requiredClass.slice(1, -1));
      found = elementClasses.some((c: any) => regex.test(c));
    } else {
      found = elementClasses.includes(requiredClass);
    }
    if (!found) return false;
  }

  return true;
}

// Helper function to check if element matches attribute criteria
async function matchesAttributes(element: any, attributes: any) {
  for (const [attrName, attrValue] of Object.entries(attributes)) {
    const elementAttrValue = await element.getAttribute(attrName);

    if (typeof attrValue === "boolean") {
      // Boolean: true means attribute exists (regardless of value), false means it doesn't
      // Special handling for disabled: disabled="false" as string still means disabled in HTML,
      // but we check actual element state for disabled attribute
      if (attrName === "disabled") {
        const isDisabled = await element
          .isEnabled()
          .then((enabled: any) => !enabled);
        if (isDisabled !== attrValue) return false;
      } else {
        const hasAttribute = elementAttrValue !== null;
        if (hasAttribute !== attrValue) return false;
      }
    } else if (typeof attrValue === "number") {
      // Number: exact match
      if (elementAttrValue === null || Number(elementAttrValue) !== attrValue) {
        return false;
      }
    } else {
      // String: exact match or regex
      if (elementAttrValue === null) return false;
      if (!matchesPattern(elementAttrValue, attrValue)) return false;
    }
  }

  return true;
}

// The elements whose accessible name matches a regex, in page order, for a
// Chrome session. Scanning `//*` asks the driver for each element's computed
// label, one round trip each: minutes on a real page. Instead, one CDP call
// (served by chromedriver and Appium) returns every node's computed name, and
// wdio's `aria/` (BiDi locateNodes) finds the elements for each matching name.
// The caller's label check still confirms every element.
async function ariaRegexCandidates(driver: any, pattern: string): Promise<any[] | null> {
  const { protocol, hostname, port, path = "/" } = driver.options;
  const response = await fetch(
    `${protocol}://${hostname}:${port}${path.replace(/\/$/, "")}/session/${driver.sessionId}/goog/cdp/execute`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "Accessibility.getFullAXTree", params: {} }),
    }
  );
  if (!response.ok) return null;
  const nodes = (await response.json())?.value?.nodes;
  if (!Array.isArray(nodes)) return null;
  const names = new Set<string>();
  for (const node of nodes) {
    const name = node?.name?.value;
    if (typeof name === "string" && name && matchesText(name, pattern)) names.add(name);
  }
  const found = new Map<string, any>();
  for (const name of names) {
    for (const element of Array.from((await driver.$$(`aria/${name}`)) || []) as any[]) {
      found.set(element.elementId, element);
    }
  }
  const elements = [...found.values()];
  if (!elements.length) return elements;
  // Document order, as the scan finds them, and only elements it can find:
  // not ones in a shadow root or another frame.
  const order: number[] = await driver.execute(
    (list: any[]) =>
      list
        .map((_: any, i: number) => i)
        .filter((i: number) => list[i].getRootNode() === document)
        .sort((a: number, b: number) => (list[a].compareDocumentPosition(list[b]) & 4 ? -1 : 1)),
    elements
  );
  return order.map((i) => elements[i]);
}

// Find element by multiple criteria with AND logic
async function findElementByCriteria({
  selector,
  elementText,
  elementId,
  elementTestId,
  elementClass,
  elementAttribute,
  elementAria,
  elementImage,
  timeout = 5000,
  driver,
  all = false,
  cacheDir,
  config,
}: {
  selector?: any;
  elementText?: any;
  elementId?: any;
  elementTestId?: any;
  elementClass?: any;
  elementAttribute?: any;
  elementAria?: any;
  elementImage?: any;
  timeout?: number;
  driver: any;
  // Where the image matcher's heavy deps live, when `elementImage` is set.
  cacheDir?: string;
  // Collect EVERY matching element instead of stopping at the first. Used by
  // annotations' `all` option, where redacting only the first match would
  // leave the rest of the sensitive content visible. Callers that don't pass
  // it keep the original first-match-and-stop behavior; `elements` is always
  // populated, so `element` stays the first match either way.
  all?: boolean;
  // The run's config, for `elementText.semanticMatch`'s decision model.
  config?: any;
}) {
  // A statement to judge the text by, rather than text to match (ADR 01314).
  if (elementText && typeof elementText === "object") {
    return findBySemanticText({
      statement: elementText.semanticMatch,
      others: { selector, elementId, elementTestId, elementClass, elementAttribute, elementAria, elementImage },
      timeout,
      driver,
      all,
      cacheDir,
      config,
    });
  }
  // The step normalizer lists a `find` step's classes, but annotation, mask,
  // and crop targets arrive as authored: one class is a list of one.
  if (typeof elementClass === "string") elementClass = [elementClass];
  // Validate at least one criterion is provided
  if (
    !selector &&
    !elementText &&
    !elementId &&
    !elementTestId &&
    !elementClass &&
    !elementAttribute &&
    !elementAria &&
    !elementImage
  ) {
    return {
      element: null,
      foundBy: null,
      error: "Couldn't find an element: set `selector`, `elementText`, or another finding field.",
    };
  }

  // A picture is found on screen rather than in the DOM. Every other criterion
  // still has to hold, so together they scope where the picture can match.
  if (elementImage) {
    const others = {
      selector,
      elementText,
      elementId,
      elementTestId,
      elementClass,
      elementAttribute,
      elementAria,
    };
    const named = Object.entries(others)
      .filter(([, value]) => value)
      .map(([name]) => name);
    const scope = named.length
      ? async () => {
          const found = await findElementByCriteria({ ...others, timeout: 0, driver, all: true, config });
          const regions = [];
          for (const element of found.elements ?? []) {
            const boxes = await driver
              .execute((el: any) => {
                // An inline element's box is its line of text, which a taller icon inside it overflows.
                // So each descendant outside the boxes so far adds its own, leaving the gaps out.
                // A box with no size, such as a hidden or `display: contents` element's, holds nothing.
                const kept: any[] = [];
                for (const node of [el, ...el.querySelectorAll("*")]) {
                  const r = node.getBoundingClientRect();
                  if (!r.width || !r.height) continue;
                  if (kept.some((k) => r.left >= k.left && r.top >= k.top && r.right <= k.right && r.bottom <= k.bottom)) continue;
                  kept.push(r);
                }
                return kept.map((r) => ({ x: r.left, y: r.top, width: r.width, height: r.height }));
              }, element)
              // An element the page just replaced isn't there this look, as with DOM criteria.
              .catch(() => []);
            regions.push(...boxes);
          }
          return regions;
        }
      : undefined;
    const found = await findByImage({ elementImage, driver, timeout, all, scope, cacheDir });
    return found.element
      ? { element: found.element, elements: found.elements, foundBy: [...named, "elementImage"], error: null }
      : { element: null, elements: [], foundBy: null, error: found.error };
  }

  const startTime = Date.now();
  const pollingInterval = 100; // Check every 100ms

  // Poll for elements until timeout. do/while so `timeout: 0` means "check
  // once, now" rather than "never check at all"; for any positive timeout the
  // first iteration always ran anyway, so behavior there is unchanged.
  do {
    let candidates: any[] = [];

    try {
      // A regex accessible name, on Chrome: candidates come from the names in
      // one read of the accessibility tree. Null when the session can't read
      // it, so the scan below runs instead.
      const ariaCandidates =
        !selector && isRegexPattern(elementAria) && driver.isBidi && driver.isChromium && !driver.isFrame
          ? await ariaRegexCandidates(driver, elementAria).catch(() => null)
          : null;
      // Build a combined XPath that includes all non-regex criteria to minimize candidates
      if (selector) {
        // Use CSS selector directly
        const rawCandidates = await driver.$$(selector);
        candidates = Array.isArray(rawCandidates)
          ? rawCandidates
          : Array.from(rawCandidates || []);
      } else if (ariaCandidates) {
        candidates = ariaCandidates;
      } else if (elementAria && !isRegexPattern(elementAria) && driver.isBidi) {
        // An exact accessible name: the browser looks it up (wdio's `aria/`
        // runs BiDi locateNodes), and the label check below confirms each
        // hit. The XPath fallback would scan every element's computed label,
        // one round trip each: minutes on a real page.
        candidates = Array.from((await driver.$$(`aria/${normalizeText(elementAria)}`)) || []);
      } else {
        // Build XPath with all applicable conditions combined
        const xpathConditions: string[] = [];

        // Add ID condition (exact match or check for existence)
        if (elementId && !isRegexPattern(elementId)) {
          xpathConditions.push(`@id=${xpathLiteral(elementId)}`);
        } else if (elementId) {
          xpathConditions.push(`@id`); // Regex will be checked later
        }

        // Add test ID condition (exact match or check for existence)
        if (elementTestId && !isRegexPattern(elementTestId)) {
          xpathConditions.push(`@data-testid=${xpathLiteral(elementTestId)}`);
        } else if (elementTestId) {
          xpathConditions.push(`@data-testid`); // Regex will be checked later
        }

        // Add class condition (check for existence, specific matches checked later)
        if (elementClass) {
          xpathConditions.push(`@class`);
          // Exact class names narrow the candidates; regex ones are checked later.
          for (const c of [elementClass].flat()) {
            if (!isRegexPattern(c))
              xpathConditions.push(`contains(concat(" ", normalize-space(@class), " "), ${xpathLiteral(` ${c} `)})`);
          }
        }

        // Add attribute conditions
        if (elementAttribute) {
          for (const [attrName, attrValue] of Object.entries(
            elementAttribute
          )) {
            if (typeof attrValue === "boolean") {
              // Boolean: just check for attribute existence if true
              if (attrValue && attrName !== "disabled") {
                xpathConditions.push(`@${attrName}`);
              }
            } else if (typeof attrValue === "number") {
              // Number: exact match
              xpathConditions.push(`@${attrName}="${attrValue}"`);
            } else if (
              typeof attrValue === "string" &&
              !isRegexPattern(attrValue)
            ) {
              if (attrValue === "true") {
                // Special case for boolean true as string
                xpathConditions.push(`@${attrName}`);
              } else {
                // String: exact match
                xpathConditions.push(`@${attrName}="${attrValue}"`);
              }
            } else {
              // Regex: just check for attribute existence
              xpathConditions.push(`@${attrName}`);
            }
          }
        }

        // Add text condition. Match on the element's FULL normalized text
        // (`normalize-space(.)`), not its first text node
        // (`normalize-space(text())`) which frameworks routinely leave empty by
        // fragmenting text into multiple nodes (ADR 01061). For a plain string
        // we narrow directly to an exact whole-text match — efficient and
        // churn-safe on reactive pages; the per-candidate getText check below
        // (whitespace-normalized) confirms it. A regex can't be expressed in
        // XPath, so collect every text-bearing element and filter in JS.
        if (elementText && !isRegexPattern(elementText)) {
          // `not(.//*[…])` keeps the INNERMOST match so a single-child wrapper
          // whose whole text also equals the string doesn't shadow the leaf
          // (which would mis-target click/type sub-effects and outputs.element).
          // The text may instead be what CSS `text-transform` displays, so
          // collect elements that differ only in letter case too (ADR 01258).
          const text = normalizeText(elementText);
          const folded = foldedTextCondition(text);
          const exact = `normalize-space(.)=${xpathLiteral(text)}`;
          const condition = folded ? `(${exact} or (${folded}))` : exact;
          xpathConditions.push(`(${condition} and not(.//*[${condition}]))`);
        } else if (elementText) {
          // Regex can't be expressed in XPath: collect elements with a non-empty
          // DIRECT text node (includes framework-fragmented elements, excludes
          // pure containers like `<body>` so the JS substring regex below can't
          // match the whole page) and filter in JS.
          xpathConditions.push(`text()[normalize-space()]`);
        }

        // Build final XPath
        let xpath: string;
        if (xpathConditions.length > 0) {
          xpath = `//*[${xpathConditions.join(" and ")}]`;
        } else {
          // Fallback if only aria/regex criteria (can't be expressed in XPath easily)
          xpath = `//*`;
        }

        const rawCandidates = await driver.$$(xpath);
        candidates = Array.isArray(rawCandidates)
          ? rawCandidates
          : Array.from(rawCandidates || []);
      }

      // Skip if no candidates found
      if (candidates.length === 0) {
        // Same immediate-return rule as the tail of the loop: don't sleep out
        // a budget that's already gone.
        if (Date.now() - startTime >= timeout) break;
        await new Promise((resolve) => setTimeout(resolve, pollingInterval));
        continue;
      }

      // Filter candidates by all criteria - check elements sequentially to avoid hangs
      const matchedElements: any[] = [];
      // Elements whose displayed or source text matches, but not both. Any full
      // match ranks above them, so a spec keeps its target (ADR 01258).
      const partialMatches: any[] = [];
      let matchedCriteria: string[] = [];

      for (const element of candidates) {
        if (!elementText && !elementId && !elementTestId && !elementClass && !elementAttribute && !elementAria) {
          // No criteria to check, should happen if only selector was used
          matchedElements.push(element);
          matchedCriteria = ["selector"];
          if (!all) break;
          continue;
        }
        try {
          // Build array of check promises to run in parallel
          const checks: any[] = [];
          const checkTypes: any[] = [];

          if (elementText) {
            checks.push(element.getText());
            checkTypes.push({ type: "elementText", value: elementText });
          }

          if (elementAria) {
            // Chrome computes a name only through the session, for an element
            // of the frame it switched to (frames.ts).
            checks.push(
              driver.isFrame
                ? driver.browser.getElementComputedLabel(element.elementId)
                : element.getComputedLabel()
            );
            checkTypes.push({ type: "elementAria", value: elementAria });
          }

          if (elementId) {
            checks.push(element.getAttribute("id"));
            checkTypes.push({ type: "elementId", value: elementId });
          }

          if (elementTestId) {
            checks.push(element.getAttribute("data-testid"));
            checkTypes.push({ type: "elementTestId", value: elementTestId });
          }

          if (elementClass) {
            checks.push(hasAllClasses(element, elementClass));
            checkTypes.push({ type: "elementClass", value: elementClass });
          }

          if (elementAttribute) {
            checks.push(matchesAttributes(element, elementAttribute));
            checkTypes.push({
              type: "elementAttribute",
              value: elementAttribute,
            });
          }

          // If no checks were added, we can't match
          if (checks.length === 0) {
            continue;
          }

          // Execute all checks in parallel
          const checkResults = await Promise.allSettled(checks);

          // Track criteria matched for this element
          const elementCriteriaUsed: string[] = [];
          let allChecksPassed = true;
          let partial = false;

          // Validate all check results
          for (let i = 0; i < checkResults.length; i++) {
            const checkResult = checkResults[i];
            const checkType = checkTypes[i];

            if (checkResult.status === "rejected") {
              allChecksPassed = false;
              break;
            }

            const actualValue = checkResult.value;

            // Handle different check types
            if (
              checkType.type === "elementClass" ||
              checkType.type === "elementAttribute"
            ) {
              // These return boolean directly from helper functions
              if (!actualValue) {
                allChecksPassed = false;
                break;
              }
              elementCriteriaUsed.push(checkType.type);
            } else {
              // Text/aria/id/testId checks need pattern matching. Text values
              // (elementText / elementAria) match after whitespace normalization
              // so a driver's surrounding/collapsed whitespace can't reject an
              // otherwise-identical on-screen string (ADR 01061); ids/testIds
              // stay exact.
              const isTextCriterion =
                checkType.type === "elementText" ||
                checkType.type === "elementAria";
              let matched: boolean;
              if (checkType.type === "elementText" && !isRegexPattern(elementText)) {
                const match = await matchElementText(element, actualValue, elementText, Boolean(selector));
                matched = match !== null;
                partial = match === "partial";
              } else {
                matched = isTextCriterion
                  ? matchesText(actualValue, checkType.value)
                  : matchesPattern(actualValue, checkType.value);
              }
              if (!actualValue || !matched) {
                allChecksPassed = false;
                break;
              }
              elementCriteriaUsed.push(checkType.type);
            }
          }

          // If all checks passed, confirm the element still exists, then
          // we found our element. The existence check runs only for matches
          // (ADR 01131), and asks about this element's own ID: wdio's
          // isExisting() re-runs the whole candidate query (`$$`), which made
          // an `all: true` scan with n matches O(n²) (#757).
          if (allChecksPassed) {
            if (!(await stillExists(driver, element))) continue;
            // Every match passes the same criteria.
            matchedCriteria = elementCriteriaUsed;
            if (partial) {
              partialMatches.push(element);
              continue; // A full match may follow.
            }
            matchedElements.push(element);
            if (!all) break; // Found a match, stop searching
          }
        } catch {
          // Element might have become stale, skip it
          continue;
        }
      }

      // Check if we found a match
      matchedElements.push(...partialMatches);
      if (matchedElements.length > 0) {
        const allCriteria = selector
          ? ["selector", ...matchedCriteria]
          : matchedCriteria;
        return {
          element: matchedElements[0],
          elements: matchedElements,
          foundBy: allCriteria,
          error: null,
        };
      }
    } catch (error) {
      // Through diag, which masks secret values (ADR 01178).
      diag(`Error finding elements: ${(error as any)?.message ?? error}`);
    }

    // No matching elements found. Return now if the budget is spent, so
    // `timeout: 0` is a genuine immediate check.
    if (Date.now() - startTime >= timeout) break;
    // Wait before retrying
    await new Promise((resolve) => setTimeout(resolve, pollingInterval));
  } while (Date.now() - startTime < timeout);

  // Timeout reached, return error
  return {
    element: null,
    elements: [],
    foundBy: null,
    error: `Couldn't find an element within \`timeout\` (${timeout} ms).`,
  };
}

// The most candidates one poll judges by meaning (ADR 01314).
const SEMANTIC_CANDIDATE_CAP = 50;
// `elementImage` can't narrow: an image match has no text to judge.
const NARROWING_FIELDS = ["selector", "elementAria", "elementId", "elementTestId", "elementClass", "elementAttribute"] as const;

/**
 * Find an element whose text entails `statement` (ADR 01314). The other
 * finding fields narrow the candidates first; each candidate's normalized text
 * is judged through the host's `semanticMatch`, once per text for the step.
 * Empty text is never asked about. The engine takes one premise per call, so a
 * poll's new texts are one call each.
 */
async function findBySemanticText({
  statement,
  others,
  timeout,
  driver,
  all,
  cacheDir,
  config,
}: {
  statement: string;
  others: Record<(typeof NARROWING_FIELDS)[number] | "elementImage", any>;
  timeout: number;
  driver: any;
  all: boolean;
  cacheDir?: string;
  config?: any;
}) {
  const fail = (error: string) => ({ element: null, elements: [], foundBy: null, error });
  if (others.elementImage) {
    return fail("Couldn't find an element: `elementText.semanticMatch` can't be combined with `elementImage`.");
  }
  const narrowing = NARROWING_FIELDS.find((field) => others[field]);
  if (!narrowing) {
    return fail("Couldn't find an element: `elementText.semanticMatch` needs `selector` or another finding field to narrow the elements.");
  }
  const host = getHost();
  // Verdicts by text, for this step.
  const verdicts = new Map<string, SemanticMatchResult>();
  const judge = async (text: string): Promise<SemanticMatchResult> => {
    if (!host.semanticMatch) return { skipped: "this host can't run one" };
    try {
      return await host.semanticMatch({ statement, streams: [{ name: "elementText", text }], config });
    } catch (error: any) {
      // A bug, not a model or config problem; the detail goes to the debug log.
      diag(`semanticMatch error: ${error?.stack ?? error}`);
      return { failed: "an unexpected error stopped the check" };
    }
  };
  const startTime = Date.now();
  // `timeout: 0` checks once, so its one poll judges every new text.
  const expired = () => timeout > 0 && Date.now() - startTime >= timeout;
  const { elementImage: _image, ...narrowers } = others;
  do {
    const found: any = await findElementByCriteria({ ...narrowers, timeout: 0, driver, all: true, cacheDir, config });
    const candidates: any[] = found.elements ?? [];
    // A narrowing error that isn't a plain miss won't clear by waiting.
    // ponytail: told apart by the miss message, the only other error the narrowing call returns.
    if (found.error && !candidates.length && !String(found.error).startsWith("Couldn't find an element within")) return fail(found.error);
    if (candidates.length > SEMANTIC_CANDIDATE_CAP) {
      return fail(
        `Couldn't find an element: \`${narrowing}\` matched ${candidates.length} elements, more than the ${SEMANTIC_CANDIDATE_CAP} \`elementText.semanticMatch\` judges. Narrow \`${narrowing}\`.`
      );
    }
    const matched: { element: any; result: SemanticMatchResult }[] = [];
    // Normalized text, or null when the element is gone or has none.
    const textOf = async (element: any) => {
      try {
        return normalizeText(await element.getText()) || null;
      } catch {
        return null; // Gone since the poll found it.
      }
    };
    for (let i = 0; i < candidates.length; i++) {
      const element = candidates[i];
      const text = await textOf(element);
      if (!text) continue;
      if (!verdicts.has(text)) {
        if (expired()) {
          // The step's time is up, even partway through this poll. Without
          // `all`, a later candidate can still match from the cache. With
          // `all`, a partial set would pass as every match, so it fails instead.
          if (!all) continue;
          const left = new Set([text]);
          for (const rest of candidates.slice(i + 1)) {
            const restText = await textOf(rest);
            if (restText && !verdicts.has(restText)) left.add(restText);
          }
          return fail(
            `Couldn't find every element: \`elementText.semanticMatch\` ran out of time with ${left.size} texts left to judge. Raise \`timeout\`.`
          );
        }
        const result = await judge(text);
        if ("failed" in result) return fail(`Couldn't find an element: ${result.failed}.`);
        if ("skipped" in result) return fail(`Couldn't find an element: couldn't run the decision model, because ${result.skipped}.`);
        verdicts.set(text, result);
      }
      const result = verdicts.get(text)!;
      if ("verdict" in result && result.verdict === "entailment") {
        // The judge can be slow; the cached verdict makes a retry next poll cheap.
        if (!(await stillExists(driver, element))) continue;
        // A streaming reply can change while it's judged; the new text waits for its own verdict.
        if ((await textOf(element)) !== text) continue;
        matched.push({ element, result });
        if (!all) break;
      }
    }
    if (matched.length) {
      return {
        element: matched[0].element,
        elements: matched.map((m) => m.element),
        foundBy: [...new Set([...[found.foundBy ?? narrowing].flat(), "elementText"])],
        error: null,
        semanticMatch: matched[0].result,
      };
    }
    if (Date.now() - startTime >= timeout) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() - startTime < timeout);
  // The closest is the most entailing text, shown with its own verdict.
  const judged = [...verdicts.values()].filter((r): r is Extract<SemanticMatchResult, { verdict: string }> => "verdict" in r);
  const closest = judged.sort((a, b) => b.probabilities.entailment - a.probabilities.entailment)[0];
  const option = closest && (closest.verdict === "unsure" ? "entailment" : closest.verdict);
  return fail(
    `Couldn't find an element whose text entails \`semanticMatch\` after ${timeout} ms. Checked ${verdicts.size} texts.` +
      (closest ? ` Closest: ${closest.verdict} ${closest.probabilities[option as "entailment"].toFixed(2)}.` : "")
  );
}
