// `includeSteps` (ADR 01267): detection replaces each `includeSteps` step with
// the steps of the test it names, so everything after detection sees ordinary
// steps.

import fs from "node:fs";
import path from "node:path";
import { validate } from "../common/src/validate.js";
import { getLineNumber, getLineStarts } from "../common/src/textUtils.js";
import { matrixReferences, substituteMatrix } from "../common/src/matrix.js";
import { stepActions } from "../common/src/stepActions.js";
import { parseFileContent, reason, resolvePaths } from "./files.js";
import { andList, orList, summarizeSchemaErrors, warnIfV2 } from "./utils.js";
import { requireYaml } from "./lazyYaml.js";

type Location = { line: number; startIndex: number; endIndex: number };

// Each step's place in a JSON or YAML spec's text, by test and step index.
export function stepLocations(rawContent: string, tests: any[]): Map<number, Map<number, Location>> {
  const locations = new Map<number, Map<number, Location>>();
  try {
    const yaml = requireYaml();
    const testsNode = yaml.parseDocument(rawContent).get("tests", true);
    if (!testsNode || !yaml.isSeq(testsNode)) return locations;
    const lineStarts = getLineStarts(rawContent);
    for (let t = 0; t < testsNode.items.length; t++) {
      const testNode = testsNode.get(t, true);
      if (!testNode || !yaml.isMap(testNode)) continue;
      const stepsNode = testNode.get("steps", true);
      if (!stepsNode || !yaml.isSeq(stepsNode) || !tests[t]?.steps) continue;
      const testMap = new Map<number, Location>();
      for (let s = 0; s < stepsNode.items.length && s < tests[t].steps.length; s++) {
        const range = (stepsNode.items[s] as any)?.range;
        if (range) testMap.set(s, { line: getLineNumber(rawContent, range[0], lineStarts), startIndex: range[0], endIndex: range[1] });
      }
      if (testMap.size > 0) locations.set(t, testMap);
    }
  } catch {}
  return locations;
}

const isInclude = (step: any) => step && typeof step === "object" && "includeSteps" in step;

function mark(step: any, name: string, value: any) {
  Object.defineProperty(step, name, { value, enumerable: false, writable: true, configurable: true });
}

const handlers = ["onPass", "onFail", "onWarning", "onSkip"];

// Rename `$$steps.<id>` references anywhere in a value.
function renameReferences(value: any, renames: Map<string, string>, pattern: RegExp): any {
  if (Array.isArray(value)) return value.map((item) => renameReferences(item, renames, pattern));
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) value[key] = renameReferences(value[key], renames, pattern);
    return value;
  }
  if (typeof value !== "string") return value;
  return value.replace(pattern, (_match, id: string) => `$$steps.${renames.get(id)}`);
}

// Rename step IDs by `renames` (old → new) in steps' routing targets and
// `$$steps.<id>` references, all at once, so one rename can't feed another.
// It edits the steps in place, so pass copies: here, the block resolvePaths made.
function applyRenames(steps: any[], renames: Map<string, string>, routingOnly = false) {
  if (!renames.size) return;
  // Longest first, so `a-2` isn't read as `a` followed by `-2`.
  const ids = [...renames.keys()].sort((x, y) => y.length - x.length);
  const escaped = ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const pattern = new RegExp(`\\$\\$steps\\.(${escaped})(?![\\w\\-~])`, "g");
  steps.forEach((step, s) => {
    if (!routingOnly) steps[s] = renameReferences(step, renames, pattern);
    for (const key of handlers) {
      for (const entry of [].concat(steps[s]?.[key] ?? []) as any[]) {
        // Trimmed, as the runner reads it.
        const target = typeof entry?.goToStep === "string" ? entry.goToStep.trim() : undefined;
        if (target !== undefined && renames.has(target)) entry.goToStep = renames.get(target);
      }
    }
  });
}

// `included` collects the tests a spec's includes name, kept only if all succeed.
// `next` is each ID's lowest suffix that `used` might not have yet.
type Context = { config: any; contentPath: string; used: Set<string>; included: Set<string>; next: Map<string, number> };

/**
 * A test's identity: its file's real path, so a symlink names the same test,
 * and its index in that file.
 */
export function testKey(file: string, index: number): string {
  let real = path.resolve(file);
  try {
    real = fs.realpathSync.native(real);
  } catch {}
  return `${real}#${index}`;
}

/**
 * Expand the `includeSteps` steps of every test in a detected spec, in place.
 * Returns one `tests[<i>]: <reason>` line per test that couldn't be expanded.
 */
