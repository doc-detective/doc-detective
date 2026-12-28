import { execFile } from "node:child_process";
import { envFlag, isDebugRequested } from "../envFlag.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  getBrowsersDir,
  readInstalledRecord,
  writeInstalledRecord,
  type CacheDirContext,
  type InstalledBrowser,
} from "./cacheDir.js";
import { loadHeavyDep, type Logger } from "./loader.js";

export type BrowserAssetName = "chrome" | "firefox" | "chromedriver" | "geckodriver";

/** Outcome of executing a driver binary to confirm it actually works. */
export interface DriverVerifyResult {
  ok: boolean;
  version?: string;
  error?: string;
}

/**
 * Injectable executor for `verifyDriverBinary`. Resolves with the child's
 * exit code (null when the process couldn't be spawned) plus its captured
 * output. Tests inject a fake; production uses {@link defaultDriverExec}.
 */
export type DriverExec = (
  binaryPath: string,
  args: string[],
  timeoutMs: number
) => Promise<{ code: number | null; stdout: string; stderr: string }>;

// Every WebDriver we manage answers `--version`. Kept as a table so adding
// an engine later is a one-line change rather than a new code branch.
const DRIVER_VERSION_ARGS: Record<string, string[]> = {
  geckodriver: ["--version"],
  chromedriver: ["--version"],
  safaridriver: ["--version"],
};

const DRIVER_VERIFY_TIMEOUT_MS = 10_000;

// The only executables `verifyDriverBinary` is ever allowed to run. The path it
// receives is derived from the (user-configurable) cache dir, so before it
// reaches a child-process call we constrain the value itself: it must be an
// absolute path ending in a recognized WebDriver filename (a path separator
// immediately precedes the name, so it's the final segment). Testing the whole
// path with a single anchored regex — rather than a derived basename — both
// refuses an arbitrarily-named binary and gives static analysis a barrier on
// the exact value that reaches the child process.
//
// The optional `-<version>` segment is required, not cosmetic: the geckodriver
// npm package writes its binary as `geckodriver-<version>` (plus `.exe` on
// Windows), never the bare name, so without it every install of that driver
// fails this gate. It is scoped to geckodriver alone, because that is the only
// driver written with a versioned filename. @puppeteer/browsers writes a bare
// `chromedriver`, and safaridriver is a fixed OS path, so extending the suffix
// to them would widen what can reach execFile for no functional gain. The
// suffix is a dotted-numeric run: it admits the real shape
// (`geckodriver-0.37.1`) while still refusing look-alikes such as
// `geckodriver-evil.sh`, and it can contain no path separator, so the matched
// name is still a single final segment.
const ALLOWED_DRIVER_PATH =
  /[\\/](?:geckodriver(?:-\d+(?:\.\d+)*)?|chromedriver|safaridriver)(?:\.exe)?$/i;

function isAllowedDriverPath(binaryPath: string): boolean {
  return (
    typeof binaryPath === "string" &&
    path.isAbsolute(binaryPath) &&
    ALLOWED_DRIVER_PATH.test(binaryPath)
  );
}

// A version is any dotted numeric run in the output ("geckodriver 0.36.0",
// "ChromeDriver 124.0.6367.207", "Included with Safari 17.4 ..."). A binary
// that runs but emits nothing version-shaped is treated as broken — that is
// exactly the partial-download symptom this guards against.
function parseDriverVersion(output: string): string | undefined {
  const m = output.match(/(\d+\.\d+(?:\.\d+)*)/);
  return m ? m[1] : undefined;
}

// Number of leading bytes `verifyDriverBinary` reads to identify the image.
// An ELF header is 64 bytes; everything the arch check needs sits in the first
// 20.
const EXECUTABLE_HEADER_BYTES = 64;

// e_machine values (ELF) for the architectures Node reports in `process.arch`.
// Only architectures with an unambiguous mapping are listed — an arch that
// isn't here yields no verdict at all, so the check can only ever *add* a
// refusal it can prove, never invent one.
const ELF_MACHINE_BY_NODE_ARCH: Record<string, { machine: number; label: string }> = {
  x64: { machine: 0x3e, label: "x86-64" },
  ia32: { machine: 0x03, label: "x86" },
  arm64: { machine: 0xb7, label: "arm64 (AArch64)" },
  arm: { machine: 0x28, label: "arm" },
  ppc64: { machine: 0x15, label: "ppc64" },
  s390x: { machine: 0x16, label: "s390x" },
  riscv64: { machine: 0xf3, label: "riscv64" },
  loong64: { machine: 0x102, label: "loong64" },
};

const ELF_MACHINE_LABELS: Record<number, string> = Object.fromEntries(
  Object.values(ELF_MACHINE_BY_NODE_ARCH).map((m) => [m.machine, m.label])
);

/**
 * Explain why an executable image definitely cannot run on this host, or
 * `undefined` when there is no proof that it can't.
 *
 * WHY this exists at all: executing a foreign-architecture binary is NOT a
 * benign "it fails and we report it". `execve` returns ENOEXEC, and glibc's
 * `execvp` — which libuv/Node's `spawn` goes through — then *retries the file
 * through `/bin/sh`*. The shell proceeds to interpret tens of megabytes of
 * binary as a shell script in the caller's working directory: it reports
 * `ELF: not found` for the first "word", and any byte sequence that happens to
 * parse as a redirection creates a file (with an undecodable, non-UTF-8 name)
 * right there in the user's project. That is exactly how the arm64 Docker build
 * failed — a stray `/app/<binary garbage>` entry then crashed the input scan.
 * So the only safe move is to never hand such an image to a child process.
 *
 * This bites in practice because Google's Chrome for Testing publishes no
 * native `linux-arm64` chromedriver and `@puppeteer/browsers` maps
 * `BrowserPlatform.LINUX_ARM` to the **x64** asset, so a native arm64 Linux
 * host "installs" an x86-64 binary.
 *
 * Deliberately Linux/ELF-only and deliberately conservative:
 *   - macOS runs x86-64 binaries on arm64 through Rosetta 2, and Windows on ARM
 *     emulates x64 — a mismatch there is not proof of anything, so no verdict.
 *   - A non-ELF image, a truncated header, a header with no valid byte order, or
 *     a *host* architecture this table doesn't map yields no verdict, and the
 *     normal execute-and-report path still runs. (An unmapped value in the
 *     *binary's* e_machine is different: the host arch is known, so the
 *     mismatch is proven and the image is refused under a generic label.)
 * The result is a check that only ever converts a *provable* platform gap into
 * a clear message; every uncertain case degrades to the pre-existing behavior.
 */
