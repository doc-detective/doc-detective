import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const {
  reviewRound,
  reviewEffort,
  priorFindings,
  canApprove,
  isPromptlessDocs,
  needsSecurityPass,
  sameDiff,
  openFindings,
  contextFile,
  wasPosted,
  missingAgents,
  REVIEW_MODEL,
} = require("../scripts/review-context.cjs");

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BOT = "claude[bot]";
const review = (login, commit_id, state = "COMMENTED") => ({
  user: { login },
  commit_id,
  state,
  body: "1 Nit",
});

describe("review-context", function () {
  describe("reviewRound", function () {
    it("is round 1 with no base commit when the bot hasn't reviewed", function () {
      assert.deepEqual(reviewRound([review("hawkeyexl", "a1")], BOT), {
        round: 1,
        lastSha: "",
      });
    });

    it("counts only the bot's reviews and returns the last one's commit", function () {
      const reviews = [
        review(BOT, "a1"),
        review("coderabbitai[bot]", "a2"),
        review(BOT, "b2"),
        review("hawkeyexl", "c3", "APPROVED"),
      ];
      assert.deepEqual(reviewRound(reviews, BOT), { round: 3, lastSha: "b2" });
    });

    it("starts from the last commit whose review passed, so a rejected review gets redone", function () {
      const reviews = [review(BOT, "aaa"), review(BOT, "bbb"), review(BOT, "ccc")];
      assert.deepEqual(reviewRound(reviews, BOT, (sha) => sha === "aaa"), { round: 4, lastSha: "aaa" });
      assert.deepEqual(reviewRound(reviews, BOT, () => false), { round: 4, lastSha: "" });
    });

    it("skips pending reviews, and counts an approval a later push dismissed", function () {
      const reviews = [review(BOT, "a1"), review(BOT, "b2", "PENDING"), review(BOT, "c3", "DISMISSED")];
      assert.deepEqual(reviewRound(reviews, BOT), { round: 3, lastSha: "c3" });
    });
  });

  describe("reviewEffort", function () {
    it("is light when every file is prose", function () {
      assert.equal(reviewEffort(["docs/fern/pages/a.mdx", "README.md", "adrs/01000-x.md"]), "light");
    });

    it("is deep when any file is high-blast-radius", function () {
      for (const f of [
        "src/core/tests.ts",
        "src/runtime/install.ts",
        "src/common/src/schemas/src_schemas/config_v3.schema.json",
        ".github/workflows/release.yml",
        "bin/doc-detective.js",
        "src/common/src/detectTests.ts",
        "src/recorder/capture.ts",
        "src/utils.ts",
        "scripts/postinstall.js",
      ]) {
        assert.equal(reviewEffort(["docs/a.md", f]), "deep", f);
      }
    });

    it("is standard otherwise", function () {
      assert.equal(reviewEffort(["src/hints/hints.ts", "test/x.test.js"]), "standard");
    });

    it("is deep for every path that needs a code owner", function () {
      const owned = fs.readFileSync(path.join(repoRoot, ".github", "CODEOWNERS"), "utf8").match(/^\/\S+/gm);
      assert.ok(owned.length > 5);
      for (const p of owned) {
        const file = p.slice(1).replace(/\*/g, "x").replace(/\/$/, "/x");
        assert.equal(reviewEffort([file]), "deep", file);
      }
    });

    it("uses Opus for every review, whatever the paths", function () {
      const script = path.join(repoRoot, "scripts", "review-context.cjs");
      assert.equal(execFileSync(process.execPath, [script, "model"], { encoding: "utf8" }).trim(), "claude-opus-5-5");
      assert.equal(REVIEW_MODEL, "claude-opus-5-5");
    });

    it("is standard for an empty list, so a lookup failure never skips review", function () {
      assert.equal(reviewEffort([]), "standard");
    });
  });

  describe("priorFindings", function () {
    const comment = (login, path, line, body, in_reply_to_id) => ({
      user: { login },
      path,
      line,
      body,
      in_reply_to_id,
    });

    it("lists the bot's top-level findings by location and first line", function () {
      const out = priorFindings(
        [
          comment(BOT, "src/a.ts", 10, "**Important** swallowed error\n\nmore detail"),
          comment("hawkeyexl", "src/a.ts", 10, "Fixed in abc", 1),
          comment(BOT, "src/b.ts", null, "**Nit** naming"),
          comment(BOT, "src/a.ts", 12, "reply from bot", 5),
        ],
        BOT
      );
      assert.equal(out, "- src/a.ts:10 **Important** swallowed error\n- src/b.ts **Nit** naming");
    });

    it("is empty when there are none", function () {
      assert.equal(priorFindings([], BOT), "");
    });

    it("appends the bot's last submitted review summary, where older reviews listed findings", function () {
      const reviews = [
        { ...review(BOT, "a1"), body: "old summary" },
        { ...review(BOT, "b2"), body: "1 Important: src/a.ts:10 swallowed error" },
        { ...review(BOT, "c3", "PENDING"), body: "draft" },
      ];
      assert.equal(
        priorFindings([], BOT, reviews),
        "Last review summary:\n1 Important: src/a.ts:10 swallowed error"
      );
    });
  });

  describe("canApprove", function () {
    // author_association isn't used: with a workflow token it reads CONTRIBUTOR
    // for an org member whose membership is private, as on PR #1240.
    const pr = (type = "User") => ({ user: { type } });

    it("lets the bot approve a PR from someone who can push", function () {
      for (const p of ["admin", "write"]) assert.equal(canApprove(pr(), p), true, p);
    });

    it("never lets it approve another bot's PR", function () {
      assert.equal(canApprove(pr("Bot"), "admin"), false);
      const page = [{ filename: "docs/fern/pages/docs/a.mdx" }];
      assert.equal(canApprove(promptless({ login: "dependabot[bot]" }), undefined, "success", page), false);
    });

    // ADR 01327: Promptless, on published docs pages only.
    const promptless = ({ login = "promptless[bot]", type = "Bot", head = "o/r", base = "main", changed = 1 } = {}) => ({
      user: { login, type },
      head: { sha: "abc", repo: { full_name: head } },
      base: { ref: base, repo: { full_name: "o/r", default_branch: "main" } },
      changed_files: changed,
    });
    const files = (...names) => names.map((filename) => ({ filename }));

    it("lets it approve a Promptless PR that touches only published docs", function () {
      const f = files("docs/fern/pages/docs/a.mdx", "docs/fern/pages/b.md", "CONTRIBUTIONS.md");
      assert.equal(canApprove(promptless({ changed: 3 }), undefined, "success", f), true);
      assert.equal(canApprove(promptless({ changed: 3 }), undefined, "failure", f), false);
    });

    it("doesn't, when any file could steer an agent, a check, a build, or a test", function () {
      for (const name of [
        "CLAUDE.md", "REVIEW.md", "AGENTS.md", "docs/AGENTS.md", "docs/fern/pages/AGENTS.md", "docs/fern/pages/docs/CLAUDE.md",
        "docs/maintenance/release-operations.md", "docs/content-strategy/personas.md", "adrs/01327-x.md",
        "docs/fern/docs.yml", "docs/fern/pages/docs/widget.js", "docs/fern/pages/docs/sample.spec.json",
        "docs/.scripts/buildCliReference.js", "docs/docs-as-tests/examples/a/inline.md",
        ".github/workflows/a.md", ".claude/skills/a/SKILL.md", "src/a.ts", "README.md",
        "docs/fern/pages/../../../CLAUDE.md",
        // Windows and macOS open these as CLAUDE.md and AGENTS.md.
        "docs/fern/pages/claude.md", "docs/fern/pages/docs/Agents.md", "docs/fern/pages/claude.local.md",
        "docs/fern/pages/.claude/a.md", "docs/fern/pages/docs/.hidden.md",
      ]) {
        const f = files("docs/fern/pages/docs/a.mdx", name);
        assert.equal(canApprove(promptless({ changed: 2 }), undefined, "success", f), false, name);
      }
      // A rename out of another path counts as touching it.
      const moved = [{ filename: "docs/fern/pages/docs/a.mdx", previous_filename: "docs/AGENTS.md" }];
      assert.equal(isPromptlessDocs(promptless(), moved), false);
    });

    it("doesn't, when the author, the branch, or the file list isn't what it should be", function () {
      const f = files("docs/fern/pages/docs/a.mdx");
      assert.equal(isPromptlessDocs(promptless(), f), true);
      assert.equal(isPromptlessDocs(promptless({ type: "User" }), f), false);
      assert.equal(isPromptlessDocs(promptless({ login: "promptless" }), f), false);
      assert.equal(isPromptlessDocs(promptless({ head: "someone/r" }), f), false);
      assert.equal(isPromptlessDocs({ ...promptless(), head: { repo: null } }, f), false);
      assert.equal(isPromptlessDocs(promptless({ changed: 2 }), f), false, "a partial list");
      assert.equal(isPromptlessDocs(promptless({ base: "promptless/other" }), f), false, "a stacked PR");
      for (const none of [[], undefined, null]) assert.equal(isPromptlessDocs(promptless({ changed: 0 }), none), false);
    });

    it("runs the security pass on them, though it skips other Markdown-only PRs", function () {
      const f = files("docs/fern/pages/docs/a.mdx");
      assert.equal(needsSecurityPass("light", promptless(), f), true);
      assert.equal(needsSecurityPass("light", pr(), f), false);
      // Every Promptless PR: a stacked one could be retargeted to main before
      // the review reads it.
      assert.equal(needsSecurityPass("light", promptless({ base: "promptless/other" }), f), true);
      assert.equal(needsSecurityPass("light", promptless(), files("docs/maintenance/a.md")), true);
      // Can't tell whose PR it is: run it.
      assert.equal(needsSecurityPass("light", undefined, f), true);
      for (const effort of ["standard", "deep"]) assert.equal(needsSecurityPass(effort, pr(), f), true);
    });

    it("holds the approval when the PR moved or was retargeted since the event", function () {
      const live = promptless();
      assert.equal(sameDiff(live, { head: "abc", baseRef: "main" }), true);
      assert.equal(sameDiff(live, { head: "def", baseRef: "main" }), false);
      assert.equal(sameDiff(live, { head: "abc", baseRef: "promptless/other" }), false);
      // A maintainer's stacked PR can be retargeted mid-review: its approval
      // doesn't rest on the file list, and a re-run would replay the old base.
      const maintainers = { ...live, user: { login: "someone", type: "User" } };
      assert.equal(sameDiff(maintainers, { head: "abc", baseRef: "feat/lower" }), true);
      assert.equal(sameDiff(maintainers, { head: "def", baseRef: "main" }), false);
      // Without the event's values it can't tell, so it doesn't approve.
      for (const event of [{}, { head: "abc" }, { baseRef: "main" }]) assert.equal(sameDiff(live, event), false);
    });

    it("never lets it approve an outside contributor's PR", function () {
      for (const p of ["read", "none", undefined]) {
        assert.equal(canApprove(pr(), p), false, String(p));
      }
      assert.equal(canApprove(undefined, "admin"), false);
    });

    it("never lets it approve when the security pass didn't succeed", function () {
      assert.equal(canApprove(pr(), "admin", "success"), true);
      for (const r of ["failure", "cancelled", "skipped", ""]) assert.equal(canApprove(pr(), "admin", r), false, r);
    });
  });

  // The whole script against a stub GitHub, so the rules above can't come unwired.
  describe("the context step's output", function () {
    const PAGE = [{ filename: "docs/fern/pages/docs/a.mdx" }];
    const PROMPTLESS = { login: "promptless[bot]", type: "Bot" };
    const PERSON = { login: "someone", type: "User" };
    const context = ({ user = PROMPTLESS, files = PAGE, base = "main", fail = "", env = {} } = {}) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-review-context-"));
      try {
        const repo = { full_name: "o/r", default_branch: "main" };
        const pull = { user, head: { sha: "abc", repo }, base: { ref: base, repo }, changed_files: files.length };
        const threads = { data: { repository: { pullRequest: { reviewThreads: { nodes: [] } } } } };
        fs.writeFileSync(path.join(dir, "gh.cjs"), `
          const answers = ${JSON.stringify({ pull, files, threads })};
          require("node:child_process").execFileSync = (cmd, args) => {
            const url = args.find((a) => a.startsWith("repos/")) ?? "graphql";
            if (${JSON.stringify(fail)} && url.endsWith(${JSON.stringify(fail)})) throw new Error("HTTP 502");
            if (url === "graphql") return JSON.stringify([answers.threads]);
            if (/\\/pulls\\/1$/.test(url)) return JSON.stringify([answers.pull]);
            if (/\\/files/.test(url)) return JSON.stringify([answers.files]);
            if (/\\/permission$/.test(url)) return JSON.stringify([{ permission: "admin" }]);
            return "[[]]";
          };`);
        const r = spawnSync(process.execPath, ["-r", path.join(dir, "gh.cjs"), path.join(repoRoot, "scripts", "review-context.cjs"), "o/r", "1", path.join(dir, "findings.md")], {
          encoding: "utf8",
          env: { ...process.env, GITHUB_OUTPUT: "", SECURITY_RESULT: "success", HEAD_SHA: "abc", BASE_REF: "main", ...env },
        });
        assert.equal(r.status, 0, r.stderr);
        const value = (name) => r.stdout.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1];
        return [value("approve_allowed"), value("security_pass")];
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };

    it("allows a Promptless docs PR, and asks for its security pass", function () {
      assert.deepEqual(context(), ["true", "true"]);
      assert.deepEqual(context({ files: [{ filename: "CLAUDE.md" }] }), ["false", "true"]);
    });

    it("holds it when the security pass failed, or the PR moved or was retargeted", function () {
      for (const env of [{ SECURITY_RESULT: "failure" }, { HEAD_SHA: "def" }, { BASE_REF: "promptless/other" }])
        assert.deepEqual(context({ env }), ["false", "true"], JSON.stringify(env));
    });

    it("holds it when the PR, its files, or its threads can't be read", function () {
      for (const fail of ["/pulls/1", "/files?per_page=100", "graphql"]) assert.equal(context({ fail })[0], "false", fail);
    });

    it("still allows a maintainer's PR, retargeted or not, and skips the security pass on Markdown", function () {
      assert.deepEqual(context({ user: PERSON }), ["true", "false"]);
      assert.deepEqual(context({ user: PERSON, env: { BASE_REF: "feat/lower" } }), ["true", "false"]);
    });
  });

  it("doesn't count security reviews as rounds, or as the last summary", function () {
    const reviews = [
      { user: { login: BOT }, state: "COMMENTED", commit_id: "a", body: "1 Important" },
      { user: { login: BOT }, state: "COMMENTED", commit_id: "b", body: "No security findings" },
      { user: { login: BOT }, state: "COMMENTED", commit_id: "b", body: "**2 Security findings**\nx" },
    ];
    assert.deepEqual(reviewRound(reviews, BOT), { round: 2, lastSha: "a" });
    assert.match(priorFindings([], BOT, reviews), /1 Important/);
  });

  it("doesn't count an inline comment as a round: GitHub wraps each in a review with no body", function () {
    const reviews = [review(BOT, "a"), { ...review(BOT, "b"), body: "" }, { ...review(BOT, "b"), body: null }];
    assert.deepEqual(reviewRound(reviews, BOT), { round: 2, lastSha: "a" });
  });

  describe("wasPosted", function () {
    const want = { head: "h1", since: "2026-12-15T10:00:00Z", kind: "review" };
    const posted = (over = {}) => ({
      user: { login: BOT }, state: "COMMENTED", commit_id: "h1", submitted_at: "2026-12-15T10:05:00Z", body: "Nothing to fix", ...over,
    });

    it("accepts a review this run submitted on the head commit", function () {
      assert.equal(wasPosted([posted()], want), true);
      assert.equal(wasPosted([posted({ state: "APPROVED" })], want), true);
      assert.equal(wasPosted([posted({ body: "No security findings" })], { ...want, kind: "security" }), true);
    });

    it("rejects everything else", function () {
      const cases = {
        "no review": [],
        "another commit": [posted({ commit_id: "h0" })],
        "an earlier run, as when a PR reopens": [posted({ submitted_at: "2026-12-15T09:00:00Z" })],
        "the other pass": [posted({ body: "1 Security finding" })],
        "an unsubmitted draft": [posted({ state: "PENDING", submitted_at: undefined })],
        "only an inline comment, with no summary": [posted({ body: "" })],
        "someone else": [posted({ user: { login: "hawkeyexl" } })],
      };
      for (const [name, reviews] of Object.entries(cases)) assert.equal(wasPosted(reviews, want), false, name);
      assert.equal(wasPosted([posted()], { ...want, kind: "security" }), false, "a bug review isn't a security review");
    });
  });

  describe("missingAgents", function () {
    const use = (name) => ({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: "x" }, { type: "tool_use", name }] } });
    const launch = (id, result) => {
      const call = use(id % 2 ? "Task" : "Agent");
      call.message.content[1].id = `t${id}`;
      return result ? [call, { type: "user", message: { content: [{ type: "tool_result", tool_use_id: `t${id}`, ...result }] } }] : [call];
    };
    const agents = (n) => Array.from({ length: n }, (_, i) => launch(i, { is_error: false })).flat();
    const COMMENT = use("mcp__github_inline_comment__create_inline_comment");

    it("needs every finder, whatever the review found", function () {
      assert.equal(missingAgents([], "standard"), 3);
      assert.equal(missingAgents(agents(3), "standard"), 0);
      assert.equal(missingAgents(agents(3), "deep"), 1);
      assert.equal(missingAgents(agents(4), "deep"), 0);
    });

    it("also needs the verifiers once there is a finding", function () {
      assert.equal(missingAgents([...agents(3), COMMENT], "standard"), 1);
      assert.equal(missingAgents([...agents(4), COMMENT], "standard"), 0);
      assert.equal(missingAgents([...agents(4), COMMENT], "deep"), 3);
      assert.equal(missingAgents([...agents(7), COMMENT], "deep"), 0);
      // The eval writes its findings to a file instead.
      assert.equal(missingAgents(agents(3), "standard", 2), 1);
    });

    it("doesn't count a launch that failed or never returned", function () {
      assert.equal(missingAgents([...agents(2), ...launch(2, { is_error: true })], "standard"), 1);
      assert.equal(missingAgents([...agents(2), ...launch(2)], "standard"), 1);
    });

    it("needs none for a light review", function () {
      assert.equal(missingAgents([COMMENT], "light"), 0);
    });

    it("counts only the reviewer's own calls, and treats an unknown effort as standard", function () {
      const nested = agents(3).map((m) => ({ ...m, parent_tool_use_id: "toolu_1" }));
      assert.equal(missingAgents([...nested, { type: "result" }], "standard"), 3);
      assert.equal(missingAgents([], ""), 3);
    });

    it("exits 1 when agents are missing or the log can't be read", function () {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-agents-"));
      try {
        const [log, findings] = ["log.json", "findings.json"].map((f) => path.join(dir, f));
        const run = (...args) => spawnSync(process.execPath, [path.join(repoRoot, "scripts", "review-context.cjs"), "agents", ...args], { encoding: "utf8" });
        assert.equal(run(log, "standard").status, 1);
        fs.writeFileSync(log, JSON.stringify(agents(3)));
        assert.equal(run(log, "standard").status, 0);
        fs.writeFileSync(findings, "[{}]");
        const short = run(log, "standard", findings);
        assert.equal(short.status, 1);
        assert.match(short.stderr, /::error::.*1 too few/);
        fs.writeFileSync(findings, "[]");
        assert.equal(run(log, "standard", findings).status, 0);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  it("says when the open threads couldn't be read, rather than that there are none", function () {
    assert.match(contextFile(null, ""), /Still open[^\n]*\n\(unknown/);
    assert.match(contextFile([], ""), /Still open[^\n]*\n\(none\)/);
    assert.match(contextFile(["- a.ts:1 x"], "- b"), /- a\.ts:1 x[\s\S]*- b/);
  });

  describe("openFindings", function () {
    const thread = (body, { isResolved = false, login = "claude" } = {}) => ({
      isResolved, path: "src/a.ts", line: 4, comments: { nodes: [{ body, author: { login } }] },
    });

    it("lists the bot's unresolved Important and Security threads only", function () {
      const open = openFindings([
        thread("**Important**: drops the error\nmore"),
        thread("**Security** injection"),
        thread("**Nit** name"),
        thread("**Important** fixed", { isResolved: true }),
        thread("**Important** not the bot", { login: "someone" }),
      ]);
      assert.deepEqual(open, ["- src/a.ts:4 **Important**: drops the error", "- src/a.ts:4 **Security** injection"]);
    });
  });
});
