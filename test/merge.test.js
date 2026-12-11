// `mergeShardResults` (ADR 01276): N shard results become one report, or a
// `Couldn't merge results: …` error.
import assert from "node:assert/strict";
import { mergeShardResults } from "../dist/index.js";
import { validate } from "../dist/common/src/index.js";

const counts = (pass = 0, fail = 0) => ({ pass, fail, warning: 0, skipped: 0 });

// One shard's results: `main` spec IDs from its slice, plus any `setup` specs
// that ran on every shard.
function shard(index, total, main, { runSpecs = 5, setup = [], fail = [], startedAt, durationMs = 100, comparison } = {}) {
  const spec = (specId) => ({
    specId,
    result: fail.includes(specId) ? "FAIL" : "PASS",
    tests: [{ testId: `${specId}-t`, result: fail.includes(specId) ? "FAIL" : "PASS", contexts: [] }],
  });
  const ids = [...setup, ...main];
  const failed = ids.filter((id) => fail.includes(id)).length;
  const level = counts(ids.length - failed, failed);
  return {
    runId: `run-${index}`,
    runDir: `/runs/run-${index}`,
    startedAt: startedAt ?? `2026-12-10T10:00:0${index}.000Z`,
    environment: { platform: "linux", osRelease: `release-${index}` },
    shard: { index, total, specs: main.length, runSpecs },
    summary: { specs: level, tests: level, contexts: counts(), steps: counts(ids.length) },
    specs: ids.map(spec),
    durationMs,
    warm: { durationMs: 1, tasks: [] },
    ...(comparison && { comparison }),
  };
}

const set = () => [shard(2, 3, ["b", "e"]), shard(1, 3, ["a", "d"]), shard(3, 3, ["c"])];
const paths = ["/r/two.json", "/r/one.json", "/r/three.json"];

function throwsMessage(fn, message) {
  assert.throws(fn, (error) => {
    assert.equal(error.message, message);
    return true;
  });
}