export function foreignExecutableImageReason(
  header: Uint8Array,
  env: { platform?: string; arch?: string } = {}
): string | undefined {
  const platform = env.platform ?? process.platform;
  const arch = env.arch ?? process.arch;
  // Only Linux refuses a foreign image outright; every other platform we
  // support has transparent emulation for the mismatch that matters.
  if (platform !== "linux") return undefined;
  if (!header || header.length < 20) return undefined;
  // ELF magic: 0x7F 'E' 'L' 'F'
  if (
    header[0] !== 0x7f ||
    header[1] !== 0x45 ||
    header[2] !== 0x4c ||
    header[3] !== 0x46
  ) {
    return undefined;
  }
  const expected = ELF_MACHINE_BY_NODE_ARCH[arch];
  if (!expected) return undefined;
  // EI_DATA (byte 5): 1 = little-endian, 2 = big-endian, and nothing else
  // defines a byte order. A header declaring anything else is malformed, so
  // e_machine can't be decoded from it — and a verdict read out of an
  // undecodable field would be an invented refusal, which is exactly what this
  // helper must never produce.
  const elfData = header[5];
  if (elfData !== 1 && elfData !== 2) return undefined;
  // e_machine is a 2-byte field at offset 18, in the header's own byte order.
  const littleEndian = elfData === 1;
  const machine = littleEndian
    ? header[18] | (header[19] << 8)
    : (header[18] << 8) | header[19];
  if (machine === expected.machine) return undefined;
  const found = ELF_MACHINE_LABELS[machine] ?? `ELF machine 0x${machine.toString(16)}`;
  return `the binary targets ${found}, but this host is linux/${expected.label}, and upstream may publish no native build for this platform`;
}

/**
 * Child-process options for executing a driver binary.
 *
 * `cwd` is pinned to the OS temp directory rather than inherited. This is
 * defense in depth for the ENOEXEC → `/bin/sh` fallback that
 * `foreignExecutableImageReason` can't always predict (a truncated but
 * well-formed image, a missing dynamic loader): if a shell does end up
 * interpreting the binary, its redirections land in a scratch directory
 * instead of littering the user's input tree with undecodable filenames.
 * A driver's `--version` probe has no working-directory dependency, so
 * relocating it is invisible to the check itself.
 */
export function driverExecOptions(timeoutMs: number): {
  timeout: number;
  windowsHide: boolean;
  cwd: string;
} {
  return { timeout: timeoutMs, windowsHide: true, cwd: os.tmpdir() };
}

const defaultDriverExec: DriverExec = (binaryPath, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(
      binaryPath,
      args,
      driverExecOptions(timeoutMs),
      (err: any, stdout, stderr) => {
        const out = typeof stdout === "string" ? stdout : String(stdout ?? "");
        const errOut = typeof stderr === "string" ? stderr : String(stderr ?? "");
        if (err && typeof err.code === "number") {
          // Real process exit with a non-zero status.
          resolve({ code: err.code, stdout: out, stderr: errOut });
        } else if (err) {
          // Spawn failure (ENOENT, EACCES, timeout, …) — no exit code.
          resolve({ code: null, stdout: out, stderr: `${errOut}${String(err)}` });
        } else {
          resolve({ code: 0, stdout: out, stderr: errOut });
        }
      }
    );
  });

/**
 * Execute a driver binary and confirm it is functional — i.e. it runs and
 * reports a parseable version. This is the single guard that stops a
 * present-but-broken driver (e.g. a partially downloaded geckodriver on
 * Windows that exists on disk but doesn't run) from being trusted as
 * installed. Driver-agnostic: works for geckodriver, chromedriver, and
 * safaridriver.
 */
