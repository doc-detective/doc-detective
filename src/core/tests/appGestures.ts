// Per-platform gesture adapters for app surfaces (phase A6): swipe,
// long-press, device keys, focused typing, and the find auto-scroll step.
// Keyed identically to APP_DRIVER_PLATFORMS in appSurface.ts — adding a
// platform means adding a row in both tables. Rows use each driver's native
// execute extensions where they exist and the shared W3C movement engine
// (movement.ts) where they don't; everything is mockable with a fake
// { execute, getWindowRect, action } driver.

import {
  directionToPoints,
  fractionsToPixels,
  surfaceToAbsolutePixels,
  performMovement,
  DEFAULT_SWIPE_DISTANCE,
  DEFAULT_SWIPE_DURATION,
  MOVEMENT_INSET,
} from "./movement.js";
import type { MovementPoint, SwipeDirection } from "./movement.js";

// Every value this module exports is a constant, and constants export inline
// at their declarations (a top-of-file `export {}` referencing a later
// `const` trips use-before-declaration analysis).
export type { AppGestureAdapter, SwipeGesture };

// A normalized swipe: either direction/distance (shorthand, fractions) or
// from/to (point-to-point, literal pixels relative to the surface's
// top-left), never both — the schema enforces the split.
interface SwipeGesture {
  direction?: SwipeDirection;
  distance?: number;
  from?: MovementPoint;
  to?: MovementPoint;
  duration: number;
}

interface AppGestureAdapter {
  // Swipe the app's window/screen. Throws on driver errors; the step handler
  // wraps them into FAIL results. `rect` (ADR 01036) is the resolved window
  // rect ({x,y,w,h}) for the surface's selected/default window — the desktop
  // adapters use it for coordinate math instead of driver.getWindowRect()
  // (which is one-root-only on Windows and the WHOLE SCREEN on Mac2); the
  // mobile adapters ignore it (their getWindowRect IS the device screen).
  swipe(
    driver: any,
    gesture: SwipeGesture,
    rect?: { x: number; y: number; w: number; h: number }
  ): Promise<void>;
  // Press-and-hold a located element for durationMs.
  longPress(driver: any, element: any, durationMs: number): Promise<void>;
  // Click a located element with a non-left mouse button. Returns {} on
  // success or { error } when the button isn't available on this platform
  // (touch surfaces have no right/middle button; Mac2 has no middle-click).
  // The left-button click stays a plain element.click() in the caller.
  clickButton(
    driver: any,
    element: any,
    button: string
  ): Promise<{ error?: string }>;
  // Plain left click. Optional: platforms without an entry use
  // element.click(). Windows overrides it with the UIA Invoke pattern —
  // the driver's physical click is real mouse input at absolute
  // coordinates, which lands off-target on scaled (HiDPI) displays.
  leftClick?(driver: any, element: any): Promise<void>;
  // Handle one $KEY$ token. Returns {} on success or { error } when the token
  // is meaningless on this platform. Absent on desktop rows — the desktop key
  // vocabulary is a later phase, and typeKeys keeps its rejection.
  pressKey?(driver: any, token: string): Promise<{ error?: string }>;
  // Type text into the currently focused element. Android-only: XCUITest's
  // `mobile: keys` is iPad-only (Xcode 15+), so iOS keeps requiring element
  // criteria for text.
  typeFocused?(driver: any, text: string): Promise<void>;
  // One find-auto-scroll step toward content further down. Returns false when
  // the surface reports it can't scroll further, true otherwise (iOS has no
  // feedback channel, so its row always returns true and the caller's attempt
  // bound is the only stop). Mobile rows only.
  scrollStep?(driver: any): Promise<boolean>;
}

// Android KeyEvent codes (https://developer.android.com/reference/android/view/KeyEvent).
// $HOME$ on an app surface is the DEVICE home button, not cursor-to-line-start
// — the design-doc overload, called out in the type reference docs.
export const ANDROID_KEYCODES: Record<string, number> = {
  // Device keys (the new A6 vocabulary)
  $BACK$: 4,
  $HOME$: 3,
  $APP_SWITCH$: 187,
  $VOLUME_UP$: 24,
  $VOLUME_DOWN$: 25,
  // Common editing keys, mapped onto keycodes for app surfaces
  $ENTER$: 66,
  $RETURN$: 66,
  $TAB$: 61,
  $SPACE$: 62,
  $BACKSPACE$: 67,
  $DELETE$: 112,
  $ESCAPE$: 111,
  $ARROW_UP$: 19,
  $ARROW_DOWN$: 20,
  $ARROW_LEFT$: 21,
  $ARROW_RIGHT$: 22,
  $PAGE_UP$: 92,
  $PAGE_DOWN$: 93,
};

