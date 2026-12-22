import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = path.join(repoRoot, ".github", "workflows", "claude-pr-review.yml");

// The security pass from docs/design/review-practices-plan.md Phase 2 (ADR 01291).
describe("Claude security review workflow", function () {
  let workflow;
  let job;
  let run;

  before(function () {
    workflow = parseYaml(fs.readFileSync(workflowPath, "utf8"));
    job = workflow.jobs["security-review"];
    run = job.steps.find((s) => String(s.uses ?? "").startsWith("anthropics/claude-code-action"));
  });

  it("runs on every non-draft pull request push", function () {
    assert.deepEqual(workflow.on.pull_request.types.sort(), ["opened", "ready_for_review", "reopened", "synchronize"]);
    assert.match(String(job.if), /!github\.event\.pull_request\.draft/);
  });

  it("can only read code and write reviews", function () {
    assert.deepEqual(job.permissions, { contents: "read", "pull-requests": "write", "id-token": "write" });
  });

  it("uses the existing OAuth token, not a new API key", function () {
    assert.ok(run, "claude-code-action step missing");
    assert.equal(run.with.claude_code_oauth_token, "${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}");
  });

  it("reports findings as threads and never approves or requests changes", function () {
    const prompt = String(run.with.prompt);
    assert.match(prompt, /\*\*Security\*\*/);
    assert.match(prompt, /event = COMMENT\b/);
    assert.doesNotMatch(prompt, /event\s*=\s*(APPROVE|REQUEST_CHANGES)/);
  });

  it("runs before the review, which can approve and posts as the same bot", function () {
    assert.equal(workflow.jobs.review.needs, "security-review");
    assert.match(String(workflow.jobs.review.if), /!cancelled\(\)/);
  });

  it("runs unless the context step says it isn't needed, and ties the approval to this head (ADR 01327)", function () {
    assert.equal(run.if, "steps.ctx.outputs.security_pass != 'false'");
    const ctx = workflow.jobs.review.steps.find((s) => s.id === "ctx");
    assert.equal(ctx.env.HEAD_SHA, "${{ github.event.pull_request.head.sha }}");
    assert.equal(ctx.env.BASE_REF, "${{ github.event.pull_request.base.ref }}");
  });

  it("covers published docs pages, whose inline tests and components run", function () {
    const prompt = String(run.with.prompt);
    assert.doesNotMatch(prompt, /anything in docs/);
    assert.match(prompt, /Published docs pages/);
    assert.match(prompt, /inline tests/);
  });

  it("has no shell or write tools", function () {
    const args = String(run.with.claude_args);
    assert.doesNotMatch(args, /\bBash\((?!git (diff|log|blame):)/);
    assert.doesNotMatch(args, /\b(Edit|Write)\b/);
  });
});