export async function verifyDriverBinary(
  driverName: string,
  binaryPath: string | undefined,
  options: {
    exec?: DriverExec;
    timeoutMs?: number;
    /** Host identity for the foreign-image check. Injectable for tests. */
    imageEnv?: { platform?: string; arch?: string };
  } = {}
): Promise<DriverVerifyResult> {
  if (!binaryPath || typeof binaryPath !== "string") {
    return { ok: false, error: "Couldn't verify the driver: no binary path was given" };
  }
  // Constrain the executable to a known WebDriver at an absolute path before it
  // reaches a child process. The path derives from the user-configurable cache
  // dir, so refuse anything that isn't a recognized driver binary.
  if (!isAllowedDriverPath(binaryPath)) {
    return {
      ok: false,
      error: `Couldn't run ${binaryPath}: it isn't a recognized driver binary path`,
    };
  }
  // Identify the image BEFORE spawning. A foreign-architecture binary must
  // never reach a child process: execve returns ENOEXEC and glibc's execvp
  // retries it through /bin/sh, which interprets the binary as a shell script
  // in the caller's cwd (see foreignExecutableImageReason). Reading the header
  // is best-effort — an unreadable file falls through to the spawn path, which
  // reports the real error.
  let header: Uint8Array | undefined;
  try {
    const fd = fs.openSync(binaryPath, "r");
    try {
      const buf = Buffer.alloc(EXECUTABLE_HEADER_BYTES);
      const read = fs.readSync(fd, buf, 0, EXECUTABLE_HEADER_BYTES, 0);
      header = buf.subarray(0, read);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    header = undefined;
  }
  if (header) {
    const foreign = foreignExecutableImageReason(header, options.imageEnv);
    if (foreign) {
      return {
        ok: false,
        error: `Couldn't run \`${driverName}\` on this host: ${foreign}`,
      };
    }
  }

  const key = String(driverName ?? "").toLowerCase();
  const args = DRIVER_VERSION_ARGS[key] ?? ["--version"];
  const exec = options.exec ?? defaultDriverExec;
  const timeoutMs = options.timeoutMs ?? DRIVER_VERIFY_TIMEOUT_MS;

  let res: { code: number | null; stdout: string; stderr: string };
  try {
    res = await exec(binaryPath, args, timeoutMs);
  } catch (err) {
    return { ok: false, error: `Couldn't run \`${driverName}\`: ${errorText(err)}` };
  }
  if (res.code === null) {
    // No exit code means the process never ran (ENOENT, EACCES, timeout, …) —
    // report it as a spawn failure rather than the misleading "exited with
    // code null".
    const detail = (res.stderr || res.stdout || "").trim();
    return {
      ok: false,
      error: `Couldn't start \`${driverName}\`${detail ? `: ${detail}` : ""}`,
    };
  }
  if (res.code !== 0) {
    const detail = (res.stderr || res.stdout || "").trim();
    return {
      ok: false,
      error: `Couldn't run \`${driverName}\`: it exited with code ${res.code}${detail ? `: ${detail}` : ""}`,
    };
  }
  const version = parseDriverVersion(`${res.stdout}\n${res.stderr}`);
  if (!version) {
    return {
      ok: false,
      error: `Couldn't read a version from \`${driverName}\`, so the download is likely partial or corrupt`,
    };
  }
  return { ok: true, version };
}

/**
 * Map a browser name to the installable asset(s) it needs to drive — the
 * browser binary plus its WebDriver. This is the single source of truth the
 * runtime install paths share (the runTests pre-flight and the runner's
 * on-demand context-gate install both consume it). Safari/webkit ship with
 * macOS, so they have no installable assets; unknown names map to nothing.
 *
 * Only schema-valid driver browser names are mapped. "chromium" is
 * intentionally absent: it isn't in the runner's KNOWN_BROWSERS, so installing
 * Chrome for it wouldn't make the context runnable end-to-end (isSupportedContext
 * and getDriverCapabilities key off the exact name) — mapping it would install
 * assets that then go unused.
 */
export function requiredBrowserAssets(name: string | undefined): BrowserAssetName[] {
  switch ((name ?? "").toLowerCase()) {
    case "chrome":
      return ["chrome", "chromedriver"];
    case "firefox":
      return ["firefox", "geckodriver"];
    default:
      return [];
  }
}

/**
 * The one place browser channel selection lives. Exact buildIds are NOT
 * pinned in source — they are resolved against @puppeteer/browsers at
 * install time so an `install browsers --force` always picks up the
 * channel's current build.
 */
export const BROWSER_CHANNELS = {
  chrome: "stable",
  firefox: "latest",
  chromedriver: "stable",
  geckodriver: "latest",
} as const;

const FRESHNESS_TTL_MS = 24 * 60 * 60 * 1000; // 24 h
const RESOLVE_TIMEOUT_MS = 5_000;

export interface EnsureBrowserResult {
  /**
   * Absolute path to the executable (or driver binary). Undefined when the
   * asset is recorded as installed but its binary can't be located on disk —
   * an honest "unknown" that callers degrade to the runtime fallback, never a
   * directory standing in for an executable.
   */
  path?: string;
  /** Resolved buildId / version string for the installed asset. */
  version: string;
  /** True when the installed buildId is older than the channel's current. */
  outdated: boolean;
}

export interface BrowserDeps {
  logger?: Logger;
  /**
   * Injected `@puppeteer/browsers` namespace for tests. When omitted the
   * helper lazy-loads it via loadHeavyDep.
   */
  browsersModule?: any;
  /** Injected `geckodriver` namespace for tests. */
  geckodriverModule?: any;
  /** Injected driver executor for `verifyDriverBinary` (tests stub it). */
  verifyExec?: DriverExec;
  /** Wall-clock for freshness gating — tests inject a fixed time. */
  now?: () => Date;
}

// Suppress `debug` by default — ensureBrowserInstalled uses it for
// recoverable situations (channel-resolve timeouts, prune failures, etc.)
// that callers shouldn't see when they don't inject a logger. Mirrors
// the loader.ts / installer.ts pattern: opt back in with
// DOC_DETECTIVE_DEBUG=1 for diagnostics. The CLI/test-runner
// flow wires its own logger that respects config.logLevel, so this only
// governs the bare programmatic path.
// Read when a debug line is logged, not at import, so importing has no side effects.
const defaultLogger: Logger = (msg, level = "info") => {
  if (level === "debug" && !isDebugRequested()) return;
  // Every level goes to stderr: stdout carries command results only (ADR 01146).
  console.error(msg);
};

async function loadPuppeteerBrowsers(deps: BrowserDeps, ctx: CacheDirContext) {
  if (deps.browsersModule) return deps.browsersModule;
  return await loadHeavyDep<any>("@puppeteer/browsers", { ctx, deps: { logger: deps.logger } });
}

// geckodriver 8's CommonJS entry re-exports its ESM build (`module.exports =
// require('../index.js')`), which import() exposes only as `default`.
async function loadGeckodriver(deps: BrowserDeps, ctx: CacheDirContext) {
  const mod =
    deps.geckodriverModule ??
    (await loadHeavyDep<any>("geckodriver", { ctx, deps: { logger: deps.logger } }));
  return mod.default ?? mod;
}

function isStillFresh(latestCheckedAt: string | undefined, now: Date): boolean {
  if (!latestCheckedAt) return false;
  const t = Date.parse(latestCheckedAt);
  if (Number.isNaN(t)) return false;
  return now.getTime() - t < FRESHNESS_TTL_MS;
}

// Opt-out for replacing an outdated cached build (ADR 01209). A missing asset
// still installs, and `--force` still reinstalls.
function browserUpdatesSkipped(): boolean {
  return envFlag("DOC_DETECTIVE_SKIP_BROWSER_UPDATE");
}

/**
 * Whether a cached asset's channel check is due: it's recorded in the cache,
 * updates aren't turned off, and the last check is older than the TTL. Reads
 * only installed.json, so a run can ask cheaply before loading any heavy dep.
 */
export function browserRefreshDue(
  name: BrowserAssetName,
  ctx: CacheDirContext = {},
  now: Date = new Date()
): boolean {
  const entry = readInstalledRecord(ctx).browsers[name];
  if (!entry || browserUpdatesSkipped()) return false;
  return !isStillFresh(entry.latestCheckedAt, now);
}

// Write one asset's entry onto the record as it is now. Installs of other
// assets run concurrently, so writing back a record read before a long await
// would undo their entries.
function writeBrowserEntry(name: BrowserAssetName, entry: InstalledBrowser, ctx: CacheDirContext) {
  const current = readInstalledRecord(ctx);
  current.browsers[name] = entry;
  writeInstalledRecord(current, ctx);
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Errors that mean the update check couldn't reach the network, so it's
// skipped quietly (ADR 01310). Node puts the code on the error or, for fetch,
// on its `cause`. The channel check's own timeout counts too.
const NETWORK_ERROR_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);
export function isNetworkError(err: unknown): boolean {
  for (let e: any = err, depth = 0; e && depth < 3; e = e.cause, depth++) {
    if (NETWORK_ERROR_CODES.has(e.code)) return true;
    if (typeof e.message === "string" && / timed out after \d+ms$/.test(e.message)) return true;
  }
  return false;
}

function outdatedWarning(
  name: BrowserAssetName,
  installed: string,
  latest: string,
  cacheDir: string
): string {
  return `\`${name}\` ${installed} is installed in ${cacheDir}, and the \`${BROWSER_CHANNELS[name]}\` channel is now ${latest}. Unset \`DOC_DETECTIVE_SKIP_BROWSER_UPDATE\`, or run \`doc-detective install browsers ${name} --force\`, to update.`;
}

async function resolveChannelBuildId(
  browsersModule: any,
  assetName: BrowserAssetName,
  platform: any
): Promise<string> {
  const channel = BROWSER_CHANNELS[assetName];
  return await withTimeout(
    Promise.resolve(
      browsersModule.resolveBuildId(assetName, platform, channel)
    ),
    RESOLVE_TIMEOUT_MS,
    `resolveBuildId(${assetName}, ${channel})`
  );
}

function withTimeout<T>(
  p: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms
    );
    // unref so a still-pending timer doesn't keep the event loop alive
    // (e.g., if the wrapped promise rejects and the caller has nothing
    // else holding the process open).
    if (typeof t.unref === "function") t.unref();
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (err) => {
        clearTimeout(t);
        reject(err);
      }
    );
  });
}

