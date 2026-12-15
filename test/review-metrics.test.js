import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

// ADR 01294: measure the reviewer, and track what happened to each finding.
const require = createRequire(import.meta.url);
const { percentile, roundsToApproval, outcomeTally, summarize } = require("../scripts/review-metrics.cjs");
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const BOT = "claude[bot]";
const rv = (login, state) => ({ user: { login, type: login.endsWith("[bot]") ? "Bot" : "User" }, state });

describe("review-metrics", function () {
  it("computes the median and p95 of a list", function () {
    assert.equal(percentile([], 50), null);
    assert.equal(percentile([3, 1, 2], 50), 2);
    assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
  });

  describe("roundsToApproval", function () {
    it("counts the bot's reviews up to and including its first approval", function () {
      assert.equal(roundsToApproval([rv(BOT, "COMMENTED"), rv("x", "APPROVED"), rv(BOT, "APPROVED"), rv(BOT, "APPROVED")]), 2);
    });

    it("counts every bot review when it never approved", function () {
      assert.equal(roundsToApproval([rv(BOT, "COMMENTED"), rv(BOT, "COMMENTED")]), 2);
    });

    it("skips pending reviews, and counts a dismissed one as the approval it was", function () {
      const dismissed = (submitted_at) => ({ ...rv(BOT, "DISMISSED"), submitted_at });
      assert.equal(roundsToApproval([rv(BOT, "PENDING"), rv(BOT, "COMMENTED"), dismissed("2026-12-15T21:21:54Z"), rv(BOT, "COMMENTED"), rv(BOT, "APPROVED")]), 2);
      // Until #1235 the bot could request changes, so an older one may not be an approval.
      assert.equal(roundsToApproval([dismissed("2026-12-01T00:00:00Z"), rv(BOT, "COMMENTED"), rv(BOT, "APPROVED")]), 3);
    });
  });

  describe("outcomeTally", function () {
    it("counts outcome replies on the bot's threads, one per thread, last reply wins", function () {
      const comments = [
        { id: 1, user: { login: BOT }, body: "**Important** x" },
        { id: 2, in_reply_to_id: 1, user: { login: "a" }, body: "outcome: wrong — we handle it upstream" },
        { id: 3, in_reply_to_id: 1, user: { login: "a" }, body: "Outcome: fixed" },
        { id: 4, user: { login: BOT }, body: "**Nit** y" },
        { id: 5, in_reply_to_id: 4, user: { login: "a" }, body: "outcome: didn't matter" },
        { id: 6, user: { login: "human" }, body: "q" },
        { id: 7, in_reply_to_id: 6, user: { login: "a" }, body: "outcome: wrong" },
        { id: 8, user: { login: BOT }, body: "**Important** z" },
      ];
      assert.deepEqual(outcomeTally(comments), {
        counts: { fixed: 1, wrong: 0, intentional: 0, "didn't matter": 1, untagged: 1 },
        wrong: [],
      });
    });

    it("lists the first line of each finding marked wrong, to feed back into REVIEW.md", function () {
      const comments = [
        { id: 1, user: { login: BOT }, body: "**Important** races on close\nmore" },
        { id: 2, in_reply_to_id: 1, user: { login: "a" }, body: "outcome: wrong" },
      ];
      assert.deepEqual(outcomeTally(comments).wrong, ["**Important** races on close"]);
    });
  });

  it("summarizes human approvals, bot rounds, hours to merge, and reverts", function () {
    const prs = [
      { number: 1, created_at: "2026-12-01T00:00:00Z", merged_at: "2026-12-01T10:00:00Z", reviews: [rv(BOT, "APPROVED")], comments: [] },
      { number: 2, created_at: "2026-12-02T00:00:00Z", merged_at: "2026-12-02T02:00:00Z", reviews: [rv(BOT, "COMMENTED"), rv(BOT, "APPROVED"), rv("jstjoe", "APPROVED")], comments: [] },
    ];
    const s = summarize(prs, ["revert: x", "fix: y"]);
    assert.equal(s.prs, 2);
    assert.deepEqual(s.humanApprovals, { median: 0, p95: 1 });
    assert.deepEqual(s.botRounds, { median: 1, p95: 2 });
    assert.deepEqual(s.hoursToMerge, { median: 2, p95: 10 });
    assert.equal(s.reverts, 1);
  });

  it("runs weekly and on demand, reading only", function () {
    const wf = parseYaml(fs.readFileSync(path.join(repoRoot, ".github", "workflows", "review-metrics.yml"), "utf8"));
    assert.ok(wf.on.schedule && wf.on.workflow_dispatch !== undefined);
    assert.deepEqual(wf.permissions, { contents: "read", "pull-requests": "read" });
  });
});
