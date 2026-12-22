// `doc-detective audit` permutations, run by audit.spec.json (ADR 01213).
//
//   node test/core-artifacts/audit/audit-check.cjs <case>
//
// Each case writes its documents and config to .tmp/fixture-audit/<case>/,
// outside test/core-artifacts/ so they never run as fixtures themselves. It
// runs the real CLI's `audit` and checks the exit code, then fields of the
// JSON report (dotted paths) or the text on stdout. Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const fence = (lang, body) => "```" + lang + "\n" + body + "\n```";
const sources = (report) => report.files.flatMap((f) => f.items.filter((i) => i.kind === "procedureStep").map((i) => i.source));
const states = (report, kind = "procedureStep") => report.files.flatMap((f) => f.items.filter((i) => i.kind === kind).map((i) => i.state));

const cases = {
  // Procedure tiers.
  "tier-marker": {
    files: { "doc.md": "<!-- procedure -->\n1. Release notes\n2. Bug fixes\n" },
    check: (r) => ({ sources: sources(r), lists: r.summary.lists }),
    expect: { sources: ["explicit", "explicit"], lists: { explicit: 1, tagged: 0, possible: 0 } },
  },
  "tier-mdx-steps": {
    files: { "doc.mdx": '<Steps>\n  <Step title="A">\n    Release notes\n  </Step>\n  <Step title="B">\n    More\n  </Step>\n</Steps>\n' },
    check: sources,
    expect: ["explicit", "explicit"],
  },
  "tier-dita-steps": {
    files: { "task.dita": '<task id="t"><title>T</title><taskbody><steps>\n<step><cmd>Release notes</cmd></step>\n<step><cmd>More</cmd></step>\n</steps></taskbody></task>\n' },
    check: sources,
    expect: ["explicit", "explicit"],
  },
  "tier-tagger": {
    files: { "doc.md": "1. Open a terminal.\n2. Run the tests.\n" },
    check: sources,
    expect: ["tagger", "tagger"],
  },
  "tier-opener": {
    files: { "doc.md": "1. In a terminal, run `npm test`.\n2. Check the output.\n" },
    check: sources,
    expect: ["tagger", "tagger"],
  },
  "tier-vote": {
    files: { "doc.md": "1. Release notes\n2. Open the app.\n3. Bug fixes\n\n<!-- -->\n\n1. Open the app.\n2. Release notes\n3. Bug fixes\n4. New features\n" },
    check: sources,
    expect: ["tagger", "tagger", "tagger", "possible", "possible", "possible", "possible"],
  },
  "tier-lead-in": {
    files: { "doc.md": "1. **Create a branch**: run `git checkout -b fix`.\n2. **Commit**: Run `git commit`.\n3. Then push the branch.\n4. (Optional) Open a pull request.\n" },
    check: sources,
    expect: ["tagger", "tagger", "tagger", "tagger"],
  },
  "tier-possible": {
    files: { "doc.md": "1. Release notes\n2. Bug fixes\n" },
    check: (r) => ({ sources: sources(r), possible: r.summary.possibleProcedureSteps.total, headline: r.summary.procedureSteps.total }),
    expect: { sources: ["possible", "possible"], possible: 2, headline: 0 },
  },
  "tier-non-english": {
    files: { "doc.md": "1. Ouvrez un terminal.\n2. Lancez les tests.\n" },
    check: sources,
    expect: ["possible", "possible"],
  },

  // Formats with ordinary lists.
  "format-html": {
    files: { "doc.html": "<html><body><ol>\n<li>Click <b>Save</b>.</li>\n<li>Close the dialog.</li>\n</ol></body></html>\n" },
    check: (r) => ({ sources: sources(r), states: states(r) }),
    expect: { sources: ["tagger", "tagger"], states: ["hasStep", "untested"] },
  },
  "format-asciidoc": {
    files: { "doc.adoc": "= Guide\n\n. Open a terminal.\n.. Find the folder.\n. Run the tests.\n" },
    check: (r) => r.files[0].items.filter((i) => i.kind === "procedureStep").map((i) => [i.source, i.line]),
    expect: [["tagger", 3], ["tagger", 5]],
  },
  "format-asciidoc-numbered": {
    config: { detectSteps: false },
    files: { "doc.adoc": '= Guide\n\n1. Open a terminal.\n.. Find the folder.\n.. Open it.\n// (step {"find":"Folder"})\n2. Run the tests.\n' },
    check: (r) => ({ steps: r.files[0].items.filter((i) => i.kind === "procedureStep").map((i) => [i.line, i.state]), lists: r.summary.lists }),
    expect: { steps: [[3, "hasStep"], [7, "untested"]], lists: { explicit: 0, tagged: 1, possible: 0 } },
  },
  "format-dita-marker": {
    files: { "topic.dita": '<topic id="t"><title>T</title><body><?doc-detective procedure?>\n<ol><li>Release notes</li></ol></body></topic>\n' },
    check: sources,
    expect: ["explicit"],
  },

  // Code blocks.
  "code-location": {
    config: { allowUnsafeSteps: true },
    files: { "doc.md": fence("bash", "echo hi") + "\n" },
    check: (r) => states(r, "codeBlock"),
    expect: ["hasStep"],
  },
  "code-following-step": {
    config: { detectSteps: false },
    files: { "doc.md": fence("bash", "echo hi") + '\n<!-- step {"runShell":"echo hi"} -->\n' },
    check: (r) => states(r, "codeBlock"),
    expect: ["hasStep"],
  },
  "code-stepid-spec": {
    config: { detectSteps: false },
    files: {
      "doc.md": fence("bash {#install}", "npm i") + "\n",
      "install.spec.json": JSON.stringify({ tests: [{ steps: [{ stepId: "install", runShell: "echo ok" }] }] }),
    },
    check: (r) => ({ states: states(r, "codeBlock"), pages: r.summary.pages.total }),
    expect: { states: ["hasStep"], pages: 1 },
  },
  // A spec's offsets are in the spec file, never on the page its contentPath names.
  "spec-content-path": (() => {
    // Pad the step so its offset in the spec lands on "Save it." in the page,
    // whatever the text: a placement on the page would then credit item 1.
    const page = "# Saving\n\nThis page explains how to save a thing and then find it again.\n\n1. Save it.\n2. Find it.\n";
    const head = '{"contentPath":"docs/doc.md","tests":[{"steps":[';
    const pad = " ".repeat(page.indexOf("Save it") - head.length);
    return {
    config: { detectSteps: false },
    files: {
      "doc.md": page,
      "save.spec.json": head + pad + '{"runShell":"echo one"}]}]}',
    },
    check: states,
    expect: ["untested", "untested"],
    };
  })(),
  "code-procedure-tag": {
    config: { detectSteps: false },
    files: { "doc.md": "Run this:\n\n" + fence("bash {.procedure}", "npm test") + "\n" },
    check: (r) => r.files[0].items.map((i) => [i.kind, i.source ?? null, i.state]),
    expect: [["procedureStep", "explicit", "untested"], ["codeBlock", null, "untested"]],
  },
  "code-test-ignore": {
    files: { "doc.md": fence("bash testIgnore", "rm -rf /tmp/x") + "\n" },
    check: (r) => states(r, "codeBlock"),
    expect: ["ignored"],
  },
  "code-not-runnable-and-unsafe": {
    files: { "doc.md": fence("json", "{}") + "\n" + fence("python", "print(1)") + "\n" },
    check: (r) => r.summary.codeBlocks,
    expect: { byLanguage: { python: { total: 1, hasStep: 0, ignored: 0, skipped: 1, untested: 0 } }, notRunnable: 1 },
  },

  // Item states.
  "state-ignored": {
    files: { "doc.md": '1. Open a terminal.\n\n   <!-- test ignore start -->\n   <!-- step {"runShell":"cd x"} -->\n   <!-- test ignore end -->\n\n2. Run the tests.\n' },
    check: states,
    expect: ["ignored", "untested"],
  },
  "state-unsafe-skipped": {
    files: { "doc.md": "1. Run the tests:\n\n   " + fence("bash", "   npm test") + "\n" },
    check: states,
    expect: ["skipped"],
  },
  "state-navigation-only": {
    files: { "doc.md": "1. Go to [the site](https://example.com).\n2. Close the tab.\n" },
    check: (r) => r.summary.procedureSteps,
    expect: { total: 2, hasStep: 1, ignored: 0, skipped: 0, untested: 1, inTest: 0, navigationOnly: 1 },
  },
  "in-test-authored": {
    files: { "doc.md": '<!-- test {"testId": "t"} -->\n\n1. Open the app.\n   <!-- step {"click": "Save"} -->\n2. Close it.\n\n<!-- test end -->\n' },
    check: (r) => ({ states: states(r), inTest: r.summary.procedureSteps.inTest }),
    expect: { states: ["hasStep", "inTest"], inTest: 1 },
  },
  "in-test-detected": {
    files: { "doc.md": '<!-- test {"testId": "t"} -->\n\n1. Open the app.\n2. Go to [the site](https://example.com).\n\n<!-- test end -->\n' },
    check: states,
    expect: ["inTest", "hasStep"],
  },
  "in-test-detect-steps-false": {
    config: { detectSteps: false },
    files: { "doc.md": '<!-- test {"testId": "t"} -->\n\n1. Open the app.\n2. Go to [the site](https://example.com).\n\n<!-- test end -->\n' },
    check: states,
    expect: ["untested", "untested"],
  },
  "in-test-empty": {
    files: { "doc.md": '<!-- test {"testId": "t"} -->\n\n1. Open the app.\n2. Close it.\n\n<!-- test end -->\n' },
    check: states,
    expect: ["untested", "untested"],
  },
  "in-test-ignored": {
    files: { "doc.md": '<!-- test {"testId": "t"} -->\n\n1. Open the app.\n   <!-- step {"click": "Save"} -->\n2. Close it.\n\n<!-- test ignore start -->\n\n3. Clean up.\n\n<!-- test ignore end -->\n<!-- test end -->\n' },
    check: states,
    expect: ["hasStep", "inTest", "ignored"],
  },

  // Procedures (ADR 01290).
  "procedure-states": {
    config: { detectSteps: false },
    files: {
      "doc.md": [
        '1. Open the app.\n   <!-- step {"click": "Open"} -->\n2. Close it.\n   <!-- step {"click": "Close"} -->\n',
        '<!-- test {"testId": "t"} -->\n\n1. Open the app.\n   <!-- step {"click": "Open"} -->\n2. Close it.\n\n<!-- test end -->\n',
        '1. Open the app.\n   <!-- step {"click": "Open"} -->\n2. Close it.\n',
        "1. Open the app.\n2. Close it.\n",
        "<!-- test ignore start -->\n\n1. Open the app.\n2. Close it.\n\n<!-- test ignore end -->\n",
      ].join("\nNext.\n\n"),
    },
    check: (r) => ({
      states: r.files[0].procedures.map((p) => p.state),
      indexes: r.files[0].items.filter((i) => i.kind === "procedureStep").map((i) => i.procedure),
      summary: r.summary.procedures,
    }),
    expect: {
      states: ["hasStep", "inTest", "partial", "untested", "ignored"],
      indexes: [0, 0, 1, 1, 2, 2, 3, 3, 4, 4],
      summary: { total: 5, hasStep: 1, inTest: 1, partial: 1, untested: 1, ignored: 1, navigationOnly: 0 },
    },
  },
  "procedure-record": {
    config: { detectSteps: false },
    files: { "doc.md": '# Install\n\n1. Open a terminal.\n   <!-- step {"runShell": "echo hi", "unsafe": true} -->\n2. Run the tests.\n   <!-- step {"click": "Run"} -->\n3. Close it.\n   <!-- test ignore start -->\n   <!-- test ignore end -->\n' },
    check: (r) => r.files[0].procedures,
    expect: [{ source: "tagger", line: 3, state: "partial", total: 3, hasStep: 1, ignored: 1, inTest: 0, skipped: 1, untested: 0, navigationOnly: 0 }],
  },
  "procedure-skipped": {
    files: { "doc.md": "1. Run the tests:\n\n   " + fence("bash", "   npm test") + "\n" },
    check: (r) => r.files[0].procedures.map((p) => [p.state, p.skipped]),
    expect: [["untested", 1]],
  },
  "procedure-navigation-only": {
    files: { "doc.md": "<!-- procedure -->\n1. Go to [a](https://example.com).\n2. Go to [b](https://example.org).\n" },
    check: (r) => r.summary.procedures,
    expect: { total: 1, hasStep: 1, inTest: 0, partial: 0, untested: 0, ignored: 0, navigationOnly: 1 },
  },
  "procedure-possible": {
    files: { "doc.md": "1. Open a terminal.\n2. Run the tests.\n\n<!-- -->\n\n1. Release notes\n2. Bug fixes\n" },
    check: (r) => ({ procedures: r.summary.procedures.total, possible: r.summary.possibleProcedures, sources: r.files[0].procedures.map((p) => p.source) }),
    expect: {
      procedures: 1,
      possible: { total: 1, hasStep: 0, inTest: 0, partial: 0, untested: 1, ignored: 0, navigationOnly: 0 },
      sources: ["tagger", "possible"],
    },
  },
  "procedure-code-block": {
    config: { detectSteps: false },
    files: { "doc.md": "Run this:\n\n" + fence("bash {.procedure}", "npm test") + "\n" },
    check: (r) => ({ records: r.files[0].procedures, total: r.summary.procedures.total, steps: r.summary.procedureSteps.total, indexed: r.files[0].items.some((i) => "procedure" in i) }),
    expect: { records: [], total: 0, steps: 1, indexed: false },
  },
  "procedure-unmeasured": {
    config: { fileTypes: ["markdown", { name: "wiki", extensions: ["wiki"] }] },
    files: { "doc.wiki": "1. Open a terminal.\n" },
    check: (r) => ({ records: r.files[0].procedures, summary: r.summary.procedures.total }),
    expect: { records: [], summary: 0 },
  },
  "procedure-text": {
    text: true,
    config: { detectSteps: false },
    files: { "doc.md": '1. Open the app.\n   <!-- step {"click": "Open"} -->\n2. Close it.\n\nNext.\n\n1. Open a terminal.\n2. Run the tests.\n' },
    check: (stdout) => stdout.split("\n").filter((line) => /^Procedures |^ {21}\d+ partly covered/.test(line)),
    expect: ["Procedures           0 of 2 have a step on every item", "                     1 partly covered, 1 untested, 0 ignored"],
  },
  "procedure-text-clauses": {
    text: true,
    files: {
      "a.md": '<!-- test {"testId": "t"} -->\n\n1. Open the app.\n   <!-- step {"click": "Open"} -->\n2. Close it.\n\n<!-- test end -->\n',
      "b.md": "<!-- procedure -->\n1. Go to [a](https://example.com).\n",
    },
    check: (stdout) => stdout.split("\n").find((line) => line.startsWith("Procedures ")),
    expect: "Procedures           1 of 2 have a step on every item, 1 more is inside a test (1 only by navigation or a link check)",
  },

  // Guidance.
  "guidance-json": {
    config: {
      fileTypes: [
        "markdown",
        "asciidoc",
        "html",
        "dita",
        { name: "hugo", extensions: ["hugo"], inlineStatements: { step: ["{{<\\s*step\\s+([\\s\\S]*?)\\s*>}}"] } },
      ],
    },
    files: {
      "a.md": "1. Open the app.\n",
      "b.mdx": "1. Open the app.\n",
      "c.adoc": ". Open the app.\n",
      "d.html": "<ol><li>Open the app.</li></ol>\n",
      "e.dita": '<topic id="t"><title>T</title><body><ol><li>Open the app.</li></ol></body></topic>\n',
      "f.hugo": "1. Open the app.\n",
    },
    check: (r) => ({
      syntaxes: Object.fromEntries(r.files.map((f) => [path.basename(f.path), f.syntax])),
      keys: Object.keys(r.guidance.syntaxes).sort(),
      hugo: r.guidance.syntaxes.hugo.custom,
      dita: r.guidance.syntaxes.dita.step,
    }),
    expect: {
      syntaxes: { "a.md": "markdown", "b.mdx": "mdx", "c.adoc": "asciidoc", "d.html": "html", "e.dita": "dita", "f.hugo": "hugo" },
      keys: ["asciidoc", "dita", "html", "hugo", "markdown", "mdx"],
      hugo: true,
      dita: "<data name=\"doc-detective\" value=\"step click='Save'\"/>",
    },
  },
  "guidance-text": {
    text: true,
    files: { "doc.md": "1. Open a terminal.\n2. Run the tests.\n\n<!-- -->\n\n1. Release notes\n2. Bug fixes\n" },
    check: (stdout) => ["To cover a step", '  Markdown   <!-- step {"click": "Save"} -->', "If audit missed a procedure", "  Markdown   <!-- procedure -->"].every((line) => stdout.includes(line)),
    expect: true,
  },
  "guidance-none": {
    text: true,
    files: { "doc.md": '<!-- test {"testId": "t"} -->\n\n1. Open the app.\n   <!-- step {"click": "Save"} -->\n2. Close it.\n\n<!-- test end -->\n' },
    check: (stdout) => stdout.includes("To cover a step"),
    expect: false,
  },
  // ADR 01295: a test that reaches your app from a page with no citation.
  "citations-json": {
    files: {
      "uncited.md": '<!-- test {"testId": "u"} -->\n1. Open the app.\n   <!-- step {"goTo": "http://localhost:3000"} -->\n<!-- test end -->\n',
      "cited.md": '---\ncitations:\n  - source: { file: src/app.ts }\n---\n<!-- test {"testId": "c"} -->\n1. Open the app.\n   <!-- step {"goTo": "http://localhost:3000"} -->\n<!-- test end -->\n',
      "external.md": '<!-- test {"testId": "e"} -->\n1. Open the site.\n   <!-- step {"goTo": "https://example.com"} -->\n<!-- test end -->\n',
    },
    check: (r) => ({ reaching: r.citations.reaching, uncited: r.citations.uncited.map((u) => [require("path").basename(u.page), u.reaches]) }),
    expect: { reaching: 2, uncited: [["uncited.md", ["goTo"]]] },
  },
  "citations-text": {
    text: true,
    files: { "uncited.md": '<!-- test {"testId": "u"} -->\n1. Run it.\n   <!-- step {"runShell": "npm test"} -->\n<!-- test end -->\n' },
    check: (stdout) =>
      /Citations {12}1 of 1 spec that reaches your app or runs commands cites no source code/.test(stdout) &&
      stdout.includes("Specs without citations:") &&
      stdout.includes("manni cite add <page>:<line> <file>:<lines>"),
    expect: true,
  },
  "state-nested": {
    config: { detectSteps: false },
    files: { "doc.md": '1. Open the settings:\n   1. Find the tab.\n      <!-- step {"find":"Tab"} -->\n2. Save the file.\n' },
    check: states,
    expect: ["hasStep", "untested"],
  },

  // Config.
  "detect-steps-false": {
    config: { detectSteps: false },
    files: { "doc.md": "See [the site](https://example.com).\n" },
    check: (r) => ({ links: r.summary.links, states: states(r, "link") }),
    expect: { links: { total: 1, testable: 1, hasStep: 0 }, states: ["untested"] },
  },
  "link-origin-path": {
    config: { detectSteps: false, origin: "https://example.com/docs" },
    files: {
      "doc.md": "See [Install](https://example.com/docs/install).\n",
      "install.spec.json": JSON.stringify({ tests: [{ steps: [{ goTo: "/install" }] }] }),
    },
    check: (r) => states(r, "link"),
    expect: ["hasStep"],
  },
  "unmeasured-file-type": {
    config: { fileTypes: ["markdown", { name: "wiki", extensions: ["wiki"] }] },
    files: { "doc.wiki": "1. Open a terminal.\n" },
    check: (r) => r.summary.pages,
    expect: { total: 1, measured: 0, hasAuthoredStep: 0 },
  },

  // Output.
  "output-text": {
    text: true,
    files: { "doc.md": "1. Open a terminal.\n2. Run the tests.\n" },
    check: (stdout) => stdout.split("\n")[0],
    expect: "Procedure steps      0 of 2 have a step",
  },
  "output-quiet": {
    text: true,
    args: ["-q"],
    files: { "doc.md": "1. Open a terminal.\n" },
    check: (stdout) => stdout,
    expect: "Procedure steps      0 of 1 have a step\n",
  },
  "no-files": {
    files: {},
    exit: 2,
    stderr: "Couldn't find any files to audit in",
  },
};

