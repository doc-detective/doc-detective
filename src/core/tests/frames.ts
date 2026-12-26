// Reach elements inside iframes (ADR 01255). A step enters its `frame` after it
// switches windows, which resets the frame, and leaves in a `finally`, so the
// next step starts at the top page.
import { diag } from "../../cliOutput.js";

export { frameConflict, enterFrames };

const FINDING_FIELDS = [
  "selector",
  "elementText",
  "elementId",
  "elementTestId",
  "elementClass",
  "elementAttribute",
  "elementAria",
];

// Why these fields can't be used with `frame`, or undefined.
function frameConflict(fields: any, surfaceKind: string): string | undefined {
  if (fields?.frame === undefined) return undefined;
  if (surfaceKind !== "browser") return "Couldn't use `frame`: it works only in a browser.";
  if (fields.elementImage) return "Couldn't use `frame` with `elementImage`. Remove one of them.";
  if (!FINDING_FIELDS.some((field) => fields[field])) {
    return "Couldn't use `frame`: set `selector`, `elementText`, or another finding field.";
  }
  return undefined;
}

type Entered = {
  error?: undefined;
  // What to search and run scripts with: the driver, or Chrome's frame handle.
  scope: any;
  // What's left of the step's timeout for finding the element.
  timeout: number;
  // Goes back to the top page. Never throws, and is safe to call again.
  leave: () => Promise<void>;
};

type NotEntered = { error: string; scope?: undefined; timeout?: undefined; leave?: undefined };

async function enterFrames({
  driver,
  frame,
  timeout = 5000,
  scroll = true,
}: {
  driver: any;
  frame?: string | string[];
  timeout?: number;
  // The inspector reads without scrolling, so bounds it already read stay true.
  scroll?: boolean;
}): Promise<Entered | NotEntered> {
  if (frame === undefined) return { scope: driver, timeout, leave: async () => {} };

  const deadline = Date.now() + timeout;
  const leave = async () => {
    // An open alert makes the first try fail, and dismisses the alert. If both
    // fail, the step closed the window, so there's no frame left to leave.
    for (let tries = 0; tries < 2; tries++) {
      try {
        return await driver.switchToFrame(null);
      } catch {}
    }
  };
  const selectors = [frame].flat();
  let scope = driver;
  for (const [i, selector] of selectors.entries()) {
    let entered: any;
    let lastError: any;
    // do/while so `timeout: 0` checks once, now (ADR 01090).
    do {
      try {
        const [element] = await scope.$$(selector);
        if (element) {
          if (!/^i?frame$/i.test(await element.getTagName())) {
            await leave();
            return { error: `Couldn't use \`${selector}\` as a frame: it isn't an iframe.` };
          }
          // Firefox scrolls the pages around a cross-origin frame too late for
          // a click in it, which then misses. Show the frame first.
          if (scroll) await scope.execute((el: any) => el.scrollIntoView({ block: "nearest", inline: "nearest" }), element);
          // Classic WebDriver searches and runs scripts in the frame it
          // switched to. A BiDi session does both at the top page, so it needs
          // the frame's handle. It still needs the classic switch to compute an
          // accessible name.
          const parent = driver.isBidi && i === 0 ? await topContext(driver) : scope;
          const handle = driver.isBidi ? await parent.frame(element) : driver;
          await driver.switchToFrame(element);
          entered = handle;
        }
        lastError = undefined;
      } catch (error: any) {
        // The page replaced the frame while the step entered it. Look again.
        lastError = error;
      }
      if (entered || Date.now() >= deadline) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    } while (Date.now() < deadline);
    if (!entered) {
      if (lastError) diag(`Error entering frame \`${selector}\`: ${lastError.message ?? lastError}`);
      await leave();
      return { error: `Couldn't find frame \`${selector}\`${i > 0 ? ` inside \`${selectors[i - 1]}\`` : ""}.` };
    }
    scope = entered;
  }
  return { scope, timeout: Math.max(0, deadline - Date.now()), leave };
}

async function topContext(driver: any): Promise<any> {
  const handle = await driver.getWindowHandle();
  const top = (await driver.browsingContexts()).find((context: any) => context.contextId === handle);
  if (!top) throw new Error(`Couldn't find the page for window \`${handle}\`: the browser doesn't list it.`);
  return top;
}