export interface EnsureBrowserOptions {
  ctx?: CacheDirContext;
  deps?: BrowserDeps;
  force?: boolean;
}

// Process-wide dedupe for concurrent installs targeting the same
// (name, cacheDir). Without this, two parallel `runTests` invocations
// (e.g., the appium-port-conflict.test.js parallel scenario) would
// both pass the not-installed check, both call @puppeteer/browsers'
// `install`, and race on the extract step — leaving a half-written
// archive on disk that fails Firefox's own binary self-check with
// "binary is not a Firefox executable" on the next launch.
const inFlightInstalls = new Map<string, Promise<EnsureBrowserResult>>();

/**
 * Install (or refresh) a browser asset into <cacheDir>/browsers.
 *
 * Missing → install latest channel buildId. Present and matches channel →
 * no-op. Present and outdated → install the new build and prune the old one;
 * on failure, warn and keep the installed build. A check runs at most once
 * per TTL, and a failed check or update waits out the TTL too. A check that
 * can't reach the network is skipped quietly (ADR 01310).
 * DOC_DETECTIVE_SKIP_BROWSER_UPDATE makes no check for an installed build.
 * force=true reinstalls and prunes regardless (ADR 01209).
 *
 * Concurrent calls for the same (name, cacheDir) share a single
 * in-flight promise so parallel installs can't corrupt each other.
 */
export async function ensureBrowserInstalled(
  name: BrowserAssetName,
  options: EnsureBrowserOptions = {}
): Promise<EnsureBrowserResult> {
  const { ctx = {} } = options;
  const dedupeKey = `${name}:${getBrowsersDir(ctx)}`;
  const inFlight = inFlightInstalls.get(dedupeKey);
  if (inFlight) return inFlight;
  const p = ensureBrowserInstalledImpl(name, options).finally(() => {
    inFlightInstalls.delete(dedupeKey);
  });
  inFlightInstalls.set(dedupeKey, p);
  return p;
}

