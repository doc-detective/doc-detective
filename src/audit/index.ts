/**
 * `doc-detective audit`: detects tests the way a run does, then reports which
 * procedure steps, code blocks, links, and images have a step. Nothing runs
 * (ADR 01213).
 */

import fs from "node:fs";
import path from "node:path";
import { loadProjectEnv, readStdinInputs, setConfig, discoverConfigPath, log } from "../utils.js";
import { setConfig as setRunConfig } from "../core/config.js";
import { detectTests } from "../core/detectTests.js";
import { maskDeep, maskString } from "../core/masking.js";
import { buildGuidance, keySyntaxes, labelOf, syntaxFor, type Guidance } from "./guidance.js";
import { canonicalUrl, computeCoverage, type CoverageIndex, type FileCoverage, type Item, type Procedure, type ProcedureState, type State } from "./coverage.js";
import { CITATIONS_DOCS, CITE_COMMAND, loadCitations, pagesOf, uncitedSpecs, type Uncited } from "../core/affected.js";

const SPEC_EXTENSIONS = new Set(["json", "yaml", "yml"]);

const extensionOf = (file: string) => path.extname(file).slice(1).toLowerCase();
const urlOf = (value: any): string | undefined => (typeof value === "string" ? value : value?.url);

/** What any spec in the inputs can credit: authored step IDs, link targets, and screenshot files. */
export function buildIndex(specs: any[], origin?: string, outputDir = "."): CoverageIndex {
  const index: CoverageIndex = { stepIds: new Map(), linkTargets: new Map(), screenshotFiles: new Map() };
  // Steps, not keys, so a match goes through the same state rules as a located step.
  const put = (map: Map<string, any[]>, key: string, step: any) => {
    const steps = map.get(key);
    if (steps) steps.push(step);
    else map.set(key, [step]);
  };
  for (const spec of specs) {
    for (const test of spec.tests ?? []) {
      for (const step of test.steps ?? []) {
        if (typeof step.stepId === "string") put(index.stepIds, step.stepId, step);
        for (const action of ["goTo", "checkLink"]) {
          const url = urlOf(step[action]);
          const target = url && canonicalUrl(url, step[action]?.origin || origin);
          if (target) put(index.linkTargets, target, step);
        }
        const shot = typeof step.screenshot === "string" ? step.screenshot : step.screenshot?.path;
        // Where the runner writes it: a relative path goes under its
        // `directory`, then `outputDir`, as in the runner's placeCapturePaths.
        if (typeof shot === "string" && !canonicalUrl(shot)) {
          put(index.screenshotFiles, path.resolve(outputDir, step.screenshot?.directory ?? "", shot), step);
        }
      }
    }
  }
  return index;
}

// Only procedure steps can be `inTest`, so only their counts carry it.
type Counts = Record<Exclude<State, "inTest">, number> & { total: number; inTest?: number };
const counts = (): Counts => ({ total: 0, hasStep: 0, ignored: 0, skipped: 0, untested: 0 });
const add = (into: Counts, item: Item) => {
  into.total++;
  into[item.state] = (into[item.state] ?? 0) + 1;
};

// Procedures by state. `navigationOnly` counts `hasStep` procedures whose every counted item is navigation-only.
type ProcedureCounts = Record<ProcedureState, number> & { total: number; navigationOnly: number };
const procedureCounts = (): ProcedureCounts => ({ total: 0, hasStep: 0, inTest: 0, partial: 0, untested: 0, ignored: 0, navigationOnly: 0 });

export interface AuditReport {
  summary: {
    procedureSteps: Counts & { inTest: number; navigationOnly: number };
    possibleProcedureSteps: Counts & { inTest: number; navigationOnly: number };
    procedures: ProcedureCounts;
    possibleProcedures: ProcedureCounts;
    lists: { explicit: number; tagged: number; possible: number };
    codeBlocks: { byLanguage: Record<string, Counts>; notRunnable: number };
    links: { total: number; testable: number; hasStep: number };
    images: { total: number; hasStep: number };
    pages: { total: number; measured: number; hasAuthoredStep: number };
  };
  files: Array<{ path: string; fileType?: string; syntax: string; measured: boolean; items: Item[]; procedures: Procedure[] }>;
  guidance: Guidance;
  // Specs that reach your app or run commands, and those of them whose pages
  // cite no source code, which `--changed` runs on every change (ADR 01295).
  citations?: { reaching: number; uncited: Uncited[] };
}

