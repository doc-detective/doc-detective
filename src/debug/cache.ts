// Cache & runtime status collector for the diagnostic dump.
//
// Resolves the directories the lazy installer and runtime depend on
// (cacheDir / runtimeDir / browsersDir / installed.json / APPIUM_HOME)
// and reports, per location, whether it exists, is writable, and how much
// disk space is free. A non-writable cacheDir is a common silent failure
// mode for lazy installs, so surfacing it here lets the Findings layer
// suggest `DOC_DETECTIVE_CACHE_DIR`.
//
// Read-only and crash-proof: every probe is wrapped so a permission error
// on one path degrades to `writable: false` rather than aborting the dump.
// (`getCacheDir` does create the cache root as a side effect — acceptable
// here since the dump is explicitly probing the cache, and it matches how
// every other consumer resolves the dir.)

import fs from "node:fs";
import path from "node:path";
import {
  getCacheDir,
  getRuntimeDir,
  getBrowsersDir,
  getInstalledRecordPath,
} from "../runtime/cacheDir.js";
import { setAppiumHome } from "../core/appium.js";

export interface CacheEntry {
  label: string;
  // null only for APPIUM_HOME when the env var is unset.
  path: string | null;
  exists: boolean;
  // null when not applicable (unset path) — otherwise the result of a
  // W_OK probe against the path (or its nearest existing parent).
  writable: boolean | null;
  // null when free space couldn't be determined (older Node without
  // statfsSync, or a probe error). Bytes otherwise.
  freeBytes: number | null;
}

export interface CacheStatus {
  entries: CacheEntry[];
  error?: string;
  // The error's `code`, such as `EACCES`, when it has one.
  errorCode?: string;
}

function safeExists(target: string): boolean {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
}

// The target itself if it exists, otherwise the nearest existing ancestor —
// so probes against a not-yet-created dir (e.g. <cache>/runtime/browsers,
// whose parents may also be missing) answer "could doc-detective create and
// write here?" instead of failing on the first non-existent level.
function nearestExistingPath(target: string): string {
  let current = target;
  // Bounded by the path depth; stops at the filesystem root (dirname of a
  // root returns the root itself).
  for (let i = 0; i < 64; i++) {
    if (safeExists(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) return current;
    current = parent;
  }
  return current;
}

// Probe W_OK on the path (or its nearest existing ancestor).
function isWritable(target: string): boolean {
  try {
    fs.accessSync(nearestExistingPath(target), fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function freeSpaceBytes(target: string): number | null {
  try {
    // statfsSync landed in Node 18.15 / 19.6; older runtimes lack it.
    const statfsSync = (fs as unknown as { statfsSync?: (p: string) => unknown })
      .statfsSync;
    if (typeof statfsSync !== "function") return null;
    const stats = statfsSync(nearestExistingPath(target)) as {
      bavail?: number;
      bsize?: number;
    };
    if (typeof stats?.bavail !== "number" || typeof stats?.bsize !== "number") {
      return null;
    }
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

function probeDir(label: string, p: string): CacheEntry {
  return {
    label,
    path: p,
    exists: safeExists(p),
    writable: isWritable(p),
    freeBytes: freeSpaceBytes(p),
  };
}

export function collectCacheStatus(config: any): CacheStatus {
  const ctx = { cacheDir: config?.cacheDir };
  const entries: CacheEntry[] = [];
  try {
    entries.push(probeDir("cacheDir", getCacheDir(ctx)));
    entries.push(probeDir("runtimeDir", getRuntimeDir(ctx)));
    entries.push(probeDir("browsersDir", getBrowsersDir(ctx)));

    // installed.json is a file, not a dir — report existence + whether the
    // installer could write the record here. writeInstalledRecord() writes via
    // tmp-file + rename, which depends on the *directory* being writable (not
    // the file), so probe the parent dir explicitly rather than the file path.
    const recordPath = getInstalledRecordPath(ctx);
    entries.push({
      label: "installed.json",
      path: recordPath,
      exists: safeExists(recordPath),
      writable: isWritable(path.dirname(recordPath)),
      freeBytes: null,
    });

    // APPIUM_HOME is resolved by mutating process.env (setAppiumHome returns
    // void), then read back. setAppiumHome always assigns a value (its legacy
    // fallback sets one unconditionally), so the unset branch below only fires
    // if the call threw and was swallowed above. Resolution is idempotent and
    // done independently here (the appium collector calls it too) so each
    // collector is correct standalone and in any order — the second call in a
    // full dump is a cheap no-op, not an ordering dependency.
    // setAppiumHome (src/core/appium.ts) is imported by NAME here
    // (compile-time ESM binding), so sinon cannot stub it to force a throw
    // ("ES Modules cannot be stubbed"), unlike appium.ts's identical
    // try/catch around the same call, which IS coverable there because
    // collectAppiumDiagnostics has no prior getCacheDir() call in the same
    // try block to short-circuit first. Here, any cacheDir value that would
    // make setAppiumHome's internal getRuntimeDir(ctx) throw (e.g. a
    // shell-metacharacter path) makes the EARLIER getCacheDir(ctx) call at
    // the top of this try block throw first, landing in the outer catch
    // below instead of this one — so this catch body can only be reached by
    // a real throw from setAppiumHome's own unguarded resolveHeavyDepPath
    // calls, which always resolve successfully via shim resolution against
    // this repo's real installed dependencies.
    try {
      setAppiumHome(ctx);
      /* c8 ignore start */
    } catch {
      // Best-effort — diagnostics must never crash.
    }
    /* c8 ignore stop */
    const appiumHome = process.env.APPIUM_HOME;
    if (typeof appiumHome === "string" && appiumHome.length > 0) {
      entries.push(probeDir("APPIUM_HOME", appiumHome));
      /* c8 ignore start */
      // setAppiumHome (src/core/appium.ts) always assigns
      // process.env.APPIUM_HOME unconditionally on success (its legacy
      // fallback branch sets one even when no driver resolves), so this
      // "unset" else-branch is only reachable when the try/catch above
      // swallowed a real throw from setAppiumHome — which, per the note on
      // that catch, cannot be forced hermetically in this module (no
      // injectable seam on the named-import binding, and the shell-
      // metacharacter trick trips the earlier getCacheDir() call instead).
    } else {
      entries.push({
        label: "APPIUM_HOME",
        path: null,
        exists: false,
        writable: null,
        freeBytes: null,
      });
    }
    /* c8 ignore stop */
  } catch (err: any) {
    return { entries, error: err?.message || String(err), errorCode: err?.code };
  }
  return { entries };
}
