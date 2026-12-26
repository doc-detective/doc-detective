// `mergeShardResults` (ADR 01276): N shard results become one report, or a
// `Couldn't merge results: …` error.
import assert from "node:assert/strict";
import { mergeShardResults } from "../dist/index.js";
import { validate } from "../dist/common/src/index.js";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sinon from "sinon";
import { mergeHandler } from "../dist/merge/index.js";

const counts = (pass = 0, fail = 0) => ({ pass, fail, warning: 0, skipped: 0 });

// A main spec's key, and a run's identity, as a sharded run writes them (ADR 01275).
// Each spec's content digest is a fixed stand-in; `runKey` hashes the sorted
// `[key, digest]` pairs.
const key = (specId) => `docs/${specId}.md#${specId}`;
const digest = (specId) => `digest-${specId}`;
const hashPairs = (pairs) => crypto.createHash("sha256").update(JSON.stringify([...pairs].sort())).digest("hex");
const runKeyOf = (ids) => hashPairs(ids.map((id) => [key(id), digest(id)]));

// One shard's results: `main` spec IDs from its slice, plus any `setup` specs
// that ran on every shard. `run` is every main spec ID in the whole run.
function shard(
  index,
  total,
  main,
  { runSpecs = 5, run = ["a", "b", "c", "d", "e"].slice(0, runSpecs), setup = [], fail = [], startedAt, durationMs = 100, comparison, configKey = "config-1" } = {}
) {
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
    shard: { index, total, specs: main.length, runSpecs, specKeys: main.map(key), specDigests: main.map(digest), runKey: runKeyOf(run), configKey },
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

  it("keeps `affected` when every shard selected alike, and leaves it out otherwise", function () {
    const affected = (runSpecs) => ({ base: "main", specs: 0, runSpecs });
    const empty = (index, extra) => ({ ...shard(index, 2, [], { runSpecs: 0 }), specs: [], ...extra });
    assert.deepEqual(mergeShardResults([empty(1, { affected: affected(4) }), empty(2, { affected: affected(4) })]).affected, affected(4));
    assert.equal(mergeShardResults([empty(1, { affected: affected(4) }), empty(2, { affected: affected(5) })]).affected, undefined);
    assert.equal(mergeShardResults([empty(1, { affected: affected(4) }), empty(2, {})]).affected, undefined);
  });

  it("rebases each shard's run-relative capture paths onto the merged run folder", function () {
    const reports = [shard(1, 2, ["a"], { runSpecs: 2 }), shard(2, 2, ["b"], { runSpecs: 2 })];
    reports[0].runDir = path.resolve("/out/runs/one");
    reports[1].runDir = path.resolve("/elsewhere/two");
    for (const report of reports) {
      report.specs[0].tests[0].contexts = [
        {
          autoRecording: { result: "PASS", recordingPath: "specs/s/rec.mp4" },
          steps: [{ autoScreenshotPath: "specs/s/shot.png" }, { autoScreenshotPath: path.resolve("/abs/shot.png") }, { runShell: "x" }],
        },
      ];
    }
    const merged = mergeShardResults(reports, { runDir: path.resolve("/out/runs/merged") });
    const contexts = merged.specs.map((spec) => spec.tests[0].contexts[0]);
    assert.deepEqual(
      contexts.map((context) => [context.autoRecording.recordingPath, ...context.steps.map((step) => step.autoScreenshotPath)]),
      [
        ["../one/specs/s/rec.mp4", "../one/specs/s/shot.png", path.resolve("/abs/shot.png"), undefined],
        ["../../../elsewhere/two/specs/s/rec.mp4", "../../../elsewhere/two/specs/s/shot.png", path.resolve("/abs/shot.png"), undefined],
      ]
    );
    assert.equal("autoScreenshotPath" in contexts[0].steps[2], false);
    // The input reports are left as they were.
    assert.equal(reports[0].specs[0].tests[0].contexts[0].steps[0].autoScreenshotPath, "specs/s/shot.png");
  });

  it("leaves capture paths alone when a shard's run folder isn't absolute here, such as `C:/…` on Linux", function () {
    const reports = [shard(1, 2, ["a"], { runSpecs: 2 }), shard(2, 2, ["b"], { runSpecs: 2 })];
    // Relative on every platform, as a Windows drive path is on Linux.
    reports[0].runDir = process.platform === "win32" ? "runs/one" : "C:/runs/one";
    reports[0].specs[0].tests[0].contexts = [{ steps: [{ autoScreenshotPath: "specs/s/shot.png" }] }];
    const merged = mergeShardResults(reports, { runDir: path.resolve("/out/runs/merged") });
    assert.equal(merged.specs[0].tests[0].contexts[0].steps[0].autoScreenshotPath, "specs/s/shot.png");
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
        "Warning: the shards' comparisons can't be combined, because they compared against different earlier runs or none, so the merged results have no comparison.",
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

    it("leaves the comparison out, with a warning, when the shards' comparisons have no `runId`", function () {
      const warnings = [];
      const anonymous = (n) => ({ previous: { path: "/old/x.json" }, summary: { new: n, existing: 0, fixed: 0 } });
      const merged = mergeShardResults(
        [shard(1, 2, ["a"], { runSpecs: 2, comparison: anonymous(1) }), shard(2, 2, ["b"], { runSpecs: 2, comparison: anonymous(0) })],
        { warn: (message) => warnings.push(message) }
      );
      assert.equal(merged.comparison, undefined);
      assert.equal(warnings.length, 1);
    });

    it("isn't fixed where another shard failed it, as compareRuns rules within one run", function () {
      const comparison = (fixed) => ({ previous: { runId: "old", path: "/old" }, summary: { new: 0, existing: 0, fixed } });
      const reports = [
        shard(1, 2, ["a"], { runSpecs: 2, setup: ["setup"], comparison: comparison(2) }),
        shard(2, 2, ["b"], { runSpecs: 2, setup: ["setup"], fail: ["setup"], comparison: comparison(0) }),
      ];
      const context = (result, failureStatus) => ({ contextId: "c", result, ...(failureStatus && { failureStatus }) });
      reports[0].specs[0].tests[0].contexts = [context("PASS", "fixed")];
      reports[0].specs[1].tests[0].contexts = [context("PASS", "fixed")];
      reports[1].specs[0].tests[0].contexts = [context("FAIL", "existing")];
      reports[1].shard.runKey = reports[0].shard.runKey;
      reports[1].comparison.summary.existing = 1;
      const merged = mergeShardResults(reports);
      const statuses = merged.specs.map((spec) => [spec.specId, spec.shardIndex, spec.tests[0].contexts[0]?.failureStatus]);
      assert.deepEqual(statuses, [["setup", 1, undefined], ["a", 1, "fixed"], ["setup", 2, "existing"], ["b", 2, undefined]]);
      assert.deepEqual(merged.comparison.summary, { new: 0, existing: 1, fixed: 1 });
      // The inputs are unchanged.
      assert.equal(reports[0].specs[0].tests[0].contexts[0].failureStatus, "fixed");
    });

    it("never takes `fixed` below 0 when a shard under-reports it", function () {
      const comparison = { previous: { runId: "old", path: "/old" }, summary: { new: 0, existing: 0 } };
      const reports = [
        shard(1, 2, ["a"], { runSpecs: 2, setup: ["setup"], comparison: structuredClone(comparison) }),
        shard(2, 2, ["b"], { runSpecs: 2, setup: ["setup"], fail: ["setup"], comparison: structuredClone(comparison) }),
      ];
      reports[0].specs[0].tests[0].contexts = [{ contextId: "c", result: "PASS", failureStatus: "fixed" }];
      reports[1].specs[0].tests[0].contexts = [{ contextId: "c", result: "FAIL", failureStatus: "existing" }];
      reports[1].shard.runKey = reports[0].shard.runKey;
      const merged = mergeShardResults(reports);
      assert.equal(merged.comparison.summary.fixed, 0);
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

    it("refuses a report whose `specs` isn't an array, and keeps an empty one", function () {
      for (const specs of [undefined, null, {}, "a"]) {
        const reports = set();
        reports[1].specs = specs;
        throwsMessage(
          () => mergeShardResults(reports, { paths }),
          "Couldn't merge results: `/r/one.json` isn't a sharded results file. Run with `--shard` to make one."
        );
      }
      const empty = { ...shard(3, 3, [], { runSpecs: 2 }), specs: [] };
      assert.equal(mergeShardResults([shard(1, 3, ["a"], { runSpecs: 2 }), shard(2, 3, ["b"], { runSpecs: 2 }), empty]).specs.length, 2);
    });

    it("asks for the run folder only after every check passes, and rebases onto it", function () {
      const calls = [];
      const runDir = () => {
        calls.push(1);
        return path.resolve("/out/runs/reserved");
      };
      assert.throws(() => mergeShardResults(set().slice(0, 2), { runDir }));
      assert.equal(calls.length, 0);
      const reports = set();
      reports[0].runDir = path.resolve("/out/runs/two");
      reports[0].specs[0].tests[0].contexts = [{ steps: [{ autoScreenshotPath: "shot.png" }] }];
      const merged = mergeShardResults(reports, { runDir });
      assert.equal(calls.length, 1);
      const spec = merged.specs.find((s) => s.shardIndex === 2);
      assert.equal(spec.tests[0].contexts[0].steps[0].autoScreenshotPath, "../two/shot.png");
    });

    it("refuses a report with fewer specs than its keys name", function () {
      const reports = set();
      reports[0].specs = reports[0].specs.slice(1);
      throwsMessage(
        () => mergeShardResults(reports, { paths }),
        "Couldn't merge results: `/r/two.json` holds 1 spec, but its `shard.specKeys` names 2."
      );
    });

    it("refuses a `shard.specs` that isn't its key count", function () {
      const reports = set();
      reports[0].shard.specs = 3;
      throwsMessage(
        () => mergeShardResults(reports, { paths }),
        "Couldn't merge results: `/r/two.json` reports `shard.specs` of 3, but its `shard.specKeys` has 2."
      );
    });

    it("refuses a `shard.runSpecs` that isn't the shards' key count", function () {
      const reports = set();
      reports[1].shard.runSpecs = 6;
      throwsMessage(
        () => mergeShardResults(reports, { paths }),
        "Couldn't merge results: `/r/one.json` reports `shard.runSpecs` of 6, but the shards' `shard.specKeys` add up to 5."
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

    it("refuses shards from different runs", function () {
      const reports = set();
      reports[2] = shard(3, 3, ["c"], { run: ["a", "b", "c", "d", "x"] });
      throwsMessage(
        () => mergeShardResults(reports, { paths }),
        "Couldn't merge results: `/r/two.json` and `/r/three.json` come from different runs (different specs or checkout)."
      );
    });

    it("refuses shards run with different configs", function () {
      const reports = set();
      reports[2] = shard(3, 3, ["c"], { configKey: "config-2" });
      throwsMessage(
        () => mergeShardResults(reports, { paths }),
        "Couldn't merge results: `/r/two.json` and `/r/three.json` ran with different configs. Run every shard with the same config."
      );
    });

    it("refuses a shard without `specKeys`, `specDigests`, `runKey`, or `configKey`, or with misaligned lists, as unsharded", function () {
      for (const change of [
        (shard) => delete shard.specKeys,
        (shard) => delete shard.specDigests,
        (shard) => delete shard.runKey,
        (shard) => delete shard.configKey,
        (shard) => shard.specDigests.pop(),
      ]) {
        const reports = set();
        change(reports[1].shard);
        throwsMessage(
          () => mergeShardResults(reports, { paths }),
          "Couldn't merge results: `/r/one.json` isn't a sharded results file. Run with `--shard` to make one."
        );
      }
    });

    it("refuses an index outside 1 to the total, and a total below 1", function () {
      for (const [index, total] of [[0, 3], [4, 3], [1, 0], [0, 0]]) {
        const reports = set();
        Object.assign(reports[1].shard, { index, total });
        throwsMessage(
          () => mergeShardResults(reports, { paths }),
          `Couldn't merge results: \`/r/one.json\` reports shard \`${index}/${total}\`, but a shard's index runs from 1 to its total, and the total is at least 1.`
        );
      }
    });

    it("refuses a summary count that isn't a whole number", function () {
      for (const value of ["1", -1, 1.5, true]) {
        const reports = set();
        reports[1].summary.tests = { ...reports[1].summary.tests, pass: value };
        throwsMessage(
          () => mergeShardResults(reports, { paths }),
          `Couldn't merge results: \`/r/one.json\` has a \`summary.tests.pass\` of \`${JSON.stringify(value)}\`, not a whole number.`
        );
      }
    });

    it("treats a missing or null summary count as 0", function () {
      const reports = set();
      delete reports[0].summary.steps.pass;
      reports[1].summary.steps.pass = null;
      assert.equal(mergeShardResults(reports).summary.steps.pass, 1);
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
      throwsMessage(() => mergeShardResults(reports), "Couldn't merge results: spec `docs/a.md#a` ran in shards 1 and 2.");
    });

    it("catches a main spec in every shard, which a setup spec can't be", function () {
      const reports = [shard(1, 2, ["a", "b"], { runSpecs: 3 }), shard(2, 2, ["c", "a"], { runSpecs: 3 })];
      throwsMessage(() => mergeShardResults(reports), "Couldn't merge results: spec `docs/a.md#a` ran in shards 1 and 2.");
    });

    it("tells same-`specId` specs from different files apart", function () {
      const reports = [shard(1, 2, ["a"], { runSpecs: 2 }), shard(2, 2, ["b"], { runSpecs: 2 })];
      const other = "other/a.md#a";
      reports[1].shard.specKeys = [other];
      reports[1].specs[0].specId = "a";
      for (const report of reports) report.shard.runKey = hashPairs([[key("a"), digest("a")], [other, digest("b")]]);
      assert.deepEqual(mergeShardResults(reports).specs.map((spec) => spec.specId), ["a", "a"]);
    });

    it("refuses a shard whose spec changed since the run's other shards", function () {
      const reports = set();
      reports[1].shard.specDigests = ["digest-changed", ...reports[1].shard.specDigests.slice(1)];
      throwsMessage(
        () => mergeShardResults(reports),
        "Couldn't merge results: the shards' specs don't add up to their run. Merge every shard's results from the same run."
      );
    });

    it("refuses shards whose specs don't add up to their run", function () {
      const reports = set();
      reports[2] = { ...shard(3, 3, []), specs: [] };
      throwsMessage(
        () => mergeShardResults(reports),
        "Couldn't merge results: the shards' specs don't add up to their run. Merge every shard's results from the same run."
      );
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

// `doc-detective merge` reserves its run folder the way a run does (ADR 01276).
describe("merge command", function () {
  let dir;
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-merge-"));
  });
  afterEach(function () {
    sinon.restore();
    process.exitCode = undefined;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("takes the next free run folder when another merge holds the first", async function () {
    const files = [shard(1, 2, ["a"], { runSpecs: 2 }), shard(2, 2, ["b"], { runSpecs: 2 })].map((report, i) => {
      const file = path.join(dir, `s${i + 1}.json`);
      fs.writeFileSync(file, JSON.stringify(report));
      return file;
    });
    const config = path.join(dir, "config.json");
    fs.writeFileSync(config, JSON.stringify({ telemetry: { send: false } }));
    sinon.useFakeTimers({ now: Date.parse("2026-12-11T10:00:00.000Z"), toFake: ["Date"] });
    const taken = path.join(dir, ".doc-detective", "runs", "2026-12-11T10-00-00-000Z");
    fs.mkdirSync(taken, { recursive: true });
    fs.writeFileSync(path.join(taken, "testResults.json"), "first");
    await mergeHandler(files, {
      config,
      outputDir: dir,
      output: path.join(dir, "merged.json"),
      reporters: "runFolder",
      logLevel: "silent",
    });
    const merged = JSON.parse(fs.readFileSync(path.join(dir, "merged.json"), "utf8"));
    assert.equal(merged.runDir, `${taken}-2`);
    assert.equal(merged.runId, "2026-12-11T10-00-00-000Z-2");
    assert.ok(fs.existsSync(path.join(`${taken}-2`, "testResults.json")));
    assert.equal(fs.readFileSync(path.join(taken, "testResults.json"), "utf8"), "first");
  });

  describe("with an earlier merge's results in the folder", function () {
    let results;
    let merge;
    beforeEach(function () {
      results = path.join(dir, "results");
      fs.mkdirSync(results);
      const config = path.join(dir, "config.json");
      fs.writeFileSync(config, JSON.stringify({ telemetry: { send: false } }));
      merge = (paths) =>
        mergeHandler(paths, {
          config,
          outputDir: dir,
          output: path.join(results, "merged.json"),
          reporters: "runFolder",
          logLevel: "silent",
        });
    });

    it("merges the folder's shards again", async function () {
      [shard(1, 2, ["a"], { runSpecs: 2 }), shard(2, 2, ["b"], { runSpecs: 2 })].forEach((report, i) =>
        fs.writeFileSync(path.join(results, `s${i + 1}.json`), JSON.stringify(report))
      );
      await merge([results]);
      const first = JSON.parse(fs.readFileSync(path.join(results, "merged.json"), "utf8"));
      await merge([results]);
      const second = JSON.parse(fs.readFileSync(path.join(results, "merged.json"), "utf8"));
      assert.deepEqual(second.shards, first.shards);
      assert.deepEqual(second.summary, first.summary);
    });

    it("says so when the folder holds nothing else", async function () {
      fs.writeFileSync(path.join(results, "merged.json"), JSON.stringify({ shards: { total: 1 }, specs: [] }));
      await assert.rejects(merge([results]), {
        message: `Couldn't merge results: \`${results}\` has only results that are already merged.`,
      });
    });

    it("still rejects a merged file named directly", async function () {
      const file = path.join(results, "merged.json");
      fs.writeFileSync(file, JSON.stringify({ shards: { total: 1 }, specs: [] }));
      await assert.rejects(merge([file]), /isn't a sharded results file/);
    });
  });
});
