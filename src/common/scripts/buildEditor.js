// Bundles <dd-test-editor> for browsers as one ES module, dist/editor/index.js,
// which `doc-detective-common/editor` exports (ADR 01270). It inlines the v3
// source schemas (the form's fields) and the precompiled validators (its
// errors), so it runs after generateValidators.js.
import { build } from "esbuild";
import { readdir, readFile, stat } from "fs/promises";
import { fileURLToPath } from "url";
import path from "path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcSchemas = path.join(root, "src", "schemas", "src_schemas");
const outfile = path.join(root, "dist", "editor", "index.js");

const editorInputs = {
  name: "editor-inputs",
  setup(build) {
    build.onResolve({ filter: /^dd-editor:schemas$/ }, () => ({ path: "schemas", namespace: "dd-editor" }));
    build.onLoad({ filter: /.*/, namespace: "dd-editor" }, async () => {
      const files = (await readdir(srcSchemas)).filter((f) => f.endsWith("_v3.schema.json"));
      const entries = await Promise.all(
        files.map(async (f) => [f.replace(".schema.json", ""), JSON.parse(await readFile(path.join(srcSchemas, f), "utf8"))])
      );
      return { contents: `export default ${JSON.stringify(Object.fromEntries(entries))};`, loader: "js" };
    });
    // validate()'s non-mutating probe set; the editor never loads it.
    build.onResolve({ filter: /validatorsCheck\.cjs$/ }, () => ({ path: "check", namespace: "dd-editor-empty" }));
    build.onLoad({ filter: /.*/, namespace: "dd-editor-empty" }, () => ({ contents: "module.exports = {};", loader: "js" }));
  },
};

await build({
  entryPoints: [path.join(root, "src", "editor", "element.js")],
  outfile,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "none",
  plugins: [editorInputs],
});

console.log(`Bundled the test editor at dist/editor/index.js (${Math.round((await stat(outfile)).size / 1024)} KB)`);
