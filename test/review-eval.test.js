import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

// ADR 01294: score the reviewer against past PRs that shipped a bug.
const require = createRequire(import.meta.url);
const { scoreCase, aggregate, readFindings, report, nightlyTarget, NIGHTLY_DIRS } = require("../scripts/review-eval.cjs");
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wf = (f) => parseYaml(fs.readFileSync(path.join(repoRoot, ".github", "workflows", f), "utf8"));

const bugCase = { id: "a", bug: { path: "src/core/x.ts", lines: [10, 12] } };
const cleanCase = { id: "c", bug: null };

describe("review-eval", function () {
  describe("scoreCase", function () {
    it("hits when a finding is in the bug's file within 3 lines of its range", function () {
      assert.equal(scoreCase(bugCase, [{ path: "src/core/x.ts", line: 15 }]).hit, true);
      assert.equal(scoreCase(bugCase, [{ path: "src/core/x.ts", line: 7 }]).hit, true);
    });

    it("misses a finding elsewhere, and counts it as a false positive", function () {
      const r = scoreCase(bugCase, [{ path: "src/core/x.ts", line: 40 }, { path: "src/core/y.ts", line: 11 }]);
      assert.equal(r.hit, false);
      assert.equal(r.falsePositives, 2);
    });

    it("counts every finding on a clean case as a false positive", function () {
      assert.deepEqual(scoreCase(cleanCase, [{ path: "a", line: 1 }]), { id: "c", ran: true, hit: null, falsePositives: 1 });
    });

    it("doesn't score a case whose review never ran", function () {
      assert.deepEqual(scoreCase(bugCase, null), { id: "a", ran: false, hit: null, falsePositives: 0 });
    });
  });

  it("reads a missing or broken findings file as a review that didn't run", function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-eval-"));
    try {
      const file = path.join(dir, "findings.json");
      assert.equal(readFindings(file), null);
      for (const [text, want] of [["not json", null], ["{}", null], ["[]", []]]) {
        fs.writeFileSync(file, text);
        assert.deepEqual(readFindings(file), want, text);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // Without them, a near miss can't be told from a real one.
  it("keeps the findings in each case's result", function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-eval-"));
    try {
      const [casesFile, findingsFile] = ["cases.json", "findings.json"].map((f) => path.join(dir, f));
      const findings = [{ path: "src/core/x.ts", line: 40, summary: "near miss" }];
      fs.writeFileSync(casesFile, JSON.stringify([bugCase]));
      fs.writeFileSync(findingsFile, JSON.stringify(findings));
      const script = path.join(repoRoot, "scripts", "review-eval.cjs");
      const score = () => JSON.parse(execFileSync(process.execPath, [script, "score", casesFile, "a", findingsFile, "some-model"], { encoding: "utf8" }));
      assert.deepEqual(score(), { id: "a", ran: true, hit: false, falsePositives: 1, model: "some-model", findings });
      fs.rmSync(findingsFile);
      assert.equal(score().findings, null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports the cases that didn't run, and leaves them out of recall", function () {
    const ran = { id: "a", ran: true, hit: true, falsePositives: 0 };
    const skipped = { id: "b", ran: false, hit: null, falsePositives: 0 };
    const some = report([ran, skipped]);
    assert.match(some, /recall 1\/1 \(100%\)/);
    assert.match(some, /1 of 2 cases did not run/);
    assert.match(some, /\| b \| did not run \| - \|/);
    const none = report([skipped]);
    assert.match(none, /no bug case ran/i);
    assert.doesNotMatch(none, /recall/);
    assert.match(report([]), /no bug case ran/i);
    // A clean case alone can't give a recall score.
    const clean = report([skipped, { id: "c", ran: true, hit: null, falsePositives: 1 }]);
    assert.match(clean, /no bug case ran/i);
    assert.match(clean, /1 of 2 cases did not run/);
    assert.match(clean, /1 false positive/);
  });

  it("doesn't score a review that skipped its subagents, but keeps its findings", function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-eval-"));
    try {
      const [casesFile, findingsFile] = ["cases.json", "findings.json"].map((f) => path.join(dir, f));
      const findings = [{ path: "src/core/x.ts", line: 11 }];
      fs.writeFileSync(casesFile, JSON.stringify([bugCase]));
      fs.writeFileSync(findingsFile, JSON.stringify(findings));
      const script = path.join(repoRoot, "scripts", "review-eval.cjs");
      const score = (agents) => JSON.parse(execFileSync(process.execPath, [script, "score", casesFile, "a", findingsFile, "m", agents], { encoding: "utf8" }));
      assert.equal(score("success").hit, true);
      for (const outcome of ["skipped", "cancelled", ""]) {
        assert.deepEqual(score(outcome), { id: "a", ran: false, hit: null, falsePositives: 0, model: "m", findings }, outcome);
      }
      const r = score("failure");
      assert.deepEqual(r, { id: "a", ran: false, hit: null, falsePositives: 0, model: "m", findings, skippedAgents: true });
      assert.match(report([r]), /\| a \| skipped its subagents \| - \|/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("aggregates recall over bug cases and false positives over all", function () {
    const a = aggregate([
      { id: "a", ran: true, hit: true, falsePositives: 0 },
      { id: "b", ran: true, hit: false, falsePositives: 2 },
      { id: "c", ran: true, hit: null, falsePositives: 1 },
    ]);
    assert.deepEqual(a, { bugCases: 2, hits: 1, recall: 0.5, falsePositives: 3 });
  });

  it("validates the seed cases", function () {
    const cases = JSON.parse(fs.readFileSync(path.join(repoRoot, "test", "review-evals", "cases.json"), "utf8"));
    assert.ok(cases.length > 0);
    const ids = new Set();
    for (const c of cases) {
      assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
      ids.add(c.id);
      assert.match(c.base, /^[0-9a-f]{40}$/, c.id);
      assert.match(c.head, /^[0-9a-f]{40}$/, c.id);
      if (c.bug) {
        assert.ok(c.bug.path && c.bug.summary, c.id);
        assert.ok(c.bug.lines[0] <= c.bug.lines[1], c.id);
      }
    }
    assert.ok(cases.some((c) => c.bug === null), "needs clean cases to count false positives");
  });

  describe("nightly target", function () {
    it("rotates through the directories by day", function () {
      const day = (n) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000);
      assert.equal(nightlyTarget(day(0)), NIGHTLY_DIRS[0]);
      assert.equal(nightlyTarget(day(1)), NIGHTLY_DIRS[1]);
      assert.equal(nightlyTarget(day(NIGHTLY_DIRS.length)), NIGHTLY_DIRS[0]);
    });

    it("lists only directories that exist", function () {
      for (const d of NIGHTLY_DIRS) assert.ok(fs.statSync(path.join(repoRoot, d)).isDirectory(), d);
    });
  });

  describe("workflows", function () {
    it("runs the eval on demand and when the reviewer's rules change", function () {
      const on = wf("review-eval.yml").on;
      assert.ok(on.workflow_dispatch !== undefined);
      for (const p of ["REVIEW.md", ".github/workflows/claude-pr-review.yml", "test/review-evals/**"]) {
        assert.ok(on.pull_request.paths.includes(p), p);
      }
    });

    // Otherwise the score says nothing about the live reviews.
    it("picks every review's model from the paths it covers", function () {
      const models = (f) =>
        Object.values(wf(f).jobs)
          .flatMap((j) => j.steps)
          .filter((s) => String(s.uses ?? "").startsWith("anthropics/claude-code-action"))
          .map((s) => /--model (.+)/.exec(s.with.claude_args)[1]);
      const ctx = "${{ steps.ctx.outputs.model }}";
      assert.deepEqual(models("claude-pr-review.yml"), [ctx, ctx]);
      assert.deepEqual(models("nightly-review.yml"), ["${{ steps.target.outputs.model }}"]);
      assert.deepEqual(models("review-eval.yml"), ["${{ steps.case.outputs.model }}"]);
      assert.ok(!wf("review-eval.yml").on.workflow_dispatch.inputs.model.default, "the default is the live choice");
    });

    it("never lets the eval post to GitHub", function () {
      const text = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "review-eval.yml"), "utf8");
      assert.doesNotMatch(text, /mcp__github__|pull-requests: write|issues: write/);
    });

    // Every case's fix is in main's history, and cases.json names the bug.
    it("keeps the fixes and the answers away from the eval's reviewer", function () {
      const steps = wf("review-eval.yml").jobs.eval.steps;
      const at = (re) => steps.findIndex((s) => re.test(s.name ?? s.uses ?? ""));
      assert.equal(steps[at(/checkout@/)].with["fetch-depth"], undefined);
      const prep = steps[at(/^Check out the case$/)].run;
      assert.match(prep, /git fetch --depth=1 /);
      assert.doesNotMatch(prep, /cp .*cases\.json/);
      // The checkout's own commit stays in .git, and the action may fetch main, so
      // the reviewer gets the diff as a file and no shell to reach either.
      assert.match(prep, /git diff "\$base" "\$head" > "\$EVAL\/change\.diff"/);
      const { prompt, claude_args: args } = steps[at(/^Review$/)].with;
      assert.match(prompt, /eval\/change\.diff/);
      assert.doesNotMatch(/--allowedTools "([^"]*)"/.exec(args)[1], /Bash|Web/);
      const denied = /--disallowedTools "([^"]*)"/.exec(args)[1].split(",");
      for (const t of ["Bash", "WebFetch", "WebSearch"]) assert.ok(denied.includes(t), t);
      assert.ok(at(/^Score$/) > at(/^Review$/));
    });

    it("checks that the eval's reviewer launched its subagents before scoring it", function () {
      const steps = wf("review-eval.yml").jobs.eval.steps;
      const check = steps.findIndex((s) => s.id === "agents");
      const score = steps.findIndex((s) => s.name === "Score");
      assert.ok(check > steps.findIndex((s) => s.id === "claude") && score > check);
      assert.match(steps[check].run, /review-context\.cjs" agents "\$LOG" standard "\$EVAL\/findings\.json"/);
      assert.equal(steps[score].env.AGENTS, "${{ steps.agents.outcome }}");
      assert.match(steps[score].run, /"\$MODEL" "\$AGENTS"/);
    });

    it("files nightly findings as issues, and can't touch code", function () {
      const n = wf("nightly-review.yml");
      // The live review's context looks up a commit's `review` check by name.
      assert.ok(!n.jobs.review);
      assert.ok(n.on.schedule && n.on.workflow_dispatch !== undefined);
      assert.equal(n.permissions.issues, "write");
      assert.equal(n.permissions.contents, "read");
      const text = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "nightly-review.yml"), "utf8");
      assert.match(text, /Bash\(gh issue create:\*\)/);
      assert.doesNotMatch(text, /"[^"]*\b(Edit|Write)\b[^"]*"/);
    });
  });
});
