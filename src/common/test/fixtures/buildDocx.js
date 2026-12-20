// Builds a minimal .docx in memory, for tests and the docx feature fixtures.
// Only the parts the reader looks at: document.xml, styles.xml, comments.xml,
// and the document's rels.
import JSZip from "jszip";

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A run. `opts`: `{ b, i, style }` (style is a styleId). */
export const r = (text, opts = {}) => {
  const props = [opts.style && `<w:rStyle w:val="${opts.style}"/>`, opts.b && "<w:b/>", opts.i && "<w:i/>"].filter(Boolean).join("");
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
};

/** A paragraph. `opts`: `{ style, paraId, numbered }`; `inner` is raw run XML or a string of text. */
export const p = (inner, opts = {}) => {
  const props = [opts.style && `<w:pStyle w:val="${opts.style}"/>`, opts.numbered && '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>']
    .filter(Boolean)
    .join("");
  const id = opts.paraId ? ` w14:paraId="${opts.paraId}"` : "";
  const body = Array.isArray(inner) ? inner.join("") : inner.startsWith("<") ? inner : r(inner);
  return `<w:p${id}>${props ? `<w:pPr>${props}</w:pPr>` : ""}${body}</w:p>`;
};

/** A comment anchored around `inner` runs. */
export const commented = (id, inner) =>
  `<w:commentRangeStart w:id="${id}"/>${inner}<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`;

export const link = (rid, inner) => `<w:hyperlink r:id="${rid}">${inner}</w:hyperlink>`;
export const control = (tag, inner) => `<w:sdt><w:sdtPr><w:tag w:val="${tag}"/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
export const image = (rid, descr) =>
  `<w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture 1" descr="${esc(descr)}"/><a:graphic><a:graphicData><a:blip r:embed="${rid}"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

/** Default styles: id → [type, name]. */
export const STYLES = {
  Heading1: ["paragraph", "heading 1"],
  Code: ["paragraph", "Code"],
  Codebash: ["paragraph", "Code bash"],
  UIControl: ["character", "UI Control"],
  DocDetectiveInline: ["character", "Doc Detective Inline"],
  Strong: ["character", "Strong"],
};

/**
 * @param {object} parts
 * @param {string[]} parts.body - Paragraph XML.
 * @param {Record<string,string|string[]>} [parts.comments] - id → text (an array is one paragraph per entry).
 * @param {Record<string,string>} [parts.links] - rId → external URL.
 * @param {Record<string,string>} [parts.media] - rId → media target (word/media/...).
 * @returns {Promise<Buffer>}
 */
export async function buildDocx({ body, comments = {}, links = {}, media = {}, styles = STYLES }) {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  );
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body.join("")}<w:sectPr/></w:body></w:document>`);
  zip.file(
    "word/styles.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}>${Object.entries(styles)
      .map(([id, [type, name]]) => `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${esc(name)}"/></w:style>`)
      .join("")}</w:styles>`
  );
  const rels = [
    ...Object.entries(links).map(([id, url]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(url)}" TargetMode="External"/>`),
    ...Object.entries(media).map(([id, target]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${esc(target)}"/>`),
  ];
  if (Object.keys(comments).length) {
    rels.push('<Relationship Id="rIdComments" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>');
    zip.file(
      "word/comments.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments ${NS}>${Object.entries(comments)
        .map(([id, text]) => `<w:comment w:id="${id}" w:author="A">${[].concat(text).map((t) => p(t)).join("")}</w:comment>`)
        .join("")}</w:comments>`
    );
  }
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}
