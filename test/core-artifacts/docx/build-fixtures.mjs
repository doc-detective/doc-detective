// Writes this folder's .docx fixtures (ADR 01312). Rerun after changing it:
//
//   node test/core-artifacts/docx/build-fixtures.mjs
//
// The files are committed, so a fixture run needs no build step.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocx, p, r, commented, link, control, STYLES } from "../../../src/common/test/fixtures/buildDocx.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// Word's AutoFormat quotes, which detection straightens inside statements.
const q = (json) => json.replace(/"([^"]*)"/g, "\u201C$1\u201D");

async function write(name, paragraphs) {
  const comments = {};
  const body = paragraphs.map((para) => {
    if (para.comment) {
      const id = Object.keys(comments).length;
      comments[id] = para.comment;
      return p(commented(id, r(para.text)), para.opts);
    }
    return para.xml;
  });
  fs.writeFileSync(path.join(here, name), await buildDocx({ body, comments, styles: { ...STYLES, Codejavascript: ["paragraph", "Code javascript"] }, links: { rIdApp: "http://localhost:8092/click-shorthand.html" } }));
}

// Statements only: no browser, so it passes on every runner.
await write("statements.docx", [
  { comment: q('test {"testId": "docx-statements", "description": "Comment statements in a .docx, with Word\'s curly quotes."}'), text: "Statements in Word comments" },
  { comment: q('step {"runShell": "node -v"}'), text: "A step in a comment." },
  { xml: p([r("A step in the hidden style. "), r(q('step {"runShell": "node --version"}'), { style: "DocDetectiveInline" })]) },
  { comment: "test ignore start", text: "Ignored from here." },
  { comment: q('step {"runShell": "exit 1"}'), text: "This step would fail." },
  { comment: "test ignore end", text: "Back on." },
  { comment: "test end", text: "The end." },
]);

// Word formatting the built-in markup reads, against the test server. Run
// directly, with step detection off, it has no steps, so run-docx.cjs runs it
// with detection on. Its code paragraph runs only with allowUnsafeSteps.
await write("markup.docx", [
  { comment: q('test {"testId": "docx-markup", "description": "Hyperlinks, the UI Control style, and dd: content controls become steps.", "detectSteps": true}'), text: "Markup in Word" },
  { xml: p([r("Go to "), link("rIdApp", r("the test page")), r(".")]) },
  { xml: p([r("Click "), r("Reveal by text", { style: "UIControl" }), r(".")]) },
  { xml: p([r("The page shows "), control("dd:find", r("Text click landed")), r(".")]) },
  { xml: p([r("Then press "), control("dd:click", r("Reveal by object")), r(".")]) },
  { xml: p([r("The page shows "), control("dd:find", r("Object click landed")), r(".")]) },
  { xml: p('console.log("from Word")', { style: "Codejavascript" }) },
  { xml: p("plain code runs nothing", { style: "Code" }) },
  { comment: "test end", text: "The end." },
]);
