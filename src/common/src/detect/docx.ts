/**
 * Reads a Word (.docx) file into HTML for the built-in `docx` file type
 * (ADR 01312). The HTML parser then reads it like any other HTML, so a
 * .docx needs no selector kind of its own.
 *
 * - Paragraphs become `<p>`, headings `<hN>`, numbered paragraphs `<li>` in an `<ol>`.
 * - Bold and italic become `<strong>` and `<em>`. A character style becomes
 *   `<span class="<slug>">`, so "UI Control" is `class="ui-control"`.
 * - Hyperlinks resolve through the rels. Images become `<img>` with their alt text.
 * - A paragraph style named "Code" or "Code <language>" becomes a code block.
 * - A Word comment becomes `<!-- -->` at its anchor, so inline statements work
 *   unchanged. So does text in the "Doc Detective Inline" character style.
 *   Both straighten Word's curly quotes.
 * - A content control tagged `dd:<name>` becomes `<span data-tag="dd:<name>">`.
 *
 * Each block is one line, and `paragraphs` maps HTML offsets back to Word
 * paragraphs. Not read: headers, footers, footnotes, text boxes, fields,
 * bookmarks, document variables, and custom XML.
 *
 * JSZip and htmlparser2 both run in the browser.
 */

import JSZip from "jszip";
import { parseDocument } from "htmlparser2";

/** A Word paragraph and where its HTML sits. */
export interface DocxParagraph {
  /** 1-indexed position among the body's paragraphs, table cells included. */
  paragraph: number;
  /** `w14:paraId`, when the saving app wrote one. */
  paraId?: string;
  /** The paragraph's text, cut to 60 characters. */
  excerpt: string;
  startIndex: number;
  endIndex: number;
}

/** A converted step's place in the .docx, for `location.source`. */
export interface DocxSource {
  paragraph: number;
  paraId?: string;
  excerpt: string;
}

// A parsed XML node. Element names keep their prefix, as in `w:p`.
interface X {
  type: string;
  name?: string;
  attribs?: Record<string, string>;
  children?: X[];
  data?: string;
}

const INLINE_STATEMENT_STYLE = "doc detective inline";
const CODE_STYLE = /^code(?:\s+(\S+))?$/i;
const HEADING_STYLE = /^heading\s+([1-6])$/i;
const EXCERPT_LENGTH = 60;

