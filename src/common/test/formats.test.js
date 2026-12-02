import { expect } from "chai";
import sinon from "sinon";
import { detectTests } from "../dist/index.js";
import { parseMarkup } from "../dist/detect/markup.js";
import { parseAsciidoc } from "../dist/detect/asciidoc.js";
import { parseRst } from "../dist/detect/rst.js";
import { parseMarkdown } from "../dist/detect/markdown.js";

// Runs detection on a string with one custom fileType, collecting warnings.
async function detect(content, fileType, filePath) {
  const warn = sinon.stub(console, "warn");
  try {
    const tests = await detectTests({ content, filePath, fileType, config: { detectSteps: true } });
    return { steps: tests.flatMap((t) => t.steps).map(({ location, ...s }) => s), warnings: warn.args.map((a) => a[0]) };
  } finally {
    warn.restore();
  }
}
const pick = (nodes, kind) => nodes.filter((n) => n.kind === kind);
const sourceOf = (content, n) => content.slice(n.startIndex, n.endIndex);

describe("formats", function () {
  describe("HTML", function () {
    const html = [
      "<!DOCTYPE html>",
      '<html><body><!-- test {"testId": "a"} -->',
      '<p>Go to <a href="https://x.com" title="X" class="ext">the site</a>, then click <strong>Save</strong> or <b>Keep</b>, and see <em>Results</em> or <i>more</i>.</p>',
      '<p>Type &quot;a&quot; and <code>Type "code"</code>.</p>',
      '<img src="s.png" alt="Shot" class="screenshot wide">',
      '<pre><code class="language-bash">echo &lt;hi&gt;\n&lt;!-- step {"find": "no"} --&gt;</code></pre>',
      '<pre><!-- step {"find": "no"} --><b>plain</b></pre>',
      "<script>var a = '<!-- test -->';</script>",
      '<button data-x="1">Go</button>',
      "</body></html>",
    ].join("\n");
    const nodes = parseMarkup(html, "html");

    it("reads comments outside code, with exact spans", function () {
      const comments = pick(nodes, "comment");
      expect(comments.map((c) => c.content)).to.deep.equal(['test {"testId": "a"}']);
      expect(sourceOf(html, comments[0])).to.equal('<!-- test {"testId": "a"} -->');
    });

    it("reads links, images, and formatting", function () {
      const link = pick(nodes, "link")[0];
      expect(link).to.include({ url: "https://x.com", title: "X", text: "the site", before: "Go to " });
      expect(link.attributes).to.deep.equal({ href: "https://x.com", title: "X", class: "ext" });
      expect(sourceOf(html, link)).to.equal('<a href="https://x.com" title="X" class="ext">the site</a>');
      expect(pick(nodes, "strong").map((n) => n.text)).to.deep.equal(["Save", "Keep"]);
      expect(pick(nodes, "emphasis").map((n) => n.text)).to.deep.equal(["Results", "more"]);
      expect(pick(nodes, "strong")[0].before).to.equal('Go to <a href="https://x.com" title="X" class="ext">the site</a>, then click ');
      expect(pick(nodes, "image")[0]).to.include({ src: "s.png", alt: "Shot" });
      expect(pick(nodes, "image")[0].attributes.class).to.equal("screenshot wide");
    });

    it("reads code blocks, with a language from the class", function () {
      const blocks = pick(nodes, "codeBlock");
      expect(blocks.map((b) => [b.language, b.meta, b.content])).to.deep.equal([
        ["bash", "", 'echo <hi>\n<!-- step {"find": "no"} -->'],
        ["", "", "plain"],
      ]);
    });

    it("reads prose as raw source, outside code and formatting", function () {
      const texts = pick(nodes, "text").map((n) => n.text);
      expect(texts).to.include("Type &quot;a&quot; and ");
      expect(texts.some((t) => t.includes("code") || t.includes("Save") || t.includes("var a"))).to.equal(false);
      for (const n of pick(nodes, "text")) expect(sourceOf(html, n)).to.equal(n.text);
    });

    it("reads other tags as elements", function () {
      const button = pick(nodes, "element").find((n) => n.tag === "button");
      expect(button).to.include({ content: "Go" });
      expect(button.attributes).to.deep.equal({ "data-x": "1" });
    });

    it("handles links without href, images without src, and code without a class", function () {
      const nodes = parseMarkup('<p><a name="top">Top</a> <img alt="A" title="T"></p><pre><code>x</code></pre>', "html");
      expect(pick(nodes, "link")).to.deep.equal([]);
      expect(pick(nodes, "element").find((n) => n.tag === "a")).to.include({ content: "Top" });
      expect(pick(nodes, "image")[0]).to.include({ src: "", alt: "A", title: "T" });
      expect(pick(nodes, "codeBlock")[0]).to.include({ language: "", content: "x" });
    });

    it("carries a nested code element's attributes onto its code block", function () {
      const nodes = parseMarkup('<pre><code id="c" class="language-bash procedure">x</code></pre><pre id="p" class="a"><code id="c" class="b">y</code></pre>', "html");
      expect(pick(nodes, "codeBlock").map((n) => n.attributes)).to.deep.equal([
        { id: "c", class: "language-bash procedure" },
        { id: "p", class: "a b" },
      ]);
    });

    it("takes the nested attributes from the code element, not an earlier tag", function () {
      const nodes = parseMarkup('<pre><span class="prompt">$</span><code id="c" class="language-bash">y</code></pre>', "html");
      expect(pick(nodes, "codeBlock").map((n) => [n.language, n.attributes])).to.deep.equal([["bash", { id: "c", class: "language-bash" }]]);
    });

    it("never throws on broken markup", function () {
      expect(() => parseMarkup("<p><b>unclosed <a href='x'>", "html")).not.to.throw();
      expect(pick(parseMarkup("<p><b>unclosed", "html"), "strong")[0]).to.include({ text: "unclosed" });
    });
  });

  describe("DITA", function () {
    const dita = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE task PUBLIC "-//OASIS//DTD DITA Task//EN" "task.dtd">',
      '<task id="t"><title>T</title><taskbody>',
      '<?doc-detective test {"testId": "dita"} ?>',
      '<data name="doc-detective" value=\'step {"find": "x"}\'/>',
      "<steps><step><cmd>Type <userinput>kittens</userinput> into the <uicontrol>Search</uicontrol> box, then click <b>Go</b>.</cmd></step></steps>",
      '<codeblock outputclass="language-bash">echo hi</codeblock>',
      '<p>See <xref href="https://x.com" scope="external">X</xref> and <i>this</i>.</p>',
      '<image href="s.png" outputclass="screenshot"><alt>Shot</alt></image>',
      "<!-- test end -->",
      "</taskbody></task>",
    ].join("\n");
    const nodes = parseMarkup(dita, "dita");

    it("reads comments and doc-detective processing instructions", function () {
      expect(pick(nodes, "comment").map((c) => c.content)).to.deep.equal(['test {"testId": "dita"}', "test end"]);
    });

    it("reads elements, with attributes and content", function () {
      const data = pick(nodes, "element").find((n) => n.tag === "data");
      expect(data.attributes).to.deep.equal({ name: "doc-detective", value: 'step {"find": "x"}' });
      const control = pick(nodes, "element").find((n) => n.tag === "uicontrol");
      expect(control).to.include({ content: "Search", before: "Type <userinput>kittens</userinput> into the " });
      expect(pick(nodes, "element").find((n) => n.tag === "xref").attributes).to.deep.equal({ href: "https://x.com", scope: "external" });
    });

    it("maps b, i, codeblock, and image to their kinds", function () {
      expect(pick(nodes, "strong").map((n) => n.text)).to.deep.equal(["Go"]);
      expect(pick(nodes, "emphasis").map((n) => n.text)).to.deep.equal(["this"]);
      expect(pick(nodes, "codeBlock")[0]).to.include({ language: "bash", content: "echo hi" });
      const image = pick(nodes, "image")[0];
      expect(image).to.include({ src: "s.png", alt: "Shot" });
      expect(image.attributes).to.deep.equal({ href: "s.png", outputclass: "screenshot", class: "screenshot" });
      expect(pick(nodes, "link")).to.deep.equal([]);
    });

    it("keeps tag case", function () {
      expect(pick(parseMarkup("<Topic><MyTag>x</MyTag></Topic>", "dita"), "element").map((n) => n.tag)).to.deep.equal(["Topic", "MyTag"]);
    });
  });

  describe("AsciiDoc", function () {
    const adoc = [
      "= Title",
      ":toc:",
      "",
      '// (test {"testId": "adoc"})',
      "Go to https://x.com[the site] or link:https://y.com[Y], then click *Save* and **Keep**.",
      "See _Results_ and __more__, but not `*code*` or snake_case_name.",
      "",
      "////",
      'step {"find": "block"}',
      "////",
      "",
      "[source,python,testIgnore]",
      "----",
      '// (step {"find": "no"})',
      "print(1)",
      "----",
      "",
      "....",
      "literal",
      "....",
      "",
      "[.screenshot]",
      "image::a.png[Alt A]",
      "",
      'image::b.png[Alt B, role="screenshot wide", width=100]',
      "",
      "Inline image:c.png[] here.",
      "",
      "  indented literal *not bold*",
      "",
      "Text // (step not a comment)",
      "",
      "* list item with *bold*",
    ].join("\n");
    const nodes = parseAsciidoc(adoc);

    it("reads line and block comments at the start of a line", function () {
      expect(pick(nodes, "comment").map((c) => c.content)).to.deep.equal(['(test {"testId": "adoc"})', 'step {"find": "block"}']);
    });

    it("reads links in both forms", function () {
      expect(pick(nodes, "link").map((n) => [n.url, n.text, n.before])).to.deep.equal([
        ["https://x.com", "the site", "Go to "],
        ["https://y.com", "Y", "Go to https://x.com[the site] or "],
      ]);
    });

    it("reads constrained and unconstrained formatting, but not code or words", function () {
      expect(pick(nodes, "strong").map((n) => n.text)).to.deep.equal(["Save", "Keep", "bold"]);
      expect(pick(nodes, "emphasis").map((n) => n.text)).to.deep.equal(["Results", "more"]);
    });

    it("reads listings with language and meta, and literal blocks", function () {
      expect(pick(nodes, "codeBlock").map((b) => [b.language, b.meta, b.content])).to.deep.equal([
        ["python", "testIgnore", '// (step {"find": "no"})\nprint(1)'],
        ["", "", "literal"],
      ]);
    });

    it("reads a language only from the source style, with or without options", function () {
      const blocks = pick(parseAsciidoc("[sourceCode,python]\n----\nx\n----\n\n[source%linenums,bash]\n----\ny\n----\n"), "codeBlock");
      expect(blocks.map((b) => b.language)).to.deep.equal(["", "bash"]);
    });

    it("reads a block's id and roles as attributes", function () {
      const adoc = "[source#install.procedure.testIgnore,bash]\n----\na\n----\n\n[source#only,bash]\n----\nb\n----\n\n[.only,bash]\n----\nc\n----\n\n----\nd\n----\n";
      expect(pick(parseAsciidoc(adoc), "codeBlock").map((b) => b.attributes)).to.deep.equal([
        { id: "install", class: "procedure testIgnore" },
        { id: "only" },
        { class: "only" },
        undefined,
      ]);
    });

    it("reads images, with roles as classes", function () {
      expect(pick(nodes, "image").map((n) => [n.src, n.alt, n.attributes?.class])).to.deep.equal([
        ["a.png", "Alt A", "screenshot"],
        ["b.png", "Alt B", "screenshot wide"],
        ["c.png", "", undefined],
      ]);
    });

    it("skips indented literal paragraphs and attribute entries", function () {
      const texts = pick(nodes, "text").map((n) => n.text);
      expect(texts.some((t) => t.includes("indented") || t.includes(":toc:"))).to.equal(false);
      expect(texts).to.include("Text // (step not a comment)");
      for (const n of pick(nodes, "text")) expect(sourceOf(adoc, n)).to.equal(n.text);
    });

    it("handles IDs, bare source lines, passthrough blocks, long literal paragraphs, and empty link text", function () {
      const nodes = parseAsciidoc([
        "[#intro.screenshot]",
        "image::a.png[A]",
        "",
        "[source]",
        "----",
        "x",
        "----",
        "",
        "++++",
        '<!-- step {"find": "no"} -->',
        "++++",
        "",
        "  literal one",
        "  literal two *no*",
        "",
        "See https://x.com[].",
      ].join("\n"));
      expect(pick(nodes, "image")[0].attributes).to.deep.equal({ id: "intro", class: "screenshot" });
      expect(pick(nodes, "codeBlock")[0]).to.include({ language: "", meta: "", content: "x" });
      expect(pick(nodes, "comment")).to.deep.equal([]);
      expect(pick(nodes, "strong")).to.deep.equal([]);
      expect(pick(nodes, "link")[0]).to.include({ url: "https://x.com", text: "https://x.com" });
    });

    it("handles CRLF and unclosed blocks", function () {
      const crlf = parseAsciidoc("// (step {})\r\n----\r\nopen");
      expect(pick(crlf, "comment")[0]).to.include({ content: "(step {})", endIndex: 12 });
      expect(pick(crlf, "codeBlock")[0]).to.include({ content: "open" });
      expect(pick(parseAsciidoc("////\nnever closed"), "comment")[0]).to.include({ content: "never closed" });
    });
  });

  describe("reStructuredText", function () {
    const rst = [
      "Title",
      "=====",
      "",
      ":orphan:",
      "",
      '.. test {"testId": "rst"}',
      "",
      "Go to `the site <https://x.com>`_ or https://y.com, then click **Save** and *Keep*.",
      "See ``**code**``, `interpreted *x*`, :guilabel:`Role`, 2*3*4, and snake_case.",
      "",
      "..",
      '   step {"find": "block"}',
      "",
      ".. note:: Directive **argument**",
      "",
      "   Body with **inside**.",
      "",
      ".. code-block:: python",
      "   :class: testIgnore",
      "   :linenos:",
      "",
      '   .. step {"find": "no"}',
      "   print(1)",
      "",
      "Literal follows::",
      "",
      "   literal **no**",
      "",
      ".. image:: a.png",
      "   :alt: Alt A",
      "   :class: screenshot wide",
      "",
      ".. figure:: b.png",
      "",
      "   Caption with **caption**.",
      "",
      ".. _target: https://z.com",
      ".. [1] A footnote with **no**.",
      ".. |sub| image:: s.png",
      "",
      ".. raw:: html",
      "",
      '   <!-- step {"find": "no"} -->',
      "",
      "* list item with **bold**",
    ].join("\n");
    const nodes = parseRst(rst);

    it("reads comments, single-line and as an indented block, but not targets, footnotes, or substitutions", function () {
      expect(pick(nodes, "comment").map((c) => c.content)).to.deep.equal(['test {"testId": "rst"}', 'step {"find": "block"}']);
      expect(sourceOf(rst, pick(nodes, "comment")[0])).to.equal('.. test {"testId": "rst"}');
    });

    it("reads embedded and bare links", function () {
      expect(pick(nodes, "link").map((n) => [n.url, n.text, n.before])).to.deep.equal([
        ["https://x.com", "the site", "Go to "],
        ["https://y.com", "https://y.com", "Go to `the site <https://x.com>`_ or "],
      ]);
    });

    it("reads strong and emphasis, but not literals, interpreted text, roles, or words", function () {
      expect(pick(nodes, "strong").map((n) => n.text)).to.deep.equal(["Save", "inside", "caption", "bold"]);
      expect(pick(nodes, "emphasis").map((n) => n.text)).to.deep.equal(["Keep"]);
    });

    it("reads code directives with language and options, and literal blocks", function () {
      expect(pick(nodes, "codeBlock").map((b) => [b.language, b.meta, b.content])).to.deep.equal([
        ["python", ":class: testIgnore :linenos:", '.. step {"find": "no"}\nprint(1)'],
        ["", "", "literal **no**"],
      ]);
    });

    it("reads image and figure directives, with classes and alt text", function () {
      expect(pick(nodes, "image").map((n) => [n.src, n.alt, n.attributes?.class])).to.deep.equal([
        ["a.png", "Alt A", "screenshot wide"],
        ["b.png", "", undefined],
      ]);
    });

    it("keeps text spans exact, and skips adornments and raw blocks", function () {
      const texts = pick(nodes, "text").map((n) => n.text);
      expect(texts.some((t) => t.includes("====") || t.includes("<!--"))).to.equal(false);
      expect(texts.join("|")).to.include("Literal follows::");
      for (const n of pick(nodes, "text")) expect(sourceOf(rst, n)).to.equal(n.text);
    });

    it("reads code directives with no language, and the code alias", function () {
      const blocks = pick(parseRst(".. code-block::\n\n   x\n\n.. code:: bash\n\n   y\n\n.. sourcecode:: js\n\n   z\n"), "codeBlock");
      expect(blocks.map((b) => [b.language, b.content])).to.deep.equal([["", "x"], ["bash", "y"], ["js", "z"]]);
    });

    it("scans long runs of tabs in comments, directives, and options in linear time", function () {
      const tabs = "\t".repeat(40000);
      for (const content of [`..${tabs}x`, `.. 0::${tabs}x`, `.. code-block:: bash\n   :a:${tabs}x\n\n   y`, `See \`${tabs}x`]) {
        const started = performance.now();
        parseRst(content);
        expect(performance.now() - started, JSON.stringify(content.slice(0, 20))).to.be.below(500);
      }
    });

    it("scans many unclosed strong openers on one line in linear time", function () {
      const started = performance.now();
      parseRst("**x ".repeat(40000));
      expect(performance.now() - started).to.be.below(500);
    });

    it("skips escaped formatting delimiters", function () {
      const nodes = parseRst("See \\**Save** and \\*Keep*, but **Bold** and \\\\*Em*.");
      expect(pick(nodes, "strong").map((n) => n.text)).to.deep.equal(["Bold"]);
      expect(pick(nodes, "emphasis").map((n) => n.text)).to.deep.equal(["Em"]);
    });

    it("reads a quoted literal block after `::`", function () {
      const nodes = parseRst("Example::\n\n> **Delete**\n> rm x\n\nAfter **Keep**.\n");
      expect(pick(nodes, "codeBlock").map((b) => b.content)).to.deep.equal(["> **Delete**\n> rm x"]);
      expect(pick(nodes, "strong").map((n) => n.text)).to.deep.equal(["Keep"]);
    });

    it("keeps an inline literal open across line breaks", function () {
      const rst = "Example ``literal\nClick **Delete**\nend`` then **Keep**.\n\n``open\n\nNew **para**.\n";
      const nodes = parseRst(rst);
      expect(pick(nodes, "strong").map((n) => n.text)).to.deep.equal(["Keep", "para"]);
      for (const n of pick(nodes, "text")) expect(n.text).to.not.include("Delete");
    });

    it("closes a wrapped inline literal only at a valid closer, past adornment-shaped lines", function () {
      const strong = (rst) => pick(parseRst(rst), "strong").map((n) => n.text);
      // An adornment-shaped line inside the literal is literal text, not a title underline.
      expect(strong("Example ``literal\n---\n**Delete**\nend``.\n")).to.deep.equal([]);
      // A `` after whitespace can't close the literal.
      expect(strong("Example ``literal\nstill `` inside **Delete**\nend`` then **Keep**.\n")).to.deep.equal(["Keep"]);
      // After the closer, the rest of the line scans from there, so a second literal pairs up.
      expect(strong("Example ``first\nend`` and ``second`` then **Keep**.\nNext **Also**.\n")).to.deep.equal(["Keep", "Also"]);
    });

    it("handles an empty code directive, a link with no text, and an open literal before markup", function () {
      const nodes = parseRst(".. code-block:: bash\n\nSee `<https://x.com>`_ and ``open **no**\nstill **no** end`` then **yes**.\n");
      expect(pick(nodes, "codeBlock")[0]).to.include({ language: "bash", content: "" });
      expect(pick(nodes, "link")[0]).to.include({ url: "https://x.com", text: "https://x.com" });
      expect(pick(nodes, "strong").map((n) => n.text)).to.deep.equal(["yes"]);
    });

    it("handles CRLF, a body that runs to the end, an empty comment, and an expanded literal marker", function () {
      const crlf = parseRst(".. step {}\r\n\r\n.. code-block:: bash\r\n\r\n   open");
      expect(pick(crlf, "comment")[0]).to.include({ content: "step {}", endIndex: 10 });
      expect(pick(crlf, "codeBlock")[0]).to.include({ content: "open" });
      const empty = parseRst("..\n\n   A quote with **bold**.\n\n::\n\n   lit\n");
      expect(pick(empty, "comment")).to.deep.equal([]);
      expect(pick(empty, "strong").map((n) => n.text)).to.deep.equal(["bold"]);
      expect(pick(empty, "codeBlock").map((b) => b.content)).to.deep.equal(["lit"]);
    });
  });

  describe("Markdown attribute lists", function () {
    it("reads a link's or image's trailing attribute list, up to the first closing brace", function () {
      const md = '[a](b){.x #y k="v"} [c](d){title="y{z"} ![i](s){width=3}\n[e](f){a}{b} [g](h) {.no}';
      const nodes = pick(parseMarkdown(md), "link").concat(pick(parseMarkdown(md), "image"));
      expect(nodes.map((n) => [n.startIndex, n.endIndex, n.attributes])).to.deep.equal([
        [0, 19, { class: "x", id: "y", k: "v" }],
        [20, 39, { title: "y{z" }],
        [57, 66, { a: true }],
        [70, 76, undefined],
        [40, 56, { width: "3" }],
      ]);
    });

    it("scans many unclosed attribute lists in linear time", function () {
      // Each `{` used to rescan to the end of the content for a `}`.
      const time = (content) => {
        const started = performance.now();
        const nodes = parseMarkdown(content);
        return [performance.now() - started, nodes];
      };
      const [plain] = time("[a](b) ".repeat(30000));
      const [braced, nodes] = time("[a](b){".repeat(30000));
      expect(pick(nodes, "link").filter((n) => n.attributes)).to.deep.equal([]);
      expect(braced).to.be.below(plain * 3 + 200);
    });
  });

  describe("HTML inside Markdown", function () {
    it("reads inline HTML tags as their kinds, and keeps Markdown's prose", function () {
      const md = 'Go to <a href="https://x.com">the site</a> and press <kbd>Enter</kbd>. <code>Type "x"</code>\n';
      const nodes = parseMarkdown(md);
      expect(pick(nodes, "link")[0]).to.include({ url: "https://x.com", text: "the site", before: "Go to " });
      expect(pick(nodes, "element").map((n) => n.tag)).to.deep.equal(["kbd"]);
      expect(pick(nodes, "text").map((n) => n.text).join("|")).to.include('Type "x"');
    });

    it("reads block HTML, including its prose", function () {
      const md = 'Intro.\n\n<div class="note">\n<p>Click <b>Save</b>.</p>\n<!-- step {"find": "a"} -->\n</div>\n';
      const nodes = parseMarkdown(md);
      expect(pick(nodes, "strong")[0]).to.include({ text: "Save", before: "Click " });
      expect(pick(nodes, "comment").map((n) => n.content)).to.deep.equal(['step {"find": "a"}']);
      expect(pick(nodes, "element").map((n) => n.tag)).to.deep.equal(["div", "p"]);
      expect(pick(nodes, "text").map((n) => n.text)).to.include("Click ");
    });

    it("maps lowercase JSX tags in .mdx to HTML kinds, with className as class", function () {
      const nodes = parseMarkdown('Open <a href="https://x.com">X</a> and <img src="s.png" alt="S" className="screenshot" />, then <Note className="n">keep</Note> <strong>Bold</strong> <em>It</em> <a name="top">no link</a> <img />.\n', true);
      expect(pick(nodes, "link")).to.have.lengthOf(1);
      expect(pick(nodes, "link")[0]).to.include({ url: "https://x.com", text: "X" });
      expect(pick(nodes, "image").map((n) => [n.src, n.alt])).to.deep.equal([["s.png", "S"], ["", ""]]);
      expect(pick(nodes, "image")[0].attributes.class).to.equal("screenshot");
      expect(pick(nodes, "strong").map((n) => n.text)).to.deep.equal(["Bold"]);
      expect(pick(nodes, "emphasis").map((n) => n.text)).to.deep.equal(["It"]);
      // Components keep className. A lowercase tag with no HTML kind, or an <a> with no href, is an element.
      expect(pick(nodes, "element").map((n) => [n.tag, n.attributes])).to.deep.equal([["Note", { className: "n" }], ["a", { name: "top" }]]);
    });
  });

  describe("detection", function () {
    it("parses each format by extension", async function () {
      const fileType = (extensions) => ({ name: "docs", extensions, inlineStatements: { in: ["comment"] }, markup: [{ strong: {}, actions: ["find"] }] });
      const cases = [
        ["doc.html", ["html"], '<!-- step {"goTo": "https://h.com"} -->\n<p><b>a</b></p>'],
        ["doc.dita", ["dita"], '<topic><body><?doc-detective step {"goTo": "https://d.com"} ?><p><b>a</b></p></body></topic>'],
        ["doc.adoc", ["adoc"], '// step {"goTo": "https://a.com"}\n\n*a*'],
        ["doc.rst", ["rst"], '.. step {"goTo": "https://r.com"}\n\n**a**'],
      ];
      for (const [file, exts, content] of cases) {
        const { steps, warnings } = await detect(content, fileType(exts), file);
        expect(steps, file).to.have.lengthOf(2);
        expect(steps[1], file).to.deep.equal({ find: "a" });
        expect(warnings, file).to.deep.equal([]);
      }
    });

    it("parses by extends when the extension isn't known", async function () {
      const fileType = { name: "x", extends: "dita", extensions: ["xmlx"], markup: [{ element: "uicontrol", actions: ["click"] }] };
      expect((await detect("<p><uicontrol>Go</uicontrol></p>", fileType, "doc.xmlx")).steps).to.deep.equal([{ click: "Go" }]);
      const rst = { name: "y", extends: "rst", extensions: ["txt"], inlineStatements: { in: ["comment"] }, markup: [{ strong: {}, actions: ["find"] }] };
      expect((await detect('.. step {"find": "a"}\n\n**b**\n', rst, "doc.txt")).steps).to.deep.equal([{ find: "a" }, { find: "b" }]);
    });
  });
});
