#!/usr/bin/env node
// Require a citation for each test a pull request adds to the docs (ADR 01297).
// `affected.uncited` lists the specs of a `--changed` run that run commands or
// reach the app from a page with no citation. Fail when such a page is new, or
// holds more tests than it did at the merge base. Pages that were already
// uncited only get a warning, so a typo fix never needs citations.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const DOCS = "https://docs.doc-detective.com/docs/ci/citations";
const file = process.argv[2];
let affected;
try {
  affected = JSON.parse(fs.readFileSync(file, "utf8")).affected;
} catch (err) {
  console.error(`Couldn't read results at ${file}: ${err.message}`);
  process.exit(1);
}
if (!affected) {
  console.log("Every spec ran, with no comparison to a base. Nothing to check.");
  process.exit(0);
}
if (!affected.mergeBase || !affected.uncited) {
  console.log(`::warning::Couldn't check that new tests have citations, because the run couldn't read ${affected.mergeBase ? "citations" : "the base branch"}.`);
  process.exit(0);
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
// Count with the same parser a run uses, and the docs config's `detectSteps`.
// ponytail: a count, so a PR that swaps one test for another on an uncited page
// passes. Compare test IDs if that matters.
async function countTests(page, text) {
  if (page.endsWith(".json")) return JSON.parse(text).tests?.length ?? 0;
  const { defaultFileTypes, detectTests } = await import("doc-detective-common");
  const tests = await detectTests({ content: text, filePath: page, fileType: defaultFileTypes.markdown, config: { detectSteps: false, logLevel: "silent" } });
  return tests.length;
}

// What each new path was called at the merge base: null for an added file, and
// the old path for a moved one.
function previousPaths() {
  const before = new Map();
  const changes = git("diff", "--name-status", "-z", "-M", "--diff-filter=AR", affected.mergeBase).split("\0");
  for (let i = 0; i + 1 < changes.length; ) {
    if (changes[i].startsWith("R")) {
      before.set(changes[i + 2], changes[i + 1]);
      i += 3;
    } else {
      before.set(changes[i + 1], null);
      i += 2;
    }
  }
  return before;
}
async function gainedTest(page, before) {
  const old = before.has(page) ? before.get(page) : page;
  if (old === null) return true;
  return (await countTests(page, fs.readFileSync(page, "utf8"))) > (await countTests(old, git("show", `${affected.mergeBase}:${old}`)));
}

async function main() {
  const pages = [...new Set(affected.uncited.map((u) => u.page))].sort();
  const before = previousPaths();
  const gained = [];
  for (const page of pages) if (await gainedTest(page, before)) gained.push(page);
  const existing = pages.length - gained.length;

  if (existing > 0) {
    console.log(`::warning::${existing} existing page(s) have tests without citations, so those tests run on every docs change. See ${DOCS}`);
  }
  if (gained.length > 0) {
    console.error(`This pull request adds tests that run commands or reach the app to ${gained.length} page(s) with no citation:`);
    for (const page of gained) console.error(`  ${page}`);
    console.error(`Cite the code each test exercises, so a change to that code runs it. See ${DOCS}`);
    process.exit(1);
  }
  console.log("Every page that gained a test has a citation.");
}
main().catch((err) => {
  console.error(`Couldn't check that new tests have citations, because ${String(err?.message ?? err).trim().replace(/\.$/, "")}.`);
  process.exit(1);
});
