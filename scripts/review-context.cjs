#!/usr/bin/env node
// Context for the automated PR review (ADR 01291): which round this is, the
// commit the bot last reviewed, the findings it already posted, and how much
// effort the diff warrants. Runs before claude-code-action in
// .github/workflows/claude-pr-review.yml.
//
// CLI: node scripts/review-context.cjs <owner/repo> <pr> <findings-file>
// Writes round, last_sha, effort, model, findings_file, approve_allowed, and
// open_findings to $GITHUB_OUTPUT.
"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const BOT = "claude[bot]";

// The security pass posts as the same bot. Its body opens "No security
// findings" or "2 Security findings".
const isSecurityReview = (r) => /^\W*(no|\d+) security finding/i.test(r.body ?? "");

// A review counts as a round once submitted. PENDING is the action's own
// in-flight draft; DISMISSED was withdrawn.
const submittedBy = (reviews, bot) =>
  reviews.filter((r) => r.user?.login === bot && r.state !== "PENDING" && r.state !== "DISMISSED" && !isSecurityReview(r));

function reviewRound(reviews, bot) {
  const mine = submittedBy(reviews, bot);
  return { round: mine.length + 1, lastSha: mine.at(-1)?.commit_id ?? "" };
}

const PROSE = /\.(md|mdx)$/i;
const DEEP = [
  /^src\/core\//,
  /^src\/runtime\//,
  /^src\/common\/src\/schemas\/src_schemas\//,
  /^\.github\/workflows\//,
  /^bin\//,
];

// Empty means the file list couldn't be read: review at the default effort
// rather than skip.
function reviewEffort(files) {
  if (files.some((f) => DEEP.some((re) => re.test(f)))) return "deep";
  if (files.length > 0 && files.every((f) => PROSE.test(f))) return "light";
  return "standard";
}

// Inline findings, plus the last summary: before ADR 01290 the bot listed
// findings only in its review body.
function priorFindings(comments, bot, reviews = []) {
  const inline = comments
    .filter((c) => c.user?.login === bot && !c.in_reply_to_id)
    .map((c) => {
      const where = c.line ? `${c.path}:${c.line}` : c.path;
      return `- ${where} ${String(c.body).split("\n")[0].trim()}`;
    });
  const summary = submittedBy(reviews, bot).at(-1)?.body?.trim();
  if (summary) inline.push(`Last review summary:\n${summary}`);
  return inline.join("\n");
}

// The bot's unresolved Important and Security threads. GraphQL names the bot
// without the "[bot]" suffix.
function openFindings(threads, bot = BOT) {
  const login = bot.replace("[bot]", "");
  return threads
    .map((t) => ({ ...t, first: t.comments?.nodes?.[0] }))
    .filter((t) => !t.isResolved && t.first?.author?.login === login && /^\W*(Important|Security)\b/i.test(t.first.body))
    .map((t) => `- ${t.line ? `${t.path}:${t.line}` : t.path} ${t.first.body.split("\n")[0].trim()}`);
}

// ADR 01292: the bot may approve only a maintainer's PR. A bot author
// (Promptless, an app-opened agent PR) or an outside contributor needs a person.
// This asks for the author's permission, not `author_association`, which reads
// CONTRIBUTOR to a workflow token when the author's org membership is private.
const canApprove = (pr, permission) =>
  Boolean(pr?.user) && pr.user.type !== "Bot" && (permission === "admin" || permission === "write");

// ponytail: a stronger model for deep diffs only; revisit once the incident
// eval set (plan item 19) can score the difference.
const MODEL = { light: "claude-sonnet-4-6", standard: "claude-sonnet-4-6", deep: "claude-opus-5-5" };

function ghPaged(path) {
  const out = execFileSync("gh", ["api", "--paginate", "--slurp", path], { encoding: "utf8", maxBuffer: 1 << 28 });
  return JSON.parse(out).flat();
}

const THREADS = `query($owner:String!,$name:String!,$pr:Int!,$endCursor:String){repository(owner:$owner,name:$name){pullRequest(number:$pr){
  reviewThreads(first:100,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{isResolved path line comments(first:1){nodes{body author{login}}}}}}}}`;

function reviewThreads(repo, pr) {
  const [owner, name] = repo.split("/");
  const args = ["api", "graphql", "--paginate", "--slurp", "-f", `query=${THREADS}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `pr=${pr}`];
  return JSON.parse(execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28 }))
    .flatMap((page) => page.data.repository.pullRequest.reviewThreads.nodes);
}

function main() {
  const [repo, pr, findingsFile] = process.argv.slice(2);
  if (!repo || !pr || !findingsFile) {
    console.error("usage: review-context.cjs <owner/repo> <pr> <findings-file>");
    process.exit(2);
  }
  const base = `repos/${repo}/pulls/${pr}`;
  const reviews = ghPaged(`${base}/reviews`);
  const { round, lastSha } = reviewRound(reviews, BOT);
  let files = [];
  try {
    files = ghPaged(`${base}/files`).map((f) => f.filename);
  } catch (err) {
    console.error(`Couldn't list PR files, so reviewing at standard effort: ${err.message}`);
  }
  const effort = reviewEffort(files);
  // Fail closed: if the PR, the author's permission, or the open threads can't
  // be read, the bot doesn't approve.
  let approveAllowed = false;
  let open = [];
  try {
    open = openFindings(reviewThreads(repo, pr));
    const pull = ghPaged(base)[0];
    const { permission } = ghPaged(`repos/${repo}/collaborators/${pull.user.login}/permission`)[0];
    approveAllowed = canApprove(pull, permission);
  } catch (err) {
    console.error(`Couldn't read the PR's author or threads, so the bot won't approve: ${err.message}`);
  }
  const earlier = priorFindings(ghPaged(`${base}/comments`), BOT, reviews) || "(none)";
  fs.writeFileSync(findingsFile, `Still open (Important and Security threads):\n${open.join("\n") || "(none)"}\n\nAll earlier findings:\n${earlier}\n`);
  const out = { round, last_sha: lastSha, effort, model: MODEL[effort], findings_file: findingsFile, approve_allowed: approveAllowed, open_findings: open.length };
  const lines = Object.entries(out).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines);
  process.stdout.write(lines);
}

if (require.main === module) {
  main();
}

module.exports = { reviewRound, reviewEffort, priorFindings, openFindings, canApprove };
