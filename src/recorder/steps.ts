// Turn raw recorder events into Doc Detective v3 steps (ADR 01269).
//
// Shared by the `record` CLI command and the browser extension. The extension
// build serializes this function with `.toString()`, so it must stay
// self-contained: no imports, no references to module-level helpers.

export type Locator = Record<string, string>;

export type RecorderEvent =
  // `direct`: the page wasn't opened from another page (address bar, reload,
  // back/forward), so no recorded click or key caused it.
  | { type: "navigate"; url: string; direct?: boolean }
  | { type: "click"; locator: Locator }
  // `before`: how many characters the field held before this edit.
  | { type: "input"; locator: Locator; value: string; password?: boolean; before?: number }
  // No locator: the key went to something other than a text field.
  | { type: "key"; key: string; locator?: Locator };

export function eventsToSteps(events: RecorderEvent[]): any[] {
  const SPECIAL: Record<string, string> = {
    Enter: "$ENTER$",
    Tab: "$TAB$",
    Escape: "$ESCAPE$",
  };
  const steps: any[] = [];
  let seenNavigate = false;
  let interacted = false;
  // The open `type` step, the field it belongs to, and the keys that delete
  // what the field held first, so later input into the same field replaces
  // its value instead of adding a step.
  let typing: { step: any; field: string; clear: string[] } | null = null;

  for (const event of events || []) {
    if (event.type === "navigate") {
      if (!seenNavigate || !interacted || event.direct) steps.push({ goTo: event.url });
      seenNavigate = true;
      interacted = false;
      typing = null;
    } else if (event.type === "click") {
      steps.push({ click: { ...event.locator } });
      interacted = true;
      typing = null;
    } else if (event.type === "input") {
      const field = JSON.stringify(event.locator);
      if (!typing || typing.field !== field) {
        // `type` clicks the field, so the caret can land anywhere: one Delete
        // and one Backspace per character empties it.
        const n = event.before || 0;
        const clear = [...Array(n).fill("$DELETE$"), ...Array(n).fill("$BACKSPACE$")];
        typing = { step: { type: { ...event.locator } }, field, clear };
        steps.push(typing.step);
      }
      const value = event.password ? "$PASSWORD" : event.value;
      const keys = value ? [...typing.clear, value] : typing.clear;
      typing.step.type = { keys: keys.length === 1 ? keys[0] : keys, ...event.locator };
      interacted = true;
    } else if (event.type === "key" && SPECIAL[event.key]) {
      const token = SPECIAL[event.key];
      if (typing && typing.field === JSON.stringify(event.locator)) {
        typing.step.type.keys = [].concat(typing.step.type.keys, token as any);
      } else {
        steps.push({ type: { keys: token, ...event.locator } });
      }
      interacted = true;
      typing = null;
    }
  }
  // Input into an empty field that ended empty has nothing to replay.
  return steps.filter((s) => !(s.type && s.type.keys.length === 0));
}