// Physical buttons XCUITest can press (mobile: pressButton).
export const IOS_BUTTONS: Record<string, string> = {
  $HOME$: "home",
  $VOLUME_UP$: "volumeup",
  $VOLUME_DOWN$: "volumedown",
};

// Tokens that fold into typed text on iOS (sent through setValue/addValue).
export const IOS_TEXT_KEYS: Record<string, string> = {
  $ENTER$: "\n",
  $RETURN$: "\n",
  $TAB$: "\t",
  $BACKSPACE$: "\b",
  $DELETE$: "\b",
};

// Device-only keys: pressing these needs no element criteria (there's no
// text field involved in pressing Back or Volume Up).
export const DEVICE_KEYS: Set<string> = new Set([
  "$BACK$",
  "$HOME$",
  "$APP_SWITCH$",
  "$VOLUME_UP$",
  "$VOLUME_DOWN$",
]);

// Normalize the step handler's resolved window rect ({x,y,w,h}, ADR 01036)
// to the driver-rect shape, or fall back to the session's getWindowRect.
async function gestureRect(
  driver: any,
  rect?: { x: number; y: number; w: number; h: number }
): Promise<{ x: number; y: number; width: number; height: number }> {
  if (rect) return { x: rect.x, y: rect.y, width: rect.w, height: rect.h };
  return await driver.getWindowRect();
}

// The window area directional swipes act within, inset per MOVEMENT_INSET.
async function insetWindowArea(driver: any): Promise<{
  left: number;
  top: number;
  width: number;
  height: number;
}> {
  const rect = await driver.getWindowRect();
  return {
    left: Math.round(rect.x + rect.width * MOVEMENT_INSET),
    top: Math.round(rect.y + rect.height * MOVEMENT_INSET),
    width: Math.round(rect.width * (1 - 2 * MOVEMENT_INSET)),
    height: Math.round(rect.height * (1 - 2 * MOVEMENT_INSET)),
  };
}

// XCUITest's dragFromToForDuration takes absolute screen coordinates and a
// float-second duration in [0.5, 60]. `from`/`to` arrive as absolute pixels.
async function iosDrag(
  driver: any,
  from: MovementPoint,
  to: MovementPoint,
  durationMs: number
): Promise<void> {
  await driver.execute("mobile: dragFromToForDuration", {
    duration: Math.min(60, Math.max(0.5, durationMs / 1000)),
    fromX: Math.round(from.x),
    fromY: Math.round(from.y),
    toX: Math.round(to.x),
    toY: Math.round(to.y),
  });
}

// Desktop wheel-scroll sign conventions are only loosely documented; each is
// isolated here so a fixture-observed inversion is a one-line fix.
// NovaWindows deltas are wheel clicks ("positive deltaY = forward rotation");
// a swipe up (revealing content below) is a backward rotation, and a wheel
// click moves roughly 120px of content, so clicks ≈ distance × axis / 120.
function windowsWheelDeltas(
  direction: SwipeDirection,
  distance: number,
  rect: { width: number; height: number }
): { deltaX?: number; deltaY?: number } {
  const clicks = (axis: number) => Math.max(1, Math.round((distance * axis) / 120));
  switch (direction) {
    case "up":
      return { deltaY: -clicks(rect.height) };
    case "down":
      return { deltaY: clicks(rect.height) };
    case "left":
      return { deltaX: clicks(rect.width) };
    case "right":
      return { deltaX: -clicks(rect.width) };
  }
}

// Mac2 deltas are float pixels; XCTest's scroll convention has positive
// deltaY scroll toward content above, so a swipe up is negative deltaY.
function macScrollDeltas(
  direction: SwipeDirection,
  distance: number,
  rect: { width: number; height: number }
): { deltaX: number; deltaY: number } {
  switch (direction) {
    case "up":
      return { deltaX: 0, deltaY: -Math.round(distance * rect.height) };
    case "down":
      return { deltaX: 0, deltaY: Math.round(distance * rect.height) };
    case "left":
      return { deltaX: -Math.round(distance * rect.width), deltaY: 0 };
    case "right":
      return { deltaX: Math.round(distance * rect.width), deltaY: 0 };
  }
}

// A gesture over the window that lands on an open on-screen keyboard is
// swallowed by it, so the page never moves: hide the keyboard first, as a
// user would scroll the page rather than the keyboard (ADR 01280).
async function hideAndroidKeyboard(driver: any): Promise<void> {
  try {
    if (typeof driver.isKeyboardShown === "function" && (await driver.isKeyboardShown())) await driver.hideKeyboard();
  } catch {
    // A keyboard that won't report or hide leaves the gesture as it was.
  }
}

