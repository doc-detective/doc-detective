// Jupyter notebook → Doc Detective spec (ADR 01313). One notebook becomes one
// test: start an IPython surface, run each code cell in it as a `runCode`
// python step, then close it. Saved outputs become `stdio` and `exitCodes`
// checks. A cell that can't run that way stops translation; an output that
// can't be checked is listed in `notes`.

import { parseNotebook, type NotebookCell } from "../../common/src/detect/notebook.js";
import { parseMarkdown } from "../../common/src/detect/markdown.js";
import { parseStatementText } from "../../common/src/detect/selectors.js";
import { parseObject } from "../../common/src/detectTests.js";
import { getLineNumber, getLineStarts } from "../../common/src/textUtils.js";

export class NotebookTranslationError extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super(`Couldn't translate the notebook:\n- ${problems.join("\n- ")}`);
    this.name = "NotebookTranslationError";
    this.problems = problems;
  }
}

export interface NotebookTranslation {
  spec: any;
  /** Outputs that run but aren't checked, one line each. */
  notes: string[];
}

/** What runs the cells: IPython, plain Python as a fallback, or nothing found (`null`). */
export type NotebookInterpreter = "ipython" | "python3" | "python" | null;
const SKIP_TAGS = ["doc-detective-ignore", "nbval-skip", "skip-execution"];
const WIDGET = "application/vnd.jupyter.widget-view+json";
// Stands in for a rich output's place in the expected text.
const ANY = Symbol("any");