async function ensureBrowserInstalledImpl(
  name: BrowserAssetName,
  options: EnsureBrowserOptions = {}
): Promise<EnsureBrowserResult> {
  const { ctx = {}, deps = {}, force = false } = options;
  const logger = deps.logger ?? defaultLogger;
  const now = (deps.now ?? (() => new Date()))();
  const cacheDir = getBrowsersDir(ctx);
  const record = readInstalledRecord(ctx);
  const existing = record.browsers[name];

  if (name === "geckodriver") {
    return await ensureGeckodriver(
      { ctx, deps: { ...deps, logger }, force, now },
      record,
      existing,
      logger
    );
  }

  const browsersModule = await loadPuppeteerBrowsers(deps, ctx);
  const platform: any = browsersModule.detectBrowserPlatform
    ? browsersModule.detectBrowserPlatform()
    : undefined;
  // `@puppeteer/browsers` returns `undefined` from detectBrowserPlatform
  // on unsupported OSes. Downstream APIs — resolveBuildId, install,
  // computeExecutablePath — require a real BrowserPlatform value; if
  // we pass undefined, computeExecutablePath in particular throws with
  // a less actionable "No platform specified" deep inside the lib.
  // Surface a clean error from the same call site that owns the rest
  // of the install flow.
  if (!platform) {
    throw new Error(
      `Couldn't install \`${name}\`: \`@puppeteer/browsers\` doesn't recognize ${process.platform}/${process.arch}. Set \`DOC_DETECTIVE_CACHE_DIR\` to a pre-warmed cache, or skip browser-driven steps.`
    );
  }

  // Download, locate, and (for chromedriver) validate one build. Throws on
  // failure, leaving any previous build in place.
  const installBuild = async (latest: string): Promise<string> => {
    await browsersModule.install({
      browser: name,
      buildId: latest,
      cacheDir,
    });

    let path = await locateExecutable(
      browsersModule,
      name,
      latest,
      cacheDir,
      platform
    );

    // Validate chromedriver by execution before recording the install (this
    // branch only handles @puppeteer/browsers assets; geckodriver validation
    // lives in ensureGeckodriver, and Safari's driver ships with macOS). A
    // browser binary (chrome/firefox) is launched by the driver and self-checks
    // at session start, but the driver itself is the thing that, when partially
    // downloaded, runs and fails — so confirm it actually reports a version. On
    // failure, reinstall exactly once (force a clean extract), then give up.
    //
    // Only when we actually located a chromedriver executable: locateExecutable
    // falls back to the bare cacheDir when computeExecutablePath is unavailable
    // (older/alternate @puppeteer/browsers), and validating a directory path
    // would always fail and turn a best-effort install into a hard failure.
    if (name === "chromedriver" && isAllowedDriverPath(path)) {
      let verify = await verifyDriverBinary(name, path, { exec: deps.verifyExec });
      if (!verify.ok) {
        logger(
          `Couldn't validate \`${name}\` ${latest} after installing it, so Doc Detective is reinstalling it once. ${verify.error}.`,
          "warning"
        );
        try {
          await browsersModule.uninstall({ browser: name, buildId: latest, cacheDir });
        } catch (err) {
          logger(`Failed to prune broken ${name} ${latest}: ${errorText(err)}`, "debug");
        }
        await browsersModule.install({ browser: name, buildId: latest, cacheDir });
        path = await locateExecutable(browsersModule, name, latest, cacheDir, platform);
        verify = await verifyDriverBinary(name, path, { exec: deps.verifyExec });
      }
      if (!verify.ok) {
        throw new Error(
          `Couldn't validate \`${name}\` ${latest} after a reinstall. ${verify.error}. It may be a partial or corrupt download. Delete ${path}, or reinstall.`
        );
      }
    }
    return path;
  };

  const skipUpdate = browserUpdatesSkipped();
  const locate = (buildId: string) =>
    locateExecutable(browsersModule, name, buildId, cacheDir, platform);
  const keepExisting = async (outdated: boolean): Promise<EnsureBrowserResult> => ({
    path: await locate(existing.installedVersion),
    version: existing.installedVersion,
    outdated,
  });
  // Record a channel check. Touches only the check fields, never
  // `installedVersion`/`installedAt`: the GitHub Action hashes those to decide
  // whether to save a new cache entry (ADR 01209).
  const noteCheck = (
    latestKnownVersion?: string,
    extra: Pick<InstalledBrowser, "updateFailedAt"> = {}
  ) =>
    writeBrowserEntry(name, {
      ...existing,
      ...(latestKnownVersion ? { latestKnownVersion } : {}),
      latestCheckedAt: now.toISOString(),
      ...extra,
    }, ctx);

  // Updates off: an installed build makes no network call at all (ADR 01310).
  // It warns only when an earlier check already learned of a newer build.
  if (!force && existing && skipUpdate) {
    const known = existing.latestKnownVersion;
    if (known && known !== existing.installedVersion) {
      logger(outdatedWarning(name, existing.installedVersion, known, cacheDir), "warning");
      return await keepExisting(true);
    }
    return await keepExisting(false);
  }

  // Fast path: checked within the TTL, so no resolveBuildId network call. A
  // record that already knows it's outdated re-checks and updates, unless an
  // update failed within the TTL.
  if (!force && existing && isStillFresh(existing.latestCheckedAt, now)) {
    const known = existing.latestKnownVersion;
    if (known === existing.installedVersion) return await keepExisting(false);
    // Outdated only when a check actually learned a newer build.
    if (isStillFresh(existing.updateFailedAt, now)) return await keepExisting(Boolean(known));
  }

  // Slow path: re-resolve the channel buildId. Bounded by a short timeout so
  // a network hiccup never blocks the run. A failed check keeps the installed
  // build and waits out the TTL before trying again.
  let latest: string;
  try {
    latest = await resolveChannelBuildId(browsersModule, name, platform);
  } catch (err) {
    if (!existing) throw err;
    // Offline is normal (a laptop, a locked-down runner), so say it only at debug.
    if (isNetworkError(err)) {
      logger(
        `Couldn't reach the network to check for a newer \`${name}\` build: ${errorText(err).replace(/\.$/, "")}. Using the installed ${existing.installedVersion}.`,
        "debug"
      );
    } else {
      logger(
        `Couldn't check for a newer \`${name}\` build: ${errorText(err).replace(/\.$/, "")}. Using the installed ${existing.installedVersion}.`,
        "warning"
      );
    }
    // Mark the failure so a known-outdated record also waits out the TTL.
    noteCheck(undefined, { updateFailedAt: now.toISOString() });
    return await keepExisting(false);
  }

  if (!force && existing && existing.installedVersion === latest) {
    noteCheck(latest);
    return await keepExisting(false);
  }

  // Install path: missing, outdated, or force.
  const updating = Boolean(existing) && !force;
  let path: string;
  try {
    logger(
      updating
        ? `Updating \`${name}\` ${existing.installedVersion} to ${latest} in ${cacheDir}.`
        : `Installing \`${name}\` ${latest} into ${cacheDir}.`,
      "info"
    );
    path = await installBuild(latest);
  } catch (err) {
    if (!updating) throw err;
    // Keep the working build. Remove the failed one so it can't pile up. A
    // download host the runner can't reach is as normal as offline (ADR 01310).
    logger(
      isNetworkError(err)
        ? `Couldn't reach the network to update \`${name}\` to ${latest}: ${errorText(err).replace(/\.$/, "")}. Using the installed ${existing.installedVersion}.`
        : `Couldn't update \`${name}\` to ${latest}: ${errorText(err).replace(/\.$/, "")}. Using the installed ${existing.installedVersion}.`,
      isNetworkError(err) ? "debug" : "warning"
    );
    try {
      await browsersModule.uninstall({ browser: name, buildId: latest, cacheDir });
    } catch (cleanupErr) {
      logger(`Failed to remove the partial ${name} ${latest}: ${errorText(cleanupErr)}`, "debug");
    }
    // A known-outdated record re-checks on the fast path, so mark the failure
    // to make the retry wait out the TTL.
    noteCheck(latest, { updateFailedAt: now.toISOString() });
    return await keepExisting(true);
  }

  // Prune the previous buildId only after the replacement is known-good, so a
  // failed validation (above) leaves the old build intact as a rollback rather
  // than deleting it for a corrupt download.
  if (existing && existing.installedVersion !== latest) {
    try {
      await browsersModule.uninstall({
        browser: name,
        buildId: existing.installedVersion,
        cacheDir,
      });
    } catch (err) {
      logger(
        `Failed to prune old ${name} buildId ${existing.installedVersion}: ${errorText(err)}`,
        "debug"
      );
    }
  }

  writeBrowserEntry(name, {
    installedVersion: latest,
    installedAt: now.toISOString(),
    latestKnownVersion: latest,
    latestCheckedAt: now.toISOString(),
  }, ctx);
  return { path, version: latest, outdated: false };
}

