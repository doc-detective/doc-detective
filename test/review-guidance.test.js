import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Guards the review-guidance files from docs/design/review-practices-plan.md
// Phase 1. Each assertion pins one rule the automated reviewer depends on.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => fs.readFileSync(path.join(repoRoot, ...p), "utf8");

describe("Review guidance files", function () {
  describe("REVIEW.md", function () {
    let doc;
    before(function () {
      doc = read("REVIEW.md");
    });

    it("tags findings Important, Nit, or Pre-existing", function () {
      for (const tag of ["Important", "Nit", "Pre-existing"]) {
        assert.match(doc, new RegExp(`\\*\\*${tag}\\*\\*`));
      }
    });

    it("caps nits", function () {
      assert.match(doc, /at most \d+ nits?/i);
    });

    it("requires file:line evidence", function () {
      assert.match(doc, /file:line/);
    });

    it("opens the summary with a count and says plainly when nothing needs fixing", function () {
      assert.match(doc, /opens? with (the|a) count/i);
      assert.match(doc, /nothing to fix/i);
      assert.match(doc, /earlier Important still open/);
    });

    it("lists paths to skip", function () {
      assert.match(doc, /^## Skip/m);
      assert.match(doc, /package-lock\.json/);
    });
  });

  describe("CODEOWNERS", function () {
    it("assigns an owner to CI workflows and release config", function () {
      const owners = read(".github", "CODEOWNERS");
      for (const p of ["/.github/workflows/", "/.releaserc.json"]) {
        assert.ok(owners.split("\n").some((l) => l.startsWith(p + " ") && l.includes("@")), `${p} needs an owner`);
      }
    });
  });

  describe("pull request template", function () {
    it("asks for Testing, Risk, and How to revert", function () {
      const tpl = read(".github", "pull_request_template.md");
      for (const h of ["Testing", "Risk", "How to revert"]) {
        assert.match(tpl, new RegExp(`^## ${h}\\s*$`, "m"), `missing "## ${h}"`);
      }
    });
  });
});