export async function expandIncludeSteps(config: any, spec: any, file: string): Promise<string[]> {
  const problems: string[] = [];
  const contentPath = path.resolve(file);
  const included = new Set<string>();
  for (const [t, test] of (spec.tests ?? []).entries()) {
    if (!Array.isArray(test?.steps) || !test.steps.some(isInclude)) continue;
    // A `$$with` test runs only where it's included, and each include expands
    // it from its file with values, so expanding it here could only fail.
    if (matrixReferences(test.steps, "with").size) continue;
    // The test's own step IDs never change, so they're taken first.
    const used = new Set<string>(test.steps.map((step: any) => step?.stepId).filter(Boolean));
    const chain = [{ key: testKey(contentPath, t), label: `${path.basename(file)}#${test.testId ?? t}` }];
    try {
      test.steps = (await expandSteps({ config, contentPath, used, included, next: new Map() }, test.steps, chain)).steps;
    } catch (error: any) {
      problems.push(`tests[${t}]: ${error.message}`);
    }
  }
  // An invalid spec doesn't run, so its includes don't count.
  if (!problems.length && included.size) {
    if (!config._includedTests) Object.defineProperty(config, "_includedTests", { value: new Set(), enumerable: false });
    for (const key of included) config._includedTests.add(key);
    // Every file the chain read, outer ones included, which expansion
    // otherwise leaves no trace of. Affected selection reads it (ADR 01295).
    spec._includedFiles = [...new Set([...included].map((key) => key.replace(/#\d+$/, "")))];
  }
  return problems;
}

type Expanded = { steps: any[]; renames: Map<string, string> };

// `own` holds the IDs of the included copy being expanded. After a nested
// include renames a step, that copy's later references and all its routing
// follow it, unless the copy has a step with the old ID itself, or an earlier
// nested rename already gave a reference that ID. The test's own steps never
// follow.
async function expandSteps(
  context: Context,
  steps: any[],
  chain: { key: string; label: string }[],
  own?: Set<string>
): Promise<Expanded> {
  const out: any[] = [];
  const renames = new Map<string, string>();
  const claimed = new Set<string>();
  for (const [i, step] of steps.entries()) {
    // The schema's oneOf passes a step whose other action has a bad value, and
    // expansion would drop that action, so check the keys themselves.
    const other = isInclude(step) && stepActions.find((action) => action !== "includeSteps" && action in step);
    if (other) {
      throw new Error(`Couldn't include steps: a step can only have one action, but this one sets \`includeSteps\` and \`${other}\`.`);
    }
    if (!isInclude(step)) {
      out.push(step);
      continue;
    }
    const included = await includeOne(context, step, chain);
    out.push(...included.steps);
    if (!own) continue;
    const followed = new Map([...included.renames].filter(([from]) => !own.has(from) && !claimed.has(from)));
    applyRenames(steps.slice(i + 1), followed);
    applyRenames(steps.slice(0, i), followed, true);
    for (const [from, to] of followed) {
      renames.set(from, to);
      claimed.add(to);
    }
  }
  return { steps: out, renames };
}

async function includeOne(context: Context, step: any, chain: { key: string; label: string }[]): Promise<Expanded> {
  const { config, contentPath, used } = context;
  const options = typeof step.includeSteps === "string" ? { path: step.includeSteps } : step.includeSteps;
  const file = path.resolve(options.path);
  const fail = (reason: string) => new Error(`Couldn't include steps from \`${file}\`: ${reason}`);
  const asSpec = (test: any) =>
    validate({ schemaKey: "spec_v3", object: { tests: [test] }, addDefaults: false, structuredErrors: true });
  const invalid = (validation: any, object: any) => summarizeSchemaErrors(validation.errorObjects, object, "spec_v3");

  // One read serves both the parse and the step locations, so they can't disagree.
  let raw: string;
  try {
    raw = await fs.promises.readFile(file, "utf8");
  } catch (error: any) {
    throw new Error(`Couldn't read ${file}${error.code === "ENOENT" ? ": the file doesn't exist." : reason(error.message)}`);
  }
  const source: any = parseFileContent(raw, file, { throwOnError: true });
  if (!source || typeof source !== "object" || !Array.isArray(source.tests)) {
    const validation = validate({ schemaKey: "spec_v3", object: source, addDefaults: false, structuredErrors: true });
    throw fail(`it isn't a valid spec. ${invalid(validation, source)}`);
  }
  const tests: any[] = source.tests;
  let index = 0;
  if (options.testId !== undefined) {
    index = tests.findIndex((test) => test?.testId === options.testId);
    if (index < 0) throw fail(`no test has the \`testId\` \`${options.testId}\`.`);
  } else if (tests.length !== 1) {
    const ids = tests.map((test) => test?.testId).filter(Boolean);
    throw fail(
      ids.length === tests.length
        ? `it has ${tests.length} tests. Set \`testId\` to ${orList(ids.map((id) => `\`${id}\``))}.`
        : `it has ${tests.length} tests. Give the one to include a \`testId\`, and set \`testId\` to it.`
    );
  }
  const entry = { key: testKey(file, index), label: `${path.basename(file)}#${tests[index]?.testId ?? index}` };
  const repeat = chain.findIndex((link) => link.key === entry.key);
  if (repeat >= 0) {
    const labels = [...chain.slice(repeat), entry].map((link) => `\`${link.label}\``);
    throw fail(`it includes itself (${labels.join(" → ")}).`);
  }

  // `with` fills `$$with` in this test's steps, and nowhere else.
  const written = tests[index];
  const values = options.with ?? {};
  const references = matrixReferences(written?.steps, "with");
  const tick = (keys: string[], prefix = "") => andList(keys.map((key) => `\`${prefix}${key}\``));
  const missing = [...references].filter((key) => !Object.hasOwn(values, key));
  const unused = Object.keys(values).filter((key) => !references.has(key));
  const keyProblems = [
    missing.length &&
      `${tick(missing, "$$with.")} ${missing.length > 1 ? "have" : "has"} no value. Add ${tick(missing)} to \`with\`.`,
    unused.length && `\`with\` ${unused.length > 1 ? "keys" : "key"} ${tick(unused)} ${unused.length > 1 ? "aren't" : "isn't"} used.`,
  ].filter(Boolean);
  if (keyProblems.length) throw fail(keyProblems.join(" "));
  const substituted = { ...written, steps: substituteMatrix(written?.steps, values, "with") };

  // A `$$with` placeholder can fail a field's format until it's filled, so the
  // filled test decides. The test as written says whose mistake it is: the
  // values', when it fails only where a placeholder sits.
  const validation = asSpec(substituted);
  if (!validation.valid) {
    const writtenSpec = { tests: [structuredClone(written)] };
    const asWritten = asSpec(writtenSpec.tests[0]);
    const atPlaceholder = (error: any) => {
      const value = error.instancePath
        .split("/")
        .slice(1)
        .reduce((node: any, key: string) => node?.[key.replace(/~1/g, "/").replace(/~0/g, "~")], writtenSpec);
      return JSON.stringify(value ?? "").includes("$$with.");
    };
    throw fail(
      asWritten.valid || (asWritten.errorObjects ?? []).every(atPlaceholder)
        ? `with these \`with\` values, ${invalid(validation, { tests: [substituted] })}`
        : `it isn't a valid spec. ${invalid(validation, { tests: [substituted] })}`
    );
  }
  // An included v2 test upgrades like any other authored input, so it warns too.
  warnIfV2(validation);
  const holder = await resolvePaths({
    config,
    object: { tests: [{ steps: validation.object.tests[0].steps }] },
    // The folder, so a symlinked spec's paths resolve beside the link.
    filePath: path.dirname(file) + path.sep,
    objectType: "spec",
  });
  const block: any[] = holder.tests[0].steps;

  const locations = stepLocations(raw, tests).get(index);
  block.forEach((included, s) => {
    const location = locations?.get(s);
    if (location) included.location = file === contentPath ? location : { ...location, file };
  });

  // An ID the test already has gets the next suffix that neither the test nor
  // this copy uses, on every step of this copy that has it, so a run reads
  // and routes them as it would the steps as written. References follow.
  const ownIds = new Set<string>(block.map((included) => included?.stepId).filter(Boolean));
  const renames = new Map<string, string>();
  for (const id of ownIds) {
    if (!used.has(id)) continue;
    let suffix = context.next.get(id) ?? 2;
    while (used.has(`${id}-${suffix}`)) suffix++;
    context.next.set(id, suffix);
    while (used.has(`${id}-${suffix}`) || ownIds.has(`${id}-${suffix}`)) suffix++;
    used.add(`${id}-${suffix}`);
    renames.set(id, `${id}-${suffix}`);
  }
  for (const id of ownIds) used.add(renames.get(id) ?? id);
  for (const included of block) if (renames.has(included?.stepId)) included.stepId = renames.get(included.stepId);
  applyRenames(block, renames);

  // This copy's IDs as renamed: a nested rename of one of them isn't followed.
  const current = new Set<string>(block.map((included) => included?.stepId).filter(Boolean));
  let expanded: Expanded;
  try {
    expanded = await expandSteps(context, block, [...chain, entry], current);
  } catch (error: any) {
    if (!error.nested) {
      error.message += ` (included by \`${file}\`)`;
      error.nested = true;
    }
    throw error;
  }

  for (const included of expanded.steps) {
    if (step.if !== undefined) included.if = [...[].concat(step.if), ...(included.if === undefined ? [] : [].concat(included.if))];
    if (step.unsafe === true) included.unsafe = true;
    if (step._fromAfter) mark(included, "_fromAfter", true);
    // The outermost include wins: it runs last.
    if (step.location) mark(included, "_includedAt", step.location);
  }
  context.included.add(entry.key);
  return { steps: expanded.steps, renames: new Map([...renames, ...expanded.renames]) };
}
