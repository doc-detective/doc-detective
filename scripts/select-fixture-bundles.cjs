#!/usr/bin/env node
// Computes the fixture matrix the PR gate should run for a change set (see
// .github/workflows/fixtures.yml and ADR 01055). This is the SINGLE SOURCE OF
// TRUTH for the bundle definitions and OSes — fixtures.yml builds its matrices
// from this script's `--legs-ios` / `--legs-rest` output via fromJSON, so there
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

const fs = require("fs");
const path = require("path");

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
      "cleanup", "include-steps"],
    // Slowest legs run ~30 min (ADR 01249).
    timeout: 45,
  },
  { name: "recording", dirs: ["recording"] },
  // Spec-file shard (ADR 01126). Recordings serialize on one display mutex
  // inside a run, so the group's only parallelism is a second runner. This
  // job takes the listed specs; "recording" takes every OTHER entry in the
  // dir, read from disk at matrix time, so a new spec lands there with no
  // edit here. The split balances CI timings (~250 s per job on Windows and
  // macOS; recording-permutations alone is ~165 s). A shard owns no dir, so
  // the one-bundle-per-dir guard and dir-based narrowing are unchanged, and
  // selectMatrix runs it whenever its owner runs.
  {
    name: "recording-2",
    dirs: [],
    shardOf: "recording",
    specs: [
      "above-variation.spec.json",
      "annotate-timeout.spec.json",
      "recording-permutations.spec.json",
      "screen-overlap.spec.json",
      "stale-headless.spec.json",
    ],
  },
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
  const entry = { name: b.name, input: inputPaths(b).join(",") };
  if (b.timeout) entry.timeout = b.timeout;
  if (b.android) entry.android = true;
  if (b.prebootIos) entry.prebootIos = true;
  if (b.wdaFirstUse) entry.wdaFirstUse = true;
  return entry;
}

// A bundle's --input paths: its group dirs, except that a dir with shards is
// listed entry by entry minus the specs its shards claim, and a shard lists
// its claimed specs inside its owner's dir.
//
// Listing entries keeps discovery equivalent to passing the dir: doc-detective
// runs explicit files through the same isValidSourceFile filter (extension +
// spec validation) as files it finds in a dir, and a subdirectory entry stays
// a dir input, discovered recursively as before. Two exceptions mirror what
// dir discovery skips or should: anything under node_modules, and dotfiles and
// dot-dirs (.DS_Store, a local run's .doc-detective/ reports).
/**
 * The entry names of a group dir a sharded owner forwards as inputs.
 * @param {string} groupPath - absolute path of the group dir
 * @param {Set<string>} claimed - spec names its shards take
 * @returns {string[]}
 */
function listedEntries(groupPath, claimed) {
  return fs
    .readdirSync(groupPath)
    .filter((name) => !name.startsWith(".") && name !== "node_modules" && !claimed.has(name))
    .sort();
}

function inputPaths(b) {
  const at = (dir, name) => `test/core-artifacts/${dir}/${name}`;
  if (b.shardOf) {
    const owner = BUNDLES.find((o) => o.name === b.shardOf);
    if (!owner) throw new Error(`shard ${b.name}: no bundle named "${b.shardOf}"`);
    // A shard's owner has exactly one dir (asserted in select-fixture-bundles-shards.test.js).
    const dir = owner.dirs[0];
    return b.specs.map((s) => at(dir, s));
  }
  const claimed = new Set(
    BUNDLES.filter((s) => s.shardOf === b.name).flatMap((s) => s.specs)
  );
  if (claimed.size === 0) return b.dirs.map((d) => `test/core-artifacts/${d}`);
  return b.dirs.flatMap((d) =>
    listedEntries(path.join(__dirname, "..", "test", "core-artifacts", d), claimed).map(
      (name) => at(d, name)
    )
  );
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
  return BUNDLES.filter(
    (b) => keep === null || keep.has(b.name) || keep.has(b.shardOf)
  ).map(toMatrixEntry);
}

