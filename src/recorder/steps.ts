// Turn raw recorder events into Doc Detective v3 steps (ADR 01269).
//
// Shared by the `record` CLI command and the browser extension. The extension
// build serializes this function with `.toString()`, so it must stay
// self-contained: no imports, no references to module-level helpers.

export type Locator = Record<string, string>;

export type RecorderEvent =
  | { type: "navigate"; url: string }
  | { type: "click"; locator: Locator }
  | { type: "input"; locator: Locator; value: string; password?: boolean }
  | { type: "key"; key: string; locator: Locator };

export function eventsToSteps(events: RecorderEvent[]): any[] {
  const SPECIAL: Record<string, string> = {
    Enter: "$ENTER$",
    Tab: "$TAB$",
    Escape: "$ESCAPE$",
  };
  const steps: any[] = [];
  let seenNavigate = false;
  let interacted = false;
  // The open `type` step and the field it belongs to, so later input into the
  // same field replaces its value instead of adding a step.
  let typing: { step: any; field: string } | null = null;

  for (const event of events || []) {
    if (event.type === "navigate") {
      if (!seenNavigate || !interacted) steps.push({ goTo: event.url });
      seenNavigate = true;
      interacted = false;
      typing = null;
    } else if (event.type === "click") {
      steps.push({ click: { ...event.locator } });
      interacted = true;
      typing = null;
    } else if (event.type === "input") {
      const field = JSON.stringify(event.locator);
      const keys = event.password ? "$PASSWORD" : event.value;
      if (typing && typing.field === field) {
        typing.step.type.keys = keys;
      } else {
        typing = { step: { type: { keys, ...event.locator } }, field };
        steps.push(typing.step);
      }
      interacted = true;
    } else if (event.type === "key" && SPECIAL[event.key]) {
      const token = SPECIAL[event.key];
      if (typing && typing.field === JSON.stringify(event.locator)) {
        // Folding a key closes the step (typing = null below), so keys is still a string.
        typing.step.type.keys = [typing.step.type.keys, token];
      } else {
        steps.push({ type: { keys: token, ...event.locator } });
      }
      interacted = true;
      typing = null;
    }
  }
  // Input that ended empty (typed, then cleared) has nothing to replay.
  return steps.filter((s) => !(s.type && s.type.keys === ""));
}
