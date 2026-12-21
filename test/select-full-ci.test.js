import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { fullRun, startsFixtures } = require(path.join(repoRoot, "scripts", "select-full-ci.cjs"));
const workflow = (name) => parseYaml(fs.readFileSync(path.join(repoRoot, ".github", "workflows", name), "utf8"));

// ADR 01323: a pull request runs the fixture fan-out only once it's approved or
// labeled ci:full. Everything else keeps the full run.
describe("full-CI gate (ADR 01323)", function () {
  describe("fullRun", function () {
    it("runs everything off pull requests", function () {
      for (const event of ["merge_group", "workflow_dispatch", "push", ""])
        assert.equal(fullRun({ event, labels: [], reviewDecision: "REVIEW_REQUIRED" }), true, event);
    });

    it("holds an unapproved pull request back", function () {
      for (const event of ["pull_request", "pull_request_review"])
        for (const reviewDecision of ["REVIEW_REQUIRED", "CHANGES_REQUESTED"])
          assert.equal(fullRun({ event, labels: ["ci:windows"], reviewDecision }), false, `${event} ${reviewDecision}`);
    });

    it("runs an approved pull request", function () {
      assert.equal(fullRun({ event: "pull_request", labels: [], reviewDecision: "APPROVED" }), true);
      assert.equal(fullRun({ event: "pull_request_review", labels: [], reviewDecision: "APPROVED" }), true);
    });

    it("runs a pull request labeled ci:full, approved or not", function () {
      assert.equal(fullRun({ event: "pull_request", labels: [" ci:full "], reviewDecision: "REVIEW_REQUIRED" }), true);
    });

    it("fails safe to running when the review state can't be read", function () {
      for (const reviewDecision of ["", undefined, null, "null", "SOMETHING_NEW"])
        assert.equal(fullRun({ event: "pull_request", labels: [], reviewDecision }), true, String(reviewDecision));
    });
  });

  describe("startsFixtures", function () {
    it("lets the label or push run cover a ci:full head, so an approval doesn't start a second fan-out", function () {
      assert.equal(startsFixtures({ event: "pull_request_review", labels: ["ci:full"], reviewDecision: "APPROVED" }), false);
      assert.equal(startsFixtures({ event: "pull_request", labels: ["ci:full"], reviewDecision: "APPROVED" }), true);
      assert.equal(startsFixtures({ event: "pull_request_review", labels: [], reviewDecision: "APPROVED" }), true);
      assert.equal(startsFixtures({ event: "pull_request_review", labels: [], reviewDecision: "REVIEW_REQUIRED" }), false);
      assert.equal(startsFixtures({ event: "merge_group", labels: ["ci:full"], reviewDecision: "" }), true);
    });
  });

  describe("all-checks.cjs keeps its own copy of the gate", function () {
    // all-checks.cjs is code-owned and select-full-ci.cjs isn't, so the
    // required gate must not load it: an unowned edit could exit 0 from it.
    it("doesn't require select-full-ci.cjs", function () {
      const src = fs.readFileSync(path.join(repoRoot, "scripts", "all-checks.cjs"), "utf8");
      assert.doesNotMatch(src, /require\([^)]*select-full-ci/);
    });

    it("agrees with select-full-ci.cjs on every event, label set and decision", function () {
      const ours = require(path.join(repoRoot, "scripts", "all-checks.cjs")).fullRun;
      const events = ["pull_request", "pull_request_review", "merge_group", "workflow_dispatch", "push", "", undefined];
      const labelSets = [[], ["ci:full"], [" ci:full "], ["ci:windows"], ["ci:windows", "ci:full"], [""], undefined];
      const decisions = ["APPROVED", "REVIEW_REQUIRED", "CHANGES_REQUESTED", "", "null", null, undefined, "NEW"];
      for (const event of events)
        for (const labels of labelSets)
          for (const reviewDecision of decisions) {
            const args = { event, labels, reviewDecision };
            assert.equal(ours(args), fullRun(args), JSON.stringify(args));
          }
    });
  });

  describe("cancel-closed-pr-runs.yml", function () {
    it("cancels a closed PR's review-triggered runs too", function () {
      const step = workflow("cancel-closed-pr-runs.yml").jobs.cancel.steps.at(-1);
      for (const event of ["pull_request", "pull_request_review"]) assert.match(String(step.run), new RegExp(`\\b${event}\\b`), event);
      assert.match(String(step.run), /-f event="\$event"/);
      // Review runs are listed for these workflows only, so closing a PR never cancels a review-triggered Claude task.
      assert.match(String(step.run), /actions\/workflows\/npm-test\.yaml\/runs/);
      assert.match(String(step.run), /actions\/workflows\/rerun-all-checks\.yml\/runs/);
    });
  });

  describe("npm-test.yaml wiring", function () {
    let wf;
    before(function () {
      wf = workflow("npm-test.yaml");
    });

    it("re-runs on a submitted or dismissed review", function () {
      // A dismissed blocking review can leave the PR approved with no new review.
      assert.deepEqual(wf.on.pull_request_review.types, ["submitted", "dismissed"]);
    });

    it("starts nothing for a review that isn't an approval, and doesn't cancel the PR run", function () {
      assert.match(String(wf.jobs.changes.if), /github\.event\.review\.state == 'approved'/);
      assert.match(String(wf.jobs.changes.if), /github\.event\.action == 'dismissed'/);
      const group = String(wf.concurrency.group);
      assert.match(group, /pull_request_review/);
      assert.match(group, /-review/);
      // Keyed by PR number, not branch name: a branch named `x-review` can't
      // share a group with branch `x`'s review run.
      assert.match(group, /github\.event\.pull_request\.number/);
      assert.doesNotMatch(group, /head_ref|head\.ref/);
    });

    it("exposes the gate decision from the selector", function () {
      assert.ok(wf.jobs.changes.outputs.full, "changes.full output missing");
      const step = wf.jobs.changes.steps.find((s) => s.id === "gate");
      assert.ok(step, "gate step missing");
      assert.match(String(step.run), /select-full-ci\.cjs/);
      assert.match(String(step.run), /reviewDecision/);
    });

    it("gates the fixtures on it, failing safe", function () {
      assert.match(String(wf.jobs.fixtures.if), /needs\.changes\.outputs\.full != 'false'/);
    });

    it("keeps a review on a ci:full PR from cancelling a review run that started fixtures", function () {
      // Its startsFixtures() is false, so in the shared -review group it would
      // cancel the earlier run's legs with nothing to replace them.
      const label = /contains\(github\.event\.pull_request\.labels\.\*\.name, 'ci:full'\)/;
      assert.match(String(wf.concurrency.group), label);
      assert.match(String(wf.jobs.changes.if), label);
    });

    it("says why a review on a ci:full PR starts nothing", function () {
      const step = wf.jobs.changes.steps.find((s) => s.id === "gate");
      assert.match(String(step.run), /A review on a \\?`ci:full\\?` PR doesn't start the fixtures; the label or push run covers this head\./);
    });

    it("doesn't re-run the required matrix on an approval", function () {
      // The pull_request run already reported the required contexts on this
      // commit. A skipped caller emits no nested check runs, so they stand.
      assert.match(String(wf.jobs.test.if), /github\.event_name != 'pull_request_review'/);
    });
  });

  describe("adding ci:full starts the fixtures and re-checks", function () {
    it("re-runs both workflows, runs changes, and gates the fixtures open", function () {
      const test = workflow("npm-test.yaml");
      const all = workflow("all-checks.yml");
      // Both re-run on a label change.
      assert.ok(test.on.pull_request.types.includes("labeled"));
      assert.ok(all.on.pull_request.types.includes("labeled"));
      // A ci:* label keeps the main concurrency group and doesn't skip changes.
      assert.match(String(test.concurrency.group), /startsWith\(github\.event\.label\.name, 'ci:'\)/);
      assert.match(String(test.jobs.changes.if), /startsWith\(github\.event\.label\.name, 'ci:'\)/);
      // The gate reads labels, and ci:full makes the run full, so fixtures run.
      const gate = test.jobs.changes.steps.find((s) => s.id === "gate");
      assert.match(String(gate.env.LABELS), /github\.event\.pull_request\.labels/);
      assert.equal(fullRun({ event: "pull_request", labels: ["ci:full"], reviewDecision: "REVIEW_REQUIRED" }), true);
      assert.match(String(test.jobs.fixtures.if), /needs\.changes\.outputs\.full != 'false'/);
      // all-checks then expects the run instead of failing fast.
      const { fixturePlan } = require(path.join(repoRoot, "scripts", "all-checks.cjs"));
      assert.equal(fixturePlan({ prEvent: true, full: true, code: true }), "expect");
    });
  });

  describe("rerun-all-checks.yml", function () {
    const { IGNORE } = require(path.join(repoRoot, "scripts", "all-checks.cjs"));
    const wf = () => workflow("rerun-all-checks.yml");

    it("runs on an approval or a dismissal, for branches of this repository", function () {
      assert.deepEqual(wf().on.pull_request_review.types, ["submitted", "dismissed"]);
      const job = wf().jobs["rerun-all-checks"];
      assert.match(String(job.if), /github\.event\.review\.state == 'approved'/);
      assert.match(String(job.if), /github\.event\.action == 'dismissed'/);
      // A fork's review event gets a read-only token, so it can't re-run anything.
      assert.match(String(job.if), /head\.repo\.full_name == github\.repository/);
      assert.deepEqual(wf().permissions, { actions: "write" });
      assert.ok(IGNORE.includes("rerun-all-checks"), "all-checks must not wait on its own re-run");
    });

    it("picks the reviewed PR's run when two PRs share a commit", function () {
      const run = String(wf().jobs["rerun-all-checks"].steps.at(-1).run);
      // jq isn't on every machine, so check the filter's shape: a run that names
      // the PR first, then one that names none.
      const named = run.indexOf(`select(any(.pull_requests[]; .number == '"$PR"'))`);
      const unnamed = run.indexOf("select((.pull_requests | length) == 0)");
      assert.ok(named > 0 && unnamed > named);
    });

    it("gives a comment-only review its own group, so it can't evict a waiting approval", function () {
      const group = String(wf().concurrency.group);
      assert.match(group, /github\.event\.review\.state == 'approved' \|\| github\.event\.action == 'dismissed'/);
      assert.match(group, /format\('ignored-\{0\}', github\.run_id\)/);
    });

    // The step's shell, against a stub gh. Each state is "<run> | <live head> [closed]";
    // a run of "ERR" is a failed API call. The last state repeats.
    // RERUN_ERRORS lists re-runs that fail, as "<run>@<pass>".
    const outcome = (states, rerunErrors = "") => {
      const step = wf().jobs["rerun-all-checks"].steps.at(-1);
      // Built-ins only: a process per read is slow on Windows. No mapfile or
      // other bash 4 features: macOS has bash 3.2.
      const stub = `calls=$(mktemp); trap 'rm -f "$calls"' EXIT; echo 0 > "$calls"
      S=(); while IFS= read -r l; do S+=("$l"); done <<< "$STATES"; gh() {
        local n line; read -r n < "$calls"
        if [ "$1" = run ]; then
          case " $RERUN_ERRORS " in *" $3@$n "*) return 1;; esac; echo "RERUN $3"; return; fi
        case "$2" in
          */pulls/*) line="\${S[n-1]#*| }"
             case "$line" in ERR) return 1;; *" closed") echo "$line";; *) echo "$line open";; esac;;
          *) echo $((n + 1)) > "$calls"; line="\${S[n]%% |*}"; if [ "$line" = ERR ]; then return 1; fi; echo "$line";;
        esac
      }; sleep() { :; }\n`;
      const lines = [...states, ...Array(20).fill(states.at(-1))].map((s) => (s.includes("|") ? s : `${s} | abc`));
      // -e, as the runner has it.
      const r = spawnSync("bash", ["-e", "-c", stub + step.run], {
        encoding: "utf8",
        env: { ...process.env, STATES: lines.join("\n"), RERUN_ERRORS: rerunErrors, REPO: "o/r", SHA: "abc", PR: "1" },
      });
      return { status: r.status, out: r.stdout + r.stderr };
    };

    it("re-runs a finished run that didn't pass, and leaves the rest alone", function () {
      // System32's bash is WSL, which may not be set up.
      if (process.platform === "win32" && !process.env.MSYSTEM) this.skip();
      const expectOut = (states, pattern, status = 0, rerunErrors = "") => {
        const r = outcome(states, rerunErrors);
        assert.equal(r.status, status, r.out);
        assert.match(r.out, pattern);
        if (!String(pattern).includes("RERUN")) assert.doesNotMatch(r.out, /RERUN/);
      };
      expectOut(["7 completed failure"], /RERUN 7/);
      expectOut(["7 completed cancelled"], /RERUN 7/);
      expectOut(["7 completed success"], /already passed/);
      // It reads the approval when it starts.
      expectOut(["7 queued -", "7 completed failure"], /hasn't started yet/);
      // It may have read the state just before the approval, and be about to fail.
      expectOut(["7 in_progress -", "7 completed failure"], /RERUN 7/);
      // Still going after that means it's waiting for checks, so it'll see them.
      expectOut(["7 in_progress -"], /still running or waiting/);
      expectOut([" ", "7 completed failure"], /No all-checks run/);
      // A push superseded this head: re-running it would cancel the new head's run.
      expectOut(["7 completed cancelled | def"], /has moved/);
      expectOut(["7 in_progress -", "7 completed cancelled | def"], /has moved/);
      expectOut(["7 completed cancelled | abc closed"], /is closed/);
      // A push that lands during the re-run loses its own run to it. Recover that one.
      expectOut(["7 completed failure", "9 completed cancelled | def"], /RERUN 7[\s\S]*RERUN 9/);
      const reruns = (states) => outcome(states).out.match(/RERUN \d+/g);
      assert.deepEqual(reruns(["7 completed failure", "9 in_progress - | def"]), ["RERUN 7"]);
      // Our re-run can still cancel a new run that was waiting or running, so keep watching it.
      for (const s of ["queued", "in_progress"])
        expectOut(["7 completed failure", `9 ${s} - | def`, `9 ${s} - | def`, "9 completed cancelled | def"], /RERUN 7[\s\S]*RERUN 9/);
      // Once per head, even if the run still reads as failed.
      assert.deepEqual(reruns(["7 completed failure"]), ["RERUN 7"]);
      // Also when the re-run came on the last pass of the watch, or the first try at recovery fails.
      const watched = Array(7).fill("7 in_progress -");
      expectOut([...watched, "7 completed failure", "9 completed cancelled | def"], /RERUN 7[\s\S]*RERUN 9/);
      expectOut(["7 completed failure", "9 completed cancelled | def"], /RERUN 7[\s\S]*RERUN 9/, 0, "9@3");
      // Couldn't check the head after the re-run: say so, but the re-run stands.
      expectOut(["7 completed failure", "ERR"], /RERUN 7[\s\S]*::warning::/);
      // An error on the last pass doesn't hide what the earlier ones saw.
      expectOut([...watched, "ERR"], /still running or waiting/);
      // A longer outage does: the run may have failed meanwhile.
      expectOut(["7 in_progress -", "7 in_progress -", "ERR"], /::error::/, 1);
      // One API error retries. An API that stays down fails the job.
      expectOut(["ERR", "7 completed failure"], /RERUN 7/);
      expectOut(["ERR"], /::error::/, 1);
      // The same when only the read of the PR fails.
      expectOut(["7 completed failure | ERR", "7 completed failure"], /RERUN 7/);
      expectOut(["7 completed failure | ERR"], /::error::/, 1);
    });
  });

  describe("all-checks.yml wiring", function () {
    it("runs for one PR event only, because GitHub judges the newest run of EACH event (ADR 01326)", function () {
      const wf = workflow("all-checks.yml");
      assert.deepEqual(Object.keys(wf.on).sort(), ["merge_group", "pull_request"]);
      // Never job-level `if:`-gated: a skipped `all-checks` run would land on
      // the required context.
      assert.equal(wf.jobs["all-checks"].if, undefined);
    });

    it("hands the script the event and PR, and may read the PR's review state", function () {
      const wf = workflow("all-checks.yml");
      const env = wf.jobs["all-checks"].steps.at(-1).env;
      assert.equal(env.EVENT, "${{ github.event_name }}");
      assert.equal(env.PR, "${{ github.event.pull_request.number }}");
      assert.equal(wf.permissions["pull-requests"], "read");
    });

    it("never lets a changed filename start a workflow command in the changes job", function () {
      // A file named `::notice title=fixtures-code::false` would otherwise be a
      // forged annotation. Every listing sits inside a stop-commands block with
      // a random token, and the output heredoc uses a random delimiter.
      const run = String(workflow("npm-test.yaml").jobs.changes.steps.find((s) => s.id === "decide").run);
      const listings = run.split("\n").filter((l) => /printf .*changed files:/.test(l));
      assert.ok(listings.length >= 2, "expected both listings");
      for (const line of run.split("\n").filter((l) => /changed files:/.test(l)))
        assert.match(line, /stop-commands/, line);
      for (const line of listings) assert.match(line, /'::stop-commands::%s\\n.*::%s::\\n' "\$stop" "\$files" "\$stop"/, line);
      assert.match(run, /stop=\$\(head -c 16 \/dev\/urandom/);
      assert.doesNotMatch(run, /files<<EOF_CHANGED_FILES(?!_\$stop)/, "a filename could close a fixed heredoc delimiter");
    });

    it("no longer emits a code annotation: all-checks classifies the file list itself", function () {
      const run = String(workflow("npm-test.yaml").jobs.changes.steps.find((s) => s.id === "decide").run);
      assert.doesNotMatch(run, /fixtures-code/);
    });
  });
});
