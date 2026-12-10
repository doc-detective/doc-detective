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
  const events = await runner.execute(DRAIN);
  if (Array.isArray(events)) return events;
  return (await runner.execute(INSTALL)) || [];
}

/** Wrap recorded events as a v3 spec with one test. */
export function buildSpec(events: RecorderEvent[], url: string) {
  return {
    tests: [{ description: `Recorded from ${url}`, steps: eventsToSteps(events) }],
  };
}