const text = (value: any): string => (Array.isArray(value) ? value.join("") : typeof value === "string" ? value : "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/\r?\n/g, "\\r?\\n");

// The `stdio` check for a list of expected text pieces, or undefined when there's nothing to check.
function stdioCheck(parts: Array<string | typeof ANY>): string | undefined {
  while (parts.length && (parts.at(-1) === ANY || /^\s*$/.test(parts.at(-1) as string))) parts.pop();
  while (parts.length && parts[0] === ANY) parts.shift();
  if (!parts.length) return undefined;
  const last = parts.length - 1;
  parts[last] = (parts[last] as string).trimEnd();
  if (parts.length === 1) {
    const only = parts[0] as string;
    if (!only.includes("\n") && !(only.startsWith("/") && only.endsWith("/"))) return only;
  }
  return `/${parts.map((part) => (part === ANY ? "[\\s\\S]*" : escape(part))).join("")}/`;
}

export function notebookToSpec(
  source: string,
  { filePath = "notebook.ipynb", interpreter = "ipython" }: { filePath?: string; interpreter?: NotebookInterpreter } = {}
): NotebookTranslation {
  const { notebook, cells } = parseNotebook(source);
  const lineStarts = getLineStarts(source);
  const problems: string[] = [];
  const notes: string[] = [];
  const meta = notebook.metadata ?? {};
  const language = meta.kernelspec?.language ?? meta.language_info?.name ?? "python";
  if (String(language).toLowerCase() !== "python") {
    problems.push(`The notebook's kernel runs \`${language}\`, and Doc Detective runs only Python notebooks.`);
  }

  const name = filePath.split(/[\\/]/).pop()!.replace(/\.ipynb$/i, "");
  const test: any = { testId: name, description: `Runs the code cells of \`${name}.ipynb\` in IPython.` };
  const settings: any[] = [];
  // Surfaces are run-wide, so each notebook's IPython gets its own name.
  // ponytail: one name per file, so two contexts of one notebook running at once share it. Upgrade: a per-context name.
  let hash = 0;
  for (const char of filePath) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const surface = `notebook-${name.replace(/[^\w-]+/g, "-")}-${hash.toString(36)}`;
  const runner = interpreter === "ipython" ? "IPython" : `Python (\`${interpreter}\`)`;
  const steps: any[] = [
    interpreter === null
      ? // The shell's `exit 1` fails the step, and its description says why.
        {
          description: "Couldn't find `ipython`, `python3`, or `python` on `PATH`, so the notebook's cells can't run. Install Python 3, and IPython (`pip install ipython`) for cells with magics.",
          unsafe: true,
          runShell: { command: "exit 1", exitCodes: [0] },
        }
      : {
          description: `Start ${runner}.`,
          unsafe: true,
          startSurface: {
            // History is off so parallel runs don't share IPython's history database.
            process: interpreter === "ipython" ? "ipython --HistoryManager.enabled=False" : `${interpreter} -i -q -u`,
            name: surface,
          },
        },
  ];

  const label = (cell: NotebookCell) => `Cell ${cell.cellIndex + 1}${cell.cellId ? ` (\`${cell.cellId}\`)` : ""}`;
  const location = (cell: NotebookCell, from: number, to: number) => {
    const startIndex = cell.offsets[from] ?? cell.start;
    const endIndex = to > from && cell.offsets[to - 1] !== undefined ? cell.offsets[to - 1] + 1 : cell.end;
    return { line: getLineNumber(source, startIndex, lineStarts), startIndex, endIndex };
  };
  // A statement's object, or a problem naming the cell.
  const statement = (where: string, type: string, payload: any) => {
    const object = typeof payload === "string" ? parseObject({ stringifiedObject: payload }) : payload;
    if (object && typeof object === "object" && !Array.isArray(object)) return object;
    problems.push(`${where} has a \`${type}\` statement that isn't a JSON or YAML object.`);
    return null;
  };
  // A `step` or `test` statement from a raw cell or a Markdown comment.
  const inline = (cell: NotebookCell, content: string | undefined, at?: ReturnType<typeof location>) => {
    const parsed = parseStatementText(content);
    if (!parsed || (parsed.type !== "step" && parsed.type !== "testStart")) return;
    const object = statement(label(cell), parsed.type === "step" ? "step" : "test", parsed.payload);
    if (!object) return;
    if (parsed.type === "testStart") settings.push(object);
    else steps.push(at ? { ...object, location: at } : object);
  };

  if (meta["doc-detective"]?.test !== undefined) {
    const object = statement("The notebook's metadata", "test", meta["doc-detective"].test);
    if (object) settings.push(object);
  }

  for (const cell of cells) {
    const tags: string[] = Array.isArray(cell.metadata.tags) ? cell.metadata.tags : [];
    if (SKIP_TAGS.some((tag) => tags.includes(tag))) continue;
    if (cell.cellType === "markdown") {
      for (const node of parseMarkdown(cell.source)) {
        if (node.kind === "comment") inline(cell, node.content, location(cell, node.startIndex, node.endIndex));
      }
    } else if (cell.cellType === "raw") {
      inline(cell, cell.source);
    } else if (cell.cellType === "code") {
      if (/\b(?:input|getpass)\s*\(/.test(cell.source)) {
        problems.push(`${label(cell)} reads input with \`input()\` or \`getpass()\`, which would read the next command from IPython's stdin.`);
      }
      if (/^\s*(?:import|from)\s+ipywidgets\b/m.test(cell.source)) problems.push(`${label(cell)} uses a widget (\`ipywidgets\`), which needs a notebook front end.`);
      const stdout: Array<string | typeof ANY> = [];
      const stderr: string[] = [];
      let raises = tags.includes("nbval-raises-exception");
      for (const output of cell.outputs) {
        const type = output?.output_type;
        if (type === "stream") (output.name === "stderr" ? stderr : stdout).push(text(output.text));
        else if (type === "error") raises = true;
        else if (type === "execute_result" || type === "display_data") {
          const kinds = Object.keys(output.data ?? {});
          if (kinds.includes(WIDGET)) problems.push(`${label(cell)} shows a widget, which needs a notebook front end.`);
          const rich = kinds.filter((kind) => kind !== "text/plain");
          if (!rich.length) stdout.push(text(output.data["text/plain"]));
          else {
            stdout.push(ANY);
            if (!kinds.includes(WIDGET)) notes.push(`${label(cell)} has ${/^[aeiou]/i.test(rich[0]) ? "an" : "a"} \`${rich[0]}\` output that runs but isn't checked.`);
          }
        }
      }
      const runCode: any = { language: "python", code: cell.source, surface };
      const stdio = tags.includes("nbval-ignore-output") ? undefined : stdioCheck(stdout.some((part) => part !== ANY) ? stdout : stderr);
      if (stdio !== undefined) runCode.stdio = stdio;
      if (raises) runCode.exitCodes = [1];
      steps.push({ description: `Run ${label(cell).replace(/^C/, "c")}.`, unsafe: true, runCode, location: location(cell, 0, cell.source.length) });
    }
    // Metadata statements, after the cell.
    const own = cell.metadata["doc-detective"];
    if (own?.test !== undefined) {
      const object = statement(label(cell), "test", own.test);
      if (object) settings.push(object);
    }
    for (const step of own?.step === undefined ? [] : [own.step].flat()) {
      const object = statement(label(cell), "step", step);
      if (object) steps.push(object);
    }
  }
  if (interpreter !== null) steps.push({ description: `Stop ${runner}.`, closeSurface: surface });

  for (const object of settings) {
    if ("steps" in object) problems.push("A `test` statement can't set `steps`. Add `step` statements instead.");
    else Object.assign(test, object);
  }
  if (problems.length) throw new NotebookTranslationError(problems);
  test.steps = steps;
  return { spec: { tests: [test] }, notes };
}
