// The helper event shape of ADR 01272: what the Windows helper writes and what
// the Android capture builds, so one consumer handles both. Internal, not a
// public interface.
import type { InspectNode } from "../inspect/tree.js";

/** ADR 01271's tree shape without `ref`, `testId`, and `children`. Physical or device pixels. */
export type NativeElement = Pick<InspectNode, "role" | "name" | "text" | "id" | "bounds">;

/**
 * `stale` (Android): the click was hit-tested against a page source fetched
 * before the previous tap. `before`: the field's length when it took focus;
 * Windows sends it on the first input since focus, never for a password.
 * Android never sends `elevated`.
 */
export type HelperEvent =
  | { event: "ready" }
  | { event: "click"; x: number; y: number; element: NativeElement; stale?: true }
  | { event: "input"; value: string; element: NativeElement; password?: undefined; before?: number }
  | { event: "input"; password: true; element: NativeElement; value?: undefined; before?: number }
  | { event: "key"; key: "Enter" | "Tab" | "Escape"; element: NativeElement | null }
  // Android: a drag. `direction` is the finger's, as the swipe step reads it;
  // `distance` its travel as a fraction of the screen along that axis.
  | { event: "swipe"; direction: "up" | "down" | "left" | "right"; distance: number }
  | { event: "elevated"; window: string }
  // macOS (ADR 01281): the target app terminated; the helper exits 0 after it.
  | { event: "closed" }
  // `code` (macOS helper, ADR 01281): why it couldn't start, for the recorder's message.
  | { event: "error"; message: string; code?: MacosErrorCode };

/** The macOS helper's start failures (ADR 01281). */
export type MacosErrorCode = "accessibility" | "input-monitoring" | "no-display" | "no-simulator-window";

/**
 * iOS (ADR 01281): the macOS helper's raw click on the target Simulator window.
 * `x`, `y`, and `screen` (the device screen's frame in the window) are global
 * display points. Node maps it to device points and hit-tests the page source.
 */
export type SimulatorClick = { event: "simulator-click"; x: number; y: number; screen: { x: number; y: number; width: number; height: number } };

/** What the macOS helper writes: ADR 01272's events, plus iOS's raw click. */
export type MacosHelperEvent = HelperEvent | SimulatorClick;
