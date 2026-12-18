// Opening and saving a spec for `inspect --input` (ADR 01284).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let readSpecFile, chooseTest, testChoices, writeSpecFile;

describe("inspect spec files", function () {
  let dir;
  before(async function () {
    ({ readSpecFile, chooseTest, testChoices, writeSpecFile } = await import("../dist/recorder/specFile.js"));
  });
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-spec-file-"));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = (name, text) => {
    const p = path.join(dir, name);
    fs.writeFileSync(p, text);
    return p;
  };
  const spec = { specId: "shop", tests: [{ testId: "login", steps: [{ goTo: "https://a.test" }] }, { description: "Cart", steps: [{ click: "Add" }, { find: "Cart" }] }] };

  it("reads JSON and YAML specs, and keeps every field", async function () {
    const json = await readSpecFile(file("a.spec.json", JSON.stringify(spec)));
    assert.equal(json.format, "json");
    assert.deepEqual(json.spec, spec);
    assert.equal(json.path, path.join(dir, "a.spec.json"));
    const yaml = await readSpecFile(file("b.spec.yaml", "specId: shop\ntests:\n  - testId: login\n    steps:\n      - goTo: https://a.test\n"));
    assert.equal(yaml.format, "yaml");
    assert.deepEqual(yaml.spec, { specId: "shop", tests: [{ testId: "login", steps: [{ goTo: "https://a.test" }] }] });
    assert.equal((await readSpecFile(file("c.yml", "tests:\n  - steps:\n      - wait: 1\n"))).format, "yaml");
  });

  it("names each open problem, with its exit code", async function () {
    const fail = (p, message, exitCode) => assert.rejects(readSpecFile(p), (e) => e.message === message && e.exitCode === exitCode);
    const md = file("doc.md", "# Doc");
    await fail(md, `Couldn't open \`${md}\`: \`--input\` takes a spec file (.json, .yaml, or .yml).`, 2);
    const missing = path.join(dir, "none.spec.json");
    await fail(missing, `Couldn't open \`${missing}\`: the file doesn't exist.`, 1);
    const badJson = file("bad.spec.json", "{");
    await fail(badJson, `Couldn't open \`${badJson}\`: it isn't valid JSON.`, 1);
    const badYaml = file("bad.spec.yaml", "tests: [");
    await fail(badYaml, `Couldn't open \`${badYaml}\`: it isn't valid YAML.`, 1);
    const invalid = file("invalid.spec.json", JSON.stringify({ tests: [{ steps: [{ goTo: {} }] }] }));
    await assert.rejects(
      readSpecFile(invalid),
      (e) => e.exitCode === 1 && e.message.startsWith(`Couldn't open \`${invalid}\`: it isn't a valid spec. `) && e.message.endsWith(".")
    );
  });

  it("labels tests by testId, or by position", function () {
    assert.deepEqual(testChoices(spec), [
      { index: 0, testId: "login", label: "login", steps: 1 },
      { index: 1, label: "Test 2", description: "Cart", steps: 2 },
    ]);
  });

  it("chooses the test: by --test, the only test, or none when there are several", function () {
    const p = "/abs/shop.spec.json";
    assert.equal(chooseTest(spec, p, "login"), 0);
    assert.equal(chooseTest({ tests: [{ steps: [] }] }, p), 0);
    assert.equal(chooseTest(spec, p), null);
    assert.throws(
      () => chooseTest({ tests: [{ testId: "login" }, { testId: "cart" }, {}] }, p, "ship"),
      (e) => e.exitCode === 2 && e.message === "Couldn't find test `ship` in `/abs/shop.spec.json`. Its tests are `login`, `cart`, Test 3."
    );
  });

  it("words the usage error for several tests and no way to ask", async function () {
    const { severalTests } = await import("../dist/recorder/specFile.js");
    assert.equal(
      severalTests({ tests: [{ testId: "login" }, { testId: "cart" }, { testId: "pay" }] }, "/abs/docs.spec.json"),
      "Couldn't choose a test: `/abs/docs.spec.json` has 3. Pick one with `--test`: `login`, `cart`, `pay`."
    );
  });

  it("writes JSON or YAML by the file's extension", async function () {
    const j = path.join(dir, "out.spec.json");
    await writeSpecFile(j, spec);
    assert.equal(fs.readFileSync(j, "utf8"), JSON.stringify(spec, null, 2) + "\n");
    const y = path.join(dir, "deeper", "out.spec.yaml");
    await writeSpecFile(y, spec);
    assert.deepEqual((await readSpecFile(y)).spec, spec);
  });

  it("never overwrites a file unless told to", async function () {
    const j = path.join(dir, "keep.spec.json");
    fs.writeFileSync(j, "keep");
    await assert.rejects(writeSpecFile(j, spec), { code: "EEXIST" });
    assert.equal(fs.readFileSync(j, "utf8"), "keep");
    await writeSpecFile(j, spec, { overwrite: true });
    assert.deepEqual((await readSpecFile(j)).spec, spec);
  });

  describe("Arazzo documents (ADR 01298)", function () {
    const VAR = "ARAZZO_OPEN_ID";
    afterEach(() => delete process.env[VAR]);
    // A path parameter, so the translation reads the OpenAPI description.
    const arazzo = (step = {}) => ({
      arazzo: "1.0.0",
      sourceDescriptions: [{ name: "api", url: "./api/openapi.json" }, { name: "web", url: "https://x.test/openapi.json" }],
      workflows: [
        {
          workflowId: "read",
          inputs: { type: "object", properties: { [VAR]: { type: "string", default: "42" } } },
          steps: [{ stepId: "get", operationId: "$sourceDescriptions.api.getUser", parameters: [{ name: "id", in: "path", value: `$inputs.${VAR}` }], ...step }],
        },
      ],
    });
    const open = (doc) => {
      doc.sourceDescriptions = doc.sourceDescriptions.slice(0, 1); // Nothing remote to load.
      fs.mkdirSync(path.join(dir, "api"), { recursive: true });
      file("api/openapi.json", JSON.stringify({ openapi: "3.0.3", servers: [{ url: "https://api.test" }], paths: { "/users/{id}": { get: { operationId: "getUser", responses: {} } } } }));
      return file("a.arazzo.json", JSON.stringify(doc));
    };

    it("opens as the spec it translates to, with a test per workflow, and sets unset input defaults", async function () {
      const input = open(arazzo());
      const opened = await readSpecFile(input);
      assert.equal(opened.arazzo, true);
      assert.equal(opened.path, input);
      assert.deepEqual(opened.spec.tests.map((t) => t.testId), ["read"]);
      assert.equal(opened.spec.tests[0].steps[0].httpRequest.url, `https://api.test/users/$${VAR}`);
      assert.equal(process.env[VAR], "42");
      process.env[VAR] = "mine";
      await readSpecFile(input);
      assert.equal(process.env[VAR], "mine");
      assert.equal((await readSpecFile(file("s.json", JSON.stringify(spec)))).arazzo, undefined);
    });

    it("keeps a value from the config's `loadVariables` file over an input's default, as `run` does", async function () {
      const previous = process.env.DOC_DETECTIVE_CONFIG;
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({ loadVariables: file("my.env", `${VAR}=from-file\n`) });
      try {
        await readSpecFile(open(arazzo()));
        assert.equal(process.env[VAR], "from-file");
      } finally {
        if (previous === undefined) delete process.env.DOC_DETECTIVE_CONFIG;
        else process.env.DOC_DETECTIVE_CONFIG = previous;
      }
    });

    it("names each problem when it can't translate, and sets no defaults when the spec isn't valid", async function () {
      const input = open(arazzo({ operationId: undefined, parameters: undefined, workflowId: "other" }));
      await assert.rejects(readSpecFile(input), {
        exitCode: 1,
        message: `Couldn't open \`${input}\`: couldn't translate the Arazzo document: workflow \`read\` step \`get\`: steps that run another workflow (\`workflowId\` \`other\`) aren't supported.`,
      });
      open(arazzo({ description: { not: "text" } }));
      await assert.rejects(readSpecFile(input), (e) => e.exitCode === 1 && e.message.startsWith(`Couldn't open \`${input}\`: it isn't a valid spec. `));
      assert.equal(process.env[VAR], undefined);
      open(arazzo());
      fs.rmSync(path.join(dir, "api", "openapi.json"));
      await assert.rejects(readSpecFile(input), (e) => e.exitCode === 1 && e.message.startsWith(`Couldn't open \`${input}\`: couldn't read `));
    });

    it("refuses to save over the document, in any spelling, and never counts it as the file to overwrite", async function () {
      const { saveArazzoTo, savesOver } = await import("../dist/recorder/specFile.js");
      const input = open(arazzo());
      const opened = await readSpecFile(input);
      const spellings = [input, path.relative(process.cwd(), input), path.join(dir, "api", "..") + path.sep + "a.arazzo.json"];
      if (process.platform === "win32") spellings.push(input.toUpperCase());
      for (const output of spellings)
        assert.throws(() => saveArazzoTo(opened, output), {
          exitCode: 2,
          message: `Couldn't save to \`${input}\`: it's the Arazzo document \`--input\` opened. Choose another file with \`--output\`.`,
        });
      assert.equal(savesOver(opened, input), false);
      const plain = file("s.json", JSON.stringify(spec));
      assert.equal(savesOver(await readSpecFile(plain), plain), true);
    });

    it("resolves from the working directory under `relativePathBase: \"cwd\"`, and saves the paths as written", async function () {
      const { saveArazzoTo } = await import("../dist/recorder/specFile.js");
      const cwd = process.cwd();
      const previous = process.env.DOC_DETECTIVE_CONFIG;
      const doc = arazzo();
      doc.sourceDescriptions[0].url = "./cwd.json";
      const input = open(doc);
      file("cwd.json", "{}"); // Beside the document, and not the one to read.
      fs.mkdirSync(path.join(dir, "work"));
      fs.copyFileSync(path.join(dir, "api", "openapi.json"), path.join(dir, "work", "cwd.json"));
      try {
        process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({ relativePathBase: "cwd" });
        process.chdir(path.join(dir, "work"));
        const opened = await readSpecFile(input);
        assert.equal(opened.spec.tests[0].steps[0].httpRequest.url, `https://api.test/users/$${VAR}`);
        saveArazzoTo(opened, path.join(dir, "out", "a.spec.json"));
        assert.equal(opened.spec.openApi[0].descriptionPath, "./cwd.json");
        assert.equal(opened.base, process.cwd());
      } finally {
        process.chdir(cwd);
        if (previous === undefined) delete process.env.DOC_DETECTIVE_CONFIG;
        else process.env.DOC_DETECTIVE_CONFIG = previous;
      }
    });

    it("rewrites a relative `descriptionPath` to resolve from the saved file's folder, and keeps a URL", async function () {
      const { saveArazzoTo } = await import("../dist/recorder/specFile.js");
      const opened = await readSpecFile(open(arazzo()));
      opened.spec.openApi.push({ name: "web", descriptionPath: "https://x.test/openapi.json" });
      saveArazzoTo(opened, path.join(dir, "out", "specs", "a.spec.json"));
      assert.deepEqual(opened.spec.openApi.map((e) => e.descriptionPath), ["../../api/openapi.json", "https://x.test/openapi.json"]);
      assert.equal(opened.base, path.join(dir, "out", "specs"));
      // A variable that holds an absolute path or a URL stays as written; another moves with the file.
      process.env[VAR] = path.join(dir, "api");
      try {
        const again = await readSpecFile(open(arazzo()));
        again.spec.openApi = [{ name: "a", descriptionPath: `$${VAR}/openapi.json` }, { name: "b", descriptionPath: "$ARAZZO_UNSET_DIR/b.json" }];
        saveArazzoTo(again, path.join(dir, "out", "a.spec.json"));
        assert.deepEqual(again.spec.openApi.map((e) => e.descriptionPath), [`$${VAR}/openapi.json`, "../$ARAZZO_UNSET_DIR/b.json"]);
      } finally {
        delete process.env[VAR];
      }
    });
  });
});
