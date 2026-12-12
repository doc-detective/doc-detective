// Glob patterns in input/beforeAll/afterAll, and `ignore` (ADR 01277), driven
// through the public detectTests.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import sinon from "sinon";
import { detectTests } from "../dist/core/detectTests.js";
import { setConfig } from "../dist/core/config.js";

describe("detectTests glob inputs and ignore (ADR 01277)", function () {
  this.timeout(30000);
  let tmp;
  let errors;
  beforeEach(function () {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dd-glob-")));
    errors = sinon.stub(console, "error");
  });
  afterEach(function () {
    sinon.restore();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const at = (...parts) => path.join(tmp, ...parts);
  const write = (...parts) => {
    const file = at(...parts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ tests: [{ steps: [{ goTo: "https://example.com" }] }] }));
    return file;
  };
  const glob = (...parts) => at(...parts).split(path.sep).join("/");
  const run = async (config) => {
    const specs = await detectTests({ config: await setConfig({ config: { logLevel: "silent", ...config } }) });
    return specs.map((s) => [path.relative(tmp, s.contentPath).split(path.sep).join("/"), s._phase]);
  };
  const messages = () => errors.getCalls().map((call) => String(call.args[0]));

  it("expands a pattern into its matches, sorted by path", async function () {
    write("docs", "b.spec.json");
    write("docs", "a.spec.json");
    write("docs", "sub", "c.spec.json");
    write("other", "x.spec.json");
    const got = await run({ input: [glob("docs", "**", "*.spec.json")] });
    assert.deepEqual(got, [
      ["docs/a.spec.json", "main"],
      ["docs/b.spec.json", "main"],
      ["docs/sub/c.spec.json", "main"],
    ]);
  });

  it("keeps a file a folder pattern's `/**` would name without the suffix", async function () {
    write("docs", "a.spec.json");
    const got = await run({ input: [glob("docs", "*.spec.json")], ignore: [glob("docs", "a.spec.json", "**")] });
    assert.deepEqual(got, [["docs/a.spec.json", "main"]]);
  });

  it("doesn't read a folder's bare name as a path under cwd", async function () {
    write("docs", "sub", "c.spec.json");
    const cwd = process.cwd();
    process.chdir(tmp);
    try {
      const got = await run({ input: [glob("docs", "**", "*.spec.json")], ignore: [glob("sub", "**")] });
      assert.deepEqual(got, [["docs/sub/c.spec.json", "main"]]);
    } finally {
      process.chdir(cwd);
    }
  });

  it("accepts a pattern with \\ separators", async function () {
    write("docs", "a.spec.json");
    const got = await run({ input: [path.join(tmp, "docs", "*.spec.json")] });
    assert.deepEqual(got, [["docs/a.spec.json", "main"]]);
  });

  it("keeps a pattern's phase in beforeAll and afterAll", async function () {
    write("setup", "s.spec.json");
    write("teardown", "t.spec.json");
    write("docs", "a.spec.json");
    const got = await run({
      beforeAll: glob("setup", "*.spec.json"),
      input: glob("docs", "*.spec.json"),
      afterAll: [glob("teardown", "*.spec.json")],
    });
    assert.deepEqual(got, [
      ["setup/s.spec.json", "beforeAll"],
      ["docs/a.spec.json", "main"],
      ["teardown/t.spec.json", "afterAll"],
    ]);
  });

  it("walks a matched folder, following `recursive`", async function () {
    write("docs", "guide", "a.spec.json");
    write("docs", "guide", "deep", "b.spec.json");
    assert.deepEqual(await run({ input: glob("docs", "gui*") }), [
      ["docs/guide/a.spec.json", "main"],
      ["docs/guide/deep/b.spec.json", "main"],
    ]);
    assert.deepEqual(await run({ input: glob("docs", "gui*"), recursive: false }), [["docs/guide/a.spec.json", "main"]]);
  });

  it("warns when a pattern matches nothing, and runs the other inputs", async function () {
    const keep = write("docs", "a.spec.json");
    const pattern = glob("nope", "**", "*.md");
    const got = await run({ logLevel: "warning", input: [pattern, keep] });
    assert.deepEqual(got, [["docs/a.spec.json", "main"]]);
    assert.ok(messages().includes(`Warning: Skipped: no files match \`${pattern}\`.`), messages().join("\n"));
  });

  it("treats a path that exists as a path, even with glob characters in its name", async function () {
    write("docs", "[draft]", "a.spec.json");
    assert.deepEqual(await run({ input: at("docs", "[draft]") }), [["docs/[draft]/a.spec.json", "main"]]);
  });

  it("leaves out node_modules and .doc-detective in a pattern's matches", async function () {
    write("docs", "a.spec.json");
    write("docs", "node_modules", "pkg", "n.spec.json");
    write("docs", ".doc-detective", "r.spec.json");
    assert.deepEqual(await run({ input: glob("docs", "**", "*.spec.json") }), [["docs/a.spec.json", "main"]]);
  });

  it("only leaves out node_modules as a whole folder name, below the input", async function () {
    write("docs", "my-node_modules-notes.spec.json");
    write("docs", "node_modules", "n.spec.json");
    assert.deepEqual(await run({ input: at("docs") }), [["docs/my-node_modules-notes.spec.json", "main"]]);
    // A project that itself lives under node_modules is still searched.
    write("node_modules", "pkg", "docs", "p.spec.json");
    assert.deepEqual(await run({ input: at("node_modules", "pkg") }), [["node_modules/pkg/docs/p.spec.json", "main"]]);
  });

  describe("ignore", function () {
    it("leaves out a listed file, a pattern's match, and a walked file", async function () {
      const listed = write("listed.spec.json");
      write("docs", "a.spec.json");
      write("docs", "x.draft.spec.json");
      write("walked", "keep.spec.json");
      write("walked", "y.draft.spec.json");
      const got = await run({
        input: [listed, glob("docs", "*.spec.json"), at("walked")],
        ignore: [listed, glob("**", "*.draft.spec.json")],
      });
      assert.deepEqual(got, [
        ["docs/a.spec.json", "main"],
        ["walked/keep.spec.json", "main"],
      ]);
    });

    it("applies to beforeAll and afterAll", async function () {
      write("setup", "s.spec.json");
      write("docs", "a.spec.json");
      const got = await run({ beforeAll: at("setup"), input: at("docs"), ignore: [glob("setup", "**")] });
      assert.deepEqual(got, [["docs/a.spec.json", "main"]]);
    });

    it("doesn't search an ignored folder", async function () {
      write("docs", "a.spec.json");
      write("docs", "drafts", "d.spec.json");
      write("docs", "drafts", "deep", "e.spec.json");
      const readdir = sinon.spy(fs, "readdirSync");
      const got = await run({ input: at("docs"), ignore: [glob("docs", "drafts", "**")] });
      assert.deepEqual(got, [["docs/a.spec.json", "main"]]);
      const read = readdir.getCalls().map((call) => path.resolve(String(call.args[0])));
      assert.ok(!read.includes(at("docs", "drafts")), read.join("\n"));
    });

    it("prunes an ignored folder from a pattern's search", async function () {
      write("docs", "a.spec.json");
      write("docs", "drafts", "d.spec.json");
      const got = await run({ input: glob("docs", "**", "*.spec.json"), ignore: [glob("docs", "drafts", "**")] });
      assert.deepEqual(got, [["docs/a.spec.json", "main"]]);
    });

    it("logs each ignored path at debug", async function () {
      const file = write("docs", "a.spec.json");
      const pattern = glob("docs", "*.spec.json");
      await run({ logLevel: "debug", input: file, ignore: [pattern] });
      assert.ok(
        messages().some((m) => m.endsWith(`Skipped: \`${file}\` matches \`ignore\` pattern \`${pattern}\`.`)),
        messages().join("\n")
      );
    });
  });
});
