import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  reviewRound,
  reviewEffort,
  priorFindings,
  canApprove,
} = require("../scripts/review-context.cjs");

const BOT = "claude[bot]";
const review = (login, commit_id, state = "COMMENTED") => ({
  user: { login },
  commit_id,
  state,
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

    it("ignores the action's own pending or dismissed reviews", function () {
      const reviews = [review(BOT, "a1"), review(BOT, "b2", "PENDING"), review(BOT, "c3", "DISMISSED")];
      assert.deepEqual(reviewRound(reviews, BOT), { round: 2, lastSha: "a1" });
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
      ]) {
        assert.equal(reviewEffort(["docs/a.md", f]), "deep", f);
      }
    });

    it("is standard otherwise", function () {
      assert.equal(reviewEffort(["src/recorder/capture.ts", "test/x.test.js"]), "standard");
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
    const pr = (author_association, type = "User") => ({ author_association, user: { type } });

    it("lets the bot approve a maintainer's PR", function () {
      for (const a of ["OWNER", "MEMBER", "COLLABORATOR"]) assert.equal(canApprove(pr(a)), true, a);
    });

    it("never lets it approve a bot's PR, so Promptless PRs still need a person", function () {
      assert.equal(canApprove(pr("MEMBER", "Bot")), false);
    });

    it("never lets it approve an outside contributor's PR", function () {
      for (const a of ["CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "NONE", undefined]) {
        assert.equal(canApprove(pr(a)), false, String(a));
      }
      assert.equal(canApprove(undefined), false);
    });
  });
});
