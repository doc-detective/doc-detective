/* eslint-disable */
/**
 * Auto-generated from frame_v3.schema.json
 * Do not edit manually
 */

/**
 * Selector of the iframe that holds the element. Use a list for nested iframes, from the outer one to the inner one. The first match is used at each level. Applies to this step only. Works only in a browser.
 */
export type Frame = OneFrame | NestedFrames;
export type OneFrame = string;
/**
 * @minItems 1
 */
export type NestedFrames = [string, ...string[]];
