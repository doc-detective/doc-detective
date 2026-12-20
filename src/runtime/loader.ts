import path from "node:path";
import fs from "node:fs";
import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { inspect } from "node:util";
import {
  getDeclaredVersion,
  managedDepNames,
  satisfiesRange,
  withPeerCompanions,
} from "./heavyDeps.js";
import { isNpmNoiseLine } from "./installOutput.js";
import { isDebugRequested } from "../envFlag.js";
import {
  assertSafeRuntimePath,
  getRuntimeDir,
  readInstalledRecord,
  writeInstalledRecord,
  type CacheDirContext,
} from "./cacheDir.js";
import { acquireLock } from "./lock.js";

export type LogLevel = "info" | "warning" | "error" | "debug";
export type Logger = (msg: string, level?: LogLevel) => void;

// The default logger gates `debug` output OFF so call sites that omit a
// logger (the JIT pre-flight, the CLI startup self-update check) don't
// flood the terminal with npm child-process stdout/stderr on every run. Set
// DOC_DETECTIVE_DEBUG=1 to opt back in for debugging the
// installer itself. Real callers (the install CLI commands) inject a
// logger that respects --silent/--verbose explicitly.
// Read when a debug line is logged, not at import, so importing has no side effects.
const defaultLogger: Logger = (msg, level = "info") => {
  if (level === "debug" && !isDebugRequested()) return;
  // Every level goes to stderr: stdout carries command results only (ADR 01146).
  console.error(msg);
};

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions
) => ChildProcess;

export interface LoaderDeps {
  spawn?: SpawnFn;
  logger?: Logger;
}

export interface LoadOptions {
  autoInstall?: boolean;
  ctx?: CacheDirContext;
  deps?: LoaderDeps;
}

const requireFromShim = createRequire(import.meta.url);

