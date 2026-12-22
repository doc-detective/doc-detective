import { validate } from "../../common/src/validate.js";
import { invalidStepMessage, isDeviceWebContext } from "../utils.js";
import { switchToSurface } from "./browserSurface.js";
import {
  findAppElement,
  ensureAppForeground,
} from "./appSurface.js";
import {
  resolveTargetSurface,
  type ActiveSurfaceTracker,
} from "./activeSurface.js";
import {
  resolveAppWindow,
  activeAppWindow,
  scopedFindRoot,
} from "./appWindows.js";
import { APP_GESTURES } from "./appGestures.js";
import { performElementPress } from "./movement.js";
import {
  findElementByShorthand,
  findElementByCriteria,
  setElementOutputs,
  collectNearMatches,
} from "./findStrategies.js";
import { typeKeys } from "./typeKeys.js";
import { frameConflict, enterFrames } from "./frames.js";
import { moveTo } from "./moveTo.js";
import { wait } from "./wait.js";
import { isRecordingActive } from "./ffmpegRecorder.js";
import {
  buildConditionContext,
  evaluateImplicitAssertions,
} from "../routing.js";
import type { ImplicitAssertionSpec } from "../routing.js";
import { RECORDING_PACE_MS } from "./timing.js";

export { findElement };

// Unified assertion model: element EXISTENCE is the single implicit
// verification. Whether an element matching ALL of the requested criteria
// (selector/text/id/testId/class/attribute/aria AND-logic, or the shorthand
// string path) was located is computed and EXPOSED as `outputs.found`, so the
// implicit check is a trivial expression over it (`$$outputs.found == true`).
// `outputs.found` and `result.assertions` are part of find's CONTRACT for
// downstream consumers (conditions / custom assertions). `outputs.element.*`
// and `outputs.rawElement` are preserved exactly as before. The interactions
// the action performs (`moveTo` / `click` / `type` sub-effects) remain
// EXECUTION, not assertions: a failure there sets FAIL with NO extra assertion
// record, preserving prior behavior.
//
// Evaluate the single existence spec through the shared engine and set
// `result.assertions` + `result.status`. On the success path this runs once,
// after which sub-effects can still flip the status to FAIL (execution error).
async function finalizeFound({ result }: { result: any }) {
  const specs: ImplicitAssertionSpec[] = [
    { statement: "$$outputs.found == true", severity: "fail" },
  ];
  const ctx = buildConditionContext({ outputs: result.outputs });
  const { assertions, status } = await evaluateImplicitAssertions(specs, ctx);
  result.assertions = assertions;
  result.status = status;
  return result;
}