async function locateExecutable(
  browsersModule: any,
  name: BrowserAssetName,
  buildId: string,
  cacheDir: string,
  platform: any
): Promise<string> {
  if (typeof browsersModule.computeExecutablePath === "function") {
    return browsersModule.computeExecutablePath({
      browser: name,
      buildId,
      cacheDir,
      platform,
    });
  }
  // Fallback: report the cache dir; consumer can probe further.
  return cacheDir;
}

// GECKODRIVER_CACHE_DIR is a process-wide env var that the geckodriver module
// reads at load and download time. ensureGeckodriver sets it and then `await`s
// async work, so two geckodriver operations targeting *different* cache dirs
// (e.g. concurrent runs in one process) could interleave and restore/resolve
// the wrong path. Serialize every GECKODRIVER_CACHE_DIR mutation through a
// single promise queue so only one is active at a time. (Same-cacheDir installs
// already dedupe on the inFlightInstalls promise in ensureBrowserInstalled.)
let geckodriverEnvQueue: Promise<void> = Promise.resolve();
async function withGeckodriverCacheDir<T>(
  cacheDir: string,
  fn: () => Promise<T>
): Promise<T> {
  const previous = geckodriverEnvQueue;
  let release!: () => void;
  geckodriverEnvQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  const prevEnv = process.env.GECKODRIVER_CACHE_DIR;
  process.env.GECKODRIVER_CACHE_DIR = cacheDir;
  try {
    return await fn();
  } finally {
    if (prevEnv === undefined) delete process.env.GECKODRIVER_CACHE_DIR;
    else process.env.GECKODRIVER_CACHE_DIR = prevEnv;
    release();
  }
}

// True when `child` resolves to `dir` itself or a path nested under it. Used to
// confirm a (possibly import-cached) geckodriver `.path` belongs to the current
// cache dir before trusting it.
function isPathInside(child: string, dir: string): boolean {
  const resolvedDir = path.resolve(dir);
  const resolvedChild = path.resolve(child);
  return (
    resolvedChild === resolvedDir ||
    resolvedChild.startsWith(resolvedDir + path.sep)
  );
}

// The name the geckodriver npm package actually writes: it renames the
// generically-named binary out of its extraction staging dir to
// `geckodriver-<version>` (`.exe` on Windows) so concurrent cache lookups
// resolve to a specific version. Anchored and dotted-numeric so it can't match
// the `geckodriver-<random>` *staging directories* `fs.mkdtemp` leaves behind
// when a download crashes mid-extract.
const GECKODRIVER_VERSIONED_NAME = /^geckodriver-(\d+(?:\.\d+)*)(\.exe)?$/i;

// Descending semver-ish compare on dotted-numeric runs: negative when `a` is
// the newer version. Missing segments count as 0 ("0.37" < "0.37.1").
function compareGeckodriverVersionsDesc(a: string, b: string): number {
  const pa = a.split(".");
  const pb = b.split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = Number(pa[i] ?? 0);
    const db = Number(pb[i] ?? 0);
    if (da !== db) return db - da;
  }
  return 0;
}

// Whether a directory entry is a regular file, resolving one level of symlink.
//
// `!entry.isDirectory()` is NOT good enough here, and the failure it allows is a
// hang rather than an error: `verifyDriverBinary` opens the candidate to read
// its ELF header, and opening a FIFO with no writer blocks forever. A named
// pipe (or socket, or device node) sitting in the cache under a driver's name
// would therefore wedge the whole run. Requiring a regular file excludes all of
// them.
//
// Symlinks still count when they resolve to a regular file: readdir reports the
// link itself, so an `isFile()`-only test would silently stop finding a binary
// someone linked into the cache. `statSync` follows the link and, unlike
// `open`, does not block on a FIFO — so a link to one is rejected, not hung on.
function isRegularFileEntry(dir: string, entry: fs.Dirent): boolean {
  if (entry.isFile()) return true;
  if (!entry.isSymbolicLink()) return false;
  try {
    return fs.statSync(path.join(dir, entry.name)).isFile();
  } catch {
    // Broken link, or a permissions problem: not a usable binary either way.
    return false;
  }
}

