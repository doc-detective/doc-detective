#!/usr/bin/env node
// Computes the fixture matrix the PR gate should run for a change set (see
// .github/workflows/fixtures.yml and ADR 01055). This is the SINGLE SOURCE OF
// TRUTH for the bundle definitions and OSes — fixtures.yml builds its matrices
// from this script's `--legs-ios` / `--legs-rest` / `--legs-shards` /
// `--legs-merges` output via fromJSON, so there
// is no second copy to drift.
//
// Deliberately conservative: the ONLY narrowing case is a change set confined
// entirely to fixture GROUP directories — then only the bundles owning the
// touched groups run. Anything else (product code, scripts, workflows, shared
// fixture infra like env / config.groups.json / the mocha-owned ordering+output
// dirs, or an empty list) selects ALL bundles, so a mapping gap can never
// silently skip coverage.
//
// Zero runtime dependencies on purpose: the CI `select` job runs this straight
// from a checkout, before any npm install.

// One entry per fixture bundle, in matrix order. `dirs` are the fixture group
// directories under test/core-artifacts/; the CI-only attributes (timeout,
// android, prebootIos) travel with each bundle into the matrix.
const BUNDLES = [
  // The fast groups share one job per OS (ADR 01113): each job pays ~3-4 min
  // of setup, more than these groups' fixtures take, and every extra macOS
  // job competes with the iOS legs for the 5-slot macOS pool.
  {
    name: "general",
    dirs: ["navigation", "capture", "interactions", "routing", "http", "guards",
      "reporters", "cli", "process", "sessions", "detection", "emulation", "gherkin", "matrix", "audit",
      "cleanup", "include-steps", "widget", "semantic"],
    // Unsplit macOS legs run 41 min or more (ADR 01249).
    timeout: 45,
    // Under `--split` (pull requests and releases), two shards (ADR 01277).
    splitShards: 2,
  },
  // Sharded (ADR 01277): recordings serialize on one display mutex inside a
  // run, so the group's only parallelism is more runners. Each shard leg runs
  // the whole dir with `--shard <i>/<n>`, and a merge leg per OS gives the
  // verdict. A macOS shard with the narration fixtures (ADR 01311) runs past
  // the default 20 minutes: the voice holds after each spoken line.
  { name: "recording", dirs: ["recording"], shards: 2, timeout: 35 },
  // Downloads every pinned runCode toolchain (ADR 01260), about 2 GB cold.
  // fixtures.yml caches them by the pins file, so a warm leg is quick.
  { name: "toolchains", dirs: ["toolchains"], timeout: 60 },
  { name: "apps", dirs: ["apps"], timeout: 30 },
  { name: "android-skip", dirs: ["apps-android", "mobile-web-android"], android: true },
  // prebootIos is load-bearing beyond the simulator pre-boot: fixtures.yml
  // gates its "Prebuild WebDriverAgent" (install ios) step on it, AND the
  // workflow runs the doc-detective action with `ios: 'false'` (the action's
  // own WDA cache is retired in favor of the managed prebuild). A new
  // iOS-flavored bundle added WITHOUT prebootIos gets neither — every run
  // would pay the ~10-minute in-session WDA compile and likely blow the
  // default 20-minute timeout.
  { name: "apps-ios", dirs: ["apps-ios"], timeout: 55, prebootIos: true },
  // wdaFirstUse (ADR 01214): this leg restores and prebuilds no WebDriverAgent,
  // so its run builds one on first use. apps-ios keeps the prebuild, and so
  // covers a run that finds a cached build.
  {
    name: "mobile-web-ios",
    dirs: ["mobile-web-ios"],
    timeout: 55,
    prebootIos: true,
    wdaFirstUse: true,
  },
];

const GROUP_TO_BUNDLE = new Map();
for (const bundle of BUNDLES)
  for (const dir of bundle.dirs) GROUP_TO_BUNDLE.set(dir, bundle.name);

// The matrix object fixtures.yml consumes: `input` is the comma-joined
// --input value (the action passes it verbatim to `--input`, which splits on
// commas); the optional CI attributes are included only when set.
function toMatrixEntry(b) {
  const entry = { name: b.name, input: b.dirs.map((d) => `test/core-artifacts/${d}`).join(",") };
  if (b.timeout) entry.timeout = b.timeout;
  if (b.android) entry.android = true;
  if (b.prebootIos) entry.prebootIos = true;
  if (b.wdaFirstUse) entry.wdaFirstUse = true;
  return entry;
}

/**
 * Bundle NAMES to run for a change set: "all", or a comma-joined subset in
 * matrix order. (Kept for readability/tests; selectMatrix drives CI.)
 * @param {string[]} changedFiles
 * @returns {string}
 */
function selectBundles(changedFiles) {
  const names = selectedNames(changedFiles);
  return names === null ? "all" : names.join(",");
}

/**
 * The matrix (array of bundle objects) to run for a change set. Not narrowable
 * → every bundle. Never empty.
 * @param {string[]} changedFiles
 * @returns {object[]}
 */
function selectMatrix(changedFiles) {
  const names = selectedNames(changedFiles);
  const keep = names === null ? null : new Set(names);
  return BUNDLES.filter((b) => keep === null || keep.has(b.name)).map(toMatrixEntry);
}

// The runner OSes every bundle runs on.
const OSES = ["ubuntu-latest", "windows-latest", "macos-latest"];

