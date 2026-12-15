import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

// ADR 01294: score the reviewer against past PRs that shipped a bug.
const require = createRequire(import.meta.url);
const { scoreCase, aggregate, nightlyTarget, NIGHTLY_DIRS } = require("../scripts/review-eval.cjs");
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
      assert.deepEqual(scoreCase(cleanCase, [{ path: "a", line: 1 }]), { id: "c", hit: null, falsePositives: 1 });
    });
  });

  it("aggregates recall over bug cases and false positives over all", function () {
    const a = aggregate([
      { id: "a", hit: true, falsePositives: 0 },
      { id: "b", hit: false, falsePositives: 2 },
      { id: "c", hit: null, falsePositives: 1 },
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

    it("never lets the eval post to GitHub", function () {
      const text = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "review-eval.yml"), "utf8");
      assert.doesNotMatch(text, /mcp__github__|pull-requests: write|issues: write/);
    });

    it("files nightly findings as issues, and can't touch code", function () {
      const n = wf("nightly-review.yml");
      assert.ok(n.on.schedule && n.on.workflow_dispatch !== undefined);
      assert.equal(n.permissions.issues, "write");
      assert.equal(n.permissions.contents, "read");
      const text = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "nightly-review.yml"), "utf8");
      assert.match(text, /Bash\(gh issue create:\*\)/);
      assert.doesNotMatch(text, /"[^"]*\b(Edit|Write)\b[^"]*"/);
    });
  });
});