// The runner OSes every bundle runs on.
const OSES = ["ubuntu-latest", "windows-latest", "macos-latest"];

// On a pull request `general`, the slowest leg, runs as two (ADR 01269). Its
// dirs are packed into halves by fixture file count, a proxy for run time;
// refresh from leg timings if the halves drift apart.
//
// The first half keeps the name `general`, and always holds the dirs whose
// specs use runCode. fixtures.yml keys the runCode toolchain setup and the
// required runCode PASS list on `bundle.name == 'general'`, so those guards
// keep applying to exactly the specs that need them. The other half is
// `general-2`.
const GENERAL_PINNED = ["process", "cli"];
function splitGeneral(entry) {
  const bundle = BUNDLES.find((b) => b.name === "general");
  const size = (d) => {
    const dir = path.join(__dirname, "..", "test", "core-artifacts", d);
    return fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).length : 1;
  };
  const pinned = bundle.dirs.filter((d) => GENERAL_PINNED.includes(d));
  const halves = [
    { dirs: [...pinned], weight: pinned.reduce((sum, d) => sum + size(d), 0) },
    { dirs: [], weight: 0 },
  ];
  const order = bundle.dirs
    .filter((d) => !GENERAL_PINNED.includes(d))
    .sort((a, b) => size(b) - size(a) || a.localeCompare(b));
  for (const d of order) {
    const light = halves[0].weight <= halves[1].weight ? halves[0] : halves[1];
    light.dirs.push(d);
    light.weight += size(d);
  }
  return halves.map((h, i) => ({
    ...entry,
    name: i === 0 ? "general" : "general-2",
    input: bundle.dirs.filter((d) => h.dirs.includes(d)).map((d) => `test/core-artifacts/${d}`).join(","),
  }));
}

/**
 * The OS x bundle legs for a change set, split in two (ADR 01109). `ios` holds
 * the macOS legs of the prebootIos bundles, the gate's critical path. fixtures.yml
 * queues them before `rest` so they aren't waiting on macOS slots held by
 * shorter legs.
 *
 * Options (ADR 01269), all off by default so the release gate keeps the grid:
 * `oses` limits the OSes (empty or unknown → every OS), `ios: false` drops the
 * macOS legs of the prebootIos bundles, and `split` runs `general` as two legs.
 * @param {string[]} changedFiles
 * @param {{oses?: string[], ios?: boolean, split?: boolean}} [options]
 * @returns {{ios: {os: string, bundle: object}[], rest: {os: string, bundle: object}[]}}
 */
function selectLegs(changedFiles, options = {}) {
  let matrix = selectMatrix(changedFiles);
  if (options.split) matrix = matrix.flatMap((b) => (b.name === "general" ? splitGeneral(b) : [b]));
  const wanted = (options.oses || []).filter((os) => OSES.includes(os));
  const oses = wanted.length > 0 ? OSES.filter((os) => wanted.includes(os)) : OSES;
  const legs = oses.flatMap((os) => matrix.map((bundle) => ({ os, bundle })));
  const first = (l) => l.os === "macos-latest" && l.bundle.prebootIos === true;
  const ios = options.ios === false ? [] : legs.filter(first);
  return { ios, rest: legs.filter((l) => !first(l)) };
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
  const mode = process.argv.includes("--legs-ios")
    ? "legs-ios"
    : process.argv.includes("--legs-rest")
    ? "legs-rest"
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
    // --legs-ios / --legs-rest: a single-line {"include": [...]} matrix.
    // --android-legs: "true"/"false" for the KVM-leg `if:` guards.
    // Default: comma names, for humans and any name-only consumer.
    const out =
      mode === "legs-ios" || mode === "legs-rest"
        ? JSON.stringify({ include: selectLegs(files, options)[mode === "legs-ios" ? "ios" : "rest"] })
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
  listedEntries,
  selectBundles,
  selectMatrix,
  androidLegsRelevant,
  selectLegs,
  toMatrixEntry,
  BUNDLES,
  OSES,
};