// One directory listing, or [] when the directory is missing or unreadable.
function readDirEntries(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

// The bare `geckodriver(.exe)` inside `dir`, or undefined. Resolved from the
// directory listing rather than `fs.existsSync`, which answers true for a
// DIRECTORY of that name. Returning one would pass the allowlist (it ends in
// `geckodriver`) and fail only later at execFile, which is exactly the
// directory-as-executable confusion this probe exists to prevent. Anything that
// is not a regular file is rejected — see isRegularFileEntry.
function bareBinaryIn(
  dir: string,
  binName: string,
  entries: fs.Dirent[]
): string | undefined {
  const match = entries.find(
    (entry) => entry.name === binName && isRegularFileEntry(dir, entry)
  );
  return match ? path.join(dir, binName) : undefined;
}

// Newest `geckodriver-<version>` file in an already-read listing of `dir`, or
// undefined. Only regular files count, so a leftover extraction staging dir is
// never mistaken for the binary (and a FIFO can never wedge the header read).
function newestVersionedIn(
  dir: string,
  entries: fs.Dirent[]
): { version: string; file: string } | undefined {
  const wantExe = process.platform === "win32";
  let best: { version: string; file: string } | undefined;
  for (const entry of entries) {
    if (!isRegularFileEntry(dir, entry)) continue;
    const match = GECKODRIVER_VERSIONED_NAME.exec(entry.name);
    if (!match) continue;
    // Only the platform's own executable form counts.
    if (wantExe !== Boolean(match[2])) continue;
    if (!best || compareGeckodriverVersionsDesc(match[1], best.version) < 0) {
      best = { version: match[1], file: path.join(dir, entry.name) };
    }
  }
  return best;
}

/**
 * Probe a browsers cache dir for the geckodriver binary a download wrote.
 * Returns its path if found at the cache root or one level deep (some layouts
 * nest under a version dir), else undefined. Both the bare `geckodriver(.exe)`
 * name and the `geckodriver-<version>(.exe)` name the npm package actually
 * writes are recognized.
 *
 * Every supported location is scanned BEFORE anything is selected, so a root
 * `geckodriver-0.36.0` can't win over a nested `geckodriver-0.37.1` merely by
 * being looked at first. Selection order:
 *
 *   1. the newest version-suffixed binary found anywhere (root or one deep);
 *   2. failing that, a bare-named binary, root before nested.
 *
 * Version-suffixed wins over bare because the current package only ever writes
 * versioned names, so a versioned file is both the authoritative managed
 * artifact and the only one carrying a comparable version. A bare
 * `geckodriver` is a legacy or hand-placed artifact whose version can't be
 * known without executing it, so preferring it would let a stale leftover
 * silently outrank a freshly installed driver.
 *
 * Exported so the availability probe (Layer 2 in core/config) can resolve the
 * same binary the install path uses when the geckodriver module exposes no
 * `.path` — otherwise the functional driver gate would silently not run for a
 * present-but-broken geckodriver.
 */
export function geckodriverBinaryInCache(cacheDir: string): string | undefined {
  const binName =
    process.platform === "win32" ? "geckodriver.exe" : "geckodriver";
  // A missing or unreadable cacheDir yields an empty listing, so the whole
  // probe degrades to "nothing found" instead of throwing mid-scan.
  const rootEntries = readDirEntries(cacheDir);

  // Collect every candidate first; decide afterwards.
  let bestVersioned = newestVersionedIn(cacheDir, rootEntries);
  let bestBare = bareBinaryIn(cacheDir, binName, rootEntries);
  for (const entry of rootEntries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(cacheDir, entry.name);
    const nestedEntries = readDirEntries(dir);
    const nestedVersioned = newestVersionedIn(dir, nestedEntries);
    if (
      nestedVersioned &&
      (!bestVersioned ||
        compareGeckodriverVersionsDesc(
          nestedVersioned.version,
          bestVersioned.version
        ) < 0)
    ) {
      bestVersioned = nestedVersioned;
    }
    bestBare = bestBare ?? bareBinaryIn(dir, binName, nestedEntries);
  }
  return bestVersioned?.file ?? bestBare;
}

// Geckodriver lives in its own npm package (not under @puppeteer/browsers).
// Channel resolution is "always latest stable from Mozilla" via
// geckodriver.download(); the package's GECKODRIVER_VERSION env var would
// pin a specific version, but we leave it unset to track latest.
async function ensureGeckodriver(
  ctxBag: {
    ctx: CacheDirContext;
    deps: BrowserDeps;
    force: boolean;
    now: Date;
  },
  record: ReturnType<typeof readInstalledRecord>,
  existing: any,
  logger: Logger
): Promise<EnsureBrowserResult> {
  const cacheDir = getBrowsersDir(ctxBag.ctx);
  // Resolve the actual geckodriver binary path. Older versions of the npm
  // package exported a `.path` field computed at module load from
  // GECKODRIVER_CACHE_DIR — but the module is import-cached, so a non-empty
  // `.path` can point at a *different* cache dir than this call's. Only trust
  // it when it resolves inside the current cacheDir; otherwise probe the cache
  // for the real binary.
  //
  // When neither locates a binary the answer is `undefined`, not the cache
  // directory: a directory is not an executable, and handing one to
  // `verifyDriverBinary` produced the misleading "Refusing to execute
  // '<cacheDir>': not a recognized driver binary path" that skipped geckodriver
  // on every containerized install. Callers already degrade an absent driver
  // path to the runtime fallback (Layer 4).
  const resolveBinaryPath = (gecko: any): string | undefined => {
    const fromModule =
      gecko &&
      typeof gecko.path === "string" &&
      gecko.path.length > 0 &&
      isPathInside(gecko.path, cacheDir)
        ? gecko.path
        : null;
    return fromModule ?? geckodriverBinaryInCache(cacheDir);
  };

  // `download()` returns the absolute path it wrote — the only direct signal in
  // geckodriver >= 6, which exports no `.path` at all. Trust it when it lands
  // inside our cache dir; otherwise fall back to probing.
  const resolveDownloadedPath = (
    downloaded: unknown,
    gecko: any
  ): string | undefined =>
    typeof downloaded === "string" &&
    downloaded.length > 0 &&
    isPathInside(downloaded, cacheDir)
      ? downloaded
      : resolveBinaryPath(gecko);

  // Within the TTL, or with updates off, use the recorded binary without the
  // network check `download()` makes.
  if (
    !ctxBag.force &&
    existing &&
    (isStillFresh(existing.latestCheckedAt, ctxBag.now) || browserUpdatesSkipped())
  ) {
    // Load the geckodriver module so the returned `path` is the actual
    // binary path, not just the cache directory — matches the contract
    // EnsureBrowserResult documents. Tests can inject `geckodriverModule`
    // via deps to skip the real loader; in production we lazy-resolve.
    // geckodriver resolves `.path` from GECKODRIVER_CACHE_DIR at module load,
    // so point it at our cache before loading, serialized so concurrent
    // installs for other cache dirs can't clobber the env.
    const gecko: any =
      ctxBag.deps.geckodriverModule ??
      (await withGeckodriverCacheDir(cacheDir, () =>
        loadGeckodriver(ctxBag.deps, ctxBag.ctx)
      ));
    return {
      path: resolveBinaryPath(gecko),
      version: existing.installedVersion,
      // Only mark outdated when we actually KNOW a different latest
      // version exists. If `latestKnownVersion` is undefined (e.g., the
      // installer couldn't determine a version and we recorded
      // `installedVersion: "unknown"` with `latestKnownVersion: undefined`),
      // a naive `!==` comparison would flag the entry as outdated on
      // every run.
      outdated:
        typeof existing.latestKnownVersion === "string" &&
        existing.latestKnownVersion.length > 0 &&
        existing.latestKnownVersion !== existing.installedVersion,
    };
  }
  // geckodriver writes binaries into — and resolves `.path`/version from — the
  // env-var-pointed dir at module load, so alias it to our cache BEFORE loading
  // the module (otherwise resolveBinaryPath(gecko) can point at the wrong path).
  // Serialized so two installs for different cache dirs can't clobber the
  // process-wide env across the awaits below.
  async function downloadValidated(gecko: any): Promise<EnsureBrowserResult> {
    logger(`Installing \`geckodriver\` into ${cacheDir}.`, "info");
    let downloaded = await gecko.download();
    // Validate by execution, not just presence: a partial download (seen on
    // Windows) leaves a binary on disk that doesn't actually run. If the
    // first download fails validation, quarantine the artifact and
    // re-download exactly once before giving up.
    let binaryPath = resolveDownloadedPath(downloaded, gecko);
    let verify = await verifyDriverBinary("geckodriver", binaryPath, {
      exec: ctxBag.deps.verifyExec,
    });
    if (!verify.ok) {
      logger(
        `Couldn't validate the downloaded \`geckodriver\`, so Doc Detective is downloading it once more. ${verify.error}.`,
        "warning"
      );
      try {
        if (binaryPath && fs.statSync(binaryPath).isFile()) {
          fs.rmSync(binaryPath, { force: true });
        }
      } catch {
        // Best-effort quarantine; re-download will overwrite regardless.
      }
      downloaded = await gecko.download();
      binaryPath = resolveDownloadedPath(downloaded, gecko);
      verify = await verifyDriverBinary("geckodriver", binaryPath, {
        exec: ctxBag.deps.verifyExec,
      });
    }
    if (!verify.ok) {
      // Don't launder a broken binary into a "valid" record. Throwing lets
      // the install-gate caller record this asset as failed, and the runner
      // surface a diagnostic skip / fall back to another browser.
      throw new Error(
        `Couldn't validate \`geckodriver\` after a second download. ${verify.error}. ${
          binaryPath
            ? `It may be a partial or corrupt download. Delete ${binaryPath}, or reinstall.`
            : `No \`geckodriver\` binary is under ${cacheDir}. Reinstall it.`
        }`
      );
    }
    // The validated binary's own --version output is the source of truth —
    // never record "unknown".
    const installedVersion: string = verify.version as string;
    const unchanged = existing?.installedVersion === installedVersion;
    writeBrowserEntry("geckodriver", {
      installedVersion,
      // The GitHub Action hashes installed.json to decide cache saves (ADR 01209).
      installedAt: unchanged ? existing.installedAt : ctxBag.now.toISOString(),
      latestKnownVersion: installedVersion,
      latestCheckedAt: ctxBag.now.toISOString(),
    }, ctxBag.ctx);
    if (binaryPath) pruneOtherGeckodrivers(cacheDir, binaryPath, logger);
    return {
      path: binaryPath,
      version: installedVersion,
      outdated: false,
    };
  }
  return await withGeckodriverCacheDir(cacheDir, async () => {
    const gecko = await loadGeckodriver(ctxBag.deps, ctxBag.ctx);
    // Resolve the kept binary before downloading: afterwards the newest
    // version-suffixed file may be the rejected download.
    const keptPath = existing ? resolveBinaryPath(gecko) : undefined;
    try {
      return await downloadValidated(gecko);
    } catch (err) {
      if (ctxBag.force || !existing) throw err;
      // Keep the working binary, and wait out the TTL before trying again.
      // A fresh latestCheckedAt alone throttles geckodriver: its fast path
      // has no known-outdated branch, so it needs no updateFailedAt.
      logger(
        isNetworkError(err)
          ? `Couldn't reach the network to check for a newer \`geckodriver\`: ${errorText(err).replace(/\.$/, "")}. Using the installed ${existing.installedVersion}.`
          : `Couldn't update \`geckodriver\`: ${errorText(err).replace(/\.$/, "")}. Using the installed ${existing.installedVersion}.`,
        isNetworkError(err) ? "debug" : "warning"
      );
      writeBrowserEntry("geckodriver", {
        ...existing,
        latestCheckedAt: ctxBag.now.toISOString(),
      }, ctxBag.ctx);
      // Remove a rejected download so later lookups can't pick it up.
      if (keptPath) pruneOtherGeckodrivers(cacheDir, keptPath, logger);
      return {
        path: keptPath,
        version: existing.installedVersion,
        outdated: false,
      };
    }
  });

}

