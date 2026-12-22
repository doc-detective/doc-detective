/**
 * Computes one file's static coverage for `audit`: which procedure steps,
 * code blocks, links, and images have a step (ADR 01213). Steps come from
 * the runner's own detection, so this adds no second engine.
 */

import path from "node:path";
import type { FileType } from "../common/src/fileTypes.js";
import { collectStatements, formatOf, parseFile, type Node } from "../common/src/detect/selectors.js";
import { getLineNumber, getLineStarts } from "../common/src/textUtils.js";
import { stepActions } from "../common/src/stepActions.js";
import { findProcedures, type Source } from "./procedures.js";
import { resolveLanguage } from "../core/tests/runCodeLanguages.js";

/** Steps that check nothing, so they never cover an item. */
const NON_CHECKING = new Set(["wait", "loadVariables", "saveCookie", "loadCookie", "record", "stopRecord", "closeSurface"]);
const NAVIGATION = new Set(["goTo", "checkLink"]);
// Fence tags that aren't runCode languages but run as shell or HTTP. runCode's
// languages, and `codeLanguages` keys, count through resolveLanguage().
export const RUNNABLE_LANGUAGES = new Set(["sh", "shell", "console", "zsh", "http"]);

export type State = "hasStep" | "ignored" | "inTest" | "skipped" | "untested";

export interface Item {
  kind: "procedureStep" | "codeBlock" | "link" | "image";
  line: number;
  state: State;
  source?: Source;
  /** A procedure step's index in its file's `procedures`. A `procedure` code block outside a list has none. */
  procedure?: number;
  navigationOnly?: true;
  text?: string;
  language?: string;
  url?: string;
  src?: string;
}

/** What every spec in the audited inputs can credit, across files. */
export interface CoverageIndex {
  /** Steps by authored `stepId`. The runner derives the rest at run time. */
  stepIds: Map<string, any[]>;
  /** `goTo` and `checkLink` steps by target, through `canonicalUrl`. */
  linkTargets: Map<string, any[]>;
  /** `screenshot` steps by the absolute path they write. */
  screenshotFiles: Map<string, any[]>;
}

/** A procedure's state, rolled up from its items' states (ADR 01290). */
export type ProcedureState = "hasStep" | "inTest" | "partial" | "untested" | "ignored";

/** One list `audit` found, with its items counted by state. */
export interface Procedure {
  source: Source;
  line: number;
  state: ProcedureState;
  total: number;
  hasStep: number;
  ignored: number;
  inTest: number;
  skipped: number;
  untested: number;
  navigationOnly: number;
}

export interface FileCoverage {
  measured: boolean;
  items: Item[];
  procedures: Procedure[];
  lists: { explicit: number; tagged: number; possible: number };
  notRunnable: number;
  linksTotal: number;
  hasAuthoredStep: boolean;
}

/** A detected step. Coverage reads its `location`, `unsafe`, and action key. */
export interface AuditStep {
  location?: { startIndex?: number };
  unsafe?: boolean;
  [action: string]: any;
}

type LocatedStep = AuditStep & { location: { startIndex: number } };

export interface CoverageInput {
  content: string;
  fileType: FileType;
  filePath: string;
  /** Steps of the tests detected in this file, with their `location`. */
  steps: AuditStep[];
  /** The tests detected in this file, with their `location` and `steps`. */
  tests?: any[];
  index: CoverageIndex;
  origin?: string;
  allowUnsafe?: boolean;
  /** The config's `codeLanguages`, whose keys runCode can run. */
  codeLanguages?: Record<string, any>;
}

/**
 * An http(s) URL without its fragment or trailing slash, resolved against
 * `origin`. Null when it isn't an http(s) URL.
 */
export function canonicalUrl(url: string, origin?: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // A relative URL joins onto `origin` exactly as goTo and checkLink join
    // it: a `/` is added only when neither side has one, so `/x` and `x`
    // both stay under the origin's path.
    // A scheme-relative `//host/path` link names its own host and takes only
    // the origin's scheme, as in a browser.
    try {
      if (!origin) return null;
      parsed = url.startsWith("//")
        ? new URL(url, origin)
        : new URL(origin + (origin.endsWith("/") || url.startsWith("/") ? "" : "/") + url);
    } catch {
      return null;
    }
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  // Credentials stay, so different users' URLs never match.
  const auth = parsed.username || parsed.password ? `${parsed.username}${parsed.password ? `:${parsed.password}` : ""}@` : "";
  // Only the path loses its trailing slash. A slash in the query is part of a value.
  return `${parsed.protocol}//${auth}${parsed.host}${parsed.pathname.replace(/\/$/, "")}${parsed.search}`;
}

