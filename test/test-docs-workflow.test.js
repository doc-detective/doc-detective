import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = path.join(repoRoot, ".github", "workflows", "test-docs.yml");
const gatePath = path.join(repoRoot, "scripts", "check-uncited-changes.cjs");

// test-docs.yml runs only the specs a pull request affects (`changed`, ADR
// 01297), runs everything nightly and on dispatch, and fails a pull request
// that adds a test to a page with no citation.
describe("test-docs workflow", function () {
  let workflow;
  before(function () {
    workflow = parseYaml(fs.readFileSync(workflowPath, "utf8"));
  });

  it("runs nightly, off the hour, and on dispatch", function () {
    const cron = workflow.on.schedule?.[0]?.cron;
    assert.ok(cron, "no schedule");
    assert.notEqual(cron.split(" ")[0], "0");
    assert.ok("workflow_dispatch" in workflow.on);
  });

  for (const job of ["test-docs", "test-docs-windows"]) {
    describe(job, function () {
      let steps;
      before(function () {
        steps = workflow.jobs[job].steps;
      });

      it("checks out full history, so git can find the merge base", function () {
        const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
        assert.equal(checkout.with["fetch-depth"], 0);
      });

      it("sets `changed` only on pull requests", function () {
        const run = steps.find((s) => s.name === "Run Doc Detective on the docs");
        assert.equal(run.with.changed, "${{ github.event_name == 'pull_request' }}");
      });

      it("gates pull requests on citations for new tests", function () {
        const gate = steps.find((s) => s.run?.includes("scripts/check-uncited-changes.cjs"));
        assert.ok(gate, "no uncited gate");
        assert.match(gate.if, /!cancelled\(\)/);
        assert.match(gate.if, /github\.event_name == 'pull_request'/);
        assert.ok(gate.run.includes("doc-detective-output.json"));
      });
    });
  }

  describe("the Windows gate", function () {
    let dir;
    beforeEach(function () {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-windows-gate-"));
    });
    afterEach(function () {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    function windowsGate(results) {
      const step = workflow.jobs["test-docs-windows"].steps.find((s) => s.name === "Require every Windows test to run");
      fs.writeFileSync(path.join(dir, "doc-detective-output.json"), JSON.stringify(results));
      return spawnSync(process.execPath, ["-e", step.run], { encoding: "utf8", env: { ...process.env, RUNNER_TEMP: dir } }).status;
    }
    const spec = (platform, result) => ({ specId: "s", tests: [{ testId: "t", contexts: [{ platform, result }] }] });
    const selected = { all: null, specs: 0, runSpecs: 54 };

    it("passes a selected run that has no specs or no Windows tests", function () {
      assert.equal(windowsGate({ specs: [], affected: selected }), 0);
      assert.equal(windowsGate({ specs: [spec("linux", "SKIPPED")], affected: selected }), 0);
    });

    it("fails with no specs or no Windows tests when every spec ran", function () {
      for (const affected of [undefined, { ...selected, all: "config" }, { ...selected, all: "no-base" }]) {
        assert.equal(windowsGate({ specs: [], affected }), 1);
        assert.equal(windowsGate({ specs: [spec("linux", "PASS")], affected }), 1);
      }
    });

    it("fails a selected run that found no specs to select from", function () {
      assert.equal(windowsGate({ specs: [], affected: { ...selected, runSpecs: 0 } }), 1);
    });

    it("fails on a skipped Windows test, selected run or not", function () {
      assert.equal(windowsGate({ specs: [spec("windows", "SKIPPED")] }), 1);
      assert.equal(windowsGate({ specs: [spec("windows", "SKIPPED")], affected: selected }), 1);
      assert.equal(windowsGate({ specs: [spec("windows", "PASS")] }), 0);
    });
  });
});

describe("check-uncited-changes", function () {
  let dir;
  let base;
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
  const write = (page, text) => fs.writeFileSync(path.join(dir, page), text);
  const step = '<!-- step {"runShell":"echo ok"} -->';
  const test = (id) => `<!-- test {"testId":"${id}"} -->\n\nRun it.\n\n${step}\n\n<!-- test end -->\n`;

  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-uncited-gate-"));
    git("init", "-q");
    write("old.mdx", `# Old\n\n${test("one")}`);
    write("moved.mdx", `# Moved\n\n${test("one")}`);
    git("add", ".");
    git("commit", "-qm", "base");
    base = git("rev-parse", "HEAD");
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function gate(uncited, affected = {}) {
    git("add", ".");
    git("commit", "-qm", "change", "--allow-empty");
    write("results.json", JSON.stringify({ affected: { mergeBase: base, uncited, ...affected } }));
    return spawnSync(process.execPath, [gatePath, "results.json"], { cwd: dir, encoding: "utf8" });
  }
  const entry = (page, changed = true) => ({ specId: page, page, reaches: ["runShell"], changed });

  it("passes a run with no `affected`", function () {
    write("results.json", JSON.stringify({ specs: [] }));
    const out = spawnSync(process.execPath, [gatePath, "results.json"], { cwd: dir, encoding: "utf8" });
    assert.equal(out.status, 0, out.stderr);
  });

  it("fails on a new page with uncited tests, naming it once and the docs", function () {
    write("new.mdx", test("a") + test("b"));
    const out = gate([entry("new.mdx"), entry("new.mdx"), entry("old.mdx", false)]);
    assert.equal(out.status, 1);
    assert.equal(out.stderr.match(/new\.mdx/g).length, 1);
    assert.doesNotMatch(out.stderr, /old\.mdx/);
    assert.match(out.stderr, /https:\/\/docs\.doc-detective\.com\/docs\/ci\/citations/);
  });

  it("fails on a new page whose tests are all detected", function () {
    write("new.mdx", "Run the command.\n");
    assert.equal(gate([entry("new.mdx")]).status, 1);
  });

  for (const [syntax, statement] of [
    ["HTML comment", (text) => `<!-- ${text} -->`],
    ["MDX comment", (text) => `{/* ${text} */}`],
    ["link definition", (text) => `[comment]: # (${text})`],
    ["link definition with <>", (text) => `[comment]: <> (${text})`],
  ]) {
    it(`fails when an existing uncited page gains a test (${syntax})`, function () {
      const added = ['test {"testId":"two"}', 'step {"runShell":"echo ok"}', "test end"].map(statement).join("\n\n");
      fs.appendFileSync(path.join(dir, "old.mdx"), `\n${added}\n`);
      const out = gate([entry("old.mdx")]);
      assert.equal(out.status, 1);
      assert.match(out.stderr, /old\.mdx/);
    });
  }

  it("fails when an existing uncited page gains a step outside any test", function () {
    fs.appendFileSync(path.join(dir, "old.mdx"), `\n${step}\n`);
    assert.equal(gate([entry("old.mdx")]).status, 1);
  });

  it("only warns when an existing uncited page is edited without adding a test", function () {
    write("old.mdx", `# Old, with a typo fixed\n\n${test("renamed")}`);
    const out = gate([entry("old.mdx")]);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /::warning::/);
  });

  it("doesn't count a test shown in a code sample", function () {
    fs.appendFileSync(path.join(dir, "old.mdx"), `\n  \`\`\`markdown\n  ${test("sample")}  \`\`\`\n`);
    assert.equal(gate([entry("old.mdx")]).status, 0);
  });

  it("doesn't count ignore markers or inline code as tests", function () {
    fs.appendFileSync(
      path.join(dir, "old.mdx"),
      `\n<!-- test ignore start -->\n\n${step}\n\n<!-- test ignore end -->\n\nWrite \`<!-- test {} -->${step}<!-- test end -->\` first.\n`
    );
    const out = gate([entry("old.mdx")]);
    assert.equal(out.status, 0, out.stderr);
  });

  it("fails when a moved page gains a test", function () {
    const moved = path.join(dir, "elsewhere.mdx");
    fs.renameSync(path.join(dir, "moved.mdx"), moved);
    fs.appendFileSync(moved, `\n${test("two")}`);
    assert.equal(gate([entry("elsewhere.mdx")]).status, 1);
  });

  it("counts the tests in a spec file", function () {
    const tests = (n) => JSON.stringify({ tests: Array.from({ length: n }, (_, i) => ({ testId: `t${i}`, steps: [{ runShell: "echo" }] })) }, null, 2);
    write("old.spec.json", tests(3));
    git("add", ".");
    git("commit", "-qm", "spec");
    base = git("rev-parse", "HEAD");
    write("old.spec.json", `${tests(3)}\n`);
    assert.equal(gate([entry("old.spec.json")]).status, 0);
    write("old.spec.json", tests(4));
    assert.equal(gate([entry("old.spec.json")]).status, 1);
  });

  it("doesn't count a moved page as new", function () {
    fs.renameSync(path.join(dir, "moved.mdx"), path.join(dir, "elsewhere.mdx"));
    const out = gate([entry("elsewhere.mdx")]);
    assert.equal(out.status, 0, out.stderr);
  });

  it("warns and passes when the run couldn't read the base or the citations", function () {
    for (const affected of [{ mergeBase: null, all: "no-base" }, { uncited: undefined, all: "no-citations" }]) {
      write("new.mdx", test("a"));
      const out = gate([entry("new.mdx")], affected);
      assert.equal(out.status, 0, out.stderr);
      assert.match(out.stdout, /::warning::/);
    }
  });

  it("says why when git can't read the merge base", function () {
    const out = gate([entry("old.mdx")], { mergeBase: "0123456789012345678901234567890123456789" });
    assert.equal(out.status, 1);
    assert.match(out.stderr, /^Couldn't check that new tests have citations, because /);
    assert.doesNotMatch(out.stderr, /\n\s+at /);
  });

  it("fails when the results file is missing", function () {
    const out = spawnSync(process.execPath, [gatePath, path.join(dir, "nope.json")], { encoding: "utf8" });
    assert.equal(out.status, 1);
    assert.match(out.stderr, /nope\.json/);
  });
});
