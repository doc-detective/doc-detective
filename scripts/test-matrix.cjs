#!/usr/bin/env node
// The mocha matrix test.yml runs: one cell per (os, node, shard), each stating
// its shard count (ADR 01269). Lives here, not in YAML `include` rules, so the
// layout per OS and the required contexts are unit-tested
// (test/select-platforms.test.js).
//
// Usage: node scripts/test-matrix.cjs '<oses JSON array>' <full-suite: true|false>
// Prints {"include": [...]} for `strategy.matrix: ${{ fromJSON(...) }}`.
//
// Shard counts (ADR 01127, 01269):
//   - windows-latest: 3. Its mocha shards were the longest in the grid.
//   - macos-latest: 2. The 5-slot macOS pool is shared with the iOS legs.
//   - ubuntu-latest node 24: 2 for the full suite, so the release grid is
//     unchanged; 4 on a pull request, where it's the critical path.
//   - ubuntu-latest node 26: 2. The newer LTS line (ADR 01148).

const OSES = ["ubuntu-latest", "windows-latest", "macos-latest"];
const SHARDS = { "windows-latest": 3, "macos-latest": 2 };

function cells(os, node, shards) {
  return Array.from({ length: shards }, (_, i) => ({ os, node, shard: i + 1, shards }));
}

/**
 * @param {{ oses: string[], fullSuite: boolean }} options
 * @returns {{ os: string, node: number, shard: number, shards: number }[]}
 */
function buildMatrix({ oses, fullSuite }) {
  const wanted = Array.isArray(oses) ? oses.filter((os) => OSES.includes(os)) : [];
  // An unusable list runs every OS; Ubuntu always runs, it holds the required contexts.
  const run = new Set(wanted.length === 0 ? OSES : ["ubuntu-latest", ...wanted]);
  const matrix = [];
  for (const os of OSES) {
    if (!run.has(os)) continue;
    matrix.push(...cells(os, 24, os === "ubuntu-latest" ? (fullSuite ? 2 : 4) : SHARDS[os]));
  }
  matrix.push(...cells("ubuntu-latest", 26, 2));
  return matrix;
}

function main() {
  let oses;
  try {
    oses = JSON.parse(process.argv[2] || "");
  } catch {
    oses = undefined;
  }
  const fullSuite = process.argv[3] !== "false";
  process.stdout.write(JSON.stringify({ include: buildMatrix({ oses, fullSuite }) }) + "\n");
}

if (require.main === module) {
  main();
}

module.exports = { buildMatrix, OSES };
