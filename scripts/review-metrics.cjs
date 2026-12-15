#!/usr/bin/env node
// Review metrics (ADR 01294): how much human review merged PRs took, how many
// bot rounds they needed, how long they waited, how often main was reverted,
// and what authors said happened to each bot finding.
//
// CLI: node scripts/review-metrics.cjs <owner/repo> [days=30] [json-out]
// Prints a Markdown report; writes the raw numbers to json-out if given.
"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const BOT = "claude[bot]";
const OUTCOMES = ["fixed", "wrong", "intentional", "didn't matter"];
const OUTCOME_RE = /^\s*outcome:\s*(fixed|wrong|intentional|didn'?t matter)\b/i;

// Nearest-rank percentile; null for an empty list.
function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}
const spread = (values) => ({ median: percentile(values, 50), p95: percentile(values, 95) });

// The security pass posts as the same bot, so its reviews aren't rounds. Nor
// are the reviews with no body that GitHub wraps around inline comments.
const submitted = (r) =>
  r.state !== "PENDING" && !/^\W*(no|\d+) security finding/i.test(r.body ?? "");

// The bot's summaries up to and including its first approval, or all of them.
// A dismissed review was an approval, unless it predates #1235: until that merge
// the bot could request changes, and GitHub doesn't keep the original state.
const ONLY_APPROVALS_SINCE = Date.parse("2026-12-15T06:57:31Z");
const approved = (r) =>
  r.state === "APPROVED" || (r.state === "DISMISSED" && Date.parse(r.submitted_at) >= ONLY_APPROVALS_SINCE);
function roundsToApproval(reviews) {
  const mine = reviews.filter((r) => r.user?.login === BOT && submitted(r) && r.body !== "");
  const first = mine.findIndex(approved);
  return first === -1 ? mine.length : first + 1;
}

const humanApprovals = (reviews) =>
  new Set(reviews.filter((r) => r.state === "APPROVED" && r.user?.type !== "Bot").map((r) => r.user.login)).size;

// Authors reply `outcome: fixed|wrong|intentional|didn't matter` on a bot
// thread before resolving it. The last tag in a thread wins.
function outcomeTally(comments) {
  const counts = Object.fromEntries([...OUTCOMES, "untagged"].map((k) => [k, 0]));
  const wrong = [];
  for (const finding of comments.filter((c) => c.user?.login === BOT && !c.in_reply_to_id)) {
    let tag = null;
    for (const reply of comments.filter((c) => c.in_reply_to_id === finding.id)) {
      const m = OUTCOME_RE.exec(reply.body ?? "");
      if (m) tag = m[1].toLowerCase().replace("didnt", "didn't");
    }
    counts[tag ?? "untagged"]++;
    if (tag === "wrong") wrong.push(String(finding.body).split("\n")[0].trim());
  }
  return { counts, wrong };
}

function summarize(prs, mainSubjects) {
  const outcomes = { counts: Object.fromEntries([...OUTCOMES, "untagged"].map((k) => [k, 0])), wrong: [] };
  for (const pr of prs) {
    const t = outcomeTally(pr.comments);
    for (const k of Object.keys(t.counts)) outcomes.counts[k] += t.counts[k];
    outcomes.wrong.push(...t.wrong.map((w) => `#${pr.number}: ${w}`));
  }
  return {
    prs: prs.length,
    humanApprovals: spread(prs.map((p) => humanApprovals(p.reviews))),
    botRounds: spread(prs.map((p) => roundsToApproval(p.reviews))),
    hoursToMerge: spread(prs.map((p) => Math.round((Date.parse(p.merged_at) - Date.parse(p.created_at)) / 36e5))),
    reverts: mainSubjects.filter((s) => /^revert\b/i.test(s)).length,
    outcomes,
  };
}

function markdown(s, days) {
  const row = (name, v) => `| ${name} | ${v.median ?? "-"} | ${v.p95 ?? "-"} |`;
  return [
    `## Review metrics: last ${days} days, ${s.prs} PRs merged into main`,
    "",
    "| Metric | Median | p95 |",
    "|---|---|---|",
    row("Human approvals per PR", s.humanApprovals),
    row("Bot review rounds", s.botRounds),
    row("Hours from open to merge", s.hoursToMerge),
    "",
    `Reverts on main: **${s.reverts}**`,
    "",
    "Finding outcomes: " + Object.entries(s.outcomes.counts).map(([k, v]) => `${k} ${v}`).join(", "),
    ...(s.outcomes.wrong.length ? ["", "Findings marked wrong (candidates for REVIEW.md):", ...s.outcomes.wrong.map((w) => `- ${w}`)] : []),
    "",
  ].join("\n");
}

const gh = (p) => JSON.parse(execFileSync("gh", ["api", "--paginate", "--slurp", p], { encoding: "utf8", maxBuffer: 1 << 28 })).flat();

function main() {
  const [repo, daysArg, jsonOut] = process.argv.slice(2);
  if (!repo) {
    console.error("usage: review-metrics.cjs <owner/repo> [days=30] [json-out]");
    process.exit(2);
  }
  const days = Number(daysArg) || 30;
  const since = new Date(Date.now() - days * 864e5).toISOString().replace(/\.\d+Z$/, "Z");
  // The search API pages as objects with `items`.
  const found = gh(`search/issues?q=${encodeURIComponent(`repo:${repo} is:pr is:merged base:main merged:>=${since}`)}&per_page=100`)
    .flatMap((page) => page.items ?? []);
  const prs = found.map((it) => {
    const base = `repos/${repo}/pulls/${it.number}`;
    const pr = gh(base)[0];
    return { number: it.number, created_at: pr.created_at, merged_at: pr.merged_at, reviews: gh(`${base}/reviews?per_page=100`), comments: gh(`${base}/comments?per_page=100`) };
  });
  const subjects = gh(`repos/${repo}/commits?sha=main&since=${since}&per_page=100`).map((c) => c.commit.message.split("\n")[0]);
  const s = summarize(prs, subjects);
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(s, null, 2) + "\n");
  process.stdout.write(markdown(s, days));
}

if (require.main === module) {
  main();
}

module.exports = { percentile, roundsToApproval, outcomeTally, summarize };
