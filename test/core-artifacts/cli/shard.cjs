// `--shard <index>/<total>` permutations (ADR 01275), run by shard.spec.json in
// this directory.
//
//   node test/core-artifacts/cli/shard.cjs <case>
//
// Each case sets up .tmp/fixture-shard/<case>/, outside test/core-artifacts/ so
// its files never run as fixtures themselves: five main specs under docs/ and a
// beforeAll spec named in config.json. It then runs the real CLI there and
// checks exit codes, stderr, and the results JSON. Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const CLI = path.join(ROOT, "bin", "doc-detective.js");
const MAIN = ["a", "b", "c", "d", "e"];

function setup(name, { failing = false } = {}) {
  const dir = path.join(ROOT, ".tmp", "fixture-shard", name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
  const spec = (specId) => JSON.stringify({ specId, tests: [{ steps: [{ runShell: "echo ok" }] }] });
  for (const id of MAIN) fs.writeFileSync(path.join(dir, "docs", `${id}.spec.json`), spec(id));
  if (failing) {
    const fail = { specId: "f", tests: [{ steps: [{ runShell: "exit 1" }] }] };
    fs.writeFileSync(path.join(dir, "docs", "f.spec.json"), JSON.stringify(fail));
  }
  fs.writeFileSync(path.join(dir, "setup.spec.json"), spec("setup"));
  fs.writeFileSync(
    path.join(dir, "config.json"),
    JSON.stringify({ input: "docs", beforeAll: ["setup.spec.json"], telemetry: { send: false }, autoUpdate: false })
  );
  return dir;
}

function cli(dir, args, env = {}) {
  // Flags after args, so a leading `merge` stays the subcommand.
  const r = spawnSync(process.execPath, [CLI, ...args, "-c", "config.json", "--output-dir", "out"], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", ...env },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const problems = [];
const check = (ok, message) => {
  if (!ok) problems.push(message);
};

// Every shard of 3, each writing its results into results/.
// `envOf(index)` adds environment variables to one shard's run.
function runShards(dir, envOf = () => ({})) {
  fs.mkdirSync(path.join(dir, "results"));
  for (let index = 1; index <= 3; index++) {
    cli(dir, ["--shard", `${index}/3`, "-o", path.join("results", `shard-${index}.json`)], envOf(index));
  }
}

const cases = {
  // Every shard of 3 runs setup; together they run each main spec once.
  partition() {
    const dir = setup("partition");
    // Digest each file as written, before any shard runs: runKey hashes each
    // key with the SHA-256 of its file's text.
    const sha = (text) => require("crypto").createHash("sha256").update(text).digest("hex");
    const pairs = MAIN.map((id) => [`docs/${id}.spec.json#${id}`, sha(fs.readFileSync(path.join(dir, "docs", `${id}.spec.json`), "utf8"))]);
    const ran = [];
    const keys = [];
    const runKeys = new Set();
    for (let index = 1; index <= 3; index++) {
      const output = `results-${index}.json`;
      const r = cli(dir, ["--shard", `${index}/3`, "-o", output]);
      check(r.status === 0, `shard ${index}/3 exited ${r.status}: ${r.stderr}`);
      const results = JSON.parse(fs.readFileSync(path.join(dir, output), "utf8"));
      const ids = results.specs.map((s) => s.specId);
      check(ids.includes("setup"), `shard ${index}/3 didn't run setup: ${ids}`);
      const main = ids.filter((id) => id !== "setup");
      const { specKeys, specDigests, runKey, configKey, ...counts } = results.shard;
      check(
        JSON.stringify(counts) === JSON.stringify({ index, total: 3, specs: main.length, runSpecs: 5 }),
        `shard ${index}/3 reported ${JSON.stringify(results.shard)}`
      );
      keys.push(...specKeys);
      runKeys.add(runKey);
      check(r.stderr.includes(`Shard \`${index}/3\`: running ${main.length} of 5 specs.`), `shard ${index}/3 stderr: ${r.stderr}`);
      ran.push(...main);
    }
    check(JSON.stringify([...ran].sort()) === JSON.stringify(MAIN), `shards ran ${ran}, not each of ${MAIN} once`);
    // Keys name each spec by its cwd-relative file; every shard shares one runKey.
    const expected = MAIN.map((id) => `docs/${id}.spec.json#${id}`);
    check(JSON.stringify([...keys].sort()) === JSON.stringify(expected), `shards keyed ${keys}, not ${expected}`);
    // Sorted by key, then digest, as `shardRunKey` sorts them before hashing.
    const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    pairs.sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]));
    const hash = sha(JSON.stringify(pairs));
    check(runKeys.size === 1 && runKeys.has(hash), `shards reported runKeys ${[...runKeys]}, not ${hash}`);
  },
  // More shards than specs: the extra shard runs nothing and exits 0.
  empty() {
    const dir = setup("empty");
    const r = cli(dir, ["--shard", "6/6", "-o", "results.json"]);
    check(r.status === 0, `--shard 6/6 exited ${r.status}: ${r.stderr}`);
    check(
      r.stderr.includes("Skipped: shard `6/6` got no specs, because the run has 5 specs for 6 shards."),
      `--shard 6/6 stderr: ${r.stderr}`
    );
    const results = JSON.parse(fs.readFileSync(path.join(dir, "results.json"), "utf8"));
    check(results.specs.length === 0, `--shard 6/6 ran ${results.specs.map((s) => s.specId)}`);
  },
  // `merge` (ADR 01276) combines a folder of shard results into one.
  merge() {
    const dir = setup("merge");
    runShards(dir);
    const r = cli(dir, ["merge", "results", "--output", "merged.json"]);
    check(r.status === 0, `merge exited ${r.status}: ${r.stderr}`);
    check(r.stderr.includes("Merged 3 of 3 shards: 8 specs, 8 passed."), `merge stderr: ${r.stderr}`);
    const merged = JSON.parse(fs.readFileSync(path.join(dir, "merged.json"), "utf8"));
    check(
      JSON.stringify(merged.shards) === JSON.stringify({ total: 3, merged: [1, 2, 3], runSpecs: 5 }),
      `merge reported shards ${JSON.stringify(merged.shards)}`
    );
    const main = merged.specs.map((s) => s.specId).filter((id) => id !== "setup");
    check(JSON.stringify([...main].sort()) === JSON.stringify(MAIN), `merged results hold ${main}, not each of ${MAIN} once`);
    check(merged.specs.every((s) => [1, 2, 3].includes(s.shardIndex)), "a merged spec has no `shardIndex`");
  },
  // A shard that never wrote results makes the merge exit 2, writing nothing.
  "merge-missing"() {
    const dir = setup("merge-missing");
    runShards(dir);
    fs.rmSync(path.join(dir, "results", "shard-2.json"));
    const r = cli(dir, ["merge", "results", "--output", "merged.json"]);
    check(r.status === 2, `merge without shard 2 exited ${r.status}`);
    check(r.stderr.includes("Couldn't merge results: shard `2/3` is missing."), `merge stderr: ${r.stderr}`);
    check(!fs.existsSync(path.join(dir, "merged.json")), "merge wrote results without shard 2");
  },
  // A shard run with a different config can't merge.
  "merge-config"() {
    const dir = setup("merge-config");
    runShards(dir, (index) => (index === 2 ? { DOC_DETECTIVE_CONFIG: JSON.stringify({ retries: 2 }) } : {}));
    const r = cli(dir, ["merge", "results", "--output", "merged.json"]);
    check(r.status === 2, `merge with a mixed config exited ${r.status}`);
    check(
      r.stderr.includes("ran with different configs. Run every shard with the same config."),
      `merge stderr: ${r.stderr}`
    );
    check(!fs.existsSync(path.join(dir, "merged.json")), "merge wrote results from a mixed config");
  },
  // A failing spec in any shard makes the merge exit 1.
  "merge-fail"() {
    const dir = setup("merge-fail", { failing: true });
    runShards(dir);
    const r = cli(dir, ["merge", "results"]);
    check(r.status === 1, `merge with a failing spec exited ${r.status}: ${r.stderr}`);
    check(r.stderr.includes("1 failed."), `merge stderr: ${r.stderr}`);
  },
  // An index above its total is a usage error.
  "out-of-range"() {
    const dir = setup("out-of-range");
    const r = cli(dir, ["--shard", "5/4"]);
    check(r.status === 2, `--shard 5/4 exited ${r.status}`);
    check(
      r.stderr.includes("error: option '--shard <index/total>' argument '5/4' is invalid. Expected an index from 1 to 4."),
      `--shard 5/4 stderr: ${r.stderr}`
    );
  },
};

const name = process.argv[2];
if (!cases[name]) {
  console.error(`Couldn't find case \`${name}\`. Use one of: ${Object.keys(cases).join(", ")}.`);
  process.exit(1);
}
cases[name]();
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${name}: ok`);
