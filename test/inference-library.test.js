import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { importInference, InferenceUnusableError } from "../dist/core/inferenceLibrary.js";

// The shared @hawkeyexl/inference loader (ADR 01312). A forced reinstall
// replaces the package at the same path, and Node caches ES modules by URL, so
// the loader must import the installed version under its own URL. These tests
// use real files in a temp runtime cache; only the npm install is replaced, by
// one that writes the new version's files.

const NAME = "@hawkeyexl/inference";

// `source` replaces the entry file, such as with a damaged one.
function writeVersion(cacheDir, version, source = `export const version = ${JSON.stringify(version)};\n`) {
  const runtime = path.join(cacheDir, "runtime");
  const pkg = path.join(runtime, "node_modules", ...NAME.split("/"));
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(runtime, "package.json"), JSON.stringify({ name: "runtime", private: true }));
  fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: NAME, version, type: "module", main: "index.js" }));
  fs.writeFileSync(path.join(pkg, "index.js"), source);
}

describe("importInference: a reinstall loads the new version (ADR 01312)", function () {
  let cacheDir;
  beforeEach(function () {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "inference-loader-"));
  });
  afterEach(function () {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });
  // Only 0.8.0 serves; the shim copy in node_modules has no `version` export.
  const needs080 = (lib) => (lib?.version === "0.8.0" ? undefined : "it isn't 0.8.0");

  it("imports the installed version, not the module Node cached before the install", async function () {
    writeVersion(cacheDir, "0.7.0");
    let installs = 0;
    const lib = await importInference({ cacheDir }, needs080, {
      install: async () => {
        installs++;
        writeVersion(cacheDir, "0.8.0");
      },
    });
    assert.equal(installs, 1);
    assert.equal(lib.version, "0.8.0");
  });

  it("throws, naming why, when the installed copy still can't serve", async function () {
    writeVersion(cacheDir, "0.7.0");
    await assert.rejects(
      importInference({ cacheDir }, needs080, { install: async () => writeVersion(cacheDir, "0.7.1") }),
      { name: "InferenceUnusableError", why: "it isn't 0.8.0", message: "Couldn't load @hawkeyexl/inference after installing it into the runtime cache: it isn't 0.8.0" }
    );
  });

  // Damaged copies that resolve but reject on import. Node keeps a module that
  // threw, and one that loaded, for its URL; the repair is at the same version.
  const damaged = {
    "a missing chunk": 'import "./missing.js";\n',
    "a throw while loading": 'throw new Error("damaged");\n',
    "a missing export": "export const other = 1;\n",
  };
  for (const [title, source] of Object.entries(damaged)) {
    it(`reinstalls a damaged cached copy, and loads its repair at the same version: ${title}`, async function () {
      writeVersion(cacheDir, "0.8.0", source);
      let installs = 0;
      const install = async () => {
        installs++;
        await new Promise((resolve) => setTimeout(resolve, 50)); // Past the file system's timestamp granularity.
        writeVersion(cacheDir, "0.8.0");
      };
      const lib = await importInference({ cacheDir }, needs080, { install });
      assert.equal(lib.version, "0.8.0");
      // The next caller loads the repaired copy, without another install.
      assert.equal(await importInference({ cacheDir }, needs080, { install }), lib);
      assert.equal(installs, 1);
    });
  }

  it("a copy still damaged after the install is unusable, with the import error as its cause", async function () {
    const source = damaged["a missing chunk"];
    writeVersion(cacheDir, "0.8.0", source);
    await assert.rejects(importInference({ cacheDir }, needs080, { install: async () => writeVersion(cacheDir, "0.8.0", source) }), (error) => {
      assert.ok(error instanceof InferenceUnusableError, `${error}`);
      assert.equal(error.why, "the installed `@hawkeyexl/inference` couldn't be loaded.");
      assert.equal(error.cause.code, "ERR_MODULE_NOT_FOUND");
      return true;
    });
  });

  it("an install that leaves no entry file is unusable too", async function () {
    const install = async () => {
      writeVersion(cacheDir, "0.8.0");
      fs.rmSync(path.join(cacheDir, "runtime", "node_modules", ...NAME.split("/"), "index.js"));
    };
    writeVersion(cacheDir, "0.7.0");
    await assert.rejects(importInference({ cacheDir }, needs080, { install }), { name: "InferenceUnusableError", why: "the installed `@hawkeyexl/inference` couldn't be loaded." });
  });

  it("a failed install rejects with its own error, a damaged copy or not", async function () {
    writeVersion(cacheDir, "0.8.0", damaged["a missing chunk"]);
    const offline = new Error("npm install exited with code 1");
    await assert.rejects(importInference({ cacheDir }, needs080, { install: async () => { throw offline; } }), (error) => error === offline);
  });
});