// Map a resolved `<name>/package.json` path to the package's real entry file by
// reading its `exports["."]` (or bare `exports`/`main`). Pure-ESM packages —
// e.g. appium-chromium-driver v3, appium-geckodriver v3, appium-safari-driver v5
// — publish an exports map whose "." has only an `import` condition, so
// `require.resolve(name)` throws ERR_PACKAGE_PATH_NOT_EXPORTED even though the
// package is installed. `./package.json` stays exported, so we resolve that and
// derive the entry ourselves. Returns null if no entry can be determined.
function entryFromPackageJson(pkgJsonPath: string): string | null {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
    // `?? pkg?.exports` also handles the root-level shorthand
    // `"exports": { "import": "…" }` (no "." key) where the conditions sit
    // directly on the exports object.
    const dot = pkg?.exports?.["."] ?? pkg?.exports;
    let rel: unknown;
    if (typeof dot === "string") {
      rel = dot;
    } else if (dot && typeof dot === "object") {
      // `import` wins first: this fallback only runs after require.resolve(name)
      // already threw, so there is no usable CJS entry — the ESM `import` target
      // is the only valid one (the inverse of normal CJS condition order).
      rel = dot.import ?? dot.require ?? dot.default ?? dot.node;
    }
    if (typeof rel !== "string") rel = pkg?.main;
    if (typeof rel !== "string") return null;
    // Containment guard: mirror Node's rule that an exports target must stay
    // inside the package dir. Skipping Node's own validation here means a
    // crafted "../../outside.js" would otherwise let path.join escape the
    // package — and the result is both imported and used to anchor APPIUM_HOME.
    const pkgDir = path.dirname(pkgJsonPath);
    const entry = path.resolve(pkgDir, rel);
    const within = path.relative(pkgDir, entry);
    if (within === "" || within.startsWith("..") || path.isAbsolute(within)) {
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

// Resolve a package's entry with `require`, falling back to its package.json for
// pure-ESM packages whose "." export omits a require/default condition.
function resolveEntry(requireFn: NodeRequire, name: string): string | null {
  try {
    return requireFn.resolve(name);
  } catch {
    try {
      const pkgJson = requireFn.resolve(`${name}/package.json`);
      return entryFromPackageJson(pkgJson);
    } catch {
      return null;
    }
  }
}

// Appium and its drivers live only in <cacheDir>/runtime: every Appium server
// is homed there (one APPIUM_HOME for browser and app surfaces alike), so a
// copy in the shim's node_modules is never used — resolving one would split
// Appium across two homes (ADR 01111).
function isAppiumPackage(name: string): boolean {
  return name === "appium" || name.startsWith("appium-");
}

function tryResolveFromShim(name: string): string | null {
  if (isAppiumPackage(name)) return null;
  return resolveEntry(requireFromShim, name);
}

function tryResolveFromCache(
  name: string,
  ctx: CacheDirContext = {}
): string | null {
  // This is a READ-ONLY locator — it never spawns. Any failure to even
  // construct the runtime dir means the cache cannot resolve the dep, so
  // return null ("not in cache") instead of throwing. Two real triggers:
  //   1. getRuntimeDir → getCacheDir → assertSafeRuntimePath rejects an
  //      unsafe cacheDir (a shell-metacharacter in DOC_DETECTIVE_CACHE_DIR
  //      / config.cacheDir), or getCacheDir's own mkdirSync fails.
  //   2. The fs.existsSync probe below throws (permissions, a stubbed fs).
  // Swallowing here does NOT weaken the security gate: the only path that
  // actually shells out (ensureRuntimeInstalled) re-runs
  // assertSafeRuntimePath on the runtime dir and throws before spawning, so
  // an unsafe cacheDir still fails loudly at install time. What this
  // prevents is a bad cacheDir crashing pure resolvers — the `doc-detective
  // debug` probes (probeAppium, the Appium/Browsers collectors) that only
  // want to LOCATE a dep and degrade gracefully when they can't.
  try {
    const runtimeDir = getRuntimeDir(ctx);
    // Probe directly with require.resolve anchored at the runtime dir; this
    // honors package "exports" maps that a naive existsSync(node_modules/<name>)
    // check would miss for scoped or sub-path entry points.
    const pkgJsonAnchor = path.join(runtimeDir, "package.json");
    if (!fs.existsSync(pkgJsonAnchor)) return null;
    const requireFromCache = createRequire(pathToFileURL(pkgJsonAnchor).href);
    return resolveEntry(requireFromCache, name);
  } catch (err) {
    // Keep the cause reachable for whoever is debugging the installer itself.
    // defaultLogger drops "debug" unless DOC_DETECTIVE_DEBUG=1, so this
    // stays silent on the normal path. Format defensively: a bare `${err}`
    // renders a non-Error throwable as "[object Object]" and drops an Error's
    // stack — both useless in the log this line exists to produce.
    const detail =
      err instanceof Error ? err.stack ?? `${err.name}: ${err.message}` : inspect(err);
    defaultLogger(
      `tryResolveFromCache(${JSON.stringify(name)}) treated as a cache miss: ${detail}`,
      "debug"
    );
    return null;
  }
}

/**
 * Resolve a heavy dep's entry path without importing it. Used by call
 * sites that need to spawn a binary directly (e.g. Appium via
 * `node <entry>.js`) rather than `await import()` the module — which
 * lets them bypass `.cmd` shim execution and the Windows shell:true
 * requirement entirely. Mirrors `loadHeavyDep`'s shim → cache fallback.
 * Returns `null` if neither location resolves the name.
 */
export function resolveHeavyDepPath(
  name: string,
  ctx: CacheDirContext = {}
): string | null {
  return tryResolveFromShim(name) ?? tryResolveFromCache(name, ctx);
}

/**
 * Resolve a heavy dep's entry path from the runtime cache ONLY (no shim
 * fallback). Callers that must co-locate packages in one APPIUM_HOME (e.g.
 * a lazily-installed native Appium driver plus the Appium copy that loads
 * it) use this to confirm the cache-side copy specifically — the
 * shim-preferring resolveHeavyDepPath would mask a missing cache install.
 */
export function resolveHeavyDepPathInCache(
  name: string,
  ctx: CacheDirContext = {}
): string | null {
  return tryResolveFromCache(name, ctx);
}

/**
 * Where a heavy dep resolves from, or `null` if it doesn't resolve.
 * "shim" = the doc-detective package's own node_modules (a pre-installed
 * optionalDependency or dev checkout); "cache" = <cacheDir>/runtime. The
 * distinction matters for freshness: `ensureRuntimeInstalled` never
 * overrides a shim-resolved version but DOES reinstall a stale cache, so
 * callers reporting "outdated" must only apply the declared-range check to
 * cache resolutions.
 */
export function resolveHeavyDepSource(
  name: string,
  ctx: CacheDirContext = {}
): "shim" | "cache" | null {
  if (tryResolveFromShim(name)) return "shim";
  if (tryResolveFromCache(name, ctx)) return "cache";
  return null;
}

/**
 * Read the installed version of a heavy dep that's resolvable (shim
 * node_modules OR runtime cache) but may not be recorded in
 * <cacheDir>/installed.json — e.g. a pre-installed optionalDependency or a
 * dev checkout. Walks up from the resolved entry to the package's own
 * package.json (the first one whose `name` matches, so a nested
 * `dist/package.json` with only `{"type":"module"}` is skipped). Returns
 * `null` when the dep isn't resolvable or the version can't be read.
 */
export function resolveHeavyDepVersion(
  name: string,
  ctx: CacheDirContext = {}
): string | null {
  const entry = resolveHeavyDepPath(name, ctx);
  if (!entry) return null;
  let dir = path.dirname(entry);
  for (let i = 0; i < 12; i++) {
    const pkgJsonPath = path.join(dir, "package.json");
    try {
      if (fs.existsSync(pkgJsonPath)) {
        const parsed = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
        if (parsed?.name === name && typeof parsed.version === "string") {
          return parsed.version;
        }
      }
    } catch {
      // Unreadable / malformed package.json — keep walking.
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * Resolve and import a heavy dep, lazy-installing into <cacheDir>/runtime
 * if neither the shim's node_modules nor the cache currently has it. The
 * shim's own node_modules wins so a user who kept the optionalDependency
 * pre-installed never pays the lazy-install cost.
 */
export async function loadHeavyDep<T = unknown>(
  name: string,
  options: LoadOptions = {}
): Promise<T> {
  const { autoInstall = true, ctx = {}, deps = {} } = options;

  let resolved = tryResolveFromShim(name);
  if (!resolved) {
    resolved = tryResolveFromCache(name, ctx);
    // A cache hit while another install holds the lock may be a package npm
    // has only partly extracted: wait for that install, then resolve again.
    // Waiting installs nothing, so autoInstall: false waits too.
    const runtimeDir = resolved ? getRuntimeDir(ctx) : "";
    if (resolved && fs.existsSync(installLockDir(runtimeDir))) {
      const lock = await acquireInstallLock(runtimeDir);
      if (!lock) {
        throw new Error(
          `Couldn't load \`${name}\`: another Doc Detective process is still installing into ${runtimeDir}. Wait for it to finish, then run again.`
        );
      }
      lock.release();
      resolved = tryResolveFromCache(name, ctx);
    }
  }

  if (!resolved) {
    if (!autoInstall) {
      // tryResolveFromCache deliberately swallows an unusable cacheDir so pure
      // locators can answer null (see it). Here we're about to tell the caller
      // the dep "is not installed" and point them at `install runtime` — which
      // would be actively misdirecting when the real fault is the cache dir
      // itself (that command fails the same way). Re-derive it so an unsafe or
      // unwritable cacheDir surfaces with its own diagnostic instead.
      //
      // Discards the result on purpose: this call is for its throw, not its
      // value. It re-runs getCacheDir's mkdirSync, which tryResolveFromCache
      // already attempted — idempotent under `{recursive: true}`, so the repeat
      // is free when the cacheDir is valid and the dep is simply absent.
      getRuntimeDir(ctx);
      throw new Error(
        `Couldn't load \`${name}\`: it isn't installed in Doc Detective's \`node_modules\` or in ${getRuntimeDir(ctx)}. Run \`doc-detective install runtime\` to install it, or call \`loadHeavyDep\` with \`{ autoInstall: true }\`.`
      );
    }
    await ensureRuntimeInstalled([name], { ctx, deps });
    resolved = tryResolveFromShim(name) ?? tryResolveFromCache(name, ctx);
    if (!resolved) {
      throw new Error(
        `Couldn't load \`${name}\` after installing it. Inspect ${path.join(getRuntimeDir(ctx), "node_modules", name)}.`
      );
    }
  }

  return (await import(pathToFileURL(resolved).href)) as T;
}

// Deps whose entry defers the real module graph to a lazy sibling import:
// webdriverio's CJS entry loads `./node.js` (~350 ms) only inside remote().
const PREFETCH_SIBLING: Record<string, string> = { webdriverio: "node.js" };

/**
 * The file `prefetchHeavyDep` imports for `name`: its resolved entry (same
 * shim → cache resolution as loadHeavyDep), or the deferred sibling module
 * the entry imports later. `null` when the dep doesn't resolve.
 */
export function heavyDepPrefetchTarget(
  name: string,
  ctx: CacheDirContext = {}
): string | null {
  const entry = resolveHeavyDepPath(name, ctx);
  if (!entry) return null;
  const sibling = PREFETCH_SIBLING[name];
  return sibling ? path.join(path.dirname(entry), sibling) : entry;
}

/**
 * Start importing an installed heavy dep in the background so its load
 * overlaps idle time, e.g. Appium's boot (ADR 01135). Never installs, never
 * throws, never rejects. The real load later shares Node's module-map entry,
 * so a failure still surfaces where that load is awaited, as before.
 */
export function prefetchHeavyDep(name: string, ctx: CacheDirContext = {}): void {
  try {
    const target = heavyDepPrefetchTarget(name, ctx);
    if (target) import(pathToFileURL(target).href).catch(() => {});
  } catch {
    // Best-effort: a prefetch must never change the caller's behavior.
  }
}

export interface EnsureRuntimeInstalledOptions {
  ctx?: CacheDirContext;
  deps?: LoaderDeps;
  /** Reinstall even when the package already resolves from the cache. */
  force?: boolean;
  /**
   * Wall-clock cap on the spawned `npm install` child. Stalls (hanging
   * proxy, rate-limit, large dep tree on a flaky link) get terminated
   * instead of freezing the first `doc-detective` run forever. Defaults
   * to 5 minutes; pass `0` to disable the timeout entirely.
   */
  installTimeoutMs?: number;
}

const DEFAULT_INSTALL_TIMEOUT_MS = 5 * 60 * 1000;
// How long a timed-out npm child gets to exit after kill() before SIGKILL.
const KILL_GRACE_MS = 5_000;

const RUNTIME_PACKAGE_JSON_CONTENTS = JSON.stringify(
  {
    name: "doc-detective-runtime-cache",
    private: true,
    description:
      "Auto-managed cache of doc-detective's lazy-installed runtime deps. Do not edit.",
    version: "0.0.0",
  },
  null,
  2
);

function ensureRuntimePackageJson(runtimeDir: string): void {
  fs.mkdirSync(runtimeDir, { recursive: true });
  const pkgPath = path.join(runtimeDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    fs.writeFileSync(pkgPath, RUNTIME_PACKAGE_JSON_CONTENTS, "utf8");
  }
}

// #501 root fix: record every managed package physically present in the
// runtime cache as a `dependencies` entry in <runtimeDir>/package.json.
//
// npm computes its ideal tree from package.json plus the CLI-requested adds.
// With a dependency-less manifest (`--no-save` keeps npm from ever writing
// one), arborist treated every already-installed sibling as extraneous and
// PRUNED it on each single-package JIT install. Mid-run, that deleted
// node-pty's files out from under the already-loaded module (only the
// OS-locked .node binary survives), and the next `pty.spawn` — served from the
// stale module/resolution caches — froze the whole process inside a native
// wait (the #501 ConPTY freeze). Recording presence makes installs additive.
//
// Called before each install (so this install's reify keeps existing
// siblings) and again after a successful one (so the new arrivals are
// protected from the NEXT install). Candidate names come from installed.json,
// the manifest's current dependencies, AND the shim's full managed-dep
// universe (managedDepNames) — all doc-detective-managed sets, so hoisted
// transitives are never promoted to direct dependencies. The universe sweep
// covers orphans: an interrupted install batch (npm child killed by the
// install timeout — the postinstall bulk pre-warm on a slow CI runner — or a
// cancelled job) leaves packages physically installed that installed.json
// never recorded, and without the sweep the next JIT install pruned them all
// ("removed 1064 packages"), gutting e.g. the appium tree right before the
// runner tried to start it. Physical presence on disk then filters the
// candidates: a package whose install failed (e.g. the best-effort PTY
// backend on an exotic platform) is never resurrected into future installs'
// ideal trees, where its permanent failure would fail every subsequent
// install.
function recordRuntimeDependencies(
  runtimeDir: string,
  ctx: CacheDirContext
): void {
  try {
    const pkgPath = path.join(runtimeDir, "package.json");
    let pkg: any;
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    } catch {
      pkg = JSON.parse(RUNTIME_PACKAGE_JSON_CONTENTS);
    }
    const prior: Record<string, string> =
      pkg.dependencies && typeof pkg.dependencies === "object"
        ? pkg.dependencies
        : {};
    const record = readInstalledRecord(ctx);
    const names = new Set<string>([
      ...Object.keys(record.npmPackages),
      ...Object.keys(prior),
      ...managedDepNames(),
    ]);
    const deps: Record<string, string> = {};
    for (const name of [...names].sort()) {
      // Presence on disk is the only trigger — see the no-resurrection note
      // above.
      if (
        !fs.existsSync(
          path.join(runtimeDir, "node_modules", name, "package.json")
        )
      ) {
        continue;
      }
      let range: string | null = null;
      try {
        // The shim's declared constraint, so an upgraded shim's reinstall
        // logic and the recorded range stay in agreement.
        range = getDeclaredVersion(name);
      } catch {
        // Not declared by this shim (a legacy cache entry): keep whatever was
        // recorded before, else pin to the installed version.
        const v = readInstalledVersionFromCache(name, ctx);
        range = prior[name] ?? (v ? `^${v}` : null);
      }
      if (range) deps[name] = range;
    }
    pkg.dependencies = deps;
    // ADR 01208: appium-novawindows-driver 1.x declares an Appium 3 peer and
    // runs on Appium 4. Without this, npm refuses the pair with ERESOLVE. The
    // override rewrites that one peer edge, so every other package keeps npm's
    // normal peer handling (geckodriver needs its `@wdio/logger` peer
    // installed). Drop it once the driver peers on Appium 4.
    pkg.overrides = {
      "appium-novawindows-driver": { appium: getDeclaredVersion("appium") },
    };
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), "utf8");
  } catch {
    // Best-effort: a failure to record must never break the install itself.
    // The worst case is one more prune-y install — the pre-fix status quo.
  }
}

function readInstalledVersionFromCache(
  name: string,
  ctx: CacheDirContext = {}
): string | null {
  const runtimeDir = getRuntimeDir(ctx);
  const candidate = path.join(runtimeDir, "node_modules", name, "package.json");
  try {
    const raw = fs.readFileSync(candidate, "utf8");
    const parsed = JSON.parse(raw);
    return typeof parsed.version === "string" ? parsed.version : null;
  } catch {
    return null;
  }
}

const installLockDir = (runtimeDir: string) => path.join(runtimeDir, "install.lock");

// Null when another install still holds the lock after the lock's 10-minute wait.
function acquireInstallLock(runtimeDir: string) {
  return acquireLock({
    dir: installLockDir(runtimeDir),
    pollMs: 250,
    // The lock's default sleep is unref'd. A process with nothing else to do
    // (`doc-detective install`) would exit mid-wait, so keep this one ref'd.
    deps: { sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)) },
  });
}