/** Totals across files. */
export function summarize(files: Array<{ path: string; fileType?: string; syntax: string; customSyntax?: boolean } & FileCoverage>): AuditReport {
  const procedureSteps = { ...counts(), inTest: 0, navigationOnly: 0 };
  const possibleProcedureSteps = { ...counts(), inTest: 0, navigationOnly: 0 };
  const procedures = procedureCounts();
  const possibleProcedures = procedureCounts();
  const lists = { explicit: 0, tagged: 0, possible: 0 };
  const byLanguage: Record<string, Counts> = {};
  let notRunnable = 0;
  const links = { total: 0, testable: 0, hasStep: 0 };
  const images = { total: 0, hasStep: 0 };
  const pages = { total: files.length, measured: 0, hasAuthoredStep: 0 };
  for (const file of files) {
    if (file.measured) pages.measured++;
    if (file.hasAuthoredStep) pages.hasAuthoredStep++;
    for (const key of ["explicit", "tagged", "possible"] as const) lists[key] += file.lists[key];
    notRunnable += file.notRunnable;
    links.total += file.linksTotal;
    for (const procedure of file.procedures) {
      const into = procedure.source === "possible" ? possibleProcedures : procedures;
      into.total++;
      into[procedure.state]++;
      if (procedure.state === "hasStep" && procedure.navigationOnly === procedure.total - procedure.ignored) into.navigationOnly++;
    }
    for (const item of file.items) {
      if (item.kind === "procedureStep") {
        const into = item.source === "possible" ? possibleProcedureSteps : procedureSteps;
        add(into, item);
        if (item.navigationOnly) into.navigationOnly++;
      } else if (item.kind === "codeBlock") {
        add((byLanguage[item.language ?? ""] ??= counts()), item);
      } else if (item.kind === "link") {
        links.testable++;
        if (item.state === "hasStep") links.hasStep++;
      } else {
        images.total++;
        if (item.state === "hasStep") images.hasStep++;
      }
    }
  }
  const keyed = keySyntaxes(files.map((file) => ({ syntax: file.syntax, custom: file.customSyntax ?? false, fileType: file.fileType })));
  return {
    summary: { procedureSteps, possibleProcedureSteps, procedures, possibleProcedures, lists, codeBlocks: { byLanguage, notRunnable }, links, images, pages },
    files: files.map(({ path: file, fileType, measured, items, procedures }, i) => ({ path: file, fileType, syntax: keyed[i].syntax, measured, items, procedures })),
    guidance: buildGuidance(keyed),
  };
}