const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttribute = (s: string) => escapeText(s).replace(/"/g, "&quot;");
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// `-->` and `--!>` both end an HTML comment; a space breaks either. Other `--`
// (like `--version` in a statement) stays.
const asComment = (s: string) => `<!-- ${straightenQuotes(s).replace(/--(!?)>/g, "-- $1>").trim()} -->`;

/** Straightens Word's AutoFormat quotes, which the statement parser can't read. */
export function straightenQuotes(text: string): string {
  return text.replace(/[\u201C\u201D\u201E\u201F]/g, '"').replace(/[\u2018\u2019\u201A\u201B]/g, "'");
}

const elements = (node: X | undefined) => (node?.children ?? []).filter((c) => c.type === "tag");
const child = (node: X | undefined, name: string) => elements(node).find((c) => c.name === name);
const val = (node: X | undefined) => node?.attribs?.["w:val"];
// `<w:b/>` is on, `<w:b w:val="0"/>` is off.
const on = (node: X | undefined) => node !== undefined && !["0", "false", "off"].includes(val(node) ?? "");
// A `w:t`'s text.
const textIn = (node: X) => node.children!.map((t) => t.data).join("");
const find = (node: X | undefined, name: string): X | undefined => {
  for (const c of elements(node)) {
    if (c.name === name) return c;
    const hit = find(c, name);
    if (hit) return hit;
  }
  return undefined;
};

/** Plain text of a subtree, without deleted text. */
function textOf(node: X): string {
  let out = "";
  for (const c of elements(node)) {
    if (c.name === "w:t") out += textIn(c);
    else if (c.name !== "w:del" && c.name !== "w:moveFrom") out += textOf(c);
  }
  return out;
}

async function xml(zip: JSZip, name: string): Promise<X | undefined> {
  const text = await zip.file(name)?.async("string");
  return text === undefined ? undefined : (parseDocument(text, { xmlMode: true }) as unknown as X);
}

// One piece of a paragraph's inline content.
type Piece =
  | { kind: "text"; text: string; b: boolean; i: boolean; style?: string; link?: string; tag?: string }
  | { kind: "raw"; html: string; link?: string; tag?: string };

/**
 * Converts a .docx to HTML. Throws when `data` isn't a zip or has no
 * `word/document.xml`.
 */
export async function docxToHtml(data: Uint8Array | ArrayBuffer): Promise<{ html: string; paragraphs: DocxParagraph[] }> {
  const zip = await JSZip.loadAsync(data);
  const document = await xml(zip, "word/document.xml");
  if (!document) throw new Error("This isn't a Word document: it has no word/document.xml.");

  const styles = new Map<string, string>();
  const stylesXml = await xml(zip, "word/styles.xml");
  for (const style of stylesXml ? elements(find(stylesXml, "w:styles")) : []) {
    const id = style.attribs?.["w:styleId"];
    const name = val(child(style, "w:name"));
    if (id && name) styles.set(id, name);
  }
  const rels = new Map<string, string>();
  const relsXml = await xml(zip, "word/_rels/document.xml.rels");
  for (const rel of relsXml ? elements(find(relsXml, "Relationships")) : []) {
    if (rel.attribs?.Id && rel.attribs.Target) rels.set(rel.attribs.Id, rel.attribs.Target);
  }
  const comments = new Map<string, string>();
  const commentsXml = await xml(zip, "word/comments.xml");
  for (const comment of commentsXml ? elements(find(commentsXml, "w:comments")) : []) {
    const id = comment.attribs?.["w:id"];
    if (id !== undefined) comments.set(id, elements(comment).filter((c) => c.name === "w:p").map(textOf).join("\n"));
  }

  let html = "";
  const paragraphs: DocxParagraph[] = [];
  const emitted = new Set<string>();
  // Comments anchored between paragraphs go at the start of the next one.
  let pending = "";
  let list = false;
  // Comments anchored in code paragraphs go before the block.
  let code: { language: string; lines: string[]; records: DocxParagraph[]; before: string } | null = null;

  const commentHtml = (id?: string) => {
    if (id === undefined || emitted.has(id) || !comments.has(id)) return "";
    emitted.add(id);
    return asComment(comments.get(id)!);
  };

  const closeBlocks = () => {
    if (list) {
      html = html.replace(/\n$/, "</ol>\n");
      list = false;
    }
    if (code) {
      const start = html.length;
      const cls = code.language ? ` class="language-${escapeAttribute(code.language)}"` : "";
      html += `${code.before}<pre><code${cls}>`;
      // Each code paragraph is a line of the block.
      code.lines.forEach((line, i) => {
        if (i) html += "\n";
        const record = code!.records[i];
        record.startIndex = i ? html.length : start;
        html += escapeText(line);
        record.endIndex = html.length;
      });
      html += "</code></pre>\n";
      code.records.at(-1)!.endIndex = html.length;
      code = null;
    }
  };

  /** Flattens a paragraph's inline content into pieces. */
  const inline = (node: X | undefined, out: Piece[], context: { link?: string; tag?: string }) => {
    for (const c of elements(node)) {
      switch (c.name) {
        case "w:r":
          run(c, out, context);
          break;
        case "w:hyperlink": {
          const href = c.attribs?.["r:id"] ? rels.get(c.attribs["r:id"]) : c.attribs?.["w:anchor"] ? `#${c.attribs["w:anchor"]}` : undefined;
          // Each hyperlink is its own link, even next to one with the same target.
          inline(c, out, { ...context, link: href === undefined ? undefined : `${out.length}\u0000${href}` });
          break;
        }
        case "w:sdt": {
          const tag = val(child(child(c, "w:sdtPr"), "w:tag"));
          inline(child(c, "w:sdtContent"), out, tag?.startsWith("dd:") ? { ...context, tag: `${out.length}\u0000${tag}` } : context);
          break;
        }
        case "w:commentRangeStart":
          out.push({ kind: "raw", html: commentHtml(c.attribs?.["w:id"]), ...context });
          break;
        case "w:del":
        case "w:moveFrom":
        case "w:pPr":
        case "w:sdtPr":
          break;
        default:
          // w:ins, w:smartTag, w:fldSimple, w:customXml, and the like hold runs.
          inline(c, out, context);
      }
    }
  };

  const run = (node: X, out: Piece[], context: { link?: string; tag?: string }) => {
    const props = child(node, "w:rPr");
    const styleId = val(child(props, "w:rStyle"));
    const styleName = styleId ? styles.get(styleId) ?? styleId : undefined;
    const format = { b: on(child(props, "w:b")) || styleName === "Strong", i: on(child(props, "w:i")) || styleName === "Emphasis" };
    const style = styleName && styleName !== "Strong" && styleName !== "Emphasis" ? styleName : undefined;
    const text = (t: string) => out.push({ kind: "text", text: t, ...format, style, ...context });
    for (const c of elements(node)) {
      if (c.name === "w:t") text(textIn(c));
      else if (c.name === "w:tab") text("\t");
      else if (c.name === "w:noBreakHyphen") text("-");
      else if ((c.name === "w:br" && !c.attribs?.["w:type"]) || c.name === "w:cr") out.push({ kind: "raw", html: "<br>", ...context });
      else if (c.name === "w:commentReference") out.push({ kind: "raw", html: commentHtml(c.attribs?.["w:id"]), ...context });
      else if (c.name === "w:drawing" || c.name === "mc:AlternateContent") {
        // An AlternateContent's first choice; its fallback repeats it.
        const drawing = c.name === "w:drawing" ? c : find(child(c, "mc:Choice"), "w:drawing");
        const blip = drawing && find(drawing, "a:blip");
        const src = blip?.attribs?.["r:embed"] && rels.get(blip.attribs["r:embed"]);
        if (!src) continue;
        const docPr = find(drawing!, "wp:docPr");
        const alt = docPr?.attribs?.descr ?? docPr?.attribs?.title ?? "";
        out.push({ kind: "raw", html: `<img src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}">`, ...context });
      }
    }
  };

  /** Renders pieces: links and content controls outermost, then style, bold, italic. */
  const render = (pieces: Piece[]) => {
    let out = "";
    for (let i = 0; i < pieces.length; ) {
      const { link, tag } = pieces[i];
      let j = i;
      while (j < pieces.length && pieces[j].link === link && pieces[j].tag === tag) j++;
      let body = "";
      for (let k = i; k < j; ) {
        const piece = pieces[k];
        if (piece.kind === "raw") {
          body += piece.html;
          k++;
          continue;
        }
        let text = "";
        let m = k;
        for (; m < j; m++) {
          const next = pieces[m];
          if (next.kind !== "text" || next.b !== piece.b || next.i !== piece.i || next.style !== piece.style) break;
          text += next.text;
        }
        k = m;
        if (piece.style?.toLowerCase() === INLINE_STATEMENT_STYLE) {
          body += asComment(text);
          continue;
        }
        let part = escapeText(text);
        if (piece.i) part = `<em>${part}</em>`;
        if (piece.b) part = `<strong>${part}</strong>`;
        if (piece.style) part = `<span class="${escapeAttribute(slug(piece.style))}">${part}</span>`;
        body += part;
      }
      if (tag) body = `<span data-tag="${escapeAttribute(tag.split("\u0000")[1])}">${body}</span>`;
      if (link) body = `<a href="${escapeAttribute(link.split("\u0000")[1])}">${body}</a>`;
      out += body;
      i = j;
    }
    return out;
  };

  const paragraph = (node: X) => {
    const props = child(node, "w:pPr");
    const styleId = val(child(props, "w:pStyle"));
    const styleName = styleId ? styles.get(styleId) ?? styleId : "";
    const text = textOf(node);
    const excerpt = text.trim().length > EXCERPT_LENGTH ? `${text.trim().slice(0, EXCERPT_LENGTH)}…` : text.trim();
    const paraId = node.attribs?.["w14:paraId"];
    const record: DocxParagraph = { paragraph: paragraphs.length + 1, ...(paraId && { paraId }), excerpt, startIndex: 0, endIndex: 0 };
    paragraphs.push(record);

    const codeStyle = CODE_STYLE.exec(styleName);
    if (codeStyle) {
      const language = codeStyle[1] ?? "";
      if (code && code.language !== language) closeBlocks();
      if (list) closeBlocks();
      code ??= { language, lines: [], records: [], before: "" };
      const pieces: Piece[] = [];
      inline(node, pieces, {});
      code.before += pending + pieces.map((piece) => (piece.kind === "raw" && piece.html.startsWith("<!--") ? piece.html : "")).join("");
      pending = "";
      code.lines.push(text);
      code.records.push(record);
      return;
    }
    if (code) closeBlocks();

    const pieces: Piece[] = [];
    inline(node, pieces, {});
    const content = pending + render(pieces);
    pending = "";
    const numbered = child(props, "w:numPr") !== undefined;
    if (!numbered && list) closeBlocks();
    record.startIndex = html.length;
    const heading = HEADING_STYLE.exec(styleName);
    if (numbered) {
      html += `${list ? "" : "<ol>"}<li>${content}</li>\n`;
      list = true;
    } else if (heading) html += `<h${heading[1]}>${content}</h${heading[1]}>\n`;
    else html += `<p>${content}</p>\n`;
    record.endIndex = html.length;
  };

  const blocks = (node: X | undefined) => {
    for (const c of elements(node)) {
      if (c.name === "w:p") paragraph(c);
      else if (c.name === "w:commentRangeStart") pending += commentHtml(c.attribs?.["w:id"]);
      // Properties hold no paragraphs. Tables, rows, cells, and content controls do.
      else if (!c.name?.endsWith("Pr") && c.name !== "w:del" && c.name !== "w:moveFrom") blocks(c);
    }
  };

  blocks(find(document, "w:body"));
  closeBlocks();
  if (pending) html += `${pending}\n`;
  return { html, paragraphs };
}

/** The paragraph holding an offset into the converted HTML, else the next one after it. */
export function docxSourceAt(paragraphs: DocxParagraph[], index: number): DocxSource | undefined {
  const hit = paragraphs.find((p) => index < p.endIndex && index >= p.startIndex) ?? paragraphs.find((p) => p.startIndex >= index);
  if (!hit) return undefined;
  const { startIndex, endIndex, ...source } = hit;
  return source;
}
