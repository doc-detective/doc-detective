// `doc-detective audit`, in process: output shapes, credit across files, and
// exit codes (ADR 01213).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sinon from "sinon";
import { auditHandler } from "../dist/audit/command.js";
import { renderText, summarize } from "../dist/audit/index.js";

const page = [
  "# Install",
  "",
  "1. Open a terminal.",
  "2. Install the CLI:",
  "",
  "   ```bash {#install}",
  "   npm i -g doc-detective",
  "   ```",
  "",
  "3. Check the version.",
  "",
  "See [the site](https://example.com).",
  "",
].join("\n");

describe("audit command", function () {
  let dir, cwd, out, err, exitCode;

  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-audit-"));
    cwd = process.cwd();
    process.chdir(dir);
    exitCode = process.exitCode;
    out = sinon.stub(process.stdout, "write").returns(true);
    err = sinon.stub(process.stderr, "write").returns(true);
  });

  afterEach(function () {
    out.restore();
    err.restore();
    process.exitCode = exitCode;
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const stdout = () => out.args.map((a) => String(a[0])).join("");
  const run = async (args) => {
    await auditHandler({ envFile: false, ...args });
    out.restore();
    err.restore();
    return stdout();
  };

  it("prints the text report", async function () {
    fs.writeFileSync(path.join(dir, "install.md"), page);
    const text = await run({ input: dir });
    assert.match(text, /^Procedure steps {6}0 of 3 have a step\n/);
    // Item 2's bash block is detected as an unsafe step, so the item is skipped.
    assert.match(text, /2 untested, 0 ignored, 1 skipped as unsafe/);
    assert.match(text, /Code blocks {10}bash 1 \(0 have a step\); 0 not runnable/);
    assert.match(text, /Links {16}1 of 1 testable, 1 have a step/);
    assert.match(text, /Pages {16}0 of 1 have an authored step/);
    assert.match(text, new RegExp(`Untested procedure steps:\\n  ${path.join(dir, "install.md").replace(/\\/g, "\\\\")}\\n {7}3  Open a terminal\\.`));
    assert.equal(process.exitCode ?? 0, 0);
  });

  it("warns and leaves out a file it can't read after detection", async function () {
    const gone = path.join(dir, "gone.md");
    fs.writeFileSync(path.join(dir, "install.md"), page);
    fs.writeFileSync(gone, page);
    const read = fs.readFileSync;
    // Fail only audit's own read, as if the file vanished after detection.
    const stub = sinon.stub(fs, "readFileSync").callsFake(function (file, ...rest) {
      if (path.resolve(String(file)) === gone && /audit[\\/]index\.js/.test(new Error().stack)) {
        throw Object.assign(new Error("ENOENT: no such file"), { code: "ENOENT" });
      }
      return read.call(fs, file, ...rest);
    });
    try {
      const report = JSON.parse(await run({ input: dir, json: true }));
      assert.deepEqual(report.files.map((f) => path.basename(f.path)), ["install.md"]);
      const message = err.args.map((a) => String(a[0])).join("");
      assert.ok(message.includes(`Couldn't read \`${gone}\`.`), message);
      assert.equal(process.exitCode ?? 0, 0);
    } finally {
      stub.restore();
    }
  });

  const wrapped = '<!-- test start -->\n1. Open the app.\n   <!-- step {"click": "Save"} -->\n2. Close it.\n3. Log out.\n<!-- test end -->\n';

  it("counts steps inside a test apart in the headline, and leaves them out of the untested list", async function () {
    fs.writeFileSync(path.join(dir, "wrapped.md"), wrapped);
    const text = await run({ input: dir });
    assert.match(text, /^Procedure steps {6}1 of 3 have a step, 2 more are inside a test\n/);
    assert.doesNotMatch(text, /Untested procedure steps:/);
  });

  it("reports inTest in JSON", async function () {
    fs.writeFileSync(path.join(dir, "wrapped.md"), wrapped);
    const report = JSON.parse(await run({ input: dir, json: true }));
    assert.equal(report.summary.procedureSteps.inTest, 2);
    assert.deepEqual(report.files[0].items.filter((i) => i.kind === "procedureStep").map((i) => i.state), ["hasStep", "inTest", "inTest"]);
  });

  // ADR 01267: included steps count where the `includeSteps` statement is.
  it("credits an includeSteps statement by the steps it includes", async function () {
    fs.mkdirSync(path.join(dir, "shared"));
    fs.writeFileSync(path.join(dir, "shared", "save.spec.json"), JSON.stringify({ tests: [{ steps: [{ click: "Save" }] }] }));
    fs.writeFileSync(path.join(dir, "shared", "pause.spec.json"), JSON.stringify({ tests: [{ steps: [{ wait: 100 }] }] }));
    fs.writeFileSync(
      path.join(dir, "page.md"),
      '1. Wait.\n   <!-- step {"includeSteps": "shared/pause.spec.json"} -->\n2. Save it.\n   <!-- step {"includeSteps": "shared/save.spec.json"} -->\n'
    );
    const report = JSON.parse(await run({ input: path.join(dir, "page.md"), json: true }));
    assert.deepEqual(report.files[0].items.filter((i) => i.kind === "procedureStep").map((i) => i.state), ["untested", "hasStep"]);
  });

  it("doesn't credit a page with a step from another file's offsets", async function () {
    const page = '<!-- test {"after": [{"includeSteps": "save.spec.json"}]} -->\n1. Save it.\n2. Find it.\n   <!-- step {"find": "it"} -->\n';
    // The included step's offset in its own file lands on the page's "Save it.".
    const at = page.indexOf("Save");
    const head = '{"tests":[{"steps":[';
    fs.writeFileSync(path.join(dir, "save.spec.json"), head + " ".repeat(at - head.length) + '{"click":"Save"}]}]}');
    fs.writeFileSync(path.join(dir, "page.md"), page);
    const report = JSON.parse(await run({ input: path.join(dir, "page.md"), json: true }));
    assert.deepEqual(report.files[0].items.filter((i) => i.kind === "procedureStep").map((i) => i.state), ["inTest", "hasStep"]);
  });

  it("doesn't credit a page with the offsets of a spec whose contentPath names it", async function () {
    const page = "# Saving\n\nThis page explains how to save a thing and then find it again.\n\n1. Save it.\n2. Find it.\n";
    // The spec's step offset in its own file lands on the page's "Save it.".
    const at = page.indexOf("Save it");
    const head = '{"contentPath":"page.md","tests":[{"steps":[';
    fs.writeFileSync(path.join(dir, "page.md"), page);
    fs.writeFileSync(path.join(dir, "save.spec.json"), head + " ".repeat(at - head.length) + '{"runShell":"echo one"}]}]}');
    const report = JSON.parse(await run({ input: dir, json: true }));
    assert.deepEqual(report.files[0].items.filter((i) => i.kind === "procedureStep").map((i) => i.state), ["untested", "untested"]);
  });

  it("doesn't credit a page with a nested include's offsets in another file", async function () {
    const page = '<!-- test {"after": [{"includeSteps": "wrap.spec.json"}]} -->\n1. Save it.\n2. Find it.\n   <!-- step {"find": "it"} -->\n';
    const at = page.indexOf("Save");
    const head = '{"tests":[{"steps":[';
    fs.writeFileSync(path.join(dir, "save.spec.json"), JSON.stringify({ tests: [{ steps: [{ click: "Save" }] }] }));
    fs.writeFileSync(path.join(dir, "wrap.spec.json"), head + " ".repeat(at - head.length) + '{"includeSteps":"save.spec.json"}]}]}');
    fs.writeFileSync(path.join(dir, "page.md"), page);
    const report = JSON.parse(await run({ input: path.join(dir, "page.md"), json: true }));
    assert.deepEqual(report.files[0].items.filter((i) => i.kind === "procedureStep").map((i) => i.state), ["inTest", "hasStep"]);
  });

  // ADR 01290: coverage per procedure.
  describe("procedures", function () {
    const navigation = "<!-- procedure -->\n1. Go to [a](https://example.com).\n2. Go to [b](https://example.org).\n";
    const pages = () => {
      fs.writeFileSync(path.join(dir, "a-install.md"), page);
      fs.writeFileSync(path.join(dir, "b-wrapped.md"), wrapped);
      fs.writeFileSync(path.join(dir, "c-navigation.md"), navigation);
      fs.writeFileSync(path.join(dir, "d-notes.md"), "1. Release notes\n2. Bug fixes\n");
    };

    it("counts procedures by state in the JSON summary, with possible lists apart", async function () {
      pages();
      const report = JSON.parse(await run({ input: dir, json: true }));
      assert.deepEqual(report.summary.procedures, { total: 3, hasStep: 1, inTest: 1, partial: 0, untested: 1, ignored: 0, navigationOnly: 1 });
      assert.deepEqual(report.summary.possibleProcedures, { total: 1, hasStep: 0, inTest: 0, partial: 0, untested: 1, ignored: 0, navigationOnly: 0 });
      const { lists, procedures, possibleProcedures } = report.summary;
      assert.equal(procedures.total, lists.explicit + lists.tagged);
      assert.equal(possibleProcedures.total, lists.possible);
    });

    it("gives each file its procedure records, and each item in a list its procedure", async function () {
      pages();
      const report = JSON.parse(await run({ input: dir, json: true }));
      assert.deepEqual(report.files.map((f) => f.procedures.map((p) => [p.source, p.line, p.state, p.total])), [
        [["tagger", 3, "untested", 3]],
        [["tagger", 2, "inTest", 3]],
        [["explicit", 2, "hasStep", 2]],
        [["possible", 1, "untested", 2]],
      ]);
      for (const file of report.files) {
        for (const item of file.items.filter((i) => i.kind === "procedureStep")) assert.equal(item.procedure, 0);
      }
    });

    it("prints two procedure lines after the procedure-step lines", async function () {
      pages();
      const lines = (await run({ input: dir })).split("\n");
      const at = lines.findIndex((line) => line.startsWith("Procedures "));
      assert.deepEqual(lines.slice(at - 1, at + 3), [
        "                     2 untested, 0 ignored, 1 skipped as unsafe",
        "Procedures           1 of 3 have a step on every item, 1 more is inside a test (1 only by navigation or a link check)",
        "                     0 partly covered, 1 untested, 0 ignored",
        "Possible procedures  2 items in 1 list, 0 have a step",
      ]);
    });

    it("leaves out the clauses that are 0", async function () {
      fs.writeFileSync(path.join(dir, "install.md"), page);
      const text = await run({ input: dir });
      assert.match(text, /\nProcedures {11}0 of 1 have a step on every item\n {21}0 partly covered, 1 untested, 0 ignored\n/);
    });

    it("leaves --quiet at the procedure-step line", async function () {
      pages();
      assert.equal(await run({ input: dir, quiet: true }), "Procedure steps      3 of 8 have a step, 2 more are inside a test (2 only by navigation or a link check)\n");
    });
  });

  it("keeps the inside-a-test clause with --quiet", async function () {
    fs.writeFileSync(path.join(dir, "wrapped.md"), wrapped.replace("3. Log out.\n", ""));
    assert.equal(await run({ input: dir, quiet: true }), "Procedure steps      1 of 2 have a step, 1 more is inside a test\n");
  });

  describe("guidance", function () {
    it("names each file's syntax and gives templates once per syntax in JSON", async function () {
      fs.writeFileSync(path.join(dir, "a.md"), page);
      fs.writeFileSync(path.join(dir, "b.md"), page);
      fs.writeFileSync(path.join(dir, "c.mdx"), "1. Open the app.\n2. Close it.\n");
      const report = JSON.parse(await run({ input: dir, json: true }));
      assert.deepEqual(report.files.map((f) => [path.basename(f.path), f.syntax]), [["a.md", "markdown"], ["b.md", "markdown"], ["c.mdx", "mdx"]]);
      assert.deepEqual(Object.keys(report.guidance.syntaxes), ["markdown", "mdx"]);
      assert.equal(report.guidance.syntaxes.mdx.step, '{/* step {"click": "Save"} */}');
      assert.match(report.guidance.coverStep, /on the line after the sentence it tests/);
    });

    it("prints the guidance block after the untested list, for the syntaxes in the run", async function () {
      fs.writeFileSync(path.join(dir, "install.md"), page);
      const text = await run({ input: dir });
      const block = [
        "",
        "To cover a step, put a step statement inside the item, on the line after the sentence it tests:",
        '  Markdown   <!-- step {"click": "Save"} -->',
        "Or wrap the procedure in a test with at least one step:",
        '  Markdown   <!-- test {"testId": "my-test"} -->  …  <!-- test end -->',
        "To flag a list that isn't a procedure, wrap it in ignore statements:",
        "  Markdown   <!-- test ignore start -->  …  <!-- test ignore end -->",
        "More: https://docs.doc-detective.com/docs/test-docs/audit-test-coverage",
        "",
      ].join("\n");
      assert.ok(text.endsWith(block), text);
      assert.doesNotMatch(text, /MDX/);
    });

    it("prints only the procedure lines when a possible procedure is all it found", async function () {
      fs.writeFileSync(path.join(dir, "notes.md"), "1. Release notes\n2. Bug fixes\n");
      const text = await run({ input: dir });
      assert.match(text, /If audit missed a procedure, put a procedure statement before the list:\n {2}Markdown {3}<!-- procedure -->\n/);
      assert.doesNotMatch(text, /To cover a step|To flag a list/);
    });

    it("prints a custom file type's note once, before every section", function () {
      const possible = { kind: "procedureStep", source: "possible", line: 1, text: "Release notes", state: "untested" };
      const report = summarize([{
        path: "/a.md", fileType: "hugo", syntax: "hugo", customSyntax: true, measured: true, items: [possible],
        lists: { explicit: 0, tagged: 0, possible: 1 }, procedures: [], notRunnable: 0, linksTotal: 0, hasAuthoredStep: false,
      }]);
      const block = renderText(report).split("\n").slice(-5);
      assert.deepEqual(block, [
        "Wrap each statement in the comment form that the `hugo` file type's `inlineStatements` define.",
        "If audit missed a procedure, put a procedure statement before the list:",
        "  hugo       procedure",
        "More: https://docs.doc-detective.com/docs/test-docs/audit-test-coverage",
        "",
      ]);
    });

    it("widens the label column for a long custom file type name", function () {
      const untested = { kind: "procedureStep", source: "explicit", line: 1, text: "Open it.", state: "untested" };
      const file = (name, syntax, customSyntax) => ({
        path: `/${name}`, syntax, customSyntax, measured: true, items: [untested],
        lists: { explicit: 1, tagged: 0, possible: 0 }, procedures: [], notRunnable: 0, linksTotal: 0, hasAuthoredStep: false,
      });
      const text = renderText(summarize([file("a.md", "markdown", false), file("b.md", "hugo-shortcodes", true)]));
      const rows = text.split("\n").filter((line) => /^ {2}(Markdown|hugo-shortcodes)/.test(line));
      assert.equal(rows.length, 6, text);
      assert.equal(new Set(rows.map((line) => line.search(/<!--|step |test /))).size, 1, rows.join("\n"));
    });

    it("prints no guidance when nothing is untested or possible, or with --quiet", async function () {
      fs.writeFileSync(path.join(dir, "wrapped.md"), wrapped);
      assert.doesNotMatch(await run({ input: dir }), /To cover a step/);
    });
  });

  it("prints only the first line with --quiet", async function () {
    fs.writeFileSync(path.join(dir, "install.md"), page);
    const text = await run({ input: dir, quiet: true });
    assert.equal(text, "Procedure steps      0 of 3 have a step\n");
  });

  it("prints one JSON document with --json, crediting a block by a spec's stepId", async function () {
    fs.writeFileSync(path.join(dir, "install.md"), page);
    fs.writeFileSync(
      path.join(dir, "install.spec.json"),
      JSON.stringify({ tests: [{ steps: [{ stepId: "install", runShell: "npm i -g doc-detective" }] }] })
    );
    const report = JSON.parse(await run({ input: dir, json: true }));
    assert.deepEqual(report.summary.procedureSteps, { total: 3, hasStep: 0, ignored: 0, inTest: 0, skipped: 1, untested: 2, navigationOnly: 0 });
    assert.deepEqual(report.summary.codeBlocks, { byLanguage: { bash: { total: 1, hasStep: 1, ignored: 0, skipped: 0, untested: 0 } }, notRunnable: 0 });
    assert.equal(report.summary.pages.total, 1);
    assert.equal(report.files[0].path, path.join(dir, "install.md"));
  });

  it("credits an image a spec's screenshot step writes, resolved against the spec file", async function () {
    fs.mkdirSync(path.join(dir, "img"));
    fs.writeFileSync(path.join(dir, "page.md"), "![Home](img/home.png)\n\n![Other](img/other.png)\n");
    fs.writeFileSync(
      path.join(dir, "shots.spec.json"),
      JSON.stringify({ tests: [{ steps: [{ goTo: "https://example.com" }, { screenshot: { path: "img/home.png" } }] }] })
    );
    const report = JSON.parse(await run({ input: dir, json: true }));
    assert.deepEqual(report.summary.images, { total: 2, hasStep: 1 });
  });

  it("combines positional inputs with --input", async function () {
    fs.mkdirSync(path.join(dir, "a"));
    fs.mkdirSync(path.join(dir, "b"));
    fs.writeFileSync(path.join(dir, "a", "one.md"), page);
    fs.writeFileSync(path.join(dir, "b", "two.md"), page);
    const report = JSON.parse(await run({ input: path.join(dir, "a"), inputs: [path.join(dir, "b")], json: true }));
    assert.equal(report.summary.pages.total, 2);
  });

  it("exits 2 when the inputs hold only spec files", async function () {
    fs.writeFileSync(path.join(dir, "only.spec.json"), JSON.stringify({ tests: [{ steps: [{ goTo: "https://example.com" }] }] }));
    const text = await run({ input: dir });
    assert.equal(text, "");
    assert.equal(process.exitCode, 2);
    const message = err.args.map((a) => String(a[0])).join("");
    assert.match(message, /Couldn't find any files to audit in/);
  });

  for (const json of [true, false]) {
    it(`masks .env secrets in the ${json ? "JSON" : "text"} report`, async function () {
      fs.writeFileSync(path.join(dir, ".env"), "API_TOKEN=s3cr3tvalue42\n");
      fs.writeFileSync(path.join(dir, "page.md"), "1. Open the s3cr3tvalue42 page.\n\nSee [the site](https://example.com/s3cr3tvalue42).\n");
      try {
        const output = await run({ input: dir, json, envFile: true });
        assert.match(output, json ? /"summary"/ : /Procedure steps/);
        assert.ok(!output.includes("s3cr3tvalue42"), output);
      } finally {
        delete process.env.API_TOKEN;
      }
    });
  }

  it("lists untested steps even when a secret equals a state name", async function () {
    fs.writeFileSync(path.join(dir, ".env"), "API_TOKEN=untested\n");
    fs.writeFileSync(path.join(dir, "page.md"), "1. Open the app.\n");
    try {
      const text = await run({ input: dir, envFile: true });
      assert.match(text, /Untested procedure steps:/);
    } finally {
      delete process.env.API_TOKEN;
    }
  });

  it("keeps --json stdout clean when an MDX file doesn't parse", async function () {
    fs.writeFileSync(path.join(dir, "broken.mdx"), "1. Open <Unclosed the app.\n");
    const report = JSON.parse(await run({ input: dir, json: true }));
    assert.equal(report.summary.pages.total, 1);
  });

  it("exits 2 when there are no files to audit", async function () {
    fs.mkdirSync(path.join(dir, "empty"));
    const text = await run({ input: path.join(dir, "empty") });
    assert.equal(text, "");
    assert.equal(process.exitCode, 2);
    const message = err.args.map((a) => String(a[0])).join("");
    assert.match(message, /Couldn't find any files to audit in `.*empty`\. Pass a file or folder with `--input`\./);
  });

  it("names a relative input by its absolute path when there are no files", async function () {
    const empty = path.join(dir, "empty-relative");
    fs.mkdirSync(empty);
    await run({ input: path.relative(process.cwd(), empty) });
    const message = err.args.map((a) => String(a[0])).join("");
    assert.ok(message.includes(`\`${empty}\``), message);
  });
});

describe("audit buildIndex", function () {
  it("credits a relative capture where the runner writes it", async function () {
    const { buildIndex } = await import("../dist/audit/index.js");
    const out = path.resolve("/out");
    const source = path.resolve("/docs/page.md");
    const shot = (screenshot) => ({ contentPath: source, tests: [{ steps: [{ screenshot }] }] });
    const index = buildIndex([shot({ path: "home.png" }), shot({ path: "a.png", directory: "shots" }), shot({ path: path.resolve("/abs/b.png") })], undefined, out);
    assert.deepEqual([...index.screenshotFiles.keys()], [path.join(out, "home.png"), path.join(out, "shots", "a.png"), path.resolve("/abs/b.png")]);
  });
});

describe("audit: tests without citations (ADR 01295)", function () {
  let dir, cwd, out, err;
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-audit-cite-"));
    cwd = process.cwd();
    process.chdir(dir);
    out = sinon.stub(process.stdout, "write").returns(true);
    err = sinon.stub(process.stderr, "write").returns(true);
  });
  afterEach(function () {
    out.restore();
    err.restore();
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const run = async (args) => {
    await auditHandler({ envFile: false, ...args });
    out.restore();
    err.restore();
    return out.args.map((a) => String(a[0])).join("");
  };
  const pageWith = (frontmatter) =>
    `${frontmatter}# Sign up\n\n<!-- test {"testId":"t"} -->\n1. Open the app.\n<!-- step {"goTo":"http://localhost:3000"} -->\n<!-- test end -->\n`;

  it("lists pages whose tests reach your app with no citation, and says how to fix it", async function () {
    fs.writeFileSync(path.join(dir, "signup.md"), pageWith(""));
    fs.writeFileSync(path.join(dir, "cited.md"), pageWith("---\ncitations:\n  - source: { file: src/a.ts }\n---\n"));
    const report = JSON.parse(await run({ input: dir, json: true }));
    assert.deepEqual(report.citations.uncited.map((u) => [path.basename(u.page), u.reaches]), [["signup.md", ["goTo"]]]);
    const text = await (async () => {
      out = sinon.stub(process.stdout, "write").returns(true);
      err = sinon.stub(process.stderr, "write").returns(true);
      return run({ input: dir });
    })();
    assert.match(text, /Citations {12}1 of 2 specs that reach your app or run commands cite no source code/);
    assert.match(text, /Specs without citations:\n {2}.*signup\.md {2}\(goTo\)/);
    assert.match(text, /manni cite add <page>:<line> <file>:<lines>/);
    assert.match(text, /https:\/\/docs\.doc-detective\.com\/docs\/ci\/citations/);
  });
});
