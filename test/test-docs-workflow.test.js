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

  it("lets the Windows gate pass a selected run that has no Windows tests", function () {
    const gate = workflow.jobs["test-docs-windows"].steps.find((s) => s.name === "Require every Windows test to run");
    assert.match(gate.run, /\.affected/);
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
  const test = (id) => `<!-- test {"testId":"${id}"} -->\n\nRun it.\n\n<!-- test end -->\n`;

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

  for (const [syntax, opener] of [
    ["HTML comment", '<!-- test {"testId":"two"} -->'],
    ["MDX comment", '{/* test {"testId":"two"} */}'],
    ["link definition", '[comment]: # (test {"testId":"two"})'],
  ]) {
    it(`fails when an existing uncited page gains a test (${syntax})`, function () {
      fs.appendFileSync(path.join(dir, "old.mdx"), `\n${opener}\n`);
      const out = gate([entry("old.mdx")]);
      assert.equal(out.status, 1);
      assert.match(out.stderr, /old\.mdx/);
    });
  }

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

  it("fails when the results file is missing", function () {
    const out = spawnSync(process.execPath, [gatePath, path.join(dir, "nope.json")], { encoding: "utf8" });
    assert.equal(out.status, 1);
    assert.match(out.stderr, /nope\.json/);
  });
});
