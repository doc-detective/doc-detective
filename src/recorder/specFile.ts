// Opening and saving a spec for `inspect --input` (ADR 01284). An Arazzo document
// opens as the spec it translates to (ADR 01298). Errors carry the
// exit code the command returns: 2 for a usage problem, 1 for a file problem.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { validate } from "../common/src/validate.js";
import { toEditorErrors } from "../common/src/editor/model.js";
import { hostWithOrigin } from "../core/nodeHost.js";
import { replaceEnvs } from "../core/portable/helpers.js";
import { isArazzo, ArazzoTranslationError } from "../core/portable/arazzo.js";
import { loadSpec, applyInputDefaults, shadowedInputs } from "../core/portable/loadSpec.js";
import { runSettings } from "./openApi.js";

export type SpecFormat = "json" | "yaml";

export interface OpenedSpec {
  spec: any;
  format: SpecFormat;
  /** The file's absolute path. */
  path: string;
  /** The file is an Arazzo document, and `spec` its translation. */
  arazzo?: boolean;
  /**
   * An Arazzo document's spec: the folder its relative paths resolve from. That's the saved
   * file's, or the working directory when the config sets `relativePathBase` to `cwd`.
   */
  base?: string;
  /** What to tell the author about an Arazzo document's inputs. */
  warnings?: string[];
}

export interface TestChoice {
  index: number;
  testId?: string;
  label: string;
  description?: string;
  steps: number;
}

const problem = (message: string, exitCode: 1 | 2) => Object.assign(new Error(message), { exitCode });

export function formatOf(file: string): SpecFormat | null {
  const ext = path.extname(file).toLowerCase();
  return ext === ".json" ? "json" : ext === ".yaml" || ext === ".yml" ? "yaml" : null;
}

/**
 * Reads and validates a spec file. The spec comes back as written, without defaults added.
 * An Arazzo document comes back translated, with its input defaults set in the environment.
 */