// Find a single element. `nearMatches: false` skips the near-match collector
// for a caller that doesn't report it, such as annotations (ADR 01194).
async function findElement({ config, step, driver, click, appSession, processRegistry, surfaceTracker, nearMatches = true }: { config: any; step: any; driver: any; click?: any; appSession?: any; processRegistry?: Map<string, any>; surfaceTracker?: ActiveSurfaceTracker; nearMatches?: boolean }) {
  let result: any = {
    status: "PASS",
    description: "Found an element matching selector.",
    outputs: {},
  };

  // Validate step payload
  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }
  // Accept coerced and defaulted values
  step = isValidStep.object;

  // Uniform surface routing (ADR 01081): classify the step's target — the
  // explicit `surface` reference, or the context's active surface — before
  // any execution. Every kind resolves through the same rule; only the
  // execution below differs per kind.
  const target = resolveTargetSurface({
    surface: typeof step.find === "object" && step.find !== null ? step.find.surface : undefined,
    tracker: surfaceTracker,
    driver,
    appSession,
    processRegistry,
  });
  if (target.kind === "error") {
    result.status = "FAIL";
    result.description = target.message;
    return result;
  }
  const conflict = frameConflict(step.find, target.kind);
  if (conflict) {
    result.status = "FAIL";
    result.description = conflict;
    return result;
  }
  if (target.kind === "process") {
    // A background process has no elements to locate or click — a capability
    // gap, not a reroute.
    result.status = "FAIL";
    result.description = `The resolved surface is the background process "${target.name}", which doesn't support find or click steps. Target a browser or app surface with \`surface\`, or send input with a type step.`;
    return result;
  }

  // Native app surfaces (phase A1): a find that resolves to an app surface
  // runs on the app session's driver via the platform's semantic-locator
  // mapping. click delegates here, so app clicks ride the same path.
  if (target.kind === "app") {
    const appRef = { entry: target.entry, window: target.window };
    // The browser shorthand string maps to the app column's nearest
    // equivalent: the element's text.
    const findSpec: any =
      typeof step.find === "string" ? { elementText: step.find } : step.find;
    {
      // Window selectors (ADR 01036): resolve to a real window — Windows
      // re-roots the session (sticky), macOS holds the window element and
      // scopes the find under it. Without a selector, macOS steps keep
      // acting on the sticky active window.
      let windowTarget: any = null;
      if (appRef.window !== undefined) {
        const resolved = await resolveAppWindow({
          entry: appRef.entry!,
          selector: appRef.window,
          timeoutMs: findSpec.timeout ?? 5000,
        });
        if (!resolved.ok) {
          result.status = "FAIL";
          result.description = resolved.message;
          return result;
        }
        windowTarget = resolved.target;
      } else {
        windowTarget = await activeAppWindow(appRef.entry!);
      }
      // Activate this app on its shared Android device session (no-op on
      // desktop / when already foreground) before locating. Also moves the
      // ACTIVE-SURFACE pointer, so an explicit reference persists for later
      // surface-less steps.
      const switched = await ensureAppForeground(appRef.entry!, appSession);
      if (switched.error) {
        result.status = "FAIL";
        result.description = switched.error;
        return result;
      }
      const appDriver = appRef.entry!.driver;
      const found = await findAppElement({
        driver: appDriver,
        criteria: findSpec,
        // ?? so an explicit `timeout: 0` (schema minimum) stays an
        // immediate check instead of being clobbered to the default.
        timeout: findSpec.timeout ?? 5000,
        platform: appRef.entry!.platform,
        root: scopedFindRoot(appRef.entry!, windowTarget),
      });
      if (found.error) {
        result.description = found.error;
        result.outputs.found = false;
        return await finalizeFound({ result });
      }
      result.outputs.found = true;
      // Expose the driver handle the same way the browser path does (via
      // setElementOutputs), so callers that need real geometry — screenshot
      // annotations reading getElementRect — can work on app surfaces too.
      // runStep strips `rawElement` from the result after every step, so it
      // never reaches a report.
      result.outputs.rawElement = found.element;
      try {
        result.outputs.element = { text: await found.element.getText() };
      } catch {
        // Text extraction is best-effort on native elements.
      }
      await finalizeFound({ result });
      if (findSpec.moveTo || findSpec.type) {
        result.status = "FAIL";
        result.description +=
          " The moveTo/type sub-effects aren't supported on app surfaces; use a separate `type` step targeting the app surface.";
        return result;
      }
      // find.click is { button, duration } in the effective step (ADR 01175).
      // A string find carries none, so a click step's click is a left click.
      const clickSpec = findSpec.click || (click && { button: "left" });
      if (clickSpec) {
        const { button, duration } = clickSpec;
        const gestures =
          APP_GESTURES[appRef.entry!.platform ?? "windows"];
        if (duration && button !== "left") {
          // A long-press on an app surface is a primary-button press-and-hold;
          // the adapters don't hold a non-left button. Reject the combination
          // rather than silently long-pressing the left button.
          result.status = "FAIL";
          result.description += ` A long-press on an app surface uses the primary button; drop \`button: "${button}"\` or the \`duration\`.`;
          return result;
        }
        if (duration) {
          // Long-press (phase A6): dispatch to the platform's gesture adapter
          // (longClickGesture / touchAndHold / windows: click durationMs /
          // Mac2 W3C mouse chain). Press-and-hold is the primary button.
          try {
            await gestures.longPress(appDriver, found.element, duration);
            result.description += ` Long-pressed element (${duration}ms).`;
          } catch (error: any) {
            result.status = "FAIL";
            result.description += ` Couldn't long-press element (duration ${duration}ms). Error: ${error.message}`;
          }
        } else if (button !== "left") {
          // Non-left click: the drivers that can do it honor the button
          // (NovaWindows windows: click, Mac2 macos: rightClick); touch
          // surfaces and Mac2's absent middle-click return an actionable error.
          try {
            const clicked = await gestures.clickButton(
              appDriver,
              found.element,
              button
            );
            if (clicked.error) {
              result.status = "FAIL";
              result.description += ` ${clicked.error}`;
            } else {
              result.description += ` ${button}-clicked element.`;
            }
          } catch (error: any) {
            result.status = "FAIL";
            result.description += ` Couldn't ${button}-click element. Error: ${error.message}`;
          }
        } else {
          try {
            if (gestures?.leftClick) {
              await gestures.leftClick(appDriver, found.element);
            } else {
              await found.element.click();
            }
            result.description += " Clicked element.";
          } catch (error: any) {
            result.status = "FAIL";
            result.description += ` Couldn't click element. Error: ${error.message}`;
          }
        }
      }
      return result;
    }
  }

  // Browser execution path. An explicit reference focuses the requested
  // session + window/tab first, and the surface stays active afterward
  // (active = most recently focused). click delegates here, so its `surface`
  // rides along in the constructed find step. A cross-session reference
  // resolves to that session's driver.
  if (target.surface !== undefined) {
    const switched = await switchToSurface(driver, target.surface);
    if (!switched.ok) {
      result.status = "FAIL";
      result.description = switched.message;
      return result;
    }
    driver = switched.driver ?? driver;
  }

  const entered = await enterFrames({ driver, frame: step.find.frame, timeout: step.find.timeout });
  if (entered.error !== undefined) {
    result.description = entered.error;
    result.outputs.found = false;
    return await finalizeFound({ result });
  }
  try {
    return await findInBrowser({ config, step, driver, scope: entered.scope, timeout: entered.timeout, click, nearMatches, result });
  } finally {
    await entered.leave();
  }
}

