import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { detectTests, parseTests } from "../dist/core/detectTests.js";
import { setConfig } from "../dist/core/config.js";
import { resolvePaths } from "../dist/core/files.js";

// ADR 01261: a test's `before` and `after` take inline steps as well as a path.
// Inline steps merge exactly like a named file's: `before` first, `after` last
// and marked as cleanup (`_fromAfter`), and the inline arrays leave the test.
describe("detectTests: inline before and after steps", function () {
  this.timeout(30000);

  let tmpDir;
  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-inline-after-"));
  });
  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function write(name, content) {
    const filePath = path.join(tmpDir, name);
    fs.writeFileSync(filePath, content, "utf8");
    return filePath;
  }
  async function parse(file, overrides = {}) {
    const config = await setConfig({
      config: { logLevel: "silent", input: [file], ...overrides },
    });
    return parseTests({ config, files: [file] });
  }
  const label = (s) => s.runShell ?? s.goTo ?? s.screenshot;

  it("leaves an `after` key inside script args untouched", async function () {
    const config = await setConfig({ config: { logLevel: "silent" } });
    const spec = {
      tests: [
        {
          steps: [
            { runBrowserScript: { script: "return 1", args: [{ after: [{ screenshot: "literal.png" }] }, { tests: [{ after: [{ screenshot: "literal.png" }] }] }] } },
          ],
          after: [{ screenshot: "cleanup.png" }],
        },
      ],
    };
    await resolvePaths({ config, object: spec, filePath: path.join(tmpDir, "x.spec.json") });
    const test = spec.tests[0];
    assert.equal(test.steps[0].runBrowserScript.args[0].after[0].screenshot, "literal.png");
    assert.equal(test.steps[0].runBrowserScript.args[1].tests[0].after[0].screenshot, "literal.png");
    assert.ok(path.isAbsolute(test.after[0].screenshot));
  });

  it("keeps the cleanup marker when a YAML anchor reuses the after steps elsewhere", async function () {
    const spec = write(
      "anchor.spec.yaml",
      [
        "tests:",
        "  - steps:",
        "      - runShell: echo a-main",
        "    after: &cleanup",
        "      - runShell: echo cleanup",
        "  - steps: *cleanup",
        "",
      ].join("\n")
    );
    const [parsed] = await parse(spec);
    const [a, b] = parsed.tests;
    assert.equal(a.steps[1]._fromAfter, true);
    assert.equal(b.steps[0]._fromAfter, undefined);
  });

  it("prepends inline before steps and appends inline after steps as cleanup", async function () {
    const spec = write(
      "main.spec.json",
      JSON.stringify({
        tests: [
          {
            before: [{ runShell: "echo before" }],
            steps: [{ runShell: "echo main" }],
            after: [{ runShell: "echo after-1" }, { runShell: "echo after-2" }],
          },
        ],
      })
    );
    const [parsed] = await parse(spec);
    const test = parsed.tests[0];
    assert.deepEqual(test.steps.map(label), [
      "echo before",
      "echo main",
      "echo after-1",
      "echo after-2",
    ]);
    assert.deepEqual(
      test.steps.map((s) => s._fromAfter === true),
      [false, false, true, true]
    );
    assert.equal("_fromBefore" in test.steps[0], false);
    // Each step appears once: the inline arrays leave the test.
    assert.equal("before" in test, false);
    assert.equal("after" in test, false);
  });

  it("keeps the cleanup marker out of the step's enumerable keys", async function () {
    const spec = write(
      "main.spec.json",
      JSON.stringify({
        tests: [{ steps: [{ runShell: "echo main" }], after: [{ runShell: "echo after" }] }],
      })
    );
    const [parsed] = await parse(spec);
    const cleanup = parsed.tests[0].steps[1];
    assert.equal(cleanup._fromAfter, true);
    assert.equal(Object.keys(cleanup).includes("_fromAfter"), false);
  });

  it("mixes a before file with inline after steps", async function () {
    write(
      "setup.spec.json",
      JSON.stringify({ tests: [{ steps: [{ runShell: "echo from-file" }] }] })
    );
    const spec = write(
      "main.spec.json",
      JSON.stringify({
        tests: [
          {
            before: "setup.spec.json",
            steps: [{ runShell: "echo main" }],
            after: [{ runShell: "echo inline-after" }],
          },
        ],
      })
    );
    const [parsed] = await parse(spec, { relativePathBase: "file" });
    assert.deepEqual(parsed.tests[0].steps.map(label), [
      "echo from-file",
      "echo main",
      "echo inline-after",
    ]);
    assert.equal(parsed.tests[0].steps[2]._fromAfter, true);
  });

  it("resolves paths in inline steps against the declaring spec", async function () {
    const spec = write(
      "main.spec.json",
      JSON.stringify({
        tests: [
          {
            before: [{ screenshot: "before.png" }],
            steps: [{ screenshot: "main.png" }],
            after: [{ screenshot: "after.png" }],
          },
        ],
      })
    );
    const [parsed] = await parse(spec, { relativePathBase: "file" });
    const [before, main, after] = parsed.tests[0].steps;
    const dir = (s) => path.dirname(s.screenshot.path ?? s.screenshot);
    assert.equal(dir(before), dir(main));
    assert.equal(dir(after), dir(main));
  });

  it("merges inline after steps from an inline test in Markdown", async function () {
    const md = write(
      "doc.md",
      [
        '<!-- test {"testId":"t","after":[{"runShell":"echo cleanup"}]} -->',
        '<!-- step {"runShell": "echo main"} -->',
        "<!-- test end -->",
        "",
      ].join("\n")
    );
    const [parsed] = await parse(md);
    const steps = parsed.tests[0].steps;
    assert.deepEqual(steps.map(label), ["echo main", "echo cleanup"]);
    assert.equal(steps[1]._fromAfter, true);
  });

  it("drops an invalid inline after step, as it does a file's", async function () {
    const spec = write(
      "main.spec.json",
      JSON.stringify({
        tests: [{ steps: [{ runShell: "echo main" }], after: [{ notAnAction: true }] }],
      })
    );
    const config = await setConfig({
      config: { logLevel: "silent", input: [spec] },
    });
    // Each merged step is validated as a step; an invalid one is dropped with
    // a warning, exactly like an invalid step in a before or after file.
    const specs = await detectTests({ config });
    assert.deepEqual(specs[0].tests[0].steps.map(label), ["echo main"]);
  });

  it("doesn't crash on a bare string in inline before or after", async function () {
    const spec = write(
      "main.spec.json",
      JSON.stringify({
        tests: [{ before: ["echo before"], steps: [{ runShell: "echo main" }], after: ["echo after"] }],
      })
    );
    const config = await setConfig({ config: { logLevel: "silent", input: [spec] } });
    await detectTests({ config });
  });

  it("doesn't crash on a bare string in an inline test's after", async function () {
    const md = write(
      "doc.md",
      [
        '<!-- test {"testId":"t","after":["echo cleanup"]} -->',
        '<!-- step {"runShell": "echo main"} -->',
        "<!-- test end -->",
        "",
      ].join("\n")
    );
    await parse(md);
  });
});

describe("detectTests: empty inline before and after", function () {
  it("rejects the spec instead of silently dropping an empty array", async function () {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-inline-empty-"));
    try {
      const spec = path.join(tmp, "main.spec.json");
      fs.writeFileSync(spec, JSON.stringify({ tests: [{ before: [], steps: [{ runShell: "echo main" }] }] }));
      const config = await setConfig({ config: { logLevel: "silent", input: [spec] } });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
      assert.equal(config._invalidSpecs?.length, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
