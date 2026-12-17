import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { widgetPlugins } from "../scripts/buildWidget.mjs";
import { validate } from "../dist/common/src/validate.js";

// Generated ids (specId, testId, stepId) differ per call.
const scrub = (result) =>
  JSON.parse(JSON.stringify(result).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>"));

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// Bundles `source` with the widget's plugins for Node, so a test can compare it
// with the unbundled build.
async function bundle(dir, name, source) {
  const outfile = path.join(dir, `${name}.mjs`);
  await build({
    stdin: { contents: source, resolveDir: root, loader: "ts" },
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    logLevel: "silent",
    plugins: widgetPlugins(),
  });
  return import(pathToFileURL(outfile).href);
}

describe("widget bundle", function () {
  this.timeout(120000);
  let dir;
  before(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-widget-"))));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("keeps the element entry under 60 kB gzipped", function () {
    const entry = path.join(root, "dist", "widget", "doc-detective-widget.js");
    assert.ok(fs.existsSync(entry), "run `npm run build:widget` first");
    const gzipped = gzipSync(fs.readFileSync(entry)).length;
    assert.ok(gzipped < 60 * 1024, `the entry is ${(gzipped / 1024).toFixed(1)} kB gzipped`);
  });

  it("compiles no code from text, so a page needn't allow `'unsafe-eval'`", function () {
    const files = fs.globSync("dist/widget/{doc-detective-widget,chunks/*}.js", { cwd: root });
    assert.ok(files.length > 5, "run `npm run build:widget` first");
    for (const file of files) {
      const found = fs.readFileSync(path.join(root, file), "utf8").match(/.{0,40}(?<![\w$])(?:Function|eval)(?![\w$]).{0,40}/g);
      assert.equal(found, null, `${file}: ${found}`);
    }
  });

  it("ships the demo page", function () {
    assert.ok(fs.existsSync(path.join(root, "dist", "widget", "demo.html")));
  });

  it("validates and normalizes specs exactly like the Node build", async function () {
    const bundled = await bundle(dir, "validate", 'export { validate } from "./src/common/src/validate.ts";');
    const steps = [
      { goTo: "http://localhost:8092" },
      { find: "Text" },
      { click: "Text" },
      { type: "abc" },
      { httpRequest: "http://localhost:8093/api/users" },
      { httpRequest: { url: "http://localhost:8093/api/users", method: "post", request: { body: { a: 1 } } } },
      { checkLink: "http://localhost:8092" },
      { runShell: "echo hi" },
      { runCode: { language: "javascript", code: "1" } },
      { screenshot: "a.png" },
      { wait: 100 },
      { record: "a.mp4" },
      { stopRecord: true },
      { loadVariables: ".env" },
      { checkFile: "a.txt" },
      { dragAndDrop: { source: "a", target: "b" } },
      { saveCookie: "session" },
      { loadCookie: "session" },
      { runBrowserScript: "return 1" },
      { swipe: { direction: "up" } },
      { startSurface: { process: "node server.js", name: "srv", tty: {} } },
      { startSurface: [{ app: "notepad.exe" }, { browser: "chrome" }] },
    ];
    const cases = [
      { schemaKey: "spec_v3", object: { tests: [{ steps }] } },
      ...steps.map((object) => ({ schemaKey: "step_v3", object })),
      // A v2 step takes the compatibility path, which uses the probe stub.
      { schemaKey: "step_v3", object: { action: "goTo", url: "http://localhost:8092" } },
      { schemaKey: "step_v3", object: { goTo: 5 } },
    ];
    for (const { schemaKey, object } of cases) {
      const expected = scrub(validate({ schemaKey, object: structuredClone(object) }));
      const actual = scrub(bundled.validate({ schemaKey, object: structuredClone(object) }));
      assert.deepEqual(actual, expected, JSON.stringify(object));
    }
    assert.equal(validate({ schemaKey: "spec_v3", object: cases[0].object }).valid, true);
  });

  it("stubs jq-web with an error that names the widget", async function () {
    const { default: jq } = await bundle(dir, "jq", 'import jq from "jq-web"; export default jq;');
    const loaded = await jq;
    assert.throws(() => loaded.json({}, "."), /^Error: Couldn't run the jq expression: the browser widget doesn't run jq\.$/);
  });

  it("stubs fs, which json-schema-ref-parser's file resolver imports, with an error that names the widget", async function () {
    const { fs: stub } = await bundle(dir, "fs", 'export * as fs from "fs";');
    await assert.rejects(stub.promises.readFile("/a.json"), /^Error: Couldn't read \/a\.json: the browser widget has no file system\.$/);
  });

  it("dereferences an OpenAPI description with no global Buffer, as in a browser", async function () {
    const outfile = path.join(dir, "deref.mjs");
    await build({
      stdin: { contents: 'export { loadDescriptionFromUrl as load } from "./src/core/portable/openapi.ts";', resolveDir: root, loader: "ts" },
      outfile,
      bundle: true,
      format: "esm",
      platform: "node",
      logLevel: "silent",
      plugins: widgetPlugins(),
    });
    const files = {
      "https://x.test/a.json": JSON.stringify({ openapi: "3.0.3", paths: { "/a": { get: { responses: { 200: { content: { "application/json": { schema: { $ref: "b.json" } } } } } } } } }),
      "https://x.test/b.json": JSON.stringify({ type: "integer" }),
    };
    // Node's own fetch internals load lazily and need Buffer: load them first.
    await (await fetch("data:,warm")).text();
    const saved = globalThis.Buffer;
    delete globalThis.Buffer;
    try {
      const { load } = await import(pathToFileURL(outfile).href);
      const definition = await load("https://x.test/a.json", async (url) => files[url]);
      assert.deepEqual(definition.paths["/a"].get.responses[200].content["application/json"].schema, { type: "integer" });
    } finally {
      globalThis.Buffer = saved;
    }
  });

  it("leaves no Node import for a site's own bundler to resolve", async function () {
    // A site can `import "doc-detective/widget"` and bundle it. json-schema-ref-parser
    // hides a `node:dns/promises` import in a variable, which minifying inlines.
    const outfile = path.join(dir, "site.mjs");
    const shared = { bundle: true, format: "esm", platform: "browser", target: "es2022", write: true, logLevel: "silent" };
    await build({
      ...shared,
      stdin: { contents: 'export { loadDescriptionFromUrl } from "./src/core/portable/openapi.ts";', resolveDir: root },
      minify: true,
      outfile,
      plugins: widgetPlugins(),
    });
    await build({ ...shared, entryPoints: [outfile], outfile: path.join(dir, "site-bundled.mjs") });
  });

  it("refuses to bundle the dereferenced schemas outside normalize", async function () {
    await assert.rejects(bundle(dir, "schemas", 'export { schemas } from "./src/common/src/schemas/index.ts";'), /55 MB/);
  });
});