/** A `goTo` or `checkLink` step's target, through `canonicalUrl`. */
export function linkTargetOf(step: any, origin?: string): string | null {
  const value = step[actionOf(step) ?? ""];
  const url = typeof value === "string" ? value : value?.url;
  return typeof url === "string" ? canonicalUrl(url, value?.origin || origin) : null;
}

/** The step's action key, such as `goTo`. */
export const actionOf = (step: any): string | undefined => stepActions.find((action) => action in step);

const classesOf = (node: Node): string[] => String(node.attributes?.class ?? "").split(/\s+/).filter(Boolean);

export function computeCoverage({ content, fileType, filePath, steps, tests = [], index, origin, allowUnsafe = false, codeLanguages }: CoverageInput): FileCoverage {
  const lineStarts = getLineStarts(content);
  const lineOf = (offset: number) => getLineNumber(content, offset, lineStarts);
  const format = formatOf(fileType, filePath);

  // Inline statements only. Detected steps arrive in `steps`. Detection
  // already warned about these statements, so the warnings are dropped here.
  const statements = collectStatements({ content, fileType, filePath, detectSteps: false, warn: () => {} });
  const ignored: Array<[number, number]> = [];
  let open: number | null = null;
  for (const s of statements) {
    if (s.type === "ignoreStart") open ??= s._startIndex;
    if ((s.type === "ignoreEnd" || s.type === "testEnd") && open !== null) {
      ignored.push([open, s._endIndex]);
      open = null;
    }
  }
  if (open !== null) ignored.push([open, content.length]);
  const isIgnored = (start: number, end: number) => ignored.some(([a, b]) => start < b && a < end);
  const authored = statements
    .filter((s) => s.type === "step" && !isIgnored(s._startIndex, s._endIndex))
    .sort((a, b) => a._startIndex - b._startIndex);
  const markers = statements.filter((s) => s.type === "procedure").map((s) => s._endIndex);

  const located = steps.filter((step): step is LocatedStep => typeof step.location?.startIndex === "number");
  const stepsIn = (start: number, end: number) =>
    located.filter((step) => step.location.startIndex >= start && step.location.startIndex < end);

  // An action set to `false` disables its step.
  const counting = (own: AuditStep[]) =>
    own.filter((step) => {
      const action = actionOf(step) ?? "";
      return !NON_CHECKING.has(action) && step[action] !== false;
    });
  const running = (own: any[]) => counting(own).filter((step) => allowUnsafe || !step.unsafe);

  // A test region runs from a test statement to the next `test end`, else to
  // the next test statement or the end of the file. It counts when a step in
  // it, or in the statement's own `steps`, would run. Detection's implicit
  // whole-file test opens no region.
  const testRegions: Array<[number, number]> = [];
  const testStatements = statements.filter((s) => s.type === "testStart" || s.type === "testEnd");
  testStatements.forEach((s, i) => {
    if (s.type !== "testStart") return;
    const next = testStatements[i + 1];
    const end = !next ? content.length : next.type === "testEnd" ? next._endIndex : next._startIndex;
    // Detection sets a test's `location` from this same `collectStatements`
    // pass over the same content, so the offsets match. A test from included
    // content carries `location.file` and its own file's offsets, so it's
    // skipped here. A statement with no test (a bare `test start`, or one
    // detection skipped) has no own steps. test/audit-coverage.test.js guards
    // the match.
    const own =
      tests.find((test) => test.location?.startIndex === s._startIndex && !test.location?.file)?.steps ?? [];
    if (running([...stepsIn(s._startIndex, end), ...own]).length) testRegions.push([s._startIndex, end]);
  });
  const isInTest = (start: number, end: number) => testRegions.some(([a, b]) => start < b && a < end);

  /** The state of an item that `own` steps belong to. */
  const stateOf = (own: AuditStep[], start: number, end: number, forceIgnored = false, procedure = false): Pick<Item, "state" | "navigationOnly"> => {
    const runs = running(own);
    if (runs.length) return runs.every((step) => NAVIGATION.has(actionOf(step) ?? "")) ? { state: "hasStep", navigationOnly: true } : { state: "hasStep" };
    if (forceIgnored || isIgnored(start, end)) return { state: "ignored" };
    if (procedure && isInTest(start, end)) return { state: "inTest" };
    return { state: counting(own).length ? "skipped" : "untested" };
  };

  const items: Item[] = [];
  const lists = findProcedures(content, format, { mdx: /\.mdx$/i.test(filePath), markers });
  const tally = { explicit: 0, tagged: 0, possible: 0 };
  const procedures: Procedure[] = [];
  for (const list of lists ?? []) {
    // The list's `tagger` source is counted under the report's `tagged` key.
    tally[list.source === "tagger" ? "tagged" : list.source]++;
    const own: Item[] = list.items.map((item) => {
      const { state, navigationOnly } = stateOf(stepsIn(item.startIndex, item.endIndex), item.startIndex, item.endIndex, false, true);
      return { kind: "procedureStep", source: list.source, line: lineOf(item.startIndex), text: item.text, state, procedure: procedures.length, ...(navigationOnly && { navigationOnly }) };
    });
    for (const item of own) items.push(item);
    procedures.push(rollUp(list.source, lineOf(list.startIndex), own));
  }
  const inList = (start: number) => (lists ?? []).some((list) => start >= list.startIndex && start < list.endIndex);

  let notRunnable = 0;
  let linksTotal = 0;
  for (const node of parseFile(content, fileType, filePath, () => {})) {
    const { startIndex: start, endIndex: end } = node;
    if (node.kind === "codeBlock") {
      const classes = classesOf(node);
      const language = (node.language ?? "").toLowerCase();
      // An authored step right after the block, with only whitespace between.
      const next = authored.find((s) => s._startIndex >= end);
      const following = next && content.slice(end, next._startIndex).trim() === "" ? next : undefined;
      const id = node.attributes?.id;
      const own = [
        ...stepsIn(start, end),
        ...(following ? located.filter((step) => step.location.startIndex === following._startIndex) : []),
        ...((typeof id === "string" && index.stepIds.get(id)) || []),
      ];
      const testIgnore = /\btestIgnore\b/.test(node.meta ?? "") || classes.includes("testIgnore");
      const result = stateOf(own, start, end, testIgnore);
      if (classes.includes("procedure") && !inList(start)) {
        // As a procedure step it can be inTest, which the code-block `result` can't.
        const step = stateOf(own, start, end, testIgnore, true);
        items.push({ kind: "procedureStep", source: "explicit", line: lineOf(start), text: itemText(node), state: step.state, ...(step.navigationOnly && { navigationOnly: true }) });
      }
      if (RUNNABLE_LANGUAGES.has(language) || resolveLanguage(language, codeLanguages)) items.push({ kind: "codeBlock", language, line: lineOf(start), state: result.state });
      else notRunnable++;
    } else if (node.kind === "link" && node.url) {
      linksTotal++;
      const target = canonicalUrl(node.url, origin);
      if (!target) continue;
      // A step at the link counts only when it goes where the link does.
      const own = [
        ...stepsIn(start, end).filter((step) => NAVIGATION.has(actionOf(step) ?? "") && linkTargetOf(step, origin) === target),
        ...(index.linkTargets.get(target) ?? []),
      ];
      const { state } = stateOf(own, start, end);
      items.push({ kind: "link", url: node.url, line: lineOf(start), state });
    } else if (node.kind === "image" && node.src) {
      // A file name can hold a literal `%20`, so the path counts as written too.
      const files = canonicalUrl(node.src) ? [] : [node.src, decodePath(node.src)].map((src) => path.resolve(path.dirname(filePath), src));
      const own = [
        ...stepsIn(start, end).filter((step) => actionOf(step) === "screenshot"),
        ...files.flatMap((file) => index.screenshotFiles.get(file) ?? []),
      ];
      const { state } = stateOf(own, start, end);
      items.push({ kind: "image", src: node.src, line: lineOf(start), state });
    }
  }

  items.sort((a, b) => a.line - b.line);
  return { measured: lists !== null, items, procedures, lists: tally, notRunnable, linksTotal, hasAuthoredStep: authored.length > 0 };
}

/**
 * A list's record: its items counted by state, and its state (ADR 01290).
 * Ignored items don't count toward the state, and unsafe-skipped ones count
 * as not covered.
 */
function rollUp(source: Source, line: number, items: Item[]): Procedure {
  const record: Procedure = { source, line, state: "untested", total: items.length, hasStep: 0, ignored: 0, inTest: 0, skipped: 0, untested: 0, navigationOnly: 0 };
  for (const item of items) {
    record[item.state]++;
    if (item.navigationOnly) record.navigationOnly++;
  }
  const counted = record.total - record.ignored;
  const covered = record.hasStep + record.inTest;
  if (record.total && !counted) record.state = "ignored";
  else if (counted && record.hasStep === counted) record.state = "hasStep";
  else if (counted && covered === counted) record.state = "inTest";
  else if (covered) record.state = "partial";
  return record;
}

/** An image path with `%20` and the like decoded, or as written when an escape is malformed. */
function decodePath(src: string): string {
  try {
    return decodeURIComponent(src);
  } catch {
    return src;
  }
}

/** A code block's first line, as its item text. */
function itemText(node: Node): string {
  return (node.content ?? "").split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
}
