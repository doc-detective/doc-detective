export { waitForNetworkIdle, waitForDOMStable };

// Page-readiness probes shared by goTo (navigation waitUntil) and typeKeys
// (browser-surface waitUntil). Moved out of goTo.ts so typeKeys can reuse
// them without a goTo → findElement → typeKeys → goTo import cycle.
//
// Both probes inject a monitor global and poll it. The poll treats a MISSING
// monitor as "the page changed under us" (a navigation/redirect completing
// mid-wait replaces the window and wipes the global — observed on Safari,
// including the phase A5 XCUITest web context) and re-injects instead of
// throwing, so a page swap restarts the measurement rather than failing the
// whole navigation wait.
//
// In the page, time comes from `performance.now()`, never `Date`: a context
// `clock` freezes the page's `Date`, and the waits would never settle
// (ADR 01223).

// Inject the network monitor global (idempotent per page).
async function injectNetworkMonitor(driver: any) {
  await driver.execute(() => {
    if (!(window as any).__docDetectiveNetworkMonitor) {
      const originalFetch = window.fetch;
      const originalXHROpen = XMLHttpRequest.prototype.open;

      // The patched functions hold this object, not the global: a page can save
      // one and call it after the wait ends and the global is gone.
      const monitor = {
        lastRequestTime: performance.now(), // Use browser time
        requestCount: 0,
        startTime: performance.now(), // Track start in browser
        originalFetch: originalFetch,
        originalXHROpen: originalXHROpen,
      };
      (window as any).__docDetectiveNetworkMonitor = monitor;

      window.fetch = function (...args: any[]) {
        monitor.lastRequestTime = performance.now();
        monitor.requestCount++;
        // Not `this`: Firefox runs this script in a sandbox, so for a bare `fetch()`
        // it's the sandbox's global, which the native `fetch` refuses.
        return originalFetch.apply(window, args as [RequestInfo | URL, RequestInit?]);
      };

      XMLHttpRequest.prototype.open = function (...args: any[]) {
        monitor.lastRequestTime = performance.now();
        monitor.requestCount++;
        return originalXHROpen.apply(this, args as [string, string | URL, boolean, (string | null)?, (string | null)?]);
      };
    }
  });
}

// Remove the network monitor and restore the patched globals (idempotent —
// a fresh page without the monitor is a no-op).
async function cleanupNetworkMonitor(driver: any) {
  await driver.execute(() => {
    if ((window as any).__docDetectiveNetworkMonitor) {
      // Restore original methods if they were patched
      if ((window as any).__docDetectiveNetworkMonitor.originalFetch) {
        window.fetch = (window as any).__docDetectiveNetworkMonitor.originalFetch;
      }
      if ((window as any).__docDetectiveNetworkMonitor.originalXHROpen) {
        XMLHttpRequest.prototype.open = (window as any).__docDetectiveNetworkMonitor.originalXHROpen;
      }
      delete (window as any).__docDetectiveNetworkMonitor;
    }
  });
}

/**
 * Wait for network activity to be idle for a specified duration.
 * Uses a polling approach to check for network requests.
 */
