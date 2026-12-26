import { validate } from "../../common/src/validate.js";
import {
  isRelativeUrl,
  appendQueryParams,
  isDeviceWebContext,
  computeSettleCeiling,
  isInitialBlankDocument,
  windowHandleOf,
  issueNavigation,
  probeStuckOnBlankDocument,
  redactUrlForOutput,
  invalidStepMessage,
} from "../utils.js";
import { findElement } from "./findElement.js";
import { waitForNetworkIdle, waitForDOMStable } from "./browserWait.js";
import { referenceLabel } from "./imageMatch.js";
import {
  switchToSurface,
  syncHandles,
  registerOpenedHandle,
  ensureSurfaceState,
  windowLeadOf,
} from "./browserSurface.js";
import { RENDER_SETTLE_MS } from "./timing.js";

export { goTo };

// Normalize the progressive newTab/newWindow forms to `null` (disabled) or an
// object: `true` → {} (anonymous), `"name"` → { name }, object → itself.
// `false` means explicitly disabled and normalizes to null like `undefined`.
function normalizeOpener(value: any): { name?: string; tab?: string } | null {
  if (value === undefined || value === null || value === false) return null;
  if (value === true) return {};
  if (typeof value === "string") {
    const name = value.trim();
    return name ? { name } : null;
  }
  return value;
}

