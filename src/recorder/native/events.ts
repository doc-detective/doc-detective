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
  | { event: "error"; message: string };
