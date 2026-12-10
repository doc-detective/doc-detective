/* eslint-disable */
/**
 * Auto-generated from includeSteps_v3.schema.json
 * Do not edit manually
 */

/**
 * Put the steps of a test from another spec file here, as if they were typed in this place. Only the test's `steps` come along. In the included steps, `$$with.<key>` takes its value from `with`.
 */
export type IncludeSteps = SpecFilePath | IncludeStepsDetailed;
/**
 * Path of a spec file ending in `.json`, `.yaml`, or `.yml`. A relative path resolves against the file that names it, or the working directory with `relativePathBase: "cwd"`. The file must hold one test, or use the object form to name one.
 */
export type SpecFilePath = string;
/**
 * Path of a spec file ending in `.json`, `.yaml`, or `.yml`. A relative path resolves against the file that names it, or the working directory with `relativePathBase: "cwd"`.
 */
export type SpecFilePath1 = string;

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