// Open a URI in the browser. `step` is the effective step (ADR 01167): goTo is
// an object, and its defaults are filled.
async function goTo({ config, step, driver }: { config: any; step: any; driver: any }) {
  let result = { status: "PASS", description: "Opened URL." };

  const relative = isRelativeUrl(step.goTo.url);

  // Set origin for relative URLs
  if (relative) {
    if (!step.goTo.origin && !config.origin) {
      result.status = "FAIL";
      result.description =
        `Couldn't open ${redactUrlForOutput(step.goTo.url)}: it's relative, and there's no \`origin\` to join it to. Set \`origin\` in the step or the config.`;
      return result;
    }
    step.goTo.origin = step.goTo.origin || config.origin;
    // If there isn't the necessary slash, add it
    if (!step.goTo.origin.endsWith("/") && !step.goTo.url.startsWith("/")) {
      step.goTo.origin += "/";
    }
    step.goTo.url = step.goTo.origin + step.goTo.url;
  }

  // config.originParams only apply to URLs resolved against an origin;
  // step.goTo.params applies regardless so per-step params on absolute URLs
  // aren't silently dropped.
  //
  // Apply each source in a separate pass instead of pre-merging via
  // object spread. Spreading would convert an accidentally-array-shaped
  // input (e.g. `originParams: ["x"]`) into `{0: "x"}`, sneaking past
  // appendQueryParams's `Array.isArray` guard. Two passes route each
  // source through the guard independently. Step wins on collision
  // because the second pass dedupes against the first.
  if (relative) {
    step.goTo.url = appendQueryParams(step.goTo.url, config.originParams);
  }
  step.goTo.url = appendQueryParams(step.goTo.url, step.goTo.params);

  // Make sure there's a protocol. about: and data: URLs have no `//` but are
  // complete as written (ADR 01314). An allow-list, not a generic scheme test,
  // because a bare `localhost:8092` looks like a scheme too.
  if (
    step.goTo.url &&
    !step.goTo.url.includes("://") &&
    !/^(about|data):/.test(step.goTo.url)
  )
    step.goTo.url = "https://" + step.goTo.url;

  // Validate step payload
  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }

  // Use the validated object
  step = isValidStep.object;

  // Multi-surface Phase 3/4: focus the requested session + window/tab, and
  // open a new tab/window when asked. goTo is the only step that opens
  // USER-ADDRESSABLE windows/tabs (`record` opens an internal, non-addressable
  // recorder tab) — and, per ADR 01019, the only step that opens browser
  // SESSIONS: `allowOpen` lets an unresolved browser surface launch one.
  const newTab = normalizeOpener(step.goTo.newTab);
  const newWindow = normalizeOpener(step.goTo.newWindow);
  if (step.goTo.surface !== undefined) {
    // With an opener, the surface selects the WINDOW the new tab opens in;
    // without one, it selects the tab to navigate.
    const switched = await switchToSurface(driver, step.goTo.surface, {
      allowOpen: true,
    });
    if (!switched.ok) {
      result.status = "FAIL";
      result.description = switched.message;
      return result;
    }
    driver = switched.driver ?? driver;
  }
  if (newTab || newWindow) {
    try {
      await syncHandles(driver);
      // Pre-check name collisions before creating the window so a duplicate
      // name doesn't leave an orphan tab behind.
      const state = ensureSurfaceState(driver);
      const wantedTabName = newTab?.name ?? newWindow?.tab;
      const wantedWindowName = newWindow?.name;
      if (wantedTabName && state.windows.some((w) => w.tabName === wantedTabName)) {
        result.status = "FAIL";
        result.description = `Couldn't open a new tab: one named \`${wantedTabName}\` already exists in this browser. Tab names must be unique.`;
        return result;
      }
      if (wantedWindowName && state.windows.some((w) => w.windowName === wantedWindowName)) {
        result.status = "FAIL";
        result.description = `Couldn't open a new window: one named \`${wantedWindowName}\` already exists in this browser. Window names must be unique.`;
        return result;
      }
      // Record the parent window (the current tab's window lead) for tabs we
      // open, so `window`-scoped selectors can find them later.
      const parentWindow = newTab
        ? windowLeadOf(state, await driver.getWindowHandle())
        : undefined;
      const created = await driver.createWindow(newTab ? "tab" : "window");
      registerOpenedHandle(
        driver,
        newTab
          ? {
              handle: created.handle,
              ...(newTab.name ? { tabName: newTab.name } : {}),
              ...(parentWindow ? { parentWindow } : {}),
            }
          : {
              handle: created.handle,
              isWindowLead: true,
              ...(newWindow!.name ? { windowName: newWindow!.name } : {}),
              ...(newWindow!.tab ? { tabName: newWindow!.tab } : {}),
            }
      );
      await driver.switchToWindow(created.handle);
    } catch (error: any) {
      result.status = "FAIL";
      result.description = `Couldn't open a new ${newTab ? "tab" : "window"}: ${error.message}`;
      return result;
    }
  }

  // Run action
  try {
    // A navigation can silently not take: a fresh Chromium session stays parked
    // on its initial blank document (`data:,`) while `url()` resolves and every
    // wait condition below passes trivially against that blank page (ADR 01084,
    // ADR 01088). issueNavigation re-issues BEFORE the waits run, so they are
    // evaluated against the real page — retrying afterwards would leave the step
    // reporting "all wait conditions met" for conditions that were only ever
    // checked against the blank document.
    // `timeout` bounds the navigation too (ADR 01252). Chrome can leave a
    // navigation paused under a request intercept, and the navigate command
    // then waits out the 180-second BiDi timeout (ADR 01233). The flag tells
    // the runner to retry on a fresh session without probing this one.
    // For the context retry (ADR 01314): the tabs meant to sit on `data:,`. Set
    // here, on the session that navigates, so a step that failed earlier or ran
    // on another session doesn't count.
    const blankTargets: Set<string | undefined> = ((driver.state ??= {}).blankTargets ??= new Set());
    if (isInitialBlankDocument(step.goTo.url)) blankTargets.add(await windowHandleOf(driver));
    else if (blankTargets.size > 0) blankTargets.delete(await windowHandleOf(driver));
    const navigation = issueNavigation(driver, step.goTo.url);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), step.goTo.timeout);
    });
    const outcome = await Promise.race([navigation, timedOut]).finally(() => clearTimeout(timer));
    if (outcome === "timeout") {
      navigation.catch(() => {}); // It rejects later, when the session gives up.
      if (driver.state) driver.state.navigationTimedOut = true;
      result.status = "FAIL";
      result.description = `Couldn't open URL: the page didn't load within \`timeout\` (${step.goTo.timeout} ms). Raise \`timeout\` if the page is slow.`;
      return result;
    }
    const retriedNavigation = outcome;

    // Wait for page to load with wait logic
    const waitStartTime = Date.now();
    const waitTimeout = step.goTo.timeout;
    const waitConditions = {
      networkIdle: step.goTo.waitUntil.networkIdleTime !== null,
      domStable: step.goTo.waitUntil.domIdleTime !== null,
      elementFound: !!step.goTo.waitUntil.find,
    };
    const waitResults = {
      documentReady: { passed: false, message: "" },
      networkIdle: { passed: false, message: "" },
      domStable: { passed: false, message: "" },
      elementFound: { passed: false, message: "" },
    };

    try {
      // 1. Wait for document ready
      await driver.waitUntil(
        async () => {
          const readyState = await driver.execute(() => {
            return document.readyState;
          });
          return readyState === "complete";
        },
        { timeout: waitTimeout }
      );
      waitResults.documentReady.passed = true;
      waitResults.documentReady.message = "Document ready";
      await driver.pause(RENDER_SETTLE_MS);

      // Calculate remaining time
      const elapsedTime = Date.now() - waitStartTime;
      const remainingTimeout = waitTimeout - elapsedTime;

      if (remainingTimeout <= 0) {
        throw new Error("Couldn't finish the remaining checks: the document became ready only as `timeout` ran out.");
      }

      // 2, 3, & 4. Wait for network idle, DOM stable, and element in parallel
      const parallelChecks: Promise<void>[] = [];

      /* c8 ignore start - the `else` arm below (and the `!== null` half of this condition) is
       * structurally dead through the public goTo() entry point: the goTo_v3 schema types
       * networkIdleTime as `anyOf: [integer, null]` with the integer branch listed first, so
       * AJV's coerceTypes coerces an explicit step-level `null` to `0` during validate() before
       * this code ever runs -- `step.goTo.waitUntil.networkIdleTime` can never actually be `null`
       * here, only 0-or-greater. No input a caller can construct reaches the `else` (ADR 01017). */
      if (
        waitConditions.networkIdle &&
        step.goTo.waitUntil.networkIdleTime !== null
      ) {
        parallelChecks.push(
          waitForNetworkIdle(
            driver,
            step.goTo.waitUntil.networkIdleTime,
            remainingTimeout
          )
            .then(() => {
              waitResults.networkIdle.passed = true;
              waitResults.networkIdle.message = `Network idle (${step.goTo.waitUntil.networkIdleTime}ms)`;
            })
            .catch((error: any) => {
              waitResults.networkIdle.message = `Network idle: ${error.message}`;
              throw error;
            })
        );
      } else {
        waitResults.networkIdle.passed = true;
        waitResults.networkIdle.message = "Network idle check skipped (null)";
      }
      /* c8 ignore stop */

      /* c8 ignore start - the `else` arm below (and the `!== null` half of this condition) is
       * structurally dead through the public goTo() entry point: the goTo_v3 schema types
       * domIdleTime as `anyOf: [integer, null]` with the integer branch listed first, so AJV's
       * coerceTypes coerces an explicit step-level `null` to `0` during validate() before this
       * code ever runs -- `step.goTo.waitUntil.domIdleTime` can never actually be `null` here,
       * only 0-or-greater. No input a caller can construct reaches the `else` (ADR 01017). */
      if (
        waitConditions.domStable &&
        step.goTo.waitUntil.domIdleTime !== null
      ) {
        parallelChecks.push(
          waitForDOMStable(
            driver,
            step.goTo.waitUntil.domIdleTime,
            remainingTimeout
          )
            .then(() => {
              waitResults.domStable.passed = true;
              waitResults.domStable.message = `DOM stable (${step.goTo.waitUntil.domIdleTime}ms)`;
            })
            .catch((error: any) => {
              waitResults.domStable.message = `DOM stable: ${error.message}`;
              throw error;
            })
        );
      } else {
        waitResults.domStable.passed = true;
        waitResults.domStable.message = "DOM stability check skipped (null)";
      }
      /* c8 ignore stop */

      // Add element search to parallel checks
      if (waitConditions.elementFound && step.goTo.waitUntil.find) {
        parallelChecks.push(
          (async () => {
            try {
              // Construct a findElement step with the timeout
              const findStep = {
                find: {
                  ...step.goTo.waitUntil.find,
                  timeout: remainingTimeout,
                },
              };

              const findResult = await findElement({
                config,
                step: findStep,
                driver,
                nearMatches: false,
              });

              if (findResult.status === "PASS") {
                waitResults.elementFound.passed = true;
                waitResults.elementFound.message = `Element found (${describeFind(step.goTo.waitUntil.find)})`;
              } else {
                throw new Error(findResult.description);
              }
            } catch (error: any) {
              waitResults.elementFound.message = `Element (${describeFind(step.goTo.waitUntil.find)}): ${error.message}`;
              throw error;
            }
          })()
        );
      } else {
        waitResults.elementFound.passed = true;
        waitResults.elementFound.message = "Element search not requested";
      }

      // Wait for all checks to complete
      if (parallelChecks.length > 0) {
        const results = await Promise.allSettled(parallelChecks);
        // Check if any checks failed
        const failures = results.filter((r) => r.status === "rejected");
        if (failures.length > 0) {
          // Throw the first error to trigger the catch block
          // All waitResults have been updated by individual catch blocks
          throw (failures[0] as PromiseRejectedResult).reason;
        }
      }

      // Device-web post-navigation settle (ADR 01047). goTo's readiness gate
      // above queries the JS bridge (document.readyState / network / DOM), a
      // SEPARATE path from the WebDriver element tree (the remote-debugger DOM
      // the next `find` walks). On a freshly-built WDA under macOS-runner load,
      // an iOS Safari (XCUITest web) context can momentarily hand back an EMPTY
      // element tree right after navigation even though readyState already
      // reports "complete" — so the first `find` after goTo can spuriously miss.
      //
      // Bound-wait for the element tree to become queryable before returning,
      // reusing the driver's own waitUntil (returns as soon as satisfied — NOT a
      // fixed sleep). Gated as tightly as possible to device web contexts, so
      // desktop (and every app context) keeps a byte-identical control path with
      // no added latency. This is best-effort: it does not weaken the gate above
      // and never fails goTo — if the ceiling elapses we still hand control to
      // `find`, which owns the real "element genuinely absent" verdict via its
      // own wait.
      if (isDeviceWebContext(driver)) {
        try {
          const settleCeiling = computeSettleCeiling(
            waitTimeout,
            Date.now() - waitStartTime
          );
          if (settleCeiling > 0) {
            await driver.waitUntil(
              async () => {
                try {
                  // Probe just `body`, not `body *`/`body > *`: goTo already
                  // gated on readyState === "complete", so the DOM (and its
                  // content) is parsed — the only thing this settle waits on is
                  // the WDA element-tree BRIDGE becoming queryable, which
                  // `$$("body")` tests with one well-known element instead of
                  // serializing an unbounded descendant set across the bridge.
                  const elements = await driver.$$("body");
                  if (Array.isArray(elements)) return elements.length > 0;
                  // Some driver shims return an array-LIKE (not a real Array).
                  // Honor its numeric length so a `{ length: 0 }` shim is
                  // correctly treated as "still empty" — falling back to bare
                  // truthiness only when there is no length to read.
                  if (elements && typeof elements.length === "number") {
                    return elements.length > 0;
                  }
                  return !!elements;
                } catch {
                  return false;
                }
              },
              // interval 100ms (not wdio's 500ms default): the empty-tree
              // window is typically 10-100ms, so poll often enough to return
              // as soon as it repopulates instead of holding ~500ms — otherwise
              // the settle would add up to half a second to every iOS web goTo.
              { timeout: settleCeiling, interval: 100 }
            );
          }
        } catch {
          // Ceiling elapsed with the tree still empty: proceed anyway. find's
          // own wait remains the authority on a genuinely-absent element.
        }
      }

      // Final guard, only when the retry above actually fired: still sitting on
      // the initial blank document then means the navigation never took.
      // Reporting PASS would strand the failure on whatever step next needs the
      // page — a `find` timing out against a page that was never loaded, with
      // nothing pointing at the navigation (issue #696). ADR 01084's retry
      // covers the context's PRIMARY session only, so a secondary session
      // opened by `startSurface` reaches here unprotected.
      //
      // Gated so the healthy path pays exactly one extra `getUrl()`: if the
      // pre-wait probe already saw a navigated page, probeStuckOnBlankDocument
      // reads nothing, because re-probing proves nothing there.
      const observedUrl = await probeStuckOnBlankDocument(
        driver,
        retriedNavigation
      );
      if (observedUrl !== null) {
        // Redact both URLs: step descriptions land in reports, logs and CI
        // artifacts, and a target URL can carry tokens or signed query params.
        const stuckOn = redactUrlForOutput(observedUrl);
        result.status = "FAIL";
        result.description = `Couldn't open ${redactUrlForOutput(step.goTo.url)}: the browser never left its initial blank document (${stuckOn}), even after a retry, so no wait condition ran against the page. The session is alive, but the page never loaded.`;
        return result;
      }

      result.description = "Opened URL and all wait conditions met.";
    } catch (waitError: any) {
      // Detailed error reporting
      const totalElapsed = Date.now() - waitStartTime;
      let errorMessage = `Couldn't meet the \`waitUntil\` conditions within ${totalElapsed} ms.\n`;

      // Add status for each condition
      if (waitResults.documentReady.passed) {
        errorMessage += `✓ ${waitResults.documentReady.message}\n`;
      } else {
        errorMessage += `✗ Document not ready\n`;
      }

      if (waitConditions.networkIdle) {
        if (waitResults.networkIdle.passed) {
          errorMessage += `✓ ${waitResults.networkIdle.message}\n`;
        } else {
          errorMessage += `✗ ${waitResults.networkIdle.message}\n`;
        }
      }

      if (waitConditions.domStable) {
        if (waitResults.domStable.passed) {
          errorMessage += `✓ ${waitResults.domStable.message}\n`;
        } else {
          errorMessage += `✗ ${waitResults.domStable.message}\n`;
        }
      }

      if (waitConditions.elementFound) {
        if (waitResults.elementFound.passed) {
          errorMessage += `✓ ${waitResults.elementFound.message}\n`;
        } else {
          errorMessage += `✗ ${waitResults.elementFound.message}\n`;
        }
      }

      result.status = "FAIL";
      result.description = errorMessage.trim();
      return result;
    }
  } catch (error: any) {
    // FAIL: Error opening URL
    result.status = "FAIL";
    result.description = `Couldn't open URL: ${error.message}`;
    return result;
  }

  // PASS
  return result;
}

function describeFind(find: any): string {
  return [
    find.selector && `selector: "${find.selector}"`,
    find.elementText && `text: "${find.elementText}"`,
    find.elementId && `id: "${find.elementId}"`,
    find.elementTestId && `test ID: "${find.elementTestId}"`,
    find.elementAria && `accessible name: "${find.elementAria}"`,
    find.elementClass && `class: "${[].concat(find.elementClass).join(" ")}"`,
    find.elementAttribute &&
      `attributes: ${Object.entries(find.elementAttribute).map(([k, v]) => `${k}="${v}"`).join(" ")}`,
    find.elementImage && `image: ${referenceLabel(find.elementImage)}`,
  ]
    .filter(Boolean)
    .join(", ");
}