/** How to fix what the report found, for the syntaxes in the run. */
function renderGuidance(report: AuditReport): string[] {
  const { procedureSteps, lists } = report.summary;
  if (!procedureSteps.untested && !lists.possible) return [];
  // A custom file type shows its syntax key, never a built-in's label.
  const syntaxes = Object.entries(report.guidance.syntaxes).map(([name, t]) => ["custom" in t ? name : labelOf(name), t] as const);
  const width = Math.max(11, ...syntaxes.map(([label]) => label.length + 2));
  const rows = (pick: (t: any) => string) => syntaxes.map(([label, t]) => `  ${label.padEnd(width)}${pick(t)}`);
  // A custom syntax's note covers every section, so it comes first.
  const lines = ["", ...syntaxes.flatMap(([, t]) => ("custom" in t ? [t.note] : []))];
  // Covering and ignoring advice is for untested steps. A possible procedure
  // only needs the procedure statement.
  if (procedureSteps.untested) {
    lines.push("To cover a step, put a step statement inside the item, on the line after the sentence it tests:", ...rows((t) => t.step));
    lines.push("Or wrap the procedure in a test with at least one step:", ...rows((t) => `${t.testStart}  …  ${t.testEnd}`));
    lines.push("To flag a list that isn't a procedure, wrap it in ignore statements:", ...rows((t) => `${t.ignoreStart}  …  ${t.ignoreEnd}`));
  }
  if (lists.possible) lines.push("If audit missed a procedure, put a procedure statement before the list:", ...rows((t) => t.procedure));
  lines.push(`More: ${report.guidance.docs}`);
  return lines;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The text report: one summary line per kind, then the untested procedure steps. */
export function renderText(report: AuditReport, { quiet = false } = {}): string {
  const { procedureSteps: p, possibleProcedureSteps: maybe, procedures: lp, lists, codeBlocks, links, images, pages } = report.summary;
  const row = (label: string, text: string) => `${label.padEnd(21)}${text}`;
  const lines = [
    row(
      "Procedure steps",
      `${p.hasStep} of ${p.total} have a step` +
        (p.inTest ? `, ${p.inTest} more ${p.inTest === 1 ? "is" : "are"} inside a test` : "") +
        (p.navigationOnly ? ` (${p.navigationOnly} only by navigation or a link check)` : "")
    ),
  ];
  if (quiet) return `${lines[0]}\n`;
  lines.push(row("", `${p.untested} untested, ${p.ignored} ignored, ${p.skipped} skipped as unsafe`));
  lines.push(
    row(
      "Procedures",
      `${lp.hasStep} of ${lp.total} have a step on every item` +
        (lp.inTest ? `, ${lp.inTest} more ${lp.inTest === 1 ? "is" : "are"} inside a test` : "") +
        (lp.navigationOnly ? ` (${lp.navigationOnly} only by navigation or a link check)` : "")
    )
  );
  lines.push(row("", `${lp.partial} partly covered, ${lp.untested} untested, ${lp.ignored} ignored`));
  lines.push(row("Possible procedures", `${plural(maybe.total, "item")} in ${plural(lists.possible, "list")}, ${maybe.hasStep} have a step`));
  const languages = Object.entries(codeBlocks.byLanguage)
    .sort(([, a], [, b]) => b.total - a.total)
    .map(([language, c]) => `${language} ${c.total} (${c.hasStep} have a step)`);
  lines.push(row("Code blocks", `${languages.length ? languages.join(", ") : "0 runnable"}; ${codeBlocks.notRunnable} not runnable`));
  lines.push(row("Links", `${links.testable} of ${links.total} testable, ${links.hasStep} have a step`));
  lines.push(row("Images", `${images.total}, ${images.hasStep} have a screenshot step`));
  lines.push(row("Pages", `${pages.hasAuthoredStep} of ${pages.total} have an authored step`));
  const unmeasured = pages.total - pages.measured;
  if (unmeasured) lines.push(row("Not measured", plural(unmeasured, "file")));
  if (report.citations?.reaching) {
    const { reaching, uncited } = report.citations;
    const [reach, run, cite] = reaching === 1 ? ["reaches", "runs", "cites"] : ["reach", "run", "cite"];
    lines.push(row("Citations", `${uncited.length} of ${plural(reaching, "spec")} that ${reach} your app or ${run} commands ${cite} no source code`));
  }

  const untested = report.files
    .map((file) => ({ file, items: file.items.filter((i) => i.kind === "procedureStep" && i.source !== "possible" && i.state === "untested") }))
    .filter(({ items }) => items.length);
  if (untested.length) {
    lines.push("", "Untested procedure steps:");
    for (const { file, items } of untested) {
      lines.push(`  ${file.path}`);
      for (const item of items) lines.push(`    ${String(item.line).padStart(4)}  ${item.text}`);
    }
  }
  // Before the coverage guidance, which stays last.
  const uncited = report.citations?.uncited ?? [];
  if (uncited.length) {
    lines.push("", "Specs without citations:");
    for (const u of uncited) lines.push(`  ${u.page}  (${u.reaches.join(", ")})`);
    lines.push(
      "`--changed` runs these on every change. To let it skip one when the code it exercises didn't change, cite that code from its page:",
      `  ${CITE_COMMAND}`,
      `More: ${CITATIONS_DOCS}`
    );
  }
  lines.push(...renderGuidance(report));
  return `${lines.join("\n")}\n`;
}

export async function runAudit(args: Record<string, any>): Promise<void> {
  await loadProjectEnv(args);
  await readStdinInputs(args);
  const cliConfig = await setConfig({ configPath: discoverConfigPath(args), args });
  const config = await setRunConfig({ config: cliConfig, detectApps: false });
  const specs: any[] = await detectTests({ config });
  const qualified: string[] = config._qualifiedFiles ?? [];
  const index = buildIndex(specs, config.origin, config.outputDir);
  const testsByFile = new Map<string, any[]>();
  const stepsByFile = new Map<string, any[]>();
  for (const spec of specs) {
    for (const test of spec.tests ?? []) {
      // A test with no source file has no located steps to credit.
      const source = test.contentPath ?? spec.contentPath;
      if (!source) continue;
      const file = path.resolve(source);
      if (!testsByFile.has(file)) testsByFile.set(file, []);
      testsByFile.get(file)!.push(test);
      // An included step counts where its `includeSteps` statement is (ADR 01267).
      // A step whose location is in another file has no place on this page. A
      // location without a `file` is in the spec's own file, which isn't the
      // page when `contentPath` names one.
      for (const step of test.steps ?? []) {
        const location = step._includedAt ?? step.location;
        const owner = location?.file ?? spec._specFile;
        if (!stepsByFile.has(file)) stepsByFile.set(file, []);
        stepsByFile.get(file)!.push({ ...step, location: owner && path.resolve(owner) !== file ? undefined : location });
      }
    }
  }

  const files = [];
  for (const file of qualified.map((f) => path.resolve(f))) {
    if (SPEC_EXTENSIONS.has(extensionOf(file))) continue;
    const fileType = config.fileTypes.find((ft: any) => ft.extensions.includes(extensionOf(file)));
    if (!fileType) continue;
    let content: string;
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      // The file changed after detection read it.
      log(`Couldn't read \`${file}\`. It's left out of the report.`, "warning", config);
      continue;
    }
    const coverage = computeCoverage({
      content,
      fileType,
      filePath: file,
      steps: stepsByFile.get(file) ?? [],
      tests: testsByFile.get(file) ?? [],
      index,
      origin: config.origin,
      allowUnsafe: config.allowUnsafeSteps === true,
      codeLanguages: config.codeLanguages,
    });
    const { syntax, custom } = syntaxFor(fileType, file);
    files.push({ path: file, fileType: fileType.name, syntax, customSyntax: custom, ...coverage });
  }

  // Spec files and unreadable files don't count, so check after reading.
  if (files.length === 0) {
    const inputs = [config.input].flat().map((input: string) => `\`${input}\``).join(", ");
    log(`Couldn't find any files to audit in ${inputs}. Pass a file or folder with \`--input\`.`, "error", config);
    process.exitCode = 2;
    return;
  }

  // Docs can hold `.env` values, so mask the output like every other. Text
  // renders from the real states first, then masks.
  const report = summarize(files);
  // Citations come from the pages, wherever manni reads them (ADR 01295).
  try {
    const citationsFor = await loadCitations(specs.flatMap(pagesOf), { cacheDir: config.cacheDir });
    report.citations = {
      reaching: uncitedSpecs(specs, { citationsFor: () => [], origin: config.origin }).length,
      uncited: uncitedSpecs(specs, { citationsFor, origin: config.origin }),
    };
  } catch (error: any) {
    log(`Couldn't read citations with manni: ${String(error?.message ?? error).replace(/\.$/, "")}. The report leaves them out.`, "warning", config);
  }
  // `--json` is the result itself, so it prints at any log level, as in ADR 01146.
  // `--json` and `-q` pick the output shape and have no config key, so they're
  // read from `args`, as `debug` does.
  if (args.json) process.stdout.write(`${JSON.stringify(maskDeep(report), null, 2)}\n`);
  else if (config.logLevel !== "silent") process.stdout.write(maskString(renderText(report, { quiet: Boolean(args.quiet) })));
}
