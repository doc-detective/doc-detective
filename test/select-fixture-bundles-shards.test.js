import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { selectLegs, selectMatrix, BUNDLES, OSES } = require("../scripts/select-fixture-bundles.cjs");

// Sharded bundles (ADR 01277): a heavy bundle runs as `--shard i/n` legs over
// its whole input, then one merge leg per OS. The Action pairs a merge leg
// with its shards by the matrix minus `shard`, so the two must match exactly.
const SCRIPT = path.join(process.cwd(), "scripts", "select-fixture-bundles.cjs");
const key = (l) => `${l.os}|${l.bundle.name}`;

describe("select-fixture-bundles sharded bundles (ADR 01277)", function () {
  it("has no hand-made spec-file shards left", function () {
    assert.ok(!BUNDLES.some((b) => b.shardOf || b.specs), "no bundle claims spec files");
    assert.ok(!BUNDLES.some((b) => b.name === "recording-2"));
  });

  it("runs recording as two shards and one merge leg per OS", function () {
    const { rest, shards, merges } = selectLegs(["src/core/utils.ts"]);
    for (const os of OSES) {
      const mine = shards.filter((l) => l.os === os && l.bundle.name === "recording");
      assert.deepEqual(mine.map((l) => l.shard), ["1/2", "2/2"]);
      assert.equal(merges.filter((l) => l.os === os && l.bundle.name === "recording").length, 1);
    }
    assert.ok(!rest.some((l) => l.bundle.name === "recording"), "no unsharded recording leg");
  });

  it("gives recording shards more than the default 20 minutes", function () {
    // A macOS shard with the narration fixtures runs past 20 minutes.
    const { shards } = selectLegs(["src/core/utils.ts"]);
    for (const l of shards.filter((s) => s.bundle.name === "recording")) {
      assert.equal(l.bundle.timeout, 35, `${key(l)} ${l.shard}`);
    }
  });

  it("gives every shard the bundle's whole input, equal to its merge leg's bundle", function () {
    const { shards, merges } = selectLegs(["src/core/utils.ts"], { split: true });
    const whole = Object.fromEntries(selectMatrix(["src/core/utils.ts"]).map((b) => [b.name, b]));
    for (const shard of shards) {
      assert.deepEqual(shard.bundle, whole[shard.bundle.name]);
      const merge = merges.find((m) => m.os === shard.os && m.bundle.name === shard.bundle.name);
      assert.deepEqual(merge, { os: shard.os, bundle: shard.bundle });
    }
    assert.equal(whole.recording.input, "test/core-artifacts/recording");
  });

  it("shards general only under --split", function () {
    const names = (legs) => [...new Set(legs.map(key))].sort();
    const off = selectLegs(["src/a.ts"], { oses: ["ubuntu-latest"] });
    assert.ok(off.rest.some((l) => l.bundle.name === "general"));
    assert.ok(!off.shards.some((l) => l.bundle.name === "general"));
    const on = selectLegs(["src/a.ts"], { oses: ["ubuntu-latest"], split: true });
    assert.ok(!on.rest.some((l) => l.bundle.name === "general"));
    assert.deepEqual(
      on.shards.filter((l) => l.bundle.name === "general").map((l) => l.shard),
      ["1/2", "2/2"]
    );
    assert.deepEqual(names(on.merges), ["ubuntu-latest|general", "ubuntu-latest|recording"]);
  });

  it("covers the release grid once: unsharded legs plus merge legs", function () {
    const { ios, rest, merges } = selectLegs(["src/core/utils.ts"]);
    const grid = OSES.flatMap((os) => selectMatrix(["src/core/utils.ts"]).map((b) => `${os}|${b.name}`));
    assert.deepEqual([...ios, ...rest, ...merges].map(key).sort(), grid.sort());
  });

  it("narrows to the sharded bundle's legs when only its group changes", function () {
    const { ios, rest, shards, merges } = selectLegs(["test/core-artifacts/recording/x.spec.json"]);
    assert.deepEqual([...ios, ...rest], []);
    assert.equal(shards.length, OSES.length * 2);
    assert.equal(merges.length, OSES.length);
  });

  it("emits the shard and merge lists on the command line", function () {
    const run = (...args) =>
      JSON.parse(
        spawnSync(process.execPath, [SCRIPT, ...args], { input: "src/a.ts\n", encoding: "utf8" }).stdout
      ).include;
    const shards = run("--legs-shards", "--oses", "ubuntu-latest", "--split");
    assert.deepEqual(
      shards.map((l) => `${l.bundle.name} ${l.shard}`),
      ["general 1/2", "general 2/2", "recording 1/2", "recording 2/2"]
    );
    const merges = run("--legs-merges", "--oses", "ubuntu-latest");
    assert.deepEqual(merges.map(key), ["ubuntu-latest|recording"]);
  });
});
