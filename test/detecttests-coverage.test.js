import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import sinon from "sinon";
import {
  detectTests,
  parseTests,
  generateSpecId,
  skipInvalidSpec,
  substituteFilePath,
} from "../dist/core/detectTests.js";
import { setConfig } from "../dist/core/config.js";
import { validate } from "../dist/common/src/index.js";
import { captureConsoleError } from "./capture-errors.js";

// Exercises currently-uncovered paths in src/core/detectTests.ts:
// qualifyFiles (dir recursion, dedup, missing input, glob), isValidSourceFile
// (non-spec JSON/YAML skip, missing before/after skip, disallowed extension),
// parseTests (markdown inline statements, YAML specs, runShell fileType,
// before/after merge, JSON parse-error fallback), and generateSpecId.
//
// Hermetic: tmpdir fixtures only, cleaned in afterEach. No network, no `dita`.

describe("detectTests coverage", function () {
  // AJV compiles config_v3 (a large schema) on the first setConfig call.
  this.timeout(30000);

  let tmpDir;

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-detect-cov-"));
  });

  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function write(name, content) {
    const filePath = path.join(tmpDir, name);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, "utf8");
    return filePath;
  }

  // The minimal valid spec used by most fixtures: one test, one goTo step.
  function specJSON(url) {
    return JSON.stringify({ tests: [{ steps: [{ goTo: url }] }] });
  }

  async function makeConfig(overrides) {
    return setConfig({
      config: { logLevel: "silent", ...overrides },
    });
  }

  describe("default Markdown detection", function () {
    it("turns typing instructions into type steps, whatever the verb's case", async function () {
      const doc = write(
        "typing.md",
        [
          'Type "kittens" into the box.',
          "",
          'Then type "puppies" into the box.',
          "",
          'Enter "bunnies" in the box.',
          "",
          'Press "Enter".',
          "",
        ].join("\n")
      );
      const config = await makeConfig({ input: [doc], detectSteps: true });
      const specs = await detectTests({ config });
      const typed = specs
        .flatMap((spec) => spec.tests)
        .flatMap((test) => test.steps)
        .filter((step) => step.type)
        .map((step) => step.type.keys ?? step.type);
      assert.deepEqual(typed, ["kittens", "puppies", "bunnies", "Enter"]);
    });
  });

  describe("qualifyFiles", function () {
    it("returns [] and warns when no input sources are specified", async function () {
      // Build a valid config first, then blank out input so the
      // sequence-empty short-circuit (no beforeAll/input/afterAll) runs.
      const config = await makeConfig({ input: ["./README.md"] });
      config.input = [];
      config.beforeAll = [];
      config.afterAll = [];
      const specs = await detectTests({ config });
      assert.deepEqual(specs, []);
    });

    it("recurses a directory and collects valid spec files", async function () {
      write("top.json", specJSON("https://a.com"));
      write("nested/deep.json", specJSON("https://b.com"));
      const config = await makeConfig({ input: [tmpDir] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 2);
    });

    // The digest describes the text the run parsed, even if the file changes
    // after qualification read it (ADR 01275).
    it("digests the text it parsed, not a later read of the file", async function () {
      const file = write("digest.json", specJSON("https://a.com"));
      const parsed = fs.readFileSync(file, "utf8");
      const resolved = path.resolve(file);
      const realRead = fs.readFileSync;
      const stub = sinon.stub(fs, "readFileSync").callsFake((target, ...rest) =>
        path.resolve(String(target)) === resolved ? '{"changed":true}' : realRead.call(fs, target, ...rest)
      );
      let specs;
      try {
        specs = await detectTests({ config: await makeConfig({ input: [file] }) });
      } finally {
        stub.restore();
      }
      assert.equal(specs.length, 1);
      assert.equal(specs[0]._specDigest, crypto.createHash("sha256").update(parsed.replace(/\r\n/g, "\n")).digest("hex"));
    });

    it("skips node_modules entries during directory recursion", async function () {
      write("keep.json", specJSON("https://a.com"));
      write("node_modules/pkg.json", specJSON("https://b.com"));
      const config = await makeConfig({ input: [tmpDir] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 1);
    });

    it("skips .doc-detective folders during directory recursion, so a run doesn't test an earlier run's artifacts", async function () {
      write("keep.json", specJSON("https://a.com"));
      write(".doc-detective/runs/r1/old.json", specJSON("https://b.com"));
      const config = await makeConfig({ input: [tmpDir] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 1);
    });

    it("still reads a .doc-detective folder passed as the input itself", async function () {
      write(".doc-detective/runs/r1/old.json", specJSON("https://b.com"));
      const config = await makeConfig({ input: [path.join(tmpDir, ".doc-detective")] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 1);
    });

    it("does not recurse subdirectories when config.recursive is false", async function () {
      write("top.json", specJSON("https://a.com"));
      write("nested/deep.json", specJSON("https://b.com"));
      const config = await makeConfig({ input: [tmpDir], recursive: false });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 1);
    });

    it("dedupes a file listed more than once", async function () {
      const f = write("a.json", specJSON("https://a.com"));
      const config = await makeConfig({ input: [f, f] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 1);
    });

    it("skips a missing input path", async function () {
      const f = write("a.json", specJSON("https://a.com"));
      const config = await makeConfig({
        input: [f, path.join(tmpDir, "does-not-exist.json")],
      });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 1);
    });

    it("skips an unstattable input path with a warning", async function () {
      // qualifyFiles fs.statSync's the raw source string; a missing path that
      // isn't a pattern throws and is skipped (catch branch).
      const real = write("two.json", specJSON("https://b.com"));
      const config = await makeConfig({ input: [path.join(tmpDir, "missing.json"), real] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 1);
    });

    it("expands a glob input, deduplicated against a listed file (ADR 01278)", async function () {
      write("one.json", specJSON("https://a.com"));
      const real = write("two.json", specJSON("https://b.com"));
      const config = await makeConfig({
        input: [path.join(tmpDir, "*.json").split(path.sep).join("/"), real],
      });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 2);
    });

    it("processes a single explicit file path", async function () {
      const f = write("solo.json", specJSON("https://a.com"));
      const config = await makeConfig({ input: [f] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 1);
    });

    it("stamps the beforeAll / main / afterAll phase onto detected specs", async function () {
      const before = write("before.md", "# B\n\n<!-- step {\"goTo\": \"https://b.com\"} -->\n");
      const main = write("main.json", specJSON("https://m.com"));
      const after = write("after.md", "# A\n\n<!-- step {\"goTo\": \"https://a.com\"} -->\n");
      const config = await makeConfig({
        input: [main],
        beforeAll: [before],
        afterAll: [after],
      });
      const specs = await detectTests({ config });
      const phases = specs.map((s) => s._phase).sort();
      assert.deepEqual(phases, ["afterAll", "beforeAll", "main"]);
    });
  });

  describe("isValidSourceFile", function () {
    it("skips a JSON file that is valid JSON but not a valid spec", async function () {
      write("notspec.json", JSON.stringify({ hello: "world" }));
      const config = await makeConfig({ input: [tmpDir] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
    });

    it("skips a JSON file whose parsed content is not an object (a bare number)", async function () {
      // readFile returns a number for `42`, so the `typeof content !== "object"`
      // guard short-circuits before schema validation.
      write("scalar.json", "42");
      const config = await makeConfig({ input: [tmpDir] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
    });

    it("skips a YAML file that is not a valid spec", async function () {
      write("notspec.yaml", "hello: world\nnope: true\n");
      const config = await makeConfig({ input: [tmpDir] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
    });

    it("skips a spec whose test.before points to a missing file (relativePathBase=file)", async function () {
      write(
        "missing-before.json",
        JSON.stringify({
          tests: [{ before: "./nope-before.json", steps: [{ goTo: "https://a.com" }] }],
        })
      );
      const config = await makeConfig({ input: [tmpDir], relativePathBase: "file" });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
    });

    it("skips a spec whose test.after points to a missing file (relativePathBase=file)", async function () {
      write(
        "missing-after.json",
        JSON.stringify({
          tests: [{ after: "./nope-after.json", steps: [{ goTo: "https://a.com" }] }],
        })
      );
      const config = await makeConfig({ input: [tmpDir], relativePathBase: "file" });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
    });

    it("skips a spec whose test.before points to a missing file (relativePathBase=cwd)", async function () {
      // An absolute path under the (wiped-per-test) tmpDir is hermetically
      // guaranteed not to exist — unlike a bare cwd-relative name.
      const missing = path.join(tmpDir, "nonexistent-before.json");
      write(
        "missing-before-cwd.json",
        JSON.stringify({
          tests: [{ before: missing, steps: [{ goTo: "https://a.com" }] }],
        })
      );
      const config = await makeConfig({ input: [tmpDir], relativePathBase: "cwd" });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
    });

    it("skips a spec whose test.after points to a missing file (relativePathBase=cwd)", async function () {
      const missing = path.join(tmpDir, "nonexistent-after.json");
      write(
        "missing-after-cwd.json",
        JSON.stringify({
          tests: [{ after: missing, steps: [{ goTo: "https://a.com" }] }],
        })
      );
      const config = await makeConfig({ input: [tmpDir], relativePathBase: "cwd" });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
    });

    it("skips a file whose extension is not in config.fileTypes", async function () {
      // .txt is not in any default fileType's extension list, and isn't
      // json/yaml/yml, so it falls through to the allowed-extension check.
      write("notes.txt", "just some prose, no tests here");
      const config = await makeConfig({ input: [tmpDir] });
      const specs = await detectTests({ config });
      assert.equal(specs.length, 0);
    });

    it("includes a spec whose before/after point to existing files (merge path)", async function () {
      const beforeSpec = write(
        "setup.json",
        JSON.stringify({ tests: [{ steps: [{ runShell: { command: "echo", args: ["before"] } }] }] })
      );
      const afterSpec = write(
        "cleanup.json",
        JSON.stringify({ tests: [{ steps: [{ runShell: { command: "echo", args: ["after"] } }] }] })
      );
      const main = write(
        "main.json",
        JSON.stringify({
          tests: [
            {
              before: beforeSpec,
              after: afterSpec,
              steps: [{ goTo: "https://example.com" }],
            },
          ],
        })
      );
      const config = await makeConfig({ input: [main] });
      const specs = await parseTests({ config, files: [main] });
      assert.equal(specs.length, 1);
      // 1 before + 1 original + 1 after = 3 steps merged.
      assert.equal(specs[0].tests[0].steps.length, 3);
    });

    it("merges before/after files into an inline test statement's steps", async function () {
      write(
        "setup.spec.json",
        JSON.stringify({ tests: [{ steps: [{ runShell: { command: "echo", args: ["before"] } }] }] })
      );
      write(
        "cleanup.spec.json",
        JSON.stringify({ tests: [{ steps: [{ runShell: { command: "echo", args: ["after"] } }] }] })
      );
      const md = write(
        "doc.md",
        [
          '<!-- test {"testId":"t","before":"setup.spec.json","after":"cleanup.spec.json"} -->',
          '<!-- step {"goTo": "https://example.com"} -->',
          "<!-- test end -->",
          "",
        ].join("\n")
      );
      const config = await makeConfig({ input: [md], relativePathBase: "file" });
      const specs = await parseTests({ config, files: [md] });
      assert.equal(specs.length, 1);
      const steps = specs[0].tests[0].steps;
      assert.deepEqual(
        steps.map((s) => s.runShell?.args?.[0] ?? s.goTo),
        ["before", "https://example.com", "after"]
      );
      // The cleanup marker reaches the runner; the setup marker doesn't.
      assert.equal(steps[2]._fromAfter, true);
      assert.equal("_fromBefore" in steps[0], false);
    });
  });

  describe("parseTests text/markdown branches", function () {
    it("parses a markdown file with an inline step statement", async function () {
      const md = write("doc.md", "# Title\n\n<!-- step {\"goTo\": \"https://example.com\"} -->\n");
      const config = await makeConfig({ input: [md] });
      const specs = await parseTests({ config, files: [md] });
      assert.equal(specs.length, 1);
      assert.equal(specs[0].tests[0].steps[0].goTo, "https://example.com");
    });

    it("yields no spec for a markdown file containing no test statements", async function () {
      const md = write("plain.md", "# Just a heading\n\nSome prose with no tests.\n");
      const config = await makeConfig({ input: [md] });
      const specs = await parseTests({ config, files: [md] });
      // Spec has zero tests after the empty-test filter, so nothing is pushed.
      assert.equal(specs.length, 0);
    });

    it("emits a spec with a runShell step from a custom runShell fileType (#435)", async function () {
      const script = write("run.task", "echo task");
      const config = await makeConfig({
        input: [script],
        fileTypes: [
          { name: "task", extensions: ["task"], runShell: { command: "echo", args: ["ran"] } },
        ],
      });
      // The runShell branch builds + validates the test, then finalizes the
      // spec (spec_v3 validation + resolvePaths + specs.push) just like the
      // non-runShell path — so a runShell-typed file emits one spec whose single
      // test has a single runShell step.
      const specs = await parseTests({ config, files: [script] });
      assert.equal(specs.length, 1);
      assert.equal(specs[0].tests.length, 1);
      assert.equal(specs[0].tests[0].steps.length, 1);
      assert.ok(specs[0].tests[0].steps[0].runShell, "step should be a runShell step");
    });

    it("skips a file when its runShell template produces an invalid step", async function () {
      // An empty runShell object (no `command`) builds a step that fails
      // test_v3 validation, so the file is skipped (warning) and no spec emits.
      // The config schema rejects it, so set it after setConfig, as a caller
      // of parseTests could.
      const script = write("bad.task", "echo task");
      const config = await makeConfig({ input: [script] });
      config.fileTypes = [{ name: "task", extensions: ["task"], runShell: {} }];
      const specs = await parseTests({ config, files: [script] });
      assert.deepEqual(specs, []);
    });

    it("matches a fileType whose `extensions` is a string, by whole extension", async function () {
      // Without `extends`. A string must not substring-match: "cjs" isn't "js".
      write("run.cjs", "");
      write("run.js", "");
      const config = await makeConfig({
        input: [tmpDir],
        fileTypes: [
          { name: "cjs", extensions: "cjs", runShell: { command: "echo", args: ["cjs"] } },
          { name: "js", extensions: "js", runShell: { command: "echo", args: ["js"] } },
        ],
      });
      const specs = await detectTests({ config });
      const ran = Object.fromEntries(
        specs.map((s) => [path.basename(s.contentPath), s.tests[0].steps[0].runShell.args[0]])
      );
      assert.deepEqual(ran, { "run.cjs": "cjs", "run.js": "js" });
    });

    it("substitutes a path with backslashes into a runShell fileType's `$1`", async function () {
      // On Windows this is sub\run.task; elsewhere a file named `sub\run.task`.
      const script = write("sub\\run.task", "");
      const config = await makeConfig({
        input: [script],
        fileTypes: [{ name: "task", extensions: ["task"], runShell: { command: "echo", args: ["$1"] } }],
      });
      const specs = await parseTests({ config, files: [script] });
      assert.equal(specs.length, 1);
      const expected = process.platform === "win32" ? script.replace(/\\/g, "/") : script;
      assert.equal(specs[0].tests[0].steps[0].runShell.args[0], expected);
    });

    it("substitutes `$1` with forward slashes on Windows and keeps quotes", function () {
      const step = { command: "node $1", args: ["'$1'", '"$1"'], exitCodes: [0] };
      assert.deepEqual(substituteFilePath(step, "C:\\docs\\a.cjs", "win32"), {
        command: "node C:/docs/a.cjs",
        args: ["'C:/docs/a.cjs'", '"C:/docs/a.cjs"'],
        exitCodes: [0],
      });
    });

    it("leaves `$1`'s path untouched on other platforms", function () {
      assert.deepEqual(substituteFilePath({ command: "node $1" }, "/docs/a\\b.cjs", "linux"), {
        command: "node /docs/a\\b.cjs",
      });
    });
  });

  describe("parseTests JSON/YAML branches", function () {
    it("parses a valid JSON spec and assigns specId / contentPath", async function () {
      const f = write("valid.json", specJSON("https://a.com"));
      const config = await makeConfig({ input: [f] });
      const specs = await parseTests({ config, files: [f] });
      assert.equal(specs.length, 1);
      assert.ok(specs[0].specId, "specId should be assigned");
      assert.equal(specs[0].contentPath, f);
    });

    // A v2-shaped spec upgrades through spec_v2 (doc-detective#1207). Its
    // authored `id` stays its specId; with none, the path-derived specId
    // stays the same on every run, so `--shard` deals it the same everywhere.
    it("keeps a v2 spec's authored id as its specId, and a path ID without one", async function () {
      const steps = [{ action: "runShell", command: "echo dev", output: "dev" }];
      const authored = write("legacy-id.spec.json", JSON.stringify({ id: "authored", tests: [{ steps }] }));
      const unnamed = write("legacy-none.spec.json", JSON.stringify({ tests: [{ steps }] }));
      const config = await makeConfig({ input: [authored, unnamed] });
      const run = async () => (await parseTests({ config, files: [authored, unnamed] })).map((s) => s.specId);
      const [first, second] = [await run(), await run()];
      assert.equal(first[0], "authored");
      assert.match(first[1], /legacy-none\.spec\.json$/);
      assert.deepEqual(second, first);
    });

    it("parses a valid YAML spec file", async function () {
      const f = write(
        "valid.yaml",
        "tests:\n  - steps:\n      - goTo: https://a.com\n      - find: hello\n"
      );
      const config = await makeConfig({ input: [f] });
      const specs = await parseTests({ config, files: [f] });
      assert.equal(specs.length, 1);
      assert.equal(specs[0].tests[0].steps.length, 2);
    });

    it("falls back to readFile parsing when JSON is malformed", async function () {
      // Malformed JSON triggers the catch in the json/yaml read block, which
      // warns and falls back to readFile. readFile returns a string for broken
      // JSON, so it flows into the text branch and yields no tests.
      const f = write("broken.json", "{ this is not valid json ");
      const config = await makeConfig({ input: [f] });
      const specs = await parseTests({ config, files: [f] });
      assert.deepEqual(specs, []);
    });

    it("skips a JSON file that parses to null without crashing", async function () {
      // A JSON file whose entire content is the literal `null` parses to null.
      // Because typeof null === "object", without the null guard parseTests would
      // enter the spec branch and crash on the first property access. It must be
      // skipped (no spec emitted) instead. Bypasses qualifyFiles, which would
      // otherwise filter it — this guards direct parseTests callers.
      const f = write("null.json", "null");
      const config = await makeConfig({ input: [f] });
      const specs = await parseTests({ config, files: [f] });
      assert.deepEqual(specs, []);
    });

    it("suffixes the testId when two tests hash identically", async function () {
      // Two byte-identical tests produce the same `<specId>~<contentHash>`
      // base, so the second gets a `-2` collision suffix.
      const f = write(
        "dups.json",
        JSON.stringify({
          tests: [
            { steps: [{ goTo: "https://a.com" }] },
            { steps: [{ goTo: "https://a.com" }] },
          ],
        })
      );
      const config = await makeConfig({ input: [f] });
      const specs = await parseTests({ config, files: [f] });
      const ids = specs[0].tests.map((t) => t.testId);
      assert.equal(ids.length, 2);
      assert.notEqual(ids[0], ids[1]);
      assert.ok(ids[1].endsWith("-2"), `second id should have -2 suffix: ${ids[1]}`);
    });

    it("defaults _phase to main when no phase map is present", async function () {
      const f = write("nophase.json", specJSON("https://a.com"));
      const config = await makeConfig({ input: [f] });
      // Call parseTests directly without qualifyFiles, so config._phaseByFile
      // is absent and the `?? "main"` fallback runs.
      const specs = await parseTests({ config, files: [f] });
      assert.equal(specs[0]._phase, "main");
    });
  });

  describe("generateSpecId", function () {
    // The query and fragment are kept apart by a hash of the URL without its
    // credentials: `~` plus 12 hex characters.
    const tag = (url) => `~${crypto.createHash("sha256").update(url).digest("hex").slice(0, 12)}`;

    it("keeps a URL's credentials, query, and fragment out of the ID", function () {
      const id = generateSpecId("https://user:s3cret@example.com:8443/docs/spec.md?token=abc123&x=1#frag");
      assert.equal(id, `https_//example.com_8443/docs/spec.md${tag("https://example.com:8443/docs/spec.md?token=abc123&x=1#frag")}`);
      for (const secret of ["user", "s3cret", "token", "x=1", "frag"]) {
        assert.ok(!id.includes(secret), `id ${id} holds ${secret}`);
      }
    });

    it("tells URLs that differ only in their query or fragment apart", function () {
      const a = generateSpecId("https://example.com/spec.json?variant=a");
      const b = generateSpecId("https://example.com/spec.json?variant=b");
      const frag = generateSpecId("https://example.com/spec.json#part");
      const plain = generateSpecId("https://example.com/spec.json");
      assert.equal(plain, "https_//example.com/spec.json");
      assert.equal(new Set([a, b, frag, plain]).size, 4);
      assert.equal(generateSpecId("https://example.com/spec.json?variant=a"), a);
      for (const id of [a, b]) assert.ok(!id.includes("variant"), `id ${id} holds the query`);
    });

    it("gives a URL the same ID whatever credentials it carries", function () {
      const plain = generateSpecId("https://example.com/spec.json?variant=a");
      for (const url of ["https://user:s3cret@example.com/spec.json?variant=a", "https://other@example.com/spec.json?variant=a"]) {
        assert.equal(generateSpecId(url), plain);
      }
    });

    it("keeps secrets out of the ID for a URL that doesn't parse", function () {
      const id = generateSpecId("https://user:s3cret@bad host/spec.md?token=abc123");
      for (const secret of ["s3cret", "abc123"]) {
        assert.ok(!id.includes(secret), `id ${id} holds ${secret}`);
      }
    });

    it("relativizes a path inside cwd", function () {
      const inside = path.join(process.cwd(), "sub", "spec.json");
      const id = generateSpecId(inside);
      assert.equal(id, "sub/spec.json");
    });

    it("keeps an absolute path outside cwd absolute", function () {
      // A sibling that shares a prefix with cwd must NOT be relativized.
      const sibling = process.cwd() + "-other-sibling/spec.json";
      const id = generateSpecId(sibling);
      // Should retain the sibling path, not collapse into ../-laden relatives.
      assert.ok(!id.includes(".."), `id should not contain '..': ${id}`);
      assert.ok(id.includes("-other-sibling"), `id should keep sibling segment: ${id}`);
    });

    it("strips a leading ./ and uses forward slashes", function () {
      const inside = path.join(process.cwd(), "a", "b.json");
      const id = generateSpecId(inside);
      assert.ok(!id.startsWith("./"));
      assert.ok(!id.includes("\\"), `id should use forward slashes: ${id}`);
      assert.equal(id, "a/b.json");
    });

    it("sanitizes special characters into underscores", function () {
      const inside = path.join(process.cwd(), "we ird (name)!.json");
      const id = generateSpecId(inside);
      // Spaces, parens and ! are not in [a-zA-Z0-9._\-\/], so they become _.
      assert.ok(/^[a-zA-Z0-9._\-\/]+$/.test(id), `id should be url-safe: ${id}`);
      assert.ok(id.includes("_"), `special chars should be replaced: ${id}`);
    });

    it("returns a deterministic id for the same input", function () {
      const inside = path.join(process.cwd(), "stable", "x.json");
      assert.equal(generateSpecId(inside), generateSpecId(inside));
    });
  });
});

// Every spec that fails its schema check after detection (a before/after
// merge, inline statements, a runShell file type) is skipped the same way.
describe("skipInvalidSpec", function () {
  const RAW = /errorObjects|instancePath/;
  const invalid = () => {
    const object = { tests: [] };
    return { object, validation: validate({ schemaKey: "spec_v3", object, addDefaults: false, structuredErrors: true }) };
  };
  const MESSAGE = "Skipped: the tests in `/abs/doc.md` don't form a valid test specification.";

  it("warns with the formatted lines, not the raw errors, outside a strict run", async function () {
    const config = { logLevel: "info" };
    const { object, validation } = invalid();
    const { lines } = await captureConsoleError(() => skipInvalidSpec(config, "doc.md", MESSAGE, validation, object));
    const output = lines.join("\n");
    assert.match(output, /specification\.\ntests: must NOT have fewer than 1 items\./);
    assert.doesNotMatch(output, RAW);
    assert.equal(config._invalidSpecs.length, 1);
  });

  it("leaves the reason to a strict run's error", async function () {
    const config = { logLevel: "info", _strictSpecs: true };
    const { object, validation } = invalid();
    const { lines } = await captureConsoleError(() => skipInvalidSpec(config, "doc.md", MESSAGE, validation, object));
    assert.deepEqual(lines, []);
    assert.equal(config._invalidSpecs[0].path, "doc.md");
    assert.match(config._invalidSpecs[0].reason, /tests: must NOT have fewer than 1 items\./);
  });

  it("logs the raw errors at debug", async function () {
    const { object, validation } = invalid();
    const { lines } = await captureConsoleError(() => skipInvalidSpec({ logLevel: "debug" }, "doc.md", MESSAGE, validation, object));
    assert.match(lines.join("\n"), RAW);
  });
});