describe("mergeShardResults", function () {
  it("orders shards by index, labels each spec with its shard, and records the set", function () {
    const merged = mergeShardResults(set());
    assert.deepEqual(
      merged.specs.map((spec) => [spec.specId, spec.shardIndex]),
      [["a", 1], ["d", 1], ["b", 2], ["e", 2], ["c", 3]]
    );
    assert.deepEqual(merged.shards, { total: 3, merged: [1, 2, 3], runSpecs: 5 });
    assert.equal(merged.shard, undefined);
    assert.equal(merged.warm, undefined);
    assert.equal(merged.runId, undefined);
    assert.equal(merged.runDir, undefined);
    const check = validate({ schemaKey: "report_v3", object: merged });
    assert.equal(check.valid, true, check.errors);
  });

  it("sums every count, keeps the earliest start, the longest duration, and shard 1's environment", function () {
    const reports = [
      shard(1, 2, ["a"], { runSpecs: 3, startedAt: "2026-12-10T10:00:05.000Z", durationMs: 50, fail: ["a"] }),
      shard(2, 2, ["b", "c"], { runSpecs: 3, startedAt: "2026-12-10T10:00:01.000Z", durationMs: 900 }),
    ];
    const merged = mergeShardResults(reports);
    assert.deepEqual(merged.summary, {
      specs: counts(2, 1),
      tests: counts(2, 1),
      contexts: counts(),
      steps: counts(3),
    });
    assert.equal(merged.startedAt, "2026-12-10T10:00:01.000Z");
    assert.equal(merged.durationMs, 900);
    assert.deepEqual(merged.environment, { platform: "linux", osRelease: "release-1" });
  });

  it("keeps setup specs once per shard and counts them", function () {
    const merged = mergeShardResults([
      shard(1, 2, ["a"], { runSpecs: 2, setup: ["setup"] }),
      shard(2, 2, ["b"], { runSpecs: 2, setup: ["setup"], fail: ["setup"] }),
    ]);
    assert.deepEqual(
      merged.specs.map((spec) => [spec.specId, spec.shardIndex]),
      [["setup", 1], ["a", 1], ["setup", 2], ["b", 2]]
    );
    assert.deepEqual(merged.summary.specs, counts(3, 1));
  });

  it("counts an empty shard toward completeness", function () {
    const empty = { ...shard(3, 3, [], { runSpecs: 2 }), specs: [] };
    const merged = mergeShardResults([shard(1, 3, ["a"], { runSpecs: 2 }), shard(2, 3, ["b"], { runSpecs: 2 }), empty]);
    assert.deepEqual(merged.shards.merged, [1, 2, 3]);
    assert.equal(merged.specs.length, 2);
  });

  describe("comparison", function () {
    const comparison = (runId, n, e, f) => ({
      previous: { runId, path: `/old/${runId}.json` },
      summary: { new: n, existing: e, fixed: f },
    });

    it("sums the shards' comparisons when they all compared against the same run", function () {
      const warnings = [];
      const merged = mergeShardResults(
        [
          shard(1, 2, ["a"], { runSpecs: 2, comparison: comparison("old", 1, 0, 2) }),
          shard(2, 2, ["b"], { runSpecs: 2, comparison: comparison("old", 0, 3, 1) }),
        ],
        { warn: (message) => warnings.push(message) }
      );
      assert.deepEqual(merged.comparison, { previous: { runId: "old", path: "/old/old.json" }, summary: { new: 1, existing: 3, fixed: 3 } });
      assert.deepEqual(warnings, []);
    });

    it("leaves the comparison out, with a warning, when the shards compared against different runs", function () {
      const warnings = [];
      const merged = mergeShardResults(
        [
          shard(1, 2, ["a"], { runSpecs: 2, comparison: comparison("old", 1, 0, 0) }),
          shard(2, 2, ["b"], { runSpecs: 2 }),
        ],
        { warn: (message) => warnings.push(message) }
      );
      assert.equal(merged.comparison, undefined);
      assert.deepEqual(warnings, [
        "Warning: the shards compared against different earlier runs, so the merged results have no comparison.",
      ]);
    });

    it("doesn't hold an empty shard's missing comparison against the others", function () {
      const empty = { ...shard(3, 3, [], { runSpecs: 2 }), specs: [] };
      const merged = mergeShardResults([
        shard(1, 3, ["a"], { runSpecs: 2, comparison: comparison("old", 1, 0, 0) }),
        shard(2, 3, ["b"], { runSpecs: 2, comparison: comparison("old", 0, 0, 1) }),
        empty,
      ]);
      assert.deepEqual(merged.comparison.summary, { new: 1, existing: 0, fixed: 1 });
    });

    it("has no comparison and no warning when no shard compared", function () {
      const warnings = [];
      const merged = mergeShardResults(set(), { warn: (message) => warnings.push(message) });
      assert.equal(merged.comparison, undefined);
      assert.deepEqual(warnings, []);
    });
  });

  describe("checks", function () {
    it("refuses results that aren't sharded", function () {
      const reports = set();
      delete reports[1].shard;
      throwsMessage(
        () => mergeShardResults(reports, { paths }),
        "Couldn't merge results: `/r/one.json` isn't a sharded results file. Run with `--shard` to make one."
      );
    });

    it("refuses results from runs with different totals", function () {
      const reports = set();
      reports[2] = shard(3, 4, ["c"]);
      throwsMessage(
        () => mergeShardResults(reports, { paths }),
        "Couldn't merge results: `/r/three.json` is from a 4-shard run, but the others are from a 3-shard run."
      );
    });

    it("refuses shards that disagree on the run's spec count", function () {
      const reports = set();
      reports[2] = shard(3, 3, ["c"], { runSpecs: 4 });
      throwsMessage(
        () => mergeShardResults(reports, { paths }),
        "Couldn't merge results: the shards report 5 and 4 specs for the whole run, so they ran on different checkouts or configs."
      );
    });

    it("refuses an index that appears twice", function () {
      const reports = set();
      reports[2] = shard(2, 3, ["c"]);
      throwsMessage(
        () => mergeShardResults(reports, { paths }),
        "Couldn't merge results: shard `2/3` appears twice, in `/r/two.json` and `/r/three.json`."
      );
    });

    it("refuses a set with a shard missing", function () {
      throwsMessage(
        () => mergeShardResults(set().slice(0, 2), { paths }),
        "Couldn't merge results: shard `3/3` is missing."
      );
    });

    it("refuses a spec that ran in two shards", function () {
      const reports = [shard(1, 3, ["a", "d"]), shard(2, 3, ["b", "a"]), shard(3, 3, ["c"])];
      throwsMessage(() => mergeShardResults(reports), "Couldn't merge results: spec `a` ran in shards 1 and 2.");
    });

    it("refuses shards whose spec counts don't add up to the run's", function () {
      const reports = set();
      reports[2] = { ...shard(3, 3, []), specs: [] };
      throwsMessage(() => mergeShardResults(reports), "Couldn't merge results: the shards ran 4 specs, but the run has 5.");
    });

    it("names a report by its position when no paths are given", function () {
      const reports = set();
      delete reports[0].shard;
      throwsMessage(
        () => mergeShardResults(reports),
        "Couldn't merge results: report 1 isn't a sharded results file. Run with `--shard` to make one."
      );
    });

    it("refuses an empty list", function () {
      throwsMessage(() => mergeShardResults([]), "Couldn't merge results: there are no results to merge.");
    });
  });
});
