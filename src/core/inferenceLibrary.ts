// Loads `@hawkeyexl/inference`, which narration and semantic matching share,
// as a managed runtime dependency at the version `ddRuntimeDependencies` pins.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ensureRuntimeInstalled, loadHeavyDep, resolveHeavyDepPathInCache } from "../runtime/loader.js";

const INFERENCE = "@hawkeyexl/inference";

/** The install worked, but the copy that loaded can't serve the caller: `why` says how. */
export class InferenceUnusableError extends Error {
  constructor(message: string, readonly why: string) {
    super(message);
    this.name = "InferenceUnusableError";
  }
}

/**
 * The library, at a version that can do what the caller needs. Another package
 * can bring an older copy that resolves first: `@hawkeyexl/manni` depends on
 * 0.5.0, which npm hoists beside Doc Detective. Then the declared version goes
 * into the runtime cache, and loads from there.
 *
 * @param ctx - Carries `cacheDir`.
 * @param unusable - Why a loaded copy can't serve the caller, or `undefined` when it can.
 * @param deps - `install` replaces the forced runtime install, for tests.
 */
export async function importInference(
  ctx: { cacheDir?: string },
  unusable: (library: any) => string | undefined,
  deps: { install?: () => Promise<unknown> } = {}
): Promise<any> {
  // Node caches an ES module by URL, and a reinstall replaces the package at
  // the same path. The version in the URL makes each installed version its
  // own module, so a forced reinstall doesn't hand back the old one.
  // ponytail: the package's own chunk imports keep their URLs; a chunk name
  // shared across versions would still come from the cache.
  const load = async (file: string) => {
    const version = versionAt(file);
    const m: any = await import(pathToFileURL(file).href + (version ? `?v=${encodeURIComponent(version)}` : ""));
    return m.default ?? m;
  };
  const found = await loadHeavyDep<any>(INFERENCE, { ctx }).then((m) => m.default ?? m, () => undefined);
  if (found && !unusable(found)) return found;
  let cached = resolveHeavyDepPathInCache(INFERENCE, ctx);
  if (cached) {
    const lib = await load(cached);
    if (!unusable(lib)) return lib;
  }
  await (deps.install ?? (() => ensureRuntimeInstalled([INFERENCE], { ctx, force: true })))();
  cached = resolveHeavyDepPathInCache(INFERENCE, ctx);
  if (!cached) throw new Error(`Couldn't load ${INFERENCE} after installing it into the runtime cache.`);
  const lib = await load(cached);
  const why = unusable(lib);
  if (why) throw new InferenceUnusableError(`Couldn't load ${INFERENCE} after installing it into the runtime cache: ${why}`, why);
  return lib;
}

// The version in the nearest package.json named `@hawkeyexl/inference` above `file`.
function versionAt(file: string): string | undefined {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
      if (pkg?.name === INFERENCE && typeof pkg.version === "string") return pkg.version;
    } catch {
      /* no package.json here: keep walking */
    }
    if (path.dirname(dir) === dir) return undefined;
  }
}
