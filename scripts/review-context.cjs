#!/usr/bin/env node
// Context for the automated PR review (ADR 01291): which round this is, the
// commit the bot last reviewed, the findings it already posted, and how much
// effort the diff warrants. Runs before claude-code-action in
// .github/workflows/claude-pr-review.yml.
//
// CLI: node scripts/review-context.cjs <owner/repo> <pr> <findings-file>
// Writes started, round, last_sha, effort, model, findings_file, approve_allowed,
// security_pass, and open_findings to $GITHUB_OUTPUT.
//
// CLI: node scripts/review-context.cjs posted <owner/repo> <pr> <head> <since> <review|security>
// Runs after the action. Exits 1 if the bot submitted no such review on <head>
// since <since>.
//
// CLI: node scripts/review-context.cjs agents <execution-file> <effort> [findings.json]
// Runs after the action. Exits 1 if the reviewer launched fewer subagents than
// its effort needs.
//
// CLI: node scripts/review-context.cjs model
// Prints the model every review uses.
"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const BOT = "claude[bot]";

// The security pass posts as the same bot. Its body opens "No security
// findings" or "2 Security findings".
const isSecurityReview = (r) => /^\W*(no|\d+) security finding/i.test(r.body ?? "");

// A review counts as a round once submitted. PENDING is a draft. DISMISSED is
// an approval that a later push or the workflow cleared, and it still covered
// its commit. GitHub wraps each inline comment in a review with no body, and
// only the summary has one.
const submittedBy = (reviews, bot) =>
  reviews.filter((r) => r.user?.login === bot && r.state !== "PENDING" && r.body && !isSecurityReview(r));

// `passed` says whether a commit's review job passed. A rejected review doesn't
// cover its commit, so the next one starts from the last commit that passed.
function reviewRound(reviews, bot, passed = () => true) {
  const mine = submittedBy(reviews, bot);
  return { round: mine.length + 1, lastSha: mine.findLast((r) => passed(r.commit_id))?.commit_id ?? "" };
}

const PROSE = /\.(md|mdx)$/i;
// The sensitive paths, which get deep reviews. Every path in
// CODEOWNERS has to match, plus code where bugs reach every run.
const DEEP = [
  /^src\/(core|runtime|recorder)\//, // runs specs, installs software, records user input
  /^src\/common\/src\//, // schemas, validation, and test detection
  /^src\/utils\.ts$/, // config merging and the results output
  /^src\/debug\/redact\.ts$/, // keeps secrets out of debug reports
  /^bin\//,
  /^\.github\/(workflows\/|actions\/|CODEOWNERS$)/,
  /^\.releaserc\.json$/,
  /^scripts\/(all-checks|review-context)\.cjs$/, // the merge gate
  /^scripts\/(postinstall|publish-[\w-]+|verify-major-release)\.js$/,
];

// Empty means the file list couldn't be read: review at the default effort
// rather than skip.
function reviewEffort(files) {
  if (files.some((f) => DEEP.some((re) => re.test(f)))) return "deep";
  if (files.length > 0 && files.every((f) => PROSE.test(f))) return "light";
  return "standard";
}

// Every review uses the stronger model: Sonnet 5.5 found half as many of the eval's
// bugs, and the bot's approval can merge a PR (ADR 01291).
const REVIEW_MODEL = "claude-opus-5-5";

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

// The context file the reviewer reads. A null `open` means the threads couldn't
// be read, which isn't the same as none.
const contextFile = (open, earlier) =>
  `Still open (Important and Security threads):\n${open ? open.join("\n") || "(none)" : "(unknown: the threads couldn't be read)"}\n\n` +
  `All earlier findings:\n${earlier || "(none)"}\n`;

// Did this run submit its review? A refused tool call doesn't fail the action,
// so without this check a run that posts nothing looks clean (ADR 01291).
const wasPosted = (reviews, { head, since, kind }) =>
  reviews.some(
    (r) =>
      r.user?.login === BOT &&
      r.state !== "PENDING" &&
      Boolean(r.body) &&
      r.commit_id === head &&
      Date.parse(r.submitted_at) >= Date.parse(since) &&
      isSecurityReview(r) === (kind === "security")
  );

