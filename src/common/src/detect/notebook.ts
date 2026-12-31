/**
 * Reads a Jupyter notebook (`.ipynb`) with exact offsets into the file (ADR 01313). JSON.parse
 * gives the values, and a span scan gives where each cell and its source sit, so a step found in a
 * cell points at its real line. Nothing is dropped: metadata, tags, raw cells, outputs, and IDs all
 * stay on the records.
 */

import { getLineNumber, getLineStarts } from "../textUtils.js";

export interface NotebookCell {
  cellIndex: number;
  /** nbformat 4.5's `id`, else Colab's `metadata.id`. */
  cellId?: string;
  cellType: string;
  /** The source as one string, however the file splits it. */
  source: string;
  metadata: Record<string, any>;
  outputs: any[];
  /** The cell object's span in the file. */
  start: number;
  end: number;
  /** The file line of the source's first character, or of the cell when its source is empty. */
  line: number;
  /** The file offset of each character of `source`. */
  offsets: number[];
}

interface Span {
  start: number;
  end: number;
  props?: Record<string, Span>;
  items?: Span[];
}

// Spans of every value, keyed as the JSON is. Values come from JSON.parse, which has already
// checked the text, so this scan trusts it.
function scan(text: string): Span {
  let i = 0;
  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  const string = () => {
    const start = i++;
    while (text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    i++;
    return start;
  };
  const value = (): Span => {
    ws();
    const start = i;
    if (text[i] === "{") {
      i++;
      const props: Record<string, Span> = {};
      for (ws(); text[i] !== "}"; ws()) {
        const keyStart = string();
        const key = JSON.parse(text.slice(keyStart, i));
        ws();
        i++; // :
        props[key] = value();
        ws();
        if (text[i] === ",") i++;
      }
      i++;
      return { start, end: i, props };
    }
    if (text[i] === "[") {
      i++;
      const items: Span[] = [];
      for (ws(); text[i] !== "]"; ws()) {
        items.push(value());
        ws();
        if (text[i] === ",") i++;
      }
      i++;
      return { start, end: i, items };
    }
    if (text[i] === '"') {
      string();
      return { start, end: i };
    }
    while (i < text.length && !/[\s,\]}]/.test(text[i])) i++;
    return { start, end: i };
  };
  return value();
}

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", '"': '"', "\\": "\\", "/": "/" };

// A JSON string's characters, each with the offset of the raw text it came from.
function decode(text: string, quote: number, into: { source: string; offsets: number[] }) {
  for (let i = quote + 1; text[i] !== '"'; i++) {
    const at = i;
    let char = text[i];
    if (char === "\\") {
      const kind = text[++i];
      if (kind === "u") {
        char = String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16));
        i += 4;
      } else char = ESCAPES[kind];
    }
    into.source += char;
    into.offsets.push(at);
  }
}

export function parseNotebook(text: string): { notebook: any; cells: NotebookCell[] } {
  let notebook: any;
  try {
    notebook = JSON.parse(text);
  } catch (error: any) {
    throw new Error(`The notebook isn't valid JSON: ${error.message}`);
  }
  if (!notebook || typeof notebook !== "object" || !Array.isArray(notebook.cells)) {
    throw new Error("The notebook has no `cells` list.");
  }
  const spans = scan(text).props!.cells.items!;
  const lineStarts = getLineStarts(text);
  const cells = notebook.cells.map((cell: any, cellIndex: number): NotebookCell => {
    const span = spans[cellIndex];
    const sourceSpan = span.props?.source;
    const into = { source: "", offsets: [] as number[] };
    if (sourceSpan?.items) for (const item of sourceSpan.items) decode(text, item.start, into);
    else if (sourceSpan && text[sourceSpan.start] === '"') decode(text, sourceSpan.start, into);
    const metadata = cell?.metadata && typeof cell.metadata === "object" ? cell.metadata : {};
    const id = typeof cell?.id === "string" ? cell.id : typeof metadata.id === "string" ? metadata.id : undefined;
    return {
      cellIndex,
      ...(id !== undefined && { cellId: id }),
      cellType: String(cell?.cell_type ?? ""),
      source: into.source,
      metadata,
      outputs: Array.isArray(cell?.outputs) ? cell.outputs : [],
      start: span.start,
      end: span.end,
      line: getLineNumber(text, into.offsets[0] ?? span.start, lineStarts),
      offsets: into.offsets,
    };
  });
  return { notebook, cells };
}