export async function readSpecFile(file: string): Promise<OpenedSpec> {
  const abs = path.resolve(file);
  const opening = `Couldn't open \`${abs}\``;
  const format = formatOf(abs);
  if (!format) throw problem(`${opening}: \`--input\` takes a spec file (.json, .yaml, or .yml).`, 2);
  if (!fs.existsSync(abs)) throw problem(`${opening}: the file doesn't exist.`, 1);
  const text = fs.readFileSync(abs, "utf8");
  let spec: any;
  try {
    spec = format === "json" ? JSON.parse(text) : YAML.parse(text);
  } catch {
    throw problem(`${opening}: it isn't valid ${format === "json" ? "JSON" : "YAML"}.`, 1);
  }
  const arazzo = isArazzo(spec);
  let base: string | undefined;
  let inputs: Awaited<ReturnType<typeof loadSpec>>["inputs"];
  try {
    // As `run` resolves a document's paths, so translating reads the descriptions the steps do.
    // This also loads the config's variables, which win over the inputs' defaults.
    const config = arazzo ? await runSettings() : {};
    if (config.relativePathBase === "cwd") base = process.cwd();
    ({ spec, inputs } = await loadSpec(spec, {
      host: hostWithOrigin(config.origin),
      locate: (url) => (/^https?:\/\//i.test(url) ? url : path.resolve(base ?? path.dirname(abs), url)),
    }));
  } catch (error: any) {
    const why =
      error instanceof ArazzoTranslationError
        ? `couldn't translate the Arazzo document: ${error.unsupported.join(" ")}`
        : String(error?.message ?? error).replace(/^C(?=ouldn't )/, "c").replace(/\.?$/, ".");
    throw problem(`${opening}: ${why}`, 1);
  }
  const checked = validate({ schemaKey: "spec_v3", object: structuredClone(spec ?? {}), structuredErrors: true } as any) as any;
  if (!checked.valid) {
    const [first] = toEditorErrors(checked.errorObjects || []);
    const why = first ? first.message.replace(/\.?$/, ".") : "It doesn't match the spec schema.";
    throw problem(`${opening}: it isn't a valid spec. ${why}`, 1);
  }
  // Before the defaults go in, which would hide them.
  const warnings = shadowedInputs(inputs, process.env);
  applyInputDefaults(inputs, process.env);
  return { spec, format, path: abs, ...(arazzo ? { arazzo } : {}), ...(base ? { base } : {}), ...(warnings.length ? { warnings } : {}) };
}

/** Whether saving to `output` replaces the opened file. Never for an Arazzo document: the spec would replace it. */
export const savesOver = (opened: OpenedSpec | undefined, output: string) =>
  !!opened && !opened.arazzo && path.resolve(output) === opened.path;

/**
 * Readies an opened Arazzo document to save to `output` (ADR 01298): refuses the document
 * itself, and rewrites relative `descriptionPath`s to resolve from the saved file's folder.
 * Ones that resolve from the working directory already do, wherever the file is.
 */
export function saveArazzoTo(opened: OpenedSpec, output: string): void {
  const abs = path.resolve(output);
  // The file itself, however it's spelled: another case, or through a link.
  const key = (file: string) => {
    const real = fs.existsSync(file) ? fs.realpathSync.native(file) : file;
    return process.platform === "win32" ? real.toLowerCase() : real;
  };
  if (key(abs) === key(opened.path)) {
    throw problem(`Couldn't save to \`${opened.path}\`: it's the Arazzo document \`--input\` opened. Choose another file with \`--output\`.`, 2);
  }
  if (opened.base) return;
  const folder = path.dirname(abs);
  const from = path.dirname(opened.path);
  for (const entry of opened.spec.openApi ?? []) {
    // A variable can hold a URL or an absolute path. The file keeps the variable.
    const at = String(replaceEnvs(entry.descriptionPath));
    if (/^https?:\/\//i.test(at) || path.isAbsolute(at)) continue;
    // On another Windows drive, there's no relative path: this is the absolute one.
    entry.descriptionPath = path.relative(folder, path.resolve(from, entry.descriptionPath)).replaceAll("\\", "/");
  }
  opened.base = folder;
}

/** Each test, named by its `testId`, or "Test N" when it has none. */
export function testChoices(spec: any): TestChoice[] {
  return (spec.tests || []).map((t: any, index: number) => ({
    index,
    ...(t.testId ? { testId: t.testId } : {}),
    label: t.testId || `Test ${index + 1}`,
    ...(t.description ? { description: t.description } : {}),
    steps: (t.steps || []).length,
  }));
}

const named = (spec: any) => testChoices(spec).map((c) => (c.testId ? `\`${c.testId}\`` : c.label)).join(", ");

/** The test `--test` names, the only test, or null when the person has to choose among several. */
export function chooseTest(spec: any, file: string, testId?: string): number | null {
  const tests = spec.tests || [];
  if (testId !== undefined) {
    const index = tests.findIndex((t: any) => t.testId === testId);
    if (index < 0) throw problem(`Couldn't find test \`${testId}\` in \`${file}\`. Its tests are ${named(spec)}.`, 2);
    return index;
  }
  return tests.length === 1 ? 0 : null;
}

/** The usage error for several tests, no `--test`, and no window or terminal to ask in. */
export function severalTests(spec: any, file: string): string {
  return `Couldn't choose a test: \`${file}\` has ${(spec.tests || []).length}. Pick one with \`--test\`: ${named(spec)}.`;
}

/**
 * Writes the whole spec as YAML for a `.yaml` or `.yml` file, else as JSON. YAML comments in the
 * original aren't kept. Unless `overwrite`, a file that exists is never replaced: it rejects with EEXIST.
 */
export async function writeSpecFile(file: string, spec: any, { overwrite = false }: { overwrite?: boolean } = {}): Promise<void> {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const text = formatOf(file) === "yaml" ? YAML.stringify(spec) : JSON.stringify(spec, null, 2) + "\n";
  await fs.promises.writeFile(file, text, { flag: overwrite ? "w" : "wx" });
}
