// Linux-first fixture legs on a pull request (ADR 01269): which OSes, whether
// the iOS legs, and the `general` bundle split into two legs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { parse as parseYaml } from "yaml";

const require = createRequire(import.meta.url);
const { selectLegs, selectMatrix, OSES } = require("../scripts/select-fixture-bundles.cjs");

const key = (l) => `${l.os}|${l.bundle.name}`;
const SCRIPT = path.join(process.cwd(), "scripts", "select-fixture-bundles.cjs");

describe("fixture legs per platform (ADR 01269)", function () {
  it("keeps the full grid with no options, as the release gate needs", function () {
    const { ios, rest } = selectLegs(["src/core/utils.ts"], {});
    const grid = OSES.flatMap((os) => selectMatrix(["src/core/utils.ts"]).map((b) => `${os}|${b.name}`));
    assert.deepEqual([...ios, ...rest].map(key).sort(), grid.sort());
  });

  it("runs only the listed OSes", function () {
    const { ios, rest } = selectLegs(["src/core/utils.ts"], { oses: ["ubuntu-latest"] });
    assert.deepEqual(ios, []);
    assert.ok(rest.length > 0);
    assert.ok(rest.every((l) => l.os === "ubuntu-latest"));
  });

  it("drops the macOS iOS legs when iOS is off, and keeps the rest of macOS", function () {
    const { ios, rest } = selectLegs(["src/core/utils.ts"], {
      oses: ["ubuntu-latest", "macos-latest"],
      ios: false,
    });
    assert.deepEqual(ios, []);
    assert.ok(rest.some((l) => l.os === "macos-latest" && l.bundle.name === "general"));
    assert.ok(!rest.some((l) => l.os === "macos-latest" && l.bundle.prebootIos));
  });

  it("keeps the iOS legs when iOS is on", function () {
    const { ios } = selectLegs(["src/core/utils.ts"], { oses: ["ubuntu-latest", "macos-latest"], ios: true });
    assert.deepEqual(ios.map(key).sort(), ["macos-latest|apps-ios", "macos-latest|mobile-web-ios"]);
  });

  it("ignores unknown OS names and falls back to every OS for an empty list", function () {
    const legs = (oses) => selectLegs(["src/a.ts"], { oses }).rest.map((l) => l.os);
    assert.deepEqual([...new Set(legs([]))].sort(), [...OSES].sort());
    assert.deepEqual([...new Set(legs(["solaris"]))].sort(), [...OSES].sort());
  });

  describe("split", function () {
    const general = () => selectMatrix(["src/a.ts"]).find((b) => b.name === "general");
    const halves = () =>
      selectLegs(["src/a.ts"], { oses: ["ubuntu-latest"], split: true }).rest
        .filter((l) => l.bundle.name === "general" || l.bundle.name === "general-2")
        .map((l) => l.bundle);

    it("runs general as two legs per OS, the first keeping the name general", function () {
      assert.deepEqual(halves().map((b) => b.name), ["general", "general-2"]);
    });

    it("keeps the runCode dirs in the half named general, where fixtures.yml sets up their toolchains", function () {
      // fixtures.yml keys the runCode toolchain setup and the required runCode
      // PASS list on bundle.name == 'general'.
      const [first, second] = halves().map((b) => b.input.split(","));
      for (const dir of ["test/core-artifacts/process", "test/core-artifacts/cli"]) {
        assert.ok(first.includes(dir), dir);
        assert.ok(!second.includes(dir), dir);
      }
    });

    it("covers exactly general's inputs, with nothing doubled", function () {
      const parts = halves().map((b) => b.input.split(","));
      const union = parts.flat();
      assert.equal(new Set(union).size, union.length);
      assert.deepEqual(union.sort(), general().input.split(",").sort());
      for (const p of parts) assert.ok(p.length > 0);
    });

    it("keeps general's timeout on both halves", function () {
      for (const b of halves()) assert.equal(b.timeout, general().timeout);
    });

    it("leaves general whole without the option", function () {
      const names = selectLegs(["src/a.ts"], { oses: ["ubuntu-latest"] }).rest.map((l) => l.bundle.name);
      assert.ok(names.includes("general"));
      assert.ok(!names.includes("general-2"));
    });
  });

  it("takes --oses, --no-ios, and --split on the command line", function () {
    const run = (...args) =>
      JSON.parse(
        spawnSync(process.execPath, [SCRIPT, ...args], { input: "src/a.ts\n", encoding: "utf8" }).stdout
      ).include;
    const rest = run("--legs-rest", "--oses", "ubuntu-latest,macos-latest", "--no-ios", "--split");
    assert.ok(rest.every((l) => ["ubuntu-latest", "macos-latest"].includes(l.os)));
    assert.ok(rest.some((l) => l.bundle.name === "general-2"));
    assert.ok(rest.some((l) => l.bundle.name === "general"));
    assert.deepEqual(run("--legs-ios", "--oses", "ubuntu-latest,macos-latest", "--no-ios"), []);
    assert.equal(run("--legs-ios").length, 2, "no flags keeps today's iOS legs");
  });
});

describe("fixtures.yml platform inputs (ADR 01269)", function () {
  const wf = () =>
    parseYaml(fs.readFileSync(path.join(process.cwd(), ".github", "workflows", "fixtures.yml"), "utf8"));

  it("declares oses, ios, android, and split inputs that default to the full grid", function () {
    const inputs = wf().on.workflow_call.inputs;
    assert.equal(inputs.oses.type, "string");
    assert.deepEqual(JSON.parse(inputs.oses.default), OSES);
    for (const name of ["ios", "android"]) {
      assert.equal(inputs[name].type, "boolean");
      assert.equal(inputs[name].default, true);
    }
    assert.equal(inputs.split.type, "boolean");
    assert.equal(inputs.split.default, false);
  });

  it("hands the inputs to the selector, and turns the Android legs off when android is false", function () {
    const step = wf().jobs.select.steps.find((s) => s.id === "pick");
    assert.match(step.env.OSES, /inputs\.oses/);
    assert.match(step.env.IOS, /inputs\.ios/);
    assert.match(step.env.ANDROID, /inputs\.android/);
    assert.match(step.env.SPLIT, /inputs\.split/);
    // The input decides outright: an explicit opt-in (ci:android, ci:all-os,
    // an Android path) must not be pruned away by androidLegsRelevant.
    assert.match(step.run, /\[ "\$ANDROID" = "false" \] && androidLegs=false \|\| androidLegs=true/);
  });

  it("waits only when iOS legs are queued", function () {
    const [step] = wf().jobs.stagger.steps;
    assert.match(step.env.IOS_LEGS, /needs\.select\.outputs\.iosLegs/);
    assert.match(step.run, /"\$IOS_LEGS" = '\{"include":\[\]\}'/);
    assert.match(step.run, /sleep 60/);
  });
});

describe("fixtures-debug.yml can debug a PR's split legs (ADR 01269)", function () {
  it("takes a split input, off by default, and passes it to both selector calls", function () {
    const wf = parseYaml(
      fs.readFileSync(path.join(process.cwd(), ".github", "workflows", "fixtures-debug.yml"), "utf8")
    );
    const input = wf.on.workflow_dispatch.inputs.split;
    assert.equal(input.type, "boolean");
    assert.equal(input.default, false);
    const step = wf.jobs.select.steps.find((s) => s.id === "pick");
    assert.match(String(step.env.SPLIT), /inputs\.split/);
    assert.equal((step.run.match(/--legs-(ios|rest) "\$\{scope\[@\]\}"/g) || []).length, 2);
  });
});
