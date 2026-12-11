// Platform selection for the PR gate (ADR 01269): which OSes and which
// mobile fixture legs a pull request runs, and the mocha matrix that follows.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { selectOses } = require("../scripts/select-test-matrix.cjs");
const { buildMatrix } = require("../scripts/test-matrix.cjs");

const ALL = ["ubuntu-latest", "windows-latest", "macos-latest"];

describe("selectOses (ADR 01269)", function () {
  it("runs Ubuntu only, with no mobile legs, for an ordinary change", function () {
    assert.deepEqual(selectOses(["src/core/utils.ts", "test/utils.test.js"], []), {
      oses: ["ubuntu-latest"],
      ios: false,
      android: false,
    });
  });

  it("adds each platform from its label", function () {
    assert.deepEqual(selectOses(["src/a.ts"], ["ci:windows"]).oses, ["ubuntu-latest", "windows-latest"]);
    assert.deepEqual(selectOses(["src/a.ts"], ["ci:macos"]).oses, ["ubuntu-latest", "macos-latest"]);
    assert.deepEqual(selectOses(["src/a.ts"], ["ci:ios"]), {
      oses: ["ubuntu-latest", "macos-latest"],
      ios: true,
      android: false,
    });
    assert.deepEqual(selectOses(["src/a.ts"], ["ci:android"]), {
      oses: ["ubuntu-latest"],
      ios: false,
      android: true,
    });
  });

  it("runs everything for ci:all-os", function () {
    assert.deepEqual(selectOses(["src/a.ts"], ["ci:all-os"]), { oses: ALL, ios: true, android: true });
  });

  it("ignores unrelated labels", function () {
    assert.deepEqual(selectOses(["src/a.ts"], ["bug", "ci:nope"]).oses, ["ubuntu-latest"]);
  });

  it("adds platforms from platform-named paths, by whole word", function () {
    assert.deepEqual(selectOses(["src/core/tests/appWindows.ts"], []).oses, ["ubuntu-latest", "windows-latest"]);
    assert.deepEqual(selectOses(["scripts/setup.ps1"], []).oses, ["ubuntu-latest", "windows-latest"]);
    assert.deepEqual(selectOses(["src/runtime/darwinPaths.ts"], []).oses, ["ubuntu-latest", "macos-latest"]);
    assert.deepEqual(selectOses(["src/core/tests/iosSimulator.ts"], []), {
      oses: ["ubuntu-latest", "macos-latest"],
      ios: true,
      android: false,
    });
    assert.deepEqual(selectOses(["scripts/check-wda-build-interrupt.cjs"], []).ios, true);
    assert.deepEqual(selectOses(["test/core-artifacts/mobile-web-ios/a.spec.json"], []).ios, true);
    assert.equal(selectOses(["src/runtime/androidSdk.ts"], []).android, true);
    assert.equal(selectOses(["test/core-artifacts/apps-android/a.spec.json"], []).android, true);
    assert.equal(selectOses(["src/core/tests/androidEmulator.ts"], []).android, true);
  });

  it("does not match platform words inside other words", function () {
    const none = { oses: ["ubuntu-latest"], ios: false, android: false };
    assert.deepEqual(selectOses(["test/scenarios.test.js"], []), none);
    assert.deepEqual(selectOses(["test/page-emulation.test.js"], []), none);
    assert.deepEqual(selectOses(["src/core/machine.ts"], []), none);
    assert.deepEqual(selectOses(["docs/studios.md"], []), none);
  });

  it("fails safe to every platform when the change set is unknown", function () {
    const all = { oses: ALL, ios: true, android: true };
    assert.deepEqual(selectOses(undefined, []), all);
    assert.deepEqual(selectOses([], []), all);
    assert.deepEqual(selectOses(["  ", ""], []), all);
  });

  it("tolerates missing labels", function () {
    assert.deepEqual(selectOses(["src/a.ts"], undefined).oses, ["ubuntu-latest"]);
  });
});

describe("buildMatrix (ADR 01269)", function () {
  const name = (c) => `Test (${c.os}, node ${c.node}, shard ${c.shard})`;
  const REQUIRED = ["Test (ubuntu-latest, node 24, shard 1)", "Test (ubuntu-latest, node 24, shard 2)"];

  it("keeps today's release grid for the full suite", function () {
    const m = buildMatrix({ oses: ALL, fullSuite: true });
    const count = (os, node) => m.filter((c) => c.os === os && c.node === node).length;
    assert.equal(count("ubuntu-latest", 24), 2);
    assert.equal(count("windows-latest", 24), 3);
    assert.equal(count("macos-latest", 24), 2);
    assert.equal(count("ubuntu-latest", 26), 2);
    assert.equal(m.length, 9);
    for (const c of m) assert.equal(c.shards, count(c.os, c.node));
  });

  it("runs four Ubuntu node 24 shards and no other OS on a plain PR", function () {
    const m = buildMatrix({ oses: ["ubuntu-latest"], fullSuite: false });
    assert.deepEqual(
      m.filter((c) => c.node === 24).map((c) => [c.os, c.shard, c.shards]),
      [["ubuntu-latest", 1, 4], ["ubuntu-latest", 2, 4], ["ubuntu-latest", 3, 4], ["ubuntu-latest", 4, 4]]
    );
    assert.equal(m.filter((c) => c.node === 26).length, 2);
    assert.ok(m.every((c) => c.os === "ubuntu-latest"));
  });

  it("adds an opted-in OS with its usual shard count", function () {
    const m = buildMatrix({ oses: ["ubuntu-latest", "windows-latest"], fullSuite: false });
    assert.equal(m.filter((c) => c.os === "windows-latest").length, 3);
    assert.equal(m.filter((c) => c.os === "macos-latest").length, 0);
  });

  it("produces the required contexts in every variant", function () {
    for (const oses of [["ubuntu-latest"], ALL, ["ubuntu-latest", "macos-latest"]])
      for (const fullSuite of [true, false]) {
        const names = buildMatrix({ oses, fullSuite }).map(name);
        for (const r of REQUIRED) assert.ok(names.includes(r), `${r} missing for ${oses} ${fullSuite}`);
        assert.equal(new Set(names).size, names.length, "duplicate cell");
      }
  });

  it("always includes Ubuntu, even when asked for less", function () {
    assert.ok(buildMatrix({ oses: ["windows-latest"], fullSuite: false }).some((c) => c.os === "ubuntu-latest"));
  });

  it("falls back to every OS for an unusable list", function () {
    for (const oses of [undefined, [], "nope", ["solaris"]]) {
      const os = new Set(buildMatrix({ oses, fullSuite: true }).map((c) => c.os));
      assert.deepEqual([...os].sort(), [...ALL].sort());
    }
  });
});
