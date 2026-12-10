// Node side of the recorder (ADR 01269): inject the capture into whatever page
// the WebDriver session shows, and take its buffered events.
import { installRecorder } from "./capture.js";
import { eventsToSteps, type RecorderEvent } from "./steps.js";

const DRAIN = "return window.__ddRecorder ? window.__ddRecorder.drain() : null;";
const INSTALL = `(${installRecorder.toString()})(); return window.__ddRecorder.drain();`;
// Top frame only: an iframe's page load isn't a step.
const PRELOAD = `() => { if (window.top === window) (${installRecorder.toString()})(); }`;

/**
 * Install the capture as each new document starts, so a click right after a
 * page load isn't lost. Needs a BiDi session (Chrome, ADR 01219); elsewhere
 * `drainPage` installs it on the next poll.
 */
export async function preloadRecorder(runner: any): Promise<void> {
  try {
    await runner.scriptAddPreloadScript?.({ functionDeclaration: PRELOAD });
  } catch {
    // No BiDi: polling installs the capture instead.
  }
}

/** Drain the page's recorder, installing it first on a page that lacks it. */
export async function drainPage(runner: any): Promise<RecorderEvent[]> {
  let events = await runner.execute(DRAIN);
  if (!Array.isArray(events)) events = (await runner.execute(INSTALL)) || [];
  return checkLocators(runner, events);
}

const ELEMENT_KEY = "element-6066-11e4-a52e-4f735466cecf";

/**
 * Re-choose each event's locator with the runner's own find (ADR 01269): the
 * first candidate that finds exactly one element, the target or one inside it.
 * A target that's gone (the page navigated) keeps the capture's choice.
 */
export async function checkLocators(runner: any, events: any[]): Promise<RecorderEvent[]> {
  let find: any;
  for (const event of events) {
    const { ref, candidates } = event;
    delete event.ref;
    delete event.candidates;
    if (!ref) continue;
    const target = await runner
      .execute((r: string) => (window as any).__ddRecorder?.take(r) ?? null, ref)
      .catch(() => null);
    if (!target?.[ELEMENT_KEY]) continue;
    find ??= (await import("../core/tests/findStrategies.js")).findElementByCriteria;
    // A pick (ADR 01270): every locator's count is the runner's.
    if (event.type === "pick") {
      for (const l of event.element?.locators ?? []) {
        const found = await find({ ...l.locator, driver: runner, timeout: 0, all: true }).catch(() => ({}));
        l.matches = found.elements?.length ?? 0;
      }
      continue;
    }
    if (!Array.isArray(candidates)) continue;
    // ponytail: one runner find per candidate, so an `elementAria` candidate
    // scans every element's accessible name, as a find step would.
    for (const locator of candidates) {
      const found = await find({ ...locator, driver: runner, timeout: 0, all: true }).catch(() => ({}));
      const [only] = found.elements ?? [];
      if (found.elements?.length !== 1) continue;
      const inside =
        only.elementId === target[ELEMENT_KEY] ||
        (await runner.execute((a: Element, b: Element) => a.contains(b), target, only).catch(() => false));
      if (inside) {
        event.locator = locator;
        break;
      }
    }
  }
  return events;
}

/** Wrap recorded events as a v3 spec with one test. */
export function buildSpec(events: RecorderEvent[], url: string) {
  return {
    tests: [{ description: `Recorded from ${url}`, steps: eventsToSteps(events) }],
  };
}
