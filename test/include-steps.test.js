import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { parseTests } from "../dist/core/detectTests.js";
import { resolveTests } from "../dist/core/resolveTests.js";
import { setConfig } from "../dist/core/config.js";

// ADR 01267: an `includeSteps` step is replaced, during detection, by the steps
// of the test it names.
describe("includeSteps", function () {
  this.timeout(30000);

  let dir;
  beforeEach(function () {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dd-include-steps-")));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function write(name, content) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2), "utf8");
    return file;
  }
  const spec = (...tests) => ({ tests });
  const shell = (text) => ({ runShell: `echo ${text}` });
  async function parse(files, overrides = {}) {
    files = [].concat(files);
    const config = await setConfig({ config: { logLevel: "silent", input: files, ...overrides } });
    const specs = await parseTests({ config, files });
    return { specs, config, problems: (config._invalidSpecs ?? []).map((p) => p.reason) };
  }
  const commands = (test) => test.steps.map((step) => step.runShell ?? Object.keys(step).find((k) => k !== "location"));

  describe("expansion", function () {
    it("replaces a string-form include with the steps of the file's only test", async function () {
      write("shared/banner.spec.json", spec({ steps: [shell("one"), shell("two")] }));
      const main = write("main.spec.json", spec({ steps: [shell("before"), { includeSteps: "shared/banner.spec.json" }, shell("after")] }));
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      assert.deepEqual(commands(specs[0].tests[0]), ["echo before", "echo one", "echo two", "echo after"]);
    });

    it("picks a test by testId, from YAML, and resolves paths against the included file", async function () {
      write(
        "shared/auth.spec.yaml",
        ["tests:", "  - testId: sign-in", "    steps:", "      - runShell: echo in", "      - screenshot: shot.png", "  - testId: sign-out", "    steps:", "      - runShell: echo out", ""].join("\n")
      );
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "shared/auth.spec.yaml", testId: "sign-in" } }] }));
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      const [first, second] = specs[0].tests[0].steps;
      assert.equal(first.runShell, "echo in");
      assert.equal(second.screenshot, path.join(dir, "shared", "shot.png"));
      assert.deepEqual(first.location, { line: 4, startIndex: first.location.startIndex, endIndex: first.location.endIndex, file: path.join(dir, "shared", "auth.spec.yaml") });
    });

    it("substitutes with values, keeping a whole reference's type", async function () {
      write("shared/s.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }, { wait: "$$with.waitMs" }, { goTo: "$$with.base/login" }] }));
      const main = write(
        "main.spec.json",
        spec({ steps: [{ includeSteps: { path: "shared/s.spec.json", with: { user: "$ADMIN", waitMs: 5, base: "https://example.com" } } }] })
      );
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      const steps = specs[0].tests[0].steps;
      assert.equal(steps[0].runShell, "echo $ADMIN");
      assert.equal(steps[1].wait, 5);
      assert.equal(steps[2].goTo, "https://example.com/login");
    });

    it("includes one file twice with different values, and suffixes repeated step IDs", async function () {
      write(
        "shared/s.spec.json",
        spec({ steps: [{ stepId: "submit", runShell: "echo $$with.user", onFail: [{ goToStep: "submit" }] }, { runShell: "echo $$steps.submit.outputs.stdio" }] })
      );
      const main = write(
        "main.spec.json",
        spec({
          steps: [
            { includeSteps: { path: "shared/s.spec.json", with: { user: "a" } } },
            { includeSteps: { path: "shared/s.spec.json", with: { user: "b" } } },
          ],
        })
      );
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      const steps = specs[0].tests[0].steps;
      assert.deepEqual(steps.map((s) => s.stepId), ["submit", undefined, "submit-2", undefined]);
      assert.equal(steps[2].runShell, "echo b");
      assert.equal(steps[2].onFail[0].goToStep, "submit-2");
      assert.equal(steps[3].runShell, "echo $$steps.submit-2.outputs.stdio");
      assert.equal(steps[1].runShell, "echo $$steps.submit.outputs.stdio");
    });

    it("never renames the including test's own step IDs", async function () {
      write("shared/s.spec.json", spec({ steps: [{ stepId: "go", runShell: "echo in" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "shared/s.spec.json" }, { stepId: "go", runShell: "echo own" }] }));
      const { specs } = await parse(main);
      assert.deepEqual(specs[0].tests[0].steps.map((s) => s.stepId), ["go-2", "go"]);
    });

    it("keeps references to two included steps apart when one's new ID is the other's", async function () {
      write("shared/s.spec.json", spec({
        steps: [
          { stepId: "a", runShell: "echo a" },
          { stepId: "a-2", runShell: "echo $$steps.a.outputs.stdio $$steps.a-2.outputs.stdio" },
          { runShell: "echo jump", onFail: [{ goToStep: "a" }, { goToStep: "a-2" }] },
        ],
      }));
      const main = write("main.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo own" }, { includeSteps: "shared/s.spec.json" }] }));
      const { specs } = await parse(main);
      const steps = specs[0].tests[0].steps;
      assert.deepEqual(steps.map((s) => s.stepId), ["a", "a-3", "a-2", undefined]);
      assert.equal(steps[2].runShell, "echo $$steps.a-3.outputs.stdio $$steps.a-2.outputs.stdio");
      assert.deepEqual(steps[3].onFail, [{ goToStep: "a-3" }, { goToStep: "a-2" }]);
    });

    it("gives every step with a repeated ID the same ID, as a run reads them", async function () {
      write("shared/s.spec.json", spec({
        steps: [
          { stepId: "a", runShell: "echo first" },
          { stepId: "a", runShell: "echo second" },
          { runShell: "echo $$steps.a.outputs.stdio", onFail: [{ goToStep: "a" }] },
        ],
      }));
      const alone = write("alone.spec.json", spec({ steps: [{ includeSteps: "shared/s.spec.json" }] }));
      let steps = (await parse(alone)).specs[0].tests[0].steps;
      assert.deepEqual(steps.map((s) => s.stepId), ["a", "a", undefined]);
      assert.equal(steps[2].runShell, "echo $$steps.a.outputs.stdio");
      assert.deepEqual(steps[2].onFail, [{ goToStep: "a" }]);

      const taken = write("taken.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo own" }, { includeSteps: "shared/s.spec.json" }] }));
      steps = (await parse(taken)).specs[0].tests[0].steps;
      assert.deepEqual(steps.map((s) => s.stepId), ["a", "a-2", "a-2", undefined]);
      assert.equal(steps[3].runShell, "echo $$steps.a-2.outputs.stdio");
      assert.deepEqual(steps[3].onFail, [{ goToStep: "a-2" }]);
    });

    it("doesn't move a target that an earlier nested include renamed", async function () {
      write("shared/one.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo one" }] }));
      write("shared/two.spec.json", spec({ steps: [{ stepId: "a-2", runShell: "echo two" }] }));
      write("shared/outer.spec.json", spec({
        steps: [{ includeSteps: "one.spec.json" }, { includeSteps: "two.spec.json" }, { runShell: "echo $$steps.a.outputs.stdio", onFail: [{ goToStep: "a" }] }],
      }));
      const main = write("main.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo own" }, { includeSteps: "shared/outer.spec.json" }] }));
      const steps = (await parse(main)).specs[0].tests[0].steps;
      assert.deepEqual(steps.map((s) => s.stepId), ["a", "a-2", "a-2-2", undefined]);
      assert.equal(steps[3].runShell, "echo $$steps.a-2.outputs.stdio");
      assert.deepEqual(steps[3].onFail, [{ goToStep: "a-2" }]);
    });

    it("routes a jump forward to a step a nested include renamed", async function () {
      write("shared/inner.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo inner" }] }));
      write("shared/outer.spec.json", spec({
        steps: [{ runShell: "echo $$steps.a.outputs.stdio", onFail: [{ goToStep: "a" }] }, { includeSteps: "inner.spec.json" }],
      }));
      const main = write("main.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo own" }, { includeSteps: "shared/outer.spec.json" }] }));
      const steps = (await parse(main)).specs[0].tests[0].steps;
      assert.deepEqual(steps[1].onFail, [{ goToStep: "a-2" }]);
      assert.equal(steps[1].runShell, "echo $$steps.a.outputs.stdio");
    });

    it("resolves an included spec's paths against a symlink's folder", async function () {
      write("shared/leaf.spec.json", spec({ steps: [shell("leaf")] }));
      const real = write("shared/real.spec.json", spec({ steps: [{ includeSteps: "leaf.spec.json" }] }));
      try {
        fs.symlinkSync(real, path.join(dir, "shared", "alias.spec.json"), "file");
      } catch {
        this.skip(); // Windows without the symlink privilege.
      }
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "shared/alias.spec.json" }] }));
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      assert.deepEqual(commands(specs[0].tests[0]), ["echo leaf"]);
    });

    it("substitutes with values under prototype-named keys", async function () {
      write("shared/s.spec.json", '{"tests":[{"steps":[{"httpRequest":{"url":"http://localhost:8092/api/users","method":"post","request":{"body":{"constructor":"$$with.label"}}}}]}]}');
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "shared/s.spec.json", with: { label: "x" } } }] }));
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      assert.equal(Object.getOwnPropertyDescriptor(specs[0].tests[0].steps[0].httpRequest.request.body, "constructor").value, "x");
    });

    it("renames goToStep only in routing, never in a request body", async function () {
      write("shared/s.spec.json", spec({
        steps: [
          { stepId: "a", runShell: "echo in" },
          { httpRequest: { url: "http://localhost:8092/api/users", method: "post", request: { body: { goToStep: "a" } } }, onFail: [{ goToStep: "a" }] },
        ],
      }));
      const main = write("main.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo own" }, { includeSteps: "shared/s.spec.json" }] }));
      const steps = (await parse(main)).specs[0].tests[0].steps;
      assert.deepEqual(steps[2].httpRequest.request.body, { goToStep: "a" });
      assert.deepEqual(steps[2].onFail, [{ goToStep: "a-2" }]);
    });

    it("points an included test's later references at a step its nested include renamed", async function () {
      write("shared/inner.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo inner" }] }));
      write("shared/outer.spec.json", spec({
        steps: [
          { runShell: "echo before $$steps.a.outputs.stdio" },
          { includeSteps: "inner.spec.json" },
          { runShell: "echo after $$steps.a.outputs.stdio", onFail: [{ goToStep: "a" }] },
        ],
      }));
      const main = write("main.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo own" }, { includeSteps: "shared/outer.spec.json" }, { runShell: "echo $$steps.a.outputs.stdio" }] }));
      const steps = (await parse(main)).specs[0].tests[0].steps;
      assert.deepEqual(steps.map((s) => s.stepId), ["a", undefined, "a-2", undefined, undefined]);
      assert.equal(steps[1].runShell, "echo before $$steps.a.outputs.stdio");
      assert.equal(steps[3].runShell, "echo after $$steps.a-2.outputs.stdio");
      assert.deepEqual(steps[3].onFail, [{ goToStep: "a-2" }]);
      assert.equal(steps[4].runShell, "echo $$steps.a.outputs.stdio");
    });

    it("keeps an included test's references on its renamed step when a nested include renames the new ID", async function () {
      write("shared/inner.spec.json", spec({ steps: [{ stepId: "a-2", runShell: "echo inner" }] }));
      write("shared/outer.spec.json", spec({
        steps: [
          { stepId: "a", runShell: "echo outer" },
          { includeSteps: "inner.spec.json" },
          { runShell: "echo $$steps.a.outputs.stdio", onFail: [{ goToStep: "a" }] },
        ],
      }));
      const main = write("main.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo own" }, { includeSteps: "shared/outer.spec.json" }] }));
      const steps = (await parse(main)).specs[0].tests[0].steps;
      assert.deepEqual(steps.map((s) => s.stepId), ["a", "a-2", "a-2-2", undefined]);
      assert.equal(steps[3].runShell, "echo $$steps.a-2.outputs.stdio");
      assert.deepEqual(steps[3].onFail, [{ goToStep: "a-2" }]);
    });

    it("renames a routing target written with spaces around it", async function () {
      write("shared/s.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo in" }, { runShell: "echo next", onFail: [{ goToStep: " a " }] }] }));
      const main = write("main.spec.json", spec({ steps: [{ stepId: "a", runShell: "echo own" }, { includeSteps: "shared/s.spec.json" }] }));
      const steps = (await parse(main)).specs[0].tests[0].steps;
      assert.deepEqual(steps[2].onFail, [{ goToStep: "a-2" }]);
    });

    it("keeps prototype-named keys in an included request body", async function () {
      write("shared/s.spec.json", '{"tests":[{"steps":[{"httpRequest":{"url":"http://localhost:8092/api/users","method":"post","request":{"body":{"prototype":"v1","constructor":"widget","keep":"$$with.keep"}}}}]}]}');
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "shared/s.spec.json", with: { keep: 1 } } }] }));
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      assert.deepEqual({ ...specs[0].tests[0].steps[0].httpRequest.request.body }, { prototype: "v1", constructor: "widget", keep: 1 });
    });

    it("expands nested includes, forwarding with values", async function () {
      write("shared/inner.spec.json", spec({ steps: [{ runShell: "echo inner $$with.user" }] }));
      write("shared/outer.spec.json", spec({ steps: [{ includeSteps: { path: "inner.spec.json", with: { user: "$$with.user" } } }, shell("outer")] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "shared/outer.spec.json", with: { user: "ann" } } }] }));
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      assert.deepEqual(commands(specs[0].tests[0]), ["echo inner ann", "echo outer"]);
    });

    it("includes another test from the same file", async function () {
      const main = write(
        "main.spec.json",
        spec({ testId: "helper", steps: [shell("helper")] }, { testId: "main", steps: [{ includeSteps: { path: "main.spec.json", testId: "helper" } }] })
      );
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      assert.deepEqual(commands(specs[0].tests[1]), ["echo helper"]);
    });

    it("ANDs the include's if into each step, and marks them unsafe", async function () {
      write("shared/s.spec.json", spec({ steps: [{ runShell: "echo a", if: "1 == 1" }, shell("b")] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "shared/s.spec.json", if: "$$platform == 'linux'", unsafe: true }] }));
      const { specs } = await parse(main);
      const [a, b] = specs[0].tests[0].steps;
      assert.deepEqual(a.if, ["$$platform == 'linux'", "1 == 1"]);
      assert.deepEqual(b.if, ["$$platform == 'linux'"]);
      assert.equal(a.unsafe, true);
      assert.equal(b.unsafe, true);
    });

    it("keeps an included step's own unsafe when the include doesn't set it", async function () {
      write("shared/s.spec.json", spec({ steps: [{ runShell: "echo a", unsafe: true }, shell("b")] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "shared/s.spec.json" }] }));
      const { specs } = await parse(main);
      assert.deepEqual(specs[0].tests[0].steps.map((s) => s.unsafe), [true, undefined]);
    });

    it("marks steps included from an after file as cleanup", async function () {
      write("shared/s.spec.json", spec({ steps: [shell("cleanup")] }));
      const main = write("main.spec.json", spec({ steps: [shell("main")], after: [{ includeSteps: "shared/s.spec.json" }] }));
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      const [mainStep, cleanup] = specs[0].tests[0].steps;
      assert.equal(mainStep._fromAfter, undefined);
      assert.equal(cleanup.runShell, "echo cleanup");
      assert.equal(cleanup._fromAfter, true);
    });

    it("expands an inline step statement in Markdown, against the page's folder", async function () {
      write("shared/s.spec.json", spec({ steps: [shell("inline")] }));
      const page = write("page.md", '# Page\n\n<!-- step {"includeSteps": "shared/s.spec.json"} -->\n');
      const { specs, problems } = await parse(page);
      assert.deepEqual(problems, []);
      assert.equal(specs[0].tests[0].steps[0].runShell, "echo inline");
      assert.equal(specs[0].tests[0].steps[0]._includedAt.line, 3);
    });

    it("keeps the test ID the spec had as written", async function () {
      write("shared/s.spec.json", spec({ steps: [shell("one")] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "shared/s.spec.json" }] }));
      const before = (await parse(main)).specs[0].tests[0].testId;
      write("shared/s.spec.json", spec({ steps: [shell("changed")] }));
      assert.equal((await parse(main)).specs[0].tests[0].testId, before);
    });

    it("leaves with values that look like paths alone", async function () {
      write("shared/s.spec.json", spec({ steps: [{ runShell: "echo $$with.path" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "shared/s.spec.json", with: { path: "rel.txt" } } }] }));
      const { specs } = await parse(main);
      assert.equal(specs[0].tests[0].steps[0].runShell, "echo rel.txt");
    });
  });

  describe("$$with tests in the input", function () {
    it("drops a $$with test the run includes elsewhere", async function () {
      const shared = write("shared.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "shared.spec.json", with: { user: "a" } } }] }));
      const { specs, problems } = await parse([shared, main]);
      assert.deepEqual(problems, []);
      assert.deepEqual(specs.map((s) => path.basename(s.contentPath)), ["main.spec.json"]);
    });

    it("treats only a test whose steps use $$with as a $$with test", async function () {
      write("shared/banner.spec.json", spec({ steps: [shell("one")] }));
      const main = write("main.spec.json", spec({ description: "Not $$with.user", steps: [{ includeSteps: "shared/banner.spec.json" }] }));
      const { specs, problems } = await parse(main);
      assert.deepEqual(problems, []);
      assert.deepEqual(commands(specs[0].tests[0]), ["echo one"]);
    });

    it("doesn't expand a $$with test in the input on its own, so a typed field can take a forwarded value", async function () {
      write("inner.spec.json", spec({ steps: [{ wait: "$$with.waitMs" }] }));
      const outer = write("outer.spec.json", spec({ steps: [{ includeSteps: { path: "inner.spec.json", with: { waitMs: "$$with.waitMs" } } }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "outer.spec.json", with: { waitMs: 5 } } }] }));
      const { specs, config } = await parse([outer, main]);
      assert.deepEqual(config._invalidSpecs ?? [], []);
      assert.deepEqual(specs.map((s) => path.basename(s.contentPath)), ["main.spec.json"]);
      assert.deepEqual(specs[0].tests[0].steps.map((s) => s.wait), [5]);
    });

    it("drops an included $$with test whose spec sets its own contentPath", async function () {
      const shared = write("shared.spec.json", { contentPath: "docs/page.md", ...spec({ steps: [{ runShell: "echo $$with.user" }] }) });
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "shared.spec.json", with: { user: "a" } } }] }));
      const { specs, config } = await parse([shared, main]);
      const resolved = await resolveTests({ config, detectedTests: specs });
      assert.deepEqual(config._invalidSpecs ?? [], []);
      assert.equal(resolved.specs.length, 1);
    });

    it("drops an included $$with test that the run reaches through a symlink", async function () {
      const shared = write("shared.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }] }));
      try {
        fs.symlinkSync(shared, path.join(dir, "alias.spec.json"), "file");
      } catch {
        this.skip(); // Windows without the symlink privilege.
      }
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "alias.spec.json", with: { user: "a" } } }] }));
      const { specs } = await parse([shared, main]);
      assert.deepEqual(specs.map((s) => path.basename(s.contentPath)), ["main.spec.json"]);
    });

    it("forgets earlier runs' includes when a config is reused", async function () {
      const shared = write("shared.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "shared.spec.json", with: { user: "a" } } }] }));
      const { config } = await parse([shared, main]);
      const again = await parseTests({ config, files: [shared] });
      assert.deepEqual(again.map((s) => path.basename(s.contentPath)), ["shared.spec.json"]);
    });

    it("makes a spec invalid when nothing includes its $$with test", async function () {
      const shared = write("shared.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }] }));
      const { specs, config } = await parse(shared);
      const resolved = await resolveTests({ config, detectedTests: specs });
      assert.equal(resolved.specs.length, 0);
      assert.deepEqual(config._invalidSpecs.map((p) => p.reason), [
        "tests[0]: `$$with.user` has no value. Only steps that `includeSteps` adds can use `$$with`.",
      ]);
    });

    it("makes a spec invalid when only a failed include names its $$with test", async function () {
      const shared = write("shared.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }] }));
      const main = write("main.spec.json", spec(
        { steps: [{ includeSteps: "shared.spec.json" }] },
        { steps: [{ includeSteps: { path: "shared.spec.json", with: { user: "a" } } }, { includeSteps: "missing.spec.json" }] }
      ));
      const { specs, config } = await parse([shared, main]);
      await resolveTests({ config, detectedTests: specs });
      assert.ok(config._invalidSpecs.some((p) => p.reason === "tests[0]: `$$with.user` has no value. Only steps that `includeSteps` adds can use `$$with`."));
    });

    it("makes a spec invalid when another test's include in its caller fails", async function () {
      const shared = write("shared.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }] }));
      const main = write("main.spec.json", spec(
        { steps: [{ includeSteps: { path: "shared.spec.json", with: { user: "a" } } }] },
        { steps: [{ includeSteps: "missing.spec.json" }] }
      ));
      const { specs, config } = await parse([shared, main]);
      await resolveTests({ config, detectedTests: specs });
      assert.ok(config._invalidSpecs.some((p) => p.reason === "tests[0]: `$$with.user` has no value. Only steps that `includeSteps` adds can use `$$with`."));
    });

    it("names every $$with key when nothing includes the test", async function () {
      const shared = write("shared.spec.json", spec({ steps: [{ runShell: "echo $$with.user $$with.url" }] }));
      const { specs, config } = await parse(shared);
      await resolveTests({ config, detectedTests: specs });
      assert.deepEqual(config._invalidSpecs.map((p) => p.reason), [
        "tests[0]: `$$with.user` and `$$with.url` have no value. Only steps that `includeSteps` adds can use `$$with`.",
      ]);
    });
  });

  describe("errors", function () {
    async function problemFor(main) {
      const { specs, problems } = await parse(main);
      assert.equal(specs.length, 0, "the spec should be invalid");
      return problems;
    }
    const abs = (name) => path.join(dir, name);

    it("names a missing file", async function () {
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "nope.spec.json" }] }));
      assert.deepEqual(await problemFor(main), [`tests[0]: Couldn't read ${abs("nope.spec.json")}: the file doesn't exist.`]);
    });

    it("names invalid YAML", async function () {
      write("bad.spec.yaml", "tests: [\n");
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "bad.spec.yaml" }] }));
      const [problem] = await problemFor(main);
      assert.ok(problem.startsWith(`tests[0]: Couldn't read ${abs("bad.spec.yaml")}: it isn't valid YAML (`), problem);
    });

    it("names an invalid spec", async function () {
      write("bad.spec.json", spec({ steps: [{ clik: "x" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "bad.spec.json" }] }));
      const [problem] = await problemFor(main);
      assert.ok(problem.startsWith(`tests[0]: Couldn't include steps from \`${abs("bad.spec.json")}\`: it isn't a valid spec. `), problem);
    });

    it("asks for testId when the file has more than one test", async function () {
      write("auth.spec.json", spec({ testId: "sign-in", steps: [shell("a")] }, { testId: "sign-out", steps: [shell("b")] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "auth.spec.json" }] }));
      assert.deepEqual(await problemFor(main), [
        `tests[0]: Couldn't include steps from \`${abs("auth.spec.json")}\`: it has 2 tests. Set \`testId\` to \`sign-in\` or \`sign-out\`.`,
      ]);
    });

    it("names an unknown testId", async function () {
      write("auth.spec.json", spec({ testId: "sign-in", steps: [shell("a")] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "auth.spec.json", testId: "sign-inn" } }] }));
      assert.deepEqual(await problemFor(main), [
        `tests[0]: Couldn't include steps from \`${abs("auth.spec.json")}\`: no test has the \`testId\` \`sign-inn\`.`,
      ]);
    });

    it("names a cycle", async function () {
      write("a.spec.json", spec({ testId: "one", steps: [{ includeSteps: "b.spec.json" }] }));
      write("b.spec.json", spec({ testId: "two", steps: [{ includeSteps: "a.spec.json" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "a.spec.json" }] }));
      assert.deepEqual(await problemFor(main), [
        `tests[0]: Couldn't include steps from \`${abs("a.spec.json")}\`: it includes itself (\`a.spec.json#one\` → \`b.spec.json#two\` → \`a.spec.json#one\`). (included by \`${abs("b.spec.json")}\`)`,
      ]);
    });

    it("names a test that includes itself", async function () {
      const main = write("main.spec.json", spec({ testId: "self", steps: [{ includeSteps: { path: "main.spec.json", testId: "self" } }] }));
      assert.deepEqual(await problemFor(main), [
        `tests[0]: Couldn't include steps from \`${abs("main.spec.json")}\`: it includes itself (\`main.spec.json#self\` → \`main.spec.json#self\`).`,
      ]);
    });

    it("rejects another action beside includeSteps, even one whose value isn't valid", async function () {
      write("s.spec.json", spec({ steps: [{ runShell: "echo hi" }] }));
      for (const step of [{ includeSteps: "s.spec.json", wait: {} }, { includeSteps: "invalid.txt", wait: 1 }]) {
        const main = write("main.spec.json", spec({ steps: [step] }));
        const { specs } = await parse(main);
        assert.equal(specs.length, 0, JSON.stringify(step));
      }
    });

    it("names the second action beside includeSteps", async function () {
      write("s.spec.json", spec({ steps: [{ runShell: "echo hi" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "s.spec.json", wait: {} }] }));
      assert.deepEqual(await problemFor(main), [
        "tests[0]: Couldn't include steps: a step can only have one action, but this one sets `includeSteps` and `wait`.",
      ]);
    });

    it("names a missing with value", async function () {
      write("s.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "s.spec.json" }] }));
      assert.deepEqual(await problemFor(main), [
        `tests[0]: Couldn't include steps from \`${abs("s.spec.json")}\`: \`$$with.user\` has no value. Add \`user\` to \`with\`.`,
      ]);
    });

    it("names an unused with key", async function () {
      write("s.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "s.spec.json", with: { user: "a", usr: "b" } } }] }));
      assert.deepEqual(await problemFor(main), [
        `tests[0]: Couldn't include steps from \`${abs("s.spec.json")}\`: \`with\` key \`usr\` isn't used.`,
      ]);
    });

    it("names a with value that makes a step invalid", async function () {
      write("s.spec.json", spec({ steps: [{ wait: "$$with.ms" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "s.spec.json", with: { ms: -5 } } }] }));
      const [problem] = await problemFor(main);
      assert.ok(problem.startsWith(`tests[0]: Couldn't include steps from \`${abs("s.spec.json")}\`: with these \`with\` values, `), problem);
    });

    it("names every missing and unused with key at once", async function () {
      write("s.spec.json", spec({ steps: [{ runShell: "echo $$with.user $$with.pass $$with.host" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: { path: "s.spec.json", with: { host: "h", usr: "a", pas: "b" } } }] }));
      assert.deepEqual(await problemFor(main), [
        `tests[0]: Couldn't include steps from \`${abs("s.spec.json")}\`: \`$$with.user\` and \`$$with.pass\` have no value. Add \`user\` and \`pass\` to \`with\`. \`with\` keys \`usr\` and \`pas\` aren't used.`,
      ]);
    });

    it("names a nested problem's including file", async function () {
      write("inner.spec.json", spec({ steps: [{ runShell: "echo $$with.user" }] }));
      write("outer.spec.json", spec({ steps: [{ includeSteps: "inner.spec.json" }] }));
      const main = write("main.spec.json", spec({ steps: [{ includeSteps: "outer.spec.json" }] }));
      assert.deepEqual(await problemFor(main), [
        `tests[0]: Couldn't include steps from \`${abs("inner.spec.json")}\`: \`$$with.user\` has no value. Add \`user\` to \`with\`. (included by \`${abs("outer.spec.json")}\`)`,
      ]);
    });

    it("rejects routing keys on the include step", async function () {
      write("s.spec.json", spec({ steps: [shell("a")] }));
      const main = write("main.spec.json", spec({ steps: [shell("x"), { includeSteps: "s.spec.json", onFail: [{ continue: true }] }] }));
      const { problems } = await parse(main);
      assert.equal(problems.length, 1);
      assert.match(problems[0], /onFail: isn't allowed here\./);
    });
  });
});
