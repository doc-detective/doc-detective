// Decides whether a pull request's change set needs the test matrix.
//
// This list used to be the `paths:` filter on .github/workflows/npm-test.yaml.
// It moved here because a path-filtered workflow never reports its checks, and
// the `main` ruleset REQUIRED four of them (`test / Test (ubuntu-latest, node
// 24, shard 1|2)` and the coverage ratchets). A docs-only PR therefore
// blocked forever with nothing failing. The workflow now always runs and asks
// this script what to do. See adrs/01103-required-test-contexts-report-on-every-pull-request.md.
//
// Sibling of scripts/select-fixture-bundles.cjs, and it fails safe the same
// way: anything unusable (no PR context, a `gh api` blip, an empty list) means
// RUN the matrix. Under-running is a correctness risk; over-running costs time.

// Prefix match for a directory entry, exact match for a single file. Mirrors
// how GitHub's `paths:` globs behaved, which is what this replaces.
const CODE_PATH_PREFIXES = [
  "src/",
  "test/",
  "bin/",
  "scripts/",
  // Local composite actions are part of how every matrix cell sets itself up.
  // test.yml runs ./.github/actions/dd-cache, so an action-only change must be
  // exercised. The old `paths:` filter missed this.
  ".github/actions/",
];

// Deliberately NOT here: `adrs/`, `docs/`, `README.md`, and the repo's other
// prose. They cannot change what the suite does, and listing them would mean
// every documentation change pays for the full matrix again, which is the cost
// this selector exists to avoid. A change that only LOOKS like prose but alters
// behavior belongs in one of the paths above.

const CODE_PATH_FILES = [
  "coverage-thresholds.json",
  "package.json",
  "package-lock.json",
  // Mocha's runner config governs how the whole suite executes (timeouts,
  // hooks), so a change to it must re-run the matrix.
  ".mocharc.yml",
  ".github/workflows/npm-test.yaml",
  ".github/workflows/test.yml",
  // The fixture matrix is half the PR gate; a change to it must run it.
  ".github/workflows/fixtures.yml",
];

function isCodePath(file) {
  const normalized = String(file || "").trim().replace(/\\/g, "/");
  if (normalized.length === 0) return false;
  if (CODE_PATH_FILES.includes(normalized)) return true;
  return CODE_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

// true when the matrix must run. An empty or whitespace-only change set reads as
// "we could not tell", not as "nothing changed", so it returns true.
function codePathsChanged(files) {
  if (!Array.isArray(files)) return true;
  const usable = files
    .map((f) => String(f || "").trim())
    .filter((f) => f.length > 0);
  if (usable.length === 0) return true;
  return usable.some(isCodePath);
}

// Platforms a pull request runs beyond Ubuntu (ADR 01269). A label opts in
// explicitly; a changed path whose name contains a platform word opts in
// automatically. Words match whole tokens of the path (split on separators and
// camelCase), so `iosSimulator.ts` and `apps-ios/` match and `scenarios` doesn't.
const OS_ORDER = ["ubuntu-latest", "windows-latest", "macos-latest"];
const PLATFORMS = {
  windows: { label: "ci:windows", words: ["windows", "win32", "powershell", "pwsh"], oses: ["windows-latest"] },
  macos: { label: "ci:macos", words: ["macos", "darwin", "mac"], oses: ["macos-latest"] },
  ios: { label: "ci:ios", words: ["ios", "xcuitest", "wda", "simulator", "xcode"], oses: ["macos-latest"] },
  android: { label: "ci:android", words: ["android", "uiautomator", "uiautomator2", "adb", "avd", "emulator"], oses: [] },
};
const ALL_PLATFORMS_LABEL = "ci:all-os";

function pathTokens(file) {
  return String(file)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function platformsInPath(file) {
  const tokens = new Set(pathTokens(file));
  const hits = Object.keys(PLATFORMS).filter((p) => PLATFORMS[p].words.some((w) => tokens.has(w)));
  if (/\.ps1$/i.test(String(file))) hits.push("windows");
  return hits;
}

/**
 * Which OSes, and whether the iOS and Android fixture legs, a PR runs. Ubuntu
 * always. An unknown change set runs everything: under-running is the risk.
 * @param {string[]} files
 * @param {string[]} labels
 * @returns {{ oses: string[], ios: boolean, android: boolean }}
 */
function selectOses(files, labels) {
  const usable = Array.isArray(files) ? files.map((f) => String(f || "").trim()).filter(Boolean) : [];
  const names = new Set((Array.isArray(labels) ? labels : []).map((l) => String(l).trim()));
  if (usable.length === 0 || names.has(ALL_PLATFORMS_LABEL))
    return { oses: [...OS_ORDER], ios: true, android: true };
  const on = new Set(Object.keys(PLATFORMS).filter((p) => names.has(PLATFORMS[p].label)));
  for (const f of usable) for (const p of platformsInPath(f)) on.add(p);
  const oses = new Set(["ubuntu-latest"]);
  for (const p of on) for (const os of PLATFORMS[p].oses) oses.add(os);
  return { oses: OS_ORDER.filter((os) => oses.has(os)), ios: on.has("ios"), android: on.has("android") };
}

// stdin: the changed files. env LABELS: the PR's labels, comma-separated.
// `--json` prints {code, oses, ios, android}; without it, the bare boolean the
// first version of the `changes` job read.
function main() {
  let input = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    input += chunk;
  });
  process.stdin.on("end", () => {
    const files = input.split(/\r?\n/);
    const code = codePathsChanged(files);
    if (!process.argv.includes("--json")) {
      process.stdout.write(String(code) + "\n");
      return;
    }
    const labels = String(process.env.LABELS || "").split(",");
    process.stdout.write(JSON.stringify({ code, ...selectOses(files, labels) }) + "\n");
  });
}

if (require.main === module) {
  main();
}

module.exports = {
  codePathsChanged,
  isCodePath,
  selectOses,
  PLATFORMS,
  CODE_PATH_PREFIXES,
  CODE_PATH_FILES,
};