export const APP_GESTURES: Record<string, AppGestureAdapter> = {
  android: {
    async swipe(driver, gesture) {
      await hideAndroidKeyboard(driver);
      if (gesture.from && gesture.to) {
        const rect = await driver.getWindowRect();
        await performMovement({
          driver,
          from: surfaceToAbsolutePixels(rect, gesture.from),
          to: surfaceToAbsolutePixels(rect, gesture.to),
          duration: gesture.duration,
          pointerType: "touch",
        });
        return;
      }
      // Centered on the surface, like iOS: swipeGesture starts at its area's
      // edge, where a downward swipe hits app chrome such as Chrome's toolbar
      // (ADR 01280).
      const rect = await driver.getWindowRect();
      const points = directionToPoints(
        gesture.direction as SwipeDirection,
        gesture.distance ?? DEFAULT_SWIPE_DISTANCE
      );
      await performMovement({
        driver,
        from: fractionsToPixels(rect, points.from),
        to: fractionsToPixels(rect, points.to),
        duration: gesture.duration,
        pointerType: "touch",
      });
    },
    async longPress(driver, element, durationMs) {
      await driver.execute("mobile: longClickGesture", {
        elementId: element.elementId,
        duration: durationMs,
      });
    },
    async clickButton(_driver, _element, button) {
      return {
        error: `Couldn't ${button}-click on an Android app surface: touch input has no ${button} button. Use a left tap, or \`duration\` for a long-press.`,
      };
    },
    async pressKey(driver, token) {
      const keycode = ANDROID_KEYCODES[token];
      if (keycode === undefined) {
        return {
          error: `Couldn't press \`${token}\` on an Android app surface: it has no Android key mapping. Supported keys: ${Object.keys(ANDROID_KEYCODES).join(", ")}.`,
        };
      }
      await driver.execute("mobile: pressKey", { keycode });
      return {};
    },
    async typeFocused(driver, text) {
      await driver.execute("mobile: type", { text });
    },
    async scrollStep(driver) {
      // No keyboard hiding here: closing it can also close transient UI the
      // find is waiting on, such as Chrome's URL bar in edit mode.
      const area = await insetWindowArea(driver);
      // scrollGesture's direction is the CONTENT direction: scrolling "down"
      // views content further down (the finger moves up). Returns true while
      // the container can still scroll that way.
      const source = async () => {
        try {
          return String(await driver.getPageSource());
        } catch {
          return null;
        }
      };
      const before = await source();
      const canScrollMore = await driver.execute("mobile: scrollGesture", {
        ...area,
        direction: "down",
        percent: 0.7,
      });
      if (canScrollMore !== false) return true;
      // Web content (Chrome, WebViews) scrolls while the gesture reports
      // false, so the end is where a swipe changes nothing (ADR 01280).
      return before !== null && (await source()) !== before;
    },
  },

  ios: {
    async swipe(driver, gesture) {
      const rect = await driver.getWindowRect();
      let from: MovementPoint;
      let to: MovementPoint;
      if (gesture.from && gesture.to) {
        from = surfaceToAbsolutePixels(rect, gesture.from);
        to = surfaceToAbsolutePixels(rect, gesture.to);
      } else {
        const points = directionToPoints(
          gesture.direction as SwipeDirection,
          gesture.distance ?? DEFAULT_SWIPE_DISTANCE
        );
        from = fractionsToPixels(rect, points.from);
        to = fractionsToPixels(rect, points.to);
      }
      await iosDrag(driver, from, to, gesture.duration);
    },
    async longPress(driver, element, durationMs) {
      await driver.execute("mobile: touchAndHold", {
        elementId: element.elementId,
        duration: durationMs / 1000,
      });
    },
    async clickButton(_driver, _element, button) {
      return {
        error: `Couldn't ${button}-click on an iOS app surface: touch input has no ${button} button. Use a left tap, or \`duration\` for a long-press.`,
      };
    },
    async pressKey(driver, token) {
      const button = IOS_BUTTONS[token];
      if (button) {
        await driver.execute("mobile: pressButton", { name: button });
        return {};
      }
      if (token === "$BACK$") {
        return {
          error: `Couldn't press \`$BACK$\` on iOS: iOS devices have no system back button. Click the app's own back control instead, for example \`{ "click": { "elementText": "Back", "surface": { "app": "…" } } }\`.`,
        };
      }
      if (token === "$APP_SWITCH$") {
        return {
          error: `Couldn't press \`$APP_SWITCH$\` on an iOS app surface: XCUITest has no app-switcher button. Switch apps by targeting another app surface by name instead.`,
        };
      }
      return {
        error: `Couldn't press \`${token}\` on an iOS app surface: it has no iOS key mapping. Physical buttons: ${Object.keys(IOS_BUTTONS).join(", ")}. Text keys (${Object.keys(IOS_TEXT_KEYS).join(", ")}) type into an element.`,
      };
    },
    // No typeFocused: XCUITest's `mobile: keys` is iPad-only (Xcode 15+), so
    // iOS text typing keeps requiring element criteria.
    async scrollStep(driver) {
      const rect = await driver.getWindowRect();
      const { from, to } = directionToPoints("up", 0.7);
      await iosDrag(
        driver,
        fractionsToPixels(rect, from),
        fractionsToPixels(rect, to),
        DEFAULT_SWIPE_DURATION
      );
      // XCUITest has no can-scroll-more feedback; the caller's attempt bound
      // is the only stop.
      return true;
    },
  },

  windows: {
    async swipe(driver, gesture, windowRect) {
      const rect = await gestureRect(driver, windowRect);
      if (gesture.from && gesture.to) {
        const fromPx = surfaceToAbsolutePixels(rect, gesture.from);
        const toPx = surfaceToAbsolutePixels(rect, gesture.to);
        await driver.execute("windows: clickAndDrag", {
          startX: fromPx.x,
          startY: fromPx.y,
          endX: toPx.x,
          endY: toPx.y,
          durationMs: gesture.duration,
        });
        return;
      }
      const center = fractionsToPixels(rect, { x: 0.5, y: 0.5 });
      const deltas = windowsWheelDeltas(
        gesture.direction as SwipeDirection,
        gesture.distance ?? DEFAULT_SWIPE_DISTANCE,
        rect
      );
      await driver.execute("windows: scroll", {
        x: center.x,
        y: center.y,
        ...deltas,
      });
    },
    async longPress(driver, element, durationMs) {
      // durationMs is NovaWindows' press-to-release hold time.
      await driver.execute("windows: click", {
        elementId: element.elementId,
        durationMs,
      });
    },
    async clickButton(driver, element, button) {
      // `windows: click` accepts left/middle/right/back/forward, but the
      // click.button schema only exposes left/right/middle — so only right and
      // middle ever reach here. Pass the button straight through.
      await driver.execute("windows: click", {
        elementId: element.elementId,
        button,
      });
      return {};
    },
    async leftClick(driver, element) {
      // The UIA Invoke pattern is coordinate-free — the driver's physical
      // click misses on scaled (HiDPI) displays (ADR 01036). Elements that
      // don't support Invoke fall back to the physical click.
      try {
        await driver.execute("windows: invoke", {
          "element-6066-11e4-a52e-4f735466cecf": element.elementId,
        });
      } catch {
        await element.click();
      }
    },
  },

  mac: {
    async swipe(driver, gesture, windowRect) {
      const rect = await gestureRect(driver, windowRect);
      if (gesture.from && gesture.to) {
        const fromPx = surfaceToAbsolutePixels(rect, gesture.from);
        const toPx = surfaceToAbsolutePixels(rect, gesture.to);
        await driver.execute("macos: clickAndDrag", {
          startX: fromPx.x,
          startY: fromPx.y,
          endX: toPx.x,
          endY: toPx.y,
          duration: gesture.duration / 1000,
        });
        return;
      }
      const center = fractionsToPixels(rect, { x: 0.5, y: 0.5 });
      const deltas = macScrollDeltas(
        gesture.direction as SwipeDirection,
        gesture.distance ?? DEFAULT_SWIPE_DISTANCE,
        rect
      );
      await driver.execute("macos: scroll", {
        x: center.x,
        y: center.y,
        ...deltas,
      });
    },
    async longPress(driver, element, durationMs) {
      // Mac2 supports mouse-only W3C actions; prefer the standard chain and
      // fall back to the native extension if the actions endpoint misbehaves.
      try {
        await driver
          .action("pointer", { parameters: { pointerType: "mouse" } })
          .move({ origin: element })
          .down()
          .pause(durationMs)
          .up()
          .perform();
      } catch {
        await driver.execute("macos: clickAndDragAndHold", {
          sourceElementId: element.elementId,
          destinationElementId: element.elementId,
          duration: 0.1,
          holdDuration: durationMs / 1000,
        });
      }
    },
    async clickButton(driver, element, button) {
      // Mac2 has a dedicated right-click but no middle-click command.
      if (button === "right") {
        await driver.execute("macos: rightClick", {
          elementId: element.elementId,
        });
        return {};
      }
      return {
        error: `Couldn't ${button}-click on a macOS app surface: the Mac2 driver has no ${button}-click. Use a left click or a right-click.`,
      };
    },
  },
};
