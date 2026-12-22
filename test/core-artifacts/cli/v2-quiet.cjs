// Run by v2-deprecation.spec.json's quiet-hides-warning test. Runs the CLI at
// --log-level error and exits 1 if it fails or prints the deprecation warning
// on either stream. runShell's `stdio` regex passes when either stream
// matches, so a negative regex there can't assert "nowhere".
//
//   node test/core-artifacts/cli/v2-quiet.cjs
const { spawnSync } = require("child_process");
const path = require("path");

const root = path.resolve(__dirname, "..", "..", "..");
const r = spawnSync(
  process.execPath,
  [
    path.join(root, "bin", "doc-detective.js"),
    "-i", "test/core-artifacts/guards/v2-shapes.spec.json",
    "--log-level", "error",
    "--output-dir", ".tmp/fixture-v2-deprecation/quiet-out",
  ],
  { cwd: root, encoding: "utf8" }
);
const out = `${r.stdout}${r.stderr}`;
if (r.status !== 0 || out.includes("is deprecated")) {
  console.error(`status ${r.status}\n${out}`);
  process.exit(1);
}
console.log("quiet: no deprecation warning");
