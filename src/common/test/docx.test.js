import { expect } from "chai";
import sinon from "sinon";
import JSZip from "jszip";
import { detectTests, docxToHtml } from "../dist/index.js";
import { defaultFileTypes, detectFileTypeFromContent } from "../dist/fileTypes.js";
import { docxSourceAt, straightenQuotes } from "../dist/detect/docx.js";
import { validate } from "../dist/validate.js";
import { buildDocx, p, r, commented, link, control, image } from "./fixtures/buildDocx.js";

const FILE = "/abs/guide.docx";

// Converts, then detects with the built-in docx fileType.
async function detect(parts, config = {}) {
  const { html, paragraphs } = await docxToHtml(await buildDocx(parts));
  const warn = sinon.stub(console, "warn");
  try {
    const tests = await detectTests({ content: html, filePath: FILE, config: { detectSteps: true, ...config } });
    return { tests, html, paragraphs, warnings: warn.args.map((a) => a[0]) };
  } finally {
    warn.restore();
  }
}
const actions = (test) => test.steps.map(({ location, description, stepId, ...s }) => s);

describe("docx", function () {
  describe("fileType", function () {
    it("is a built-in for .docx files that reads comments and the HTML markup plus Word's own", function () {
      const ft = defaultFileTypes.docx;
      expect(ft).to.equal(defaultFileTypes.docx_1_0);
      expect(ft).to.include({ name: "docx" });
      expect(ft.extensions).to.deep.equal(["docx"]);
      expect(ft.inlineStatements).to.deep.equal({ in: ["comment"] });
      const names = ft.markup.map((m) => m.name);
      for (const name of defaultFileTypes.html.markup.map((m) => m.name)) expect(names).to.include(name);
      expect(names).to.include.members(["clickUiControl", "findUiControl", "clickContentControl", "findContentControl"]);
      const result = validate({ schemaKey: "config_v3", object: { fileTypes: ["docx", structuredClone(ft)] } });
      expect(result.valid, result.errors).to.equal(true);
    });

    it("is in the default fileTypes and the extends enum", function () {
      const config = validate({ schemaKey: "config_v3", object: {}, addDefaults: true });
      expect(config.object.fileTypes).to.include("docx");
      expect(validate({ schemaKey: "config_v3", object: { fileTypes: [{ extends: "docx", extensions: ["dotx"] }] } }).valid).to.equal(true);
    });

    it("isn't guessed from content: converted HTML reads as HTML", function () {
      expect(detectFileTypeFromContent("<!DOCTYPE html><p>x</p>").name).to.equal("html");
    });
  });

  describe("straightenQuotes", function () {
    it("turns Word's curly quotes into straight ones", function () {
      expect(straightenQuotes("step {\u201Cfind\u201D: \u201CDon\u2019t\u201D} \u2018a\u2019 \u201Ex\u201F")).to.equal(`step {"find": "Don't"} 'a' "x"`);
    });
  });

  describe("docxToHtml", function () {
    it("reads paragraphs, bold, italic, headings and escapes text", async function () {
      const { html, paragraphs } = await docxToHtml(
        await buildDocx({ body: [p("Title", { style: "Heading1" }), p([r("a "), r("b", { b: true }), r(" & "), r("i", { i: true }), r(" <x>")])] })
      );
      expect(html).to.equal("<h1>Title</h1>\n<p>a <strong>b</strong> &amp; <em>i</em> &lt;x&gt;</p>\n");
      expect(paragraphs.map((x) => x.paragraph)).to.deep.equal([1, 2]);
      expect(paragraphs[1].excerpt).to.equal("a b & i <x>");
    });

    it("merges adjacent runs with the same formatting", async function () {
      const { html } = await docxToHtml(await buildDocx({ body: [p([r("Sa", { style: "UIControl" }), r("ve", { style: "UIControl" })])] }));
      expect(html).to.equal('<p><span class="ui-control">Save</span></p>\n');
    });

    it("resolves hyperlinks through the rels, and reads images", async function () {
      const { html } = await docxToHtml(
        await buildDocx({ body: [p([r("Go to "), link("rIdL", r("the site")), image("rIdI", "A screenshot")])], links: { rIdL: "https://example.com/a?b=1&c=2" }, media: { rIdI: "media/image1.png" } })
      );
      expect(html).to.equal('<p>Go to <a href="https://example.com/a?b=1&amp;c=2">the site</a><img src="media/image1.png" alt="A screenshot"></p>\n');
    });

    it("joins code paragraphs into one block, with the language from the style name", async function () {
      const { html, paragraphs } = await docxToHtml(
        await buildDocx({ body: [p("echo one", { style: "Codebash" }), p("echo <two>", { style: "Codebash" }), p("plain", { style: "Code" }), p("after")] })
      );
      expect(html).to.equal('<pre><code class="language-bash">echo one\necho &lt;two&gt;</code></pre>\n<pre><code>plain</code></pre>\n<p>after</p>\n');
      expect(paragraphs.map((x) => x.paragraph)).to.deep.equal([1, 2, 3, 4]);
    });

    it("groups numbered paragraphs into a list", async function () {
      const { html } = await docxToHtml(await buildDocx({ body: [p("one", { numbered: true }), p("two", { numbered: true }), p("end")] }));
      expect(html).to.equal("<ol><li>one</li>\n<li>two</li></ol>\n<p>end</p>\n");
    });

    it("emits comments at their anchor, straightening quotes, and drops a missing comments part", async function () {
      const { html } = await docxToHtml(
        await buildDocx({ body: [p([r("Before "), commented(0, r("anchored")), r(" after")])], comments: { 0: ["step {\u201Cfind\u201D:", "\u201Canchored\u201D}"] } })
      );
      expect(html).to.equal('<p>Before <!-- step {"find":\n"anchored"} -->anchored after</p>\n');
      const none = await docxToHtml(await buildDocx({ body: [p([commented(0, r("x"))])] }));
      expect(none.html).to.equal("<p>x</p>\n");
    });

    it("keeps a comment from closing its HTML comment early", async function () {
      const { html } = await docxToHtml(await buildDocx({ body: [p(commented(0, r("x")))], comments: { 0: "a --> b" } }));
      expect(html).to.equal("<p><!-- a -- > b -->x</p>\n");
    });

    it("breaks the --!> comment end too, and leaves other dashes alone", async function () {
      const { html } = await docxToHtml(await buildDocx({ body: [p(commented(0, r("x")))], comments: { 0: "a --!> b ---> c --version" } }));
      expect(html).to.equal("<p><!-- a -- !> b --- > c --version -->x</p>\n");
    });

    it("turns the Doc Detective Inline style into a statement", async function () {
      const { html } = await docxToHtml(await buildDocx({ body: [p([r("Text"), r("step {\u201Cwait\u201D: ", { style: "DocDetectiveInline" }), r("1}", { style: "DocDetectiveInline" })])] }));
      expect(html).to.equal('<p>Text<!-- step {"wait": 1} --></p>\n');
    });

    it("marks content controls tagged dd: with their tag, and passes others through", async function () {
      const { html } = await docxToHtml(await buildDocx({ body: [p([control("dd:click", r("Save")), control("other", r(" x"))])] }));
      expect(html).to.equal('<p><span data-tag="dd:click">Save</span> x</p>\n');
    });

    it("counts paragraphs in tables, keeps paraId, and skips deleted text", async function () {
      const table = `<w:tbl><w:tr><w:tc>${p("cell", { paraId: "1A2B3C4D" })}</w:tc></w:tr></w:tbl>`;
      const del = '<w:p><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:ins><w:r><w:t>kept</w:t></w:r></w:ins></w:p>';
      const { html, paragraphs } = await docxToHtml(await buildDocx({ body: [p("one"), table, del] }));
      expect(html).to.equal("<p>one</p>\n<p>cell</p>\n<p>kept</p>\n");
      expect(paragraphs[1]).to.include({ paragraph: 2, paraId: "1A2B3C4D", excerpt: "cell" });
      expect(paragraphs[2]).to.not.have.property("paraId");
    });

    it("reads breaks, tabs, hyphens, alternate content, and links in every form", async function () {
      const run = (inner) => `<w:r>${inner}</w:r>`;
      const drawing = (inner) => `<w:drawing><wp:inline>${inner}</wp:inline></w:drawing>`;
      const { html } = await docxToHtml(
        await buildDocx({
          body: [
            p([run('<w:t>a</w:t><w:tab/><w:t>b</w:t><w:noBreakHyphen/><w:br/><w:br w:type="page"/><w:cr/><w:t>c</w:t>')]),
            p([
              run(`<mc:AlternateContent><mc:Choice>${drawing('<wp:docPr id="1" title="T"/><a:blip r:embed="rIdI"/>')}</mc:Choice><mc:Fallback>${drawing('<a:blip r:embed="rIdI"/>')}</mc:Fallback></mc:AlternateContent>`),
              run(drawing('<a:blip r:embed="rIdI"/>')),
              run(drawing('<a:blip r:embed="missing"/>')),
              run("<mc:AlternateContent><mc:Choice/></mc:AlternateContent>"),
            ]),
            p(['<w:hyperlink w:anchor="top"><w:r><w:t>up</w:t></w:r></w:hyperlink>', "<w:hyperlink><w:r><w:t>nowhere</w:t></w:r></w:hyperlink>", '<w:sdt><w:sdtPr/></w:sdt>']),
          ],
          media: { rIdI: "media/i.png" },
        })
      );
      expect(html).to.equal(
        '<p>a\tb-<br><br>c</p>\n<p><img src="media/i.png" alt="T"><img src="media/i.png" alt=""></p>\n<p><a href="#top">up</a>nowhere</p>\n'
      );
    });

    it("places comments between paragraphs, in code, and at the end, and closes a list before code", async function () {
      const between = '<w:commentRangeStart w:id="0"/>';
      const inCode = `<w:p><w:pPr><w:pStyle w:val="Codebash"/></w:pPr><w:commentRangeStart w:id="1"/>${image("rIdI", "x")}<w:r><w:t>ls</w:t></w:r></w:p>`;
      const { html, paragraphs } = await docxToHtml(
        await buildDocx({
          body: [between, p("one", { numbered: true }), inCode, '<w:commentRangeStart w:id="2"/>'],
          comments: { 0: "step 0", 1: "step 1", 2: "step 2" },
          media: { rIdI: "media/i.png" },
        })
      );
      expect(html).to.equal('<ol><li><!-- step 0 -->one</li></ol>\n<!-- step 1 --><pre><code class="language-bash">ls</code></pre>\n<!-- step 2 -->\n');
      expect(paragraphs[1]).to.include({ startIndex: html.indexOf("<!-- step 1"), endIndex: html.indexOf("<!-- step 2") });
    });

    it("reads a document with no styles or rels part, using style IDs as names", async function () {
      const zip = new JSZip();
      zip.file(
        "word/document.xml",
        '<w:document xmlns:w="w"><w:body><w:p><w:r><w:rPr><w:rStyle w:val="UIControl"/></w:rPr><w:t>Save</w:t></w:r><w:hyperlink r:id="rId9"><w:r><w:t>x</w:t></w:r></w:hyperlink></w:p><w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr><w:r><w:t>raw</w:t></w:r></w:p></w:body></w:document>'
      );
      const { html } = await docxToHtml(await zip.generateAsync({ type: "nodebuffer" }));
      expect(html).to.equal('<p><span class="uicontrol">Save</span>x</p>\n<pre><code>raw</code></pre>\n');
    });

    it("rejects a file that isn't a .docx", async function () {
      let error;
      try {
        await docxToHtml(Buffer.from("not a zip"));
      } catch (e) {
        error = e;
      }
      expect(error).to.be.an("error");
      const zip = new JSZip();
      zip.file("a.txt", "x");
      error = undefined;
      try {
        await docxToHtml(await zip.generateAsync({ type: "nodebuffer" }));
      } catch (e) {
        error = e;
      }
      expect(error?.message).to.match(/word\/document\.xml/);
    });
  });

  describe("docxSourceAt", function () {
    it("maps an offset to the paragraph that holds it, or the next one", async function () {
      const { html, paragraphs } = await docxToHtml(await buildDocx({ body: [p("one long paragraph of text that keeps going past sixty characters for sure", { paraId: "00AA" }), p("two")] }));
      expect(docxSourceAt(paragraphs, 0)).to.deep.equal({ paragraph: 1, paraId: "00AA", excerpt: "one long paragraph of text that keeps going past sixty chara…" });
      expect(docxSourceAt(paragraphs, html.indexOf("two"))).to.deep.equal({ paragraph: 2, excerpt: "two" });
      expect(docxSourceAt(paragraphs, html.length + 5)).to.equal(undefined);
    });
  });

  describe("detection", function () {
    it("detects comment statements and the shared HTML markup", async function () {
      const { tests } = await detect({
        body: [
          p(commented(0, r("Intro"))),
          p([r("Go to "), link("rIdL", r("the app"))]),
          p([r("Click "), r("Save", { b: true }), r(".")]),
        ],
        comments: { 0: "test {\u201CtestId\u201D: \u201Cdocx\u201D}" },
        links: { rIdL: "http://localhost:8092" },
      });
      expect(tests).to.have.length(1);
      expect(tests[0].testId).to.equal("docx");
      expect(actions(tests[0])).to.deep.equal([{ goTo: "http://localhost:8092" }, { checkLink: "http://localhost:8092" }, { click: "Save" }, { find: "Save" }]);
    });

    it("clicks and finds the UI Control style and dd: content controls", async function () {
      const { tests } = await detect({
        body: [p([r("Click "), r("Save", { style: "UIControl" }), r(". See "), r("Saved", { style: "UIControl" }), r(". Choose "), control("dd:click", r("Next")), r(". "), control("dd:find", r("Done"))])],
      });
      expect(actions(tests[0])).to.deep.equal([{ click: "Save" }, { find: "Save" }, { find: "Saved" }, { click: "Next" }, { find: "Done" }]);
    });

    it("parses converted HTML for a fileType that extends docx, whatever its extension", async function () {
      const { html } = await docxToHtml(await buildDocx({ body: [p([r("Click "), r("Save", { style: "UIControl" })])] }));
      const fileType = { ...structuredClone(defaultFileTypes.docx), name: "word", extends: "docx", extensions: ["dotx"] };
      const tests = await detectTests({ content: html, filePath: "/abs/t.dotx", fileType, config: { detectSteps: true } });
      expect(actions(tests[0])).to.deep.equal([{ click: "Save" }, { find: "Save" }]);
    });

    it("runs code in a language-named Code style, and a plain Code style yields no runCode step", async function () {
      const { tests } = await detect({ body: [p(commented(0, r("x"))), p("echo hi", { style: "Codebash" }), p("echo no", { style: "Code" })], comments: { 0: "test" } });
      expect(actions(tests[0])).to.deep.equal([{ unsafe: true, runCode: { language: "bash", code: "echo hi" } }]);
    });
  });
});
