import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = path.join(
  repoRoot,
  ".github",
  "workflows",
  "claude-pr-review.yml"
);

// The bots whose comments dominated the assembled prompt on PR #713. Measured
// from that run's own log: of a 166,450-character prompt, github-actions
// (reviewdog's Vale batches) was 62%, coderabbitai 27%, and claude — the
// action's own failure comments — 7%. Human content was 1%. See ADR 01100.
const HIGH_VOLUME_BOTS = ["github-actions", "coderabbitai", "claude"];

describe("Claude PR review workflow", function () {
  let workflow;
  let runClaude;

  before(function () {
    workflow = parseYaml(fs.readFileSync(workflowPath, "utf8"));
    runClaude = workflow.jobs.review.steps.find(
      (s) => s.name === "Run Claude Code"
    );
  });

  it("keeps bot comment threads out of the assembled prompt", function () {
    assert.ok(runClaude, "Run Claude Code step missing");
    const excluded = String(runClaude.with.exclude_comments_by_actor ?? "");
    assert.notEqual(
      excluded,
      "",
      "exclude_comments_by_actor must be set; without it the prompt is 96% bot chatter"
    );
    for (const bot of HIGH_VOLUME_BOTS) {
      assert.match(
        excluded,
        new RegExp(`(^|,)\\s*${bot}\\[bot\\]\\s*(,|$)`),
        `${bot}[bot] must be excluded from comment context`
      );
    }
  });

  it("breaks the self-reinforcing failure loop", function () {
    // Every failed run posts "Claude encountered an error after 0s" as a PR
    // comment. Without this exclusion that comment becomes context for the
    // next run, so each failure makes the next prompt bigger. Excluding the
    // action's own bot is what stops the loop, so it is asserted separately
    // from the volume argument above.
    assert.match(
      String(runClaude.with.exclude_comments_by_actor ?? ""),
      /claude\[bot\]/,
      "the action must not feed its own comments back into its next prompt"
    );
  });

  it("still triggers on bot-authored pull requests", function () {
    // exclude_comments_by_actor filters comment CONTEXT. allowed_bots governs
    // who may TRIGGER a review. They are different inputs and the fix must not
    // conflate them: agent-authored PRs still need reviewing.
    const allowed = String(runClaude.with.allowed_bots ?? "");
    assert.match(allowed, /promptless\[bot\]/);
    assert.match(allowed, /claude\[bot\]/);
  });

  describe("review prompt (review-practices Phase 1)", function () {
    let prompt;
    before(function () {
      prompt = String(runClaude.with.prompt ?? "");
    });

    it("has no checks copied from another project", function () {
      // The original prompt asked about Supabase RLS and checkSession, neither
      // of which exists in this repo.
      assert.doesNotMatch(prompt, /supabase|checkSession|return_to/i);
    });

    it("defers review rules to REVIEW.md and CLAUDE.md", function () {
      assert.match(prompt, /REVIEW\.md/);
      assert.match(prompt, /CLAUDE\.md/);
    });

    it("never submits an APPROVE review", function () {
      // An agent's approval never stands in for a person's.
      assert.doesNotMatch(prompt, /event\s*=\s*APPROVE/);
      assert.match(prompt, /never submit `APPROVE`/i);
    });

    it("always submits COMMENT, never REQUEST_CHANGES", function () {
      // A bot's CHANGES_REQUESTED sticks in reviewDecision until an APPROVED
      // review or a dismissal clears it; a later COMMENTED review doesn't. With
      // no bot approvals, it would never clear. Findings gate through
      // unresolved threads instead.
      assert.match(prompt, /event = COMMENT\b/);
      assert.doesNotMatch(prompt, /event\s*=\s*REQUEST_CHANGES/);
    });

    it("can post inline findings with the GitHub MCP server's current tool names", function () {
      // The server consolidated its PR tools. Under the old names the bot
      // posted 31 reviews on PR #1183 and not one inline comment, so no
      // finding ever became a thread that could gate the merge.
      const args = String(runClaude.with.claude_args ?? "");
      for (const tool of [
        "mcp__github__pull_request_read",
        "mcp__github__pull_request_review_write",
        "mcp__github__add_comment_to_pending_review",
      ]) {
        assert.match(args, new RegExp(`\\b${tool}\\b`), `${tool} must be allowed`);
        assert.match(prompt, new RegExp(`\\b${tool}\\b`), `prompt must name ${tool}`);
      }
      assert.doesNotMatch(prompt, /create_pending_pull_request_review|submit_pending_pull_request_review/);
    });

    it("tags @Promptless only for Important findings", function () {
      // Promptless answers an @Promptless tag with a fix push, which triggers
      // the next review. Tagging it for nits or pre-existing bugs loops.
      assert.match(prompt, /at least one \*\*Important\*\* finding[^.]*`@Promptless`/);
      assert.match(prompt, /only \*\*Nit\*\* or \*\*Pre-existing\*\* findings[^.]*do not write `@Promptless`/);
    });
  });

  it("keeps tracking comments enabled", function () {
    // track_progress is what surfaces review progress on the PR. The fix
    // trims what that mode pulls in, rather than turning the mode off.
    assert.equal(runClaude.with.track_progress, true);
  });
});
