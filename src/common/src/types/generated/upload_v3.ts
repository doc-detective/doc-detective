/* eslint-disable */
/**
 * Auto-generated from upload_v3.schema.json
 * Do not edit manually
 */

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
  surface?: SurfaceByBrowserEngine | BrowserSurface | AppSurface;
  /**
   * Display text of the file input's label. If combined with other element finding fields, the element must match all specified criteria. An object with `semanticMatch` instead finds the element whose text means what the statement says, among the elements the other finding fields narrow to.
   */
  elementText?: string | SemanticMatchElementText;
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
  frame?: Frame;
};
export type OneFile = string;
/**
 * @minItems 1
 */
export type SeveralFiles = [string, ...string[]];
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
 * Selector of the iframe that holds the element. Use a list for nested iframes, from the outer one to the inner one. The first match is used at each level. Applies to this step only. Works only in a browser.
 */
export type Frame = OneFrame | NestedFrames;
export type OneFrame = string;
/**
 * @minItems 1
 */
export type NestedFrames = [string, ...string[]];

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
