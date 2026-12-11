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

function setup(name) {
  const dir = path.join(ROOT, ".tmp", "fixture-shard", name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
  const spec = (specId) => JSON.stringify({ specId, tests: [{ steps: [{ runShell: "echo ok" }] }] });
  for (const id of MAIN) fs.writeFileSync(path.join(dir, "docs", `${id}.spec.json`), spec(id));
  fs.writeFileSync(path.join(dir, "setup.spec.json"), spec("setup"));
  fs.writeFileSync(
    path.join(dir, "config.json"),
    JSON.stringify({ input: "docs", beforeAll: ["setup.spec.json"], telemetry: { send: false }, autoUpdate: false })
  );
  return dir;
}

function cli(dir, args) {
  const r = spawnSync(process.execPath, [CLI, "-c", "config.json", "--output-dir", "out", ...args], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const problems = [];
const check = (ok, message) => {
  if (!ok) problems.push(message);
};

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
      const { specKeys, specDigests, runKey, ...counts } = results.shard;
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
