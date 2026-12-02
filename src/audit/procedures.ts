/**
 * Finds the lists in a file that `audit` treats as procedures, from each
 * format's parse tree, never from a raw text scan (ADR 01213).
 *
 * Tiers, first match wins:
 * 1. explicit: MDX `<Steps>`, or a list, ordered or not, right after a
 *    `procedure` statement.
 * 2. tagger: an ordered list whose first item reads as an instruction.
 * 3. possible: any other ordered list.
 *
 * Only top-level items count. A list nested in a procedure's item belongs to
 * that item. An ordered list nested in a plain bulleted list is a list of its own.
 */

import { fromMarkdown } from "mdast-util-from-markdown";
import { mdxjs } from "micromark-extension-mdxjs";
import { mdxFromMarkdown } from "mdast-util-mdx";
import { isInstruction } from "./tagger.js";

export type Source = "explicit" | "tagger" | "possible";

export interface ProcedureItem {
  /** From the item's start to the next item's start, or the list's end. */
  startIndex: number;
  endIndex: number;
  /** The first line of the item's text. */
  text: string;
}

export interface ProcedureList {
  source: Source;
  startIndex: number;
  endIndex: number;
  items: ProcedureItem[];
}

/** A list before the tier is decided. */
interface RawList {
  explicit: boolean;
  startIndex: number;
  endIndex: number;
  /** Start and end of each item's own text, plus where the item starts. */
  items: Array<{ startIndex: number; textStart: number; textEnd: number }>;
}

const COMMENTS = /<!--[\s\S]*?-->|\{\/\*[\s\S]*?\*\/\}/g;

/** The first line of an item's text, without comments or a list marker. */
function itemText(content: string, start: number, end: number): string {
  // Repeat until nothing changes, since a removal can join two halves into a
  // new comment. An unclosed `<!--` survives, which is safe: the text goes to
  // the tagger and the report as plain text, never rendered as HTML.
  let text = content.slice(start, end);
  let previous;
  do {
    previous = text;
    text = text.replace(COMMENTS, "");
  } while (text !== previous);
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? ""
  );
}

/**
 * Returns the file's procedure lists, or null when no list finder handles
 * the format, so the file is reported as not measured.
 *
 * `markers` holds the end offsets of `procedure` statements.
 */
export function findProcedures(content: string, format: string | undefined, { mdx = false, markers = [] as number[] } = {}): ProcedureList[] | null {
  let raw: RawList[];
  // A list right after a `procedure` statement.
  const isMarked = (listStart: number) => markers.some((end) => end <= listStart && content.slice(end, listStart).trim() === "");
  if (format === "markdown") raw = markdownLists(content, mdx, isMarked);
  else return null;

  return raw.map((list) => {
    const items = list.items.map((item, i) => ({
      startIndex: item.startIndex,
      endIndex: list.items[i + 1]?.startIndex ?? list.endIndex,
      text: itemText(content, item.textStart, item.textEnd),
    }));
    const source: Source =
      list.explicit || isMarked(list.startIndex) ? "explicit" : items.length && isInstruction(items[0].text) ? "tagger" : "possible";
    return { source, startIndex: list.startIndex, endIndex: list.endIndex, items };
  });
}

function markdownLists(content: string, mdx: boolean, isMarked: (start: number) => boolean): RawList[] {
  let tree: any;
  try {
    tree = mdx
      ? fromMarkdown(content, { extensions: [mdxjs()], mdastExtensions: [mdxFromMarkdown()] })
      : fromMarkdown(content);
  } catch {
    // Invalid MDX: detection already warned and read it as Markdown.
    tree = fromMarkdown(content);
  }
  const start = (n: any): number => n.position.start.offset;
  const end = (n: any): number => n.position.end.offset;
  // The item's text runs from its first child, past the list marker, to the
  // item's end. `itemText` keeps the first line left once comments are gone.
  const textOf = (n: any) => {
    const first = n.children?.find((c: any) => c.type !== "mdxJsxAttribute") ?? n;
    return { startIndex: start(n), textStart: start(first), textEnd: end(n) };
  };

  const lists: RawList[] = [];
  const walk = (node: any) => {
    for (const child of node.children ?? []) {
      // An unordered list counts only after a `procedure` statement.
      if (child.type === "list" && (child.ordered || isMarked(start(child)))) {
        lists.push({ explicit: false, startIndex: start(child), endIndex: end(child), items: child.children.map(textOf) });
      } else if (child.type === "mdxJsxFlowElement" && child.name === "Steps") {
        // `Step` components, or a Markdown list written inside `Steps`.
        const steps = child.children.filter((c: any) => c.type === "mdxJsxFlowElement" && c.name === "Step");
        const list = child.children.find((c: any) => c.type === "list");
        const items = steps.length || !list ? steps : list.children;
        lists.push({ explicit: true, startIndex: start(child), endIndex: end(child), items: items.map(textOf) });
      } else {
        walk(child);
      }
    }
  };
  walk(tree);
  return lists;
}
