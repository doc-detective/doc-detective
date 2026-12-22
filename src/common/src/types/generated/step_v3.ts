/* eslint-disable */
/**
 * Auto-generated from step_v3.schema.json
 * Do not edit manually
 */

/**
 * A step in a test.
 */
export type Step = {
  $schema?: unknown;
  result?: unknown;
  resultDescription?: unknown;
  resultCode?: unknown;
  resultHint?: unknown;
  caption?: unknown;
  stepId?: unknown;
  description?: unknown;
  unsafe?: unknown;
  outputs?: unknown;
  variables?: unknown;
  if?: unknown;
  assertions?: unknown;
  onPass?: unknown;
  onFail?: unknown;
  onWarning?: unknown;
  onSkip?: unknown;
  location?: unknown;
  autoScreenshotPath?: unknown;
  attempts?: unknown;
  visit?: unknown;
  durationMs?: unknown;
  startedAt?: unknown;
  checkFile?: unknown;
  checkLink?: unknown;
  click?: unknown;
  find?: unknown;
  goTo?: unknown;
  httpRequest?: unknown;
  runShell?: unknown;
  runCode?: unknown;
  runBrowserScript?: unknown;
  type?: unknown;
  screenshot?: unknown;
  saveCookie?: unknown;
  record?: unknown;
  stopRecord?: unknown;
  closeSurface?: unknown;
  startSurface?: unknown;
  loadVariables?: unknown;
  dragAndDrop?: unknown;
  loadCookie?: unknown;
  mockRequest?: unknown;
  swipe?: unknown;
  wait?: unknown;
  annotate?: unknown;
  saveState?: unknown;
  loadState?: unknown;
  upload?: unknown;
  includeSteps?: unknown;
} & (
  | (Common & CheckFile)
  | (Common1 & CheckLink)
  | (Common2 & Click)
  | (Common3 & Find)
  | (Common4 & GoTo)
  | (Common5 & HttpRequest)
  | (Common6 & RunShell)
  | (Common7 & RunCode)
  | (Common8 & RunBrowserScript)
  | (Common9 & Type)
  | (Common10 & Screenshot)
  | (Common11 & SaveCookie)
  | (Common12 & Record)
  | (Common13 & StopRecord)
  | (Common14 & CloseSurface)
  | (Common15 & StartSurface)
  | (Common16 & LoadVariables)
  | (Common17 & DragAndDrop)
  | (Common18 & LoadCookie)
  | (Common19 & MockRequest)
  | (Common20 & Swipe)
  | (Common21 & Wait)
  | (Common22 & Annotate)
  | (Common23 & Upload)
  | (Common24 & SaveState)
  | (Common25 & IncludeSteps)
  | (Common26 & LoadState)
);
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition1 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting = {
  [k: string]: unknown;
} & {
  if?: Condition2;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition2 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting1 = {
  [k: string]: unknown;
} & {
  if?: Condition3;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry1;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition3 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting2 = {
  [k: string]: unknown;
} & {
  if?: Condition4;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry2;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition4 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting3 = {
  [k: string]: unknown;
} & {
  if?: Condition5;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry3;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition5 = string | [string, ...string[]];
/**
 * Wait for a finished file, and optionally check its text. A file is finished once it has no `.crdownload` or `.part` suffix, no in-progress sibling of the same name with one of those suffixes, and its size stays the same for 250 ms. Outputs `filePath`, `fileName`, and `fileSize`.
 */
export type CheckFile1 = CheckFileSimple | CheckFileDetailed;
/**
 * Glob for the file to wait for. A relative path resolves against the spec file.
 */
export type CheckFileSimple = string;
export type CheckFileDetailed = {
  [k: string]: unknown;
} & {
  /**
   * Glob for the file to wait for. A relative path resolves against the spec file. When several files match, the newest finished one counts.
   */
  path?: string;
  /**
   * Glob for a file name in the context's download folder. Each `checkFile` returns the oldest finished download that no earlier `checkFile` in the context returned. Needs a desktop Chrome or Firefox context opened by an earlier step. In other contexts, the step is skipped.
   */
  download?: string;
  /**
   * Text the file must contain, read as UTF-8. A value that starts and ends with `/` is a regular expression.
   */
  content?: string;
  /**
   * Maximum time in milliseconds to wait for a finished match.
   */
  timeout?: number;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition6 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition7 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting4 = {
  [k: string]: unknown;
} & {
  if?: Condition8;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry4;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition8 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting5 = {
  [k: string]: unknown;
} & {
  if?: Condition9;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry5;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition9 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting6 = {
  [k: string]: unknown;
} & {
  if?: Condition10;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry6;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition10 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting7 = {
  [k: string]: unknown;
} & {
  if?: Condition11;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry7;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition11 = string | [string, ...string[]];
export type CheckLink1 = CheckLinkSimple | CheckLinkDetailed;
/**
 * Check that a URL returns an accepted status code to a GET request: an absolute `http://` or `https://` URL, a path that starts with one `/`, or a value that starts with an environment variable. A path is joined to `origin` from the config.
 */
export type CheckLinkSimple = string;
/**
 * An absolute `http://` or `https://` URL, a path that starts with one `/`, or a value that starts with an environment variable, such as `$BASE_URL/docs`, or a `$$matrix.<key>` or `$$with.<key>` reference. A path is joined to `origin`.
 */
export type TargetURL = string;
/**
 * Additional HTTP headers to include in the request: an object with string values, or a string with one `Name: value` header per line. Merged on top of Doc Detective's default browser-mimicking headers. Useful for sites behind bot protection or WAFs that allowlist specific headers (for example, a Cloudflare Access service token or a `Cookie` with a `cf_clearance` value).
 */
export type RequestHeaders = RequestHeadersObject | RequestHeadersString;
export type RequestHeadersString = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition12 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition13 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting8 = {
  [k: string]: unknown;
} & {
  if?: Condition14;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry8;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition14 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting9 = {
  [k: string]: unknown;
} & {
  if?: Condition15;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry9;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition15 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting10 = {
  [k: string]: unknown;
} & {
  if?: Condition16;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry10;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition16 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting11 = {
  [k: string]: unknown;
} & {
  if?: Condition17;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry11;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition17 = string | [string, ...string[]];
/**
 * Click or tap an element.
 */
export type Click1 = ClickElementSimple | ClickElementDetailed;
/**
 * Identifier for the element to click. Can be a selector, element text, ARIA name, ID, or test ID. The string always names the element, so `"click": "right"` clicks the element whose text is "right". To pick the mouse button, use the object form's `button`, or `find` with `click`.
 */
export type ClickElementSimple = string;
export type ClickElementDetailed = {
  [k: string]: unknown;
} & {
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
  /**
   * Kind of click to perform.
   */
  button?: "left" | "right" | "middle";
  /**
   * How long to hold the press, in milliseconds. A long-press (touch-and-hold) on mobile app surfaces; press-and-hold of the button on desktop apps and browsers. Omit for a normal click.
   */
  duration?: number;
  /**
   * The browser window/tab or app window this step acts on. Omit to act on the active surface — the most recently opened, focused, or explicitly targeted surface, whatever its kind. Specifying a surface switches the active surface for the steps that follow. App surfaces use the object form ({ "app": … }).
   */
  surface?: SurfaceByBrowserEngine | BrowserSurface | AppSurface;
  /**
   * Display text of the element to click. If combined with other element finding fields, the element must match all specified criteria. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText;
  /**
   * Selector of the element to click. If combined with other element finding fields, the element must match all specified criteria.
   */
  selector?: string;
  /**
   * ID attribute of the element to click. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to click. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage;
  frame?: Frame;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
};
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector = ByIndex | ByName | ByCriteria;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector1 = ByIndex1 | ByName1 | ByCriteria1;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex1 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName1 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector = ByIndex2 | ByName2 | ByCriteria2;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex2 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName2 = string;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage = ImagePath | ImageDetailed;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath = string;
export type ImageDetailed = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Selector of the iframe that holds the element. Use a list for nested iframes, from the outer one to the inner one. The first match is used at each level. Applies to this step only. Works only in a browser.
 */
export type Frame = OneFrame | NestedFrames;
export type OneFrame = string;
/**
 * @minItems 1
 */
export type NestedFrames = [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition18 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition19 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting12 = {
  [k: string]: unknown;
} & {
  if?: Condition20;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry12;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition20 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting13 = {
  [k: string]: unknown;
} & {
  if?: Condition21;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry13;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition21 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting14 = {
  [k: string]: unknown;
} & {
  if?: Condition22;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry14;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition22 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting15 = {
  [k: string]: unknown;
} & {
  if?: Condition23;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry15;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition23 = string | [string, ...string[]];
/**
 * Find an element based on display text or a selector, then optionally interact with it.
 */
export type Find1 = FindElementSimple | FindElementDetailed;
/**
 * Identifier for the element to find. Can be a selector, element text, ARIA name, ID, or test ID.
 */
export type FindElementSimple = string;
export type FindElementDetailed = {
  [k: string]: unknown;
} & {
  /**
   * The browser window/tab or app window this step acts on. Omit to act on the active surface — the most recently opened, focused, or explicitly targeted surface, whatever its kind. Specifying a surface switches the active surface for the steps that follow. App surfaces use the object form ({ "app": … }).
   */
  surface?: SurfaceByBrowserEngine1 | BrowserSurface1 | AppSurface1;
  /**
   * Display text of the element to find. Matched against the element's full visible text with whitespace normalized (leading/trailing trimmed, internal runs collapsed to single spaces), so text a framework splits across several nodes still matches and a driver's surrounding whitespace doesn't cause a miss. Wrap the value in slashes (`/pattern/`) to match a substring by regular expression instead of the whole normalized text. If combined with other element finding fields, the element must match all specified criteria. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText1;
  /**
   * Selector of the element to find. If combined with other element finding fields, the element must match all specified criteria.
   */
  selector?: string;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage1;
  frame?: Frame1;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
  /**
   * Move the cursor to the element. If the element isn't visible, it's scrolled into view. Off by default — set it explicitly when a step should scroll, or when a recording needs the cursor to travel to the element.
   */
  moveTo?: boolean;
  /**
   * Click the element after finding it. `true` left-clicks, `false` finds without clicking, and a button name (`left`, `right`, or `middle`) clicks with that button. The object form sets the `button` and a press `duration`. Unlike the `click` action, a string here names the button, not the element.
   */
  click?: boolean | ("left" | "right" | "middle") | FindElementAndClick;
  /**
   * Type keys after finding the element. Either a string or an object with a `keys` field as defined in [`type`](type). To type in the element, make the element active with the `click` parameter.
   */
  type?: TypeKeys;
};
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine1 = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector2 = ByIndex3 | ByName3 | ByCriteria3;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex3 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName3 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector3 = ByIndex4 | ByName4 | ByCriteria4;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex4 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName4 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector1 = ByIndex5 | ByName5 | ByCriteria5;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex5 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName5 = string;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage1 = ImagePath1 | ImageDetailed1;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath1 = string;
export type ImageDetailed1 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Selector of the iframe that holds the element. Use a list for nested iframes, from the outer one to the inner one. The first match is used at each level. Applies to this step only. Works only in a browser.
 */
export type Frame1 = OneFrame1 | NestedFrames1;
export type OneFrame1 = string;
/**
 * @minItems 1
 */
export type NestedFrames1 = [string, ...string[]];
/**
 * Type keys. To type special keys, begin and end the string with `$` and use the special key's keyword. For example, to type the Escape key, enter `$ESCAPE$`.
 */
export type TypeKeys = TypeKeysSimple | TypeKeysDetailed;
/**
 * Sequence of keys to enter.
 */
export type TypeKeysSimple = string | string[];
export type TypeKeysDetailed = {
  keys: TypeKeysSimple1;
  /**
   * Delay in milliseconds between each key press during a recording, and between each keystroke sent to a process surface. Not applied on app surfaces, where the native driver types the value at once.
   */
  inputDelay?: number;
  surface?: Surface;
  /**
   * After sending the keys, wait until the surface is ready. Requires a `surface`; the allowed conditions depend on the surface kind: a process surface accepts `stdio`/`delayMs`, a browser surface accepts `networkIdleTime`/`domIdleTime`/`find`, an app surface accepts `delayMs`/`find`. No condition applies by default.
   */
  waitUntil?: ProcessReadiness | BrowserReadiness | AppReadiness;
  /**
   * Maximum time in milliseconds to find the target element in a browser, and to wait for `waitUntil` after sending the keys. `0` checks once.
   */
  timeout?: number;
  /**
   * Selector for the element to type into. If not specified, the typing occurs in the active element.
   */
  selector?: string;
  /**
   * Display text of the element to type into. If combined with other element finding fields, the element must match all specified criteria. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText4;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage4;
  frame?: Frame2;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
} & WaitUntilRequiresASurface &
  AProcessSurfaceForbidsElementTargeting &
  AProcessSurfaceTakesProcessReadiness &
  ABrowserSurfaceTakesBrowserReadiness &
  AnAppSurfaceTakesAppReadiness &
  ABrowserEngineStringSurfaceTakesBrowserReadiness;
/**
 * Sequence of keys to enter.
 */
export type TypeKeysSimple1 = string | string[];
/**
 * The surface a step acts on. Omit to act on the active surface — the most recently opened, focused, or explicitly targeted surface, whatever its kind. Specifying a surface switches the active surface for the steps that follow. Supports background processes, browser windows/tabs, and native app windows.
 */
export type Surface = SurfaceByName | ProcessSurface | BrowserSurface2 | AppSurface2;
/**
 * Name of the surface. A browser engine keyword (chrome|firefox|safari|webkit) targets that browser; any other string names a background process. To target a browser window or tab, use the object form ({ "browser": …, "window": …, "tab": … }) — a plain string is never a window/tab name.
 */
export type SurfaceByName = string;
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector4 = ByIndex6 | ByName6 | ByCriteria6;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex6 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName6 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector5 = ByIndex7 | ByName7 | ByCriteria7;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex7 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName7 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector2 = ByIndex8 | ByName8 | ByCriteria8;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex8 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName8 = string;
/**
 * Wait for a specific element to be present. At least one finding field must be specified.
 */
export type ElementCriteria = {
  [k: string]: unknown;
} & {
  /**
   * Selector for the element to wait for. On browser surfaces, a CSS selector. On app surfaces, a native selector — an XPath (`//`), or `~` for an accessibility id; CSS is rejected at runtime.
   */
  selector?: string;
  /**
   * Text content the element must contain. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText2;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage2;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage2 = ImagePath2 | ImageDetailed2;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath2 = string;
export type ImageDetailed2 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Wait for a specific element to exist on the app surface. Fields with no accessibility mapping on the target platform fail at runtime with the supported alternative named.
 */
export type ElementCriteria1 = {
  [k: string]: unknown;
} & {
  /**
   * Selector for the element to wait for. On browser surfaces, a CSS selector. On app surfaces, a native selector — an XPath (`//`), or `~` for an accessibility id; CSS is rejected at runtime.
   */
  selector?: string;
  /**
   * Text content the element must contain. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText3;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage3;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage3 = ImagePath3 | ImageDetailed3;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath3 = string;
export type ImageDetailed3 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage4 = ImagePath4 | ImageDetailed4;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath4 = string;
export type ImageDetailed4 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Selector of the iframe that holds the element. Use a list for nested iframes, from the outer one to the inner one. The first match is used at each level. Applies to this step only. Works only in a browser.
 */
export type Frame2 = OneFrame2 | NestedFrames2;
export type OneFrame2 = string;
/**
 * @minItems 1
 */
export type NestedFrames2 = [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition24 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition25 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting16 = {
  [k: string]: unknown;
} & {
  if?: Condition26;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry16;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition26 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting17 = {
  [k: string]: unknown;
} & {
  if?: Condition27;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry17;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition27 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting18 = {
  [k: string]: unknown;
} & {
  if?: Condition28;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry18;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition28 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting19 = {
  [k: string]: unknown;
} & {
  if?: Condition29;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry19;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition29 = string | [string, ...string[]];
export type GoTo1 = GoToURLSimple | GoToURLDetailed;
/**
 * Navigate to a URL: an absolute `http://`, `https://`, or `file://` URL, a path that starts with one `/`, or a value that starts with an environment variable or a `$$matrix.<key>` or `$$with.<key>` reference. A path is joined to `origin` from the config.
 */
export type GoToURLSimple = string;
/**
 * Navigate to an HTTP, HTTPS, or file URL.
 */
export type GoToURLDetailed = {
  /**
   * The browser window/tab to navigate. Omit to navigate the active tab. With `newTab`, selects the window the tab opens in.
   */
  surface?: SurfaceByBrowserEngine2 | BrowserSurface3;
  /**
   * Open the URL in a new tab of the target window and make it active. `true` opens an anonymous tab; a string (or `{ name }`) names the tab so later steps can select it with a `tab` selector. `false` disables. Mutually exclusive with `newWindow`.
   */
  newTab?:
    | boolean
    | string
    | {
        /**
         * Name for the new tab.
         */
        name?: string;
      };
  /**
   * Open the URL in a new window and make it active. `true` opens an anonymous window; a string (or `{ name, tab }`) names the window — `tab` names the window's first tab. `false` disables. Mutually exclusive with `newTab`.
   */
  newWindow?:
    | boolean
    | string
    | {
        /**
         * Name for the new window.
         */
        name?: string;
        /**
         * Name for the new window's first tab.
         */
        tab?: string;
      };
  url: PageURL;
  /**
   * Protocol and domain to join to a `url` that starts with `/`. Overrides `origin` in the config.
   */
  origin?: string;
  /**
   * Query parameters to append to the resolved URL. Merged on top of `originParams` from config; step keys win on collision. If `url` already contains a colliding query key, the value here replaces it. Values support environment variable substitution via `$VAR` syntax. WARNING: values are embedded in the request URL and appear in test results, logs, and reports.
   */
  params?: {
    [k: string]: string;
  };
  /**
   * Maximum time in milliseconds to wait for the page to be ready. If exceeded, the goTo action fails. At least 1.
   */
  timeout?: number;
  /**
   * Configuration for waiting conditions after navigation.
   */
  waitUntil?: {
    /**
     * Wait for network activity to be idle (no new requests) for this duration in milliseconds. This check always runs; you can't skip it. Set it to `0` to treat the page as network-idle as soon as the first check completes (default: 500).
     */
    networkIdleTime?: number | null;
    /**
     * Wait for DOM mutations to stop for this duration in milliseconds. This check always runs; you can't skip it. Set it to `0` to treat the DOM as stable as soon as the first check completes (default: 1000).
     */
    domIdleTime?: number | null;
    /**
     * Wait for a specific element to be present in the DOM. At least one of selector or elementText must be specified.
     */
    find?: {
      [k: string]: unknown;
    } & {
      /**
       * CSS selector for the element to wait for.
       */
      selector?: string;
      /**
       * Display text of the element to wait for. Matched against the element's full visible text with whitespace normalized (leading/trailing trimmed, internal runs collapsed), so framework-fragmented text still matches. Wrap the value in slashes (`/pattern/`) to match a substring by regular expression instead of the whole normalized text. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
       */
      elementText?: string | SemanticMatchElementText5;
      /**
       * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
       */
      elementId?: string;
      /**
       * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
       */
      elementTestId?: string;
      /**
       * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
       */
      elementClass?: string | string[];
      /**
       * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
       */
      elementAttribute?: {
        [k: string]: boolean | number | string;
      };
      elementImage?: ElementImage5;
      /**
       * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
       */
      elementAria?: string;
    };
  };
} & NewTabAndNewWindowAreMutuallyExclusive &
  NewTabConflictsWithASurfaceTabSelector &
  NewWindowConflictsWithASurfaceWindowOrTabSelector;
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine2 = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector6 = ByIndex9 | ByName9 | ByCriteria9;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex9 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName9 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector7 = ByIndex10 | ByName10 | ByCriteria10;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex10 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName10 = string;
/**
 * An absolute `http://`, `https://`, or `file://` URL, a path that starts with one `/`, or a value that starts with an environment variable, such as `$PAGE_URL`, or a `$$matrix.<key>` or `$$with.<key>` reference. A path is joined to `origin`. A `file://` path works only on machines that have the file there, so take it from a variable.
 */
export type PageURL = string;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage5 = ImagePath5 | ImageDetailed5;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath5 = string;
export type ImageDetailed5 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition30 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition31 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting20 = {
  [k: string]: unknown;
} & {
  if?: Condition32;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry20;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition32 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting21 = {
  [k: string]: unknown;
} & {
  if?: Condition33;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry21;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition33 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting22 = {
  [k: string]: unknown;
} & {
  if?: Condition34;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry22;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition34 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting23 = {
  [k: string]: unknown;
} & {
  if?: Condition35;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry23;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition35 = string | [string, ...string[]];
/**
 * Perform a generic HTTP request, for example to an API.
 */
export type HttpRequest1 = HTTPRequestSimple | HTTPRequestDetailed;
/**
 * Send a GET request to a URL: an absolute `http://` or `https://` URL, a path that starts with one `/`, or a value that starts with an environment variable. A path is joined to `origin` from the config.
 */
export type HTTPRequestSimple = string;
export type HTTPRequestDetailed = {
  [k: string]: unknown;
} & {
  url?: TargetURL1;
  openApi?: (string & OperationID) | (OpenApi & OpenAPIDefinitionHttpRequest);
  /**
   * Accepted status codes. If the specified URL returns a code other than what is specified here, the action fails. A single integer is treated as a one-item list.
   */
  statusCodes?: number | number[];
  /**
   * Method of the HTTP request
   */
  method?: "get" | "put" | "post" | "patch" | "delete";
  /**
   * Maximum time in milliseconds to wait for the response. If exceeded, the step fails. At least 1.
   */
  timeout?: number;
  request?: Request;
  response?: Response;
  /**
   * If `false`, the step fails when the response data contains fields not specified in the response body, in objects and in the objects inside arrays. Extra array items aren't fields.
   */
  allowAdditionalFields?: boolean;
  /**
   * File path to save the response body, relative to `directory`. Specify a file extension that matches the expected response type, such as `.json` for JSON content or `.txt` for strings.
   */
  path?: string;
  /**
   * Directory to save the response in. If the directory doesn't exist, creates the directory. A relative `directory`, or a relative `path` without one, resolves against the spec file's folder.
   */
  directory?: string;
  /**
   * Allowed variation as a fraction (0 to 1) of text different between the current output and previously saved output. For example, 0.1 means 10%. If the difference between the current output and the previous output is greater than `maxVariation`, the step returns a warning. If output doesn't exist at `path`, this value is ignored.
   */
  maxVariation?: number;
  /**
   * If `true`, overwrites the existing output at `path` if it exists.
   * If `aboveVariation`, overwrites the existing output at `path` if the difference between the new output and the existing output is greater than `maxVariation`.
   */
  overwrite?: "true" | "false" | "aboveVariation";
};
/**
 * An absolute `http://` or `https://` URL, a path that starts with one `/`, or a value that starts with an environment variable, such as `$BASE_URL/docs`, or a `$$matrix.<key>` or `$$with.<key>` reference. A path is joined to `origin`.
 */
export type TargetURL1 = string;
/**
 * OpenAPI description and configuration.
 */
export type OpenApi = {
  [k: string]: unknown;
} & {
  /**
   * Name of the OpenAPI description, as defined in your configuration.
   */
  name?: string;
  /**
   * URL or local path to the OpenAPI description.
   */
  descriptionPath?: string;
  definition?: OpenAPIDefinition;
  /**
   * ID of the operation to use for the request.
   */
  operationId?: string;
  /**
   * Server to use for example requests. Only valid if `useExample` is `request` or `both`. If not specified but an example is used for the request, uses the first server the operation defines, then its path, then the OpenAPI description. Server variables take their defaults. A relative server joins the config's `origin`. Without an `origin`, it resolves against the URL the description loaded from.
   */
  server?: string;
  /**
   * Validates the request and/or response against the schema in the OpenAPI description. If the request or response doesn't match the schema, the step fails.
   */
  validateAgainstSchema?: "request" | "response" | "both" | "none";
  /**
   * If `true`, doesn't make the HTTP request, but instead uses the response example or schema from the OpenAPI description as the response data. Useful for writing tests before the API is built. If `statusCode` isn't specified, uses the first defined response code.
   */
  mockResponse?: boolean;
  /**
   * Response code to use for validation, examples, and status code checking. If the response code doesn't match, the step fails. An httpRequest's `statusCodes` adds more accepted codes.
   */
  statusCode?: number;
  /**
   * Uses the example from the OpenAPI description as the request and response data. If the request or response has multiple examples, specify `exampleKey`. If `statusCode` isn't specified, uses the first defined response code. An httpRequest's `request.body`, `request.parameters`, and `request.headers` override portions of request examples when specified. Its `response.body` and `response.headers` override portions of response examples when specified.
   */
  useExample?: "request" | "response" | "both" | "none";
  /**
   * Key of the example to use from the `examples` property in the OpenAPI description. If an `examples` key isn't specified or isn't available for a given parameter or object, the `example` property value is used.
   */
  exampleKey?: string;
  headers?: OpenAPIRequestHeaders;
};
/**
 * Request headers to add to requests: an object with string values, or a string with one `Name: value` header per line. For example, to set `Authorization` headers for all requests from the specified OpenAPI document. If specified in both a config and a step, the step value overrides the config value. An httpRequest's `request.headers` override these headers by name.
 */
export type OpenAPIRequestHeaders = RequestHeadersObject1 | RequestHeadersString1;
export type RequestHeadersString1 = string;
/**
 * Headers to include in the HTTP request: an object with string values, or a string with one `Name: value` header per line. With `openApi`, these override the OpenAPI `headers` with the same name.
 */
export type RequestHeaders1 = RequestHeadersObject2 | RequestHeadersString2;
export type RequestHeadersString2 = string;
/**
 * JSON array to include as the body of the HTTP request.
 */
export type RequestBodyArray = unknown[];
/**
 * String to include as the body of the HTTP request.
 */
export type RequestBodyString = string;
/**
 * JSON array expected in the response.
 */
export type ResponseBodyArray = unknown[];
/**
 * String expected in the response.
 */
export type ResponseBodyString = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition36 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition37 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting24 = {
  [k: string]: unknown;
} & {
  if?: Condition38;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry24;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition38 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting25 = {
  [k: string]: unknown;
} & {
  if?: Condition39;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry25;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition39 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting26 = {
  [k: string]: unknown;
} & {
  if?: Condition40;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry26;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition40 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting27 = {
  [k: string]: unknown;
} & {
  if?: Condition41;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry27;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition41 = string | [string, ...string[]];
/**
 * Perform a native shell command.
 */
export type RunShell1 = RunShellCommandSimple | RunShellCommandDetailed;
/**
 * Command to perform in the default shell (`bash` on every platform, unless the config-level `shell` setting changes it).
 */
export type RunShellCommandSimple = string;
/**
 * Name of the surface. A browser engine keyword (chrome|firefox|safari|webkit) targets that browser; any other string names a background process. To target a browser window or tab, use the object form ({ "browser": …, "window": …, "tab": … }) — a plain string is never a window/tab name.
 */
export type SurfaceByName1 = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition42 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition43 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting28 = {
  [k: string]: unknown;
} & {
  if?: Condition44;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry28;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition44 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting29 = {
  [k: string]: unknown;
} & {
  if?: Condition45;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry29;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition45 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting30 = {
  [k: string]: unknown;
} & {
  if?: Condition46;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry30;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition46 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting31 = {
  [k: string]: unknown;
} & {
  if?: Condition47;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry31;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition47 = string | [string, ...string[]];
/**
 * Assemble and run code.
 */
export type RunCode1 = RunCodeDetailed;
/**
 * Name of the surface. A browser engine keyword (chrome|firefox|safari|webkit) targets that browser; any other string names a background process. To target a browser window or tab, use the object form ({ "browser": …, "window": …, "tab": … }) — a plain string is never a window/tab name.
 */
export type SurfaceByName2 = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition48 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition49 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting32 = {
  [k: string]: unknown;
} & {
  if?: Condition50;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry32;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition50 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting33 = {
  [k: string]: unknown;
} & {
  if?: Condition51;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry33;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition51 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting34 = {
  [k: string]: unknown;
} & {
  if?: Condition52;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry34;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition52 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting35 = {
  [k: string]: unknown;
} & {
  if?: Condition53;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry35;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition53 = string | [string, ...string[]];
/**
 * Execute arbitrary JavaScript in the browser page context. Runs via the WebDriver `executeScript` endpoint, so it has access to the page's `document`, `window`, and DOM. Doc Detective captures the script's return value in the step's `outputs.result`. Distinct from `runCode`, which runs Node/Python/bash on the host machine.
 */
export type RunBrowserScript1 = RunBrowserScriptSimple | RunBrowserScriptDetailed;
/**
 * JavaScript to evaluate in the browser page context. Supports `return` to capture a value into `outputs.result`.
 */
export type RunBrowserScriptSimple = string;
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine3 = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector8 = ByIndex11 | ByName11 | ByCriteria11;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex11 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName11 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector9 = ByIndex12 | ByName12 | ByCriteria12;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex12 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName12 = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition54 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition55 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting36 = {
  [k: string]: unknown;
} & {
  if?: Condition56;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry36;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition56 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting37 = {
  [k: string]: unknown;
} & {
  if?: Condition57;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry37;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition57 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting38 = {
  [k: string]: unknown;
} & {
  if?: Condition58;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry38;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition58 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting39 = {
  [k: string]: unknown;
} & {
  if?: Condition59;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry39;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition59 = string | [string, ...string[]];
/**
 * Type keys. To type special keys, begin and end the string with `$` and use the special key's keyword. For example, to type the Escape key, enter `$ESCAPE$`.
 */
export type TypeKeys1 = TypeKeysSimple2 | TypeKeysDetailed1;
/**
 * Sequence of keys to enter.
 */
export type TypeKeysSimple2 = string | string[];
export type TypeKeysDetailed1 = {
  keys: TypeKeysSimple3;
  /**
   * Delay in milliseconds between each key press during a recording, and between each keystroke sent to a process surface. Not applied on app surfaces, where the native driver types the value at once.
   */
  inputDelay?: number;
  surface?: Surface1;
  /**
   * After sending the keys, wait until the surface is ready. Requires a `surface`; the allowed conditions depend on the surface kind: a process surface accepts `stdio`/`delayMs`, a browser surface accepts `networkIdleTime`/`domIdleTime`/`find`, an app surface accepts `delayMs`/`find`. No condition applies by default.
   */
  waitUntil?: ProcessReadiness1 | BrowserReadiness1 | AppReadiness1;
  /**
   * Maximum time in milliseconds to find the target element in a browser, and to wait for `waitUntil` after sending the keys. `0` checks once.
   */
  timeout?: number;
  /**
   * Selector for the element to type into. If not specified, the typing occurs in the active element.
   */
  selector?: string;
  /**
   * Display text of the element to type into. If combined with other element finding fields, the element must match all specified criteria. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText8;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage8;
  frame?: Frame3;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
} & WaitUntilRequiresASurface1 &
  AProcessSurfaceForbidsElementTargeting1 &
  AProcessSurfaceTakesProcessReadiness1 &
  ABrowserSurfaceTakesBrowserReadiness1 &
  AnAppSurfaceTakesAppReadiness1 &
  ABrowserEngineStringSurfaceTakesBrowserReadiness1;
/**
 * Sequence of keys to enter.
 */
export type TypeKeysSimple3 = string | string[];
/**
 * The surface a step acts on. Omit to act on the active surface — the most recently opened, focused, or explicitly targeted surface, whatever its kind. Specifying a surface switches the active surface for the steps that follow. Supports background processes, browser windows/tabs, and native app windows.
 */
export type Surface1 = SurfaceByName3 | ProcessSurface3 | BrowserSurface5 | AppSurface3;
/**
 * Name of the surface. A browser engine keyword (chrome|firefox|safari|webkit) targets that browser; any other string names a background process. To target a browser window or tab, use the object form ({ "browser": …, "window": …, "tab": … }) — a plain string is never a window/tab name.
 */
export type SurfaceByName3 = string;
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector10 = ByIndex13 | ByName13 | ByCriteria13;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex13 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName13 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector11 = ByIndex14 | ByName14 | ByCriteria14;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex14 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName14 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector3 = ByIndex15 | ByName15 | ByCriteria15;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex15 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName15 = string;
/**
 * Wait for a specific element to be present. At least one finding field must be specified.
 */
export type ElementCriteria2 = {
  [k: string]: unknown;
} & {
  /**
   * Selector for the element to wait for. On browser surfaces, a CSS selector. On app surfaces, a native selector — an XPath (`//`), or `~` for an accessibility id; CSS is rejected at runtime.
   */
  selector?: string;
  /**
   * Text content the element must contain. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText6;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage6;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage6 = ImagePath6 | ImageDetailed6;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath6 = string;
export type ImageDetailed6 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Wait for a specific element to exist on the app surface. Fields with no accessibility mapping on the target platform fail at runtime with the supported alternative named.
 */
export type ElementCriteria3 = {
  [k: string]: unknown;
} & {
  /**
   * Selector for the element to wait for. On browser surfaces, a CSS selector. On app surfaces, a native selector — an XPath (`//`), or `~` for an accessibility id; CSS is rejected at runtime.
   */
  selector?: string;
  /**
   * Text content the element must contain. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText7;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage7;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage7 = ImagePath7 | ImageDetailed7;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath7 = string;
export type ImageDetailed7 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage8 = ImagePath8 | ImageDetailed8;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath8 = string;
export type ImageDetailed8 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Selector of the iframe that holds the element. Use a list for nested iframes, from the outer one to the inner one. The first match is used at each level. Applies to this step only. Works only in a browser.
 */
export type Frame3 = OneFrame3 | NestedFrames3;
export type OneFrame3 = string;
/**
 * @minItems 1
 */
export type NestedFrames3 = [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition60 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition61 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting40 = {
  [k: string]: unknown;
} & {
  if?: Condition62;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry40;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition62 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting41 = {
  [k: string]: unknown;
} & {
  if?: Condition63;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry41;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition63 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting42 = {
  [k: string]: unknown;
} & {
  if?: Condition64;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry42;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition64 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting43 = {
  [k: string]: unknown;
} & {
  if?: Condition65;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry43;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition65 = string | [string, ...string[]];
/**
 * Takes a screenshot in PNG format.
 */
export type Screenshot1 = CaptureScreenshot | ScreenshotSimple | CaptureScreenshotDetailed;
/**
 * If `true`, captures a screenshot to `<stepId>.png` in `outputDir`. If `false`, doesn't capture a screenshot.
 */
export type CaptureScreenshot = boolean;
/**
 * File path of the PNG file. Accepts absolute paths. A relative path resolves against `directory` if set, else against the spec file, or against `outputDir` for a spec loaded from a URL. If not specified, the file is `<stepId>.png`, in `directory` if set, else in `outputDir`. If an `http(s)` URL is supplied, the remote image is downloaded and used as a read-only reference for comparison; the new capture is written to the context's `screenshots/` folder inside the run folder (`<runDir>/specs/<specId>/tests/<testId>/contexts/<contextId>/screenshots/`) instead of being uploaded back to the URL.
 */
export type ScreenshotSimple = string;
export type CaptureScreenshotDetailed = CaptureScreenshotFields &
  AppCapturesDonTSupportCropStyleFullPageOrAnimations &
  CropAndFullPageAreExclusive;
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine4 = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector12 = ByIndex16 | ByName16 | ByCriteria16;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex16 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName16 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector13 = ByIndex17 | ByName17 | ByCriteria17;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex17 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName17 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector4 = ByIndex18 | ByName18 | ByCriteria18;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex18 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName18 = string;
/**
 * File path of the PNG file. Accepts absolute paths. A relative path resolves against `directory` if set, else against the spec file, or against `outputDir` for a spec loaded from a URL. If not specified, the file is `<stepId>.png`, in `directory` if set, else in `outputDir`. If an `http(s)` URL is supplied, the remote image is downloaded and used as a read-only reference for comparison; the new capture is written to the context's `screenshots/` folder inside the run folder (`<runDir>/specs/<specId>/tests/<testId>/contexts/<contextId>/screenshots/`) instead of being uploaded back to the URL.
 */
export type ScreenshotSimple1 = string;
/**
 * Display text or selector of the element to screenshot.
 */
export type CropByElementSimple = string;
/**
 * Crop the screenshot to a specific element.
 */
export type CropByElementDetailed = {
  [k: string]: unknown;
} & {
  /**
   * Display text of the element to screenshot. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText9;
  /**
   * Selector of the element to screenshot.
   */
  selector?: string;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage9;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  padding?: PaddingSimple | PaddingDetailed;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage9 = ImagePath9 | ImageDetailed9;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath9 = string;
export type ImageDetailed9 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Padding in pixels to add to the bounds of the element.
 */
export type PaddingSimple = number;
/**
 * A visual annotation drawn onto a screenshot or recording. Each annotation names exactly one type (`outline`, `arrow`, `badge`, `callout`, `blur`, or `text`), and the type's value is the target it points at: an element (a selector/display-text string or a detailed find object) or a fixed `position` in the capture. `id`, `track`, `transition`, and `duration` describe behavior over time — they apply to recordings and are inert in still screenshots, so the same annotation means the same thing in both.
 */
export type Annotation = AnnotationFields & ExactlyOneAnnotationType;
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed = ElementFindingFields & AtLeastOneElementFindingField;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage10 = ImagePath10 | ImageDetailed10;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath10 = string;
export type ImageDetailed10 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple1 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed1 = ElementFindingFields1 & AtLeastOneElementFindingField1;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage11 = ImagePath11 | ImageDetailed11;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath11 = string;
export type ImageDetailed11 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField1 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion1 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple2 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed2 = ElementFindingFields2 & AtLeastOneElementFindingField2;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage12 = ImagePath12 | ImageDetailed12;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath12 = string;
export type ImageDetailed12 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField2 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion2 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple3 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed3 = ElementFindingFields3 & AtLeastOneElementFindingField3;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage13 = ImagePath13 | ImageDetailed13;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath13 = string;
export type ImageDetailed13 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField3 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion3 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple4 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed4 = ElementFindingFields4 & AtLeastOneElementFindingField4;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage14 = ImagePath14 | ImageDetailed14;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath14 = string;
export type ImageDetailed14 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField4 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion4 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple5 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed5 = ElementFindingFields5 & AtLeastOneElementFindingField5;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage15 = ImagePath15 | ImageDetailed15;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath15 = string;
export type ImageDetailed15 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField5 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion5 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion6 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type ExactlyOneAnnotationType = {
  [k: string]: unknown;
};
/**
 * Display text or selector of the element to mask. Masks the first match.
 */
export type MaskByElementSimple = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed6 = ElementFindingFields6 & AtLeastOneElementFindingField6;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage16 = ImagePath16 | ImageDetailed16;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath16 = string;
export type ImageDetailed16 = (
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
) & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField6 =
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    };
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition66 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition67 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting44 = {
  [k: string]: unknown;
} & {
  if?: Condition68;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry44;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition68 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting45 = {
  [k: string]: unknown;
} & {
  if?: Condition69;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry45;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition69 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting46 = {
  [k: string]: unknown;
} & {
  if?: Condition70;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry46;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition70 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting47 = {
  [k: string]: unknown;
} & {
  if?: Condition71;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry47;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition71 = string | [string, ...string[]];
/**
 * Save a specific browser cookie to a file or environment variable for later reuse.
 */
export type SaveCookie1 = CookieName | SaveCookieDetailed;
/**
 * A cookie file path ending in `.txt`, or a cookie name. `session.txt` saves the cookie named `session` to `session.txt` in `outputDir`. Any other value saves the cookie with that name to the environment variable of the same name.
 */
export type CookieName = string;
export type SaveCookieDetailed = {
  [k: string]: unknown;
} & {
  name: CookieName1;
  variable?: EnvironmentVariableName;
  path?: CookieFilePath;
  directory?: DirectoryPath;
  overwrite?: OverwriteExistingFile;
  domain?: CookieDomain;
};
/**
 * Name of the specific cookie to save.
 */
export type CookieName1 = string;
/**
 * Environment variable name to store the cookie as JSON string. To read it later as `$NAME`, use only letters, digits, and underscores.
 */
export type EnvironmentVariableName = string;
/**
 * File path to save the cookie, in Netscape cookie format. A relative path resolves against `directory`, or against `outputDir` when `directory` is omitted.
 */
export type CookieFilePath = string;
/**
 * Directory to save the cookie file in. A relative directory resolves against the spec file. Omit it to save under `outputDir`.
 */
export type DirectoryPath = string;
/**
 * Whether to overwrite existing cookie file.
 */
export type OverwriteExistingFile = boolean;
/**
 * Specific domain to filter the cookie by (optional).
 */
export type CookieDomain = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition72 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition73 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting48 = {
  [k: string]: unknown;
} & {
  if?: Condition74;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry48;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition74 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting49 = {
  [k: string]: unknown;
} & {
  if?: Condition75;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry49;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition75 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting50 = {
  [k: string]: unknown;
} & {
  if?: Condition76;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry50;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition76 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting51 = {
  [k: string]: unknown;
} & {
  if?: Condition77;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry51;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition77 = string | [string, ...string[]];
/**
 * Start recording. A later `stopRecord` step stops it, and Doc Detective stops any recording still running when the test context ends. The `browser` engine captures the Chrome viewport (works under concurrency); the `ffmpeg` engine captures the screen and supports any application. On Android/iOS contexts, recording captures the device screen through the device itself — `engine` doesn't apply. Supported extensions, in any case: `.mp4`, `.webm`, and `.gif`.
 */
export type Record1 = RecordBoolean | RecordSimple | RecordDetailed;
/**
 * If `true`, records to `<stepId>.mp4` in `outputDir` — auto-selecting the `browser` engine for a Chrome context, headed or headless, the device screen on Android/iOS contexts, and the `ffmpeg` engine otherwise. If `false`, doesn't record.
 */
export type RecordBoolean = boolean;
/**
 * File path of the recording. Supports the `.mp4`, `.webm`, and `.gif` extensions, in any case. A relative path resolves against the spec file, or against `outputDir` for a spec loaded from a URL.
 */
export type RecordSimple = string;
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine5 = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector14 = ByIndex19 | ByName19 | ByCriteria19;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex19 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName19 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector15 = ByIndex20 | ByName20 | ByCriteria20;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex20 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName20 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector5 = ByIndex21 | ByName21 | ByCriteria21;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex21 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName21 = string;
/**
 * Recording engine to use. Either a string shorthand selecting the engine with defaults, or an object for full control. If unset, defaults to the `browser` engine for a Chrome context, headed or headless, and to `ffmpeg` otherwise.
 */
export type RecordingEngine = RecordingEngineSimple | RecordingEngineDetailed;
/**
 * `browser` records the Chrome viewport (concurrency-safe); `ffmpeg` records the screen and supports any application.
 */
export type RecordingEngineSimple = "browser" | "ffmpeg";
export type VerifyResolutionBoolean = boolean;
/**
 * Write captions for the recording. Each step in the span contributes its line: the step's `caption` if set, otherwise, for a step detected from prose, the sentence it came from, with markup stripped. Writes a sidecar file beside the video and, by default, a caption track inside `.mp4` and `.webm` files. `.gif` files get the sidecar only. `voiceover` implies captions.
 */
export type Captions = CaptionsBoolean | CaptionsDetailed;
/**
 * If `true`, writes a `.vtt` sidecar and an embedded caption track. If `false`, writes no captions unless `voiceover` is set.
 */
export type CaptionsBoolean = boolean;
/**
 * Speak each step's line, and hold the video until the line ends, so the recording moves at speaking pace. Implies `captions`. `true` uses the config's top-level `voiceover` settings, or the defaults. A voice name, such as `"michael"`, picks the voice. An object overrides the config's settings field by field. On `.gif` recordings, and in contexts whose `locale` isn't English, the step WARNs and writes captions only.
 */
export type Voiceover = VoiceoverBoolean | Voice | Voiceover1;
export type VoiceoverBoolean = boolean;
/**
 * Which voice speaks: `heart` (the default) or `michael`. Both are American English.
 */
export type Voice = "heart" | "michael";
/**
 * Which voice speaks: `heart` (the default) or `michael`. Both are American English.
 */
export type Voice1 = "heart" | "michael";
/**
 * Path to a JSON file of entries. In the config, a relative path resolves against the config file; on `record`, against the spec file.
 */
export type PronunciationFile = string;
/**
 * Ordinary words that sound right, such as `cube control` for `kubectl`.
 */
export type Respelling = string;
/**
 * Capture a checkpoint screenshot after every step while this recording is active and compare each against a persistent baseline stored beside the recording (`<path>.checkpoints/` by default). Baselines seed on the first run; on later runs, per-checkpoint variation is reported in the `stopRecord` step's outputs, and variation beyond `maxVariation` surfaces as a WARNING. If `false` or unset, no checkpoints are captured.
 */
export type RecordingCheckpoints = RecordingCheckpointsBoolean | RecordingCheckpointsDetailed;
/**
 * If `true`, enables checkpoints with default settings.
 */
export type RecordingCheckpointsBoolean = boolean;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition78 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition79 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting52 = {
  [k: string]: unknown;
} & {
  if?: Condition80;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry52;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition80 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting53 = {
  [k: string]: unknown;
} & {
  if?: Condition81;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry53;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition81 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting54 = {
  [k: string]: unknown;
} & {
  if?: Condition82;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry54;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition82 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting55 = {
  [k: string]: unknown;
} & {
  if?: Condition83;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry55;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition83 = string | [string, ...string[]];
/**
 * Stop a recording started by an earlier `record` step. With no target (`true`/`null`), stops the most recently started recording that is still active (LIFO). To stop a specific recording when several overlap, target it by name with a string (`stopRecord: "<name>"`) or an object (`stopRecord: { name: "<name>" }`).
 */
export type StopRecord1 = StopRecordBooleanOrNull | StopRecordName | StopRecordDetailed;
/**
 * If `true` or `null`, stops the most recently started active recording (LIFO). If `false`, does nothing — an explicit no-op (mirrors `record: false`).
 */
export type StopRecordBooleanOrNull = boolean | null;
/**
 * Name of the recording to stop. Matches the `name` given to a `record` step.
 */
export type StopRecordName = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition84 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition85 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting56 = {
  [k: string]: unknown;
} & {
  if?: Condition86;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry56;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition86 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting57 = {
  [k: string]: unknown;
} & {
  if?: Condition87;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry57;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition87 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting58 = {
  [k: string]: unknown;
} & {
  if?: Condition88;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry58;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition88 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting59 = {
  [k: string]: unknown;
} & {
  if?: Condition89;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry59;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition89 = string | [string, ...string[]];
/**
 * Close one or more surfaces: background processes, browser windows/tabs or whole browser sessions, and native app surfaces. A browser reference with a `tab` selector closes that tab; with a `window` selector it closes the window and its tabs; with neither it closes the whole browser session. An app reference ({ "app": … }) closes the app surface, terminating the app when Doc Detective launched it. Closing a surface that is not open is a no-op (PASS).
 */
export type CloseSurface1 = Surface2 | [Surface3, ...Surface3[]];
/**
 * The surface a step acts on. Omit to act on the active surface — the most recently opened, focused, or explicitly targeted surface, whatever its kind. Specifying a surface switches the active surface for the steps that follow. Supports background processes, browser windows/tabs, and native app windows.
 */
export type Surface2 = SurfaceByName4 | ProcessSurface4 | BrowserSurface8 | AppSurface6;
/**
 * Name of the surface. A browser engine keyword (chrome|firefox|safari|webkit) targets that browser; any other string names a background process. To target a browser window or tab, use the object form ({ "browser": …, "window": …, "tab": … }) — a plain string is never a window/tab name.
 */
export type SurfaceByName4 = string;
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector16 = ByIndex22 | ByName22 | ByCriteria22;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex22 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName22 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector17 = ByIndex23 | ByName23 | ByCriteria23;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex23 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName23 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector6 = ByIndex24 | ByName24 | ByCriteria24;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex24 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName24 = string;
/**
 * The surface a step acts on. Omit to act on the active surface — the most recently opened, focused, or explicitly targeted surface, whatever its kind. Specifying a surface switches the active surface for the steps that follow. Supports background processes, browser windows/tabs, and native app windows.
 */
export type Surface3 = SurfaceByName5 | ProcessSurface5 | BrowserSurface9 | AppSurface7;
/**
 * Name of the surface. A browser engine keyword (chrome|firefox|safari|webkit) targets that browser; any other string names a background process. To target a browser window or tab, use the object form ({ "browser": …, "window": …, "tab": … }) — a plain string is never a window/tab name.
 */
export type SurfaceByName5 = string;
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector18 = ByIndex25 | ByName25 | ByCriteria25;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex25 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName25 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector19 = ByIndex26 | ByName26 | ByCriteria26;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex26 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName26 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector7 = ByIndex27 | ByName27 | ByCriteria27;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex27 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName27 = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition90 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition91 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting60 = {
  [k: string]: unknown;
} & {
  if?: Condition92;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry60;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition92 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting61 = {
  [k: string]: unknown;
} & {
  if?: Condition93;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry61;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition93 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting62 = {
  [k: string]: unknown;
} & {
  if?: Condition94;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry62;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition94 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting63 = {
  [k: string]: unknown;
} & {
  if?: Condition95;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry63;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition95 = string | [string, ...string[]];
/**
 * Open (provision) one or more surfaces and register them by name so later steps can target them with `surface`. Three kinds: a native APP (Windows/macOS desktop by executable path, `.app` path, bundle ID, or UWP AppUserModelID; Android/iOS apps on managed emulators/simulators — macOS desktop additionally requires the Accessibility permission for the process that runs Doc Detective), a BROWSER session (opens blank and ready on the context's automation server; navigate it with a `goTo` step), or a background PROCESS (equivalent to `runShell` with `background` — both forms stay valid). An ARRAY of descriptors opens them all concurrently — the step completes when every one is ready, and device boots overlap.
 */
export type StartSurface1 = AppDescriptor | BrowserDescriptor | ProcessDescriptor | ParallelSurfaces;
export type DeviceByName = string;
/**
 * Wait for a specific element to exist on the app surface. Fields with no accessibility mapping on the target platform fail at runtime with the supported alternative named.
 */
export type ElementCriteria4 = {
  [k: string]: unknown;
} & {
  /**
   * Selector for the element to wait for. On browser surfaces, a CSS selector. On app surfaces, a native selector — an XPath (`//`), or `~` for an accessibility id; CSS is rejected at runtime.
   */
  selector?: string;
  /**
   * Text content the element must contain. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText17;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage17;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage17 = ImagePath17 | ImageDetailed17;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath17 = string;
export type ImageDetailed17 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Open several surfaces concurrently (any mix of kinds). All descriptors launch in parallel; the step completes when every one is ready. Names must be unique within the array and across the context's open surfaces (checked at runtime). Device boots overlap — worth real wall-clock on 30–60s emulator starts.
 *
 * @minItems 1
 */
export type ParallelSurfaces = [
  AppDescriptor1 | BrowserDescriptor1 | ProcessDescriptor1,
  ...(AppDescriptor1 | BrowserDescriptor1 | ProcessDescriptor1)[],
];
export type DeviceByName1 = string;
/**
 * Wait for a specific element to exist on the app surface. Fields with no accessibility mapping on the target platform fail at runtime with the supported alternative named.
 */
export type ElementCriteria5 = (
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
) & {
  /**
   * Selector for the element to wait for. On browser surfaces, a CSS selector. On app surfaces, a native selector — an XPath (`//`), or `~` for an accessibility id; CSS is rejected at runtime.
   */
  selector?: string;
  /**
   * Text content the element must contain. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText18;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage18;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage18 = ImagePath18 | ImageDetailed18;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath18 = string;
export type ImageDetailed18 = (
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
) & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition96 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition97 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting64 = {
  [k: string]: unknown;
} & {
  if?: Condition98;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry64;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition98 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting65 = {
  [k: string]: unknown;
} & {
  if?: Condition99;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry65;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition99 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting66 = {
  [k: string]: unknown;
} & {
  if?: Condition100;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry66;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition100 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting67 = {
  [k: string]: unknown;
} & {
  if?: Condition101;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry67;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition101 = string | [string, ...string[]];
/**
 * Load environment variables from the specified `.env` file.
 */
export type LoadVariables1 = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition102 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition103 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting68 = {
  [k: string]: unknown;
} & {
  if?: Condition104;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry68;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition104 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting69 = {
  [k: string]: unknown;
} & {
  if?: Condition105;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry69;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition105 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting70 = {
  [k: string]: unknown;
} & {
  if?: Condition106;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry70;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition106 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting71 = {
  [k: string]: unknown;
} & {
  if?: Condition107;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry71;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition107 = string | [string, ...string[]];
/**
 * Display text, selector, or regex pattern (enclosed in forward slashes) of the element.
 */
export type ElementSimple = string;
export type ElementDetailed = {
  [k: string]: unknown;
} & {
  /**
   * Display text or regex pattern (enclosed in forward slashes) of the element. If combined with `selector`, the element must match both the text and the selector. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText19;
  /**
   * Selector of the element. If combined with `elementText`, the element must match both the text and the selector.
   */
  selector?: string;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage19;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage19 = ImagePath19 | ImageDetailed19;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath19 = string;
export type ImageDetailed19 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Display text, selector, or regex pattern (enclosed in forward slashes) of the element.
 */
export type ElementSimple1 = string;
export type ElementDetailed1 = {
  [k: string]: unknown;
} & {
  /**
   * Display text or regex pattern (enclosed in forward slashes) of the element. If combined with `selector`, the element must match both the text and the selector. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText20;
  /**
   * Selector of the element. If combined with `elementText`, the element must match both the text and the selector.
   */
  selector?: string;
  /**
   * ID attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to find. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage20;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
};
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage20 = ImagePath20 | ImageDetailed20;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath20 = string;
export type ImageDetailed20 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine6 = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector20 = ByIndex28 | ByName28 | ByCriteria28;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex28 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName28 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector21 = ByIndex29 | ByName29 | ByCriteria29;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex29 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName29 = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition108 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition109 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting72 = {
  [k: string]: unknown;
} & {
  if?: Condition110;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry72;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition110 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting73 = {
  [k: string]: unknown;
} & {
  if?: Condition111;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry73;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition111 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting74 = {
  [k: string]: unknown;
} & {
  if?: Condition112;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry74;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition112 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting75 = {
  [k: string]: unknown;
} & {
  if?: Condition113;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry75;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition113 = string | [string, ...string[]];
/**
 * Load a specific cookie from a file or environment variable into the browser.
 */
export type LoadCookie1 = CookieNameOrFilePath | LoadCookieDetailed;
/**
 * A cookie file path ending in `.txt`, or a cookie name. `session.txt` loads the cookie named `session` from `session.txt` in `outputDir`. Any other value loads the cookie from the environment variable of the same name.
 */
export type CookieNameOrFilePath = string;
export type LoadCookieDetailed = {
  [k: string]: unknown;
} & {
  name: CookieName2;
  variable?: EnvironmentVariableName1;
  path?: CookieFilePath1;
  directory?: DirectoryPath1;
  domain?: CookieDomain1;
};
/**
 * Name of the specific cookie to load.
 */
export type CookieName2 = string;
/**
 * Environment variable name containing the cookie as JSON string.
 */
export type EnvironmentVariableName1 = string;
/**
 * File path to the cookie file, in Netscape cookie format. A relative path resolves against `directory`, or against `outputDir` when `directory` is omitted.
 */
export type CookieFilePath1 = string;
/**
 * Directory containing the cookie file. A relative directory resolves against the spec file. Omit it to load from `outputDir`.
 */
export type DirectoryPath1 = string;
/**
 * Specific domain to filter the cookie by when loading from multi-cookie file (optional).
 */
export type CookieDomain1 = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition114 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition115 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting76 = {
  [k: string]: unknown;
} & {
  if?: Condition116;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry76;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition116 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting77 = {
  [k: string]: unknown;
} & {
  if?: Condition117;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry77;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition117 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting78 = {
  [k: string]: unknown;
} & {
  if?: Condition118;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry78;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition118 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting79 = {
  [k: string]: unknown;
} & {
  if?: Condition119;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry79;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition119 = string | [string, ...string[]];
/**
 * Answer matching browser requests with a fixed response, a sequence of responses, or the responses recorded in a HAR file, from this step until the test ends. A later `mockRequest` for the same `url` and `method` replaces the earlier one. Runs only in Chrome. In other browsers, the step is skipped.
 */
export type MockRequest1 = {
  [k: string]: unknown;
} & {
  /**
   * Glob for the request URLs to answer. `*` matches any characters. A pattern that starts with `http` matches the whole URL, such as `https://api.example.com/user`. Any other pattern matches the URL's path, such as `** /api/invoices*`. Required unless `harPath` is set. With `harPath`, keeps only the HAR entries whose URL matches.
   */
  url?: string;
  /**
   * HTTP method to answer. Omit to answer every method. With `harPath`, keeps only the HAR entries with this method.
   */
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
  /**
   * The response to send. Omit to send an empty `200` response. Set one of `response`, `responses`, or `harPath`.
   */
  response?: {
    /**
     * HTTP status code of the response. Omit to send `200`.
     */
    statusCode?: number;
    /**
     * Response headers, as header names and string values.
     */
    headers?: {
      [k: string]: string;
    };
    /**
     * Response body. A string is sent as is. An object or array is sent as JSON. Set `body` or `bodyPath`, not both.
     */
    body?:
      | string
      | {
          [k: string]: unknown;
        }
      | unknown[];
    /**
     * File to send as the response body, relative to the spec file. Set `body` or `bodyPath`, not both.
     */
    bodyPath?: string;
  };
  /**
   * Responses to send in order. The first matching request gets the first entry, the next request gets the next entry, and the last entry answers every later request. Set one of `response`, `responses`, or `harPath`.
   *
   * @minItems 1
   *
   * Items: A response to send.
   */
  responses?: [
    {
      /**
       * HTTP status code of the response. Omit to send `200`.
       */
      statusCode?: number;
      /**
       * Response headers, as header names and string values.
       */
      headers?: {
        [k: string]: string;
      };
      /**
       * Response body. A string is sent as is. An object or array is sent as JSON. Set `body` or `bodyPath`, not both.
       */
      body?:
        | string
        | {
            [k: string]: unknown;
          }
        | unknown[];
      /**
       * File to send as the response body, relative to the spec file. Set `body` or `bodyPath`, not both.
       */
      bodyPath?: string;
    },
    ...{
      /**
       * HTTP status code of the response. Omit to send `200`.
       */
      statusCode?: number;
      /**
       * Response headers, as header names and string values.
       */
      headers?: {
        [k: string]: string;
      };
      /**
       * Response body. A string is sent as is. An object or array is sent as JSON. Set `body` or `bodyPath`, not both.
       */
      body?:
        | string
        | {
            [k: string]: unknown;
          }
        | unknown[];
      /**
       * File to send as the response body, relative to the spec file. Set `body` or `bodyPath`, not both.
       */
      bodyPath?: string;
    }[],
  ];
  /**
   * HAR 1.2 file whose recorded responses answer matching requests, relative to the spec file. Each recorded URL and method is matched exactly, query string included. Repeated requests are answered in recorded order. Requests that aren't in the file reach the network. Set one of `response`, `responses`, or `harPath`.
   */
  harPath?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition120 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition121 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting80 = {
  [k: string]: unknown;
} & {
  if?: Condition122;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry80;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition122 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting81 = {
  [k: string]: unknown;
} & {
  if?: Condition123;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry81;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition123 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting82 = {
  [k: string]: unknown;
} & {
  if?: Condition124;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry82;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition124 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting83 = {
  [k: string]: unknown;
} & {
  if?: Condition125;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry83;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition125 = string | [string, ...string[]];
/**
 * Swipe (or scroll) a surface in a direction or between two points. The direction is the virtual finger's motion: swiping up moves content up, revealing content further down the page. Works on app and browser surfaces.
 */
export type Swipe1 = SwipeSimple | SwipeDirectional | SwipePointToPoint;
/**
 * Direction the virtual finger moves. `up` reveals content below; `left` reveals content to the right (for example, the next carousel card).
 */
export type SwipeSimple = "up" | "down" | "left" | "right";
/**
 * Direction the virtual finger moves. `up` reveals content below; `left` reveals content to the right (for example, the next carousel card).
 */
export type SwipeSimple1 = "up" | "down" | "left" | "right";
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine7 = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector22 = ByIndex30 | ByName30 | ByCriteria30;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex30 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName30 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector23 = ByIndex31 | ByName31 | ByCriteria31;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex31 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName31 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector8 = ByIndex32 | ByName32 | ByCriteria32;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex32 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName32 = string;
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine8 = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector24 = ByIndex33 | ByName33 | ByCriteria33;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex33 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName33 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector25 = ByIndex34 | ByName34 | ByCriteria34;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex34 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName34 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector9 = ByIndex35 | ByName35 | ByCriteria35;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex35 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName35 = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition126 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition127 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting84 = {
  [k: string]: unknown;
} & {
  if?: Condition128;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry84;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition128 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting85 = {
  [k: string]: unknown;
} & {
  if?: Condition129;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry85;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition129 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting86 = {
  [k: string]: unknown;
} & {
  if?: Condition130;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry86;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition130 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting87 = {
  [k: string]: unknown;
} & {
  if?: Condition131;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry87;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition131 = string | [string, ...string[]];
/**
 * Pause before the next action, in milliseconds. `true` pauses for 5000 milliseconds, and `false` skips the step.
 */
export type Wait1 = WaitSimple | WaitEnvironmentVariable;
export type WaitSimple = number | boolean;
export type WaitEnvironmentVariable = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition132 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition133 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting88 = {
  [k: string]: unknown;
} & {
  if?: Condition134;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry88;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition134 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting89 = {
  [k: string]: unknown;
} & {
  if?: Condition135;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry89;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition135 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting90 = {
  [k: string]: unknown;
} & {
  if?: Condition136;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry90;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition136 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting91 = {
  [k: string]: unknown;
} & {
  if?: Condition137;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry91;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition137 = string | [string, ...string[]];
/**
 * Adds, updates, or clears annotations that stay on screen until something clears them. Unlike a screenshot's own `annotations` — which live only for that capture — these are drawn into the page, so they appear in recordings and in any screenshot taken while they're up. Annotations added here persist across steps and across navigation until an `annotate` step clears them, their `duration` elapses, or the context ends.
 */
export type Annotate1 = AnnotateFields & AtLeastOneOfAddUpdateOrClear;
/**
 * A visual annotation drawn onto a screenshot or recording. Each annotation names exactly one type (`outline`, `arrow`, `badge`, `callout`, `blur`, or `text`), and the type's value is the target it points at: an element (a selector/display-text string or a detailed find object) or a fixed `position` in the capture. `id`, `track`, `transition`, and `duration` describe behavior over time — they apply to recordings and are inert in still screenshots, so the same annotation means the same thing in both.
 */
export type Annotation1 = AnnotationFields1 & ExactlyOneAnnotationType1;
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple6 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed7 = ElementFindingFields7 & AtLeastOneElementFindingField7;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage21 = ImagePath21 | ImageDetailed21;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath21 = string;
export type ImageDetailed21 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField7 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion7 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple7 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed8 = ElementFindingFields8 & AtLeastOneElementFindingField8;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage22 = ImagePath22 | ImageDetailed22;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath22 = string;
export type ImageDetailed22 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField8 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion8 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple8 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed9 = ElementFindingFields9 & AtLeastOneElementFindingField9;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage23 = ImagePath23 | ImageDetailed23;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath23 = string;
export type ImageDetailed23 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField9 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion9 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple9 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed10 = ElementFindingFields10 & AtLeastOneElementFindingField10;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage24 = ImagePath24 | ImageDetailed24;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath24 = string;
export type ImageDetailed24 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField10 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion10 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple10 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed11 = ElementFindingFields11 & AtLeastOneElementFindingField11;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage25 = ImagePath25 | ImageDetailed25;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath25 = string;
export type ImageDetailed25 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField11 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion11 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple11 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed12 = ElementFindingFields12 & AtLeastOneElementFindingField12;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage26 = ImagePath26 | ImageDetailed26;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath26 = string;
export type ImageDetailed26 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField12 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion12 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion13 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type ExactlyOneAnnotationType1 = {
  [k: string]: unknown;
};
/**
 * An annotation that names the `id` of the annotation to replace.
 */
export type IdentifiedAnnotation = Annotation2 & IdIsRequiredForUpdates;
/**
 * A visual annotation drawn onto a screenshot or recording. Each annotation names exactly one type (`outline`, `arrow`, `badge`, `callout`, `blur`, or `text`), and the type's value is the target it points at: an element (a selector/display-text string or a detailed find object) or a fixed `position` in the capture. `id`, `track`, `transition`, and `duration` describe behavior over time — they apply to recordings and are inert in still screenshots, so the same annotation means the same thing in both.
 */
export type Annotation2 = AnnotationFields2 & ExactlyOneAnnotationType2;
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple12 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed13 = ElementFindingFields13 & AtLeastOneElementFindingField13;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage27 = ImagePath27 | ImageDetailed27;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath27 = string;
export type ImageDetailed27 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField13 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion14 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple13 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed14 = ElementFindingFields14 & AtLeastOneElementFindingField14;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage28 = ImagePath28 | ImageDetailed28;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath28 = string;
export type ImageDetailed28 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField14 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion15 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple14 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed15 = ElementFindingFields15 & AtLeastOneElementFindingField15;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage29 = ImagePath29 | ImageDetailed29;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath29 = string;
export type ImageDetailed29 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField15 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion16 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple15 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed16 = ElementFindingFields16 & AtLeastOneElementFindingField16;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage30 = ImagePath30 | ImageDetailed30;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath30 = string;
export type ImageDetailed30 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField16 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion17 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple16 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed17 = ElementFindingFields17 & AtLeastOneElementFindingField17;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage31 = ImagePath31 | ImageDetailed31;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath31 = string;
export type ImageDetailed31 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField17 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion18 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * Display text or selector of the element to annotate.
 */
export type TargetByElementSimple17 = string;
/**
 * Element to annotate. Mirrors the element-finding fields used elsewhere. On app surfaces only the natively-mappable fields are supported (`elementText`, `elementId`, `elementTestId`, `elementAria`); `selector`, `elementClass`, and `elementAttribute` have no native equivalent.
 */
export type TargetByElementDetailed18 = ElementFindingFields18 & AtLeastOneElementFindingField18;
/**
 * A picture of the element to find. Doc Detective looks for it on screen, matching both its shape and its color. Works on browser surfaces on desktop. If combined with other element finding fields, the match must lie inside an element that meets them.
 */
export type ElementImage32 = ImagePath32 | ImageDetailed32;
/**
 * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
 */
export type ImagePath32 = string;
export type ImageDetailed32 = {
  [k: string]: unknown;
} & {
  /**
   * Path to a PNG, JPEG, or SVG file. A relative path resolves against the spec file, unless `relativePathBase` is `cwd`.
   */
  path?: string;
  /**
   * The image's bytes as base64, with or without a `data:image/png;base64,` prefix. Failure messages call it the `base64` image rather than printing the value.
   */
  base64?: string;
  /**
   * The lowest score that counts as a match. A location's score is the lower of its shape score and its color score, and 1 is a perfect match. Defaults to 0.9.
   */
  threshold?: number;
  /**
   * The icon's color on the page, as a six-digit hex value. Use this for a file drawn in `currentColor`, which renders black, or to find a one-color icon in another color. Works only with a transparent file in one color.
   */
  color?: string;
};
export type AtLeastOneElementFindingField18 = {
  [k: string]: unknown;
};
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion19 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/**
 * A named spot, relative to the target element when the annotation has one, or to the capture when it doesn't.
 */
export type NamedRegion20 =
  "top" | "bottom" | "left" | "right" | "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type ExactlyOneAnnotationType2 = {
  [k: string]: unknown;
};
/**
 * If `true`, clears every annotation currently on screen. If `false`, clears nothing.
 */
export type ClearAll = boolean;
/**
 * Ids of the annotations to clear. Ids that aren't on screen are ignored.
 */
export type ClearById = string[];
export type AtLeastOneOfAddUpdateOrClear = {
  [k: string]: unknown;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition138 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition139 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting92 = {
  [k: string]: unknown;
} & {
  if?: Condition140;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry92;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition140 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting93 = {
  [k: string]: unknown;
} & {
  if?: Condition141;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry93;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition141 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting94 = {
  [k: string]: unknown;
} & {
  if?: Condition142;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry94;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition142 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting95 = {
  [k: string]: unknown;
} & {
  if?: Condition143;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry95;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition143 = string | [string, ...string[]];
/**
 * Set the files of a file input, without opening the file dialog. The files replace any the input already holds.
 */
export type UploadFilesDetailed = {
  [k: string]: unknown;
} & {
  /**
   * File or files to set. A relative path resolves against the spec file, unless `relativePathBase` says otherwise. Use a list only for an input that accepts several files.
   */
  path: OneFile | SeveralFiles;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
  /**
   * The browser window or tab this step acts on. Omit to act on the active surface. Specifying a surface switches the active surface for the steps that follow. `upload` works only in a browser.
   */
  surface?: SurfaceByBrowserEngine9 | BrowserSurface13 | AppSurface10;
  /**
   * Display text of the file input's label. If combined with other element finding fields, the element must match all specified criteria. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText33;
  /**
   * Selector of the file input or its label. If combined with other element finding fields, the element must match all specified criteria.
   */
  selector?: string;
  /**
   * ID attribute of the file input or its label. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the file input or its label. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  frame?: Frame4;
};
export type OneFile = string;
/**
 * @minItems 1
 */
export type SeveralFiles = [string, ...string[]];
/**
 * Browser engine keyword. Targets that browser. Steps that can only ever act on a browser (not a background process) restrict the bare-string form to this enum, so a process name here is rejected at validation time instead of failing at runtime.
 */
export type SurfaceByBrowserEngine9 = "chrome" | "firefox" | "safari" | "webkit";
/**
 * Which window to act on. Omit to use the active window.
 */
export type WindowTabSelector26 = ByIndex36 | ByName36 | ByCriteria36;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex36 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName36 = string;
/**
 * Which tab to act on. Omit to use the active tab. Without `window`, the selector searches every tab in creation order — including tabs the page opened itself.
 */
export type WindowTabSelector27 = ByIndex37 | ByName37 | ByCriteria37;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest.
 */
export type ByIndex37 = number;
/**
 * Name assigned when the window/tab was opened (goTo `newTab`/`newWindow`). The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName37 = string;
/**
 * Which app window to act on. Omit to use the active window. Apps have windows, no tabs.
 */
export type AppWindowSelector10 = ByIndex38 | ByName38 | ByCriteria38;
/**
 * Index in creation order. Negative counts from the end; `-1` is the newest (e.g. a dialog the app just opened).
 */
export type ByIndex38 = number;
/**
 * Assigned window name. The integer branch is listed first because Ajv validates with coerceTypes — string-first would coerce integer indexes into name strings.
 */
export type ByName38 = string;
/**
 * Selector of the iframe that holds the element. Use a list for nested iframes, from the outer one to the inner one. The first match is used at each level. Applies to this step only. Works only in a browser.
 */
export type Frame4 = OneFrame4 | NestedFrames4;
export type OneFrame4 = string;
/**
 * @minItems 1
 */
export type NestedFrames4 = [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition144 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition145 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting96 = {
  [k: string]: unknown;
} & {
  if?: Condition146;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry96;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition146 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting97 = {
  [k: string]: unknown;
} & {
  if?: Condition147;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry97;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition147 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting98 = {
  [k: string]: unknown;
} & {
  if?: Condition148;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry98;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition148 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting99 = {
  [k: string]: unknown;
} & {
  if?: Condition149;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry99;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition149 = string | [string, ...string[]];
/**
 * Save the open site's cookies and `localStorage` to a JSON file in Playwright's `storageState` format, so later tests can sign in with `loadState`.
 */
export type SaveState1 = StateFilePath | SaveStateDetailed;
/**
 * Path of the state file, ending in `.json`. A relative path resolves against `outputDir`.
 */
export type StateFilePath = string;
/**
 * Path of the state file, ending in `.json`. A relative path resolves against `directory`, or against `outputDir` when `directory` is omitted.
 */
export type StateFilePath1 = string;
/**
 * Directory to save the state file in. A relative directory resolves against the spec file. Omit it to save under `outputDir`.
 */
export type DirectoryPath2 = string;
/**
 * Whether to replace an existing state file.
 */
export type OverwriteExistingFile1 = boolean;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition150 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition151 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting100 = {
  [k: string]: unknown;
} & {
  if?: Condition152;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry100;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition152 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting101 = {
  [k: string]: unknown;
} & {
  if?: Condition153;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry101;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition153 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting102 = {
  [k: string]: unknown;
} & {
  if?: Condition154;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry102;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition154 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting103 = {
  [k: string]: unknown;
} & {
  if?: Condition155;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry103;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition155 = string | [string, ...string[]];
/**
 * Put the steps of a test from another spec file here, as if they were typed in this place. Only the test's `steps` come along. In the included steps, `$$with.<key>` takes its value from `with`.
 */
export type IncludeSteps1 = SpecFilePath | IncludeStepsDetailed;
/**
 * Path of a spec file ending in `.json`, `.yaml`, or `.yml`. A relative path resolves against the file that names it, or the working directory with `relativePathBase: "cwd"`. The file must hold one test, or use the object form to name one.
 */
export type SpecFilePath = string;
/**
 * Path of a spec file ending in `.json`, `.yaml`, or `.yml`. A relative path resolves against the file that names it, or the working directory with `relativePathBase: "cwd"`.
 */
export type SpecFilePath1 = string;
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition156 = string | [string, ...string[]];
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition157 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting104 = {
  [k: string]: unknown;
} & {
  if?: Condition158;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry104;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition158 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting105 = {
  [k: string]: unknown;
} & {
  if?: Condition159;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry105;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition159 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting106 = {
  [k: string]: unknown;
} & {
  if?: Condition160;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry106;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition160 = string | [string, ...string[]];
/**
 * A single routing entry on a step handler (`onPass`, `onFail`, `onWarning`, `onSkip`): an optional condition (`if`) plus exactly one of `continue`, `stop` (`test`), `retry`, or `goToStep`.
 */
export type StepRouting107 = {
  [k: string]: unknown;
} & {
  if?: Condition161;
  /**
   * Continue execution with the next step. Use to explicitly suppress a default handler behavior.
   */
  continue?: true;
  /**
   * Stop the test's remaining steps in this context.
   */
  stop?: "test";
  retry?: Retry107;
  /**
   * Identifier of the step to jump to, within the same test.
   */
  goToStep?: string;
};
/**
 * A condition expression, or an array of expressions combined with logical AND.
 */
export type Condition161 = string | [string, ...string[]];
/**
 * Load the cookies and `localStorage` saved by `saveState`, or by Playwright's `storageState`, into the open site. Open the site with `goTo` first.
 */
export type LoadState1 = StateFilePath2 | LoadStateDetailed;
/**
 * Path of the state file, ending in `.json`. A relative path resolves against `outputDir`.
 */
export type StateFilePath2 = string;
/**
 * Path of the state file, ending in `.json`. A relative path resolves against `directory`, or against `outputDir` when `directory` is omitted.
 */
export type StateFilePath3 = string;
/**
 * Directory to load the state file from. A relative directory resolves against the spec file. Omit it to load from `outputDir`.
 */
export type DirectoryPath3 = string;

export interface Common {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep;
  if?: Condition;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition1 | Assertion[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting1[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting2[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting3[];
  location?: SourceLocation;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry1 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry2 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry3 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface CheckFile {
  checkFile: CheckFile1;
  [k: string]: unknown;
}
export interface Common1 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep1;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep1;
  if?: Condition6;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition7 | Assertion1[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting4[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting5[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting6[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting7[];
  location?: SourceLocation1;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep1 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep1`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep1 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep1`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion1 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry4 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry5 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry6 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry7 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation1 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface CheckLink {
  checkLink: CheckLink1;
  [k: string]: unknown;
}
/**
 * Check if an HTTP or HTTPS URL returns an acceptable status code from a GET request.
 */
export interface CheckLinkDetailed {
  url: TargetURL;
  /**
   * Protocol and domain to join to a `url` that starts with `/`. Overrides `origin` in the config.
   */
  origin?: string;
  /**
   * Query parameters to append to the resolved URL. Merged on top of `originParams` from config; step keys win on collision. If `url` already contains a colliding query key, the value here replaces it. Values support environment variable substitution via `$VAR` syntax. WARNING: values are embedded in the request URL and appear in test results, logs, and reports.
   */
  params?: {
    [k: string]: string;
  };
  /**
   * Accepted status codes. If the specified URL returns a code other than what is specified here, the action fails. A single integer is treated as a one-item list.
   */
  statusCodes?: number | number[];
  /**
   * Time each request attempt may take, in milliseconds. If no response arrives in time, the step fails.
   */
  timeout?: number;
  headers?: RequestHeaders;
}
export interface RequestHeadersObject {
  [k: string]: string;
}
export interface Common2 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep2;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep2;
  if?: Condition12;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition13 | Assertion2[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting8[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting9[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting10[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting11[];
  location?: SourceLocation2;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep2 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep2`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep2 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep2`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion2 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry8 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry9 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry10 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry11 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation2 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface Click {
  click: Click1;
  [k: string]: unknown;
}
export interface BrowserSurface {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector;
  tab?: WindowTabSelector1;
}
export interface ByCriteria {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria1 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector;
}
export interface ByCriteria2 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface SemanticMatchElementText {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface Common3 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep3;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep3;
  if?: Condition18;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition19 | Assertion3[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting12[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting13[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting14[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting15[];
  location?: SourceLocation3;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep3 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep3`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep3 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep3`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion3 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry12 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry13 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry14 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry15 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation3 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface Find {
  find: Find1;
  [k: string]: unknown;
}
export interface BrowserSurface1 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector2;
  tab?: WindowTabSelector3;
}
export interface ByCriteria3 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria4 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface1 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector1;
}
export interface ByCriteria5 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface SemanticMatchElementText1 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface FindElementAndClick {
  /**
   * Kind of click to perform.
   */
  button?: "left" | "right" | "middle";
  /**
   * How long to hold the press, in milliseconds. A long-press (touch-and-hold) on mobile app surfaces; press-and-hold of the button on desktop apps and browsers. Omit for a normal click.
   */
  duration?: number;
}
export interface ProcessSurface {
  /**
   * Name of a background process started by a runShell/runCode `background` step.
   */
  process: string;
}
export interface BrowserSurface2 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector4;
  tab?: WindowTabSelector5;
}
export interface ByCriteria6 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria7 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface2 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector2;
}
export interface ByCriteria8 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface ProcessReadiness {
  /**
   * Wait until combined stdout+stderr matches. Substring, or /regex/.
   */
  stdio?: string;
  /**
   * Wait at least this many milliseconds.
   */
  delayMs?: number;
}
export interface BrowserReadiness {
  /**
   * Wait for network activity to be idle (no new requests) for this duration in milliseconds.
   */
  networkIdleTime?: number;
  /**
   * Wait for DOM mutations to stop for this duration in milliseconds.
   */
  domIdleTime?: number;
  find?: ElementCriteria;
}
export interface SemanticMatchElementText2 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface AppReadiness {
  /**
   * Wait at least this many milliseconds.
   */
  delayMs?: number;
  find?: ElementCriteria1;
}
export interface SemanticMatchElementText3 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface SemanticMatchElementText4 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface WaitUntilRequiresASurface {
  [k: string]: unknown;
}
export interface AProcessSurfaceForbidsElementTargeting {
  [k: string]: unknown;
}
export interface AProcessSurfaceTakesProcessReadiness {
  [k: string]: unknown;
}
export interface ABrowserSurfaceTakesBrowserReadiness {
  [k: string]: unknown;
}
export interface AnAppSurfaceTakesAppReadiness {
  [k: string]: unknown;
}
export interface ABrowserEngineStringSurfaceTakesBrowserReadiness {
  [k: string]: unknown;
}
export interface Common4 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep4;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep4;
  if?: Condition24;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition25 | Assertion4[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting16[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting17[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting18[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting19[];
  location?: SourceLocation4;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep4 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep4`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep4 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep4`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion4 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry16 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry17 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry18 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry19 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation4 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface GoTo {
  goTo: GoTo1;
  [k: string]: unknown;
}
export interface BrowserSurface3 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector6;
  tab?: WindowTabSelector7;
}
export interface ByCriteria9 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria10 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface SemanticMatchElementText5 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface NewTabAndNewWindowAreMutuallyExclusive {
  [k: string]: unknown;
}
export interface NewTabConflictsWithASurfaceTabSelector {
  [k: string]: unknown;
}
export interface NewWindowConflictsWithASurfaceWindowOrTabSelector {
  [k: string]: unknown;
}
export interface Common5 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep5;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep5;
  if?: Condition30;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition31 | Assertion5[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting20[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting21[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting22[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting23[];
  location?: SourceLocation5;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep5 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep5`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep5 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep5`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion5 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry20 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry21 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry22 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry23 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation5 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface HttpRequest {
  httpRequest: HttpRequest1;
  [k: string]: unknown;
}
/**
 * Operation ID from the OpenAPI schema. Only valid if the OpenAPI description path is specified elsewhere and the operation ID is unique among all specified OpenAPI descriptions.
 */
export interface OperationID {
  [k: string]: unknown;
}
/**
 * OpenAPI definition object loaded from the `descriptionPath`. This is a resolved version of the OpenAPI description and should not be user-defined.
 */
export interface OpenAPIDefinition {
  [k: string]: unknown;
}
export interface RequestHeadersObject1 {
  [k: string]: string;
}
export interface OpenAPIDefinitionHttpRequest {
  [k: string]: unknown;
}
export interface Request {
  headers?: RequestHeaders1;
  parameters?: RequestParameters;
  /**
   * The body of the HTTP request.
   */
  body?: RequestBodyObject | RequestBodyArray | RequestBodyString;
}
export interface RequestHeadersObject2 {
  [k: string]: string;
}
/**
 * URL parameters to include in the HTTP request, in key/value format.
 */
export interface RequestParameters {
  [k: string]: unknown;
}
/**
 * JSON object to include as the body of the HTTP request.
 */
export interface RequestBodyObject {
  [k: string]: unknown;
}
export interface Response {
  headers?: ResponseHeaders;
  /**
   * JSON object expected in the response. If one or more key/value pairs aren't present in the response, the step fails. Omit it to skip the body check.
   */
  body?: ResponseBodyObject | ResponseBodyArray | ResponseBodyString;
  /**
   * Array of field paths that must exist in the response body. Uses dot notation for nested fields (e.g., 'user.name') and bracket notation for array indices (e.g., 'items[0].id'). Fields must be present but may have any value including null.
   */
  required?: string[];
  /**
   * What the response must mean, judged by a decision model. A string is a statement the whole response body must entail. An object maps field paths, in the dot and bracket notation of `required`, to the statement each field's value must entail. A string value is judged as is, and any other value as its JSON. The check fails when a field is missing or a value doesn't say its statement, and returns a warning when the model can't tell. Configure the model with `integrations.inference`.
   */
  semanticMatch?: string | SemanticMatchByField;
  schema?: ResponseSchema;
}
/**
 * Headers expected in the response, in key/value format. If one or more `response.headers` entries aren't present in the response, the step fails.
 */
export interface ResponseHeaders {
  [k: string]: unknown;
}
/**
 * JSON key/value pairs expected in the response.
 */
export interface ResponseBodyObject {
  [k: string]: unknown;
}
export interface SemanticMatchByField {
  [k: string]: string;
}
/**
 * JSON Schema the response body must match. Checks types, formats (such as `uuid`, `email`, or `date-time`), patterns, and any other JSON Schema keyword, including exact values with `const` or `enum`. If set, it's used instead of the OpenAPI response schema. If omitted, the response is checked against the OpenAPI operation's response schema when `openApi.validateAgainstSchema` is `response` or `both` and the operation defines one, and isn't schema-checked otherwise.
 */
export interface ResponseSchema {
  [k: string]: unknown;
}
export interface Common6 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep6;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep6;
  if?: Condition36;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition37 | Assertion6[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting24[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting25[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting26[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting27[];
  location?: SourceLocation6;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep6 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep6`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep6 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep6`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion6 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry24 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry25 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry26 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry27 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation6 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface RunShell {
  runShell: RunShell1;
  [k: string]: unknown;
}
export interface RunShellCommandDetailed {
  /**
   * Command to perform in the selected shell (see `shell`; defaults to `bash` on every platform).
   */
  command: string;
  /**
   * Shell to run the command in. If unset, uses the config-level `shell` setting, which defaults to `bash`. `cmd` and `powershell` are only supported on Windows. On Windows, `bash` resolves to Git Bash, which Doc Detective installs automatically if it isn't present.
   */
  shell?: "bash" | "cmd" | "powershell";
  /**
   * Arguments for the command.
   */
  args?: string[];
  /**
   * Folder to run the command in. Omit to run in the folder you ran Doc Detective from. A relative path resolves against the spec file, so `.` is the spec's folder. When `relativePathBase` is `cwd`, it resolves against the current directory instead.
   */
  workingDirectory?: string;
  /**
   * Expected exit codes of the command. If the command's actual exit code isn't in this list, the step fails.
   */
  exitCodes?: number[];
  /**
   * Content expected in the command's stdout or stderr. If the expected content can't be found in the command's stdout or stderr, the step fails. A string matches as a substring, or as a regular expression when it starts and ends with a forward slash, like in `/^hello-world.* /`. An object with `semanticMatch` checks that stdout or stderr means what the statement says, judged by a decision model.
   */
  stdio?: string | SemanticMatch;
  /**
   * File path to save the command's output, relative to `directory`.
   */
  path?: string;
  /**
   * Folder that `path` is relative to. Doc Detective creates it if it doesn't exist. Omit to resolve `path` against the spec file, or against the current directory when `relativePathBase` is `cwd`.
   */
  directory?: string;
  /**
   * Allowed variation as a fraction (0 to 1) of text different between the current output and previously saved output. For example, 0.1 means 10%. If the difference between the current output and the previous output is greater than `maxVariation`, the step returns a warning. If output doesn't exist at `path`, this value is ignored.
   */
  maxVariation?: number;
  /**
   * If `true`, overwrites the existing output at `path` if it exists.
   * If `aboveVariation`, overwrites the existing output at `path` if the difference between the new output and the existing output is greater than `maxVariation`.
   */
  overwrite?: "true" | "false" | "aboveVariation";
  /**
   * Max time in milliseconds the command is allowed to run. If the command runs longer than this, Doc Detective stops it and the step fails. On Windows, a process that outlives the command's shell, such as one started with `&`, keeps running. When `background` is set, this is instead the max time to wait for `background.waitUntil` to be satisfied before the step fails.
   */
  timeout?: number;
  /**
   * Start the command as a long-running background process and return as soon as it is ready, instead of waiting for it to exit. When set, `exitCodes`, `stdio`, and output saving (`path`, `directory`, `maxVariation`, `overwrite`) are ignored, and `timeout` is the max time to wait for `waitUntil`. The process is owned by the run and is stopped by a `closeSurface` step or automatically when the run finishes.
   */
  background?: {
    /**
     * Unique identifier for this background process within the run. Reference it from a `closeSurface` step to stop it.
     */
    name: string;
    /**
     * Conditions that must all be met before the process is considered ready and the step proceeds. Omit to consider the process ready as soon as it is spawned. Specify any combination; every condition given must pass before `timeout` elapses. Note: a process that forks a daemon and then exits (common for some Docker images and databases) is treated as having exited before becoming ready and the step fails — use `port`, `httpGet`, or `delayMs` for those rather than a condition that depends on the foreground process staying alive.
     */
    waitUntil?: {
      /**
       * Wait until this TCP port accepts connections on localhost.
       */
      port?: number;
      /**
       * Wait until the process's output contains this content. Searches both stdout and stderr. Supports strings and regular expressions. To use a regular expression, the string must start and end with a forward slash, like in `/ready on \d+/`.
       */
      stdio?: string;
      /**
       * Wait until an HTTP GET request to this URL returns a 2xx status.
       */
      httpGet?: string;
      /**
       * Wait at least this many milliseconds.
       */
      delayMs?: number;
    };
    /**
     * Run the process in a pseudo-terminal (PTY) instead of a pipe, so full-screen/interactive TUIs (those that check `isTTY`) render and accept keystrokes. `true` or `{}` uses a terminal 120 columns wide by 30 rows tall. An object with `cols` and `rows` sets the size, for TUIs whose layout depends on the width. Requires the PTY backend `@homebridge/node-pty-prebuilt-multiarch` to be installed (`npm install @homebridge/node-pty-prebuilt-multiarch`); it is not bundled, and if it is unavailable the step is skipped. `stdout` and `stderr` are merged into one stream in PTY mode. PTY output includes raw ANSI escape sequences (colors, cursor movement); `waitUntil.stdio` patterns should target text that renders without interleaved control codes, or use a regex that tolerates them.
     */
    tty?:
      | boolean
      | {
          /**
           * Terminal width in columns (what the process reads as `process.stdout.columns`).
           */
          cols?: number;
          /**
           * Terminal height in rows (what the process reads as `process.stdout.rows`).
           */
          rows?: number;
        };
  };
  /**
   * Run the command in a live shell: a process surface started without `tty` by `startSurface` or a `background` step, whose command is `bash`, `sh`, `zsh`, `dash`, `ksh`, `powershell`, `pwsh`, or `cmd`. The shell keeps its folder, variables, and functions between steps, and each command still gets its own exit code, stdout, and stderr. With `surface`, Doc Detective doesn't replace `$NAME` in `command` or `args`, so the shell expands its own variables. In `cmd`, the command runs as a batch file, so write `%%` for a literal `%`. Can't be combined with `shell` or `background`.
   */
  surface?: SurfaceByName1 | ProcessSurface1;
}
export interface SemanticMatch {
  /**
   * A statement stdout or stderr must entail. A decision model judges it: the check passes when the output says this, fails when the output says the opposite or doesn't say it, and returns a warning when the model can't tell. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface ProcessSurface1 {
  /**
   * Name of a background process started by a runShell/runCode `background` step.
   */
  process: string;
}
export interface Common7 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep7;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep7;
  if?: Condition42;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition43 | Assertion7[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting28[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting29[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting30[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting31[];
  location?: SourceLocation7;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep7 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep7`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep7 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep7`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion7 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry28 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry29 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry30 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry31 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation7 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface RunCode {
  runCode: RunCode1;
  [k: string]: unknown;
}
export interface RunCodeDetailed {
  /**
   * Language of the code to run: a built-in language or a key in the config's `codeLanguages`. `py`, `js`, `ts`, `cs`, `rb`, `rs`, `pwsh`, `kt`, and `c++` are short names.
   */
  language: (
    | (
        | "bash"
        | "c"
        | "c++"
        | "cpp"
        | "cs"
        | "csharp"
        | "go"
        | "java"
        | "javascript"
        | "js"
        | "kotlin"
        | "kt"
        | "php"
        | "powershell"
        | "pwsh"
        | "py"
        | "python"
        | "rb"
        | "rs"
        | "ruby"
        | "rust"
        | "ts"
        | "typescript"
      )
    | string
  ) &
    string;
  /**
   * Code to run.
   */
  code: string;
  /**
   * Arguments for the command.
   */
  args?: string[];
  /**
   * Folder to run the code in. Omit to run in the folder you ran Doc Detective from. A relative path resolves against the spec file, so `.` is the spec's folder. When `relativePathBase` is `cwd`, it resolves against the current directory instead.
   */
  workingDirectory?: string;
  /**
   * Expected exit codes of the command. If the command's actual exit code isn't in this list, the step fails.
   */
  exitCodes?: number[];
  /**
   * Content expected in the command's output. If the expected content can't be found in the command's output (either stdout or stderr), the step fails. Supports strings and regular expressions. To use a regular expression, the string must start and end with a forward slash, like in `/^hello-world.* /`.
   */
  stdio?: string;
  /**
   * File path to save the command's output, relative to `directory`.
   */
  path?: string;
  /**
   * Folder that `path` is relative to. Doc Detective creates it if it doesn't exist. Omit to resolve `path` against the spec file, or against the current directory when `relativePathBase` is `cwd`.
   */
  directory?: string;
  /**
   * Allowed variation as a fraction (0 to 1) of text different between the current output and previously saved output. For example, 0.1 means 10%. If the difference between the current output and the previous output is greater than `maxVariation`, the step returns a warning. If output doesn't exist at `path`, this value is ignored.
   */
  maxVariation?: number;
  /**
   * If `true`, overwrites the existing output at `path` if it exists.
   * If `aboveVariation`, overwrites the existing output at `path` if the difference between the new output and the existing output is greater than `maxVariation`.
   */
  overwrite?: "true" | "false" | "aboveVariation";
  /**
   * Max time in milliseconds the command is allowed to run. If the command runs longer than this, Doc Detective stops it and the step fails. On Windows, a process that outlives the command's shell, such as one started with `&`, keeps running. When the language has a compile step, compiling and running each get this long. When `background` is set, this is instead the max time to wait for `background.waitUntil` to be satisfied before the step fails.
   */
  timeout?: number;
  /**
   * Start the code as a long-running background process and return as soon as it is ready, instead of waiting for it to exit. When set, `exitCodes`, `stdio`, and output saving (`path`, `directory`, `maxVariation`, `overwrite`) are ignored, and `timeout` is the max time to wait for `waitUntil`. The process is owned by the run and is stopped by a `closeSurface` step or automatically when the run finishes.
   */
  background?: {
    /**
     * Unique identifier for this background process within the run. Reference it from a `closeSurface` step to stop it.
     */
    name: string;
    /**
     * Conditions that must all be met before the process is considered ready and the step proceeds. Omit to consider the process ready as soon as it is spawned. Specify any combination; every condition given must pass before `timeout` elapses. Note: a process that forks a daemon and then exits (common for some Docker images and databases) is treated as having exited before becoming ready and the step fails — use `port`, `httpGet`, or `delayMs` for those rather than a condition that depends on the foreground process staying alive.
     */
    waitUntil?: {
      /**
       * Wait until this TCP port accepts connections on localhost.
       */
      port?: number;
      /**
       * Wait until the process's output contains this content. Searches both stdout and stderr. Supports strings and regular expressions. To use a regular expression, the string must start and end with a forward slash, like in `/ready on \d+/`.
       */
      stdio?: string;
      /**
       * Wait until an HTTP GET request to this URL returns a 2xx status.
       */
      httpGet?: string;
      /**
       * Wait at least this many milliseconds.
       */
      delayMs?: number;
    };
    /**
     * Run the process in a pseudo-terminal (PTY) instead of a pipe, so full-screen/interactive TUIs (those that check `isTTY`) render and accept keystrokes. `true` or `{}` uses a terminal 120 columns wide by 30 rows tall. An object with `cols` and `rows` sets the size, for TUIs whose layout depends on the width. Requires the PTY backend `@homebridge/node-pty-prebuilt-multiarch` to be installed (`npm install @homebridge/node-pty-prebuilt-multiarch`); it is not bundled, and if it is unavailable the step is skipped. `stdout` and `stderr` are merged into one stream in PTY mode. PTY output includes raw ANSI escape sequences (colors, cursor movement); `waitUntil.stdio` patterns should target text that renders without interleaved control codes, or use a regex that tolerates them.
     */
    tty?:
      | boolean
      | {
          /**
           * Terminal width in columns (what the process reads as `process.stdout.columns`).
           */
          cols?: number;
          /**
           * Terminal height in rows (what the process reads as `process.stdout.rows`).
           */
          rows?: number;
        };
  };
  /**
   * Run the code in a live shell: a process surface started without `tty` by `startSurface` or a `background` step, whose command is `bash`, `sh`, `zsh`, `dash`, `ksh`, `powershell`, `pwsh`, or `cmd`. `bash` code in an sh-family shell, and `powershell` code in a PowerShell shell, run inside the shell itself, so their folder, variables, and functions stay for later steps. Other languages run as a program the shell starts, in its folder and with its variables. Each run still gets its own exit code, stdout, and stderr. With `surface`, Doc Detective doesn't replace `$NAME` in `code` or `args`. In `cmd`, the compile and run commands run as a batch file. Can't be combined with `background`.
   */
  surface?: SurfaceByName2 | ProcessSurface2;
}
export interface ProcessSurface2 {
  /**
   * Name of a background process started by a runShell/runCode `background` step.
   */
  process: string;
}
export interface Common8 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep8;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep8;
  if?: Condition48;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition49 | Assertion8[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting32[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting33[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting34[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting35[];
  location?: SourceLocation8;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep8 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep8`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep8 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep8`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion8 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry32 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry33 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry34 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry35 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation8 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface RunBrowserScript {
  runBrowserScript: RunBrowserScript1;
  [k: string]: unknown;
}
export interface RunBrowserScriptDetailed {
  /**
   * The browser window/tab the script runs in. Omit to run in the active tab. The targeted tab stays focused afterward.
   */
  surface?: SurfaceByBrowserEngine3 | BrowserSurface4;
  /**
   * JavaScript to evaluate in the browser page context. Supports `return` to capture a value into `outputs.result`. The script reads arguments supplied in `args` through the `arguments` object (`arguments[0]`, `arguments[1]`, and so on).
   */
  script: string;
  /**
   * Arguments passed positionally to the script and exposed through the `arguments` object. Each item may be any JSON-serializable value (string, number, boolean, null, object, or array), matching what `executeScript` accepts.
   */
  args?: unknown[];
  /**
   * Content expected in the script's serialized return value. Doc Detective serializes non-string return values to JSON before matching. If the serialized return value doesn't contain the expected content, the step fails. Supports strings and regular expressions. To use a regular expression, the string must start and end with a forward slash, like in `/^hello-world.* /`.
   */
  output?: string;
  /**
   * File path to save the script's serialized return value, relative to `directory`.
   */
  path?: string;
  /**
   * Folder that `path` is relative to. Doc Detective creates it if it doesn't exist. Omit to resolve `path` against the spec file, or against the current directory when `relativePathBase` is `cwd`.
   */
  directory?: string;
  /**
   * Allowed variation as a fraction (0 to 1) of text different between the current return value and previously saved value. For example, 0.1 means 10%. If the difference between the current value and the previous value is greater than `maxVariation`, the step returns a warning. If no output exists at `path`, Doc Detective ignores this value.
   */
  maxVariation?: number;
  /**
   * If `true`, overwrites the existing output at `path` if it exists.
   * If `aboveVariation`, overwrites the existing output at `path` if the difference between the new output and the existing output is greater than `maxVariation`.
   */
  overwrite?: "true" | "false" | "aboveVariation";
  /**
   * Maximum time in milliseconds the script may run. If the script runs longer than this, the step fails.
   */
  timeout?: number;
}
export interface BrowserSurface4 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector8;
  tab?: WindowTabSelector9;
}
export interface ByCriteria11 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria12 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface Common9 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep9;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep9;
  if?: Condition54;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition55 | Assertion9[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting36[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting37[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting38[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting39[];
  location?: SourceLocation9;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep9 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep9`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep9 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep9`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion9 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry36 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry37 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry38 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry39 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation9 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface Type {
  type: TypeKeys1;
  [k: string]: unknown;
}
export interface ProcessSurface3 {
  /**
   * Name of a background process started by a runShell/runCode `background` step.
   */
  process: string;
}
export interface BrowserSurface5 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector10;
  tab?: WindowTabSelector11;
}
export interface ByCriteria13 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria14 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface3 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector3;
}
export interface ByCriteria15 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface ProcessReadiness1 {
  /**
   * Wait until combined stdout+stderr matches. Substring, or /regex/.
   */
  stdio?: string;
  /**
   * Wait at least this many milliseconds.
   */
  delayMs?: number;
}
export interface BrowserReadiness1 {
  /**
   * Wait for network activity to be idle (no new requests) for this duration in milliseconds.
   */
  networkIdleTime?: number;
  /**
   * Wait for DOM mutations to stop for this duration in milliseconds.
   */
  domIdleTime?: number;
  find?: ElementCriteria2;
}
export interface SemanticMatchElementText6 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface AppReadiness1 {
  /**
   * Wait at least this many milliseconds.
   */
  delayMs?: number;
  find?: ElementCriteria3;
}
export interface SemanticMatchElementText7 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface SemanticMatchElementText8 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface WaitUntilRequiresASurface1 {
  [k: string]: unknown;
}
export interface AProcessSurfaceForbidsElementTargeting1 {
  [k: string]: unknown;
}
export interface AProcessSurfaceTakesProcessReadiness1 {
  [k: string]: unknown;
}
export interface ABrowserSurfaceTakesBrowserReadiness1 {
  [k: string]: unknown;
}
export interface AnAppSurfaceTakesAppReadiness1 {
  [k: string]: unknown;
}
export interface ABrowserEngineStringSurfaceTakesBrowserReadiness1 {
  [k: string]: unknown;
}
export interface Common10 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep10;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep10;
  if?: Condition60;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition61 | Assertion10[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting40[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting41[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting42[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting43[];
  location?: SourceLocation10;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep10 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep10`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep10 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep10`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion10 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry40 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry41 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry42 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry43 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation10 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface Screenshot {
  screenshot: Screenshot1;
  [k: string]: unknown;
}
export interface CaptureScreenshotFields {
  /**
   * The browser window/tab or app window to capture. Omit to capture the active surface — the most recently opened, focused, or explicitly targeted surface, whatever its kind (a background process can't be captured). Specifying a surface switches the active surface for the steps that follow. App surfaces use the object form ({ "app": … }). App captures don't support `crop`, `style`, `fullPage`, or `animations`.
   */
  surface?: SurfaceByBrowserEngine4 | BrowserSurface6 | AppSurface4;
  path?: ScreenshotSimple1;
  /**
   * Directory of the PNG file. If the directory doesn't exist, creates the directory.
   */
  directory?: string;
  /**
   * Allowed variation as a fraction (0 to 1) of pixels different between the new screenshot and the existing screenshot at `path`. For example, 0.1 means 10%. If the difference between the new screenshot and the existing screenshot is greater than `maxVariation`, the step returns a warning. If a screenshot doesn't exist at `path`, this value is ignored.
   */
  maxVariation?: number;
  /**
   * How different two pixels' colors must be, from 0 to 1, before the pixel counts as changed when comparing with the existing screenshot at `path`. Higher numbers ignore anti-aliasing and font-smoothing noise. `0` counts any color change.
   */
  threshold?: number;
  /**
   * Most changed pixels allowed between the new screenshot and the existing screenshot at `path`. Applies alongside `maxVariation`: when both are set, both must hold, or the step returns a warning. If a screenshot doesn't exist at `path`, this value is ignored.
   */
  maxDiffPixels?: number;
  /**
   * If `true`, overwrites the existing screenshot at `path` if it exists.
   * If `aboveVariation`, overwrites the existing screenshot at `path` if the difference between the new screenshot and the existing screenshot is greater than `maxVariation`. It also overwrites when `maxDiffPixels` is set and more pixels than that changed.
   */
  overwrite?: "true" | "false" | "aboveVariation";
  crop?: CropByElementSimple | CropByElementDetailed;
  /**
   * CSS applied to the page only while the screenshot is taken, then removed, so later steps see the page unchanged. Use it to hide chat widgets, cookie banners, or badges, for example `#chat-launcher, .cookie-banner { visibility: hidden !important; }`. Browser captures only.
   */
  style?: string;
  /**
   * If `true`, captures the screenshot repeatedly, 100 milliseconds apart, until two captures in a row are identical, and saves that one. If the page is still changing after 5 seconds, saves the last capture and returns a warning. If unset, captures once.
   */
  stable?: boolean;
  /**
   * If `true`, captures the whole scrollable page, not only the visible viewport. Can't be combined with `crop`. Browser captures only. If unset, captures the viewport.
   */
  fullPage?: boolean;
  /**
   * If `disabled`, finishes finite CSS and Web Animations, stops infinite ones, turns off CSS transitions, and hides the text caret while the screenshot is taken, then puts them back. If unset or `allow`, the page animates as usual. Browser captures only.
   */
  animations?: "allow" | "disabled";
  /**
   * Visual annotations to draw onto the screenshot. Annotations are composited into the image and never touch the page, so they can't disturb the page under test or appear in a recording that's running at the same time. Each annotation is resolved against the capture after any `crop`. To keep annotations on screen across steps and in recordings, use an `annotate` step instead.
   */
  annotations?: Annotation[];
  /**
   * Areas to ignore when comparing the screenshot with the existing screenshot at `path`, such as a date or counter that changes every run. Doc Detective paints each area the same solid color on both images before comparing them, so changes inside a mask never count toward `maxVariation`. The saved screenshot isn't changed. An element object masks every matching element; a string masks the first match. Masks apply only when a comparison runs. If a mask's element can't be found, the step fails.
   *
   * @minItems 1
   */
  mask?: [MaskByElementSimple | TargetByElementDetailed6, ...(MaskByElementSimple | TargetByElementDetailed6)[]];
  sourceIntegration?: SourceIntegration;
}
export interface BrowserSurface6 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector12;
  tab?: WindowTabSelector13;
}
export interface ByCriteria16 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria17 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface4 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector4;
}
export interface ByCriteria18 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface SemanticMatchElementText9 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * Padding in pixels to add to the bounds of the element.
 */
export interface PaddingDetailed {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}
export interface AnnotationFields {
  /**
   * Draw a box around the target.
   */
  outline?: TargetByElementSimple | TargetByElementDetailed | TargetByPosition;
  /**
   * Point an arrow at the target.
   */
  arrow?: TargetByElementSimple1 | TargetByElementDetailed1 | TargetByPosition1;
  /**
   * Mark the target with a small numbered or lettered marker. Set the marker's characters with `label`.
   */
  badge?: TargetByElementSimple2 | TargetByElementDetailed2 | TargetByPosition2;
  /**
   * Label the target with a text box and a leader line. Set the text with `label`.
   */
  callout?: TargetByElementSimple3 | TargetByElementDetailed3 | TargetByPosition3;
  /**
   * Obscure the target to redact sensitive information. Pair with `all` to redact every match rather than the first.
   */
  blur?: TargetByElementSimple4 | TargetByElementDetailed4 | TargetByPosition4;
  /**
   * Place a standalone text box. Set the text with `label`.
   */
  text?: TargetByElementSimple5 | TargetByElementDetailed5 | TargetByPosition5;
  /**
   * Text to display. Required by `badge`, `callout`, and `text`; ignored by the other types.
   */
  label?: string;
  /**
   * Handle for this annotation, so a later `annotate` step can update or clear it. Only meaningful for annotations added by an `annotate` step; ignored on screenshot annotations, which live only for the capture.
   */
  id?: string;
  style?: AnnotationStyle;
  /**
   * Where to place the annotation relative to its target. Accepts a named region, an absolute point, or an offset that nudges the default placement.
   */
  position?: NamedRegion6 | AnnotationPoint6 | AnnotationOffset;
  /**
   * If `true`, the annotation follows its element as the page scrolls or reflows. Applies to recordings; inert in still screenshots, which capture a single moment.
   */
  track?: boolean;
  transition?: AnnotationTransition;
  /**
   * Milliseconds to display the annotation before it clears itself. Omit to display it until an `annotate` step clears it. Applies to recordings; inert in still screenshots.
   */
  duration?: number;
  /**
   * If `true`, annotates every element matching the target instead of only the first. Most useful with `blur`, where redacting only the first match can leave sensitive content visible.
   */
  all?: boolean;
}
export interface ElementFindingFields {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText10;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage10;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText10 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition {
  position: NamedRegion | AnnotationPoint;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields1 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText11;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage11;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText11 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition1 {
  position: NamedRegion1 | AnnotationPoint1;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint1 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields2 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText12;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage12;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText12 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition2 {
  position: NamedRegion2 | AnnotationPoint2;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint2 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields3 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText13;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage13;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText13 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition3 {
  position: NamedRegion3 | AnnotationPoint3;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint3 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields4 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText14;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage14;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText14 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition4 {
  position: NamedRegion4 | AnnotationPoint4;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint4 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields5 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText15;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage15;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText15 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition5 {
  position: NamedRegion5 | AnnotationPoint5;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint5 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
/**
 * Visual overrides for this annotation. Anything unset falls back to the resolved `annotationDefaults` theme (test, then spec, then config), then to the built-in theme.
 */
export interface AnnotationStyle {
  /**
   * Foreground color — strokes, arrowheads, and text (hex, rgb, or named color).
   */
  color?: string;
  /**
   * Background color for text-bearing annotations (hex, rgb, or named color). Use `transparent` for none.
   */
  background?: string;
  /**
   * Line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Font size in pixels.
   */
  fontSize?: number;
  /**
   * Font family. Falls back through the list as in CSS.
   */
  fontFamily?: string;
  /**
   * Opacity, from 0 (invisible) to 1 (opaque).
   */
  opacity?: number;
  /**
   * Corner radius in pixels, for boxes and text backgrounds.
   */
  radius?: number;
  /**
   * Padding in pixels inside text boxes, and between an outline and its element.
   */
  padding?: number;
  /**
   * Maximum width in pixels for text before it wraps.
   */
  maxWidth?: number;
  /**
   * Blur strength. Higher values obscure more.
   */
  intensity?: number;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint6 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
/**
 * A nudge in pixels from the annotation's default placement.
 */
export interface AnnotationOffset {
  /**
   * Pixels to shift the annotation by.
   */
  offset: {
    /**
     * Pixels to shift right. Negative values shift left.
     */
    x: number;
    /**
     * Pixels to shift down. Negative values shift up.
     */
    y: number;
  };
}
/**
 * How the annotation enters and leaves. Applies to recordings; inert in still screenshots, which render the settled state.
 */
export interface AnnotationTransition {
  /**
   * How the annotation appears. Use `none` for annotations that must never reveal what they cover — a `blur` that fades in shows the sensitive content underneath while it does.
   */
  enter?: "none" | "fade" | "pop" | "draw";
  /**
   * How the annotation disappears.
   */
  exit?: "none" | "fade";
  /**
   * Length of the enter and exit animations, in milliseconds.
   */
  durationMs?: number;
}
export interface ElementFindingFields6 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText16;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage16;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText16 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * Information about the source integration for this screenshot, enabling upload of changed files back to the source CMS. Set automatically during test resolution for files from integrations.
 */
export interface SourceIntegration {
  /**
   * The type of integration. The only type is `heretto`.
   */
  type: "heretto";
  /**
   * The name of the integration configuration in the config file. Used to look up authentication credentials.
   */
  integrationName: string;
  /**
   * The unique identifier (UUID) of the file in the source CMS. If not provided, the file will be looked up by path.
   */
  fileId?: string;
  /**
   * The path of the file in the source CMS. Used for lookup if fileId is not available.
   */
  filePath?: string;
  /**
   * The local path to the file that references this source. Used for resolving relative paths.
   */
  contentPath?: string;
}
export interface AppCapturesDonTSupportCropStyleFullPageOrAnimations {
  [k: string]: unknown;
}
export interface CropAndFullPageAreExclusive {
  [k: string]: unknown;
}
export interface Common11 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep11;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep11;
  if?: Condition66;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition67 | Assertion11[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting44[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting45[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting46[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting47[];
  location?: SourceLocation11;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep11 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep11`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep11 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep11`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion11 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry44 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry45 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry46 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry47 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation11 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface SaveCookie {
  saveCookie: SaveCookie1;
  [k: string]: unknown;
}
export interface Common12 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep12;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep12;
  if?: Condition72;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition73 | Assertion12[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting48[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting49[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting50[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting51[];
  location?: SourceLocation12;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep12 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep12`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep12 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep12`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion12 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry48 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry49 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry50 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry51 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation12 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface Record {
  record: Record1;
  [k: string]: unknown;
}
export interface RecordDetailed {
  /**
   * The browser window/tab or app window to record. Omit to record the active surface. The targeted surface stays focused afterward. App surfaces use the object form ({ "app": … }) and are captured via the `ffmpeg` engine, cropped to the app window by default.
   */
  surface?: SurfaceByBrowserEngine5 | BrowserSurface7 | AppSurface5;
  /**
   * File path of the recording. Supports the `.mp4`, `.webm`, and `.gif` extensions, in any case. A relative path resolves against `directory` if set, else against the spec file, or against `outputDir` for a spec loaded from a URL. If not specified, the file is `<stepId>.mp4`, in `directory` if set, else in `outputDir`.
   */
  path?: string;
  /**
   * Directory of the file. If the directory doesn't exist, creates the directory.
   */
  directory?: string;
  /**
   * If `true`, overwrites the existing recording at `path` if it exists. If `false`, skips the recording when the file already exists. If `aboveVariation`, always records, but replaces the existing file (and its checkpoint baselines) only when the span's checkpoint screenshots show it meaningfully changed — requires `checkpoints`, so it turns them on with defaults when `checkpoints` is omitted or `false`; set `checkpoints` to an object to tune `maxVariation` or `directory`.
   */
  overwrite?: "true" | "false" | "aboveVariation";
  /**
   * Identifier for this recording. A later `stopRecord` step can target it by name (`stopRecord: "<name>"`), which is how you stop a specific recording when several overlap. Names must be unique among recordings that are active at the same time. If omitted, the recording is anonymous and is stopped LIFO by an untargeted `stopRecord`.
   */
  name?: string;
  engine?: RecordingEngine;
  verify?: RecordingVerifyGuards;
  captions?: Captions;
  voiceover?: Voiceover;
  checkpoints?: RecordingCheckpoints;
}
export interface BrowserSurface7 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector14;
  tab?: WindowTabSelector15;
}
export interface ByCriteria19 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria20 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface5 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector5;
}
export interface ByCriteria21 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface RecordingEngineDetailed {
  /**
   * Recording engine. `browser` records the Chrome viewport (concurrency-safe); `ffmpeg` records the screen and supports any application.
   */
  name: "browser" | "ffmpeg";
  /**
   * What the `ffmpeg` engine captures. `display` records the full screen, `window` the active window, `viewport` the browser content area. Ignored by the `browser` engine, which always captures its tab. `window` and `viewport` are best-effort (captured full-screen, then cropped). If unset, defaults to `window` when the recording's `surface` is an app surface and to `display` otherwise. `viewport` doesn't apply to app surfaces (they have no browser viewport).
   */
  target?: "display" | "window" | "viewport";
  /**
   * Capture frame rate for the `ffmpeg` engine.
   */
  fps?: number;
}
/**
 * Structural assertions on the produced video file, evaluated when the recording stops. Unlike checkpoint drift (a WARNING), a violated guard FAILs the stopRecord step — these are properties you explicitly demand of the artifact.
 */
export interface RecordingVerifyGuards {
  /**
   * Fail if the video is shorter than this many seconds.
   */
  minDuration?: number;
  /**
   * Fail if the video is longer than this many seconds.
   */
  maxDuration?: number;
  /**
   * Verify the video's dimensions (±2 pixels — encoders round to even dimensions). `true` compares against the capture plan's resolved expectation (the crop rectangle when a window/viewport crop applied, else the capture frame size; skipped when no expectation exists for the engine). An object compares literal dimensions.
   */
  resolution?: VerifyResolutionBoolean | VerifyResolutionDetailed;
  /**
   * Fail if the video is essentially all black (black frames cover 95% or more of its duration) — the classic symptom of a broken screen capture.
   */
  notBlack?: boolean;
}
export interface VerifyResolutionDetailed {
  width: number;
  height: number;
}
export interface CaptionsDetailed {
  /**
   * Sidecar format: WebVTT, which browsers play through the HTML `<track>` element, or SubRip.
   */
  format?: "vtt" | "srt";
  /**
   * Embed a caption track in `.mp4` and `.webm` recordings.
   */
  embed?: boolean;
  /**
   * Draw the captions into the video frames, for players that ignore caption tracks.
   */
  burn?: boolean;
}
/**
 * Voiceover for recordings: each step in a recording span speaks its line, and the video holds until the line ends. Set it on `record` for one recording, or at the top of the config for every recording. English only. The first run downloads about 400 MB of speech models.
 */
export interface Voiceover1 {
  voice?: Voice1;
  /**
   * Speaking speed. `1` is normal.
   */
  speed?: number;
  /**
   * The speech model. `full` is the 326 MB model; `int8` is a 114 MB model that sounds slightly rougher and, on a CPU, synthesizes about three times slower.
   */
  quality?: "full" | "int8";
  /**
   * How to speak words the voice would otherwise guess, such as product names. A path to a JSON file of entries, or the entries inline. Entries merge over a built-in list of tech terms; on `record`, they also merge over the config's entries. Pronunciations change only the audio, never the captions.
   */
  pronunciations?: PronunciationFile | PronunciationEntries;
}
/**
 * Keys are words or phrases as written. A key with a capital letter matches that case only; an all-lowercase key matches any case. Keys match whole words, and the longest phrase wins.
 */
export interface PronunciationEntries {
  [k: string]: Respelling | RespellingObject | Phonemes;
}
export interface RespellingObject {
  /**
   * Ordinary words that sound right.
   */
  say: string;
}
export interface Phonemes {
  /**
   * Exact phonemes in Kokoro's symbols: IPA, with `A`, `I`, `O`, `W`, and `Y` for the vowels in day, my, go, now, and boy, and `ˈ` before the stressed syllable.
   */
  phonemes: string;
}
export interface RecordingCheckpointsDetailed {
  /**
   * Maximum fractional pixel difference tolerated between a checkpoint and its baseline before the drift surfaces as a WARNING.
   */
  maxVariation?: number;
  /**
   * Directory for the checkpoint baselines. If unset, defaults to a `.checkpoints` directory beside the recording (for example, `demo.mp4.checkpoints/`).
   */
  directory?: string;
}
export interface Common13 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep13;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep13;
  if?: Condition78;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition79 | Assertion13[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting52[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting53[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting54[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting55[];
  location?: SourceLocation13;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep13 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep13`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep13 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep13`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion13 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry52 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry53 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry54 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry55 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation13 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface StopRecord {
  stopRecord: StopRecord1;
  [k: string]: unknown;
}
export interface StopRecordDetailed {
  /**
   * Name of the recording to stop. Matches the `name` given to a `record` step.
   */
  name: string;
}
export interface Common14 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep14;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep14;
  if?: Condition84;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition85 | Assertion14[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting56[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting57[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting58[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting59[];
  location?: SourceLocation14;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep14 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep14`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep14 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep14`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion14 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry56 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry57 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry58 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry59 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation14 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface CloseSurface {
  closeSurface: CloseSurface1;
  [k: string]: unknown;
}
export interface ProcessSurface4 {
  /**
   * Name of a background process started by a runShell/runCode `background` step.
   */
  process: string;
}
export interface BrowserSurface8 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector16;
  tab?: WindowTabSelector17;
}
export interface ByCriteria22 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria23 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface6 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector6;
}
export interface ByCriteria24 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface ProcessSurface5 {
  /**
   * Name of a background process started by a runShell/runCode `background` step.
   */
  process: string;
}
export interface BrowserSurface9 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector18;
  tab?: WindowTabSelector19;
}
export interface ByCriteria25 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria26 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface7 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector7;
}
export interface ByCriteria27 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface Common15 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep15;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep15;
  if?: Condition90;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition91 | Assertion15[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting60[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting61[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting62[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting63[];
  location?: SourceLocation15;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep15 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep15`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep15 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep15`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion15 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry60 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry61 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry62 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry63 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation15 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface StartSurface {
  startSurface: StartSurface1;
  [k: string]: unknown;
}
export interface AppDescriptor {
  /**
   * The app identifier: an executable path (`C:\\Windows\\System32\\notepad.exe`), a `.app` path, a bundle ID (`com.apple.TextEdit`), a package name (`com.example.myapp`), or a UWP AppUserModelID (`Microsoft.WindowsCalculator_8wekyb3d8bbwe!App`). Disambiguated by syntax — never by a type field.
   */
  app: string;
  /**
   * Surface-registry name later steps use in `surface`. Default: the executable basename without extension, or the final dot-segment of an ID.
   */
  name?: string;
  /**
   * Launch arguments (desktop apps). On macOS they pass to the app as a real argument array. On Windows they join into a single shell-style argument string for the driver, so an argument with embedded spaces must carry its own quotes (e.g. "\"My File.txt\"").
   */
  args?: string[];
  /**
   * Extra environment variables for the launched app (desktop apps). Supported on macOS; not supported by the Windows driver, where any value fails with guidance (set variables in the shell that launches Doc Detective instead).
   */
  env?: {
    [k: string]: string;
  };
  /**
   * Folder to start the app in (Windows apps launched by executable path). Omit to start the app in the Windows app driver's folder. A relative path resolves against the spec file, so `.` is the spec's folder. When `relativePathBase` is `cwd`, it resolves against the current directory instead. The folder must exist, and its path can't contain `[`, `]`, or a `%NAME%` sequence. Setting it for an AppUserModelID app, or on macOS, Android, or iOS, fails the step with guidance.
   */
  workingDirectory?: string;
  /**
   * Path to an installable artifact (`.apk`/`.app`/`.ipa`) to install on the device before launch. Supported on Android and iOS app surfaces.
   */
  install?: string;
  /**
   * Android main activity override (defaults to the package's launcher activity). Android-only.
   */
  activity?: string;
  /**
   * Device the app runs on. Omit for a host desktop app, or (in a mobile context) to use the context's default device. A string references a device by name; an object refines it. Supported on Android and iOS mobile targets.
   */
  device?:
    | DeviceByName
    | (DeviceDescriptor & {
        [k: string]: unknown;
      });
  /**
   * Escape-hatch passthrough: merged into the automation session's capabilities after the ones Doc Detective computes (namespaced per driver, e.g. `appium:noReset`). Driver- and version-specific; use sparingly.
   */
  driverOptions?: {
    [k: string]: unknown;
  };
  waitUntil?: AppReadiness2;
  /**
   * Startup ceiling in milliseconds (launch + install + readiness).
   */
  timeout?: number;
}
export interface DeviceDescriptor {
  /**
   * Target platform. Selects the mobile driver. Required in `startSurface.device`; implied by the context in `context.device`.
   */
  platform?: "android" | "ios";
  /**
   * Device name and registry identity — the same name resolves to the same device. Reference form: names an existing AVD (Android) / simulator (iOS) to reuse. If no device by this name exists, Doc Detective creates one under this name using `deviceType`/`osVersion` (or their defaults), provided the toolchain is installed (`doc-detective install android` or `doc-detective install ios`).
   */
  name?: string;
  /**
   * Abstract hardware profile used when creating a device (portable across `android`/`ios`). Doc Detective maps it to a built-in profile. Ignored when `name` already matches an existing device. Default: `phone`.
   */
  deviceType?: "phone" | "tablet";
  /**
   * Platform version used when creating a device; must match an installed image/runtime for the target platform (install more with `doc-detective install android` or `doc-detective install ios`). Ignored when `name` already matches an existing device. Default: the newest installed version.
   */
  osVersion?: string;
  /**
   * Run the Android emulator without a window. No-op on iOS (simulators boot without the Simulator UI on CI) and ignored where not applicable.
   */
  headless?: boolean;
}
/**
 * Startup readiness: a fixed delay and/or an element that must exist before the surface is considered open. No condition applies by default.
 */
export interface AppReadiness2 {
  /**
   * Wait at least this many milliseconds.
   */
  delayMs?: number;
  find?: ElementCriteria4;
}
export interface SemanticMatchElementText17 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface BrowserDescriptor {
  /**
   * Browser engine to open. The session opens on the context's automation server with a blank page and registers as a surface; use a goTo step (with `surface`) to navigate it. There's no cross-engine fallback.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Surface-registry name later steps use in `surface`. Default: the engine name. Must be unique across all open surfaces — the context's default browser already owns its engine name, so name a second same-engine session explicitly. An engine keyword may only name a session of that engine.
   */
  name?: string;
  /**
   * Run this session headless. Default: the context's browser headless setting.
   */
  headless?: boolean;
  size?: BrowserWindowSize;
  viewport?: BrowserViewportSize;
  /**
   * Escape-hatch passthrough: merged into the session's capabilities after the ones Doc Detective computes. Driver- and version-specific; use sparingly.
   */
  driverOptions?: {
    [k: string]: unknown;
  };
}
/**
 * Outer window dimensions for this session. Default: the context's browser window size.
 */
export interface BrowserWindowSize {
  /**
   * Outer window width in pixels.
   */
  width?: number;
  /**
   * Outer window height in pixels.
   */
  height?: number;
}
/**
 * Viewport (page-content) dimensions for this session; the window is resized so the content area matches. Takes precedence over `size` when both are set.
 */
export interface BrowserViewportSize {
  /**
   * Viewport width in pixels.
   */
  width?: number;
  /**
   * Viewport height in pixels.
   */
  height?: number;
}
export interface ProcessDescriptor {
  /**
   * Shell command to start as a long-running background process (same shell semantics as runShell: pipes, `&&`, globbing, environment-variable expansion). Equivalent to a `runShell` step with `background` — both forms remain valid.
   */
  process: string;
  /**
   * Surface-registry name later steps use in `surface`, and the handle a closeSurface step stops. Unique across all open surfaces.
   */
  name: string;
  /**
   * Arguments for the command.
   */
  args?: string[];
  /**
   * Folder to run the process in. Omit to run in the folder you ran Doc Detective from. A relative path resolves against the spec file, so `.` is the spec's folder. When `relativePathBase` is `cwd`, it resolves against the current directory instead.
   */
  workingDirectory?: string;
  /**
   * Run the process in a pseudo-terminal (PTY) instead of a pipe, so full-screen/interactive TUIs (those that check `isTTY`) render and accept keystrokes. `true` or `{}` uses a terminal 120 columns wide by 30 rows tall. An object with `cols` and `rows` sets the size, for TUIs whose layout depends on the width. Requires the PTY backend `@homebridge/node-pty-prebuilt-multiarch` to be installed (`npm install @homebridge/node-pty-prebuilt-multiarch`); it is not bundled, and if it is unavailable the descriptor is skipped. `stdout` and `stderr` are merged into one stream in PTY mode. PTY output includes raw ANSI escape sequences (colors, cursor movement); `waitUntil.stdio` patterns should target text that renders without interleaved control codes, or use a regex that tolerates them.
   */
  tty?:
    | boolean
    | {
        /**
         * Terminal width in columns (what the process reads as `process.stdout.columns`).
         */
        cols?: number;
        /**
         * Terminal height in rows (what the process reads as `process.stdout.rows`).
         */
        rows?: number;
      };
  /**
   * Conditions that must all be met before the process is considered ready and the descriptor completes. Omit to consider the process ready as soon as it is spawned. Specify any combination; every condition given must pass before `timeout` elapses. Note: a process that forks a daemon and then exits (common for some Docker images and databases) is treated as having exited before becoming ready and the descriptor fails — use `port`, `httpGet`, or `delayMs` for those rather than a condition that depends on the foreground process staying alive.
   */
  waitUntil?: {
    /**
     * Wait until this TCP port accepts connections on localhost.
     */
    port?: number;
    /**
     * Wait until the process's output contains this content. Searches both stdout and stderr. Supports strings and regular expressions. To use a regular expression, the string must start and end with a forward slash, like in `/ready on \d+/`.
     */
    stdio?: string;
    /**
     * Wait until an HTTP GET request to this URL returns a 2xx status.
     */
    httpGet?: string;
    /**
     * Wait at least this many milliseconds.
     */
    delayMs?: number;
  };
  /**
   * Max time in milliseconds to wait for `waitUntil` before the descriptor fails.
   */
  timeout?: number;
}
export interface AppDescriptor1 {
  /**
   * The app identifier: an executable path (`C:\\Windows\\System32\\notepad.exe`), a `.app` path, a bundle ID (`com.apple.TextEdit`), a package name (`com.example.myapp`), or a UWP AppUserModelID (`Microsoft.WindowsCalculator_8wekyb3d8bbwe!App`). Disambiguated by syntax — never by a type field.
   */
  app: string;
  /**
   * Surface-registry name later steps use in `surface`. Default: the executable basename without extension, or the final dot-segment of an ID.
   */
  name?: string;
  /**
   * Launch arguments (desktop apps). On macOS they pass to the app as a real argument array. On Windows they join into a single shell-style argument string for the driver, so an argument with embedded spaces must carry its own quotes (e.g. "\"My File.txt\"").
   */
  args?: string[];
  /**
   * Extra environment variables for the launched app (desktop apps). Supported on macOS; not supported by the Windows driver, where any value fails with guidance (set variables in the shell that launches Doc Detective instead).
   */
  env?: {
    [k: string]: string;
  };
  /**
   * Folder to start the app in (Windows apps launched by executable path). Omit to start the app in the Windows app driver's folder. A relative path resolves against the spec file, so `.` is the spec's folder. When `relativePathBase` is `cwd`, it resolves against the current directory instead. The folder must exist, and its path can't contain `[`, `]`, or a `%NAME%` sequence. Setting it for an AppUserModelID app, or on macOS, Android, or iOS, fails the step with guidance.
   */
  workingDirectory?: string;
  /**
   * Path to an installable artifact (`.apk`/`.app`/`.ipa`) to install on the device before launch. Supported on Android and iOS app surfaces.
   */
  install?: string;
  /**
   * Android main activity override (defaults to the package's launcher activity). Android-only.
   */
  activity?: string;
  /**
   * Device the app runs on. Omit for a host desktop app, or (in a mobile context) to use the context's default device. A string references a device by name; an object refines it. Supported on Android and iOS mobile targets.
   */
  device?:
    | DeviceByName1
    | (DeviceDescriptor1 & {
        [k: string]: unknown;
      });
  /**
   * Escape-hatch passthrough: merged into the automation session's capabilities after the ones Doc Detective computes (namespaced per driver, e.g. `appium:noReset`). Driver- and version-specific; use sparingly.
   */
  driverOptions?: {
    [k: string]: unknown;
  };
  waitUntil?: AppReadiness3;
  /**
   * Startup ceiling in milliseconds (launch + install + readiness).
   */
  timeout?: number;
}
export interface DeviceDescriptor1 {
  /**
   * Target platform. Selects the mobile driver. Required in `startSurface.device`; implied by the context in `context.device`.
   */
  platform?: "android" | "ios";
  /**
   * Device name and registry identity — the same name resolves to the same device. Reference form: names an existing AVD (Android) / simulator (iOS) to reuse. If no device by this name exists, Doc Detective creates one under this name using `deviceType`/`osVersion` (or their defaults), provided the toolchain is installed (`doc-detective install android` or `doc-detective install ios`).
   */
  name?: string;
  /**
   * Abstract hardware profile used when creating a device (portable across `android`/`ios`). Doc Detective maps it to a built-in profile. Ignored when `name` already matches an existing device. Default: `phone`.
   */
  deviceType?: "phone" | "tablet";
  /**
   * Platform version used when creating a device; must match an installed image/runtime for the target platform (install more with `doc-detective install android` or `doc-detective install ios`). Ignored when `name` already matches an existing device. Default: the newest installed version.
   */
  osVersion?: string;
  /**
   * Run the Android emulator without a window. No-op on iOS (simulators boot without the Simulator UI on CI) and ignored where not applicable.
   */
  headless?: boolean;
}
/**
 * Startup readiness: a fixed delay and/or an element that must exist before the surface is considered open. No condition applies by default.
 */
export interface AppReadiness3 {
  /**
   * Wait at least this many milliseconds.
   */
  delayMs?: number;
  find?: ElementCriteria5;
}
export interface SemanticMatchElementText18 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface BrowserDescriptor1 {
  /**
   * Browser engine to open. The session opens on the context's automation server with a blank page and registers as a surface; use a goTo step (with `surface`) to navigate it. There's no cross-engine fallback.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Surface-registry name later steps use in `surface`. Default: the engine name. Must be unique across all open surfaces — the context's default browser already owns its engine name, so name a second same-engine session explicitly. An engine keyword may only name a session of that engine.
   */
  name?: string;
  /**
   * Run this session headless. Default: the context's browser headless setting.
   */
  headless?: boolean;
  size?: BrowserWindowSize1;
  viewport?: BrowserViewportSize1;
  /**
   * Escape-hatch passthrough: merged into the session's capabilities after the ones Doc Detective computes. Driver- and version-specific; use sparingly.
   */
  driverOptions?: {
    [k: string]: unknown;
  };
}
/**
 * Outer window dimensions for this session. Default: the context's browser window size.
 */
export interface BrowserWindowSize1 {
  /**
   * Outer window width in pixels.
   */
  width?: number;
  /**
   * Outer window height in pixels.
   */
  height?: number;
}
/**
 * Viewport (page-content) dimensions for this session; the window is resized so the content area matches. Takes precedence over `size` when both are set.
 */
export interface BrowserViewportSize1 {
  /**
   * Viewport width in pixels.
   */
  width?: number;
  /**
   * Viewport height in pixels.
   */
  height?: number;
}
export interface ProcessDescriptor1 {
  /**
   * Shell command to start as a long-running background process (same shell semantics as runShell: pipes, `&&`, globbing, environment-variable expansion). Equivalent to a `runShell` step with `background` — both forms remain valid.
   */
  process: string;
  /**
   * Surface-registry name later steps use in `surface`, and the handle a closeSurface step stops. Unique across all open surfaces.
   */
  name: string;
  /**
   * Arguments for the command.
   */
  args?: string[];
  /**
   * Folder to run the process in. Omit to run in the folder you ran Doc Detective from. A relative path resolves against the spec file, so `.` is the spec's folder. When `relativePathBase` is `cwd`, it resolves against the current directory instead.
   */
  workingDirectory?: string;
  /**
   * Run the process in a pseudo-terminal (PTY) instead of a pipe, so full-screen/interactive TUIs (those that check `isTTY`) render and accept keystrokes. `true` or `{}` uses a terminal 120 columns wide by 30 rows tall. An object with `cols` and `rows` sets the size, for TUIs whose layout depends on the width. Requires the PTY backend `@homebridge/node-pty-prebuilt-multiarch` to be installed (`npm install @homebridge/node-pty-prebuilt-multiarch`); it is not bundled, and if it is unavailable the descriptor is skipped. `stdout` and `stderr` are merged into one stream in PTY mode. PTY output includes raw ANSI escape sequences (colors, cursor movement); `waitUntil.stdio` patterns should target text that renders without interleaved control codes, or use a regex that tolerates them.
   */
  tty?:
    | boolean
    | {
        /**
         * Terminal width in columns (what the process reads as `process.stdout.columns`).
         */
        cols?: number;
        /**
         * Terminal height in rows (what the process reads as `process.stdout.rows`).
         */
        rows?: number;
      };
  /**
   * Conditions that must all be met before the process is considered ready and the descriptor completes. Omit to consider the process ready as soon as it is spawned. Specify any combination; every condition given must pass before `timeout` elapses. Note: a process that forks a daemon and then exits (common for some Docker images and databases) is treated as having exited before becoming ready and the descriptor fails — use `port`, `httpGet`, or `delayMs` for those rather than a condition that depends on the foreground process staying alive.
   */
  waitUntil?: {
    /**
     * Wait until this TCP port accepts connections on localhost.
     */
    port?: number;
    /**
     * Wait until the process's output contains this content. Searches both stdout and stderr. Supports strings and regular expressions. To use a regular expression, the string must start and end with a forward slash, like in `/ready on \d+/`.
     */
    stdio?: string;
    /**
     * Wait until an HTTP GET request to this URL returns a 2xx status.
     */
    httpGet?: string;
    /**
     * Wait at least this many milliseconds.
     */
    delayMs?: number;
  };
  /**
   * Max time in milliseconds to wait for `waitUntil` before the descriptor fails.
   */
  timeout?: number;
}
export interface Common16 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep16;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep16;
  if?: Condition96;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition97 | Assertion16[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting64[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting65[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting66[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting67[];
  location?: SourceLocation16;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep16 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep16`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep16 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep16`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion16 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry64 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry65 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry66 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry67 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation16 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface LoadVariables {
  loadVariables: LoadVariables1;
  [k: string]: unknown;
}
export interface Common17 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep17;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep17;
  if?: Condition102;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition103 | Assertion17[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting68[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting69[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting70[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting71[];
  location?: SourceLocation17;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep17 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep17`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep17 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep17`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion17 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry68 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry69 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry70 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry71 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation17 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface DragAndDrop {
  dragAndDrop: DragAndDrop1;
  [k: string]: unknown;
}
/**
 * Drag and drop an element from source to target.
 */
export interface DragAndDrop1 {
  /**
   * The element to drag.
   */
  source: ElementSimple | ElementDetailed;
  /**
   * The target location to drop the element.
   */
  target: ElementSimple1 | ElementDetailed1;
  /**
   * Duration of the drag operation in milliseconds.
   */
  duration?: number;
  /**
   * The browser window/tab the source and target elements live in. Omit to act on the active tab. The targeted tab stays focused afterward.
   */
  surface?: SurfaceByBrowserEngine6 | BrowserSurface10;
}
export interface SemanticMatchElementText19 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface SemanticMatchElementText20 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface BrowserSurface10 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector20;
  tab?: WindowTabSelector21;
}
export interface ByCriteria28 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria29 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface Common18 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep18;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep18;
  if?: Condition108;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition109 | Assertion18[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting72[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting73[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting74[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting75[];
  location?: SourceLocation18;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep18 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep18`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep18 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep18`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion18 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry72 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry73 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry74 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry75 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation18 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface LoadCookie {
  loadCookie: LoadCookie1;
  [k: string]: unknown;
}
export interface Common19 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep19;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep19;
  if?: Condition114;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition115 | Assertion19[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting76[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting77[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting78[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting79[];
  location?: SourceLocation19;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep19 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep19`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep19 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep19`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion19 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry76 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry77 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry78 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry79 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation19 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface MockRequest {
  mockRequest: MockRequest1;
  [k: string]: unknown;
}
export interface Common20 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep20;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep20;
  if?: Condition120;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition121 | Assertion20[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting80[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting81[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting82[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting83[];
  location?: SourceLocation20;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep20 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep20`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep20 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep20`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion20 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry80 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry81 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry82 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry83 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation20 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface Swipe {
  swipe: Swipe1;
  [k: string]: unknown;
}
export interface SwipeDirectional {
  direction: SwipeSimple1;
  /**
   * How far to swipe, as a fraction of the surface's height (for up/down) or width (for left/right).
   */
  distance?: number;
  /**
   * Duration of the swipe movement in milliseconds.
   */
  duration?: number;
  /**
   * The browser window/tab or app window this step acts on. Omit to act on the active surface — the most recently opened, focused, or explicitly targeted surface, whatever its kind (a background process can't be swiped). Specifying a surface switches the active surface for the steps that follow. App surfaces use the object form ({ "app": … }).
   */
  surface?: SurfaceByBrowserEngine7 | BrowserSurface11 | AppSurface8;
}
export interface BrowserSurface11 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector22;
  tab?: WindowTabSelector23;
}
export interface ByCriteria30 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria31 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface8 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector8;
}
export interface ByCriteria32 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface SwipePointToPoint {
  from: Point;
  to: Point1;
  /**
   * Duration of the swipe movement in milliseconds.
   */
  duration?: number;
  /**
   * The browser window/tab or app window this step acts on. Omit to act on the active surface — the most recently opened, focused, or explicitly targeted surface, whatever its kind (a background process can't be swiped). Specifying a surface switches the active surface for the steps that follow. App surfaces use the object form ({ "app": … }).
   */
  surface?: SurfaceByBrowserEngine8 | BrowserSurface12 | AppSurface9;
}
/**
 * A pixel coordinate on the surface, measured from its top-left corner (0, 0).
 */
export interface Point {
  /**
   * Horizontal position in pixels from the left edge of the surface (the app window, or the browser viewport).
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the surface (the app window, or the browser viewport).
   */
  y: number;
}
/**
 * A pixel coordinate on the surface, measured from its top-left corner (0, 0).
 */
export interface Point1 {
  /**
   * Horizontal position in pixels from the left edge of the surface (the app window, or the browser viewport).
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the surface (the app window, or the browser viewport).
   */
  y: number;
}
export interface BrowserSurface12 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector24;
  tab?: WindowTabSelector25;
}
export interface ByCriteria33 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria34 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface9 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector9;
}
export interface ByCriteria35 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface Common21 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep21;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep21;
  if?: Condition126;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition127 | Assertion21[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting84[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting85[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting86[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting87[];
  location?: SourceLocation21;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep21 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep21`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep21 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep21`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion21 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry84 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry85 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry86 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry87 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation21 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface Wait {
  wait: Wait1;
  [k: string]: unknown;
}
export interface Common22 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep22;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep22;
  if?: Condition132;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition133 | Assertion22[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting88[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting89[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting90[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting91[];
  location?: SourceLocation22;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep22 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep22`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep22 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep22`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion22 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry88 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry89 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry90 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry91 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation22 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface Annotate {
  annotate: Annotate1;
  [k: string]: unknown;
}
export interface AnnotateFields {
  /**
   * Annotations to draw. Give an annotation an `id` to update or clear it later.
   */
  add?: Annotation1[];
  /**
   * Changes to annotations that are already on screen, matched by `id`. Each entry replaces the annotation with that id.
   */
  update?: IdentifiedAnnotation[];
  /**
   * Annotations to remove. `true` clears every annotation; a list of ids clears just those.
   */
  clear?: ClearAll | ClearById;
}
export interface AnnotationFields1 {
  /**
   * Draw a box around the target.
   */
  outline?: TargetByElementSimple6 | TargetByElementDetailed7 | TargetByPosition6;
  /**
   * Point an arrow at the target.
   */
  arrow?: TargetByElementSimple7 | TargetByElementDetailed8 | TargetByPosition7;
  /**
   * Mark the target with a small numbered or lettered marker. Set the marker's characters with `label`.
   */
  badge?: TargetByElementSimple8 | TargetByElementDetailed9 | TargetByPosition8;
  /**
   * Label the target with a text box and a leader line. Set the text with `label`.
   */
  callout?: TargetByElementSimple9 | TargetByElementDetailed10 | TargetByPosition9;
  /**
   * Obscure the target to redact sensitive information. Pair with `all` to redact every match rather than the first.
   */
  blur?: TargetByElementSimple10 | TargetByElementDetailed11 | TargetByPosition10;
  /**
   * Place a standalone text box. Set the text with `label`.
   */
  text?: TargetByElementSimple11 | TargetByElementDetailed12 | TargetByPosition11;
  /**
   * Text to display. Required by `badge`, `callout`, and `text`; ignored by the other types.
   */
  label?: string;
  /**
   * Handle for this annotation, so a later `annotate` step can update or clear it. Only meaningful for annotations added by an `annotate` step; ignored on screenshot annotations, which live only for the capture.
   */
  id?: string;
  style?: AnnotationStyle1;
  /**
   * Where to place the annotation relative to its target. Accepts a named region, an absolute point, or an offset that nudges the default placement.
   */
  position?: NamedRegion13 | AnnotationPoint13 | AnnotationOffset1;
  /**
   * If `true`, the annotation follows its element as the page scrolls or reflows. Applies to recordings; inert in still screenshots, which capture a single moment.
   */
  track?: boolean;
  transition?: AnnotationTransition1;
  /**
   * Milliseconds to display the annotation before it clears itself. Omit to display it until an `annotate` step clears it. Applies to recordings; inert in still screenshots.
   */
  duration?: number;
  /**
   * If `true`, annotates every element matching the target instead of only the first. Most useful with `blur`, where redacting only the first match can leave sensitive content visible.
   */
  all?: boolean;
}
export interface ElementFindingFields7 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText21;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage21;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText21 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition6 {
  position: NamedRegion7 | AnnotationPoint7;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint7 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields8 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText22;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage22;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText22 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition7 {
  position: NamedRegion8 | AnnotationPoint8;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint8 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields9 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText23;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage23;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText23 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition8 {
  position: NamedRegion9 | AnnotationPoint9;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint9 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields10 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText24;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage24;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText24 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition9 {
  position: NamedRegion10 | AnnotationPoint10;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint10 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields11 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText25;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage25;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText25 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition10 {
  position: NamedRegion11 | AnnotationPoint11;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint11 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields12 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText26;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage26;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText26 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition11 {
  position: NamedRegion12 | AnnotationPoint12;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint12 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
/**
 * Visual overrides for this annotation. Anything unset falls back to the resolved `annotationDefaults` theme (test, then spec, then config), then to the built-in theme.
 */
export interface AnnotationStyle1 {
  /**
   * Foreground color — strokes, arrowheads, and text (hex, rgb, or named color).
   */
  color?: string;
  /**
   * Background color for text-bearing annotations (hex, rgb, or named color). Use `transparent` for none.
   */
  background?: string;
  /**
   * Line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Font size in pixels.
   */
  fontSize?: number;
  /**
   * Font family. Falls back through the list as in CSS.
   */
  fontFamily?: string;
  /**
   * Opacity, from 0 (invisible) to 1 (opaque).
   */
  opacity?: number;
  /**
   * Corner radius in pixels, for boxes and text backgrounds.
   */
  radius?: number;
  /**
   * Padding in pixels inside text boxes, and between an outline and its element.
   */
  padding?: number;
  /**
   * Maximum width in pixels for text before it wraps.
   */
  maxWidth?: number;
  /**
   * Blur strength. Higher values obscure more.
   */
  intensity?: number;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint13 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
/**
 * A nudge in pixels from the annotation's default placement.
 */
export interface AnnotationOffset1 {
  /**
   * Pixels to shift the annotation by.
   */
  offset: {
    /**
     * Pixels to shift right. Negative values shift left.
     */
    x: number;
    /**
     * Pixels to shift down. Negative values shift up.
     */
    y: number;
  };
}
/**
 * How the annotation enters and leaves. Applies to recordings; inert in still screenshots, which render the settled state.
 */
export interface AnnotationTransition1 {
  /**
   * How the annotation appears. Use `none` for annotations that must never reveal what they cover — a `blur` that fades in shows the sensitive content underneath while it does.
   */
  enter?: "none" | "fade" | "pop" | "draw";
  /**
   * How the annotation disappears.
   */
  exit?: "none" | "fade";
  /**
   * Length of the enter and exit animations, in milliseconds.
   */
  durationMs?: number;
}
export interface AnnotationFields2 {
  /**
   * Draw a box around the target.
   */
  outline?: TargetByElementSimple12 | TargetByElementDetailed13 | TargetByPosition12;
  /**
   * Point an arrow at the target.
   */
  arrow?: TargetByElementSimple13 | TargetByElementDetailed14 | TargetByPosition13;
  /**
   * Mark the target with a small numbered or lettered marker. Set the marker's characters with `label`.
   */
  badge?: TargetByElementSimple14 | TargetByElementDetailed15 | TargetByPosition14;
  /**
   * Label the target with a text box and a leader line. Set the text with `label`.
   */
  callout?: TargetByElementSimple15 | TargetByElementDetailed16 | TargetByPosition15;
  /**
   * Obscure the target to redact sensitive information. Pair with `all` to redact every match rather than the first.
   */
  blur?: TargetByElementSimple16 | TargetByElementDetailed17 | TargetByPosition16;
  /**
   * Place a standalone text box. Set the text with `label`.
   */
  text?: TargetByElementSimple17 | TargetByElementDetailed18 | TargetByPosition17;
  /**
   * Text to display. Required by `badge`, `callout`, and `text`; ignored by the other types.
   */
  label?: string;
  /**
   * Handle for this annotation, so a later `annotate` step can update or clear it. Only meaningful for annotations added by an `annotate` step; ignored on screenshot annotations, which live only for the capture.
   */
  id?: string;
  style?: AnnotationStyle2;
  /**
   * Where to place the annotation relative to its target. Accepts a named region, an absolute point, or an offset that nudges the default placement.
   */
  position?: NamedRegion20 | AnnotationPoint20 | AnnotationOffset2;
  /**
   * If `true`, the annotation follows its element as the page scrolls or reflows. Applies to recordings; inert in still screenshots, which capture a single moment.
   */
  track?: boolean;
  transition?: AnnotationTransition2;
  /**
   * Milliseconds to display the annotation before it clears itself. Omit to display it until an `annotate` step clears it. Applies to recordings; inert in still screenshots.
   */
  duration?: number;
  /**
   * If `true`, annotates every element matching the target instead of only the first. Most useful with `blur`, where redacting only the first match can leave sensitive content visible.
   */
  all?: boolean;
}
export interface ElementFindingFields13 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText27;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage27;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText27 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition12 {
  position: NamedRegion14 | AnnotationPoint14;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint14 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields14 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText28;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage28;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText28 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition13 {
  position: NamedRegion15 | AnnotationPoint15;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint15 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields15 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText29;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage29;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText29 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition14 {
  position: NamedRegion16 | AnnotationPoint16;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint16 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields16 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText30;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage30;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText30 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition15 {
  position: NamedRegion17 | AnnotationPoint17;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint17 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields17 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText31;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage31;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText31 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition16 {
  position: NamedRegion18 | AnnotationPoint18;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint18 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
export interface ElementFindingFields18 {
  /**
   * Selector of the element to annotate. Browser surfaces only.
   */
  selector?: string;
  /**
   * Display text of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText32;
  /**
   * ID attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementId?: string;
  /**
   * data-testid attribute of the element to annotate. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementTestId?: string;
  /**
   * Class or array of classes that the element must have. Each class supports exact match or regex pattern using /pattern/ syntax. Element must have all specified classes. Browser surfaces only.
   */
  elementClass?: string | string[];
  /**
   * Object of attribute key-value pairs that the element must have. Values can be strings (supporting /pattern/ regex), numbers, or booleans. Boolean true matches attribute presence, false matches absence.
   */
  elementAttribute?: {
    [k: string]: boolean | number | string;
  };
  elementImage?: ElementImage32;
  /**
   * Computed accessible name of the element per ARIA specification. Supports exact match or regex pattern using /pattern/ syntax.
   */
  elementAria?: string;
  /**
   * Max duration in milliseconds to wait for the element to exist. `0` checks once.
   */
  timeout?: number;
}
export interface SemanticMatchElementText32 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
/**
 * A fixed spot in the capture, for annotations that aren't anchored to an element.
 */
export interface TargetByPosition17 {
  position: NamedRegion19 | AnnotationPoint19;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint19 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
/**
 * Visual overrides for this annotation. Anything unset falls back to the resolved `annotationDefaults` theme (test, then spec, then config), then to the built-in theme.
 */
export interface AnnotationStyle2 {
  /**
   * Foreground color — strokes, arrowheads, and text (hex, rgb, or named color).
   */
  color?: string;
  /**
   * Background color for text-bearing annotations (hex, rgb, or named color). Use `transparent` for none.
   */
  background?: string;
  /**
   * Line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Font size in pixels.
   */
  fontSize?: number;
  /**
   * Font family. Falls back through the list as in CSS.
   */
  fontFamily?: string;
  /**
   * Opacity, from 0 (invisible) to 1 (opaque).
   */
  opacity?: number;
  /**
   * Corner radius in pixels, for boxes and text backgrounds.
   */
  radius?: number;
  /**
   * Padding in pixels inside text boxes, and between an outline and its element.
   */
  padding?: number;
  /**
   * Maximum width in pixels for text before it wraps.
   */
  maxWidth?: number;
  /**
   * Blur strength. Higher values obscure more.
   */
  intensity?: number;
}
/**
 * An absolute coordinate in the capture, in pixels from the top-left.
 */
export interface AnnotationPoint20 {
  /**
   * Horizontal position in pixels from the left edge of the capture.
   */
  x: number;
  /**
   * Vertical position in pixels from the top edge of the capture.
   */
  y: number;
}
/**
 * A nudge in pixels from the annotation's default placement.
 */
export interface AnnotationOffset2 {
  /**
   * Pixels to shift the annotation by.
   */
  offset: {
    /**
     * Pixels to shift right. Negative values shift left.
     */
    x: number;
    /**
     * Pixels to shift down. Negative values shift up.
     */
    y: number;
  };
}
/**
 * How the annotation enters and leaves. Applies to recordings; inert in still screenshots, which render the settled state.
 */
export interface AnnotationTransition2 {
  /**
   * How the annotation appears. Use `none` for annotations that must never reveal what they cover — a `blur` that fades in shows the sensitive content underneath while it does.
   */
  enter?: "none" | "fade" | "pop" | "draw";
  /**
   * How the annotation disappears.
   */
  exit?: "none" | "fade";
  /**
   * Length of the enter and exit animations, in milliseconds.
   */
  durationMs?: number;
}
export interface IdIsRequiredForUpdates {
  [k: string]: unknown;
}
export interface Common23 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep23;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep23;
  if?: Condition138;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition139 | Assertion23[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting92[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting93[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting94[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting95[];
  location?: SourceLocation23;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep23 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep23`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep23 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep23`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion23 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry92 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry93 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry94 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry95 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation23 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface Upload {
  upload: UploadFilesDetailed;
  [k: string]: unknown;
}
export interface BrowserSurface13 {
  /**
   * Browser engine. Selects the browser surface with that engine (or the one named by `name`). A goTo step opens the browser if it isn't already open — you can also open one explicitly with `startSurface`; other steps require it to already be open.
   */
  browser: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Name of the browser surface. Defaults to the engine name (the context's default browser registers under its engine). Assign distinct names to drive multiple browsers at once, including several of the same engine.
   */
  name?: string;
  window?: WindowTabSelector26;
  tab?: WindowTabSelector27;
}
export interface ByCriteria36 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface ByCriteria37 {
  /**
   * Name assigned when the window/tab was opened.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Page title to match. Substring, or /regex/.
   */
  title?: string;
  /**
   * Page URL to match. Substring, or /regex/.
   */
  url?: string;
}
export interface AppSurface10 {
  /**
   * Name of an app surface opened by `startSurface` (its `name`, or the default derived from the app identifier).
   */
  app: string;
  window?: AppWindowSelector10;
}
export interface ByCriteria38 {
  /**
   * Assigned window name.
   */
  name?: string;
  /**
   * Index in creation order. Negative counts from the end.
   */
  index?: number;
  /**
   * Window title to match. Substring, or /regex/.
   */
  title?: string;
}
export interface SemanticMatchElementText33 {
  /**
   * A statement the element's text must entail. A decision model judges each element the other finding fields narrow to, and the first whose text entails it matches. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface Common24 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep24;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep24;
  if?: Condition144;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition145 | Assertion24[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting96[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting97[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting98[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting99[];
  location?: SourceLocation24;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep24 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep24`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep24 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep24`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion24 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry96 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry97 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry98 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry99 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation24 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface SaveState {
  saveState: SaveState1;
  [k: string]: unknown;
}
export interface SaveStateDetailed {
  path: StateFilePath1;
  directory?: DirectoryPath2;
  overwrite?: OverwriteExistingFile1;
}
export interface Common25 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep25;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep25;
  if?: Condition150;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition151 | Assertion25[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting100[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting101[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting102[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting103[];
  location?: SourceLocation25;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep25 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep25`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep25 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep25`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion25 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry100 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry101 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry102 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry103 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation25 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface IncludeSteps {
  includeSteps: IncludeSteps1;
  [k: string]: unknown;
}
export interface IncludeStepsDetailed {
  path: SpecFilePath1;
  /**
   * ID of the test whose steps to include. Required when the file has more than one test.
   */
  testId?: string;
  /**
   * Values for `$$with.<key>` references in the included steps. A reference that is the whole string keeps the value's type; one inside a longer string is spliced in as text. Each key must be used, and each reference must have a value. A value can hold `$VAR` or `$$matrix.<key>`.
   */
  with?: {
    [k: string]: string | number | boolean;
  };
}
export interface Common26 {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * ID of the step.
   */
  stepId?: string;
  /**
   * Description of the step.
   */
  description?: string;
  /**
   * The line this step speaks and captions inside a recording span with `captions` or `voiceover`. Overrides the sentence detected from prose. Outside a recording span, does nothing. Not taken from `description`.
   */
  caption?: string;
  /**
   * Whether or not the step may be unsafe. Unsafe steps may perform actions that could modify the system or environment in unexpected ways. Unsafe steps are only performed within Docker containers or if unsafe steps are enabled with the `allowUnsafeSteps` config property or the `--allow-unsafe` flag.
   */
  unsafe?: boolean;
  outputs?: OutputsStep26;
  /**
   * Outcome of this step. Doc Detective populates it. You never set it yourself.
   */
  result?: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * Why this step had its outcome. Doc Detective populates it. You never set it yourself.
   */
  resultDescription?: string;
  /**
   * What kind of failure this was, present only when `result` is `FAIL`. `environment` means the network, the browser session, or the page load failed. `drift` means the element wasn't found, but similar ones were, so the page probably changed. `assertion` means anything else. Doc Detective populates it. You never set it yourself.
   */
  resultCode?: "environment" | "drift" | "assertion";
  /**
   * A suggested fix for a failed step, such as the closest elements to one a `find` couldn't locate. Present only when Doc Detective has a suggestion. Doc Detective populates it. You never set it yourself.
   */
  resultHint?: string;
  variables?: VariablesStep26;
  if?: Condition156;
  /**
   * Assertions for this step. As authored input, a custom condition expression (or array of expressions, combined with logical AND). In a test result, the runner replaces this with the array of articulated assertion records it evaluated (implicit then custom).
   */
  assertions?: Condition157 | Assertion26[];
  /**
   * Routing entries evaluated when this step passes. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onPass?: StepRouting104[];
  /**
   * Routing entries evaluated when this step fails. The first entry whose `if` matches applies; the default when none is set stops the test. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onFail?: StepRouting105[];
  /**
   * Routing entries evaluated when this step produces a warning. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`.
   */
  onWarning?: StepRouting106[];
  /**
   * Routing entries evaluated when this step is SKIPPED: its action ran and reported SKIPPED (such as `wait: false`), or it was skipped before running because its `if` was false or it's an unsafe step that isn't allowed. A step skipped because an earlier step stopped the test fires no handler. The first entry whose `if` matches applies. Each entry is one of `continue`, `stop: "test"`, `retry`, or `goToStep`. `retry` re-runs only a step whose action ran and reported SKIPPED. For a step skipped before running, `retry` entries are passed over and the next matching entry applies.
   */
  onSkip?: StepRouting107[];
  location?: SourceLocation26;
  /**
   * Path, relative to the run's artifact directory (the report's `runDir`), of the screenshot captured automatically after this step. Always a non-empty, forward-slash, relative path. Present only in test results, when the test's `autoScreenshot` setting is on and the capture succeeded. To turn automatic screenshots off, set `autoScreenshot` on the test, spec, or config, not on a step. This is system-populated metadata and should not be set manually.
   */
  autoScreenshotPath?: string;
  /**
   * Total number of times this step ran (the initial attempt plus retries) when a routing `retry` action re-ran it. Present only in test results, and only when the step was retried at least once (so the value is always >= 2). The routing entry's `retry.limit` caps the retries. Not the same as the config and context `retries` field, which re-runs a whole context on a new session. This is system-populated metadata and should not be set manually.
   */
  attempts?: number;
  /**
   * Which visit of this step produced this report, when a routing goToStep re-ran it (the first visit omits this field). Present only in test results; system-populated.
   */
  visit?: number;
  /**
   * Wall-clock duration of this step in milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's elapsed time — the attempt the reported `result` describes — not the sum across attempts. A step that was skipped or never executed reports `0`. Distinct from the `duration` input that some actions accept (for example a `click`'s press duration). Present only in test results; system-populated.
   */
  durationMs?: number;
  /**
   * When this step started, as an ISO 8601 UTC timestamp with milliseconds. When a routing `retry` action re-ran the step, this is the FINAL attempt's start, matching `durationMs`. Absent for a step that was skipped or never executed. Present only in test results; system-populated.
   */
  startedAt?: string;
  [k: string]: unknown;
}
/**
 * The values this step produced, keyed by name, such as `exitCode` or `stdio`. Present only in test results. Doc Detective populates it, and a value set in a spec does nothing. To keep a value for later steps, capture it with `variables`.
 */
export interface OutputsStep26 {
  /**
   * A value the step produced, which can be any type.
   *
   * This interface was referenced by `OutputsStep26`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: {
    [k: string]: unknown;
  };
}
/**
 * Environment variables to set from user-defined expressions.
 */
export interface VariablesStep26 {
  /**
   * Runtime expression for a user-defined output value.
   *
   * This interface was referenced by `VariablesStep26`'s JSON-Schema definition
   * via the `patternProperty` "^[A-Za-z0-9_]+$".
   */
  [k: string]: string;
}
/**
 * An articulated assertion record produced by the runner for a step result. Each record names a single verification check, whether it passed, and the values it compared. The step's result is the roll-up of its assertion results (FAIL > WARNING > all-SKIPPED > PASS). System-populated; appears in test results, not in authored specs.
 */
export interface Assertion26 {
  /**
   * Human-readable articulation of the check, e.g. `exitCode in [0]`.
   */
  statement: string;
  /**
   * Who defined the assertion: `implicit` (runner-defined) or `custom` (user-defined).
   */
  source: "implicit" | "custom";
  /**
   * Outcome of evaluating the assertion.
   */
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /**
   * `true` when the check is `SKIPPED` because it couldn't run on this machine, such as a semantic match with no decision model, rather than because an earlier check failed. A test with such a check doesn't renew its verification date.
   */
  unavailable?: true;
}
/**
 * Retry the current step.
 */
export interface Retry104 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry105 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry106 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Retry the current step.
 */
export interface Retry107 {
  /**
   * Maximum number of retries — re-runs after the first attempt. A step that still fails after `limit` retries (so `limit + 1` total runs) falls through to the next matching handler entry or the status default. The step's `attempts` result field reports how many times it ran. Not the same as the config and context `retries` field, which re-runs a whole context on a new session.
   */
  limit: number;
  /**
   * Delay in milliseconds before each retry.
   */
  delay?: number;
  /**
   * Backoff strategy applied to the delay between retries.
   */
  backoff?: "fixed" | "exponential";
}
/**
 * Source location where this step was detected in the original file. This is system-populated metadata and should not be set manually.
 */
export interface SourceLocation26 {
  /**
   * 1-indexed line number in the source file where the step was detected.
   */
  line: number;
  /**
   * 0-indexed character offset from the start of the source file where the step begins.
   */
  startIndex: number;
  /**
   * 0-indexed character offset from the start of the source file where the step ends (exclusive).
   */
  endIndex: number;
  /**
   * Absolute path of the file that holds the step, present when it came from an included file rather than the spec's `contentPath`. `line`, `startIndex`, and `endIndex` then refer to this file.
   */
  file?: string;
}
export interface LoadState {
  loadState: LoadState1;
  [k: string]: unknown;
}
export interface LoadStateDetailed {
  path: StateFilePath3;
  directory?: DirectoryPath3;
}
