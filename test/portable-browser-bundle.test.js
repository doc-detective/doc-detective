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
const entry = path.join(root, "src", "core", "portable", "index.ts");

const BUILTINS = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
const FORBIDDEN_PACKAGES = /^(axios|appium|webdriverio)(\/|$)/;
const FORBIDDEN_FILES = /src[\\/](core[\\/](utils|openapi|nodeHost)|cliOutput)\.(ts|js)$/;
// Bundled by the widget build with its own settings, not part of this gate:
// src/common's precompiled validators, and jq-web (an emscripten build made for
// browsers, whose Node branch the widget bundler stubs).
const EXTERNAL = /[\\/]common[\\/]src[\\/]|^jq-web$/;

describe("portable core bundles for a browser", function () {
  this.timeout(60000);

  it("resolves no Node built-in or Node-only module, and leaves no bare process or Buffer", async function () {
    const offenders = [];
    const result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      write: false,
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
    const code = result.outputFiles[0].text;
    const leaks = code.match(/(?<![\w$.'"`])(?:process|Buffer)\s*(?:\.|\[)/g) ?? [];
    assert.deepEqual(leaks, [], "Use globalThis.process?.… and portable byte helpers, not process. or Buffer.");
  });
});
