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

    it("approves only when allowed and no Important finding is open (ADR 01292)", function () {
      assert.match(prompt, /steps\.ctx\.outputs\.approve_allowed/);
      assert.match(prompt, /event = APPROVE\b/);
      assert.match(prompt, /event = COMMENT\b/);
    });

    it("never submits REQUEST_CHANGES", function () {
      // A bot's CHANGES_REQUESTED sticks in reviewDecision until an APPROVED
      // review or a dismissal clears it. Findings gate through unresolved
      // threads instead.
      assert.doesNotMatch(prompt, /event\s*=\s*REQUEST_CHANGES/);
    });

    it("dismisses a bot approval the context step didn't allow, whatever the model did", function () {
      // The prompt is not a trust boundary: PR text can steer the model. This
      // step enforces the rule after the review, from the context step's output.
      const steps = workflow.jobs.review.steps;
      const guard = steps.find((s) => s.id === "approval-guard");
      assert.ok(guard, "a step with id approval-guard must follow the review");
      assert.ok(steps.indexOf(guard) > steps.indexOf(runClaude));
      assert.match(String(guard.if), /always\(\)/);
      assert.match(String(guard.if), /steps\.ctx\.outputs\.approve_allowed != 'true'/);
      assert.match(String(guard.run), /\/dismissals/);
    });

    it("names only tools the action's own GitHub server has", function () {
      // The action starts github-mcp-server v0.17.1 as `github`, whatever this
      // workflow configures. With a newer release's names, 11 runs in a row
      // passed without posting a review (PR #1240). That release's pending-review
      // tools look up the bot's oldest review on the PR, so they fail from its
      // second review on. Findings post one by one, then one summary review.
      const READ = ["mcp__github__get_pull_request", "mcp__github__get_pull_request_diff", "mcp__github__get_pull_request_review_comments", "mcp__github__get_issue"];
      const POST = ["mcp__github_inline_comment__create_inline_comment", "mcp__github__create_and_submit_pull_request_review"];
      for (const job of ["review", "security-review"]) {
        const { prompt, claude_args: args } = workflow.jobs[job].steps.find((s) => s.id === "claude").with;
        const named = (text) => text.match(/mcp__github\w+/g) ?? [];
        for (const tool of named(prompt + args)) assert.ok([...READ, ...POST].includes(tool), `${job}: ${tool}`);
        for (const tool of named(prompt)) assert.ok(named(args).includes(tool), `${job} must allow ${tool}`);
        for (const tool of POST) assert.ok(named(prompt).includes(tool), `${job} must use ${tool}`);
      }
    });

    it("tells the context step how the security pass ended, so a failed one blocks approval", function () {
      const ctx = workflow.jobs.review.steps.find((s) => s.id === "ctx");
      assert.equal(ctx.env.SECURITY_RESULT, "${{ needs.security-review.result }}");
    });

    it("fails when Claude ran but posted no review", function () {
      for (const job of ["review", "security-review"]) {
        const step = workflow.jobs[job].steps.find((s) => s.name === "Fail if no review was posted");
        assert.equal(step.if, "steps.claude.outputs.execution_file != ''", job);
        // The action checks out the PR's branch, which may predate this
        // script, so the check runs the copy the context step made.
        const ctx = workflow.jobs[job].steps.find((s) => s.id === "ctx");
        assert.match(ctx.run, /cp scripts\/review-context\.cjs "\$RUNNER_TEMP\/"/);
        assert.match(step.run, new RegExp(`"\\$RUNNER_TEMP/review-context.cjs" posted .* ${job === "review" ? "review" : "security"}$`, "m"));
        assert.equal(step.env.SINCE, "${{ steps.ctx.outputs.started }}");
      }
    });

    // all-checks ignores this job, so failing it doesn't stop the bot's approval
    // from merging the PR. The approval has to go too.
    it("fails and loses its approval when it skipped its subagents", function () {
      const steps = workflow.jobs.review.steps;
      const check = steps.find((s) => s.id === "agents");
      assert.equal(check.if, "${{ !cancelled() && steps.claude.outputs.execution_file != '' }}");
      assert.match(check.run, /"\$RUNNER_TEMP\/review-context\.cjs" agents "\$LOG" "\$EFFORT"/);
      assert.equal(check.env.EFFORT, "${{ steps.ctx.outputs.effort }}");
      const guard = steps.find((s) => s.id === "approval-guard");
      assert.ok(steps.indexOf(check) > steps.indexOf(runClaude) && steps.indexOf(guard) > steps.indexOf(check));
      assert.equal(guard.if, "always() && (steps.ctx.outputs.approve_allowed != 'true' || steps.agents.outcome != 'success')");
    });

    it("can tell which commits had a passing review, and reviews everything when none did", function () {
      assert.equal(workflow.jobs.review.permissions.checks, "read");
      assert.match(prompt, /If LAST REVIEWED COMMIT is empty[^.]*review the whole diff/);
    });

    it("keeps subagents in the foreground, so the run can't end before the review", function () {
      assert.equal(runClaude.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS, "1");
    });

    it("tags @Promptless only for Important findings", function () {
      // Promptless answers an @Promptless tag with a fix push, which triggers
      // the next review. Tagging it for nits or pre-existing bugs loops.
      assert.match(prompt, /at least one \*\*Important\*\* finding[^.]*`@Promptless`/);
      assert.match(prompt, /only \*\*Nit\*\* or \*\*Pre-existing\*\* findings[^.]*do not write `@Promptless`/);
    });
  });

  describe("verification and convergence (review-practices Phase 2)", function () {
    let prompt;
    let contextStep;
    before(function () {
      prompt = String(runClaude.with.prompt ?? "");
      contextStep = workflow.jobs.review.steps.find((s) => s.id === "ctx");
    });

    it("computes the round, last reviewed commit, and effort before the review", function () {
      assert.ok(contextStep, "a step with id ctx must run scripts/review-context.cjs");
      assert.match(String(contextStep.run), /scripts\/review-context\.cjs/);
      const steps = workflow.jobs.review.steps;
      assert.ok(steps.indexOf(contextStep) < steps.indexOf(runClaude));
      for (const out of ["round", "last_sha", "effort", "findings_file"]) {
        assert.match(prompt, new RegExp(`steps\\.ctx\\.outputs\\.${out}`), `prompt must use ${out}`);
      }
    });

    it("lets the reviewer launch finder and verifier subagents", function () {
      assert.match(String(runClaude.with.claude_args), /--allowedTools "[^"]*\bTask\b/);
      assert.match(prompt, /finder/i);
      assert.match(prompt, /verif/i);
    });

    it("caps rounds: from round 4 it asks the author to step back", function () {
      assert.match(prompt, /round 4 or later/i);
      assert.match(prompt, /step back/i);
    });

    it("re-reviews only the new diff and never repeats a finding", function () {
      assert.match(prompt, /git diff \$\{\{ steps\.ctx\.outputs\.last_sha \}\}/);
      assert.match(prompt, /don't repeat/i);
    });
  });

  it("keeps tracking comments enabled", function () {
    // track_progress is what surfaces review progress on the PR. The fix
    // trims what that mode pulls in, rather than turning the mode off.
    assert.equal(runClaude.with.track_progress, true);
  });
});
