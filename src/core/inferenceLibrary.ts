// Loads `@hawkeyexl/inference`, which narration and semantic matching share,
// as a managed runtime dependency at the version `ddRuntimeDependencies` pins.
import { pathToFileURL } from "node:url";
import { ensureRuntimeInstalled, loadHeavyDep, resolveHeavyDepPathInCache } from "../runtime/loader.js";

const INFERENCE = "@hawkeyexl/inference";

/**
 * The library, at a version that can do what the caller needs. Another package
 * can bring an older copy that resolves first: `@hawkeyexl/manni` depends on
 * 0.5.0, which npm hoists beside Doc Detective. Then the declared version goes
 * into the runtime cache, and loads from there.
 *
 * @param ctx - Carries `cacheDir`.
 * @param unusable - Why a loaded copy can't serve the caller, or `undefined` when it can.
 */
export async function importInference(
  ctx: { cacheDir?: string },
  unusable: (library: any) => string | undefined
): Promise<any> {
  const load = async (file: string) => {
    const m: any = await import(pathToFileURL(file).href);
    return m.default ?? m;
  };
  const found = await loadHeavyDep<any>(INFERENCE, { ctx }).then((m) => m.default ?? m, () => undefined);
  if (found && !unusable(found)) return found;
  let cached = resolveHeavyDepPathInCache(INFERENCE, ctx);
  if (cached && !unusable(await load(cached))) return load(cached);
  await ensureRuntimeInstalled([INFERENCE], { ctx, force: true });
  cached = resolveHeavyDepPathInCache(INFERENCE, ctx);
  if (!cached) throw new Error(`Couldn't load ${INFERENCE} after installing it into the runtime cache.`);
  return load(cached);
}