// How many more subagents the review had to launch (ADR 01294). `messages` is the
// action's execution file. The verifiers are needed only once there's a finding
// to verify. An unknown effort counts as standard.
// ponytail: counts launches, not roles, so a relaunched finder can pass for a
// verifier. Match on agent names if that happens.
const AGENTS = { light: [0, 0], standard: [3, 1], deep: [4, 3] };
function missingAgents(messages, effort, findings = 0) {
  const blocks = messages
    .filter((m) => !m.parent_tool_use_id && Array.isArray(m.message?.content))
    .flatMap((m) => m.message.content);
  const calls = blocks.filter((c) => c.type === "tool_use");
  // A refused or failed call has an error result, and never ran a subagent.
  const returned = new Set(blocks.filter((c) => c.type === "tool_result" && !c.is_error).map((c) => c.tool_use_id));
  const launched = calls.filter((c) => (c.name === "Task" || c.name === "Agent") && returned.has(c.id)).length;
  const found = findings + calls.filter((c) => c.name === "mcp__github_inline_comment__create_inline_comment").length;
  const [finders, verifiers] = AGENTS[effort] ?? AGENTS.standard;
  return Math.max(0, finders + (found ? verifiers : 0) - launched);
}

// ADR 01327: a Promptless PR the bot may approve. Promptless's own app opened
// it, from a branch of this repository into the default branch, and every file is
// a published docs page or CONTRIBUTIONS.md. An allowlist, so a new kind of file needs a person. It
// leaves out Markdown that steers agents (AGENTS.md, CLAUDE.md, the maintenance
// guides) and specs that tests run. `files` is the files API's list, and has to
// be complete.
const DOCS_PAGE = /^(CONTRIBUTIONS\.md|docs\/fern\/pages\/(?!(.*\/)?\.).+\.mdx?)$/;
// In any case: Windows and macOS open `claude.md` as `CLAUDE.md`.
const AGENT_FILE = /(^|\/)(agents|claude)\./i;
const isPromptlessDocs = (pr, files) =>
  pr?.user?.login === "promptless[bot]" &&
  pr.user.type === "Bot" &&
  Boolean(pr.head?.repo) &&
  pr.head.repo.full_name === pr.base?.repo?.full_name &&
  pr.base.ref === pr.base.repo.default_branch &&
  Array.isArray(files) &&
  files.length > 0 &&
  files.length === pr.changed_files &&
  files.every((f) => [f.filename, f.previous_filename].every((name) => name === undefined || (DOCS_PAGE.test(name) && !AGENT_FILE.test(name))));

// ADR 01292: the bot may approve only a maintainer's PR, or a Promptless docs PR
// (ADR 01327). Any other bot author or an outside contributor needs a person.
// This asks for the author's permission, not `author_association`, which reads
// CONTRIBUTOR to a workflow token when the author's org membership is private.
// The security pass also has to have succeeded.
const canApprove = (pr, permission, security = "success", files = []) =>
  Boolean(pr?.user) &&
  security === "success" &&
  (pr.user.type === "Bot" ? isPromptlessDocs(pr, files) : permission === "admin" || permission === "write");

// The security pass skips a PR that changes only Markdown, unless it's from
// Promptless: this bot's approval could merge that one with no person involved
// (ADR 01327). Every Promptless PR, since a stacked one can be retargeted to the
// default branch before the review reads it.
const needsSecurityPass = (effort, pr) => effort !== "light" || !pr || pr.user?.login === "promptless[bot]";

// The approval has to be for the commit under review, not a newer push. A bot's
// PR also has to target the same branch still, since its file list depends on
// it. A maintainer's doesn't: a stacked PR retargets when the one below merges,
// and a re-run replays the old base. A missing value counts as a mismatch.
const sameDiff = (pr, { head, baseRef }) =>
  Boolean(head && baseRef) && pr.head?.sha === head && (pr.user?.type !== "Bot" || pr.base?.ref === baseRef);

function ghPaged(path) {
  const out = execFileSync("gh", ["api", "--paginate", "--slurp", path], { encoding: "utf8", maxBuffer: 1 << 28 });
  return JSON.parse(out).flat();
}

// If the lookup fails, the commit counts as not reviewed: a wider diff is safe.
function reviewPassed(repo, sha) {
  try {
    return ghPaged(`repos/${repo}/commits/${sha}/check-runs?check_name=review`)
      .flatMap((page) => page.check_runs)
      .some((r) => r.conclusion === "success");
  } catch (err) {
    console.error(`Couldn't read the review job on ${sha}, so counting it as not reviewed: ${err.message}`);
    return false;
  }
}