async function waitForNetworkIdle(driver: any, idleTime: any, timeout: any) {
  const startTime = Date.now(); // Only for Node.js timeout tracking

  await injectNetworkMonitor(driver);

  // Fast path: check after 100ms. `null` = the monitor global vanished (page
  // swap) — fall through to the poll loop, which re-injects.
  await new Promise((resolve) => setTimeout(resolve, 100));
  const initialCheck = await driver.execute(() => {
    const monitor = (window as any).__docDetectiveNetworkMonitor;
    if (!monitor) return null;
    const now = performance.now();
    return {
      idleFor: now - monitor.lastRequestTime,
      requestCount: monitor.requestCount,
    };
  });

  if (
    initialCheck &&
    initialCheck.idleFor >= idleTime &&
    initialCheck.requestCount === 0
  ) {
    await cleanupNetworkMonitor(driver);
    return; // Fast path
  }

  // Poll with browser-based time checks
  try {
    let needsInject = !initialCheck;
    while (true) {
      if (Date.now() - startTime > timeout) {
        throw new Error(`Couldn't reach network idle within ${timeout} ms.`);
      }

      if (needsInject) {
        // The page changed under the wait; re-arm the monitor on the new
        // page and keep polling (the idle measurement restarts there).
        await injectNetworkMonitor(driver);
        needsInject = false;
      }

      const state = await driver.execute(() => {
        const monitor = (window as any).__docDetectiveNetworkMonitor;
        if (!monitor) return null;
        const now = performance.now();
        return {
          idleFor: now - monitor.lastRequestTime,
          elapsedTotal: now - monitor.startTime,
        };
      });

      if (state === null || state === undefined) {
        // Pace the re-injection like any other poll iteration: a page that
        // keeps replacing itself must not turn this into a tight
        // inject+check loop hammering the webdriver session until timeout.
        needsInject = true;
        await new Promise((resolve) => setTimeout(resolve, 200));
        continue;
      }

      if (state.idleFor >= idleTime) {
        break; // Network idle achieved
      }

      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  } finally {
    // Always clean up network monitor
    await cleanupNetworkMonitor(driver);
  }
}

// Inject the DOM-mutation monitor global (idempotent per page).
async function injectDOMMonitor(driver: any) {
  await driver.execute(() => {
    if (!(window as any).__docDetectiveDOMMonitor) {
      (window as any).__docDetectiveDOMMonitor = {
        lastMutationTime: performance.now(), // Use browser time
        mutationCount: 0,
        startTime: performance.now(), // Track start in browser
        observer: null,
      };

      const observer = new MutationObserver(() => {
        (window as any).__docDetectiveDOMMonitor.lastMutationTime = performance.now();
        (window as any).__docDetectiveDOMMonitor.mutationCount++;
      });

      // Observe all changes to the body and its descendants. Fall back to
      // documentElement when body isn't attached yet (can happen immediately
      // after navigation), so observe() never throws on a null target.
      observer.observe(document.body ?? document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });

      (window as any).__docDetectiveDOMMonitor.observer = observer;
    }
  });
}

// Disconnect and remove the DOM monitor (idempotent).
async function cleanupDOMMonitor(driver: any) {
  await driver.execute(() => {
    if ((window as any).__docDetectiveDOMMonitor?.observer) {
      (window as any).__docDetectiveDOMMonitor.observer.disconnect();
    }
    delete (window as any).__docDetectiveDOMMonitor;
  });
}

/**
 * Wait for the DOM to stop mutating for a specified duration.
 * Uses a MutationObserver to detect changes.
 */
async function waitForDOMStable(driver: any, idleTime: any, timeout: any) {
  const startTime = Date.now(); // Only for Node.js timeout tracking

  await injectDOMMonitor(driver);

  // Fast path: check after 100ms. `null` = the monitor global vanished (page
  // swap) — fall through to the poll loop, which re-injects.
  await new Promise((resolve) => setTimeout(resolve, 100));
  const initialCheck = await driver.execute(() => {
    const monitor = (window as any).__docDetectiveDOMMonitor;
    if (!monitor) return null;
    const now = performance.now();
    return {
      idleFor: now - monitor.lastMutationTime,
      mutationCount: monitor.mutationCount,
    };
  });

  if (
    initialCheck &&
    initialCheck.idleFor >= idleTime &&
    initialCheck.mutationCount === 0
  ) {
    await cleanupDOMMonitor(driver);
    return; // Fast path
  }

  // Poll with browser-based time checks
  try {
    let needsInject = !initialCheck;
    while (true) {
      if (Date.now() - startTime > timeout) {
        throw new Error(`Couldn't reach a stable DOM within ${timeout} ms.`);
      }

      if (needsInject) {
        // The page changed under the wait; re-arm the observer on the new
        // page and keep polling (the stability measurement restarts there).
        await injectDOMMonitor(driver);
        needsInject = false;
      }

      const state = await driver.execute(() => {
        const monitor = (window as any).__docDetectiveDOMMonitor;
        if (!monitor) return null;
        const now = performance.now();
        return {
          idleFor: now - monitor.lastMutationTime,
          elapsedTotal: now - monitor.startTime,
          mutationCount: monitor.mutationCount,
        };
      });

      if (state === null || state === undefined) {
        // Pace the re-injection like any other poll iteration: a page that
        // keeps replacing itself must not turn this into a tight
        // inject+check loop hammering the webdriver session until timeout.
        needsInject = true;
        await new Promise((resolve) => setTimeout(resolve, 200));
        continue;
      }

      if (state.idleFor >= idleTime) {
        break; // DOM stable achieved
      }

      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  } catch (error: any) {
    // Clean up the observer before re-throwing. A driver error gets a
    // "Couldn't check" prefix; the timeout already says what couldn't happen.
    await cleanupDOMMonitor(driver);
    const message = String(error?.message ?? error);
    throw new Error(/^Couldn't /.test(message) ? message : `Couldn't check DOM stability: ${message}`, {
      cause: error,
    });
  }
  await cleanupDOMMonitor(driver);
}