/**
 * Install one or more heavy npm packages into <cacheDir>/runtime. Uses
 * `npm install --prefix <runtimeDir> --no-save --no-audit --no-fund <pkg>@<v>`
 * — `--prefix` confines npm to the cache dir, and the resolved version comes
 * from `package.json#optionalDependencies` via getDeclaredVersion().
 *
 * On success, refreshes <cacheDir>/installed.json with the actually-installed
 * versions for each package. Skips packages already present unless `force`.
 */
export async function ensureRuntimeInstalled(
  packages: string[],
  options: EnsureRuntimeInstalledOptions = {}
): Promise<void> {
  if (packages.length === 0) return;
  const { ctx = {}, force = false } = options;
  // Pull in optional peer companions (e.g. proxy-agent for
  // @puppeteer/browsers@3) that npm won't auto-install but the dep needs for
  // full functionality. Done here so both the JIT path (loadHeavyDep) and the
  // bulk path (installRuntime / `install all`) get them.
  packages = withPeerCompanions(packages);
  const runtimeDir = getRuntimeDir(ctx);
  const lockDir = installLockDir(runtimeDir);
  // A package npm has only partly extracted already resolves, so trust a
  // cache hit only while no install holds the lock.
  if (packagesToInstall(packages, ctx, force).length === 0 && !fs.existsSync(lockDir)) return;

  // Two `npm install`s into one prefix corrupt it (#896): each reifies its own
  // ideal tree and removes what the other just extracted. Installs into one
  // runtime dir therefore serialize through the cross-process lock, in this
  // process too. A waiter re-checks what's missing once it holds the lock, so
  // two runs that need the same package install it once.
  const lock = await acquireInstallLock(runtimeDir);
  if (!lock) {
    throw new Error(
      `Couldn't install ${packages.map((pkg) => `\`${pkg}\``).join(", ")}: another Doc Detective process is still installing into ${runtimeDir}. Wait for it to finish, then run again.`
    );
  }
  try {
    await installUnderLock(packages, options);
  } finally {
    lock.release();
  }
}

  // Decide what actually needs `npm install`. The skip cases — when
  // not forced — are:
  //   1. The package resolves from the shim's node_modules (npm
  //      installed it alongside doc-detective). Whatever version was
  //      pinned with the shim is what users get; we don't try to
  //      override it here.
  //   2. The package resolves from <cacheDir>/runtime/node_modules AND
  //      its installed version still satisfies the shim's declared
  //      range in package.json#optionalDependencies. Cached installs
  //      from an older doc-detective release can land here with a
  //      stale version; we re-install in that case so an upgraded shim
  //      doesn't run against an outdated cache (the bug Copilot
  //      flagged for persistent DOC_DETECTIVE_CACHE_DIR setups).
function packagesToInstall(
  packages: string[],
  ctx: CacheDirContext,
  force: boolean
): string[] {
  return force
    ? [...packages]
    : packages.filter((name) => {
        if (tryResolveFromShim(name)) return false;
        if (!tryResolveFromCache(name, ctx)) return true;
        try {
          const installed = readInstalledVersionFromCache(name, ctx);
          const expected = getDeclaredVersion(name);
          if (!installed) return true;
          return !satisfiesRange(installed, expected);
        } catch {
          // getDeclaredVersion throws for names not in package.json.
          // The caller passed an unknown name; let the npm install
          // path produce its own error rather than silently skipping.
          return true;
        }
      });
}

async function installUnderLock(
  packages: string[],
  options: EnsureRuntimeInstalledOptions
): Promise<void> {
  const {
    ctx = {},
    deps = {},
    force = false,
    installTimeoutMs = DEFAULT_INSTALL_TIMEOUT_MS,
  } = options;
  const logger = deps.logger ?? defaultLogger;
  const spawner = deps.spawn ?? (nodeSpawn as SpawnFn);
  const toInstall = packagesToInstall(packages, ctx, force);
  if (toInstall.length === 0) return;

  const specs = toInstall.map(
    (name) => `${name}@${getDeclaredVersion(name)}`
  );
  const runtimeDir = getRuntimeDir(ctx);
  ensureRuntimePackageJson(runtimeDir);
  // Protect already-installed siblings from this install's reify (#501): with
  // them recorded as dependencies, npm's ideal tree keeps them instead of
  // pruning them as extraneous.
  recordRuntimeDependencies(runtimeDir, ctx);

  // Keep the announcement calm — no dependency list or count. The resolved
  // versions are reported once the install completes (the install command's
  // per-asset report; the lazy path stays quiet on success). The full spec list
  // still goes to the install.log for diagnostics.
  logger("Installing dependencies…", "info");

  const npmExe = process.platform === "win32" ? "npm.cmd" : "npm";
  const args = [
    "install",
    "--prefix",
    runtimeDir,
    "--no-save",
    "--no-audit",
    "--no-fund",
    ...specs,
  ];

  // Node 18+ refuses to spawn `.cmd` files on Windows without
  // `shell: true` (security feature: spawning .cmd without shell
  // surfaces as EINVAL). Pair `shell: true` on Windows with explicit
  // validation of `runtimeDir` — the only user-controlled value that
  // would otherwise reach the shell — to keep CodeQL happy and avoid
  // a real injection vector. Linux/macOS spawn the real `npm` binary
  // without a shell.
  assertSafeRuntimePath(runtimeDir, "runtime cache");
  await new Promise<void>((resolve, reject) => {
    // Tee the full, RAW npm output (deprecation noise included) to a log file so
    // a non-zero exit is debuggable. The terminal only shows filtered output, so
    // without this the failure reason is lost. Best-effort — logging must never
    // break the install.
    const logPath = path.join(runtimeDir, "install.log");
    let logStream: fs.WriteStream | null = null;
    let logHint = "";
    try {
      fs.mkdirSync(runtimeDir, { recursive: true });
      logStream = fs.createWriteStream(logPath, { flags: "w" });
      // A write/flush error (disk full, EIO, permissions) must never crash the
      // install via an unhandled 'error' event. Swallow it and stop logging.
      // Also drop logHint so a later failure message doesn't point users at a
      // log file that was never written (or only partially).
      logStream.on("error", () => {
        logStream = null;
        logHint = "";
      });
      // Header so the log is self-contained for diagnostics, even though the
      // terminal no longer lists the deps.
      logStream.write(
        `# doc-detective: installing ${specs.join(", ")}\n# into ${runtimeDir}\n\n`
      );
      logHint = ` See the full npm output in ${logPath}.`;
    } catch {
      logStream = null;
    }

    // DEP0190: spawning npm.cmd on Windows needs shell:true, and passing args
    // with shell:true emits a deprecation warning. We keep the CodeQL-safe args
    // array (runtimeDir is validated above), so just suppress that one warning
    // around the synchronous spawn() call — emitWarning() reads
    // process.noDeprecation synchronously.
    const child: ChildProcess = (() => {
      const prevNoDeprecation = process.noDeprecation;
      process.noDeprecation = true;
      try {
        return spawner(npmExe, args, {
          cwd: runtimeDir,
          env: process.env,
          shell: process.platform === "win32",
          stdio: ["ignore", "pipe", "pipe"],
        });
      } finally {
        process.noDeprecation = prevNoDeprecation;
      }
    })();
    const emitLine = (stream: "stdout" | "stderr", line: string) => {
      if (line.length === 0) return;
      // Drop npm's deprecation/funding/notice noise (about transitive deps
      // the user can't fix) so even `--verbose` install output stays calm.
      // DOC_DETECTIVE_DEBUG=1 shows everything raw for diagnostics.
      if (!isDebugRequested() && isNpmNoiseLine(line)) return;
      logger(`npm[${stream}]: ${line}`, "debug");
    };
    // Buffer each stream so a line split across `data` chunks is reassembled
    // before isNpmNoiseLine classifies it — otherwise a fragmented
    // `npm warn deprecated …` line could slip past the filter.
    const buffers: Record<"stdout" | "stderr", string> = { stdout: "", stderr: "" };
    const onChunk = (stream: "stdout" | "stderr", chunk: Buffer | string) => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      if (logStream) logStream.write(text); // full raw output → log file
      const parts = (buffers[stream] + text).split(/\r?\n/);
      buffers[stream] = parts.pop() ?? ""; // trailing partial line
      for (const line of parts) emitLine(stream, line);
    };
    const flushBuffers = () => {
      emitLine("stdout", buffers.stdout);
      emitLine("stderr", buffers.stderr);
      buffers.stdout = "";
      buffers.stderr = "";
    };
    if (child.stdout) child.stdout.on("data", (c) => onChunk("stdout", c));
    if (child.stderr) child.stderr.on("data", (c) => onChunk("stderr", c));
    // Wall-clock cap so a stalled npm never freezes the first run. 0 opts
    // out (callers that explicitly want to wait forever, or unit tests
    // with a synchronously-resolving fake spawner).
    let timer: NodeJS.Timeout | null = null;
    const clearTimer = () => {
      if (timer) clearTimeout(timer);
      if (graceTimer) clearTimeout(graceTimer);
    };
    // Settle exactly once, flushing the log stream first so the file is fully
    // written before the error propagates and the process may exit. end()'s
    // callback only fires on 'finish'; pair it with a one-shot 'error' guard so
    // a stream error (disk full mid-flush) still settles the promise instead of
    // hanging the install.
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      clearTimer();
      flushBuffers();
      const stream = logStream;
      logStream = null;
      if (stream) {
        let acted = false;
        const once = () => {
          if (!acted) {
            acted = true;
            action();
          }
        };
        stream.once("error", once);
        stream.end(once);
      } else {
        action();
      }
    };
    // After a timeout the caller still holds the install lock, so settle only
    // once the child has exited: a waiter must not start npm while this one
    // still writes the runtime. kill() doesn't guarantee exit, so escalate to
    // SIGKILL and give up after a bounded grace.
    let timedOut = false;
    let graceTimer: NodeJS.Timeout | null = null;
    const rejectTimedOut = () =>
      reject(
        new Error(
          `Couldn't install ${specs.map((s) => `\`${s}\``).join(", ")} into ${runtimeDir}: \`npm install\` timed out after ${installTimeoutMs}ms.${logHint}`
        )
      );
    if (installTimeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill();
        } catch {
          // best-effort — the child may already have exited
        }
        graceTimer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // best-effort
          }
          // Give SIGKILL the same grace to land; `close` settles sooner.
          graceTimer = setTimeout(() => finish(rejectTimedOut), KILL_GRACE_MS);
          if (typeof graceTimer.unref === "function") graceTimer.unref();
        }, KILL_GRACE_MS);
        if (typeof graceTimer.unref === "function") graceTimer.unref();
      }, installTimeoutMs);
      // Don't keep the event loop alive solely for this timer.
      if (typeof timer.unref === "function") timer.unref();
    }
    // Spawn failure (ENOENT/EINVAL): the OS error is self-descriptive and the
    // log holds no npm output for this path, so we don't append logHint.
    child.on("error", (err: Error) => finish(() => reject(err)));
    child.on("close", (code: number | null) =>
      finish(() =>
        timedOut
          ? rejectTimedOut()
          : code === 0
          ? resolve()
          : reject(
              new Error(
                `Couldn't install ${specs.map((s) => `\`${s}\``).join(", ")}: \`npm install\` exited with code ${code ?? "null"}.${logHint}`
              )
            )
      )
    );
  });

  const record = readInstalledRecord(ctx);
  const now = new Date().toISOString();
  for (const name of toInstall) {
    const installedVersion =
      readInstalledVersionFromCache(name, ctx) ?? getDeclaredVersion(name);
    record.npmPackages[name] = { installedVersion, installedAt: now };
  }
  writeInstalledRecord(record, ctx);
  // Appium trusts an existing extension manifest and never rescans
  // node_modules, so a driver installed after the manifest was built stays
  // invisible ("Could not find a driver"). Drop it; the next server start
  // rebuilds it from what's installed.
  if (toInstall.some(isAppiumPackage)) {
    fs.rmSync(path.join(runtimeDir, "node_modules", ".cache", "appium"), {
      recursive: true,
      force: true,
    });
  }
  // Record the new arrivals (now in installed.json AND on disk) so the NEXT
  // install's ideal tree keeps them too (#501).
  recordRuntimeDependencies(runtimeDir, ctx);
}