const THREADS = `query($owner:String!,$name:String!,$pr:Int!,$endCursor:String){repository(owner:$owner,name:$name){pullRequest(number:$pr){
  reviewThreads(first:100,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{isResolved path line comments(first:1){nodes{body author{login}}}}}}}}`;

function reviewThreads(repo, pr) {
  const [owner, name] = repo.split("/");
  const args = ["api", "graphql", "--paginate", "--slurp", "-f", `query=${THREADS}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `pr=${pr}`];
  return JSON.parse(execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28 }))
    .flatMap((page) => page.data.repository.pullRequest.reviewThreads.nodes);
}

function checkPosted([repo, pr, head, since, kind]) {
  if (!kind) {
    console.error("usage: review-context.cjs posted <owner/repo> <pr> <head> <since> <review|security>");
    process.exit(2);
  }
  if (wasPosted(ghPaged(`repos/${repo}/pulls/${pr}/reviews`), { head, since, kind })) return;
  console.error(`::error::Claude ran but posted no ${kind === "security" ? "security review" : "review"} on ${head}. Look for refused tool calls in its comment or log.`);
  process.exit(1);
}

function checkAgents([log, effort, findingsFile]) {
  const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  // No findings file means the eval's review didn't finish, which its score reports.
  const findings = findingsFile && fs.existsSync(findingsFile) ? read(findingsFile).length : 0;
  const missing = missingAgents(read(log), effort, findings);
  if (!missing) return;
  console.error(`::error::The review skipped its method: ${missing} too few subagents ran for ${effort} effort. Re-run it.`);
  process.exit(1);
}

function main() {
  if (process.argv[2] === "agents") return checkAgents(process.argv.slice(3));
  if (process.argv[2] === "posted") return checkPosted(process.argv.slice(3));
  if (process.argv[2] === "model") return console.log(REVIEW_MODEL);
  const started = new Date().toISOString();
  const [repo, pr, findingsFile] = process.argv.slice(2);
  if (!repo || !pr || !findingsFile) {
    console.error("usage: review-context.cjs <owner/repo> <pr> <findings-file>");
    process.exit(2);
  }
  const base = `repos/${repo}/pulls/${pr}`;
  const reviews = ghPaged(`${base}/reviews`);
  const { round, lastSha } = reviewRound(reviews, BOT, (sha) => reviewPassed(repo, sha));
  let files = [];
  try {
    files = ghPaged(`${base}/files?per_page=100`);
  } catch (err) {
    console.error(`Couldn't list PR files, so reviewing at standard effort: ${err.message}`);
  }
  const effort = reviewEffort(files.map((f) => f.filename));
  // Fail closed: if the PR, the author's permission, or the open threads can't
  // be read, the bot doesn't approve.
  let approveAllowed = false;
  let open = null;
  let pull;
  try {
    // Read after the files, so a push between the two shows as a new head.
    pull = ghPaged(base)[0];
    open = openFindings(reviewThreads(repo, pr));
    // An app isn't a collaborator, so there's no permission to read for one.
    const permission =
      pull.user.type === "Bot" ? undefined : ghPaged(`repos/${repo}/collaborators/${pull.user.login}/permission`)[0].permission;
    const event = { head: process.env.HEAD_SHA, baseRef: process.env.BASE_REF };
    approveAllowed = sameDiff(pull, event) && canApprove(pull, permission, process.env.SECURITY_RESULT, files);
  } catch (err) {
    console.error(`Couldn't read the PR's author or threads, so the bot won't approve: ${err.message}`);
  }
  const earlier = priorFindings(ghPaged(`${base}/comments`), BOT, reviews);
  fs.writeFileSync(findingsFile, contextFile(open, earlier));
  const out = { started, round, last_sha: lastSha, effort, model: REVIEW_MODEL, findings_file: findingsFile, approve_allowed: approveAllowed, security_pass: needsSecurityPass(effort, pull), open_findings: open ? open.length : "unknown" };
  const lines = Object.entries(out).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines);
  process.stdout.write(lines);
}

if (require.main === module) {
  main();
}

module.exports = { reviewRound, reviewEffort, REVIEW_MODEL, priorFindings, openFindings, contextFile, wasPosted, missingAgents, canApprove, isPromptlessDocs, needsSecurityPass, sameDiff };
