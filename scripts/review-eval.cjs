#!/usr/bin/env node
// Reviewer evals and the nightly review's target (ADR 01294).
//
// CLI:
//   node scripts/review-eval.cjs score <cases.json> <case-id> <findings.json> <model> [agents-outcome]
//     Prints one case's result, with its model and findings, as JSON. findings.json is [{path, line}, ...].
//     An agents-outcome other than "success" means the subagent check didn't pass, so it isn't scored.
//   node scripts/review-eval.cjs aggregate <result.json>...
//     Prints a Markdown summary of the results.
//   node scripts/review-eval.cjs nightly-target
//     Prints tonight's directory for the nightly review.
"use strict";

const fs = require("node:fs");

// A finding this close to the bug's range counts: reviewers anchor on a nearby
// line of the same hunk.
const SLACK = 3;

// `findings` is null when the review never ran, which isn't a miss.
function scoreCase(c, findings) {
  if (findings === null) return { id: c.id, ran: false, hit: null, falsePositives: 0 };
  if (!c.bug) return { id: c.id, ran: true, hit: null, falsePositives: findings.length };
  const [start, end] = c.bug.lines;
  const near = (f) => f.path === c.bug.path && f.line >= start - SLACK && f.line <= end + SLACK;
  return { id: c.id, ran: true, hit: findings.some(near), falsePositives: findings.filter((f) => !near(f)).length };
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

function report(results) {
  const missing = results.filter((r) => !r.ran).length;
  const a = aggregate(results);
  const found = (r) => (r.skippedAgents ? "skipped its subagents" : !r.ran ? "did not run" : r.hit === null ? "clean case" : r.hit ? "yes" : "no");
  return [
    a.bugCases
      ? `## Reviewer eval: recall ${a.hits}/${a.bugCases} (${Math.round(a.recall * 100)}%), ${a.falsePositives} false positives`
      : `## Reviewer eval: no bug case ran, so there is no score. ${a.falsePositives} false positives`,
    "",
    ...(missing ? [`**${missing} of ${results.length} cases did not run or skipped their subagents, and aren't scored.**`, ""] : []),
    "| Case | Bug found | False positives | Model |",
    "|---|---|---|---|",
    ...results.map((r) => `| ${r.id} | ${found(r)} | ${r.ran ? r.falsePositives : "-"} | ${r.model ?? "-"} |`),
    "",
  ].join("\n");
}

// The reviewer writes [] when it finds nothing, so a missing or unreadable file
// means it didn't finish. The action also skips itself on a PR that edits the
// workflow it runs in.
function readFindings(file) {
  try {
    const findings = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(findings) ? findings : null;
  } catch {
    return null;
  }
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
    const [casesFile, id, findingsFile, model, agents = "success"] = args;
    const c = readJson(casesFile).find((x) => x.id === id);
    if (!c) throw new Error(`no case ${id}`);
    const findings = readFindings(findingsFile);
    const skippedAgents = agents === "failure";
    const result = { ...scoreCase(c, agents !== "success" ? null : findings), model, findings, ...(skippedAgents && { skippedAgents }) };
    process.stdout.write(JSON.stringify(result) + "\n");
  } else if (cmd === "aggregate") {
    process.stdout.write(report(args.map(readJson)));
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

module.exports = { scoreCase, aggregate, readFindings, report, nightlyTarget, NIGHTLY_DIRS };