const name = process.argv[2];
const c = cases[name];
if (!c) {
  console.error(`Unknown case "${name}". Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(2);
}
const root = path.resolve(__dirname, "../../..");
const dir = path.join(root, ".tmp", "fixture-audit", name);
const docs = path.join(dir, "docs");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(docs, { recursive: true });
for (const [file, content] of Object.entries(c.files)) fs.writeFileSync(path.join(docs, file), content);
const cfg = path.join(dir, "config.json");
fs.writeFileSync(cfg, JSON.stringify({ telemetry: { send: false }, ...c.config }, null, 2));

const run = spawnSync(
  process.execPath,
  [path.join(root, "bin", "doc-detective.js"), "audit", docs, "--config", cfg, "--no-env-file", ...(c.text ? [] : ["--json"]), ...(c.args ?? [])],
  { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120_000 }
);
const fail = (message) => {
  console.error(`Case ${name}: ${message}`);
  console.error(`stderr: ${run.stderr}`);
  process.exit(1);
};
if (run.error) fail(`didn't finish: ${run.error.message}`);
if (run.status !== (c.exit ?? 0)) fail(`exited ${run.status}, expected ${c.exit ?? 0}.`);
if (c.stderr && !run.stderr.includes(c.stderr)) fail(`stderr doesn't include ${JSON.stringify(c.stderr)}.`);
if (c.check) {
  const actual = c.check(c.text ? run.stdout : JSON.parse(run.stdout));
  if (JSON.stringify(actual) !== JSON.stringify(c.expect)) {
    fail(`report differs.\nexpected: ${JSON.stringify(c.expect)}\nactual:   ${JSON.stringify(actual)}`);
  }
}
console.log(`Case ${name}: passed.`);