// Delete every other `geckodriver-<version>` binary at the cache root, so a
// cache restored and saved run after run holds one build (ADR 01209). The
// package's staging dirs share the prefix but aren't files, so they're skipped.
function pruneOtherGeckodrivers(cacheDir: string, keep: string, logger: Logger) {
  for (const entry of readDirEntries(cacheDir)) {
    const file = path.join(cacheDir, entry.name);
    if (
      !GECKODRIVER_VERSIONED_NAME.test(entry.name) ||
      !isRegularFileEntry(cacheDir, entry) ||
      path.resolve(file) === path.resolve(keep)
    ) {
      continue;
    }
    try {
      fs.rmSync(file, { force: true });
    } catch (err) {
      logger(`Failed to remove the old ${file}: ${errorText(err)}`, "debug");
    }
  }
}

/**
 * Read the installed-browsers record without resolving or installing
 * anything. Mirrors @puppeteer/browsers.getInstalledBrowsers() but reads
 * from our cache record rather than rescanning the filesystem.
 */
export function getInstalledBrowsers(ctx: CacheDirContext = {}): Array<{
  name: string;
  installedVersion: string;
  installedAt: string;
  latestKnownVersion?: string;
}> {
  const record = readInstalledRecord(ctx);
  return Object.entries(record.browsers).map(([name, entry]) => ({
    name,
    installedVersion: entry.installedVersion,
    installedAt: entry.installedAt,
    latestKnownVersion: entry.latestKnownVersion,
  }));
}
