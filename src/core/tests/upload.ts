import fs from "node:fs";
import path from "node:path";
import { validate } from "../../common/src/validate.js";
import { resolveTargetSurface } from "./activeSurface.js";
import type { ActiveSurfaceTracker } from "./activeSurface.js";
import { switchToSurface } from "./browserSurface.js";
import { findElementByCriteria } from "./findStrategies.js";
import { frameConflict, enterFrames } from "./frames.js";
import { invalidStepMessage, isDeviceWebContext } from "../utils.js";
import { buildConditionContext, evaluateImplicitAssertions } from "../routing.js";

export { upload, isFileInput };

// These run in the page (driver.execute).
/* c8 ignore start */
function isFileInput(el: any): boolean {
  return el.localName === "input" && el.type === "file";
}

// The file input for an element: itself, or the control of the label it is or
// is inside.
function findFileInput(el: any): any {
  const isFile = (node: any) => node?.localName === "input" && node.type === "file";
  if (isFile(el)) return el;
  const control = el.closest("label")?.control;
  return isFile(control) ? control : null;
}

// False when the input can't hold `count` files. Otherwise clears it, because
// WebDriver adds to the files that a `multiple` input already holds.
function prepareFileInput(input: any, count: number): boolean {
  if (count > 1 && !input.multiple) return false;
  input.value = "";
  return true;
}
/* c8 ignore stop */

// Set a file input's files (ADR 01254). The element's existence is the implicit
// assertion, as in find. Everything after it is execution, so a failure there
// sets FAIL with no extra assertion record.
async function upload({
  config,
  step,
  driver,
  appSession,
  processRegistry,
  surfaceTracker,
}: {
  config?: any;
  step: any;
  driver: any;
  appSession?: any;
  processRegistry?: Map<string, any>;
  surfaceTracker?: ActiveSurfaceTracker;
}) {
  const result: any = { status: "PASS", description: "", outputs: {}, assertions: [] };
  const end = (status: string, description: string) => Object.assign(result, { status, description });

  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) return end("FAIL", invalidStepMessage(step));
  const { path: paths, surface, frame, ...criteria } = isValidStep.object.upload;

  const target = resolveTargetSurface({ surface, tracker: surfaceTracker, driver, appSession, processRegistry });
  if (target.kind === "error") return end("FAIL", target.message);
  if (target.kind !== "browser") return end("FAIL", "Couldn't upload: `upload` works only in a browser.");
  const conflict = frameConflict(isValidStep.object.upload, target.kind);
  if (conflict) return end("FAIL", conflict);
  if (target.surface !== undefined) {
    const switched = await switchToSurface(driver, target.surface);
    if (!switched.ok) return end("FAIL", switched.message);
    driver = switched.driver ?? driver;
  }
  // The file is on this host, not on the device.
  if (isDeviceWebContext(driver)) return end("SKIPPED", "Skipped: `upload` can't run in a mobile browser.");

  // Resolving the spec's paths made them absolute. A step from getRunner()
  // has none, so resolve against the working directory.
  const files: string[] = [paths].flat().map((file: string) => path.resolve(file));
  for (const file of files) {
    let stats: fs.Stats | undefined;
    try {
      stats = fs.statSync(file, { throwIfNoEntry: false });
    } catch {
      // Such as a folder on the way that this user can't open.
      return end("FAIL", `Couldn't upload \`${file}\`: the file can't be read.`);
    }
    if (!stats) return end("FAIL", `Couldn't upload \`${file}\`: the file doesn't exist.`);
    if (stats.isDirectory()) return end("FAIL", `Couldn't upload \`${file}\`: it's a folder.`);
  }

  const entered = await enterFrames({ driver, frame, timeout: criteria.timeout });
  try {
    return await uploadInBrowser({ criteria, entered, files, result, end, config });
  } finally {
    await entered.leave?.();
  }
}

// Finds the input in the page or the frame, and sets its files.
async function uploadInBrowser({
  criteria,
  entered,
  files,
  result,
  end,
  config,
}: {
  criteria: any;
  config?: any;
  entered: Awaited<ReturnType<typeof enterFrames>>;
  files: string[];
  result: any;
  end: (status: string, description: string) => any;
}) {
  const { scope } = entered;
  const { element, error } = entered.error !== undefined
    ? { element: null, error: entered.error }
    : await findElementByCriteria({ ...criteria, timeout: entered.timeout, driver: scope, config });
  result.outputs.found = !!element;
  Object.assign(
    result,
    await evaluateImplicitAssertions(
      [{ statement: "$$outputs.found == true", severity: "fail" }],
      buildConditionContext({ outputs: result.outputs })
    )
  );
  if (!element) return end("FAIL", error || "Couldn't find an element.");

  try {
    const found = await scope.execute(findFileInput, element);
    if (!found) {
      return end("FAIL", "Couldn't upload: the element isn't a file input. Set `selector` to the `<input type=\"file\">`.");
    }
    const input = await scope.$(found);
    if (!(await scope.execute(prepareFileInput, input, files.length))) {
      return end("FAIL", `Couldn't upload ${files.length} files: the file input accepts one. Set \`path\` to one file.`);
    }
    // WebDriver takes several files as one newline-separated string.
    await input.addValue(files.join("\n"));
  } catch (error: any) {
    const reason = String(error?.message ?? error).split("\n")[0].replace(/\.$/, "");
    return end("FAIL", `Couldn't upload: ${reason}.`);
  }
  result.outputs.files = files;
  return end("PASS", files.length === 1 ? `Uploaded \`${files[0]}\`.` : `Uploaded ${files.length} files.`);
}
