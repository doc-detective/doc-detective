// Bundles <doc-detective-run> for browsers into dist/widget/: a small ESM entry,
// doc-detective-widget.js, plus the chunks it import()s on the first run (the
// portable core with src/common's validate and normalize). It follows
// src/common/scripts/buildEditor.js: inline the precompiled validators, and
// swap out what can't ship to a browser. Run after `npm run build:common`.
import { build } from "esbuild";
import { copyFile, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const commonDist = path.join(root, "src", "common", "dist", "schemas");
const outdir = path.join(root, "dist", "widget");

// The component schemas normalize reads: an action's object form, and
// startSurface's descriptors (src/common/src/normalize/startSurface.ts).
const COMPONENTS = new Set(["object", "appDescriptor", "browserDescriptor", "processDescriptor"]);

/**
 * A copy of `schema` holding only what normalize's applyDefaults reads (see
 * plainDefaults in src/common/src/normalize/helpers.ts): `default`, `type`,
 * `required`, whether `oneOf` or `if` is set, and the `anyOf`, `allOf`,
 * `properties` and the component schemas it walks. Defaults come out the
 * same, from ~100 kB instead of the 55 MB dereferenced schemas.json.
 */
export function pruneForDefaults(schema) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return schema;
  const out = {};
  if ("default" in schema) out.default = schema.default;
  for (const key of ["type", "required"]) if (key in schema) out[key] = schema[key];
  for (const key of ["oneOf", "if"]) if (schema[key]) out[key] = true;
  if (schema.anyOf) out.anyOf = schema.anyOf.map(pruneForDefaults);
  if (schema.allOf) out.allOf = schema.allOf.map(pruneForDefaults);
  if (schema.properties) out.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, pruneForDefaults(v)]));
  const kept = Object.entries(schema.components?.schemas ?? {}).filter(([key]) => COMPONENTS.has(key));
  if (kept.length) out.components = { schemas: Object.fromEntries(kept.map(([key, value]) => [key, pruneForDefaults(value)])) };
  return out;
}

const JQ_STUB = `const unavailable = () => { throw new Error("Couldn't run the jq expression: the browser widget doesn't run jq."); };
export default new Proxy({}, { get: (_, key) => (key === "then" ? undefined : unavailable) });`;

const FS_STUB = `const readFile = async (file) => { throw new Error("Couldn't read " + file + ": the browser widget has no file system."); };
export const promises = { readFile };
export default { promises };`;

