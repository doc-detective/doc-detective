// Loads `@hawkeyexl/inference`, which narration and semantic matching share,
// as a managed runtime dependency at the version `ddRuntimeDependencies` pins.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ensureRuntimeInstalled, loadHeavyDep, resolveHeavyDepPathInCache } from "../runtime/loader.js";

const INFERENCE = "@hawkeyexl/inference";

/** The install worked, but the copy that loaded can't serve the caller: `why` says how. */
export class InferenceUnusableError extends Error {
  constructor(message: string, readonly why: string, options?: { cause?: unknown }) {
    super(message, options);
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
  // the same path. The version and the file's change time in the URL make each
  // installed copy its own module, so a forced reinstall doesn't hand back the
  // old one, or the error it threw, even at the same version.
  // ponytail: the package's own chunk imports keep their URLs; a chunk name
  // shared across copies would still come from the cache.
  const load = async (file: string) => {
    const copy = `${versionAt(file) ?? ""}-${fs.statSync(file).ctimeMs}`;
    const m: any = await import(`${pathToFileURL(file).href}?v=${encodeURIComponent(copy)}`);
    return m.default ?? m;
  };
  const found = await loadHeavyDep<any>(INFERENCE, { ctx }).then((m) => m.default ?? m, () => undefined);
  if (found && !unusable(found)) return found;
  let cached = resolveHeavyDepPathInCache(INFERENCE, ctx);
  if (cached) {
    // A damaged copy rejects; the install below may replace it.
    const lib = await load(cached).catch(() => undefined);
    if (lib && !unusable(lib)) return lib;
  }
  await (deps.install ?? (() => ensureRuntimeInstalled([INFERENCE], { ctx, force: true })))();
  cached = resolveHeavyDepPathInCache(INFERENCE, ctx);
  // The install worked, so from here a copy that can't load or serve is unusable.
  const fail = (why: string, cause?: unknown) =>
    new InferenceUnusableError(`Couldn't load ${INFERENCE} after installing it into the runtime cache: ${why}`, why, { cause });
  const notLoaded = `the installed \`${INFERENCE}\` couldn't be loaded.`;
  if (!cached) throw fail(notLoaded);
  const lib = await load(cached).catch((error) => {
    throw fail(notLoaded, error);
  });
  const why = unusable(lib);
  if (why) throw fail(why);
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
