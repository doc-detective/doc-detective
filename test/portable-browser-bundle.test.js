// The portability gate (docs/design/multi-host-runner.md §3.3): the shared core
// must bundle for a browser. Any Node built-in, Node-only package, or Node-only
// module of this repo that it pulls in fails the test, and so does an
// unguarded `process.` or `Buffer.` in the bundle.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { builtinModules } from "node:module";
import * as esbuild from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// openapi.ts isn't reachable from index.ts: hosts import it for their `openApi`.
const entries = ["index.ts", "openapi.ts"].map((file) => path.join(root, "src", "core", "portable", file));

const BUILTINS = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
const FORBIDDEN_PACKAGES = /^(axios|appium|webdriverio)(\/|$)/;
const FORBIDDEN_FILES = /src[\\/](core[\\/](utils|openapi|nodeHost)|cliOutput)\.(ts|js)$/;
// Bundled by the widget build with its own settings, not part of this gate:
// src/common's precompiled validators, jq-web (an emscripten build made for
// browsers, whose Node branch the widget bundler stubs), and the OpenAPI
// libraries (browser-ready, with guarded `process` checks; the widget bundler
// stubs the fs that json-schema-ref-parser's file resolver imports).
const EXTERNAL = /[\\/]common[\\/]src[\\/]|^jq-web$|^@apidevtools\/json-schema-ref-parser$|^json-schema-faker$/;

describe("portable core bundles for a browser", function () {
  this.timeout(60000);

  it("resolves no Node built-in or Node-only module, and leaves no bare process or Buffer", async function () {
    const offenders = [];
    const result = await esbuild.build({
      entryPoints: entries,
      bundle: true,
      write: false,
      outdir: "out",
      platform: "browser",
      format: "esm",
      logLevel: "silent",
      plugins: [
        {
          name: "portability-gate",
          setup(build) {
            build.onResolve({ filter: /.*/ }, async (args) => {
              if (args.pluginData?.gate) return undefined;
              if (EXTERNAL.test(args.path)) return { path: args.path, external: true };
              if (BUILTINS.has(args.path)) {
                offenders.push(`${args.path} (from ${path.relative(root, args.importer)})`);
                return { path: args.path, external: true };
              }
              if (FORBIDDEN_PACKAGES.test(args.path)) {
                offenders.push(`${args.path} (from ${path.relative(root, args.importer)})`);
                return { path: args.path, external: true };
              }
              const resolved = await build.resolve(args.path, {
                kind: args.kind,
                importer: args.importer,
                resolveDir: args.resolveDir,
                pluginData: { gate: true },
              });
              if (EXTERNAL.test(resolved.path)) return { path: args.path, external: true };
              if (FORBIDDEN_FILES.test(resolved.path)) {
                offenders.push(`${path.relative(root, resolved.path)} (from ${path.relative(root, args.importer)})`);
                return { path: args.path, external: true };
              }
              return resolved;
            });
          },
        },
      ],
    });
    assert.deepEqual(offenders, [], `Node-only imports reached the portable core:\n${offenders.join("\n")}`);
    const code = result.outputFiles.map((file) => file.text).join("\n");
    const leaks = code.match(/(?<![\w$.'"`])(?:process|Buffer)\s*(?:\.|\[)/g) ?? [];
    assert.deepEqual(leaks, [], "Use globalThis.process?.… and portable byte helpers, not process. or Buffer.");
    // ADR 01303. The Node host supplies `new Function`, through `compileExpression`.
    assert.deepEqual(code.match(/(?<![\w$.])(?:Function|eval)\(/g) ?? [], [], "The portable core can't compile code from text: a page's policy may block it.");
  });
});
