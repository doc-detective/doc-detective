#!/usr/bin/env node
// Reviewer evals and the nightly review's target (ADR 01294).
//
// CLI:
//   node scripts/review-eval.cjs score <cases.json> <case-id> <findings.json>
//     Prints one case's result as JSON. findings.json is [{path, line}, ...].
//   node scripts/review-eval.cjs aggregate <result.json>...
//     Prints a Markdown summary of the results.
//   node scripts/review-eval.cjs nightly-target
//     Prints tonight's directory for the nightly review.
"use strict";

const fs = require("node:fs");

// A finding this close to the bug's range counts: reviewers anchor on a nearby
// line of the same hunk.
const SLACK = 3;

function scoreCase(c, findings) {
  if (!c.bug) return { id: c.id, hit: null, falsePositives: findings.length };
  const [start, end] = c.bug.lines;
  const near = (f) => f.path === c.bug.path && f.line >= start - SLACK && f.line <= end + SLACK;
  return { id: c.id, hit: findings.some(near), falsePositives: findings.filter((f) => !near(f)).length };
}

function aggregate(results) {
  const bugs = results.filter((r) => r.hit !== null);
  const hits = bugs.filter((r) => r.hit).length;
  return {
    bugCases: bugs.length,
    hits,
    recall: bugs.length ? hits / bugs.length : 0,
    falsePositives: results.reduce((n, r) => n + r.falsePositives, 0),
  };
}

// One directory a night. The review covers the files directly in it; its
// subdirectories get nights of their own.
const NIGHTLY_DIRS = [
  "src/core",
  "src/core/tests",
  "src/core/annotations",
  "src/core/integrations",
  "src/runtime",
  "src/common/src",
  "src/recorder",
  "src/reporters",
  "src/lsp",
  "src/agents",
  "src/audit",
  "src/container",
  "src/debug",
  "src/hints",
  "src/merge",
  "src/validate",
  "scripts",
];
const EPOCH = Date.UTC(2026, 0, 1);
function nightlyTarget(date = new Date()) {
  const day = Math.floor((date.getTime() - EPOCH) / 864e5);
  const n = NIGHTLY_DIRS.length;
  return NIGHTLY_DIRS[((day % n) + n) % n];
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));

function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "score") {
    const [casesFile, id, findingsFile] = args;
    const c = readJson(casesFile).find((x) => x.id === id);
    if (!c) throw new Error(`no case ${id}`);
    // A run that wrote nothing found nothing.
    const findings = fs.existsSync(findingsFile) ? readJson(findingsFile) : [];
    process.stdout.write(JSON.stringify(scoreCase(c, Array.isArray(findings) ? findings : [])) + "\n");
  } else if (cmd === "aggregate") {
    const results = args.map(readJson);
    const a = aggregate(results);
    const lines = [
      `## Reviewer eval: recall ${a.hits}/${a.bugCases} (${Math.round(a.recall * 100)}%), ${a.falsePositives} false positives`,
      "",
      "| Case | Bug found | False positives |",
      "|---|---|---|",
      ...results.map((r) => `| ${r.id} | ${r.hit === null ? "clean case" : r.hit ? "yes" : "no"} | ${r.falsePositives} |`),
      "",
    ];
    process.stdout.write(lines.join("\n"));
  } else if (cmd === "nightly-target") {
    process.stdout.write(nightlyTarget() + "\n");
  } else {
    console.error("usage: review-eval.cjs score|aggregate|nightly-target ...");
    process.exit(2);
  }
}

if (require.main === module) {
  main();
}

module.exports = { scoreCase, aggregate, nightlyTarget, NIGHTLY_DIRS };