// Finds the element and runs its sub-effects. `scope` is the page or the frame
// to search. `driver` is the session, for what belongs to the whole window.
async function findInBrowser({ config, step, driver, scope, timeout, click, nearMatches, result }: { config: any; step: any; driver: any; scope: any; timeout: number; click?: any; nearMatches: boolean; result: any }) {
  // Handle combo selector/text string
  if (typeof step.find === "string") {
    const { element, foundBy } = await findElementByShorthand({
      string: step.find,
      driver,
    });
    if (element) {
      result.description += ` Found element by ${foundBy}.`;
      result.outputs = await setElementOutputs({ element });
      result.outputs.found = true;
      await finalizeFound({ result });
      // Shorthand carries no sub-effect fields, so button defaults to left.
      // Argument-less click() maps to the classic element-click endpoint;
      // passing options makes wdio emit W3C pointer actions, which device
      // browsers (XCUITest web context, phase A5) reject.
      if (click) {
        try {
          await element.click();
          result.description += " Clicked element.";
        } catch (error: any) {
          result.status = "FAIL";
          result.description += ` Couldn't click element. Error: ${error.message}`;
          return result;
        }
      }
      if (isRecordingActive(driver)) {
        await wait({ config: config, step: { wait: RECORDING_PACE_MS }, driver: driver });
      }
      return result;
    } else {
      // No matching elements: expose found=false and still evaluate so the
      // existence assertion FAILs (don't early-return before the spec).
      result.description = `Couldn't find element \`${step.find}\`.`;
      result.outputs.found = false;
      if (nearMatches) result.outputs.nearMatches = await collectNearMatches({ driver, find: step.find });
      return await finalizeFound({ result });
    }
  }
  // Find element (and match text and other criteria)
  let element: any;

  // Use the new comprehensive finding function
  const {
    element: foundElement,
    foundBy,
    error,
    semanticMatch,
  }: any = await findElementByCriteria({
    selector: step.find.selector || undefined,
    elementText: step.find.elementText || undefined,
    elementId: step.find.elementId,
    elementTestId: step.find.elementTestId,
    elementClass: step.find.elementClass,
    elementAttribute: step.find.elementAttribute,
    elementAria: step.find.elementAria,
    elementImage: step.find.elementImage,
    timeout,
    driver: scope,
    cacheDir: config?.cacheDir,
    config,
  });

  if (!foundElement) {
    result.description = error || "Couldn't find an element.";
    result.outputs.found = false;
    if (nearMatches) result.outputs.nearMatches = await collectNearMatches({ driver: scope, find: step.find });
    return await finalizeFound({ result });
  }
  element = foundElement;
  result.description += ` Found element by ${foundBy}.`;

  // Set element in outputs
  result.outputs = await setElementOutputs({ element });
  result.outputs.found = true;
  // The matched element's verdict, for `elementText.semanticMatch` (ADR 01314).
  if (semanticMatch) result.outputs.semanticMatch = semanticMatch;
  // Evaluate the existence assertion now (PASS). Sub-effects below remain
  // EXECUTION and may still set FAIL with no extra record.
  await finalizeFound({ result });

  // Move to element
  if (step.find.moveTo) {
    let moveToStep = {
      action: "moveTo",
      selector: step.find.selector,
      alignment: "center",
      offset: {
        x: 0,
        y: 0,
      },
    };

    // moveTo() works in page coordinates, which an element in a frame lacks.
    if (step.find.frame !== undefined) await element.moveTo();
    else {
      const moved = await moveTo({ config, step: moveToStep, driver, element });
      if (moved.status === "FAIL") {
        result.status = "FAIL";
        result.description += ` ${moved.description}`;
        return result;
      }
    }
    // A mobile browser only scrolls: it has no pointer to move (ADR 01321).
    result.description += isDeviceWebContext(driver) ? " Scrolled to element." : " Moved to element.";
  }

  // Click element. A left/default click is argument-less: with options wdio
  // emits W3C pointer actions, which device browsers (XCUITest web context,
  // phase A5) reject — the bare form maps to the classic element-click
  // endpoint and works everywhere. Non-left buttons genuinely need the
  // actions path, so they keep the options form (desktop-only).
  const clickSpec = step.find.click || (click && { button: "left" });
  if (clickSpec) {
    const { button, duration } = clickSpec;
    try {
      if (duration) {
        // Long-press (phase A6): a W3C press-pause-release chain. Like
        // non-left buttons, this needs the actions path, so it's
        // desktop-browser-only (device web contexts reject it).
        await performElementPress({ driver: scope, element, button, duration });
        result.description += ` Long-pressed element (${duration}ms).`;
      } else if (button === "left") {
        await element.click();
        result.description += " Clicked element.";
      } else {
        await element.click({ button });
        result.description += " Clicked element.";
      }
    } catch (error: any) {
      result.status = "FAIL";
      // Name the operation that actually failed so a long-press failure
      // doesn't masquerade as a plain click.
      const failed = duration ? `long-press element (${duration}ms)` : "click element";
      result.description += ` Couldn't ${failed}. Error: ${error.message}`;
      return result;
    }
  }

  // Type keys
  if (step.find.type) {
    const typeStep = {
      type: step.find.type,
    };
    const typeResult = await typeKeys({
      config: config,
      step: typeStep,
      driver: driver,
      scope,
    });
    if (typeResult.status === "FAIL") {
      result.status = "FAIL";
      result.description = `${result.description} ${typeResult.description}`;
    } else {
      result.description += " Typed keys.";
    }
  }

  // If recording, wait until page is loaded and instantiate cursor
  if (isRecordingActive(driver)) {
    await wait({ config: config, step: { wait: RECORDING_PACE_MS }, driver: driver });
  }
  // PASS
  return result;
}
