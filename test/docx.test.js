// Core reads a .docx by converting it to HTML before detection (ADR 01312).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { buildDocx, p, r, commented } from "../src/common/test/fixtures/buildDocx.js";

describe("docx sources", function () {
  this.timeout(30000);
  let root;
  let setConfig;
  let detectTests;
  const run = async (input, overrides = {}) => {
    const config = await setConfig({ config: { logLevel: "silent", input, ...overrides } });
    return detectTests({ config });
  };
  const guide = () =>
    buildDocx({
      body: [
        p(commented(0, r("Intro")), { paraId: "0A0B0C0D" }),
        p([r("Click "), r("Save", { style: "UIControl" }), r(".")]),
        p(commented(1, r("Done"))),
      ],
      comments: { 0: "test {\u201CtestId\u201D: \u201Cguide\u201D}", 1: "step {\u201CrunShell\u201D: \u201Cecho done\u201D}" },
    });

  before(async function () {
    ({ setConfig } = await import("../dist/core/config.js"));
    ({ detectTests } = await import("../dist/core/detectTests.js"));
  });
  beforeEach(function () {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dd-docx-")));
  });
  afterEach(function () {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("detects a local .docx, mapping each test and step to its Word paragraph", async function () {
    const file = path.join(root, "guide.docx");
    fs.writeFileSync(file, await guide());
    const specs = await run([root]);
    assert.equal(specs.length, 1);
    const [test] = specs[0].tests;
    assert.equal(test.testId, "guide");
    assert.deepEqual(test.location.source, { paragraph: 1, paraId: "0A0B0C0D", excerpt: "Intro" });
    assert.deepEqual(
      test.steps.map((s) => [Object.keys(s).find((k) => ["click", "find", "runShell"].includes(k)), s.location.source]),
      [
        ["click", { paragraph: 2, excerpt: "Click Save." }],
        ["find", { paragraph: 2, excerpt: "Click Save." }],
        ["runShell", { paragraph: 3, excerpt: "Done" }],
      ]
    );
  });

  it("converts another extension through a fileType that extends docx, and reads no .docx when fileTypes leaves it out", async function () {
    fs.writeFileSync(path.join(root, "template.dotx"), await guide());
    const specs = await run([root], { fileTypes: [{ extends: "docx", extensions: ["dotx"] }] });
    assert.deepEqual(specs.map((s) => s.tests[0].testId), ["guide"]);
    assert.equal(specs[0].tests[0].steps.at(-1).location.source.paragraph, 3);
    fs.writeFileSync(path.join(root, "guide.docx"), await guide());
    assert.equal((await run([path.join(root, "guide.docx")], { fileTypes: ["markdown"] })).length, 0);
  });

  it("skips a .docx that isn't a Word document, with a warning", async function () {
    fs.writeFileSync(path.join(root, "broken.docx"), "not a zip");
    const logs = [];
    const methods = ["log", "warn", "error", "info"];
    const original = methods.map((m) => console[m]);
    for (const m of methods) console[m] = (...args) => logs.push(args.join(" "));
    try {
      const specs = await run([root], { logLevel: "warning" });
      assert.equal(specs.length, 0);
    } finally {
      methods.forEach((m, i) => (console[m] = original[i]));
    }
    assert.ok(logs.some((l) => /broken\.docx/.test(l) && /Word/.test(l)), logs.join("\n"));
  });

  it("fetches a remote .docx as bytes and converts it", async function () {
    const bytes = await guide();
    const server = http.createServer((req, res) => res.end(bytes));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const url = `http://127.0.0.1:${server.address().port}/guide.docx`;
      const specs = await run([url]);
      assert.equal(specs.length, 1);
      assert.equal(specs[0].tests[0].testId, "guide");
      assert.equal(specs[0].tests[0].steps.at(-1).location.source.paragraph, 3);
    } finally {
      server.close();
    }
  });
});
