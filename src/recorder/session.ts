// Node side of the recorder (ADR 01288): inject the capture into whatever page
// the WebDriver session shows, and take its buffered events.
import { installRecorder } from "./capture.js";
import { eventsToSteps, type RecorderEvent } from "./steps.js";

const DRAIN = "return window.__ddRecorder ? window.__ddRecorder.drain() : null;";
const INSTALL = `(${installRecorder.toString()})(); return window.__ddRecorder.drain();`;
// Every frame (ADR 01289): an iframe's capture hands its events to the top
// frame's, which sends them. `out`, when given, is a BiDi channel that carries
// each event out of the page as JSON.
const PRELOAD = `(out) => (${installRecorder.toString()})(out && ((event) => out(JSON.stringify(event))), true)`;
const CHANNEL = "doc-detective-recorder";

/**
 * Install the capture as each new document starts, so a click right after a
 * page load isn't lost. Needs a BiDi session (Chrome, ADR 01219); elsewhere
 * `drainPage` installs it on the next poll. With `onEvent`, each event leaves
 * the page over a BiDi channel as it happens, so a form posted to another
 * origin between polls isn't lost with the first origin's sessionStorage.
 * Returns whether that channel is open.
 *
 * `context` is the recorded page's window: the capture runs only there and in
 * its iframes (a preload scoped to a window covers the window's frames), and
 * only the top frame's messages count, so clicks in the Recorder window
 * (ADR 01270, same Chrome session) never become steps.
 */
export async function preloadRecorder(
  runner: any,
  onEvent?: (event: RecorderEvent) => void,
  context?: string
): Promise<boolean> {
  let channel = false;
  try {
    if (!runner.scriptAddPreloadScript) return false;
    if (onEvent) {
      try {
        await runner.sessionSubscribe({ events: ["script.message"] });
        runner.on("script.message", (message: any) => {
          if (context && message?.source?.context && message.source.context !== context) return;
          if (message?.channel !== CHANNEL || message.data?.type !== "string") return;
          // A page script can post on this channel too: skip what isn't JSON rather than throw.
          let event;
          try {
            event = JSON.parse(message.data.value);
          } catch {
            return;
          }
          onEvent(event);
        });
        channel = true;
      } catch {
        // No message events: the page buffers events for drainPage instead.
      }
    }
    await runner.scriptAddPreloadScript({
      functionDeclaration: PRELOAD,
      ...(context ? { contexts: [context] } : {}),
      ...(channel ? { arguments: [{ type: "channel", value: { channel: CHANNEL } }] } : {}),
    });
    return channel;
  } catch {
    // No BiDi: polling installs the capture instead.
    return false;
  }
}

/**
 * Drain the page's recorder, installing it first on a page that lacks it.
 * ponytail: this install reaches the top frame only, so without BiDi's preload
 * nothing inside an iframe records; install per frame here if a browser needs it.
 */
export async function drainPage(runner: any): Promise<RecorderEvent[]> {
  let events = await runner.execute(DRAIN);
  if (!Array.isArray(events)) events = (await runner.execute(INSTALL)) || [];
  return checkLocators(runner, events);
}

const ELEMENT_KEY = "element-6066-11e4-a52e-4f735466cecf";

/**
 * Re-choose each event's locator with the runner's own find (ADR 01288): the
 * first candidate that finds exactly one element, the target or one inside it.
 * A target that's gone (the page navigated) keeps the capture's choice.
 * An event from inside an iframe is checked inside its `frame` (ADR 01289).
 * Only the CLI runs this. The extension has no runner, so its locators stay unchecked.
 */
export async function checkLocators(runner: any, events: any[]): Promise<RecorderEvent[]> {
  for (const event of events) {
    const { ref, candidates, counts } = event;
    delete event.ref;
    delete event.candidates;
    delete event.counts;
    if (!ref) continue;
    const frame = event.frame ?? event.element?.frame;
    const entered: any = frame
      ? await (await import("../core/tests/frames.js")).enterFrames({ driver: runner, frame, timeout: 0 }).catch(() => ({ error: "gone" }))
      : { scope: runner, leave: async () => {} };
    // The frame is gone: the capture's choice stands.
    if (entered.error !== undefined) continue;
    try {
      await checkOne(entered.scope, event, ref, candidates, counts);
    } finally {
      await entered.leave();
    }
  }
  return events;
}

let find: any;

// `scope` is the page, or the frame the event happened in.
async function checkOne(scope: any, event: any, ref: string, candidates: any, counts: any) {
  const target = await scope
    .execute((r: string) => (window as any).__ddRecorder?.take(r) ?? null, ref)
    .catch(() => null);
  if (!target?.[ELEMENT_KEY]) return;
  find ??= (await import("../core/tests/findStrategies.js")).findElementByCriteria;
  // A pick (ADR 01270): every locator's count is the runner's.
  if (event.type === "pick") {
    for (const l of event.element?.locators ?? []) {
      const found = await find({ ...l.locator, driver: scope, timeout: 0, all: true }).catch(() => ({}));
      l.matches = found.elements?.length ?? 0;
    }
    return;
  }
  if (!Array.isArray(candidates)) return;
  // ponytail: one runner find per candidate, so an `elementAria` candidate
  // scans every element's accessible name, as a find step would.
  for (const [i, locator] of candidates.entries()) {
    // Ambiguous when the event happened: a handler may have removed the
    // twin since. A count of 0 means the page couldn't tell, so it stays.
    if (counts?.[i] > 1) continue;
    const found = await find({ ...locator, driver: scope, timeout: 0, all: true }).catch(() => ({}));
    const [only] = found.elements ?? [];
    if (found.elements?.length !== 1) continue;
    const inside =
      only.elementId === target[ELEMENT_KEY] ||
      (await scope.execute((a: Element, b: Element) => a.contains(b), target, only).catch(() => false));
    if (inside) {
      event.locator = locator;
      break;
    }
  }
}

/** Wrap recorded events as a v3 spec with one test. */
export function buildSpec(events: RecorderEvent[], url: string) {
  return {
    tests: [{ description: `Recorded from ${url}`, steps: eventsToSteps(events) }],
  };
}
