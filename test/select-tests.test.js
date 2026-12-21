// Per-file mocha selection on a pull request (ADR 01269).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { scanImports, buildGraph, isBuiltBinTest, selectTests } = require("../scripts/select-tests.cjs");
const shard = require("../scripts/run-test-shard.cjs");

describe("select-tests (ADR 01269)", function () {
  describe("scanImports", function () {
    it("finds static, re-export, dynamic, and require specifiers", function () {
      const src = [
        `import a from "./a.js";`,
        `import { b } from '../b.js';`,
        `import "./side.js";`,
        `export * from "./c.js";`,
        `export { d } from './d.js';`,
        `const e = await import("./e.js");`,
        `const f = require('./f.cjs');`,
        `import x from "node:fs";`,
      ].join("\n");
      for (const s of ["./a.js", "../b.js", "./side.js", "./c.js", "./d.js", "./e.js", "./f.cjs", "node:fs"])
        assert.ok(scanImports(src).includes(s), s);
    });

    it("counts a relative .js path in any string as an edge, so spawned workers count", function () {
      const src = 'spawn(process.execPath, [path.join(__dirname, "ptyProbeWorker.js")]);\nfork(`./w/worker.js`);';
      assert.ok(scanImports(src).includes("ptyProbeWorker.js"));
      assert.ok(scanImports(src).includes("./w/worker.js"));
    });
  });

  describe("buildGraph", function () {
    it("resolves relative specifiers to files that exist and drops the rest", function () {
      const graph = buildGraph({
        "dist/core/a.js": `import "./b.js"; import "../utils.js"; import "lodash"; import "./missing.js";`,
        "dist/core/b.js": "",
        "dist/utils.js": "",
        "test/a.test.js": `import { a } from "../dist/core/a.js";`,
      });
      assert.deepEqual([...graph.get("dist/core/a.js")].sort(), ["dist/core/b.js", "dist/utils.js"]);
      assert.deepEqual([...graph.get("test/a.test.js")], ["dist/core/a.js"]);
    });

    it("resolves a bare file name next to the importer, as path.join(__dirname, ...) does", function () {
      const graph = buildGraph({
        "dist/core/spawner.js": 'fork(path.join(__dirname, "worker.js"))',
        "dist/core/worker.js": "",
      });
      assert.deepEqual([...graph.get("dist/core/spawner.js")], ["dist/core/worker.js"]);
    });
  });

  describe("isBuiltBinTest", function () {
    it("matches tests that run the CLI or a dist file by path", function () {
      assert.ok(isBuiltBinTest(`spawnSync("node", ["bin/doc-detective.js"])`));
      assert.ok(isBuiltBinTest(`const cli = path.join(root, "bin", "doc-detective.js")`));
      assert.ok(isBuiltBinTest("execFileSync(node, [`dist/index.js`])"));
      assert.ok(isBuiltBinTest(`path.join(repoRoot, 'dist', 'cli.js')`));
    });

    it("leaves ordinary imports alone", function () {
      assert.ok(!isBuiltBinTest(`import { a } from "../dist/core/a.js";`));
    });
  });

  describe("selectTests", function () {
    const graph = buildGraph({
      "dist/core/a.js": `import "./b.js";`,
      "dist/core/b.js": "",
      "dist/core/c.js": "",
      "dist/core/masking.js": "",
      "test/hooks.js": `import "../dist/core/masking.js";`,
      "test/helper.js": `import "../dist/core/a.js";`,
      "test/a.test.js": `import "./helper.js";`,
      "test/b.test.js": `import "../dist/core/b.js";`,
      "test/c.test.js": `import "../dist/core/c.js";`,
      "test/cli.test.js": "",
    });
    const tests = ["test/a.test.js", "test/b.test.js", "test/c.test.js", "test/cli.test.js"];
    const builtBin = ["test/cli.test.js"];
    const pick = (changed) => selectTests({ changed, graph, tests, builtBin });

    it("runs every test when it can't tell what changed", function () {
      assert.equal(pick(undefined), null);
      assert.equal(pick([]), null);
    });

    it("runs every test for any path outside src/**/*.ts and test/*.test.js", function () {
      for (const f of [
        "src/common/src/schemas/step_v3.schema.json",
        "src/common/src/validate.ts",
        "src/core/data.json",
        "src/types/global.d.ts",
        "test/hooks.js",
        "test/helper.js",
        "test/server/index.js",
        "test/core-artifacts/http/a.spec.json",
        ".mocharc.yml",
        "package.json",
        "scripts/x.cjs",
        "bin/doc-detective.js",
        ".github/workflows/test.yml",
        "README.md",
      ])
        assert.equal(pick(["src/core/c.ts", f]), null, f);
    });

    it("runs the tests that import a changed source, through helpers and transitively, plus the built-bin tests", function () {
      assert.deepEqual(pick(["src/core/b.ts"]), ["test/a.test.js", "test/b.test.js", "test/cli.test.js"]);
      assert.deepEqual(pick(["src/core/c.ts"]), ["test/c.test.js", "test/cli.test.js"]);
    });

    it("runs a changed test file on its own, without the built-bin tests", function () {
      assert.deepEqual(pick(["test/b.test.js"]), ["test/b.test.js"]);
    });

    it("drops a deleted test file", function () {
      assert.deepEqual(pick(["test/gone.test.js", "test/b.test.js"]), ["test/b.test.js"]);
    });

    it("runs every test when a change reaches test/hooks.js, which every mocha process loads", function () {
      assert.equal(pick(["src/core/masking.ts"]), null);
    });

    it("runs every test when a source has no built file to follow", function () {
      assert.equal(pick(["src/core/new.ts"]), null);
    });

    it("normalizes Windows separators", function () {
      assert.deepEqual(pick(["src\\core\\c.ts"]), ["test/c.test.js", "test/cli.test.js"]);
    });
  });
});

describe("run-test-shard --files (ADR 01269)", function () {
  const SCRIPT = path.join(process.cwd(), "scripts", "run-test-shard.cjs");

  it("partitions only the listed files, and every shard together runs exactly them", function () {
    const files = ["a.test.js", "b.test.js", "c.test.js", "core-core.test.js", "d.test.js"];
    const ran = [1, 2, 3, 4].flatMap((i) => shard.planShard(files, i, 4).flatMap((r) => r.files));
    assert.deepEqual([...new Set(ran)].sort(), [...files].sort());
  });

  it("reads the list from --files, ignores unknown names, and exits 0 for an empty shard", function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shard-files-"));
    try {
      const list = path.join(dir, "files.txt");
      fs.writeFileSync(list, "test/select-tests-shard-fixture-absent.test.js\n");
      const r = spawnSync(process.execPath, [SCRIPT, "2", "4", "--files", list], { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /no test files/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolveFiles keeps only listed files that exist in test/", function () {
    const all = ["a.test.js", "b.test.js"];
    assert.deepEqual(shard.resolveFiles(all, "test/b.test.js\n\ntest/zzz.test.js\r\n"), ["b.test.js"]);
    assert.deepEqual(shard.resolveFiles(all, null), all);
  });
});
