---
status: proposed
date: 2026-12-20
decision-makers: hawkeyexl
---

# Built-in Word (.docx) file type

## Context and Problem Statement

Many teams write procedures in Microsoft Word. Doc Detective reads every source as UTF-8 text, and a
.docx is a zip of XML parts, so it couldn't read one ([#225](https://github.com/doc-detective/doc-detective/issues/225)).
A spike ([#1297](https://github.com/doc-detective/doc-detective/issues/1297)) read Word's XML
directly into HTML and ran the HTML parser over it. On its test file it recovered 18 of 18 planted
steps, against 9 for pandoc and 13 for mammoth.

How does a .docx become Doc Detective input? Its statements and formatting should be detected like
any other format's, and its results should point back at the Word document.

## Decision Drivers

- No config: `.docx` files under `--input` just work, like `rst` and `gherkin`.
- Reuse the HTML parser and its markup. No new selector kind.
- Existing inline statements work unchanged.
- `doc-detective-common` runs in the CLI, the VS Code extension, and the browser widget, so the
  reader must be browser-safe.
- Word authors type curly quotes without knowing it.
- A result must lead the author to the right paragraph, though no anchor in a .docx is both always
  present and stable.

## Considered Options

- **A. A direct OOXML reader to HTML, with JSZip and htmlparser2, in common.**
- **B. pandoc to HTML or Markdown.**
- **C. mammoth.js to HTML.**
- **D. A plugin or integration, outside core.**

## Decision Outcome

Chosen option: **A**, `docxToHtml()` in `src/common/src/detect/docx.ts`.

### The file type

- New built-in `docx` (versioned key `docx_1_0`): `extensions: ["docx"]`,
  `inlineStatements: { in: ["comment"] }`, and `markup: docxMarkup`.
- `docx` joins the default `fileTypes` list and the `fileTypes` and `extends` enums in `config_v3`.
  `.docx` maps to the HTML parser in `FORMAT_BY_EXTENSION`, and so does a fileType that extends
  `docx`.
- `docxMarkup` is the shared HTML markup plus four definitions:

| Name | Matches | Step |
|---|---|---|
| `clickUiControl` | Text in the "UI Control" character style, after a click verb | `click` |
| `findUiControl` | Text in the "UI Control" character style | `find` |
| `clickContentControl` | A content control tagged `dd:click` | `click` |
| `findContentControl` | A content control tagged `dd:find` | `find` |

Like DITA's `uicontrol`, "Click **UI Control**" yields a `click` and a `find`.

### The conversion

Core converts before detection. A local file whose fileType is `docx`, or extends it, is read as
bytes and converted. A URL whose path ends in `.docx` is fetched with `fetchFile(url, { binary: true })`
and then converted the same way. A file that isn't a zip, or has no `word/document.xml`, is skipped
with a warning naming it. Include expansion skips Word files: Word has no include syntax.

`docxToHtml()` reads `document.xml`, `styles.xml`, `comments.xml`, and the document's rels:

| Word | HTML |
|---|---|
| Paragraph | `<p>` |
| Paragraph style "heading N" | `<hN>` |
| Paragraph with numbering | `<li>`, consecutive ones in one `<ol>` |
| Paragraph style "Code" or "Code &lt;language&gt;" | One line of a `<pre><code class="language-<language>">` block, consecutive ones joined |
| Bold, italic, or the "Strong" and "Emphasis" styles | `<strong>`, `<em>` |
| Any other character style | `<span class="<slug of name>">`, so "UI Control" is `ui-control` |
| Hyperlink | `<a href>`, resolved through the rels, or `#anchor` |
| Picture | `<img src alt>`, with the picture's description as alt text |
| Content control tagged `dd:<x>` | `<span data-tag="dd:<x>">` |
| Comment | `<!-- text -->` at its range start, else at its reference |
| Character style "Doc Detective Inline" | `<!-- text -->` in place |
| Deleted text | Nothing |

Adjacent runs with the same formatting merge, since Word splits runs freely. Each block is one line
of HTML. A comment anchored between paragraphs goes at the start of the next one, and one anchored in
a code paragraph goes before the code block. Table cells read as paragraphs.

Comment and "Doc Detective Inline" text has its curly quotes (`“ ” „ ‟ ‘ ’ ‚ ‛`) straightened. Prose
doesn't, so `find` looks for the text the page shows.

### Source mapping

`location.line`, `startIndex`, and `endIndex` describe the converted HTML, which nobody sees. So
`location` gains an optional `source` object, on tests and steps:

- `paragraph`: 1-indexed position among the body's paragraphs, table cells included.
- `paraId`: the paragraph's `w14:paraId`, when the saving app wrote one. Word does; LibreOffice drops
  them.
- `excerpt`: the paragraph's text, cut to 60 characters with `…`.

A statement maps to the paragraph its HTML sits in, else the next paragraph.

### Out of scope

ADDIN fields and bookmarks aren't read as statements. Document variables, custom XML, headers,
footers, footnotes and text boxes aren't read. Nested list levels and numbering formats aren't kept.
No other statement containers are read, such as the "Doc Detective Statement" paragraph style or a
`doc-detective` content control. Screenshots aren't written back into the .docx. `audit` and
captions from prose don't read .docx sources.

### Consequences

- Good: `.docx` files under `--input` run, with no config and no external tool.
- Good: everything downstream is the HTML path, so new HTML markup reaches Word for free.
- Good: a result names a paragraph number, an excerpt, and when present a `paraId`.
- Bad: a new dependency, JSZip, in common. It's browser-safe and already in the tree through another
  package.
- Bad: a plain "Code" style gives no language, so it produces no `runCode` step. Authors name the
  language in the style, as in "Code bash".
- Bad: reviewer comments that start with "test" or "step" read as statements and can warn. There's
  no marker requirement.
- Neutral: XML prefixes are matched as Word writes them (`w:`, `r:`, `a:`, `wp:`, `mc:`). A file
  that binds other prefixes isn't read.

### Confirmation

- `src/common/test/docx.test.js` covers the reader, the file type, quote straightening, source
  mapping, and detection, from .docx files it builds with `test/fixtures/buildDocx.js`.
  `validate.test.js` covers the schema.
- `test/docx.test.js` covers core: a local file, a fileType that extends `docx`, a fileTypes list
  without it, a file that isn't a .docx, and a remote file.
- `test/core-artifacts/docx/` runs the built files through the real CLI, via `run-docx.cjs`, which
  turns step detection on. Every spec resolves to PASS or SKIPPED.

## Pros and Cons of the Options

### A. Direct OOXML reader

- Good: keeps comments at their anchor, character and paragraph styles, and content controls, which
  the statements and markup need.
- Good: browser-safe, about 300 lines.
- Bad: Doc Detective owns an OOXML subset.

### B. pandoc

- Good: mature, many formats.
- Bad: a system binary, unavailable in the browser and VS Code extension.
- Bad: kept 9 of 18 planted steps in the spike. It drops comments and custom styles.

### C. mammoth.js

- Good: browser-safe, maps styles.
- Bad: kept 13 of 18. Comments lose their anchors, and content controls are flattened.

### D. A plugin or integration

- Good: nothing in core.
- Bad: a .docx is a file format with no account or API. It belongs beside Markdown and DITA. A
  SharePoint or Drive store adapter can hand a downloaded file to this type later.
