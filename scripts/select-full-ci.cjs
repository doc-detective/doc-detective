#!/usr/bin/env node
// Decides whether a run gets the full CI, meaning the feature-fixture fan-out
// (ADR 01323). A pull request gets it once it's approved or labeled ci:full;
// every other event always does.
//
// Fails safe like the other selectors: a review decision it can't read or
// doesn't know means RUN. Only REVIEW_REQUIRED and CHANGES_REQUESTED hold back.
//
// scripts/all-checks.cjs keeps its own copy of fullRun, because it's code-owned
// and this file isn't. test/select-full-ci.test.js keeps the two in agreement.
//
// CLI: EVENT=<event_name> LABELS=a,b REVIEW_DECISION=<reviewDecision> node scripts/select-full-ci.cjs
// Prints startsFixtures: `true` or `false`.
"use strict";

const FULL_LABEL = "ci:full";
const HOLD = new Set(["REVIEW_REQUIRED", "CHANGES_REQUESTED"]);

function fullRun({ event, labels, reviewDecision }) {
  if (event !== "pull_request" && event !== "pull_request_review") return true;
  if ((labels || []).some((l) => String(l).trim() === FULL_LABEL)) return true;
  return !HOLD.has(String(reviewDecision ?? "").trim());
}

// Whether THIS run starts the fixtures. A review on a ci:full PR doesn't: the
// label or push run already covers that head, and a second fan-out is waste.
function startsFixtures(args) {
  if (args.event === "pull_request_review" && (args.labels || []).some((l) => String(l).trim() === FULL_LABEL))
    return false;
  return fullRun(args);
}

if (require.main === module) {
  const full = startsFixtures({
    event: process.env.EVENT,
    labels: String(process.env.LABELS || "").split(","),
    reviewDecision: process.env.REVIEW_DECISION,
  });
  process.stdout.write(`${full}\n`);
}

module.exports = { fullRun, startsFixtures, FULL_LABEL };
