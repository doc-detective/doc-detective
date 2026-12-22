import { isVisualMatch, visualRect } from "./visualMatch.js";
import { isDeviceWebContext } from "../utils.js";

export { moveTo, instantiateCursor };

// The nearest coordinate to `value` on a viewport axis `size` px long.
function clampToViewport(value: number, size: number): number {
  return Math.max(0, Math.min(value, size - 1));
}

async function instantiateCursor(driver: any, options: any = { position: "current" }) {
  const result: any = { status: "PASS", description: "Instantiated cursor." };

  try {
  // Wait for page to load
  await driver.waitUntil(
    async () => {
      const readyState = await driver.execute(() => {
        return document.readyState;
      });
      return readyState === "complete";
    },
    { timeout: 10000 }
  );
  } catch {
    // FAIL
    result.status = "FAIL";
    result.description = `Couldn't wait for page to load.`;
    return result;
  }

  // Detect if cursor is instantiated
  const cursor = await driver.$("dd-mouse-pointer");

  // Instantiate cursor if not already instantiated
  if (!cursor.elementId) {
    // Get viewport size
    const viewport = await driver.execute(() => {
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        mouseX: (window as any).mouseX,
        mouseY: (window as any).mouseY,
      };
    });
    if (options.position === "center" || driver.state.x == null) {
      driver.state.x = Math.round(viewport.innerWidth / 2);
      driver.state.y = Math.round(viewport.innerHeight / 2);
    }
    // A saved position can lie outside this document's viewport: the viewport
    // narrowed since (a mobile page after the 980 px blank start page, a
    // resized window), or `moveTo` saved a target the driver refused. The
    // driver rejects a pointer move there, so bring the position inside.
    driver.state.x = clampToViewport(driver.state.x, viewport.innerWidth);
    driver.state.y = clampToViewport(driver.state.y, viewport.innerHeight);

    // Add cursor to DOM
    await driver.execute(() => {
      const cursor = document.createElement("dd-mouse-pointer");
      cursor.style.display = "none";
      const styleElement = document.createElement("style");
      styleElement.textContent = `
      dd-mouse-pointer {
        pointer-events: none;
        /* fixed: mousemove places it from viewport coordinates (clientX/Y),
           and moveTo scrolls the page before it moves (ADR 01321). */
        position: fixed;
        top: 0;
        z-index: 10000;
        left: 0;
        width: 20px;
        height: 20px;
        background: #2f2f2f;
        border: 1px solid #fff;
        border-radius: 50%;
        margin: -10px 0 0 -10px;
        padding: 0;
        transition: background .2s, border-radius .2s, border-color .2s;
      }
      dd-mouse-pointer.click {
        transition: none;
        background: #fff;
      }
    `;
      document.head.appendChild(styleElement);
      document.body.appendChild(cursor);
      document.addEventListener(
        "mousedown",
        (e) => {
          cursor.classList.add("click");
        },
        false
      );
      document.addEventListener(
        "mouseup",
        (e) => {
          cursor.classList.remove("click");
        },
        false
      );
      document.addEventListener(
        "mousemove",
        (e) => {
          cursor.style.left = e.clientX + "px";
          cursor.style.top = e.clientY + "px";
          (window as any).mouseX = e.clientX;
          (window as any).mouseY = e.clientY;
        },
        false
      );
    });

    // Move cursor
    await driver.performActions([
      {
        type: "pointer",
        id: "mouse",
        parameters: { pointerType: "mouse" },
        actions: [
          {
            type: "pointerMove",
            duration: 0,
            x: driver.state.x,
            y: driver.state.y,
          },
        ],
      },
    ]);
    // Update display style
    await driver.execute(() => {
      (document.querySelector("dd-mouse-pointer") as any).style.display = "block";
    });
  }

  return result;
}

// Move mouse.
// TODO: Remove most of this function or rework it as it's own step.
async function moveTo({config, step, driver, element}: {config: any; step: any; driver: any; element: any}) {
  let result = {
    status: "PASS",
    description: "Moved mouse.",
  };
  if (!element?.elementId){
    result.status = "FAIL";
    result.description = `Couldn't find element.`;
    return result;
  }

  // Pointer moves are relative to the viewport. A visual match's rect already
  // is; a DOM element's getLocation is relative to the document, so scroll an
  // element that isn't fully in view to the center, then read where it sits.
  let dimensions: { x: number; y: number; width: number; height: number };
  try {
    dimensions = isVisualMatch(element)
    ? visualRect(element)
    : await driver.execute((el: any) => {
        const within = (r: DOMRect, c: { top: number; left: number; bottom: number; right: number }) =>
          r.top >= c.top && r.left >= c.left && r.bottom <= c.bottom && r.right <= c.right;
        // In the window, and not clipped by a scrolling ancestor.
        const inView = (r: DOMRect) => {
          if (!within(r, { top: 0, left: 0, bottom: window.innerHeight, right: window.innerWidth })) return false;
          for (let p = el.parentElement; p; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (/auto|scroll|hidden|clip/.test(`${s.overflow} ${s.overflowX} ${s.overflowY}`) && !within(r, p.getBoundingClientRect()))
              return false;
          }
          return true;
        };
        // `instant`, so a page's `scroll-behavior: smooth` can't leave the
        // rect below reading where the element was before the scroll.
        if (!inView(el.getBoundingClientRect()))
          el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, width: r.width, height: r.height };
      }, element);
  } catch {
    // A stale element or a page that navigated away rejects the script.
    result.status = "FAIL";
    result.description = "Couldn't move the pointer to the element: couldn't scroll it into view.";
    return result;
  }

  const coordinates: any = {};
  switch (step.alignment) {
    case "center":
      coordinates.x = dimensions.x + dimensions.width / 2;
      coordinates.y = dimensions.y + dimensions.height / 2;
      break;
    case "top":
      coordinates.x = dimensions.x + dimensions.width / 2;
      coordinates.y = dimensions.y;
      break;
    case "bottom":
      coordinates.x = dimensions.x + dimensions.width / 2;
      coordinates.y = dimensions.y + dimensions.height;
      break;
    case "left":
      coordinates.x = dimensions.x;
      coordinates.y = dimensions.y + dimensions.height / 2;
      break;
    case "right":
      coordinates.x = dimensions.x + dimensions.width;
      coordinates.y = dimensions.y + dimensions.height / 2;
      break;
    default:
      // Default to center alignment
      coordinates.x = dimensions.x + dimensions.width / 2;
      coordinates.y = dimensions.y + dimensions.height / 2;
      break;
  }

  // Add offsets
  const offsetX = step.offset?.x ?? 0;
  const offsetY = step.offset?.y ?? 0;
  driver.state.x = Math.round(coordinates.x + offsetX);
  driver.state.y = Math.round(coordinates.y + offsetY);

  // Mobile browsers reject W3C pointer actions and have no pointer to move,
  // so there the scroll above is the whole move.
  if (isDeviceWebContext(driver)) {
    result.description = "Scrolled the element into view. A mobile browser has no pointer to move.";
    return result;
  }

  try {
    // Move mouse
    await driver
      .action("pointer")
      .move({
        x: driver.state.x,
        y: driver.state.y,
        origin: "viewport",
        duration: step.duration,
      })
      .perform();
  } catch {
    // FAIL
    result.status = "FAIL";
    result.description = "Couldn't move the pointer to the element: the driver refused the move.";
    return result;
  }

  // PASS
  return result;
}