/** The esbuild plugins that make src/common and the portable core browser-safe. */
export function widgetPlugins() {
  return [
    {
      name: "dd-widget",
      setup(b) {
        // validate() imports the precompiled validators from its source tree;
        // they're generated into src/common/dist.
        b.onResolve({ filter: /(^|[\\/])validators\.cjs$/ }, () => ({ path: path.join(commonDist, "validators.cjs") }));
        // validate()'s non-mutating probe set (another 3 MB) only serves the
        // v2 → v3 compatibility path. Probe with the mutating set on a clone
        // instead: same verdicts, without touching the caller's object.
        b.onResolve({ filter: /(^|[\\/])validatorsCheck\.cjs$/ }, () => ({ path: "check", namespace: "dd-widget-check" }));
        b.onLoad({ filter: /.*/, namespace: "dd-widget-check" }, () => ({
          contents: `const { mutating } = require(${JSON.stringify(path.join(commonDist, "validators.cjs"))});
module.exports = Object.fromEntries(Object.entries(mutating).map(([key, check]) => [key, (object) => check(structuredClone(object))]));`,
          loader: "js",
          resolveDir: root,
        }));
        // normalize reads action defaults from the dereferenced schemas; give
        // it the pruned copy. Any other importer would drag in all 55 MB, so
        // fail loudly instead.
        b.onResolve({ filter: /(^|[\\/])schemas[\\/]index(\.[jt]s)?$/ }, (args) =>
          /[\\/]common[\\/](src|dist)[\\/]normalize[\\/]/.test(args.importer)
            ? { path: "defaults", namespace: "dd-widget-defaults" }
            : { errors: [{ text: `${args.importer} imports src/common's dereferenced schemas (55 MB). The widget bundle only supports normalize's use of them.` }] }
        );
        b.onResolve({ filter: /(^|[\\/])schemas\.json$/ }, (args) => ({
          errors: [{ text: `${args.importer} imports the 55 MB dereferenced schemas.json, which the widget bundle can't carry.` }],
        }));
        b.onLoad({ filter: /.*/, namespace: "dd-widget-defaults" }, async () => {
          const schemas = JSON.parse(await readFile(path.join(commonDist, "schemas.json"), "utf8"));
          const pruned = Object.fromEntries(Object.entries(schemas).filter(([key]) => key.endsWith("_v3")).map(([key, value]) => [key, pruneForDefaults(value)]));
          return { contents: `export const schemas = ${JSON.stringify(pruned)};`, loader: "js" };
        });
        // jq-web is an emscripten build that loads a .wasm from disk.
        b.onResolve({ filter: /^jq-web$/ }, () => ({ path: "jq", namespace: "dd-widget-jq" }));
        b.onLoad({ filter: /.*/, namespace: "dd-widget-jq" }, () => ({ contents: JQ_STUB, loader: "js" }));
        // json-schema-ref-parser's file resolver import()s fs. The browser host
        // turns that resolver off and reads every $ref over HTTP (ADR 01301).
        b.onResolve({ filter: /^(node:)?fs$/ }, () => ({ path: "fs", namespace: "dd-widget-fs" }));
        b.onLoad({ filter: /.*/, namespace: "dd-widget-fs" }, () => ({ contents: FS_STUB, loader: "js" }));
        // It also tests `Buffer.isBuffer(...)` on every document, and browsers
        // have no Buffer. The browser host reads text, never a Buffer, so the
        // shim says no; the binary parser and the http resolver's own read,
        // which build Buffers, never run.
        b.onLoad({ filter: /[\\/]json-schema-ref-parser[\\/]dist[\\/]lib[\\/].*\.js$/ }, async (args) => {
          let source = await readFile(args.path, "utf8");
          // Its DNS check runs only in Node, and hides the import in a variable.
          // Minifying inlines the name, which a site's own bundler then can't
          // resolve, so put a throw there instead.
          if (source.includes("node:dns/promises")) {
            const call = "await import(dnsModuleName)";
            if (!source.includes(call)) throw new Error(`Couldn't remove the Node DNS import from ${args.path}: the code around it changed.`);
            source = source.replace(call, `await Promise.reject(new Error("Couldn't look up a host: the browser widget has no DNS access."))`);
            return { contents: source, loader: "js" };
          }
          if (!/\bBuffer\./.test(source)) return undefined;
          return { contents: `const Buffer = globalThis.Buffer ?? { isBuffer: () => false };\n${source}`, loader: "js" };
        });
      },
    },
  ];
}

export async function buildWidget() {
  // tsc also compiles src/widget into dist/widget (the unit tests import it), so
  // clear only the bundle's own chunks.
  await rm(path.join(outdir, "chunks"), { recursive: true, force: true });
  await build({
    entryPoints: { "doc-detective-widget": path.join(root, "src", "widget", "element.ts") },
    outdir,
    chunkNames: "chunks/[name]-[hash]",
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    legalComments: "none",
    plugins: widgetPlugins(),
  });
  await copyFile(path.join(root, "src", "widget", "demo.html"), path.join(outdir, "demo.html"));
  for (const file of await readdir(outdir, { recursive: true })) {
    if (!/^(doc-detective-widget|chunks[\\/].*)\.js$/.test(file)) continue;
    const bytes = await readFile(path.join(outdir, file));
    console.log(`  dist/widget/${file.replace(/\\/g, "/")}: ${(bytes.length / 1024).toFixed(1)} kB, ${(gzipSync(bytes).length / 1024).toFixed(1)} kB gzipped`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await mkdir(outdir, { recursive: true });
  console.log("Bundled the widget:");
  await buildWidget();
}
