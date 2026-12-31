import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { parse as parseYaml } from "yaml";

const require = createRequire(import.meta.url);
const {
  selectBundles,
  selectMatrix,
  androidLegsRelevant,
  selectLegs,
  BUNDLES,
  OSES,
} = require("../scripts/select-fixture-bundles.cjs");

// Directories under test/core-artifacts/ that are NOT fixture-gate groups:
// they hold specs/data consumed by the mocha suite, not this matrix.
// cucumber-recipe is the sample suite that docs/fern/pages/docs/ci/cucumber.mdx runs.
const NON_GROUP_DIRS = new Set(["ordering", "output", "cucumber-recipe"]);

describe("select-fixture-bundles", function () {
  describe("selectBundles (names)", function () {
    it("returns 'all' when any changed file is outside the fixture group dirs", function () {
      assert.equal(selectBundles(["src/core/utils.ts"]), "all");
      assert.equal(
        selectBundles(["test/core-artifacts/http/x.spec.json", "src/core/utils.ts"]),
        "all"
      );
      assert.equal(selectBundles(["package-lock.json"]), "all");
      assert.equal(selectBundles([".github/workflows/fixtures.yml"]), "all");
      assert.equal(selectBundles(["test/run-test-shard.test.js"]), "all");
    });

    it("returns 'all' for shared fixture infrastructure inside core-artifacts", function () {
      // env vars, the shared group config, and the mocha-owned dirs feed every
      // bundle (or none) — narrowing on them would silently skip real coverage.
      assert.equal(selectBundles(["test/core-artifacts/env"]), "all");
      assert.equal(selectBundles(["test/core-artifacts/config.groups.json"]), "all");
      assert.equal(selectBundles(["test/core-artifacts/ordering/_setup.spec.json"]), "all");
      assert.equal(selectBundles(["test/core-artifacts/output/docker-output.txt"]), "all");
    });

    it("returns 'all' for an empty change set", function () {
      assert.equal(selectBundles([]), "all");
    });

    it("maps group-confined changes to their bundles", function () {
      assert.equal(selectBundles(["test/core-artifacts/http/checkLink.spec.json"]), "general");
      assert.equal(
        selectBundles([
          "test/core-artifacts/http/checkLink.spec.json",
          "test/core-artifacts/guards/requires.spec.json",
        ]),
        "general"
      );
      assert.equal(
        selectBundles([
          "test/core-artifacts/navigation/goTo.spec.json",
          "test/core-artifacts/recording/r.spec.json",
        ]),
        "general,recording"
      );
      assert.equal(
        selectBundles(["test/core-artifacts/apps-android/a.spec.json"]),
        "android-skip"
      );
    });

    it("runs the fast groups as one bundle so each OS pays setup once (ADR 01113)", function () {
      // Each bundle is a job per OS, and each job pays ~3-4 min of cache
      // restore, npm ci, and build before its first spec. The fast groups'
      // fixtures run in 2-4 min, so splitting them spent more on setup than on
      // tests and filled the 5-slot macOS pool ahead of the iOS critical path.
      const fast = ["navigation", "capture", "interactions", "routing", "http",
        "guards", "reporters", "cli", "process", "sessions", "emulation", "gherkin"];
      const owners = new Set(
        fast.map((dir) => BUNDLES.find((b) => b.dirs.includes(dir))?.name)
      );
      assert.deepEqual([...owners], ["general"]);
    });

    it("normalizes Windows-style separators", function () {
      assert.equal(
        selectBundles(["test\\core-artifacts\\recording\\recording.spec.json"]),
        "recording"
      );
    });
  });

  describe("selectMatrix (CI matrix objects)", function () {
    it("returns the full matrix for a non-narrowable change set", function () {
      const all = selectMatrix(["src/core/utils.ts"]);
      assert.equal(all.length, BUNDLES.length);
      // Every entry carries a name and a non-empty comma-joined input.
      for (const b of all) {
        assert.ok(b.name && typeof b.name === "string");
        assert.ok(b.input && /^test\/core-artifacts\//.test(b.input));
      }
    });

    it("returns the full matrix for an empty change set (never empty)", function () {
      assert.equal(selectMatrix([]).length, BUNDLES.length);
    });

    it("narrows to only the touched bundles, preserving CI attributes", function () {
      const m = selectMatrix(["test/core-artifacts/apps-ios/a.spec.json"]);
      assert.deepEqual(m, [
        {
          name: "apps-ios",
          input: "test/core-artifacts/apps-ios",
          timeout: 55,
          prebootIos: true,
        },
      ]);
    });

    it("emits the android attribute for the android bundle", function () {
      const m = selectMatrix(["test/core-artifacts/mobile-web-android/m.spec.json"]);
      assert.equal(m.length, 1);
      assert.equal(m[0].name, "android-skip");
      assert.equal(m[0].android, true);
    });
  });

  describe("androidLegsRelevant", function () {
    it("keeps the KVM legs on for product, script, workflow, and infra changes", function () {
      assert.equal(androidLegsRelevant(["src/core/utils.ts"]), true);
      assert.equal(androidLegsRelevant(["scripts/check-fixture-results.cjs"]), true);
      assert.equal(androidLegsRelevant([".github/workflows/fixtures.yml"]), true);
      assert.equal(androidLegsRelevant(["package-lock.json"]), true);
      // The fixture jobs' test servers are reached from inside the emulator.
      assert.equal(androidLegsRelevant(["test/server/start.js"]), true);
      assert.equal(androidLegsRelevant(["test/core-artifacts/env"]), true);
      assert.equal(androidLegsRelevant(["test/core-artifacts/config.groups.json"]), true);
    });

    it("keeps the KVM legs on when android fixtures change", function () {
      assert.equal(androidLegsRelevant(["test/core-artifacts/apps-android/a.spec.json"]), true);
      assert.equal(
        androidLegsRelevant(["test/core-artifacts/mobile-web-android/m.spec.json"]),
        true
      );
    });

    it("keeps the KVM legs on for an empty change set", function () {
      assert.equal(androidLegsRelevant([]), true);
    });

    it("skips the KVM legs when changes cannot reach android behavior", function () {
      assert.equal(androidLegsRelevant(["test/core-artifacts/http/checkLink.spec.json"]), false);
      assert.equal(androidLegsRelevant(["test/run-test-shard.test.js"]), false);
      assert.equal(androidLegsRelevant(["docs/pages/get-started.mdx"]), false);
      assert.equal(androidLegsRelevant(["adrs/01055-path-filtered-fixture-bundles.md"]), false);
      assert.equal(androidLegsRelevant(["test/AGENTS.md"]), false);
      assert.equal(
        androidLegsRelevant([
          "test/core-artifacts/recording/recording.spec.json",
          "test/hints.test.js",
        ]),
        false
      );
    });

    it("one relevant file flips the whole set to relevant", function () {
      assert.equal(
        androidLegsRelevant([
          "test/core-artifacts/http/checkLink.spec.json",
          "src/core/appium.ts",
        ]),
        true
      );
    });
  });

  it("covers every fixture group directory on disk exactly once", function () {
    // Stronger than comparing to the workflow (which no longer holds the list):
    // tie the script to the actual filesystem. Every real group dir under
    // test/core-artifacts/ (minus the mocha-owned ones) must map to exactly one
    // bundle, and every bundle dir must exist.
    const root = path.join(process.cwd(), "test", "core-artifacts");
    const groupDirs = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !NON_GROUP_DIRS.has(d.name))
      .map((d) => d.name)
      .sort();
    const covered = BUNDLES.flatMap((b) => b.dirs).sort();
    assert.deepEqual(covered, groupDirs, "bundle dirs must match on-disk group dirs exactly");
    assert.equal(new Set(covered).size, covered.length, "no directory in two bundles");
  });

  describe("selectLegs (iOS legs queue first, ADR 01109)", function () {
    const key = (l) => `${l.os}|${l.bundle.name}`;

    it("puts exactly the macOS legs of prebootIos bundles in the ios list", function () {
      const { ios } = selectLegs(["src/core/utils.ts"]);
      assert.deepEqual(ios.map(key).sort(), ["macos-latest|apps-ios", "macos-latest|mobile-web-ios"]);
      for (const l of ios) assert.equal(l.bundle.prebootIos, true);
    });

    it("splits the full OS x bundle grid with nothing lost or doubled", function () {
      const { ios, rest, merges } = selectLegs([]);
      // A sharded bundle's merge leg stands for it (ADR 01277).
      const all = [...ios, ...rest, ...merges].map(key);
      assert.equal(new Set(all).size, all.length, "no leg in both lists");
      const grid = OSES.flatMap((os) => selectMatrix([]).map((b) => `${os}|${b.name}`));
      assert.deepEqual(all.sort(), grid.sort());
    });

    it("leaves the ios list empty when narrowing drops the iOS bundles", function () {
      const { ios, rest } = selectLegs(["test/core-artifacts/http/checkLink.spec.json"]);
      assert.deepEqual(ios, []);
      assert.deepEqual(rest.map(key).sort(), OSES.map((os) => `${os}|general`).sort());
    });
  });

  it("gives the general bundle 10+ min over its slowest measured leg (ADR 01249)", function () {
    // macOS and Windows general legs ran 20–29.6 min after the bundle grew to
    // 14 groups, and timed out at 30 min twice on release runs.
    const general = selectMatrix([]).find((b) => b.name === "general");
    assert.ok(general.timeout >= 40, `general timeout is ${general.timeout} min`);
  });

  it("keeps fixtures.yml wired to the script's leg lists (drift guard)", function () {
    const wf = parseYaml(
      fs.readFileSync(
        path.join(process.cwd(), ".github", "workflows", "fixtures.yml"),
        "utf8"
      )
    );
    // Both matrices are dynamic (built from the select job), not static lists.
    assert.equal(
      wf.jobs["fixtures-ios"].strategy.matrix,
      "${{ fromJSON(needs.select.outputs.iosLegs) }}"
    );
    assert.equal(
      wf.jobs.fixtures.strategy.matrix,
      "${{ fromJSON(needs.select.outputs.restLegs) }}"
    );
    // The iOS legs queue as soon as select finishes; the rest wait for the
    // stagger job, so the iOS legs are ahead of them for macOS slots.
    assert.equal(wf.jobs["fixtures-ios"].needs, "select");
    assert.deepEqual(wf.jobs.fixtures.needs, ["select", "stagger"]);
    assert.equal(wf.jobs.stagger.needs, "select");
    // One step list (a YAML anchor), so the two jobs can never drift apart.
    assert.deepEqual(wf.jobs["fixtures-ios"].steps, wf.jobs.fixtures.steps);
    // The select job runs THIS script for both leg lists and --android-legs.
    const selectRun = wf.jobs.select.steps
      .map((s) => s.run || "")
      .join("\n");
    assert.match(selectRun, /select-fixture-bundles\.cjs --legs-ios/);
    assert.match(selectRun, /select-fixture-bundles\.cjs --legs-rest/);
    assert.match(selectRun, /select-fixture-bundles\.cjs --legs-shards/);
    assert.match(selectRun, /select-fixture-bundles\.cjs --legs-merges/);
    assert.match(selectRun, /select-fixture-bundles\.cjs --android-legs/);
  });

  describe("sharded bundles (ADR 01277)", function () {
    const wf = () =>
      parseYaml(fs.readFileSync(path.join(process.cwd(), ".github", "workflows", "fixtures.yml"), "utf8"));

    it("runs the shard legs with the fixture steps, and merges them per bundle and OS", function () {
      const { jobs } = wf();
      assert.equal(jobs["fixtures-sharded"].strategy.matrix, "${{ fromJSON(needs.select.outputs.shardLegs) }}");
      assert.deepEqual(jobs["fixtures-sharded"].steps, jobs.fixtures.steps);
      const merge = jobs["fixtures-merge"];
      assert.equal(merge.strategy.matrix, "${{ fromJSON(needs.select.outputs.mergeLegs) }}");
      assert.deepEqual(merge.needs, ["select", "fixtures-sharded"]);
      assert.match(merge.if, /!cancelled\(\)/);
      assert.equal(merge["runs-on"], "ubuntu-latest");
    });

    it("passes the leg's shard to the Action, and merges with the same config and input", function () {
      const { jobs } = wf();
      const action = (steps) => steps.find((s) => String(s.uses).startsWith("doc-detective/github-action@"));
      const run = action(jobs.fixtures.steps);
      // `shard` and `merge_shards` arrived in v2.5.0. YAML parsing drops the
      // pin's `# vX.Y.Z` comment, so read it from the raw file.
      const raw = fs.readFileSync(path.join(process.cwd(), ".github", "workflows", "fixtures.yml"), "utf8");
      const pinned = raw.match(new RegExp(`uses: ${run.uses.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")} # v(\\d+)\\.(\\d+)\\.(\\d+)`));
      assert.ok(pinned, `${run.uses} carries a # vX.Y.Z comment`);
      const [major, minor] = pinned.slice(1).map(Number);
      assert.ok(major > 2 || (major === 2 && minor >= 5), `the action is pinned at v2.5.0 or later, found ${pinned[0]}`);
      assert.equal(run.with.shard, "${{ matrix.shard }}");
      assert.equal(run.with.compare_to, "false");
      const merge = action(jobs["fixtures-merge"].steps);
      assert.equal(merge.uses, run.uses);
      assert.equal(merge.with.merge_shards, "true");
      for (const k of ["version", "config", "input", "compare_to", "exit_on_fail"])
        assert.equal(merge.with[k], run.with[k], k);
    });

    it("requires named PASSes only on whole runs: unsharded and merge legs", function () {
      const { jobs } = wf();
      const gate = (steps) => steps.find((s) => s.name === "Gate on results");
      for (const v of Object.values(gate(jobs.fixtures.steps).env)) assert.match(v, /!matrix\.shard/);
      assert.ok(gate(jobs["fixtures-merge"].steps), "the merge leg gates the merged results");
    });
  });

  describe("iOS leg setup (ADR 01116)", function () {
    const steps = () =>
      parseYaml(
        fs.readFileSync(path.join(process.cwd(), ".github", "workflows", "fixtures.yml"), "utf8")
      ).jobs.fixtures.steps;
    const byName = (name) => steps().find((s) => s.name === name);
    const iosOnly = "runner.os == 'macOS' && matrix.bundle.prebootIos";

    it("restores the WDA products cache before the prebuild and saves it only when they changed", function () {
      const names = steps().map((s) => s.name);
      const restore = byName("Restore WebDriverAgent products");
      const save = byName("Save WebDriverAgent products");
      assert.ok(restore && save, "restore and save steps exist");
      assert.match(restore.uses, /^actions\/cache\/restore@/);
      assert.match(save.uses, /^actions\/cache\/save@/);
      assert.equal(restore.with.path, "~/.dd-cache/ios/wda");
      assert.equal(save.with.path, "~/.dd-cache/ios/wda");
      assert.ok(restore.if.startsWith(iosOnly));
      // Save only on a changed product set, never over the entry just restored.
      assert.match(save.if, /cache-matched-key/);
      assert.ok(names.indexOf("Restore WebDriverAgent products") < names.indexOf("Prebuild WebDriverAgent"));
      assert.ok(names.indexOf("Prebuild WebDriverAgent") < names.indexOf("Save WebDriverAgent products"));
    });

    it("leaves one iOS leg cold, so its run builds WebDriverAgent on first use (ADR 01214)", function () {
      // One leg proves the first-use build. The other keeps the prebuild, so
      // it proves a cached build is used as before.
      const firstUse = BUNDLES.filter((b) => b.wdaFirstUse);
      assert.deepEqual(firstUse.map((b) => b.name), ["mobile-web-ios"]);
      assert.equal(firstUse[0].prebootIos, true);
      assert.equal(selectMatrix([]).find((b) => b.name === "mobile-web-ios").wdaFirstUse, true);
      assert.equal(selectMatrix([]).find((b) => b.name === "apps-ios").wdaFirstUse, undefined);

      // That leg skips every step that would put a build in the cache. The
      // whole condition is compared, so an `||` can't let the leg back in.
      const prebuilt = `${iosOnly} && !matrix.bundle.wdaFirstUse`;
      for (const name of [
        "Restore WebDriverAgent products",
        "Prebuild WebDriverAgent",
        "Key the WebDriverAgent products",
      ]) {
        assert.equal(byName(name).if, prebuilt, `${name} must skip the first-use leg`);
      }
      assert.equal(
        byName("Save WebDriverAgent products").if,
        `${prebuilt} && steps.wda-key.outputs.key != steps.wda-restore.outputs.cache-matched-key`
      );

      // The weekly dd-cache entry can carry a build too, so the leg clears it
      // after that restore and before the run.
      const all = steps();
      const at = (find) => all.findIndex(find);
      const clear = byName("Clear WebDriverAgent products");
      assert.ok(clear, "the clear step exists");
      assert.equal(clear.if, "runner.os == 'macOS' && matrix.bundle.wdaFirstUse");
      assert.equal(clear.run.trim(), "rm -rf ~/.dd-cache/ios/wda");
      const ddCache = at((s) => s.uses === "./.github/actions/dd-cache");
      const cleared = at((s) => s.name === "Clear WebDriverAgent products");
      assert.ok(ddCache >= 0, "the dd-cache step exists");
      assert.ok(ddCache < cleared, "clear after the dd-cache restore");
      assert.ok(
        cleared < at((s) => s.name === "Run ${{ matrix.bundle.name }} fixtures"),
        "clear before the fixture run"
      );
      // With the cache clear, the leg interrupts a build (#1005). The fixture
      // run after it then has to finish the half-built directory.
      const interrupt = byName("Interrupt a WebDriverAgent build");
      assert.equal(interrupt.if, clear.if);
      assert.match(interrupt.run, /check-wda-build-interrupt\.cjs SIGINT install ios --yes/);
      assert.match(interrupt.run, /check-wda-build-interrupt\.cjs SIGTERM .*--input /);
      assert.equal(
        at((s) => s.name === "Interrupt a WebDriverAgent build"),
        cleared + 1,
        "interrupt right after the clear"
      );
      // The leg's bundle-wide PASS rule would let this one spec skip, so the
      // gate names it.
      // The general bundle also names its runCode specs (ADR 01259).
      const requirePass = byName("Gate on results").env.DD_FIXTURES_REQUIRE_PASS_SPECS;
      assert.match(requirePass, /\(matrix\.os == 'macos-latest' && matrix\.bundle\.wdaFirstUse && 'ios-wda-first-use' \|\| ''\)/);
      assert.match(requirePass, /^\$\{\{ !matrix\.shard && matrix\.bundle\.name == 'general' && 'runCode-[^']+' \|\| \(/);
      const spec = JSON.parse(
        fs.readFileSync(
          path.join(process.cwd(), "test", "core-artifacts", "mobile-web-ios", "wda-first-use.spec.json"),
          "utf8"
        )
      );
      assert.equal(spec.specId, "ios-wda-first-use");
    });

    it("bounds the simulator boot wait without GNU timeout, which macOS runners lack", function () {
      const run = byName("Wait for pre-booted simulator").run;
      assert.doesNotMatch(run, /\btimeout\s+\d/);
      assert.match(run, /simctl bootstatus/);
    });
  });

  it("keeps fixtures-debug.yml running the gate's exact fixture steps (drift guard)", function () {
    const read = (f) =>
      parseYaml(fs.readFileSync(path.join(process.cwd(), ".github", "workflows", f), "utf8"));
    const gate = read("fixtures.yml");
    const debug = read("fixtures-debug.yml");
    // A single-leg run is only a faithful sample of a gate leg if it runs the
    // same steps (cache, pre-boot, WDA prebuild, action inputs, gate).
    assert.deepEqual(debug.jobs.fixtures.steps, gate.jobs.fixtures.steps);
    assert.equal(debug.jobs.fixtures.strategy.matrix, "${{ fromJSON(needs.select.outputs.leg) }}");
    assert.equal(debug.jobs.fixtures["timeout-minutes"], gate.jobs.fixtures["timeout-minutes"]);
    // The leg comes from the selector, so bundle attributes can't drift either.
    // A sharded bundle runs whole, as its merge leg (ADR 01277).
    const selectRun = debug.jobs.select.steps.map((s) => s.run || "").join("\n");
    assert.match(selectRun, /for list in --legs-ios --legs-rest --legs-merges; do .*select-fixture-bundles\.cjs "\$list"/);
  });

  it("gates all three android KVM legs on the select job's androidLegs output", function () {
    const wf = parseYaml(
      fs.readFileSync(
        path.join(process.cwd(), ".github", "workflows", "fixtures.yml"),
        "utf8"
      )
    );
    for (const job of [
      "fixtures-android-reuse",
      "fixtures-android-managed",
      "fixtures-android-action",
    ]) {
      assert.equal(wf.jobs[job].needs, "select", `${job} must need select`);
      assert.equal(
        wf.jobs[job].if,
        "needs.select.outputs.androidLegs != 'false'",
        `${job} must gate on androidLegs`
      );
    }
  });
});
