#!/usr/bin/env node
// Gate a `--changed` docs run on citations (ADR 01283). `affected.uncited`
// lists specs that run commands or reach the app from a page with no
// citation, so no code change can select them. Fail when this pull request
// touched such a page (`changed: true`); only warn about the rest, which
// already existed.
const fs = require("node:fs");

const DOCS = "https://docs.doc-detective.com/docs/ci/citations";
const file = process.argv[2];
let results;
try {
  results = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (err) {
  console.error(`Couldn't read results at ${file}: ${err.message}`);
  process.exit(1);
}

const uncited = results?.affected?.uncited ?? [];
const pages = (changed) => [...new Set(uncited.filter((u) => (u.changed === true) === changed).map((u) => u.page))].sort();
const touched = pages(true);
const existing = pages(false);

if (existing.length > 0) {
  console.log(`::warning::${existing.length} page(s) this change didn't touch have tests without citations. See ${DOCS}`);
}
if (touched.length > 0) {
  console.error(`This change touches ${touched.length} page(s) with tests that run commands or reach the app but cite no source:`);
  for (const page of touched) console.error(`  ${page}`);
  console.error(`Add citations so a code change selects these tests. See ${DOCS}`);
  process.exit(1);
}
console.log("No uncited tests in pages this change touched.");
