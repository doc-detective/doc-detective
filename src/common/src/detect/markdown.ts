/**
 * Parses Markdown and MDX into selector nodes, with exact source offsets.
 * CommonMark only: no GFM, which detection doesn't need and which doubles
 * parse time.
 *
 * Every comment form becomes a `comment` node: `<!-- -->`, `[comment]: #`,
 * and `{/* *\/}`. Plain Markdown has no `{/* *\/}` syntax, and a
 * `[comment]: #` whose text holds parentheses isn't a valid definition, so
 * paragraphs are also scanned for both, outside inline code. Docusaurus
 * treats `.md` as MDX, so those pages use them. The `#` or `<>` after
 * `[comment]:` is optional, as in a link reference definition, so
 * `[comment]: (text)` is a comment too.
 */

import { fromMarkdown } from "mdast-util-from-markdown";
import { mdxjs } from "micromark-extension-mdxjs";
import { mdxFromMarkdown } from "mdast-util-mdx";
import type { Kind, Node } from "./selectors.js";
import { parseMarkup } from "./markup.js";

const EXPRESSION_COMMENT = /^\s*\/\*([\s\S]*?)\*\/\s*$/;
const REFERENCE_COMMENT = /^[ \t]*\[comment\]:[ \t]*(?:#|<>)?[ \t]*(?:\(([^\n]*)\)|"([^\n]*)"|'([^\n]*)')[ \t]*$/gm;
// Only the `{/*` marker. The scan finds its close, so a marker in inline code can't take a later comment's.
const JSX_OR_REFERENCE_COMMENT = new RegExp(`${/\{\/\*/.source}|${REFERENCE_COMMENT.source}`, "gm");
/** Lowercase JSX tags that read as HTML kinds in `.mdx`. */
const JSX_KINDS: Record<string, Kind> = { a: "link", img: "image", strong: "strong", b: "strong", em: "emphasis", i: "emphasis" };
// One name branch with an optional value. Alternatives that share a prefix
// backtrack polynomially on adversarial input.
const ATTRIBUTE_TOKEN = /([.#][^\s{}]+)|([A-Za-z_][\w.:-]*)(?:=(?:"([^"]*)"|'([^']*)'|([^\s{}]+)))?/g;

/**
 * Reads a Kramdown or Pandoc attribute list, such as `: .a #b key="c"`.
 * Classes join into `class`, `#x` sets `id`, and a bare name is `true`.
 */
export function parseAttributeList(inner: string): Record<string, string | true> | null {
  const attributes: Record<string, string | true> = {};
  let found = false;
  for (const m of inner.trim().replace(/^:\s*/, "").matchAll(ATTRIBUTE_TOKEN)) {
    found = true;
    if (m[1]?.startsWith(".")) {
      attributes.class = attributes.class ? `${attributes.class} ${m[1].slice(1)}` : m[1].slice(1);
    } else if (m[1]) {
      attributes.id = m[1].slice(1);
    } else {
      attributes[m[2]] = m[3] ?? m[4] ?? m[5] ?? true;
    }
  }
  return found ? attributes : null;
}

/** The rendered text of an inline node. */
function inlineText(node: any): string {
  if (typeof node.value === "string") return node.value;
  return (node.children ?? []).map(inlineText).join("");
}

/** The spans of the inline code under a node, in document order. */
function inlineCode(node: any): Array<[number, number]> {
  if (node.type === "inlineCode") return [[node.position.start.offset, node.position.end.offset]];
  return (node.children ?? []).flatMap(inlineCode);
}

/** Parses Markdown, or MDX when `mdx` is true. Invalid MDX throws. */
export function parseMarkdown(content: string, mdx = false): Node[] {
  const tree = mdx
    ? fromMarkdown(content, { extensions: [mdxjs()], mdastExtensions: [mdxFromMarkdown()] })
    : fromMarkdown(content);
  const nodes: Node[] = [];
  // The parser positions every node it emits. No fallback, because a guessed
  // offset would misplace a statement silently instead of failing.
  const startOf = (n: any): number => n.position.start.offset;
  const endOf = (n: any): number => n.position.end.offset;

  // Spans inside the current block that belong to a comment or an attribute list.
  let taken: Array<[number, number]> = [];
  // The span from a paragraph's first raw-HTML node to its last.
  let html: [number, number] | null = null;
  let blockStart = 0;
  const isTaken = (start: number, end: number) => taken.some(([s, e]) => start < e && end > s);

  const add = (node: Omit<Node, "before">) => {
    nodes.push({ ...node, before: content.slice(blockStart, node.startIndex) } as Node);
  };
  const addComment = (startIndex: number, endIndex: number, body: string) => {
    add({ kind: "comment", startIndex, endIndex, content: body.trim() });
  };

  /** Adds prose, leaving out taken spans and joining runs that touch. */
  const addText = (start: number, end: number) => {
    const pieces: Array<[number, number]> = [[start, end]];
    for (const [s, e] of taken) {
      for (let i = pieces.length - 1; i >= 0; i--) {
        const [a, b] = pieces[i];
        if (s >= b || e <= a) continue;
        pieces.splice(i, 1, ...([[a, s], [e, b]] as Array<[number, number]>).filter(([x, y]) => y > x));
      }
    }
    for (const [a, b] of pieces) {
      const last = nodes[nodes.length - 1];
      if (last?.kind === "text" && last.endIndex === a && last.startIndex >= blockStart) {
        last.endIndex = b;
        last.text = content.slice(last.startIndex, b);
      } else {
        add({ kind: "text", startIndex: a, endIndex: b, text: content.slice(a, b) });
      }
    }
  };

  // The first `}` at or after `closeFrom`, or -1 for none. Nodes arrive in
  // document order, so one cached search serves every attribute list up to that
  // brace. A search per node rescans to the end, quadratic on many unclosed `{`.
  let closeFrom = Infinity;
  let close = -1;

  /** Extends a link or image over a trailing attribute list. */
  const withAttributes = (node: Omit<Node, "before">) => {
    const open = node.endIndex;
    if (content[open] !== "{") return node;
    if (open < closeFrom || (close !== -1 && open > close)) {
      closeFrom = open;
      close = content.indexOf("}", open);
    }
    const attributes = close !== -1 && parseAttributeList(content.slice(open + 1, close));
    if (attributes) {
      taken.push([open, close + 1]);
      node.attributes = attributes;
      node.endIndex = close + 1;
    }
    return node;
  };

  /** Adds a JSX element. Lowercase tags with an HTML kind, such as `<a>`, become that kind. */
  const addElement = (n: any) => {
    if (!n.name) return; // a fragment
    const lowercase = /^[a-z]/.test(n.name);
    let attributes: Record<string, string | true> | undefined;
    for (const attribute of n.attributes) {
      if (attribute.type !== "mdxJsxAttribute") continue; // a spread
      const value = attribute.value;
      attributes ??= {};
      attributes[lowercase && attribute.name === "className" ? "class" : attribute.name] =
        value == null ? true : typeof value === "string" ? value : String(value.value);
    }
    const base = { startIndex: startOf(n), endIndex: endOf(n), ...(attributes && { attributes }) };
    const kind = lowercase ? JSX_KINDS[n.name] : undefined;
    if (kind === "link" && typeof attributes?.href === "string") add({ ...base, kind, url: attributes.href, text: inlineText(n) });
    else if (kind === "image") add({ ...base, kind, src: String(attributes?.src ?? ""), alt: String(attributes?.alt ?? "") });
    else if (kind === "strong" || kind === "emphasis") add({ startIndex: base.startIndex, endIndex: base.endIndex, kind, text: inlineText(n) });
    else add({ ...base, kind: "element", tag: n.name, content: inlineText(n) });
  };

  const addExpressionComment = (n: any) => {
    const m = EXPRESSION_COMMENT.exec(n.value);
    if (m) addComment(startOf(n), endOf(n), m[1]);
  };

  /** Adds the nodes of embedded HTML. Inline HTML leaves its prose to Markdown, which already reads it. */
  const addHtml = (from: number, to: number, inline: boolean) => {
    for (const node of parseMarkup(content, "html", from, to, blockStart)) {
      if (!(inline && node.kind === "text") && !isTaken(node.startIndex, node.endIndex)) nodes.push(node);
    }
  };

  /** Walks phrasing content. `inside` is true within a link, formatting, or a component. */
  const walkInline = (parent: any, inside: boolean) => {
    for (const n of parent.children) {
      const start = startOf(n);
      const end = endOf(n);
      // Text isn't skipped here, because addText splits it around taken spans.
      if (isTaken(start, end) && n.type !== "text") continue;
      switch (n.type) {
        case "text":
          if (!inside) addText(start, end);
          break;
        case "link":
          // Autolinks stay prose, so `Enter "a@b.co"` reads whole.
          if (content[start] !== "[") {
            if (!inside) addText(start, end);
            break;
          }
          add(withAttributes({ kind: "link", startIndex: start, endIndex: end, text: inlineText(n), url: n.url, ...(n.title != null && { title: n.title }) }));
          walkInline(n, true);
          break;
        case "image":
          add(withAttributes({ kind: "image", startIndex: start, endIndex: end, src: n.url, alt: n.alt, ...(n.title != null && { title: n.title }) }));
          break;
        case "strong":
        case "emphasis":
          add({ kind: n.type, startIndex: start, endIndex: end, text: inlineText(n) });
          walkInline(n, true);
          break;
        case "html":
          html = [html?.[0] ?? start, end];
          break;
        case "mdxTextExpression":
          addExpressionComment(n);
          break;
        case "mdxJsxTextElement":
          addElement(n);
          walkInline(n, true);
          break;
        case "linkReference":
        case "imageReference":
          if (!inside) addText(start, end);
          break;
        // Inline code and breaks hold no prose.
      }
    }
  };

  /**
   * Adds the comments that Markdown reads as prose, from left to right. Whichever
   * opens first wins: a comment that opens in inline code is a sample, and
   * backticks inside a comment are part of it.
   */
  const scanComments = (block: any) => {
    const offset = startOf(block);
    const source = content.slice(offset, endOf(block));
    let code = inlineCode(block).map(([s, e]) => [s - offset, e - offset]);
    let next = 0;
    // In .mdx, {/* */} is already an expression node, so only .md scans for it.
    const pattern = new RegExp(mdx ? REFERENCE_COMMENT : JSX_OR_REFERENCE_COMMENT);
    for (let m = pattern.exec(source); m; m = pattern.exec(source)) {
      while (next < code.length && code[next][1] <= m.index) next++;
      if (next < code.length && code[next][0] <= m.index) {
        pattern.lastIndex = code[next][1];
        continue;
      }
      // The reference alternatives each hold one group, so a match with none is `{/*`.
      let body = m[1] ?? m[2] ?? m[3];
      if (body === undefined) {
        const close = source.indexOf("*/}", pattern.lastIndex);
        if (close === -1) continue;
        body = source.slice(pattern.lastIndex, close);
        pattern.lastIndex = close + 3;
      }
      const end = pattern.lastIndex;
      while (next < code.length && code[next][0] < end) next++;
      // A lone backtick in the comment paired with one after it, which shifted
      // every later pair. Pair the rest again with the comment masked, on one
      // line, so an indented or quoted line can't start a block of its own.
      // Each such comment costs one parse of its paragraph, and few paragraphs hold more than one.
      if (next > 0 && code[next - 1][1] > end) {
        const rest = source.slice(end).replace(/[\r\n][\s>]*/g, (s) => " ".repeat(s.length));
        code = inlineCode(fromMarkdown("x".repeat(end) + rest));
        next = 0;
      }
      taken.push([offset + m.index, offset + end]);
      addComment(offset + m.index, offset + end, body);
    }
  };

  const walkBlocks = (parent: any) => {
    for (const n of parent.children) {
      blockStart = startOf(n);
      taken = [];
      html = null;
      switch (n.type) {
        case "paragraph":
        case "heading": {
          scanComments(n);
          walkInline(n, false);
          if (html) addHtml(html[0], html[1], true);
          break;
        }
        case "code":
          // Indented code has no fence, like AsciiDoc's literal paragraphs.
          if (content[startOf(n)] !== "`" && content[startOf(n)] !== "~") break;
          add({
            kind: "codeBlock",
            startIndex: startOf(n),
            endIndex: endOf(n),
            language: n.lang ?? "",
            meta: n.meta ?? "",
            content: n.value,
            ...withBraces(n.meta),
          });
          break;
        case "html":
          addHtml(startOf(n), endOf(n), false);
          break;
        case "definition":
          if (n.identifier === "comment") addComment(startOf(n), endOf(n), n.title ?? "");
          break;
        case "mdxFlowExpression":
          addExpressionComment(n);
          break;
        case "mdxJsxFlowElement":
          addElement(n);
          walkBlocks(n);
          break;
        default:
          // Lists, list items, and blockquotes hold blocks.
          if (n.children) walkBlocks(n);
      }
    }
  };

  walkBlocks(tree);
  return nodes.sort((a, b) => a.startIndex - b.startIndex);
}

/** Attributes from a brace group in a fence's meta, such as ```` ```bash {.a} ````. */
function withBraces(meta: string | null | undefined): { attributes?: Record<string, string | true> } {
  const braces = /\{([^}]*)\}/.exec(meta ?? "");
  const attributes = braces && parseAttributeList(braces[1]);
  return attributes ? { attributes } : {};
}