/**
 * The OS x bundle legs for a change set. `ios` holds the macOS legs of the
 * prebootIos bundles, the gate's critical path (ADR 01109): fixtures.yml queues
 * them before the others. A sharded bundle (ADR 01277) has no leg in `ios` or
 * `rest`: it runs as `shards` legs, `{os, bundle, shard: "<i>/<n>"}`, and one
 * `merges` leg per OS, `{os, bundle}`. The Action pairs them by the matrix
 * minus `shard`, so a merge leg's bundle is exactly its shards' bundle.
 *
 * Options (ADR 01269), all off by default so the release gate keeps the grid:
 * `oses` limits the OSes (empty or unknown → every OS), `ios: false` drops the
 * macOS legs of the prebootIos bundles, and `split` shards the bundles that
 * shard only when the caller asks (`splitShards`).
 * @param {string[]} changedFiles
 * @param {{oses?: string[], ios?: boolean, split?: boolean}} [options]
 */
function selectLegs(changedFiles, options = {}) {
  const shardCount = (bundle) => {
    const b = BUNDLES.find((x) => x.name === bundle.name);
    return b.shards || (options.split && b.splitShards) || 0;
  };
  const wanted = (options.oses || []).filter((os) => OSES.includes(os));
  const oses = wanted.length > 0 ? OSES.filter((os) => wanted.includes(os)) : OSES;
  const legs = oses.flatMap((os) => selectMatrix(changedFiles).map((bundle) => ({ os, bundle })));
  const whole = legs.filter((l) => !shardCount(l.bundle));
  const merges = legs.filter((l) => shardCount(l.bundle));
  const shards = merges.flatMap((l) => {
    const n = shardCount(l.bundle);
    return Array.from({ length: n }, (_, i) => ({ ...l, shard: `${i + 1}/${n}` }));
  });
  const first = (l) => l.os === "macos-latest" && l.bundle.prebootIos === true;
  const ios = options.ios === false ? [] : whole.filter(first);
  return { ios, rest: whole.filter((l) => !first(l)), shards, merges };
}

// Returns the selected bundle names in matrix order, or null meaning "not
// narrowable → all bundles". Null (not an empty array) is the all-signal so an
// empty change set and a fully-confined-but-unmatched set stay distinct.
function selectedNames(changedFiles) {
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) return null;
  const touched = new Set();
  for (const raw of changedFiles) {
    const file = String(raw).replace(/\\/g, "/");
    const match = file.match(/^test\/core-artifacts\/([^/]+)\//);
    const bundle = match && GROUP_TO_BUNDLE.get(match[1]);
    if (!bundle) return null; // outside a known group dir → run everything
    touched.add(bundle);
  }
  return BUNDLES.filter((b) => touched.has(b.name)).map((b) => b.name);
}

// Groups whose fixtures exercise android surfaces; changes there always keep
// the heavy KVM legs on.
const ANDROID_GROUPS = new Set(["apps-android", "mobile-web-android"]);

// A file is "android-safe" when it demonstrably cannot change what the KVM
// legs (fixtures-android-reuse/-managed/-action) execute: fixture specs of
// NON-android groups, files consumed only by the mocha suite (test/<name>.
// test.js — the fixture jobs never load them), and prose (docs/, adrs/, *.md).
// Everything else — product code, scripts, workflows, package manifests, the
// test servers (hit from INSIDE the emulator via 10.0.2.2), shared fixture
// infra — is android-relevant.
function isAndroidSafe(file) {
  const groupMatch = file.match(/^test\/core-artifacts\/([^/]+)\//);
  if (groupMatch)
    return GROUP_TO_BUNDLE.has(groupMatch[1]) && !ANDROID_GROUPS.has(groupMatch[1]);
  if (/^test\/[^/]+\.test\.js$/.test(file)) return true;
  if (/^(docs|adrs)\//.test(file)) return true;
  if (/\.md$/i.test(file)) return true;
  return false;
}

/**
 * Whether the heavy android KVM legs must run for this change set. Fail-safe:
 * empty/unknown sets are relevant (the legs run).
 * @param {string[]} changedFiles
 * @returns {boolean}
 */
function androidLegsRelevant(changedFiles) {
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) return true;
  return !changedFiles.every((raw) =>
    isAndroidSafe(String(raw).replace(/\\/g, "/"))
  );
}

function main() {
  const LEGS = { "--legs-ios": "ios", "--legs-rest": "rest", "--legs-shards": "shards", "--legs-merges": "merges" };
  const legsFlag = Object.keys(LEGS).find((f) => process.argv.includes(f));
  const mode = legsFlag
    ? "legs"
    : process.argv.includes("--android-legs")
    ? "android"
    : "names";
  const at = process.argv.indexOf("--oses");
  const options = {
    oses: at > 0 ? String(process.argv[at + 1] || "").split(",").map((s) => s.trim()) : [],
    ios: !process.argv.includes("--no-ios"),
    split: process.argv.includes("--split"),
  };
  let input = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => (input += d));
  process.stdin.on("end", () => {
    const files = input
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    // --legs-ios / --legs-rest / --legs-shards / --legs-merges: a
    // single-line {"include": [...]} matrix.
    // --android-legs: "true"/"false" for the KVM-leg `if:` guards.
    // Default: comma names, for humans and any name-only consumer.
    const out =
      mode === "legs"
        ? JSON.stringify({ include: selectLegs(files, options)[LEGS[legsFlag]] })
        : mode === "android"
        ? String(androidLegsRelevant(files))
        : selectBundles(files);
    process.stdout.write(out + "\n");
  });
}

if (require.main === module) {
  main();
}

module.exports = {
  selectBundles,
  selectMatrix,
  androidLegsRelevant,
  selectLegs,
  toMatrixEntry,
  BUNDLES,
  OSES,
};
