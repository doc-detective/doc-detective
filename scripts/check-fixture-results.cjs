#!/usr/bin/env node
// Gate a CI fixture job on the result of a doc-detective run.
//
// The doc-detective CLI intentionally exits 0 even when specs FAIL — the
// exit-on-fail decision for these jobs lives here, with exitOnFail: false in the
// runner. The per-feature fixture jobs (.github/workflows/fixtures.yml) run the
// locally-built CLI directly with `--output <file>`, then invoke this script to
// turn a FAILed spec into a non-zero exit so the job (and the PR gate) fails.
//
// Policy (see the "Feature fixtures" section of CLAUDE.md): every spec must
// resolve to PASS, SKIPPED, or — only for features whose designed signal IS a
// warning (recording staleness, screenshot variation) — a deterministic
// WARNING. So a FAIL fails the job; an empty run (no specs discovered —
// usually a mis-pointed --input) also fails, so a silent no-op can't sneak
// through as green.
const fs = require("node:fs");

const resultsPath = process.argv[2];
if (!resultsPath) {
  console.error("usage: check-fixture-results.cjs <output.json>");
  process.exit(2);
}

let data;
try {
  data = JSON.parse(fs.readFileSync(resultsPath, "utf8"));
} catch (err) {
  console.error(`Could not read results at ${resultsPath}: ${err.message}`);
  process.exit(2);
}

const specs = Array.isArray(data.specs) ? data.specs : [];
// A `--shard` slice can be empty when the run has fewer specs than shards.
// That's fine as long as the run had specs: the merge leg gates the whole run
// (ADR 01277).
const shard = data.shard;
if (specs.length === 0 && shard?.runSpecs > 0) {
  const noun = shard.runSpecs === 1 ? "spec" : "specs";
  console.log(
    `Skipped: shard \`${shard.index}/${shard.total}\` got no specs, because the run has ${shard.runSpecs} ${noun}.`
  );
  process.exit(0);
}
if (specs.length === 0) {
  console.error(
    `No specs ran — check the --input path. Results file: ${resultsPath}`
  );
  process.exit(1);
}

const failed = specs.filter((s) => s.result === "FAIL");
if (failed.length > 0) {
  console.error(`${failed.length} spec(s) FAILED:`);
  for (const s of failed) {
    console.error(`  - ${s.specId || s.id || "(unknown spec)"}`);
  }
  process.exit(1);
}

const passed = specs.filter((s) => s.result === "PASS").length;
const skipped = specs.filter((s) => s.result === "SKIPPED").length;

// Opt-in (DD_FIXTURES_REQUIRE_PASS=1): at least one spec must actually PASS.
// Legs whose fixtures are KNOWN to run on that runner (e.g. apps on Windows
// and macOS) set this so an environment regression that silently converts
// every spec to SKIPPED can't read as green — an all-SKIPPED run is only
// acceptable where skipping is the asserted behavior.
if (process.env.DD_FIXTURES_REQUIRE_PASS === "1" && passed === 0) {
  console.error(
    `All ${specs.length} spec(s) were SKIPPED but this leg requires at least one PASS (DD_FIXTURES_REQUIRE_PASS=1). A skip-everything run here means the runner environment regressed — read the skip reasons in ${resultsPath}.`
  );
  process.exit(1);
}

// Opt-in (DD_FIXTURES_REQUIRE_PASS_SPECS=<specId>,<specId>): each named spec
// must PASS. The rule above is met by one PASS anywhere in the bundle, so a
// leg that exists to prove one spec names it here. A skip of that spec then
// fails the job.
const mustPass = (process.env.DD_FIXTURES_REQUIRE_PASS_SPECS || "")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);
const notPassed = mustPass.filter(
  (id) => !specs.some((s) => s.specId === id && s.result === "PASS")
);
if (notPassed.length > 0) {
  console.error(
    `This leg requires these spec(s) to PASS (DD_FIXTURES_REQUIRE_PASS_SPECS), and they skipped or didn't run: ${notPassed.join(", ")}. Read the skip reasons in ${resultsPath}.`
  );
  process.exit(1);
}

console.log(
  `All ${specs.length} spec(s) passed or skipped (${passed} passed, ${skipped} skipped).`
);
process.exit(0);
