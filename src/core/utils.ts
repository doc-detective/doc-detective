import { diag } from "../cliOutput.js";
import { keepTail, maskDeep, maskString, noteVariableReference, registerEnvFile, registerEnvValue } from "./masking.js";
import { nearestCommand } from "../cliHelp.js";
import { envFlag } from "../envFlag.js";
import type { ErrorObject } from "ajv";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import dnsCallback from "node:dns";
import net from "node:net";
import { spawn, type ChildProcess } from "node:child_process";
import treeKill from "tree-kill";
import {
  loadHeavyDep,
  resolveHeavyDepPath,
  ensureRuntimeInstalled,
} from "../runtime/loader.js";
import { resolveWindowsBash as defaultResolveWindowsBash } from "../runtime/windowsBash.js";
import { ownVersion, packageRoot } from "../runtime/heavyDeps.js";
import {
  assertConptyAllocatable,
  ensurePtyBackendOnDisk,
  guardOrphanedPtyAgentCleanup,
} from "./ptyWatchdog.js";
import { createRequire } from "node:module";
import type { AxiosRequestConfig } from "axios";
import { applyVerification, declarePage, VERIFIED_TOOL } from "./verification.js";
import { validate } from "../common/src/validate.js";

// axios (~70 modules with its deps) loads on first use rather than at CLI
// startup (see test/startup-modules.test.js). Cached, so hot paths pay the
// dynamic import once.
let axiosModule: Promise<typeof import("axios").default> | undefined;
export function loadAxios(): Promise<typeof import("axios").default> {
  return (axiosModule ??= import("axios").then((m) => m.default));
}

/**
 * Browser and driver versions for a context's report (ADR 01163), read from
 * the WebdriverIO session's capabilities, falling back to the detected app
 * (`availableApps` entry) where the session is silent. appium-geckodriver
 * echoes the requested capabilities rather than geckodriver's, so Firefox's
 * versions come from the detected build ID (`nightly_161.0a1`) and the
 * managed `geckodriver-<version>` binary name. Safari reports no driver
 * version.
 */
export function sessionVersions({
  capabilities,
  app,
}: {
  capabilities?: any;
  app?: { name?: string; version?: string; driver?: string };
}): { browserVersion?: string; driver?: { name: string; version?: string } } {
  const result: { browserVersion?: string; driver?: { name: string; version?: string } } = {};
  // Runs after the driver started, so odd values are ignored, never thrown on.
  const str = (value: unknown) =>
    typeof value === "string" && value ? value : undefined;
  const caps = capabilities ?? {};
  const browserVersion =
    str(caps.browserVersion) ?? str(app?.version)?.replace(/^[a-z]+_/, "");
  if (browserVersion) result.browserVersion = browserVersion;
  const chromedriver = str(caps.chrome?.chromedriverVersion);
  if (chromedriver) {
    result.driver = { name: "chromedriver", version: chromedriver.split(" ")[0] };
  } else if (app?.name === "firefox") {
    const version =
      str(caps["moz:geckodriverVersion"]) ??
      /geckodriver-(\d+(?:\.\d+)*)/i.exec(path.basename(str(app.driver) ?? ""))?.[1];
    result.driver = { name: "geckodriver", ...(version && { version }) };
  } else if (app?.name === "safari") {
    result.driver = { name: "safaridriver" };
  }
  return result;
}

// Fetch a file from a URL and save to a temp directory.
// With `{ binary: true }`, fetches as arraybuffer and preserves raw bytes —
// required for images and other non-text payloads. Binary fetches also apply
// hard limits (timeout, max body size; getGuarded caps redirects) so a
// misbehaving server can't stall or OOM the run.
// Otherwise, non-JSON responses are stringified (text pass-through).
// Returns `{ result: "error", message }` on failure.
const FETCH_BINARY_DEFAULTS = {
  responseType: "arraybuffer" as const,
  timeout: 30_000,
  maxContentLength: 50 * 1024 * 1024,
  maxBodyLength: 50 * 1024 * 1024,
};

// The same limits for text bodies, such as OpenAPI descriptions and their
// $refs. "text" also stops axios from parsing JSON on its own.
const FETCH_TEXT_DEFAULTS = { ...FETCH_BINARY_DEFAULTS, responseType: "text" as const };

export {
  deepMerge,
  loadEnvs,
  log,
  logLevelEnabled,
  timestamp,
  getOrInitRunTimestamp,
  getRunOutputDir,
  reportOutputDir,
  runArchivesArtifacts,
  stepsCheckDownloads,
  replaceEnvs,
  spawnCommand,
  spawnBackgroundCommand,
  spawnPtyBackgroundCommand,
  resolveShellName,
  resolveShellExecutable,
  shellSpawnEnv,
  mergeSpawnEnv,
  commandOnPath,
  waitForReady,
  waitForPort,
  waitForHttp,
  waitForStdio,
  waitForOutputMatch,
  inContainer,
  cleanTemp,
  makeRunTempDir,
  calculateFractionalDifference,
  serializeBrowserResult,
  matchesExpectedOutput,
  fetchFile,
  isRelativeUrl,
  appendQueryParams,
  parseHeaders,
  isDeviceWebContext,
  computeSettleCeiling,
  redactUrlForOutput,
  privateAddressOf,
  localUrlPolicy,
  getGuarded,
  UrlGuardError,
  FETCH_TEXT_DEFAULTS,
  sanitizeFilesystemName,
  hasVariable,
  compileFilter,
  isGlobPattern,
  toGlob,
  globBase,
  ignoredBy,
  isBuiltInExcluded,
  isRetryableSessionError,
  classifyStepFailure,
  isSessionAlive,
  isPageBroken,
  isPageUnnavigated,
  isInitialBlankDocument,
  issueNavigation,
  probeStuckOnBlankDocument,
  guardBlankDocumentNavigation,
  classifyContextRetry,
  goToTargetOf,
  isTransientProcessInitError,
  matchesFilter,
  selectSpecsForRun,
  phaseOf,
  parseShard,
  selectShard,
  shardRunKey,
  shardConfigKey,
  specFileDigest,
  shouldFailRun,
  runExitCode,
  summarizeSchemaErrors,
  invalidStepMessage,
  shortJson,
  knownKeysAt,
  configErrorMessage,
  allSchemas,
  findFreePort,
  runConcurrent,
  createResourceRegistry,
  runResourceAware,
  rollUpResults,
  rollUpAssertions,
  createAppiumPool,
  evaluateContextRequirements,
  verifiedDate,
  shieldsBadge,
  resolveVerifiedId,
  applyVerifiedMarkers,
  applyBadgeAnchoredTests,
  harToMocks,
  urlGlobToPattern,
};

export type { BackgroundProcess, ResourceRegistry };

// Headers that describe the recorded wire format, not the decoded HAR body.
const HAR_WIRE_HEADERS = new Set(["content-length", "content-encoding", "transfer-encoding"]);

/**
 * Parse a `mockRequest` URL glob with webdriverio's rules (ADR 01225): `**`
 * collapses to `*`, a pattern starting `http` matches the whole URL, any other
 * pattern matches the path. Throws on a malformed pattern.
 */
function urlGlobToPattern(url: string) {
  const glob = url.replace(/(?<!\\)\*{2,}/g, "*");
  return glob.startsWith("http") ? new URLPattern(glob) : new URLPattern({ pathname: glob });
}

/**
 * Turn a HAR 1.2 log into mocks, one per exact URL and method, each with its
 * responses in file order (ADR 01242). `url` is a glob for `urlGlobToPattern`.
 * Returns `undefined` when `har` isn't HAR JSON.
 */
function harToMocks(
  har: any,
  { url, method }: { url?: string; method?: string } = {}
): { url: string; method: string; responses: { statusCode: number; headers: Record<string, string>; body: string | Buffer }[] }[] | undefined {
  const entries = har?.log?.entries;
  if (!Array.isArray(entries)) return undefined;
  const pattern = url ? urlGlobToPattern(url) : undefined;
  const mocks = new Map<string, { url: string; method: string; responses: any[] }>();
  for (const entry of entries) {
    const entryUrl = entry?.request?.url;
    const entryMethod = String(entry?.request?.method ?? "GET").toUpperCase();
    if (typeof entryUrl !== "string") continue;
    if (method && entryMethod !== method) continue;
    if (pattern && !pattern.test(entryUrl)) continue;
    const content = entry.response?.content ?? {};
    const text = typeof content.text === "string" ? content.text : "";
    const headers: Record<string, string> = {};
    for (const { name, value } of entry.response?.headers ?? []) {
      // `:status` and other HTTP/2 pseudo-headers aren't real headers.
      if (!HAR_WIRE_HEADERS.has(String(name).toLowerCase()) && !String(name).startsWith(":")) headers[name] = String(value);
    }
    const key = `${entryMethod} ${entryUrl}`;
    if (!mocks.has(key)) mocks.set(key, { url: entryUrl, method: entryMethod, responses: [] });
    mocks.get(key)!.responses.push({
      // `||`, not `??`: browsers record status 0 for a request with no response.
      statusCode: entry.response?.status || 200,
      headers,
      body: content.encoding === "base64" ? Buffer.from(text, "base64") : text,
    });
  }
  return [...mocks.values()];
}

// A fixed set of Appium server ports shared by concurrent runners. `acquire()`
// hands out a free port, waiting if every port is checked out; `release()`
// returns one, handing it straight to the next waiter. Single-threaded JS
// means the shift/push pairs never race. Each port backs its own Appium
// server, so two contexts never create sessions on the same server at once —
// the contention that crashed ChromeDriver when every context shared one.
function createAppiumPool(ports: number[]): {
  acquire(): Promise<number>;
  release(port: number): void;
} {
  const available = [...ports];
  const waiters: Array<(port: number) => void> = [];
  return {
    acquire() {
      const port = available.shift();
      if (port !== undefined) return Promise.resolve(port);
      return new Promise<number>((resolve) => waiters.push(resolve));
    },
    release(port: number) {
      const next = waiters.shift();
      if (next) next(port);
      else available.push(port);
    },
  };
}

// Run `fn` over `items` with at most `limit` calls in flight. A limit of 1 (or
// less) degenerates to strictly sequential execution in input order, so
// sequential and concurrent runs share this single code path. The shared
// cursor is safe without locking: JS is single-threaded, and `next++` happens
// synchronously between awaits.
//
// If `fn` rejects, the returned promise rejects with that error, but sibling
// calls already in flight keep running as orphaned microtasks (promises can't
// be cancelled). Callers that need error isolation must catch inside `fn` —
// runSpecs does.
async function runConcurrent<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  let next = 0;
  const workerCount = Math.max(1, Math.min(Math.floor(limit) || 1, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (next < items.length) {
      await fn(items[next++]);
    }
  });
  await Promise.all(workers);
}

// A registry of held, named exclusive resources (e.g. `"display"` for ffmpeg
// screen capture) shared across one run. `tryAcquire` is all-or-nothing so a
// multi-resource job never holds some names while blocked on another (no
// hold-and-wait → no deadlock). `release` wakes every waiter to re-contend.
// Single-threaded JS makes the Set checks atomic between awaits.
type ResourceRegistry = {
  tryAcquire(names: string[]): boolean;
  release(names: string[]): void;
  waitForFree(): Promise<void>;
};
function createResourceRegistry(): ResourceRegistry {
  const held = new Set<string>();
  let waiters: Array<() => void> = [];
  return {
    tryAcquire(names: string[]): boolean {
      for (const n of names) if (held.has(n)) return false;
      for (const n of names) held.add(n);
      return true;
    },
    release(names: string[]): void {
      for (const n of names) held.delete(n);
      const wake = waiters;
      waiters = [];
      for (const w of wake) w();
    },
    waitForFree(): Promise<void> {
      return new Promise<void>((resolve) => waiters.push(resolve));
    },
  };
}

// Like `runConcurrent`, but each item may declare a set of exclusive resource
// names (via `resourcesOf`, default `item.exclusiveResources`). Up to `limit`
// items run at once, EXCEPT that two items sharing a resource never run
// concurrently — they queue on the shared `registry` mutex. So display-bound
// recordings serialize among themselves while everything else stays parallel,
// instead of collapsing the whole run to serial. Items with no resources never
// block, so an all-empty run is identical to `runConcurrent`.
//
// A worker claims the first pending item whose resources are all free
// (acquiring them atomically — no await between the scan and the claim). If
// nothing is runnable but items remain, it parks on `registry.waitForFree()`;
// an in-flight item necessarily holds the blocking resource and will release
// it, waking the worker — so there is always progress (no deadlock/starvation).
// Report order is preserved by callers via pre-assigned slots, so reordering
// execution here is safe. Resources are released in a `finally` even if `fn`
// rejects; callers needing error isolation catch inside `fn` (runSpecs does).
async function runResourceAware<T>(
  items: T[],
  limit: number,
  registry: ResourceRegistry,
  fn: (item: T) => Promise<void>,
  resourcesOf: (item: T) => string[] = (item: any) =>
    item?.exclusiveResources ?? []
): Promise<void> {
  const pending = items.map((_, i) => i);
  const workerCount = Math.max(
    1,
    Math.min(Math.floor(limit) || 1, items.length)
  );
  async function worker(): Promise<void> {
    while (true) {
      let claimPos = -1;
      let claimNames: string[] = [];
      for (let p = 0; p < pending.length; p++) {
        const names = resourcesOf(items[pending[p]]);
        if (names.length === 0) {
          claimPos = p;
          claimNames = [];
          break;
        }
        if (registry.tryAcquire(names)) {
          claimPos = p;
          claimNames = names;
          break;
        }
      }
      if (claimPos === -1) {
        if (pending.length === 0) return; // all done
        await registry.waitForFree(); // every runnable item is resource-blocked
        continue;
      }
      const idx = pending.splice(claimPos, 1)[0];
      try {
        await fn(items[idx]);
      } finally {
        if (claimNames.length) registry.release(claimNames);
      }
    }
  }
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
}

// Roll child results up to a parent result: FAIL > WARNING > all-SKIPPED >
// PASS. An empty list rolls up to SKIPPED (vacuously "all children skipped").
function rollUpResults(children: Array<{ result?: string }>): string {
  if (children.some((child) => child.result === "FAIL")) return "FAIL";
  if (children.some((child) => child.result === "WARNING")) return "WARNING";
  if (children.every((child) => child.result === "SKIPPED")) return "SKIPPED";
  return "PASS";
}

// Roll up an action's verification ASSERTIONS to a step status. Unlike
// `rollUpResults`, an empty (or falsy) assertion set rolls up to PASS, not
// SKIPPED: zero applicable assertions plus successful EXECUTION is a PASS (the
// action did its work, there was simply nothing to verify). Use this — not
// `rollUpResults` — wherever an action's `assertions` array may legitimately be
// empty (click/type/dragAndDrop/runBrowserScript). Actions that always emit at
// least one record stay on `rollUpResults`.
function rollUpAssertions(
  assertions?: Array<{ result?: string }> | null
): string {
  if (!assertions || assertions.length === 0) return "PASS";
  return rollUpResults(assertions);
}

// Bind a temp listener to port 0, capture the OS-assigned port, and release
// it. There is a small close-to-rebind window where another process could
// grab the port before the caller binds it. driverStart's ECONNREFUSED retry
// absorbs that race when the caller is Appium.
async function findFreePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to obtain ephemeral port")));
        return;
      }
      const port = addr.port;
      server.close(() => resolve(port));
    });
  });
}

// A handle to a long-running process started by a `background`
// runShell/runCode step. Output is buffered (ring-capped) so readiness probes
// and debugging can inspect it without waiting for the process to exit.
interface BackgroundProcess {
  // The Node ChildProcess, when the process was spawned over a pipe
  // (spawnBackgroundCommand). PTY-backed processes have no ChildProcess, so this
  // is optional; teardown prefers `kill()` when present, else tree-kills `pid`.
  child?: ChildProcess;
  pid: number | undefined;
  getStdout(): string;
  getStderr(): string;
  getCombined(): string;
  // Write data to the process's stdin. Returns false if stdin is unavailable
  // (never opened, already closed/destroyed); true if the write was accepted.
  write(data: string): boolean;
  // Subscribe to new output chunks. Returns an unsubscribe function.
  onChunk(cb: (chunk: string, stream: "stdout" | "stderr") => void): () => void;
  // Resolves with the exit code when the process closes, or null if it never
  // started (spawn error).
  exited: Promise<number | null>;
  // Resolves when a write to stdin fails after it was accepted (EPIPE).
  // Pipe-backed processes only.
  writeFailed?: Promise<void>;
  // Terminate the process. Present on PTY-backed handles (which own their own
  // termination via `pty.kill()` and have no pid for tree-kill). When present,
  // teardown prefers this over tree-killing `pid`.
  kill?(): Promise<void> | void;
  // True when the handle is backed by a pseudo-terminal (node-pty) rather than a
  // pipe. In PTY mode stdout/stderr are merged into a single stream.
  isPty?: boolean;
}

// Cap each buffered stream so a process that logs for the whole suite can't
// grow memory without bound. The tail is what readiness probes care about.
const BACKGROUND_BUFFER_LIMIT = 256 * 1024;

function backgroundSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Non-blocking sibling of spawnCommand: starts a process and returns a handle
// immediately instead of awaiting `close`. Mirrors spawnCommand's spawn options
// (shell:true, windowsHide on win32, cwd) so existing command strings behave the
// same. With shell:true, child.pid is the shell's pid; tree-kill (used at
// teardown) handles the child tree.
function spawnBackgroundCommand(
  cmd: string,
  args: string[] = [],
  options: any = {}
): BackgroundProcess {
  // `options.shell` carries a resolved shell executable (runShell's `shell`
  // field); absent, keep the historical platform default.
  const spawnOptions: any = { shell: options.shell || true };
  if (process.platform === "win32") spawnOptions.windowsHide = true;
  if (options.cwd) spawnOptions.cwd = options.cwd;
  const bgShellEnv = mergeSpawnEnv(shellSpawnEnv(options.shell), options.env);
  if (bgShellEnv) spawnOptions.env = bgShellEnv;

  // `shell: true` is intentional and by design. `runShell` (and `runCode`'s
  // shell backend) exist to execute the exact shell command an author writes in
  // a test spec — pipes, `&&`, globbing, env-var expansion, redirection. The
  // command string is author-controlled test content, not untrusted external
  // input, so this is not a command-injection sink. Switching to an arg-array /
  // execFile invocation would break the feature's contract. CodeQL "unsafe
  // shell command" here is acknowledged and dismissed as won't-fix / by design.
  const child = spawn(cmd, args, spawnOptions);
  // A write after the child closes its stdin errors asynchronously (EPIPE).
  // Without a listener that crashes the runner, so report it instead.
  const writeFailed = new Promise<void>((resolve) => {
    child.stdin?.on("error", () => resolve());
  });

  let stdout = "";
  let stderr = "";
  const subscribers = new Set<
    (chunk: string, stream: "stdout" | "stderr") => void
  >();

  function append(stream: "stdout" | "stderr", text: string) {
    // keepTail never cuts through a secret, so no fragment reaches a report (ADR 01178).
    if (stream === "stdout") {
      stdout = keepTail(stdout + text, BACKGROUND_BUFFER_LIMIT);
    } else {
      stderr = keepTail(stderr + text, BACKGROUND_BUFFER_LIMIT);
    }
    for (const cb of subscribers) cb(text, stream);
  }

  if (child.stdout)
    child.stdout.on("data", (d: any) => append("stdout", d.toString()));
  if (child.stderr)
    child.stderr.on("data", (d: any) => append("stderr", d.toString()));

  // Registering an `error` listener here also prevents an immediate spawn
  // failure (e.g. a bad command) from crashing the process as an unhandled
  // 'error' event; the failure surfaces via `exited` resolving with null.
  const exited = new Promise<number | null>((resolve) => {
    child.once("close", (code) => resolve(code));
    child.once("error", () => resolve(null));
  });

  return {
    child,
    pid: child.pid,
    getStdout: () => stdout,
    getStderr: () => stderr,
    getCombined: () => stdout + stderr,
    write(data) {
      // `{ shell: true }` gives the child a writable stdin pipe. Guard against
      // a closed/destroyed/ended stream so a write to a dead process is a no-op
      // (false) rather than a throw. We return false ONLY when stdin is
      // unavailable — never forwarding Node's backpressure `false` (which would
      // conflate a full buffer with a gone stdin).
      if (!child.stdin || child.stdin.destroyed || child.stdin.writableEnded)
        return false;
      child.stdin.write(data);
      return true;
    },
    onChunk(cb) {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    exited,
    writeFailed,
  };
}

// Quote a single command-line argument so the target shell treats it as one
// token (so the `args` field keeps working when we append it to the command
// string for the shell). `style` selects the quoting dialect: `cmd` doubles
// embedded double quotes; `powershell` single-quotes with `''` doubling
// (PS interpolates `$` and backticks inside DOUBLE quotes, so the cmd
// dialect would corrupt args there); `posix` single-quotes (bash/sh —
// including Git Bash on Windows). Defaults to the platform shell for
// callers that don't thread a resolved shell.
function quoteShellArg(
  arg: string,
  style?: "cmd" | "powershell" | "posix"
): string {
  const resolvedStyle =
    style ?? (process.platform === "win32" ? "cmd" : "posix");
  if (resolvedStyle === "cmd") {
    // cmd.exe: escape embedded quotes by doubling them, then wrap.
    return `"${arg.replace(/"/g, '""')}"`;
  }
  if (resolvedStyle === "powershell") {
    // PowerShell: single quotes are literal; escape embedded ones by doubling.
    return `'${arg.replace(/'/g, "''")}'`;
  }
  // POSIX sh: single-quote and escape any embedded single quote.
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

// True when a resolved shell executable is cmd.exe (vs bash/powershell), which
// decides both the PTY `-c` vs `/d /s /c` invocation and the arg-quoting
// dialect. Mirrors Node's own cmd detection for `shell: <string>`.
function isCmdShellExecutable(shellExecutable: string): boolean {
  return /(^|[\\/])cmd(\.exe)?$/i.test(shellExecutable);
}

// PTY-backed sibling of spawnBackgroundCommand: starts a process under a real
// pseudo-terminal (node-pty) so full-screen/interactive TUIs that check
// `process.stdout.isTTY` render and accept keystrokes (Phase 2). It is a
// drop-in `BackgroundProcess` — same buffer/subscriber model — except a PTY
// exposes ONE merged stream, so all output lands in the `stdout` buffer
// (`getStderr()` returns "", `getCombined()` returns stdout). That keeps
// `waitForStdio`/`waitForReady` (`getStdout()||getStderr()`) working unchanged.
//
// The PTY backend is `@homebridge/node-pty-prebuilt-multiarch` — an API-identical
// parallel fork of node-pty that ships prebuilt binaries for macOS (incl. arm64),
// Windows, and Linux across Node ABIs. Upstream node-pty has no Windows prebuilds
// (source build fails on bare runners) and its macOS prebuild ships the
// `spawn-helper` without the execute bit (`posix_spawnp failed`); the fork avoids
// both, so the PTY path actually runs on CI rather than degrading to SKIP.
//
// It is a registered heavy dep (HEAVY_NPM_DEPS + `ddRuntimeDependencies`), loaded
// the same way as webdriverio/appium: `loadHeavyDep` resolves a copy that the
// postinstall / `install all` step (or a prior run's JIT install) placed in the
// runtime cache, and `autoInstall` lets it install on demand otherwise. It is NOT
// in `optionalDependencies`, so the lockfile stays untouched. When it can't be
// resolved or installed (no prebuilt binary for the platform), this REJECTS and
// the caller (runShell) maps that to a SKIPPED step (graceful degradation).
//
// We spawn through the platform shell (`cmd.exe /d /s /c` / `/bin/sh -c`) for
// parity with spawnBackgroundCommand's `{ shell: true }`, appending the (quoted)
// `args` to the command string so the `args` field still works.
const PTY_PACKAGE = "@homebridge/node-pty-prebuilt-multiarch";
async function spawnPtyBackgroundCommand(
  cmd: string,
  args: string[] = [],
  options: any = {}
): Promise<BackgroundProcess> {
  // Rethrow on failure tagged so runShell SKIPs for an unavailable node-pty while
  // still FAILing on any other PTY startup error.
  let pty: any;
  try {
    pty = await loadHeavyDep<any>(PTY_PACKAGE, {
      ctx: { cacheDir: options.cacheDir },
    });
  } catch {
    // Tag ONLY the missing-dependency case so runShell can SKIP for it while
    // still FAILing on any other PTY startup error.
    const err: any = new Error(
      `The PTY backend (node-pty / ${PTY_PACKAGE}) is not installed. Install it (\`npm install ${PTY_PACKAGE}\`) to use \`background.tty\`.`
    );
    err.code = "NODE_PTY_UNAVAILABLE";
    throw err;
  }

  // #501 guard, part 1 — stale-module self-heal. loadHeavyDep succeeding is
  // NOT proof the backend is usable: a mid-run JIT install of another heavy
  // dep used to prune node-pty's files from the runtime cache while the
  // module stayed importable from the stale resolution + ESM caches, and a
  // spawn without its on-disk support files freezes the process inside a
  // native wait. Verify the resolved path physically exists, force-reinstall
  // when it doesn't (same paths → the loaded module's support files return),
  // and SKIP (NODE_PTY_UNAVAILABLE) if the files can't be restored.
  const ptyModulePath = await ensurePtyBackendOnDisk({
    resolvePath: () =>
      resolveHeavyDepPath(PTY_PACKAGE, { cacheDir: options.cacheDir }),
    reinstall: () =>
      ensureRuntimeInstalled([PTY_PACKAGE], {
        ctx: { cacheDir: options.cacheDir },
        force: true,
      }),
  });

  // #501 guard, part 2 — Windows-only ConPTY watchdog, defense-in-depth for
  // wedges the disk check can't see (upstream node-pty hangs at the native
  // connect: microsoft/node-pty #640/#532/#512; environment-specific console
  // states). The probe runs in a worker thread because the freeze is a
  // synchronous native block — a same-thread timeout can never fire — and a
  // worker shares this process's state where a child process wouldn't. Only a
  // genuine wedge degrades to SKIP; a healthy/inconclusive probe falls through
  // to the direct spawn below, so the happy path can never regress.
  await assertConptyAllocatable({ ptyModulePath });

  const isWin = process.platform === "win32";
  // Match Node's `{ shell: ... }` invocation exactly so a `tty` process behaves
  // identically to the pipe path. `options.shell` carries the resolved shell
  // executable from runShell's `shell` field; absent, fall back to the
  // platform default: cmd.exe with `/d /s /c` on Windows (disable AutoRun,
  // treat the whole string as one quoted command), `/bin/sh -c` on POSIX (NOT
  // $SHELL, which may be a non-POSIX shell).
  const shell =
    options.shell || (isWin ? process.env.ComSpec || "cmd.exe" : "/bin/sh");
  const isCmdShell = isCmdShellExecutable(shell);
  // Quote args in the dialect of the shell that will parse the command string:
  // double-quote doubling for cmd.exe, literal single quotes for powershell
  // (double quotes would interpolate `$`/backticks), POSIX single quotes for
  // bash/sh (including Git Bash on Windows).
  const quoteStyle: "cmd" | "powershell" | "posix" = isCmdShell
    ? "cmd"
    : /powershell(\.exe)?$/i.test(shell)
    ? "powershell"
    : "posix";
  const argstr = args.length
    ? " " + args.map((arg) => quoteShellArg(arg, quoteStyle)).join(" ")
    : "";
  const fullCommand = cmd + argstr;
  // cmd.exe gets a pre-escaped command line (node-pty takes a string on
  // Windows), built the way Node builds it for `{ shell }`: `/d /s /c "<cmd>"`.
  // As an argv array, node-pty would re-escape the quoted args as `\"`, which
  // cmd doesn't understand, so the program got a mangled argv.
  const shellArgs = isCmdShell
    ? `/d /s /c "${fullCommand}"`
    : ["-c", fullCommand];

  // A spawn that throws partway through WindowsPtyAgent's constructor leaves
  // an orphaned agent whose deferred cleanup would crash the run; guard it.
  // Same absolute path as node-pty's own require, so the same module instance.
  // The guard also keeps a failed attempt from ever starting the command,
  // which is what makes a retry safe (ADR 01263).
  let canRetrySpawn = false;
  if (isWin) {
    try {
      const agentProto = createRequire(ptyModulePath)("./windowsPtyAgent.js")
        .WindowsPtyAgent?.prototype;
      guardOrphanedPtyAgentCleanup(agentProto);
      canRetrySpawn = !!agentProto;
    } catch {
      // Different package layout: nothing to guard.
    }
  }

  const spawnOptions = {
    name: "xterm-color",
    // The effective step's `tty` size. A caller that passes none gets 120x30.
    cols: options.cols ?? 120,
    rows: options.rows ?? 30,
    cwd: options.cwd || process.cwd(),
    env: mergeSpawnEnv(shellSpawnEnv(options.shell), options.env) ?? process.env,
  };
  let ptyProcess: any;
  try {
    try {
      ptyProcess = pty.spawn(shell, shellArgs, spawnOptions);
    } catch (error) {
      // Some failures are transient (Windows `Unsupported fd type: UNKNOWN`
      // on the ConPTY input pipe), so try once more before skipping
      // (ADR 01263). Not on POSIX: node-pty may have forked the command
      // before throwing, and a retry would run it twice.
      if (!canRetrySpawn) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
      ptyProcess = pty.spawn(shell, shellArgs, spawnOptions);
    }
  } catch (error: any) {
    // node-pty loaded but couldn't create a PTY here (e.g. a prebuilt
    // spawn-helper that doesn't work on this OS/arch — `posix_spawnp failed` on
    // some macOS arm64 runners). Treat "PTY can't be created on this platform"
    // the same as "node-pty unavailable" so runShell SKIPs (graceful) rather
    // than FAILing. A bad command/cwd still surfaces as a readiness failure.
    const err: any = new Error(
      `PTY could not be created on this platform: ${error?.message ?? error}`
    );
    err.code = "NODE_PTY_UNAVAILABLE";
    throw err;
  }

  // PTY = one merged stream → feed everything into the stdout buffer.
  let stdout = "";
  const subscribers = new Set<
    (chunk: string, stream: "stdout" | "stderr") => void
  >();
  function append(text: string) {
    stdout = keepTail(stdout + text, BACKGROUND_BUFFER_LIMIT);
    for (const cb of subscribers) cb(text, "stdout");
  }
  ptyProcess.onData((d: string) => append(d));

  let alive = true;
  const exited = new Promise<number | null>((resolve) => {
    ptyProcess.onExit(({ exitCode }: { exitCode: number }) => {
      alive = false;
      resolve(exitCode);
    });
  });

  return {
    pid: ptyProcess.pid,
    isPty: true,
    getStdout: () => stdout,
    getStderr: () => "",
    getCombined: () => stdout,
    write(data) {
      // Guard against a write to an already-exited PTY so it is a no-op (false)
      // rather than a throw.
      if (!alive) return false;
      try {
        ptyProcess.write(data);
        return true;
      } catch {
        return false;
      }
    },
    onChunk(cb) {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    exited,
    kill(): Promise<void> {
      try {
        ptyProcess.kill();
      } catch {
        // best-effort — the PTY may already have exited
      }
      // Resolve only once the PTY has actually exited, so `await bg.kill()` at
      // teardown sites waits for the process to be gone (parity with the pipe
      // path's awaited tree-kill).
      return exited.then(
        () => {},
        () => {}
      );
    },
  };
}

// Attempt a single TCP connection. Resolves true on connect, false on any error
// or per-attempt timeout. Never rejects.
function tryConnect(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const finish = (result: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(2000, () => finish(false));
  });
}

// How long to wait between poll attempts for the port / HTTP conditions.
const READY_POLL_INTERVAL_MS = 500;

// Poll a TCP port (on localhost) until it accepts a connection or the deadline
// passes.
async function waitForPort(
  port: number,
  { deadline }: { deadline: number }
): Promise<void> {
  const host = "127.0.0.1";
  while (true) {
    if (await tryConnect(host, port)) return;
    // Only give up once the clock has actually run out, and bound the wait to
    // the time remaining so a final probe still happens near the deadline. A
    // fixed `Date.now() + pollIntervalMs >= deadline` check would throw with
    // time still on the clock on a slow host, skipping a winnable attempt.
    if (Date.now() >= deadline) {
      throw new Error(`Port ${port} did not open in time.`);
    }
    await backgroundSleep(Math.min(READY_POLL_INTERVAL_MS, deadline - Date.now()));
  }
}

// Poll an HTTP endpoint until a GET returns a 2xx status or the deadline passes.
// Connection errors are swallowed and retried.
async function waitForHttp(
  url: string,
  { deadline }: { deadline: number }
): Promise<void> {
  while (true) {
    try {
      // Cap the per-request timeout to the time left so a single hung request
      // can't block past the overall readiness deadline (e.g. timeout: 600).
      const remaining = deadline - Date.now();
      const resp = await (await loadAxios()).get(url, {
        validateStatus: () => true,
        timeout: Math.max(1, Math.min(5000, remaining)),
      });
      if (resp.status >= 200 && resp.status < 300) return;
    } catch {
      // Server not up yet (or transient) — retry until the deadline.
    }
    if (Date.now() >= deadline) {
      throw new Error(`HTTP GET ${url} did not return a 2xx status in time.`);
    }
    await backgroundSleep(Math.min(READY_POLL_INTERVAL_MS, deadline - Date.now()));
  }
}

// Resolve when the process output matches `expected`, or reject when the
// deadline passes. Mirrors runShell's `stdio` matching exactly: a substring
// match, or a regular expression when `expected` is wrapped in forward slashes
// (`/.../`), tested against stdout OR stderr (each stream separately, not a
// concatenation — so a match can't span the stdout/stderr boundary).
// Already-buffered output is checked first so a match emitted before
// subscription isn't missed.
function waitForStdio(
  bg: BackgroundProcess,
  expected: string,
  { deadline }: { deadline: number }
): Promise<void> {
  let regex: RegExp | null = null;
  if (expected.startsWith("/") && expected.endsWith("/")) {
    try {
      regex = new RegExp(expected.slice(1, -1));
    } catch (error: any) {
      // Surface a Doc Detective-shaped error instead of the engine's raw
      // SyntaxError; runShell's stdio matching wraps regex compilation similarly.
      return Promise.reject(
        new Error(
          `waitUntil.stdio: invalid regular expression ${expected}: ${error.message}`
        )
      );
    }
  }
  const matchesText = (text: string) =>
    regex ? regex.test(text) : text.includes(expected);
  // stdout OR stderr, checked separately (like runShell's stdio).
  const matched = () => matchesText(bg.getStdout()) || matchesText(bg.getStderr());

  return new Promise((resolve, reject) => {
    if (matched()) return resolve();
    let unsubscribe = () => {};
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error(`Expected output (${expected}) not seen in time.`));
    }, Math.max(0, deadline - Date.now()));
    unsubscribe = bg.onChunk(() => {
      if (matched()) {
        clearTimeout(timer);
        unsubscribe();
        resolve();
      }
    });
  });
}

// Resolve when the process output matches `expected` (substring, or /regex/ via
// matchesExpectedOutput), or resolve `false` when the deadline passes. Snapshots
// the already-buffered output first so a match emitted before subscription isn't
// missed (race guard). Non-throwing: the assertion engine — not an exception —
// decides PASS/FAIL, unlike waitForStdio which rejects on timeout.
// Matches against the COMBINED stdout+stderr (getCombined), distinct from
// waitForReady's stdout-OR-stderr `waitForStdio`.
function waitForOutputMatch(
  bg: BackgroundProcess,
  expected: string,
  { deadline }: { deadline: number }
): Promise<boolean> {
  return new Promise((resolve) => {
    if (matchesExpectedOutput(bg.getCombined(), expected)) return resolve(true);
    let off = () => {};
    const t = setTimeout(() => {
      off();
      resolve(false);
    }, Math.max(0, deadline - Date.now()));
    off = bg.onChunk(() => {
      if (matchesExpectedOutput(bg.getCombined(), expected)) {
        clearTimeout(t);
        off();
        resolve(true);
      }
    });
  });
}

// Block until every condition in `waitUntil` is met, fail fast if the process
// exits first, or reject when `timeoutMs` elapses. Conditions are AND-combined
// (like goTo's `waitUntil`): all the ones present must pass. An absent or empty
// `waitUntil` means the process is ready as soon as it is spawned.
async function waitForReady(
  bg: BackgroundProcess,
  waitUntil: any,
  { timeoutMs }: { timeoutMs: number }
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  const probes: Promise<void>[] = [];
  if (waitUntil && typeof waitUntil.port === "number") {
    probes.push(waitForPort(waitUntil.port, { deadline }));
  }
  if (waitUntil && typeof waitUntil.httpGet === "string") {
    probes.push(waitForHttp(waitUntil.httpGet, { deadline }));
  }
  if (waitUntil && typeof waitUntil.stdio === "string") {
    probes.push(waitForStdio(bg, waitUntil.stdio, { deadline }));
  }
  if (waitUntil && typeof waitUntil.delayMs === "number") {
    probes.push(backgroundSleep(Math.min(waitUntil.delayMs, timeoutMs)));
  }

  // All conditions must pass; an empty set resolves immediately.
  const ready = Promise.all(probes).then(() => undefined);

  // Fail fast if the process dies before becoming ready.
  const earlyExit = bg.exited.then((code) => {
    // `exited` resolves null when the process never started (spawn error), so
    // report a spawn failure rather than a meaningless "exit code null".
    throw new Error(
      code === null
        ? `Process failed to start (spawn error).`
        : `Process exited before becoming ready (exit code ${code}).`
    );
  });

  // The race loser settles later (a probe keeps polling to its own deadline;
  // earlyExit rejects when the process is eventually killed at teardown).
  // Attach no-op catches so a late rejection is always considered handled and
  // never surfaces as an unhandledRejection during normal closeSurface teardown.
  ready.catch(() => {});
  earlyExit.catch(() => {});
  for (const p of probes) p.catch(() => {});

  await Promise.race([ready, earlyExit]);
}

// Two families of transient, retryable session-creation failures, both worse
// under concurrency:
//   1. POST /session races a just-spawned-or-still-dying Appium (Windows):
//      /status returns 200 from the outgoing process while /session no longer
//      accepts, or Appium's proxy to chromedriver drops the socket ->
//      ECONNREFUSED / ECONNRESET / "socket hang up" / "could not proxy command".
//   2. Several browsers launching at once briefly starve resources and a
//      driver child dies during startup. For Chrome this reads as ChromeDriver
//      "crashed during startup" / "cannot connect to" / "DevToolsActivePort" /
//      "session not created"; for Firefox the just-created geckodriver child
//      crashes right after POST /session, so the next command reports it
//      "cannot be proxied to Gecko Driver server because its process is not
//      running (probably crashed)" (ADR 01042). Both are the same transient
//      concurrent-startup contention: a staggered retry lets it clear and
//      recovers on the next attempt in practice.
const TRANSIENT_SESSION_ERROR =
  /ECONNREFUSED|ECONNRESET|socket hang up|could not proxy command|crashed during startup|cannot connect to|DevToolsActivePort|session not created|cannot be proxied to Gecko Driver server|invalid session id|no such session|session deleted because of page crash|chrome not reachable/i;

// The wdio client aborts POST /session with "aborted due to timeout" when the
// request exceeds connectionRetryTimeout. For native sessions that declared a
// slow-startup ceiling (XCUITest's wdaLaunchTimeout / Mac2's
// serverStartupTimeout raise it past the 2-minute default), the server-side
// WebDriverAgent xcodebuild keeps running after the client gives up, so a
// fresh POST typically binds quickly — retry it. Default-ceiling (browser /
// Windows / Android) sessions keep today's fail-fast behavior: there a
// 2-minute session POST means something is genuinely wrong.
const SESSION_TIMEOUT_ABORT = /aborted due to timeout/i;

function isRetryableSessionError(
  message: string | undefined,
  startupCeiling: number | undefined = 0
): boolean {
  if (typeof message !== "string" || !message) return false;
  if (TRANSIENT_SESSION_ERROR.test(message)) return true;
  return startupCeiling > 120000 && SESSION_TIMEOUT_ABORT.test(message);
}

// A failure the host or network caused rather than the docs or the product:
// DNS, refused or dropped connections, a dead session, or a page that never
// loaded (ADR 01194).
// ponytail: a description-text heuristic, so a message that names none of
// these lands in `assertion`. Move to error codes carried on the step result if
// it misclassifies.
const ENVIRONMENT_FAILURE =
  /ENOTFOUND|EAI_AGAIN|getaddrinfo|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|net::ERR_|no such window|blank document|, which `[^`]+` code needs\.|code\. It needs .+ or later|^Couldn't download |checksum doesn't match the expected one|` with mise: |Xcode command line tools/i;

// The structured failure fields on a FAIL step report (ADR 01194): `resultCode`
// says what kind of failure it was, and near matches become `resultHint`.
// Any other result gets neither.
function classifyStepFailure(step: any): { resultCode?: "environment" | "drift" | "assertion"; resultHint?: string } {
  if (step?.result !== "FAIL") return {};
  const near = step.outputs?.nearMatches;
  if (Array.isArray(near) && near.length > 0) {
    const names = near.map((m: any) => `\`${m.text || m.ariaLabel || m.id || m.testId || m.tag}\``);
    return {
      resultCode: "drift",
      resultHint: `${names.length > 1 ? "Closest matches" : "Closest match"}: ${names.join(", ")}.`,
    };
  }
  const text = String(step.resultDescription ?? "");
  if (TRANSIENT_SESSION_ERROR.test(text) || ENVIRONMENT_FAILURE.test(text)) {
    return { resultCode: "environment" };
  }
  return { resultCode: "assertion" };
}

// Active liveness probe for the `retries` context-retry policy. A dead session
// surfaces a step FAIL that is indistinguishable at the result level from a
// legitimate assertion FAIL (handlers catch driver errors and return FAIL), so
// after a FAIL we probe the session directly: a session-scoped, driver-agnostic
// command (`getPageSource` — valid for browser, webview, and native/app
// sessions; NOT `status`, which queries the Appium *server* and would pass for a
// dead session behind a live server). Returns false ONLY when the session is
// provably gone (probe throws a classified session-death error), so a
// live-session failure is never mistaken for a dead one and a real bug is never
// retried away. Any non-session probe error, or a missing driver's probe, is
// treated conservatively: a null driver is dead; a non-session throw is alive.
// The probe is bounded by `probeTimeoutMs`: a cleanly-dead session rejects fast
// (ECONNREFUSED / invalid session id), but a wedged one (socket open, no
// response) could otherwise hang for the underlying transport timeout — minutes,
// on the failure path, while the context holds its concurrency slot. On timeout
// we return `true` (alive), the conservative outcome: never retry a real failure
// just because the probe was slow, and cap the added latency to `probeTimeoutMs`.
async function isSessionAlive(
  driver: any,
  probeTimeoutMs: number = 15000
): Promise<boolean> {
  if (!driver || typeof driver.getPageSource !== "function") return false;
  let timer: any;
  try {
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, probeTimeoutMs);
    });
    const probe = Promise.resolve(driver.getPageSource());
    // If the timeout wins the race, the probe stays pending; swallow its
    // eventual rejection so a wedged session doesn't surface an unhandled
    // rejection later. The race itself still sees a fast rejection (caught below).
    probe.catch(() => {});
    // Race the probe against the timeout. Reaching here without a throw means
    // either the probe resolved (unambiguously alive) or it timed out (slow but
    // not provably dead) — both count as alive. Only a thrown, classified
    // session-death error (caught below) marks the session dead.
    await Promise.race([probe, timeout]);
    return true;
  } catch (err: any) {
    const message = String(err?.message ?? err ?? "");
    // Classified session-death → dead. Anything else → assume alive (don't
    // retry a live-session failure on an unrelated probe blip).
    return !isRetryableSessionError(message);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Browser error pages a renderer crash or failed navigation lands on. A test is
// never legitimately on one, so they unambiguously signal a broken page.
const BROWSER_ERROR_PAGE = /^(chrome-error:|about:neterror|about:certerror)/i;

// Companion to isSessionAlive for the "alive but broken page" retry case: the
// session responds (getPageSource succeeds), but the browser sits on a crash /
// error page instead of the page under test (a renderer crash navigates to
// `chrome-error://chromewebdata/`; Firefox to `about:neterror`/`about:certerror`).
// True ONLY for an unambiguous browser error page — NOT `about:blank`, which a
// test may legitimately be on, so a genuine "element not on a correctly-loaded
// page" failure still FAILs and is never retried. App/mobile sessions have no URL
// and a thrown `getUrl` (dead session, already caught by isSessionAlive) both
// yield false.
async function isPageBroken(driver: any): Promise<boolean> {
  if (!driver || typeof driver.getUrl !== "function") return false;
  try {
    const url = String((await driver.getUrl()) ?? "");
    return BROWSER_ERROR_PAGE.test(url);
  } catch {
    return false;
  }
}

// Chromium parks a brand-new session on the EMPTY data URL (`data:,`) until its
// first navigation, so a context still sitting there when it FAILs never got
// started — its `goTo` silently didn't take effect, or the driver ended up
// attached to a window that never navigated. Matched exactly: `data:,` (and the
// bare `data:`), never a data URL carrying content, which is a deliberate
// navigation target.
//
// Deliberately NOT `about:blank`. Chromium's initial page is `data:,`, while
// `about:blank` is somewhere a test can legitimately navigate — the same
// distinction BROWSER_ERROR_PAGE already makes — so keeping it out preserves the
// guarantee that a genuine "element not on a correctly-loaded page" failure
// still FAILs. Firefox's initial page IS `about:blank`, so this heuristic is
// Chromium-only by construction; see adrs/01084-retry-unnavigated-context.md.
const INITIAL_BLANK_DOCUMENT = /^data:,?$/i;

// Companion to isSessionAlive / isPageBroken for the "alive but never navigated"
// retry case (ADR 01084). The session responds and the page isn't a crash page,
// but the browser is still on its initial blank document, which no correctly
// loaded page under test ever is. App/mobile sessions have no URL, and a thrown
// `getUrl` (dead session, already caught by isSessionAlive) both yield false.
async function isPageUnnavigated(
  driver: any,
  { aboutBlankIsInitial = false }: { aboutBlankIsInitial?: boolean } = {}
): Promise<boolean> {
  if (!driver || typeof driver.getUrl !== "function") return false;
  try {
    const url = await driver.getUrl();
    return (
      isInitialBlankDocument(url) ||
      (aboutBlankIsInitial && String(url ?? "").trim().toLowerCase() === "about:blank")
    );
  } catch {
    return false;
  }
}

// Pure form of the same test, for a caller that already holds the URL. Lets a
// diagnostic decide and report from ONE observation: probing twice can decide
// on one URL and print another if the page moves in between, which reads as the
// tool contradicting itself. Sharing the predicate keeps the two call sites
// from drifting on what "unnavigated" means.
function isInitialBlankDocument(url: unknown): boolean {
  return INITIAL_BLANK_DOCUMENT.test(String(url ?? "").trim());
}

// Issue a navigation, then re-issue it once if the browser is still parked on
// its initial blank document. Chromium's `url()` can resolve with the session
// never having left `data:,`, so the navigation silently did not take while
// every later check passes trivially against the blank page (ADR 01084, ADR
// 01088). Returns whether the retry fired, which is what gates
// probeStuckOnBlankDocument below: a first attempt that landed on a real page
// proves nothing by being re-read, so the healthy path pays no extra round trip.
async function issueNavigation(driver: any, url: string): Promise<boolean> {
  await driver.url(url);
  if (!(await isPageUnnavigated(driver))) return false;
  await driver.url(url);
  return true;
}

// The companion verdict. Reads the URL ONCE and returns it when the browser is
// still on the initial blank document, else null, so a caller decides and
// reports from a single observation. Probing twice can decide on one URL and
// print another if the page moves in between, which reads as the tool
// contradicting itself. An unreadable URL is not evidence of anything, so it
// reads as not stuck, matching isPageUnnavigated's own swallow.
async function probeStuckOnBlankDocument(
  driver: any,
  retried: boolean
): Promise<string | null> {
  if (!retried) return null;
  let observedUrl: string;
  try {
    observedUrl = String((await driver.getUrl()) ?? "").trim();
  } catch {
    return null;
  }
  return isInitialBlankDocument(observedUrl) ? observedUrl : null;
}

// Wrap a WebdriverIO session's `url` command with the guard above, so a caller
// holding a raw runner gets the same protection a `goTo` step has. getRunner
// hands out such a runner and its documented usage is `await runner.url(...)`,
// which bypassed the guard entirely: a session parked on `data:,` returned an
// empty title and the failure surfaced with nothing pointing at the navigation.
// See adrs/01102-getrunner-verifies-it-left-the-blank-document.md.
//
// Uses WebdriverIO's own `overwriteCommand` rather than assigning to `url`,
// because the browser object is a proxy. A runner without it (a stub in a unit
// test) is left alone rather than failing.
function guardBlankDocumentNavigation(runner: any, config: any): void {
  if (typeof runner?.overwriteCommand !== "function") return;
  runner.overwriteCommand(
    "url",
    async function (this: any, originalUrl: any, url?: string, ...rest: any[]) {
      // Nothing to verify: WebdriverIO owns rejecting a missing or non-string
      // target, and a caller deliberately asking for the blank document itself
      // would otherwise read as stuck forever.
      if (
        typeof url !== "string" ||
        url.length === 0 ||
        isInitialBlankDocument(url)
      ) {
        return originalUrl.call(this, url as any, ...rest);
      }
      // Re-implements issueNavigation's two steps rather than calling it, for
      // two reasons. It would recurse: `this.url` IS this wrapper, and
      // issueNavigation navigates through the driver it is handed. And the
      // warning has to sit BETWEEN the two navigations, so a reader of the log
      // can see the re-issue was a response to the blank page.
      const result = await originalUrl.call(this, url, ...rest);
      if (!(await isPageUnnavigated(this))) return result;
      log(
        config,
        "warning",
        `Browser was still on its initial blank document after navigating to ${redactUrlForOutput(
          url
        )}. Re-issuing the navigation.`
      );
      const retriedResult = await originalUrl.call(this, url, ...rest);
      const stuckOn = await probeStuckOnBlankDocument(this, true);
      if (stuckOn !== null) {
        throw new Error(
          `The browser never left its initial blank document (${redactUrlForOutput(
            stuckOn
          )}): navigation to ${redactUrlForOutput(
            url
          )} didn't take, even after a retry. The session is alive; the page was never loaded.`
        );
      }
      return retriedResult;
    }
  );
}

export type ContextRetryReason =
  | "session-died"
  | "page-broken"
  | "unnavigated"
  | "navigation-timed-out";

// The retry DECISION for a FAILed context, composed from the three probes above.
// Returns the reason to retry on a fresh session, or null to let the FAIL stand.
// Split out from runContext so the rules that the individual probes can't
// express are directly testable — which sessions each check applies to, and how
// they rank:
//
//   • Dead session or browser error page — checked on EVERY session the context
//     holds (a dead app session behind a live browser, or vice versa, still
//     breaks the context), first match wins.
//   • Never navigated — checked ONLY on the primary session. A secondary surface
//     opened via `goTo newTab` may be deliberately left on `data:,`, so applying
//     "any session" here would retry contexts whose real assertion failed on the
//     primary page. `probeDrivers[0]` is the first-registered session: the array
//     comes from a Map's values(), whose iteration order is insertion order per
//     the language spec, not an implementation detail.
//
//   • ...and only when the context actually tried to navigate. A context that
//     ran no goTo (process-surface steps only) is legitimately on `data:,`, so
//     its FAIL is real; retrying it re-runs steps that aren't idempotent.
//
// See adrs/01082-retries-mid-session-context-retry.md,
// adrs/01084-retry-unnavigated-context.md and
// adrs/01119-no-unnavigated-retry-without-navigation.md.
// A step report's goTo target, trimmed and lowercased, or null for another
// action or a skipped goTo. Read it before the report is masked: a target
// equal to a secret value would otherwise read as the mask (ADR 01233).
function goToTargetOf(rep: any): string | null {
  if (rep?.goTo === undefined || rep.result === "SKIPPED") return null;
  return String(rep.goTo?.url ?? rep.goTo).trim().toLowerCase();
}

//
//   • `aboutBlankIsInitial`: the caller found no goTo that targeted
//     `about:blank`, so a primary still on it never left its initial document.
//     A Chrome session with a BiDi socket (ADR 01219) starts there, not on
//     `data:,` (ADR 01233).
async function classifyContextRetry(
  probeDrivers: any[],
  {
    navigated = true,
    aboutBlankIsInitial = false,
  }: { navigated?: boolean; aboutBlankIsInitial?: boolean } = {}
): Promise<ContextRetryReason | null> {
  // A goTo whose navigation outlived its `timeout` (ADR 01252). Its probes
  // would queue behind the stuck navigate command, so none run.
  if (probeDrivers.some((d) => d?.state?.navigationTimedOut)) return "navigation-timed-out";
  for (const probeDriver of probeDrivers) {
    if (!(await isSessionAlive(probeDriver))) return "session-died";
    if (await isPageBroken(probeDriver)) return "page-broken";
  }
  if (navigated && (await isPageUnnavigated(probeDrivers[0], { aboutBlankIsInitial })))
    return "unnavigated";
  return null;
}

// Windows NTSTATUS exit codes for a process that died *during initialization*
// under concurrent-spawn contention — the process-surface analogue of the
// driver-start transient session races above (ADR 01042). At
// `concurrentRunners > 1` a startSurface that opens many process/PTY children
// at once can transiently exhaust a Windows loader/console limit so one child
// crashes before it can signal ready:
//   • 0xC0000142 (-1073741502) STATUS_DLL_INIT_FAILED — the loader couldn't
//     initialize a DLL for the child (classic heavy-concurrent-spawn failure).
//   • 0xC000013A (-1073741510) STATUS_CONTROL_C_EXIT — a spurious console-control
//     termination delivered to a just-spawned console/ConPTY child during
//     startup; observed in CI on `p6-tty` at concurrentRunners 2.
// Both clear on a fresh spawn in practice, so a bounded retry recovers.
// Windows-only: these are NTSTATUS values, meaningless on POSIX (where the same
// decimals would be ordinary signal/exit codes), so the guard never fires off
// win32 and `concurrentRunners: 1` behavior is byte-identical.
const TRANSIENT_PROCESS_INIT_EXIT_CODES = new Set([
  -1073741502, // 0xC0000142 STATUS_DLL_INIT_FAILED
  -1073741510, // 0xC000013A STATUS_CONTROL_C_EXIT
]);

function isTransientProcessInitError(
  message: string | undefined,
  platform: string = process.platform
): boolean {
  if (platform !== "win32") return false;
  if (typeof message !== "string" || !message) return false;
  // waitForReady's early-exit rejection is
  // `Process exited before becoming ready (exit code <n>).` — pull the code and
  // match it against the transient NTSTATUS set. Only the early-exit shape is
  // retryable; a readiness *timeout* (a genuinely stuck process) is not.
  const match = message.match(
    /exited before becoming ready \(exit code (-?\d+)\)/
  );
  if (!match) return false;
  return TRANSIENT_PROCESS_INIT_EXIT_CODES.has(Number(match[1]));
}

// Glob inputs and `ignore` (ADR 01278). Patterns use `/`; `\` is a separator,
// never an escape, so Windows paths work as patterns.
const GLOB_CHARS = /[*?[{]/;
function toGlob(p: string): string {
  return p.split("\\").join("/");
}

function isGlobPattern(source: string): boolean {
  return GLOB_CHARS.test(source);
}

// The folder a pattern searches from: everything before the segment holding
// the first glob character.
function globBase(pattern: string): string {
  const segments = toGlob(pattern).split("/");
  const first = segments.findIndex((segment) => GLOB_CHARS.test(segment));
  return path.resolve(segments.slice(0, first === -1 ? segments.length : first).join("/") || ".");
}

// The first `ignore` pattern that matches `file`, if any. A folder also matches
// a pattern that names its contents, `folder/**`, so a walk can skip it whole.
function ignoredBy(file: string, patterns: unknown, isDir = false): string | undefined {
  if (!Array.isArray(patterns)) return undefined;
  const target = toGlob(file);
  return patterns.find((pattern: string) => {
    const glob = toGlob(path.isAbsolute(pattern) ? pattern : path.resolve(pattern));
    if (path.matchesGlob(target, glob)) return true;
    return isDir && glob.endsWith("/**") && path.matchesGlob(target, glob.slice(0, -3));
  });
}

// `node_modules` and Doc Detective's own `.doc-detective` folders are never
// searched. Only segments below `root` count, so a project that lives inside
// a `node_modules` folder can still be tested.
function isBuiltInExcluded(root: string, file: string): boolean {
  return path
    .relative(root, file)
    .split(/[\\/]/)
    .some((segment) => segment === "node_modules" || segment === ".doc-detective");
}

function compileFilter(patterns?: string[] | unknown): RegExp[] {
  if (!Array.isArray(patterns) || patterns.length === 0) return [];
  // Trim each pattern before compiling so config / env / CLI inputs all
  // produce the same regex (the CLI splits on `,` and trims; config files
  // and DOC_DETECTIVE_CONFIG do not). Whitespace-only entries are dropped —
  // a bare "   " would otherwise compile to /   /i and match anything that
  // happens to contain whitespace, which is never the user's intent.
  return patterns
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => new RegExp(s, "i"));
}

function matchesFilter(id: string | undefined, filters: RegExp[]): boolean {
  if (!Array.isArray(filters) || filters.length === 0) return true;
  if (typeof id !== "string") return false;
  return filters.some((re) => re.test(id));
}

// Apply config.specFilter / config.testFilter to a specs[] array. Returns a
// new array with non-matching specs removed and each matching spec's tests
// narrowed to those that pass the test filter. Specs with zero remaining
// tests are dropped. Input is not mutated. If neither filter is configured,
// the input is returned as-is for cheap pass-through.
function selectSpecsForRun(specs: any[], config: any): any[] {
  const specFilters = compileFilter(config?.specFilter);
  const testFilters = compileFilter(config?.testFilter);
  if (specFilters.length === 0 && testFilters.length === 0) return specs;
  const out: any[] = [];
  for (const spec of specs || []) {
    if (!matchesFilter(spec?.specId, specFilters)) continue;
    const filteredTests = (spec?.tests || []).filter((t: any) =>
      matchesFilter(t?.testId, testFilters)
    );
    if (filteredTests.length === 0) continue;
    out.push({ ...spec, tests: filteredTests });
  }
  return out;
}

// A spec's run phase. A plan resolved before ADR 01169 still says "beforeAny",
// which is "beforeAll". Matching is exact, since the runtime only writes these
// names: any other value (a prototype key such as "__proto__", a differently
// cased "BEFOREANY") runs as "main".
const PHASES = ["beforeAll", "main", "afterAll"];
function phaseOf(spec: any): string {
  const phase = spec?._phase === "beforeAny" ? "beforeAll" : spec?._phase;
  return PHASES.includes(phase) ? phase : "main";
}

// Parse `shard` ("<index>/<total>", ADR 01275). The schema checks the shape of
// a config value; index ≤ total can only be checked here.
function parseShard(value: unknown): { index: number; total: number } {
  const match = typeof value === "string" ? /^([1-9]\d*)\/([1-9]\d*)$/.exec(value) : null;
  if (!match) {
    throw new Error(
      `Couldn't start the run: \`shard\` must be \`<index>/<total>\`, like \`2/4\`, not \`${String(value)}\`.`
    );
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  // Past this, distinct values round to the same number.
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(total)) {
    throw new Error(
      `Couldn't start the run: \`shard\` must use whole numbers up to ${Number.MAX_SAFE_INTEGER}, not \`${value}\`.`
    );
  }
  if (index > total) {
    throw new Error(
      `Couldn't start the run: \`shard\` index ${index} is above its total, ${total}. Set \`shard\` to a value from \`1/${total}\` to \`${total}/${total}\`.`
    );
  }
  return { index, total };
}

// This shard's slice (ADR 01275). Main-phase specs are sorted by specId, then
// the spec file's absolute path, then input position, and dealt out round-robin: spec i
// goes to shard (i mod total) + 1. Setup and teardown specs run on every
// shard. The result keeps input order. `mainCount` counts this shard's main specs;
// `runSpecs` counts the whole run's. `remoteFiles` is detection's map from a
// downloaded spec's per-run copy to its download. The copy's folder is random,
// so a remote spec sorts by its download's name, which every machine shares.
function selectShard(
  specs: any[],
  shard: { index: number; total: number },
  remoteFiles?: Map<string, string>
) {
  const main = specs
    .map((spec, position) => ({ spec, position }))
    .filter(({ spec }) => phaseOf(spec) === "main");
  // The spec's own file, stamped at detection. `contentPath` can name a page
  // the spec documents, so it's only the fallback, for specs built in code.
  const source = (spec: any) => {
    const file = typeof spec?._specFile === "string" ? spec._specFile : spec?.contentPath;
    if (typeof file !== "string") return "";
    const local = path.resolve(file);
    const download = remoteFiles?.get(local);
    return download ? path.basename(download) : local;
  };
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  main.sort(
    (a, b) =>
      compare(String(a.spec?.specId ?? ""), String(b.spec?.specId ?? "")) ||
      compare(source(a.spec), source(b.spec)) ||
      a.position - b.position
  );
  const dealt = main.filter((_, i) => i % shard.total === shard.index - 1);
  const mine = new Set(dealt.map(({ spec }) => spec));
  // A spec's key is the same on every machine: its source relative to the
  // working directory, or its download's name, then `#` and its specId.
  // A specId can hold `#`, so a key isn't split back apart: it's only compared whole.
  const key = (spec: any) => {
    const local = source(spec);
    const rel = path.isAbsolute(local) ? path.relative(process.cwd(), local).split(path.sep).join("/") : local;
    return `${rel}#${spec?.specId ?? ""}`;
  };
  return {
    specs: specs.filter((spec) => phaseOf(spec) !== "main" || mine.has(spec)),
    mainCount: mine.size,
    runSpecs: main.length,
    specKeys: dealt.map(({ spec }) => key(spec)),
    specDigests: dealt.map(({ spec }) => digest(spec)),
    runKey: shardRunKey(
      main.map(({ spec }) => key(spec)),
      main.map(({ spec }) => digest(spec))
    ),
  };
}

// A sharded run's `shard` object in its results (ADR 01275).
export type ShardInfo = {
  index: number;
  total: number;
  specs: number;
  runSpecs: number;
  specKeys: string[];
  specDigests: string[];
  runKey: string;
  // The run's config identity (ADR 01276).
  configKey: string;
};

// shardSpecs' result: this shard's specs, its `shard` object when sharded, and
// whether the slice is empty while the run isn't.
export type ShardResult = { specs: any[]; shard?: ShardInfo; empty?: boolean };

// A spec's content digest, stamped at detection from its file's bytes. A spec
// with no file has none.
const digest = (spec: any): string => (typeof spec?._specDigest === "string" ? spec._specDigest : "");

// A sharded run's identity (ADR 01275): the hex SHA-256 of the JSON array of
// its main specs' `[key, digest]` pairs, sorted. Every shard of one run
// computes the same value; a changed spec file changes it.
function shardRunKey(keys: string[], digests: string[] = []): string {
  const pairs = keys.map((key, i) => [key, digests[i] ?? ""]);
  const compare = (a: string[], b: string[]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
  return crypto.createHash("sha256").update(JSON.stringify(pairs.sort(compare))).digest("hex");
}

// Config keys that differ by shard or machine without changing what a spec
// does, so `shardConfigKey` leaves them out (ADR 01276).
const SHARD_CONFIG_IGNORED = new Set([
  "shard", "output", "outputDir", "reporters", "compareTo", "failOn", "exitOnFail", "dryRun",
  "logLevel", "debug", "telemetry", "hints", "autoUpdate", "cacheDir", "concurrentRunners",
  "configId", "configPath", "environment",
]);

// The hex SHA-256 of a run's settled config, keys sorted, without the
// per-shard keys. Paths at or under `cwd` are written relative to it, with
// `/`, so checkouts at different paths agree (ADR 01276).
function shardConfigKey(config: any, cwd: string = process.cwd()): string {
  const settle = (value: any): any => {
    if (Array.isArray(value)) return value.map(settle);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, settle(value[key])]));
    }
    if (typeof value === "string" && path.isAbsolute(value)) {
      const relative = path.relative(cwd, value);
      if (!relative.startsWith("..") && !path.isAbsolute(relative)) return relative.split(path.sep).join("/") || ".";
    }
    return value;
  };
  const kept = Object.fromEntries(Object.entries(config ?? {}).filter(([key]) => !SHARD_CONFIG_IGNORED.has(key) && !key.startsWith("_")));
  return crypto.createHash("sha256").update(JSON.stringify(settle(kept))).digest("hex");
}

// A spec file's content digest: the hex SHA-256 of its bytes, with a leading
// BOM dropped and CRLF read as LF, so Windows and Linux checkouts of one file
// agree. A file that can't be read has none.
// An empty digest still leaves the file in its key, so `runKey` differs from a
// readable copy's. With `config`, the failure is logged at debug level.
// `text` is the file's text as the run parsed it, when the caller has it, so
// the digest can't describe a later edit; the file is read only without it.
function specFileDigest(file: string, config?: any, text?: string): string {
  try {
    const raw = typeof text === "string" ? text : fs.readFileSync(file, "utf8");
    const normalized = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
    return crypto.createHash("sha256").update(normalized).digest("hex");
  } catch (error: any) {
    if (config) {
      const causes: Record<string, string> = {
        ENOENT: "it doesn't exist",
        EISDIR: "it's a folder, not a file",
        EACCES: "permission was denied",
        EPERM: "permission was denied",
      };
      const cause = causes[error?.code] ?? "the file system refused to read it";
      log(config, "debug", `Couldn't read \`${path.resolve(file)}\` for its content digest, so its digest is empty: ${cause}.`);
    }
    return "";
  }
}

// The exitOnFail gate. Keys on summary.specs.fail — the roll-up equivalent of
// the fixture gate's per-spec FAIL check (scripts/check-fixture-results.cjs).
// WARNING/SKIPPED and a zero-spec run (e.g. a filter matching nothing) are not
// failures. Defensive: a missing/malformed summary yields false, never a
// spurious build failure.
function shouldFailRun(results: any): boolean {
  const failCount = results?.summary?.specs?.fail;
  return typeof failCount === "number" && failCount > 0;
}

// Every bundled schema, by key. Loaded only here, on the way to an error: the
// file is about 40 MB, so the first error in a process waits for it. Found from
// the package root, not this module's URL: the dist/index.cjs bundle sits one
// level shallower than dist/core/.
let loadedAllSchemas: any;
function allSchemas() {
  return (loadedAllSchemas ??= createRequire(import.meta.url)(
    path.join(packageRoot() ?? ".", "dist", "common", "src", "schemas", "schemas.json")
  ));
}

// Every schema node that can describe the value at `parts`, following
// properties, patternProperties, and items through anyOf, oneOf, allOf, and an
// if's then and else. The bundled schemas are dereferenced, so there's no $ref
// left to follow. `root` is a bundled schema's key, or a schema itself.
function schemasAt(parts: string[], root: string | object): any[] {
  // A pattern that doesn't compile matches nothing: the formatter must never
  // throw and hide the error it's describing.
  const matches = (pattern: string, key: string) => {
    try {
      return new RegExp(pattern, "u").test(key);
    } catch {
      return false;
    }
  };
  // then/else count with the combiners on purpose: suggesting a key a branch
  // allows beats missing it, and nearestCommand's threshold keeps a distant
  // key from being suggested. A key a node doesn't define reads as undefined,
  // and expand returns [] for it.
  const expand = (node: any): any[] =>
    node && typeof node === "object"
      ? [
          node,
          ...[...(node.anyOf ?? []), ...(node.oneOf ?? []), ...(node.allOf ?? []), ...[node.then, node.else].filter(Boolean)].flatMap(expand),
        ]
      : [];
  let nodes = expand(typeof root === "string" ? allSchemas()[root] : root);
  for (const part of parts) {
    nodes = nodes.flatMap((node) =>
      // An index reads `items` as one schema for every position. No bundled
      // schema uses the tuple form (an `items` array, or `prefixItems`).
      /^\d+$/.test(part)
        ? expand(node.items)
        : [
            node.properties?.[part],
            ...Object.entries(node.patternProperties ?? {})
              .filter(([pattern]) => matches(pattern, part))
              .map(([, schema]) => schema),
          ].flatMap(expand)
    );
  }
  return nodes;
}

// The keys valid at a path, for "did you mean". Only `properties` names them:
// a patternProperties pattern isn't a key to suggest.
function knownKeysAt(parts: string[], root: string | object): string[] {
  return [...new Set(schemasAt(parts, root).flatMap((node) => Object.keys(node.properties ?? {})))];
}

const ONE_ACTION_MESSAGE = "a step can only have one action.";

// "a or b", "a, b, or c"; "a and b", "a, b, and c".
const disjunction = new Intl.ListFormat("en", { type: "disjunction" });
const conjunction = new Intl.ListFormat("en", { type: "conjunction" });
export const orList = (items: unknown[]) => disjunction.format(items.map(String));
export const andList = (items: unknown[]) => conjunction.format(items.map(String));

// A value as JSON, cut to 40 characters. The cut counts the encoded text and
// never splits an escape such as `\n` or `é`. A string keeps both quotes; a cut
// object or array ends at `…` without its closing `}` or `]`, by design.
// Only a JS API caller can pass what JSON can't show: a function or an object
// JSON can't encode (a cycle, a nested bigint) is named, and undefined, a
// symbol, or a bigint falls back to String().
function shortJson(value: unknown): string {
  let shown: string | undefined;
  if (typeof value === "function") shown = "a function";
  else {
    try {
      shown = JSON.stringify(value);
    } catch {
      if (typeof value === "object") shown = "an object that can't be shown";
    }
  }
  // Masked before the cut, so no fragment of a secret is left (ADR 01178).
  shown = maskString(shown ?? String(value));
  if (shown.length <= 40) return shown;
  const cut = (text: string, max: number) => {
    let kept = "";
    for (const token of text.match(/\\u[0-9a-fA-F]{4}|\\.|[^\\]/gsu) ?? []) {
      if (kept.length + token.length > max) break;
      kept += token;
    }
    return kept;
  };
  if (typeof value === "string") return `"${cut(shown.slice(1, -1), 37)}…"`;
  return `${cut(shown, 39)}…`;
}

// A required error from one branch of an anyOf or oneOf, or from an allOf in
// such a branch. summarizeSchemaErrors groups these into one choice.
// Unanchored, so it matches the innermost anyOf or oneOf: a nested
// `anyOf/0/oneOf/1/required` groups under that oneOf, and the outer anyOf's
// other branches print their own lines.
const branchRequired = /\/(anyOf|oneOf)\/\d+(\/allOf\/\d+)?\/required$/;

// Turn AJV's structured errors (`validate({ structuredErrors: true })`) into
// something a person can act on: one `<path>: <message>` line per problem, with
// the noise of anyOf/oneOf branches the value didn't take dropped, and the
// nearest real key named when something is unknown. Config and specs read the
// same (ADR 01150). Raw errors stay available at debug level.
// What an action reports when its step doesn't validate (ADR 01195). The
// actions validate without structured errors, so the hot path pays nothing;
// only this failing path validates again to summarize them.
function invalidStepMessage(step: any): string {
  const { errorObjects } = validate({ schemaKey: "step_v3", object: step, structuredErrors: true });
  // A step-level line has no key path in front ("no action, ..."), so it
  // starts a sentence here. A key path ("goTo.timeout: ...") keeps its case.
  const summary = summarizeSchemaErrors(errorObjects, step, "step_v3").replace(/^[a-z]+ /, (word) =>
    word[0].toUpperCase() + word.slice(1)
  );
  return `Couldn't run the step: its definition isn't valid. ${summary}`;
}

function summarizeSchemaErrors(rawErrors: ErrorObject[] = [], object: any, rootSchemaKey = "spec_v3"): string {
  // AJV types `message` as optional. Name the keyword rather than print
  // "undefined", except `not`, which gets AJV's own words: "not." reads as nonsense.
  const errorObjects = rawErrors.map((error) =>
    error.message === undefined
      ? { ...error, message: error.keyword === "not" ? "must NOT be valid" : error.keyword }
      : error
  );
  // A `false` schema forbids a key. Collect those per parent object here, so
  // they print as a choice or a "not allowed", never as AJV's "boolean schema
  // is false". The rest group by path.
  const forbidden = new Map<string, Set<string>>();
  const byPath = new Map<string, any[]>();
  for (const error of errorObjects) {
    if (error.keyword === "false schema") {
      // The root has no parent, so it groups alone under "#", which no
      // instancePath can be, rather than as a choice beside its own keys.
      const parent = error.instancePath ? error.instancePath.replace(/\/[^/]*$/, "") : "#";
      forbidden.set(parent, (forbidden.get(parent) ?? new Set()).add(error.instancePath));
      continue;
    }
    byPath.set(error.instancePath, [...(byPath.get(error.instancePath) ?? []), error]);
  }
  const partsOf = (instancePath: string) =>
    instancePath.split("/").slice(1).map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
  // `tests[0].steps[1]: `, or nothing at the root.
  const prefixOf = (parts: string[]) => {
    const place = parts.reduce((all, part) => (/^\d+$/.test(part) ? `${all}[${part}]` : all ? `${all}.${part}` : part), "");
    return place ? `${place}: ` : "";
  };
  const lines: string[] = [];
  // Two forbidden keys under one object are branches of a choice (each branch
  // forbids the others), so only one of them may be set. The root's group,
  // "#", holds one path, so it always takes the "isn't allowed here" line.
  for (const [parent, paths] of forbidden) {
    if (paths.size > 1) {
      // Only a non-root parent gets here, so every path has a last segment.
      // It can be "", a real empty key, so don't filter falsy keys out.
      const keys = [...paths].map((forbiddenPath) => partsOf(forbiddenPath).at(-1));
      lines.push(`${prefixOf(partsOf(parent))}set only one of ${keys.sort().join(", ")}.`);
    } else lines.push(`${prefixOf(partsOf([...paths][0]))}isn't allowed here.`);
  }
  for (const [instancePath, errors] of byPath) {
    const before = lines.length;
    const parts = partsOf(instancePath);
    const prefix = prefixOf(parts);
    const value = parts.reduce((current: any, part) => current?.[part], object);
    // Ends the sentence: a line that uses it adds no period of its own.
    const got = ` (got ${shortJson(value)}).`;
    const of = (keyword: string) => errors.filter((error) => error.keyword === keyword);
    const required = of("required");
    // The other branches' "required" errors are only noise once two matched.
    if (of("oneOf").some((error) => Array.isArray(error.params.passingSchemas))) {
      lines.push(`${prefix}${ONE_ACTION_MESSAGE}`);
      continue;
    }
    // anyOf, oneOf, and if only summarize the errors around them. AJV reports a
    // failed then or else under keyword "if" (`must match "then" schema`), with
    // the branch in params.failingKeyword, so "if" covers both.
    const rest = errors.filter(
      (error) => !["required", "additionalProperties", "anyOf", "oneOf", "if"].includes(error.keyword)
    );
    let unknownKeys = [...new Set(of("additionalProperties").map((error) => error.params.additionalProperty))];
    const isStep = /steps\/\d+$/.test(instancePath) || (rootSchemaKey === "step_v3" && !instancePath);
    if (isStep && required.length > 0 && rest.length === 0) {
      const actions = required.map((error) => error.params.missingProperty);
      // step_v3 keeps the keys every step shares (description, stepId, ...)
      // under components.schemas.common. If that ever moves, read every key as
      // an action rather than throw while reporting another error.
      const step = allSchemas().step_v3;
      const metadata = new Set(Object.keys(step?.components?.schemas?.common?.properties ?? {}));
      const stepKeys = new Set(Object.keys(step?.properties ?? {}));
      const keys = Object.keys(value ?? {});
      // A real action whose value is wrong has its own, more useful errors.
      if (!unknownKeys.length && keys.some((key) => stepKeys.has(key) && !metadata.has(key))) {
        continue;
      }
      const unknown = unknownKeys.length ? unknownKeys : keys.filter((key) => !metadata.has(key) && !actions.includes(key));
      if (unknown.length === 0) {
        lines.push(`${prefix}no action, such as ${actions.slice(0, 3).join(", ")}.`);
      } else {
        const near = nearestCommand(unknown[0], actions);
        lines.push(`${prefix}unknown action \`${unknown[0]}\`.${near ? ` Did you mean \`${near}\`?` : ""}`);
      }
      continue;
    }
    // A key some branch allows was only rejected by a branch the value didn't take.
    const known = unknownKeys.length ? knownKeysAt(parts, rootSchemaKey) : [];
    unknownKeys = unknownKeys.filter((key) => !known.includes(key));
    const suggested = new Set<string>();
    for (const key of unknownKeys) {
      const near = nearestCommand(key, known);
      if (near) suggested.add(near);
      lines.push(`${prefix}unknown key \`${key}\`.${near ? ` Did you mean \`${near}\`?` : ""}`);
    }
    // An error deeper down means the value took a branch that got further, so a
    // key only one branch requires came from a branch it didn't take. A key the
    // object itself requires, or a choice of keys, is still missing. At the
    // root, instancePath is "", so any nested error counts as deeper: the root's
    // missing keys still print (the choices below come before the `deeper`
    // check), but its type and enum errors give way to the nested ones. That
    // relies on AJV reporting nested errors only under a value that is an object.
    const deeper = errorObjects.some((error) => error.instancePath.startsWith(`${instancePath}/`));
    // Group the required errors by where they come from. Each branch of one
    // anyOf or oneOf (or an allOf inside such a branch) that requires a key
    // offers a choice, so those share a group and print "needs one of". A key
    // the object requires directly gets a group of its own, and its own line,
    // even beside another one. The pattern stops at that one level: deeper
    // nesting reads as separate groups, which only means separate lines.
    const choices = new Map<string, { keys: string[]; branch?: string }>();
    for (const error of required) {
      const branch = branchRequired.exec(error.schemaPath)?.[1];
      const group = branch
        ? error.schemaPath.replace(branchRequired, `/${branch}`)
        : `${error.schemaPath}#${error.params.missingProperty}`;
      const choice = choices.get(group) ?? { keys: [], branch };
      choice.keys.push(error.params.missingProperty);
      choices.set(group, choice);
    }
    for (const { keys, branch } of choices.values()) {
      // A suggestion that names a missing key already says it.
      if (keys.some((key) => suggested.has(key))) continue;
      if (keys.length > 1) {
        // An anyOf of required keys constrains this object, so its choice still
        // stands beside a deeper error. A oneOf's branches are alternative
        // shapes, and a deeper error means the value took another one.
        if (!deeper || branch === "anyOf") lines.push(`${prefix}needs one of ${keys.join(", ")}.`);
      } else if (!deeper || !branch) {
        lines.push(`${prefix}missing required key '${keys[0]}'.`);
      }
    }
    // Only type and enum lines from here. Required and unknown-key lines were
    // emitted above, so keep this check below them.
    if (deeper) continue;
    // An object never matches a list of scalars, so that list came from another branch.
    const isObject = value !== null && typeof value === "object";
    // When a branch lists values of another type, such as `concurrentRunners`'
    // `auto` against a number, and another branch types this value, the value
    // meant the typed branch, so those values don't print.
    const listed = [
      ...new Set([...of("enum").flatMap((error) => error.params.allowedValues), ...of("const").map((error) => error.params.allowedValue)]),
    ];
    const sameType = listed.filter((option) => typeof option === typeof value);
    const explainedElsewhere = rest.some((error) => error.keyword !== "enum" && error.keyword !== "const");
    const allowed = sameType.length > 0 ? sameType : explainedElsewhere ? [] : listed;
    // Allowed values print bare, here and in the list below; only `got` is JSON.
    if (!isObject && allowed.length === 1) lines.push(`${prefix}must be ${allowed[0]}${got}`);
    else if (!isObject && allowed.length) lines.push(`${prefix}must be one of ${allowed.join(", ")}${got}`);
    const others = rest.filter((error) => !["enum", "const", "type", "not"].includes(error.keyword));
    // Every message is set: errorObjects filled a missing one with the keyword.
    for (const message of new Set(others.map((error) => error.message))) lines.push(`${prefix}${message}.`);
    // A type error only matters when nothing else here says what's wrong.
    // params.type is a string or an array: flatMap flattens an array and keeps
    // a bare string as one entry, so both shapes give type names.
    const types = [...new Set(of("type").flatMap((error) => error.params.type))];
    const said = lines.length > before;
    if (types.length && !said) lines.push(`${prefix}must be ${orList(types)}${got}`);
    // AJV's "must NOT be valid" helps only when it's all there is.
    else if (!said && of("not").length) lines.push(`${prefix}${of("not")[0].message}.`);
  }
  // Never hide every error: fall back to AJV's own messages, the compound
  // keywords' too when nothing else is left.
  if (lines.length === 0) {
    const leaves = errorObjects.filter((error) => !["anyOf", "oneOf", "if"].includes(error.keyword));
    const raw = new Set<string>();
    for (const error of leaves.length ? leaves : errorObjects) {
      raw.add(`${prefixOf(partsOf(error.instancePath))}${error.message}.`);
    }
    lines.push(...raw);
  }
  const shown = lines.slice(0, 5);
  if (lines.length > shown.length) shown.push(`and ${lines.length - shown.length} more`);
  return shown.join("\n");
}

// An invalid config, from any source, as one message: the source, one line per
// problem, and where to read about each key.
function configErrorMessage(source: string, errorObjects: ErrorObject[] | undefined, object: any): string {
  return `Invalid config${source ? ` in ${source}` : ""}:\n${summarizeSchemaErrors(
    errorObjects,
    object,
    "config_v3"
  )}\nSee https://docs.doc-detective.com/reference/schemas/config`;
}

// The CLI's exit code for a finished run (ADR 01146). `0` passed, `1` a spec
// failed, `2` nothing was tested, which includes every spec skipping.
// exitOnFail: false relaxes the last two. failOn: new exits 1 only for a new
// failure, when there was a comparison (ADR 01245).
function runExitCode(results: any, config: any = {}): number {
  if (config.exitOnFail === false) return 0;
  const specs = results?.summary?.specs;
  const tested = specs ? (specs.pass || 0) + (specs.fail || 0) + (specs.warning || 0) : 0;
  // A shard that got no specs from a non-empty run did its part (ADR 01275).
  // So did a run whose change affected none of its specs (ADR 01289).
  if (tested === 0) {
    const didItsPart = (slice: any) => slice?.specs === 0 && slice.runSpecs > 0;
    return didItsPart(results?.shard) || didItsPart(results?.affected) ? 0 : 2;
  }
  if (!shouldFailRun(results)) return 0;
  const compared = results.comparison?.summary;
  if (config.failOn === "new" && compared) return compared.new > 0 ? 1 : 0;
  return 1;
}

function isRelativeUrl(url: string) {
  try {
    new URL(url);
    // If no error is thrown, it's a complete URL
    return false;
  } catch (error) {
    // If URL constructor throws an error, it's a relative URL
    return true;
  }
}

// Is this WebdriverIO session a DEVICE (iOS/Android) session running in a WEB
// (browser) context? This is the tight gate for the post-navigation settle in
// goTo (ADR 01047): the settle exists only to absorb the freshly-built-WDA
// window where an iOS Safari (XCUITest web context) element tree is momentarily
// empty right after navigation while readyState already reports complete.
//
// - `isMobile` is WebdriverIO's own device flag (true when platformName is
//   iOS/Android or Appium caps are present) — desktop browser sessions have it
//   falsy, so desktop keeps a byte-identical control path (no settle).
// - `capabilities.browserName` distinguishes a mobile-WEB session (Safari on
//   iOS, Chrome on Android) from a native-app session (no browserName). A
//   native-app context never reaches goTo, but gating on browserName keeps the
//   predicate honest and self-describing.
function isDeviceWebContext(driver: any): boolean {
  if (!driver) return false;
  const isMobile = driver.isMobile === true;
  const browserName = driver.capabilities?.browserName;
  return isMobile && typeof browserName === "string" && browserName.length > 0;
}

// Ceiling (ms) for the device-web post-navigation settle in goTo: whatever of
// the goTo timeout remains after the readiness gate, capped at 3s and floored
// at 0. A non-positive result means "no budget left" — goTo's `> 0` guard then
// skips the settle entirely. Pure so the guard's arithmetic is tested directly,
// without racing wall-clock timing through the runner.
const SETTLE_CEILING_MAX_MS = 3000;
/**
 * @internal Implementation detail of goTo's device-web settle, exported only so
 * the unit tests can exercise it. Not a public API; do not rely on it externally.
 */
function computeSettleCeiling(waitTimeout: number, elapsedMs: number): number {
  return Math.max(0, Math.min(SETTLE_CEILING_MAX_MS, waitTimeout - elapsedMs));
}

/**
 * Request headers as an object. The schema's string form has one
 * `Name: value` header per line; a line splits on its first colon, since values
 * hold colons (URLs, times), and a line without a name or a value is skipped.
 */
function parseHeaders(headers: Record<string, string> | string | undefined): Record<string, string> {
  if (typeof headers !== "string") return headers ?? {};
  const out: Record<string, string> = {};
  for (const line of headers.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key && value) out[key] = value;
  }
  return out;
}

function appendQueryParams(
  url: string,
  params: Record<string, unknown> | undefined | null
): string {
  if (!params || typeof params !== "object" || Array.isArray(params)) return url;
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null
  );
  if (entries.length === 0) return url;

  // Split off the fragment so new params land before it, not inside.
  const hashIdx = url.indexOf("#");
  const fragment = hashIdx >= 0 ? url.slice(hashIdx) : "";
  const base = hashIdx >= 0 ? url.slice(0, hashIdx) : url;

  const queryIdx = base.indexOf("?");
  const pathAndAuthority = queryIdx >= 0 ? base.slice(0, queryIdx) : base;
  const existingQuery = queryIdx >= 0 ? base.slice(queryIdx + 1) : "";

  // Walk the existing query and drop only the segments whose key collides
  // with a new entry; everything else is preserved byte-for-byte. Then
  // append the new pairs (encoded fresh). This avoids re-encoding any
  // non-colliding pair — `URLSearchParams.toString()` would otherwise
  // normalize `+` for spaces and percent-encode `:` / `,` etc., which
  // breaks signed URLs and strict backends. New params always go through
  // encodeURIComponent so callers can pass arbitrary strings.
  const newKeys = new Set(entries.map(([k]) => k));
  const preservedSegments = existingQuery
    ? existingQuery.split("&").filter((segment) => {
        if (!segment) return false;
        const eqIdx = segment.indexOf("=");
        const rawKey = eqIdx >= 0 ? segment.slice(0, eqIdx) : segment;
        let decodedKey: string;
        try {
          decodedKey = decodeURIComponent(rawKey);
        } catch {
          decodedKey = rawKey;
        }
        return !newKeys.has(decodedKey);
      })
    : [];
  const newPairs = entries.map(
    ([k, v]) =>
      `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`
  );

  const query = [...preservedSegments, ...newPairs].join("&");
  return pathAndAuthority + (query ? "?" + query : "") + fragment;
}

// Delete transient scratch files from the doc-detective temp directory.
// PRESERVED entries: every lazy-install cache entry. The default cacheDir is
// `~/.doc-detective/` (ADR 01105), but a cacheDir explicitly pointed at
// `<os.tmpdir()>/doc-detective/` shares this root with scratch files, and a
// blanket wipe would delete the very binaries the next runTests call needs
// (this regression broke sequential `runTests` calls in CI on every
// platform — see test/core-core.test.js's getRunner suite).
const PRESERVED_TEMP_ENTRIES = new Set([
  "browsers",
  "runtime",
  "installed.json",
  // Tool downloads (git-bash — the MinGit backing runShell's Windows `bash`
  // shell). Wiping it would force a ~40 MB re-download on every run.
  "tools",
  // `install android` (SDK + its JRE) and `install ios` (WDA prebuilds).
  "android-sdk",
  "jre",
  "ios",
]);

// Folders only this run uses, outside the shared root every run's cleanTemp()
// sweeps. A file a run reads after an `await` belongs here, or a concurrent run
// finishing can delete it first.
const runTempDirs: string[] = [];
function makeRunTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "doc-detective-run-"));
  runTempDirs.push(dir);
  return dir;
}

function cleanTemp() {
  for (const dir of runTempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const tempDir = path.join(os.tmpdir(), "doc-detective");
  if (!fs.existsSync(tempDir)) return;
  for (const entry of fs.readdirSync(tempDir)) {
    if (PRESERVED_TEMP_ENTRIES.has(entry)) continue;
    const curPath = path.join(tempDir, entry);
    try {
      const stat = fs.statSync(curPath);
      if (stat.isDirectory()) {
        fs.rmSync(curPath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(curPath);
      }
    } catch {
      // best-effort: a concurrent run / OS lock may already have removed
      // this entry — leaving the cache stable is the priority.
    }
  }
}

/**
 * Whether a value holds a `$VAR` reference, whole or embedded. Any `$NAME` of
 * one or more letters, digits, or underscores counts, matching the schemas'
 * `\$[A-Za-z0-9_]+` variable pattern.
 */
function hasVariable(value: unknown): boolean {
  return typeof value === "string" && /\$[A-Za-z0-9_]/.test(value);
}

// Replace characters that are invalid in filenames on Windows (and often
// problematic on other platforms) with `_`. Keeps dots, hyphens, and
// alphanumerics untouched so names stay recognizable. Also rejects leading
// dots that could turn the file into a traversal segment.
function sanitizeFilesystemName(name: string, fallback: string): string {
  if (!name || name === "." || name === "..") return fallback;
  // Control chars 0x00-0x1f + Windows reserved: < > : " / \ | ? *
  const cleaned = name.replace(/[\x00-\x1f<>:"/\\|?*]/g, "_");
  // After replacement, guard against all-dots or empty results.
  if (!cleaned || /^\.+$/.test(cleaned)) return fallback;
  return cleaned;
}

// Derive a safe on-disk filename from a URL. URL-derived strings can contain
// path separators (`/`, `\`), traversal segments (`..`), or characters that
// are invalid in filenames on Windows (`:<>"|?*`). `path.basename` strips
// directory components; `sanitizeFilesystemName` then neutralizes remaining
// unsafe characters so `fetchFile` works on every platform.
function safeFilenameFromUrl(fileURL: string, fallback: string): string {
  let raw: string;
  try {
    raw = new URL(fileURL).pathname;
  } catch {
    raw = fileURL;
  }
  raw = raw.split("?")[0].split("#")[0];
  const base = path.basename(raw.replace(/\\/g, "/"));
  return sanitizeFilesystemName(base, fallback);
}

// Strip query string and fragment from a URL for display/logging. S3
// pre-signed URLs carry tokens/signatures in the query; leaking them into
// step descriptions, debug logs, or result outputs exposes credentials.
// The full URL with query is still used for the fetch itself — only the
// *reported* form is redacted.
function redactUrlForOutput(value: string): string {
  try {
    const url = new URL(value);
    url.search = "";
    url.hash = "";
    // `toString()` re-serializes userinfo, so a basic-auth URL would publish
    // its password alongside the host. These strings land in step descriptions,
    // warnings, reports and CI logs, so clear both before serializing.
    url.password = "";
    url.username = "";
    return url.toString();
  } catch {
    const stripped = value.split("?")[0].split("#")[0];
    // Nothing parsed this, so match the authority textually: userinfo sits
    // between `//` and the first `/`. `[^/]*` cannot cross that boundary, so it
    // stops at the last `@` of the authority and leaves a later `@` in the path
    // alone.
    return stripped.replace(
      /^((?:[a-zA-Z][a-zA-Z0-9+.-]*:)?\/\/)[^/]*@/,
      "$1"
    );
  }
}

// Private/loopback/link-local IP ranges that binary URL fetches refuse to
// reach by default. Covers IPv4 RFC1918, loopback, link-local (169.254/16),
// carrier-grade NAT (100.64/10), and the cloud-metadata special cases
// (169.254.169.254 is inside link-local and thus covered). Teredo
// (2001:0::/32) isn't covered: routing HTTP through it needs Teredo relay
// infrastructure, so it isn't a realistic SSRF path.
function isPrivateOrLoopbackAddress(ip: string): boolean {
  if (!ip) return false;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const g = ipv6Groups(ip);
    const zero = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
    // The IPv4 address in the low 32 bits, for forms that embed one.
    const v4 = `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;
    if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
    if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
    if ((g[0] & 0xffc0) === 0xfec0) return true; // site-local fec0::/10 (deprecated)
    // 6to4 2002::/16 carries an IPv4 address in its second and third groups.
    if (g[0] === 0x2002) {
      return isPrivateOrLoopbackAddress(
        `${g[1] >> 8}.${g[1] & 0xff}.${g[2] >> 8}.${g[2] & 0xff}`
      );
    }
    // IPv4-translated ::ffff:0:a.b.c.d.
    if (zero(0, 4) && g[4] === 0xffff && g[5] === 0) return isPrivateOrLoopbackAddress(v4);
    // IPv4-compatible ::a.b.c.d (also covers :: and ::1, which embed 0.0.0.x).
    if (zero(0, 6)) return isPrivateOrLoopbackAddress(v4);
    // IPv4-mapped ::ffff:a.b.c.d. ADR 01010: the URL parser emits these as hex.
    if (zero(0, 5) && g[5] === 0xffff) return isPrivateOrLoopbackAddress(v4);
    // NAT64 64:ff9b::/96.
    if (g[0] === 0x64 && g[1] === 0xff9b && zero(2, 6)) {
      return isPrivateOrLoopbackAddress(v4);
    }
    return false;
  }
  return false;
}

// The eight 16-bit groups of a valid IPv6 address. Expands `::`, reads a
// dotted IPv4 tail (DNS answers aren't URL-normalized), and drops a zone id.
// It doesn't validate: callers check net.isIPv6 first, or get NaN groups.
function ipv6Groups(ip: string): number[] {
  let text = ip.toLowerCase().split("%")[0];
  const dotted = text.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    text =
      text.slice(0, dotted.index) +
      `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return groups.map((group) => parseInt(group, 16));
}

// A guarded fetch's own error: a refusal, or conflicting switches. Its
// message is complete, so callers report it as is.
class UrlGuardError extends Error {}

// What the guarded fetches (screenshot reference images, OpenAPI `$ref`s) may
// reach (ADR 01162). Env only, so a repository's config can't loosen it.
//   "hops"  (default) local URLs are fine; a public-to-private redirect or
//           `$ref` is refused.
//   "allow" DOC_DETECTIVE_ALLOW_LOCAL_URLS: no checks.
//   "block" DOC_DETECTIVE_BLOCK_LOCAL_URLS: every private address is refused.
function localUrlPolicy(): "hops" | "allow" | "block" {
  const allow = envFlag("DOC_DETECTIVE_ALLOW_LOCAL_URLS");
  const block = envFlag("DOC_DETECTIVE_BLOCK_LOCAL_URLS");
  if (allow && block) {
    throw new UrlGuardError(
      "DOC_DETECTIVE_ALLOW_LOCAL_URLS and DOC_DETECTIVE_BLOCK_LOCAL_URLS can't both be set."
    );
  }
  return allow ? "allow" : block ? "block" : "hops";
}

// The private, loopback or link-local address a URL points at, or undefined
// when it's public. A hostname counts as private when any of its addresses is,
// or with `every`, only when all of them are. Names can resolve differently
// at connect time; getGuarded checks again there.
async function privateAddressOf(
  fileURL: string,
  { every = false }: { every?: boolean } = {}
): Promise<string | undefined> {
  let parsed: URL;
  try {
    parsed = new URL(fileURL);
  } catch {
    throw new Error(`Invalid URL: ${redactUrlForOutput(fileURL)}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Unsupported URL scheme (${parsed.protocol}) for ${redactUrlForOutput(
        fileURL
      )}`
    );
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  // Direct IP literals: check immediately.
  if (net.isIP(host)) {
    return isPrivateOrLoopbackAddress(host) ? host : undefined;
  }
  // Hostnames: resolve and check every answer (A + AAAA).
  const lower = host.toLowerCase();
  if (lower === "localhost" || lower.endsWith(".localhost")) {
    return host;
  }
  let addresses: { address: string }[];
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch (error) {
    // `host` and `code` let callers word their own message.
    throw Object.assign(
      new Error(`Couldn't resolve host ${host}: ${(error as Error).message}`),
      { host, code: (error as any).code ?? (error as Error).message }
    );
  }
  const privates = addresses.filter(({ address }) => isPrivateOrLoopbackAddress(address));
  const isPrivate = every ? privates.length === addresses.length : privates.length > 0;
  return isPrivate ? privates[0]?.address : undefined;
}

function strictModeError(url: string): Error {
  return new UrlGuardError(
    `Couldn't fetch ${redactUrlForOutput(url)}: DOC_DETECTIVE_BLOCK_LOCAL_URLS refuses private and loopback addresses.\n` +
      "Hint: Unset DOC_DETECTIVE_BLOCK_LOCAL_URLS to allow local URLs."
  );
}

function redirectError(from: string, address: string): Error {
  return new UrlGuardError(
    `Couldn't follow the redirect from ${redactUrlForOutput(from)}: it leads to ${address}, a private address, from a public one.\n` +
      "Hint: If you trust this redirect, set DOC_DETECTIVE_ALLOW_LOCAL_URLS=1."
  );
}

const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

// A hostname as a lookup sees it: no IPv6 brackets, no trailing dot, any case.
function hostKey(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

// Whether an HTTP(S) proxy is configured in the environment, the variables
// axios and Node read. Only then can a lookup be for a name other than the
// request's own host. It doesn't read NO_PROXY, and needn't. A proxy-exempt
// host connects directly, so the only lookup is its own, and that one counts.
function proxyConfigured(): boolean {
  return ["http_proxy", "https_proxy", "all_proxy"].some(
    (key) => process.env[key] || process.env[key.toUpperCase()]
  );
}

// GET for the guarded fetches. Follows up to 5 redirects by hand so each hop
// is checked against localUrlPolicy(), both before it's requested and again
// when it connects: a name can answer public to privateAddressOf() and private
// to the connection (DNS rebinding). `refuseFirst`, from a caller whose
// referrer is public, makes the first request refuse a private address too.
// `refuseRedirect` builds the refusal of a public-to-private redirect, so a
// caller can word it its own way.
// Returns the body, the final URL, and whether any hop reached a public
// address.
async function getGuarded(
  url: string,
  // Binary by default (reference images); text callers pass FETCH_TEXT_DEFAULTS.
  opts: AxiosRequestConfig = FETCH_BINARY_DEFAULTS,
  refuseFirst?: (address: string) => Error,
  refuseRedirect: (from: string, address: string) => Error = redirectError
): Promise<{ data: any; url: string; reachedPublic: boolean }> {
  const policy = localUrlPolicy();
  const axios = await loadAxios();
  const [{ default: http }, { default: https }] = await Promise.all([
    import("node:http"),
    import("node:https"),
  ]);
  let current = url;
  let refuse = policy === "hops" ? refuseFirst : undefined;
  let reachedPublic = false;
  for (let hops = 0; ; hops++) {
    if (policy === "block") {
      // The pre-connect check. A second lookup fires at connect time through
      // the agent's `lookup` below (ADR 01162).
      if (await privateAddressOf(current)) throw strictModeError(current);
      const hopUrl = current;
      refuse = () => strictModeError(hopUrl);
    }
    // Fresh agents per request, so no pooled socket skips the lookup. It
    // notes whether the connection resolved to a private address, and
    // refuses one when `refuse` is set.
    const seen: { resolved?: boolean; private?: string; public?: boolean } = {};
    const refuseAtConnect = refuse;
    const target = hostKey(new URL(current).hostname);
    const lookup = (hostname: string, options: any, callback: any) => {
      // With a proxy configured, a lookup of another name is the proxy's. It
      // says nothing about the target, so it's neither refused nor counted;
      // the pre-connect checks still apply (ADR 01162).
      if (proxyConfigured() && hostKey(hostname) !== target) {
        return dnsCallback.lookup(hostname, options, callback);
      }
      return dnsCallback.lookup(hostname, options, (error: any, address: any, family: any) => {
        if (error) return callback(error, address, family);
        const answers = Array.isArray(address) ? address : [{ address }];
        seen.resolved = true;
        seen.private = answers.find((a: any) => isPrivateOrLoopbackAddress(a.address))?.address;
        seen.public = answers.some((a: any) => !isPrivateOrLoopbackAddress(a.address));
        if (seen.private && refuseAtConnect) return callback(refuseAtConnect(seen.private));
        callback(null, address, family);
      });
    };
    const response = await axios.get(current, {
      ...opts,
      maxRedirects: 0,
      httpAgent: new http.Agent({ lookup } as any),
      httpsAgent: new https.Agent({ lookup } as any),
      validateStatus: (status: number) =>
        (status >= 200 && status < 300) || REDIRECT_STATUSES.includes(status),
    }).catch((error: any) => {
      // axios wraps a refusal at connect time; hand back the refusal itself.
      throw error?.cause instanceof UrlGuardError ? error.cause : error;
    });
    // An IP literal skips the lookup, so classify it directly. A name the
    // lookup never saw (a proxy) is public unless every address is private.
    let hopPublic = seen.resolved
      ? seen.public
      : net.isIP(target)
        ? !isPrivateOrLoopbackAddress(target)
        : undefined;
    // A fresh lookup of this hop's host, made at most once: a flapping
    // resolver can't give the two checks below different answers. A failed
    // lookup counts as public. `every: true` is deliberate: the host is
    // private only when every address is, so in the `fromPublic` check a hop
    // the connection saw as private still counts as public when the fresh
    // lookup finds any public address. That's the guard failing closed.
    // `fresh` resets every iteration, and `current` stays this hop's URL until
    // `current = next` at the end of the loop.
    let fresh: Promise<boolean> | undefined;
    const freshPublic = () =>
      (fresh ??= privateAddressOf(current, { every: true }).then((a) => !a, () => true));
    if (hopPublic === undefined && policy !== "allow") hopPublic = await freshPublic();
    if (hopPublic) reachedPublic = true;
    if (!REDIRECT_STATUSES.includes(response.status)) {
      return { data: response.data, url: current, reachedPublic };
    }
    const location = response.headers?.location;
    // `hops` counts redirects followed, so at 5 a sixth redirect arrived and
    // "more than 5" is accurate.
    if (!location || hops >= 5) {
      // Names the original URL on purpose: it's the one the spec named. When
      // the limit and a missing Location both apply, the limit wins on purpose.
      throw new UrlGuardError(
        `Couldn't fetch ${redactUrlForOutput(url)}: ${
          hops >= 5 ? "it needs more than 5 redirects" : `the ${response.status} redirect has no Location header`
        }.`
      );
    }
    const next = new URL(location, current).toString();
    const scheme = new URL(next).protocol;
    if (scheme !== "http:" && scheme !== "https:") {
      throw new UrlGuardError(
        `Couldn't fetch ${redactUrlForOutput(current)}: the redirect leads to an unsupported scheme (\`${scheme.slice(0, -1)}\`).`
      );
    }
    if (policy === "hops") {
      // Fail closed: the hop comes from a public origin unless both the
      // connection and a fresh lookup say every address is private. Through a
      // proxy the connection looked up the proxy, not this host, so the fresh
      // lookup is the only signal.
      // The two `every` values differ on purpose, and both fail closed. This
      // hop is public when any address is; the target is refused when any is
      // private.
      const fromPublic = hopPublic || (await freshPublic());
      refuse = undefined;
      if (fromPublic) {
        const address = await privateAddressOf(next);
        if (address) throw refuseRedirect(current, address);
        const from = current;
        refuse = (connectAddress: string) => refuseRedirect(from, connectAddress);
      }
    }
    current = next;
  }
}

async function fetchFile(
  fileURL: string,
  opts: { binary?: boolean } = {}
) {
  try {
    // Binary fetches (screenshot reference images) are guarded. The text
    // path loads operator-chosen input; not gated by design (ADR 01162).
    const response = opts.binary
      ? await getGuarded(fileURL)
      : await (await loadAxios()).get(fileURL);
    let data: Buffer | string;
    if (opts.binary) {
      data = Buffer.from(response.data);
    } else if (typeof response.data === "object") {
      data = JSON.stringify(response.data, null, 2);
    } else {
      data = response.data.toString();
    }
    const fileName = safeFilenameFromUrl(fileURL, "fetched_file");
    const hash = crypto.createHash("md5").update(data).digest("hex");
    const ddTempDir = path.join(os.tmpdir(), "doc-detective");
    const filePath = path.join(ddTempDir, `${hash}_${fileName}`);
    // Defense in depth: ensure the resolved path is still inside ddTempDir.
    const resolvedDir = path.resolve(ddTempDir);
    const resolvedFile = path.resolve(filePath);
    if (!resolvedFile.startsWith(resolvedDir + path.sep)) {
      return {
        result: "error",
        message: new Error(
          `Refusing to write outside temp dir: ${resolvedFile}`
        ),
      };
    }
    if (!fs.existsSync(ddTempDir)) {
      fs.mkdirSync(ddTempDir, { recursive: true });
    }
    // Write aside, then rename: a concurrent run fetching the same URL never
    // sees a half-written file at `filePath`.
    const partPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.part`;
    fs.writeFileSync(partPath, data);
    try {
      fs.renameSync(partPath, filePath);
    } catch (error) {
      // Windows refuses to replace a file another process has open. That file
      // was itself renamed into place, so it's complete: keep it.
      fs.rmSync(partPath, { force: true });
      if (!fs.existsSync(filePath)) throw error;
    }
    // `data` too: the temp file is shared with every run's cleanTemp() sweep,
    // so a caller that reads it later can find it gone.
    return { result: "success", path: filePath, data };
  } catch (error) {
    return { result: "error", message: error };
  }
}

/**
 * Deep merge two objects, with override properties taking precedence. Objects
 * merge key by key; arrays and scalars replace.
 * @param {Object} target - The target object to merge into
 * @param {Object} override - The override object containing properties to merge
 * @returns {Object} A new object with merged properties
 */
function deepMerge(target: any, override: any): any {
  const result = { ...target };
  const isObject = (value: any) => value != null && typeof value === "object" && !Array.isArray(value);
  for (const key of Object.keys(override)) {
    // A config key never reaches an object's prototype.
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    result[key] = isObject(override[key])
      ? deepMerge(isObject(result[key]) ? result[key] : {}, override[key])
      : override[key];
  }
  return result;
}

/**
 * Loads environment variables from a specified .env file.
 *
 * @async
 * @param {string} envsFile - Path to the environment variables file.
 * @param {Object} [options]
 * @param {boolean} [options.override=true] - Replace variables already set. The
 *   `loadVariables` step does, on purpose. A config-level `loadVariables` only
 *   fills unset ones, so the shell wins (ADR 01165).
 * @returns {Promise<Object>} An object containing the operation result.
 * @returns {string} returns.status - "PASS" if environment variables were loaded successfully, "FAIL" otherwise.
 * @returns {string} returns.description - A description of the operation result.
 */
async function loadEnvs(envsFile: string, { override = true }: { override?: boolean } = {}) {
  const fileExists = fs.existsSync(envsFile);
  if (fileExists) {
    const { default: dotenv } = await import("dotenv");
    const { parsed } = dotenv.config({ path: envsFile, override, quiet: true });
    registerEnvFile(parsed);
    return { status: "PASS", description: "Envs set." };
  } else {
    return { status: "FAIL", description: "Invalid file." };
  }
}

// Pure predicate: would `log(config, level, ...)` actually print at this
// config.logLevel? Exported so hot call sites can GUARD expensive message
// construction (e.g. `JSON.stringify(bigObject, null, 2)`) behind a cheap
// check — the stringify then only runs when the message would be printed.
// `log` itself delegates to this so the level policy has a single source of
// truth and can never drift from the guard.
function logLevelEnabled(config: any, level: string): boolean {
  // Default an undefined/empty logLevel to "info" (parity with src/utils.ts#log,
  // which already defaults to info). Without this fallback none of the branches
  // below match an undefined logLevel, so the 2-arg `log(message, level)` form —
  // which resets config to {} — silently dropped EVERY message, swallowing the
  // error/warning logs emitted at 2-arg call sites in expressions.ts. An explicit
  // level such as "silent" is preserved, so intentional silencing still
  // suppresses all output. Defaulting here (rather than in `log`) keeps the guard
  // predicate and `log` as a single source of truth for the level policy.
  const currentLevel = config.logLevel || "info";
  if (currentLevel === "error" && level === "error") return true;
  if (
    currentLevel === "warning" &&
    (level === "error" || level === "warning")
  )
    return true;
  if (
    currentLevel === "info" &&
    (level === "error" || level === "warning" || level === "info")
  )
    return true;
  if (
    currentLevel === "debug" &&
    (level === "error" ||
      level === "warning" ||
      level === "info" ||
      level === "debug")
  )
    return true;
  return false;
}

/**
 * Benign viewport delta (px) that must not raise a mismatch warning. A vertical
 * scrollbar appearing/disappearing after a resize shifts the content width by
 * ~15px on desktop; this absorbs that so only a meaningful floor (e.g. a mobile
 * width clamped up by a hundred-plus pixels) is flagged.
 */
export const VIEWPORT_TOLERANCE_PX = 16;

/** How long realizeViewport waits for a resize to show up in the page. */
const VIEWPORT_SETTLE_MS = 2000;

/**
 * Compare a requested browser viewport against the viewport the page actually
 * rendered (window.innerWidth/innerHeight read back after a resize) and produce
 * a warning when they diverge.
 *
 * Browsers and the host OS enforce a minimum window size, so a requested
 * viewport — a 375px mobile width, say — can be silently floored to a larger
 * size with no error and no failing step (the "the browser had a floor I didn't
 * know about" case). This surfaces that gap so the rendered size is honest
 * rather than assumed.
 *
 * Only dimensions the caller actually requested (a positive number) are
 * compared, so a width-only request is never warned about an unrequested
 * height. A requested dimension that couldn't be read back (non-finite actual)
 * is treated as a mismatch — an unconfirmed size is not a matched size.
 * `tolerance` (px) absorbs benign deltas such as a scrollbar's width. Returns
 * null when every requested dimension landed within tolerance.
 */
export function viewportMismatchWarning(
  requested: { width?: number; height?: number } | undefined,
  actual: { width?: number; height?: number } | undefined,
  tolerance = 0
): string | null {
  const parts: string[] = [];
  for (const dim of ["width", "height"] as const) {
    const req = Number(requested?.[dim]);
    if (!(req > 0)) continue; // only compare dimensions the caller requested
    const act = Number(actual?.[dim]);
    if (!Number.isFinite(act)) {
      parts.push(`${dim} requested ${req}px, rendered unknown`);
    } else if (Math.abs(act - req) > tolerance) {
      parts.push(`${dim} requested ${req}px, rendered ${act}px`);
    }
  }
  if (parts.length === 0) return null;
  return `Requested viewport not fully realized — the browser or OS limits the window size: ${parts.join(
    "; "
  )}. Screenshots and measurements reflect the rendered size, not the requested size.`;
}

/**
 * True when the browser FLOORED a requested viewport — the realized size came
 * back LARGER than requested by more than `tolerance`, i.e. the window refused
 * to shrink past its minimum. A smaller-than-requested render is not a floor.
 *
 * Distinct from `viewportMismatchWarning`, which flags any divergence (either
 * direction, plus unreadable dimensions). This is the narrower "the user asked
 * for a phone-sized viewport and couldn't get it" signal.
 */
export function isViewportFloored(
  requested: { width?: number; height?: number } | undefined,
  actual: { width?: number; height?: number } | undefined,
  tolerance = VIEWPORT_TOLERANCE_PX
): boolean {
  for (const dim of ["width", "height"] as const) {
    const req = Number(requested?.[dim]);
    const act = Number(actual?.[dim]);
    if (!(req > 0) || !Number.isFinite(act)) continue;
    if (act - req > tolerance) return true;
  }
  return false;
}

/**
 * Resolve the concrete target the viewport should be set to. A request may name
 * only one dimension (width OR height); the other is filled from the current
 * viewport so the unrequested dimension is left as-is. Non-positive/absent
 * values fall back to the current size.
 */
export function resolveViewportTarget(
  requested: { width?: number; height?: number } | undefined,
  current: { width?: number; height?: number } | undefined
): { width: number; height: number } {
  const w = Number(requested?.width);
  const h = Number(requested?.height);
  return {
    width: w > 0 ? w : Number(current?.width),
    height: h > 0 ? h : Number(current?.height),
  };
}

async function readViewport(
  driver: any
): Promise<{ width: number; height: number }> {
  const v = await driver.execute(
    "return { width: window.innerWidth, height: window.innerHeight }",
    []
  );
  return { width: Number(v?.width), height: Number(v?.height) };
}

/**
 * Realize a requested browser viewport by resizing the OS window, then read the
 * viewport back and return the size the page actually rendered.
 *
 * The window is grown/shrunk by the delta between the requested and current
 * viewport. This is subject to the browser/OS minimum *window* size, so a small
 * mobile width (375px) can be floored to a larger size; the realized size is
 * read back and a warning is emitted when the request wasn't met, since the size
 * the page rendered — not the size requested — is ground truth.
 *
 * True viewport *emulation* (`driver.setViewport`, setting the content size
 * below the window floor) was evaluated and rejected: it needs a WebDriver BiDi
 * socket, which crashed headed recording contexts with a stack overflow and
 * flaked geckodriver startup — the cross-driver instability ADR 00132 documented.
 * See [ADR 01072] (rejected). This resize-and-warn path is the shipped behavior.
 *
 * Only meaningful when at least one dimension was requested; callers guard that.
 */
export async function realizeViewport(
  driver: any,
  requested: { width?: number; height?: number },
  config: any = {},
  label?: string,
  level = "warning"
): Promise<{ width: number; height: number }> {
  const current = await readViewport(driver);
  const target = resolveViewportTarget(requested, current);

  const windowSize = await driver.getWindowSize();
  // If the viewport read-back failed (non-finite current/target), keep the
  // window as-is for that axis rather than passing NaN to setWindowSize (which
  // some drivers reject). Round to integers — drivers expect whole pixels.
  const deltaWidth =
    Number.isFinite(current.width) && Number.isFinite(target.width)
      ? target.width - current.width
      : 0;
  const deltaHeight =
    Number.isFinite(current.height) && Number.isFinite(target.height)
      ? target.height - current.height
      : 0;
  await driver.setWindowSize(
    Math.round(windowSize.width + deltaWidth),
    Math.round(windowSize.height + deltaHeight)
  );

  // Some engines report the old viewport for a moment after a resize (headless
  // Chrome on Windows CI). Poll until the target lands or the size stops
  // changing; a stale read would otherwise skew the next resize's delta and
  // raise a false floor warning.
  let actual = await readViewport(driver);
  let previous: { width: number; height: number } | undefined;
  const deadline = Date.now() + VIEWPORT_SETTLE_MS;
  while (
    viewportMismatchWarning(target, actual, VIEWPORT_TOLERANCE_PX) &&
    !(
      previous &&
      previous.width === actual.width &&
      previous.height === actual.height &&
      (actual.width !== current.width || actual.height !== current.height)
    ) &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    previous = actual;
    actual = await readViewport(driver);
  }
  const warning = viewportMismatchWarning(
    requested,
    actual,
    VIEWPORT_TOLERANCE_PX
  );
  if (warning) {
    await log(config, level, label ? `${label}: ${warning}` : warning);
  }
  return actual;
}

/**
 * Keep a page at `viewport` (CSS px) while Chrome's tab-sharing bar shows on
 * it. The bar appears once a capture starts and shortens the page by its
 * height, so wait up to `waitMs` for the viewport to change, then resize the
 * window until the page is `viewport` again. Returns the window size to
 * restore when the capture stops, with `held`, the page's size under the bar
 * (short of `viewport` when the display can't grow the window enough), or
 * undefined when nothing changed.
 */
export async function holdViewportUnderSharingBar(
  driver: any,
  viewport: { width: number; height: number } | undefined,
  config: any = {},
  waitMs = 1000
): Promise<
  | { width: number; height: number; held: { width: number; height: number } }
  | undefined
> {
  if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) return undefined;
  const deadline = Date.now() + waitMs;
  let current = await readViewport(driver);
  while (
    current.width === viewport.width &&
    current.height === viewport.height &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    current = await readViewport(driver);
  }
  if (!Number.isFinite(current.width) || !Number.isFinite(current.height)) return undefined;
  if (current.width === viewport.width && current.height === viewport.height) return undefined;
  const windowSize = await driver.getWindowSize();
  // Debug for the generic mismatch line: the warning below names the cause.
  const actual = await realizeViewport(driver, viewport, config, "record", "debug");
  // A headed window the display can't grow still records, just short.
  const short = Math.round(viewport.height - actual.height);
  if (short > VIEWPORT_TOLERANCE_PX) {
    await log(
      config,
      "warning",
      `Couldn't make the window tall enough for Chrome's sharing bar, so the recording is about ${short} pixels shorter than the viewport. Run headless or use a smaller viewport.`
    );
  }
  return { width: windowSize.width, height: windowSize.height, held: actual };
}

/**
 * Put back the window `holdViewportUnderSharingBar` grew, once the capture
 * stops. The sharing bar can outlive the capture by a moment (macOS), and
 * shrinking while it shows leaves the page short by its height, so wait up to
 * `waitMs` for the page to grow past `held` (the bar leaving) first.
 */
export async function releaseWindowFromSharingBar(
  driver: any,
  size: { width: number; height: number } | undefined,
  held: { width: number; height: number } | undefined,
  waitMs = 2000
): Promise<void> {
  if (!size) return;
  if (held) {
    const deadline = Date.now() + waitMs;
    let current = await readViewport(driver).catch(() => undefined);
    while (
      current &&
      current.width === held.width &&
      current.height === held.height &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      current = await readViewport(driver).catch(() => undefined);
    }
  }
  await driver.setWindowSize(size.width, size.height).catch(() => {});
}

/**
 * Viewport for a desktop browser session nobody sized. Without it the size is
 * whatever the engine and host pick (headless Chrome renders 758×426 on
 * Windows, headless Firefox 1366×683), which drifts between runner images.
 * A viewport rather than a window: the window-to-viewport offset is the part
 * that drifts. See ADR 01144.
 */
export const DEFAULT_VIEWPORT = { width: 1200, height: 800 };

/**
 * The size a browser session was asked for, recorded on `driver.state` so a
 * screenshot can tell drift from an intentional change (ADR 01144).
 */
export type SizeTarget = {
  kind: "viewport" | "window" | "default";
  width?: number;
  height?: number;
};

// Only positive dimensions count: the schema doesn't floor these, and a
// 0/negative/NaN value must not reach setWindowSize.
function positiveDimensions(
  dims: { width?: number; height?: number } | undefined
): { width?: number; height?: number } | undefined {
  const width = Number(dims?.width);
  const height = Number(dims?.height);
  if (!(width > 0) && !(height > 0)) return undefined;
  return {
    ...(width > 0 ? { width } : {}),
    ...(height > 0 ? { height } : {}),
  };
}

/**
 * Size a freshly opened desktop browser session: an authored viewport wins,
 * then an authored window, then DEFAULT_VIEWPORT. Records the choice as
 * `driver.state.sizeTarget` and returns it, plus the viewport that rendered
 * when one was realized.
 */
export async function applyBrowserSize(
  driver: any,
  authored:
    | {
        viewport?: { width?: number; height?: number };
        window?: { width?: number; height?: number };
      }
    | undefined,
  config: any = {},
  label?: string
): Promise<{ target: SizeTarget; realized?: { width: number; height: number } }> {
  const viewport = positiveDimensions(authored?.viewport);
  const windowDims = positiveDimensions(authored?.window);
  let target: SizeTarget;
  let realized: { width: number; height: number } | undefined;
  if (viewport) {
    target = { kind: "viewport", ...viewport };
    realized = await realizeViewport(driver, viewport, config, label);
  } else if (windowDims) {
    target = { kind: "window", ...windowDims };
    const current = await driver.getWindowSize();
    await driver.setWindowSize(
      windowDims.width ?? current.width,
      windowDims.height ?? current.height
    );
  } else {
    target = { kind: "default", ...DEFAULT_VIEWPORT };
    // Nobody asked for this size, so a host too small to fit it (a headed
    // desktop on a small display) isn't worth a warning, and a session that
    // can't be resized at all still runs at the size it opened with.
    try {
      realized = await realizeViewport(
        driver,
        DEFAULT_VIEWPORT,
        config,
        label,
        "debug"
      );
    } catch (error: any) {
      await log(
        config,
        "debug",
        `Couldn't apply the default ${DEFAULT_VIEWPORT.width}×${DEFAULT_VIEWPORT.height} viewport: ${error?.message ?? error}`
      );
    }
  }
  driver.state = driver.state ?? {};
  driver.state.sizeTarget = target;
  // The target belongs to the window that was sized, not to popups the page
  // opens later in the same session.
  driver.state.sizeTargetHandle = await driver.getWindowHandle?.();
  return { target, realized };
}

// Browsers that passed the BiDi socket go/no-go (ADR 01219). Every session of
// one of these runs fully on BiDi (webSocketUrl: true, enforceWebDriverClassic:
// false). Add a browser only with its own spike evidence in an ADR. Re-exported
// from tests.ts.
export const BIDI_BROWSERS: ReadonlySet<string> = new Set(["chrome"]);

// Whether a browser's sessions have the BiDi socket. A feature that needs BiDi
// runs where this is true and is SKIPPED everywhere else.
export function hasBidi(browserName: string | undefined): boolean {
  return BIDI_BROWSERS.has(String(browserName ?? "").toLowerCase());
}

// Page emulation keys on the context `browser` object (ADR 01223), in the
// order unsupportedEmulation reports them.
const EMULATION_KEYS = [
  "colorScheme",
  "locale",
  "timezone",
  "deviceScaleFactor",
  "reducedMotion",
  "clock",
] as const;

/**
 * Launch-time options for a context's page emulation keys (ADR 01223):
 * Chrome args and prefs, Firefox prefs. `timezone` and `clock` in Chrome go
 * over BiDi instead (applyEmulation). Other browsers get nothing;
 * unsupportedEmulation skips them first.
 */
export function emulationCapabilities(browser: any): {
  args: string[];
  prefs: Record<string, any>;
} {
  const args: string[] = [];
  const prefs: Record<string, any> = {};
  const b = browser ?? {};
  if (b.name === "chrome") {
    if (b.colorScheme !== undefined)
      args.push(
        `--blink-settings=preferredColorScheme=${b.colorScheme === "dark" ? 0 : 1}`
      );
    if (b.locale !== undefined) {
      args.push(`--lang=${b.locale}`);
      prefs["intl.accept_languages"] = b.locale;
    }
    if (b.deviceScaleFactor !== undefined)
      args.push(`--force-device-scale-factor=${b.deviceScaleFactor}`);
    if (b.reducedMotion !== undefined)
      args.push(
        b.reducedMotion === "reduce"
          ? "--force-prefers-reduced-motion"
          : "--force-prefers-no-reduced-motion"
      );
  } else if (b.name === "firefox") {
    if (b.colorScheme !== undefined)
      prefs["layout.css.prefers-color-scheme.content-override"] =
        b.colorScheme === "dark" ? 0 : 1;
    if (b.locale !== undefined) {
      prefs["intl.locale.requested"] = b.locale;
      prefs["intl.accept_languages"] = b.locale;
    }
    if (b.deviceScaleFactor !== undefined)
      prefs["layout.css.devPixelsPerPx"] = String(b.deviceScaleFactor);
    if (b.reducedMotion !== undefined)
      prefs["ui.prefersReducedMotion"] = b.reducedMotion === "reduce" ? 1 : 0;
  }
  return { args, prefs };
}

const MOTION_ARGS = [
  "--force-prefers-reduced-motion",
  "--force-prefers-no-reduced-motion",
];
const BLINK_SETTINGS = "--blink-settings=";

/**
 * Put a browser's emulation args and prefs back into capabilities after an
 * authored `driverOptions` replaced `goog:chromeOptions` or
 * `moz:firefoxOptions`. Authored args and prefs stay; emulation wins a
 * conflicting pref, so a dark context never opens a light session.
 * Mutates and returns `caps`.
 */
export function keepEmulationCapabilities(
  caps: Record<string, any>,
  browser: any
): Record<string, any> {
  const { args, prefs } = emulationCapabilities(browser);
  if (args.length === 0 && Object.keys(prefs).length === 0) return caps;
  const key =
    browser?.name === "chrome" ? "goog:chromeOptions" : "moz:firefoxOptions";
  const options = { ...(caps[key] ?? {}) };
  if (args.length) {
    let merged: string[] = Array.isArray(options.args) ? [...options.args] : [];
    // Chrome lets --force-prefers-reduced-motion win over its opposite, so
    // drop any authored motion flag before adding the requested one.
    if (browser.reducedMotion !== undefined)
      merged = merged.filter((a) => !MOTION_ARGS.includes(a));
    for (const arg of args) {
      const blink = arg.startsWith(BLINK_SETTINGS)
        ? merged.findIndex((a) => a.startsWith(BLINK_SETTINGS))
        : -1;
      if (blink >= 0) {
        // ChromeDriver keeps only the last --blink-settings switch, so the
        // color scheme joins the authored settings in one argument.
        const ours = arg.slice(BLINK_SETTINGS.length);
        const theirs = merged[blink]
          .slice(BLINK_SETTINGS.length)
          .split(",")
          .filter((s) => s && !s.startsWith("preferredColorScheme="));
        merged[blink] = `${BLINK_SETTINGS}${[...theirs, ours].join(",")}`;
      } else if (!merged.includes(arg)) merged.push(arg);
    }
    options.args = merged;
  }
  if (Object.keys(prefs).length)
    options.prefs = { ...(options.prefs ?? {}), ...prefs };
  caps[key] = options;
  return caps;
}

/**
 * Why this browser can't set one of its emulation keys on this platform, as
 * "`<browser>` can't set `<key>`" (plus " on <device OS>"), or null when it
 * can set every key it has (ADR 01223). The skip and open-failure messages
 * both wrap it.
 */
function emulationGap(browser: any, platform: string): string | null {
  const keys = EMULATION_KEYS.filter((k) => browser?.[k] !== undefined);
  if (keys.length === 0) return null;
  const name = browser.name === "webkit" ? "safari" : browser.name;
  const cantSet = (key: string) => `\`${name}\` can't set \`${key}\``;
  const onDevice = ({ android: "Android", ios: "iOS" } as any)[platform];
  if (onDevice) return `${cantSet(keys[0])} on ${onDevice}`;
  for (const key of keys) {
    // `timezone` and `clock` need BiDi. There's no fallback: headless
    // Firefox on Linux ignored a `TZ` env in CI (ADR 01223).
    if (key === "timezone" || key === "clock") {
      if (hasBidi(name)) continue;
      return cantSet(key);
    }
    // Launch-time keys: Chrome args and Firefox prefs.
    if (name === "chrome" || name === "firefox") continue;
    return cantSet(key);
  }
  return null;
}

/**
 * The skip message for the first emulation key this browser can't set on
 * this platform, or null when it can set every key it has (ADR 01223).
 * Running a dark-mode test in light mode would quietly overwrite its
 * reference screenshot, so an unsupported key skips the context.
 */
export function unsupportedEmulation(
  browser: any,
  platform: string
): string | null {
  const gap = emulationGap(browser, platform);
  return gap ? `Skipped: ${gap}.` : null;
}

/**
 * The step failure for a later `startSurface` session whose engine can't set
 * one of the context browser's emulation keys, or null when it can.
 */
export function emulationOpenError(
  engine: string,
  browser: any,
  platform: string
): string | null {
  const gap = emulationGap({ ...browser, name: engine }, platform);
  return gap ? `Couldn't open \`${engine}\`: ${gap}.` : null;
}

/**
 * Preload script source that pins `Date.now()` and `new Date()` to `ms`.
 * Explicit dates, `Date.parse` and `Date.UTC` keep working.
 */
export function freezeDateSource(ms: number): string {
  return `() => {
  const T = ${ms};
  const D = globalThis.Date;
  function F(...a) {
    if (!new.target) return new D(T).toString();
    return Reflect.construct(D, a.length ? a : [T], new.target);
  }
  F.prototype = D.prototype;
  F.now = () => T;
  F.parse = D.parse;
  F.UTC = D.UTC;
  globalThis.Date = F;
}`;
}

/**
 * Session-start emulation that needs BiDi (ADR 01223): `timezone` and
 * `clock`, in browsers in BIDI_BROWSERS. Throws the context FAIL message
 * when the browser rejects a command.
 */
export async function applyEmulation(driver: any, browser: any): Promise<void> {
  if (!hasBidi(browser?.name)) return;
  const fail = (key: string) =>
    new Error(
      `Couldn't set \`${key}\` to \`${browser[key]}\` in \`${browser.name}\`.`
    );
  if (browser.timezone) {
    try {
      // Chrome rejects a global override. The default user context holds
      // every tab and window this session opens.
      await driver.emulationSetTimezoneOverride({
        timezone: browser.timezone,
        userContexts: ["default"],
      });
    } catch {
      throw fail("timezone");
    }
  }
  if (browser.clock) {
    // A value that skipped schema validation must never freeze pages at NaN.
    const ms = Date.parse(browser.clock);
    if (!Number.isFinite(ms)) throw fail("clock");
    const source = freezeDateSource(ms);
    try {
      // The preload covers every later document. The one already open
      // predates it, so it gets the same replacement directly.
      await driver.scriptAddPreloadScript({ functionDeclaration: source });
      await driver.execute(`(${source})();`);
    } catch {
      throw fail("clock");
    }
  }
}

function logLabel(config: any, level: string): string {
  if (config?.logLevel === "debug") {
    return `${new Date().toISOString()} (${level.toUpperCase()}) `;
  }
  if (level === "warning") return "Warning: ";
  if (level === "error") return "Error: ";
  return "";
}

async function log(config: any, level: string, message?: any) {
  if (message === undefined) {
    // 2-arg form: log(message, level)
    message = config;
    config = {};
  }
  const logLevelMatch = logLevelEnabled(config, level);

  if (logLevelMatch) {
    // stdout is for results. Labels and timestamps appear only at debug level.
    const label = logLabel(config, level);
    if (typeof message === "string") {
      diag(`${label}${message}`);
    } else if (typeof message === "object") {
      if (label) diag(label.trimEnd());
      // Masked before stringifying, so keys and escaped forms mask too (ADR 01178).
      diag(JSON.stringify(maskDeep(message), null, 2));
    }
  }
}

// --- context `requires` gate ---------------------------------------------
// Evaluates a context's `requires` capability gate (context_v3.requires):
// `"node"` → `["node","ffmpeg"]` → `{ commands, files, env }`. All entries are
// AND-ed; any miss marks the context SKIPPED (same non-failing outcome as a
// `platforms` mismatch). Deps are injectable so tests never touch the real
// PATH/fs/env.

type RequirementDeps = {
  env?: Record<string, string | undefined>;
  existsSync?: (candidate: string) => boolean;
  commandExists?: (command: string) => boolean;
  platform?: NodeJS.Platform;
};

// Look up an env var's value. On Windows env vars are case-insensitive and may
// surface under a different case (e.g. `Path` for `PATH`), so fall back to a
// case-insensitive scan there — mirroring commandOnPath's PATH/Path handling.
// Elsewhere the lookup stays exact.
function lookupEnvValue(
  env: Record<string, string | undefined>,
  name: string,
  platform: NodeJS.Platform
): string | undefined {
  const direct = env[name];
  if (direct !== undefined) return direct;
  if (platform === "win32") {
    const lower = name.toLowerCase();
    for (const key of Object.keys(env)) {
      if (key.toLowerCase() === lower) return env[key];
    }
  }
  return undefined;
}

// Trim and drop empty/non-string entries — defense-in-depth mirroring the
// multi-value flag convention; AJV enforces the same shape for schema users.
function cleanRequirementList(list: any): string[] {
  const asArray = Array.isArray(list)
    ? list
    : typeof list === "string"
      ? [list]
      : [];
  return asArray
    .filter((entry: any) => typeof entry === "string")
    .map((entry: string) => entry.trim())
    .filter((entry: string) => entry.length > 0);
}

// Expand $VAR tokens against an injected env. `$HOME` falls back to
// `USERPROFILE` (Windows shells often set only the latter). Unknown variables
// stay literal so the file check fails visibly rather than silently matching.
function expandRequirementPath(
  entry: string,
  env: Record<string, string | undefined>
): string {
  return entry.replace(/\$[A-Za-z0-9_]+/g, (token) => {
    const name = token.substring(1);
    const value =
      env[name] ?? (name === "HOME" ? env.USERPROFILE : undefined);
    return value !== undefined && value !== "" ? value : token;
  });
}

// Cross-platform "is this command on the PATH" without spawning a shell.
// Honors PATHEXT on Windows (e.g. `adb` → `adb.exe`); an entry containing a
// path separator is checked directly instead of scanned for.
function commandOnPath(
  command: string,
  env: Record<string, string | undefined>,
  existsSync: (candidate: string) => boolean
): boolean {
  const hasSeparator = command.includes("/") || command.includes("\\");
  const pathValue = env.PATH ?? env.Path ?? "";
  const directories = hasSeparator
    ? [""]
    : pathValue.split(path.delimiter).filter(Boolean);
  const extensions =
    process.platform === "win32"
      ? ["", ...(env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)]
      : [""];
  for (const directory of directories) {
    const base = hasSeparator ? command : path.join(directory, command);
    for (const extension of extensions) {
      if (existsSync(base + extension)) return true;
    }
  }
  return false;
}

function evaluateContextRequirements({
  requires,
  deps = {},
}: {
  requires: any;
  deps?: RequirementDeps;
}): { met: boolean; missing: string[] } {
  const env = deps.env ?? (process.env as Record<string, string | undefined>);
  const existsSync = deps.existsSync ?? fs.existsSync;
  const platform = deps.platform ?? process.platform;
  const commandExists =
    deps.commandExists ??
    ((command: string) => commandOnPath(command, env, existsSync));

  const isObjectForm =
    requires &&
    typeof requires === "object" &&
    !Array.isArray(requires);
  const commands = cleanRequirementList(
    isObjectForm ? requires.commands : requires
  );
  const files = cleanRequirementList(isObjectForm ? requires.files : []);
  const envVars = cleanRequirementList(isObjectForm ? requires.env : []);

  const missing: string[] = [];
  for (const command of commands) {
    if (!commandExists(command)) missing.push(`command \`${command}\``);
  }
  for (const file of files) {
    if (!existsSync(expandRequirementPath(file, env)))
      missing.push(`file \`${file}\``);
  }
  for (const name of envVars) {
    const value = lookupEnvValue(env, name, platform);
    if (value === undefined || value === "")
      missing.push(`environment variable \`${name}\``);
  }
  return { met: missing.length === 0, missing };
}

// Env-var reference matcher for replaceEnvs, hoisted to module scope so it is
// compiled ONCE rather than per string node on every recursive walk. The
// trailing `(?![a-zA-Z0-9_$])` guard means a `$NAME$` token (a dollar on BOTH
// sides — the `$KEY$` special-key / device-key sentinel vocabulary, e.g.
// `$HOME$`, `$ENTER$`) is never treated as an env-var reference. Without it,
// `$HOME$` matched the `$HOME` prefix and — on any host where $HOME is set
// (every Unix box) — got rewritten to the home path, corrupting the sentinel.
// A real env ref is `$NAME` NOT followed by another `$` (or word char).
// Safe to share: used only via `String.prototype.match`, which does not rely
// on or leave mutated `lastIndex` state.
const ENV_VAR_REGEX = /\$[a-zA-Z0-9_]+(?![a-zA-Z0-9_$])/g;

function replaceEnvs(stringOrObject: any): any {
  if (!stringOrObject) return stringOrObject;
  if (typeof stringOrObject === "object") {
    // Iterate through object and recursively resolve variables
    Object.keys(stringOrObject).forEach((key) => {
      if (key === "__proto__" || key === "constructor" || key === "prototype") return;
      // Resolve all variables in key value
      stringOrObject[key] = replaceEnvs(stringOrObject[key]);
    });
  } else if (typeof stringOrObject === "string") {
    const matches = stringOrObject.match(ENV_VAR_REGEX);
    // If no matches, return string
    if (!matches) return stringOrObject;
    // Iterate matches
    matches.forEach((match) => {
      // Check if is declared variable. Own properties only: `$__proto__` or
      // `$constructor` would otherwise read process.env's inherited members.
      const name = match.substring(1);
      let value: any = Object.hasOwn(process.env, name) ? process.env[name] : undefined;
      noteVariableReference(name);
      if (value) {
        // A substituted value is masked in output (ADR 01178).
        registerEnvValue(name, value);
        // If match is the entire string instead of just being a substring, try to convert value to object
        try {
          if (
            match.length === stringOrObject.length &&
            typeof JSON.parse(value) === "object"
          ) {
            value = JSON.parse(value);
          }
        } catch {}
        // Attempt to load additional variables in value
        value = replaceEnvs(value);
        // Replace match with variable value
        if (typeof value === "string") {
          // Replace match with value. Supports whole- and sub-string matches.
          // A function replacer inserts `$&`, `$$`, etc. in the value literally.
          stringOrObject = stringOrObject.replace(match, () => value);
        } else if (typeof value === "object") {
          // If value is an object, replace match with object
          stringOrObject = value;
        }
      }
    });
  }
  return stringOrObject;
}

// ===========================================================================
// Verification metadata write-back. After a run, every page that lists a
// `verified-by` entry for Doc Detective gets that entry's result written back
// when its check passed. src/core/verification.ts holds the rules, and
// adrs/01140-last-verified-on-marker-writeback.md records them.
// ===========================================================================

// Map a file extension to the doc format whose comment syntax we use. `.mdx`
// shares the markdown grammar (and uses the JSX-comment variant).
const VERIFIED_FORMAT_BY_EXT: Record<string, string> = {
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  adoc: "asciidoc",
  asciidoc: "asciidoc",
  asc: "asciidoc",
  html: "html",
  htm: "html",
  dita: "dita",
  ditamap: "dita",
  // `.xml` is intentionally omitted: it's a generic extension (POMs, SVGs, feeds,
  // Spring configs), and treating every .xml as DITA would put unrelated files on
  // the write-back scan path. DITA authored as `.xml` is uncommon; use `.dita`.
};

// Body of an existing DD-managed shields.io image, per format, so a badge
// writer can find and replace its own image line on re-runs. Anchored to the
// `Last_verified-` label shieldsBadge writes, so an author's other shields.io
// badge on that line is never taken for ours.
const VERIFIED_IMG_BODY: Record<string, string> = {
  markdown: "!\\[[^\\]]*\\]\\([^)]*img\\.shields\\.io/badge/Last_verified-[^)]*\\)",
  html: "<img[^>]*img\\.shields\\.io/badge/Last_verified-[^>]*>",
  asciidoc: "image:\\S*img\\.shields\\.io/badge/Last_verified-\\S*\\[[^\\]]*\\]",
  dita: "<image[^>]*img\\.shields\\.io/badge/Last_verified-[\\s\\S]*?</image>",
};

// Filesystem-/badge-friendly calendar date, `YYYY-MM-DD` in UTC (deterministic
// across runners/timezones), e.g. `2026-06-26`.
function verifiedDate(d: Date = new Date()): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Escape one shields.io URL path segment: `_`→`__`, `-`→`--`, ` `→`_`. The
// dash-doubling is the easy-to-get-wrong bit (a literal `-` is otherwise the
// label/message/color separator), so `2026-06-26` → `2026--06--26`.
function shieldsEscape(segment: string): string {
  return segment.replace(/_/g, "__").replace(/-/g, "--").replace(/ /g, "_");
}

// Build a shields.io static badge, wrapped in the format's native image syntax.
// DD only writes the URL; shields.io renders it client-side (no network call).
function shieldsBadge(
  format: string,
  date: string,
  { label = "Last verified", color = "brightgreen" }: { label?: string; color?: string } = {}
): string {
  const url = `https://img.shields.io/badge/${shieldsEscape(label)}-${shieldsEscape(
    date
  )}-${shieldsEscape(color)}`;
  const alt = `${label} ${date}`;
  switch (format) {
    case "asciidoc":
      return `image:${url}[${alt}]`;
    case "html":
      return `<img src="${url}" alt="${alt}">`;
    case "dita":
      return `<image href="${url}"><alt>${alt}</alt></image>`;
    default:
      return `![${alt}](${url})`;
  }
}

// Replace a source document in one step: write a sibling temp file, then rename
// it over the real target, so an interrupted write never leaves the document
// half-written. The target is resolved first, so a symlink stays a symlink,
// and its permission bits carry over. On any failure the temp file goes and
// the document is untouched.
function writeFileAtomic(file: string, content: string): void {
  const target = fs.realpathSync(file);
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  // Created exclusively first, so an EEXIST throws before we own the file and
  // cleanup can never remove someone else's.
  const fd = fs.openSync(tmp, "wx", 0o600); // private until it takes the target's mode
  let keepTmp = false;
  try {
    try {
      fs.writeFileSync(fd, content, "utf8");
    } finally {
      fs.closeSync(fd);
    }
    fs.chmodSync(tmp, fs.statSync(target).mode & 0o7777);
    try {
      fs.renameSync(tmp, target);
    } catch (error: any) {
      // Windows refuses to replace a file another process holds open (an
      // editor, a preview). Fall back to an in-place copy, which is no worse
      // than a plain write, rather than skip the document.
      if (!["EPERM", "EBUSY", "EACCES"].includes(error?.code)) throw error;
      try {
        fs.copyFileSync(tmp, target);
      } catch (copyError: any) {
        // The copy truncates the document first, so a failure partway can
        // leave it incomplete. Keep the temp file, the one complete copy.
        keepTmp = true;
        throw new Error(`${copyError?.message ?? copyError} (the complete content is kept in ${tmp})`);
      }
      fs.rmSync(tmp, { force: true });
    }
  } catch (error) {
    if (!keepTmp) fs.rmSync(tmp, { force: true });
    throw error;
  }
}

// Resolve a check against a run report: specs with a matching specId, else
// tests with a matching testId. A routed revisit (goToTest) reports a unit
// more than once, so it resolves to PASS only if every match passed, and to
// the first other result otherwise. Null when nothing matches.
function resolveVerifiedId(results: any, id: string): string | null {
  if (!results || !Array.isArray(results.specs)) return null;
  const specs = results.specs.filter((spec: any) => spec?.specId === id);
  const matches = specs.length
    ? specs
    : results.specs.flatMap((spec: any) => (spec?.tests || []).filter((test: any) => test?.testId === id));
  if (matches.length === 0) return null;
  const failed = matches.find((unit: any) => unit.result !== "PASS");
  return failed ? (failed.result ?? null) : "PASS";
}

// Post-run write-back: for every candidate source file, fill Doc Detective's
// `verified-by` entries whose check PASSED, in front matter and in inline
// `meta` statements. Unknown checks warn and are skipped; other results write
// nothing. Per-file failures warn and continue. Never throws.
//
// The candidate set is the union of the report's content paths and the full
// detected input set (`files`), so a prose-only page that names a check but
// contributes no spec is still updated.
//
// With `init` (`verification.write: true`), a Markdown or MDX page whose spec
// PASSED is first given a `verified-by` entry naming that spec, if it has no
// Doc Detective entry yet (declarePage), so the fill completes it.
function applyVerifiedMarkers({
  config,
  results,
  files: detectedFiles = [],
  init = false,
}: {
  config: any;
  results: any;
  files?: string[];
  init?: boolean;
}): void {
  if (!results || !Array.isArray(results.specs)) return;

  // contentPath -> the passing spec a page declares under `init`.
  const passingSpecs = new Map<string, string>();
  if (init) {
    for (const spec of results.specs) {
      const ext = (String(spec?.contentPath ?? "").split(".").pop() || "").toLowerCase();
      if (VERIFIED_FORMAT_BY_EXT[ext] !== "markdown" || typeof spec.specId !== "string") continue;
      if (resolveVerifiedId(results, spec.specId) === "PASS") passingSpecs.set(spec.contentPath, spec.specId);
    }
  }

  const files = new Set<string>();
  for (const file of detectedFiles) {
    if (file) files.add(file);
  }
  for (const spec of results.specs) {
    if (spec?.contentPath) files.add(spec.contentPath);
    for (const test of spec?.tests || []) {
      if (test?.contentPath) files.add(test.contentPath);
      if (test?.location?.file) files.add(test.location.file);
      for (const context of test?.contexts || []) {
        for (const step of context?.steps || []) {
          if (step?.location?.file) files.add(step.location.file);
        }
      }
    }
  }

  const today = verifiedDate();
  const version = ownVersion() ?? "unknown";
  for (const file of files) {
    try {
      if (!fs.existsSync(file)) continue;
      const ext = (file.split(".").pop() || "").toLowerCase();
      const format = VERIFIED_FORMAT_BY_EXT[ext];
      if (!format) continue;

      const original = fs.readFileSync(file, "utf8");
      const specId = passingSpecs.get(file);
      const declared = specId === undefined ? original : declarePage(original, specId);
      // Cheap fast-path: every entry Doc Detective fills names it, so a file
      // without the literal "doc-detective" has nothing to update.
      if (!declared.includes(VERIFIED_TOOL)) continue;
      const content = applyVerification(declared, format, {
        today,
        version,
        resolve: (check) => resolveVerifiedId(results, check),
        onUnknown: (check) =>
          log(config, "warning", `verified-by check '${check}' in ${file} matches no test or spec; skipping.`),
        onSkipped: (line, reason) =>
          log(config, "warning", `Skipping the meta statement at ${file}:${line}: ${reason}.`),
      });
      if (content !== original) writeFileAtomic(file, content);
    } catch (error: any) {
      log(config, "warning", `Failed to update verified-by entries in ${file}: ${error?.message ?? error}`);
    }
  }
}

// A `test` statement with `testId` added to its options, in its own comment
// form, or undefined when its options aren't absent or one JSON object, the
// only shapes it can edit without re-serializing the author's statement.
function withTestId(statement: string, id: string): string | undefined {
  const m = /^([\s\S]*?\btest\b)([\s\S]*?)(\s*(?:-->|\*\/\}|\)|\?>))$/.exec(statement);
  if (!m) return undefined;
  const [, head, options, close] = m;
  const field = `"testId": ${JSON.stringify(id)}`;
  if (options.trim() === "") return `${head} {${field}}${close}`;
  try {
    const parsed = JSON.parse(options);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || "testId" in parsed) return undefined;
  } catch {
    return undefined;
  }
  const open = options.indexOf("{");
  const rest = options.slice(open + 1).trimStart();
  return `${head}${options.slice(0, open + 1)}${field}${rest.startsWith("}") ? "" : ", "}${rest}${close}`;
}

// Whether `statement` sets `id` as its testId (`"testId": "id"`, `testId: id`,
// or `testId="id"`), not merely mentions it, or a longer id that starts with it.
function setsTestId(statement: string, id: string): boolean {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`testId["']?\\s*[:=]\\s*["']?${escaped}(?=["'\\s,}>)]|$)`).test(statement);
}

// A `meta` statement declaring `checks` for Doc Detective, in the format's
// comment form, or undefined when the payload can't be written in that form.
function declaringStatement(format: string, ext: string, checks: string[]): string | undefined {
  const payload = JSON.stringify({ "verified-by": checks.map((check) => ({ tool: "doc-detective", check })) });
  if (format === "dita") return `<?manni meta ${payload}?>`;
  if (format === "asciidoc") return payload.includes(")") ? undefined : `// (meta ${payload})`;
  return ext === "mdx" ? `{/* meta ${payload} */}` : `<!-- meta ${payload} -->`;
}

// Badge-anchored test verification: `badge: true` on an inline `test` statement, resolved by report-carried (contentPath, location.line) — no authored testId. See ADR 01141.
// With `init` (`verification.write: true`), a passing inline test whose testId
// is authored (written in its own test statement; a generated one never is) gets a `meta`
// statement declaring it above its statement and badge, unless one already
// does. The verification write-back then fills and pins it. See ADR 01140.
// A statement is independent of the badge: a test without `badge: true`
// still gets one.
function applyBadgeAnchoredTests({ config, results, init = false }: { config: any; results: any; init?: boolean }): void {
  if (!results || !Array.isArray(results.specs)) return;

  // contentPath -> statement line -> what that line gets. A badge sits on the
  // line above its test statement, so every badge-flagged test on one line,
  // including a routed revisit (goToTest) of the same test, shares one badge:
  // it passes only if every one of them passed. With `init`, `checks` holds
  // each test id on the line, its result merged the same way, and its test
  // statement's span: an id written inside that span was authored.
  type LineWork = { badge?: string; checks: Map<string, { result: string; start: number; end: number }> };
  const byFile = new Map<string, Map<number, LineWork>>();
  const merge = (prev: string | undefined, next: string) => (prev === undefined || prev === "PASS" ? next : prev);
  for (const spec of results.specs) {
    for (const test of spec?.tests || []) {
      if (test?.badge !== true && !init) continue;
      if (!test?.contentPath) continue;
      if (!test?.location?.line) {
        if (test.badge === true) {
          log(
            config,
            "warning",
            `Test '${test.testId ?? "(unnamed)"}' in ${test.contentPath} has \`badge: true\` but no location — badges only apply to tests detected from an inline test statement, not JSON/YAML spec tests; skipping.`
          );
        }
        continue;
      }
      // A test from an included file has its statement in that file (ADR 01212).
      const file = test.location.file ?? test.contentPath;
      const byLine = byFile.get(file) || new Map<number, LineWork>();
      const work: LineWork = byLine.get(test.location.line) || { checks: new Map() };
      if (test.badge === true) work.badge = merge(work.badge, test.result);
      if (init && typeof test.testId === "string") {
        const { startIndex: start = 0, endIndex: end = 0 } = test.location;
        const result = merge(work.checks.get(test.testId)?.result, test.result);
        work.checks.set(test.testId, { result, start, end });
      }
      byLine.set(test.location.line, work);
      byFile.set(file, byLine);
    }
  }

  const today = verifiedDate();
  for (const [file, byLine] of byFile) {
    try {
      if (!fs.existsSync(file)) continue;
      const ext = (file.split(".").pop() || "").toLowerCase();
      const format = VERIFIED_FORMAT_BY_EXT[ext];
      if (!format) continue;

      const original = fs.readFileSync(file, "utf8");
      const eol = original.includes("\r\n") ? "\r\n" : "\n";
      const lines = original.split(/\r?\n/);
      const body = VERIFIED_IMG_BODY[format] || VERIFIED_IMG_BODY.markdown;
      const existingImgRe = new RegExp(`^([ \\t]*)(?:${body})[ \\t]*$`);
      // A check some statement in the file already declares. Reading `original`,
      // not `lines`, is deliberate: a goToTest revisit reruns the same test and
      // reports its location, so one id reaches one line. Two authored tests
      // sharing an id on different lines each get their own statement.
      const declared = (id: string) =>
        new RegExp(`"check"\\s*:\\s*${JSON.stringify(id).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(original);
      let changed = false;

      // Bottom-to-top so an insertion doesn't shift indices still to process.
      for (const [line, work] of [...byLine].sort((a, b) => b[0] - a[0])) {
        let li = line - 1; // 0-indexed into `lines`: the test statement
        if (li < 0 || li >= lines.length) continue; // stale location vs. current file
        const indent = (lines[li].match(/^[ \t]*/) || [""])[0];

        // Freeze a passing test's generated id: write it into the test's own
        // statement, where it counts as authored from then on. A generated id
        // changes whenever its test does, so a statement naming it would break.
        // Right to left, so two statements on one line keep their positions. A
        // statement can span lines; adding the id never adds one, so every
        // line index this pass still uses stays valid.
        const frozen = new Set<string>();
        for (const [id, c] of [...work.checks].sort((a, b) => b[1].start - a[1].start)) {
          const text = original.slice(c.start, c.end).replace(/\r\n/g, "\n");
          if (c.result !== "PASS" || setsTestId(text, id)) continue;
          const span = text.split("\n").length;
          const block = lines.slice(li, li + span).join("\n");
          const at = block.indexOf(text);
          const next = at === -1 ? undefined : withTestId(text, id);
          if (next === undefined) {
            log(
              config,
              "warning",
              `Can't freeze the generated testId '${id}' in ${file}: its test statement's options aren't absent or one JSON object. Add a testId to the statement by hand.`
            );
            continue;
          }
          lines.splice(li, span, ...(block.slice(0, at) + next + block.slice(at + text.length)).split("\n"));
          frozen.add(id);
          changed = true;
        }

        // Non-pass: leave the existing badge to age.
        if (work.badge === "PASS") {
          const img = shieldsBadge(format, today);
          const existing = li > 0 ? lines[li - 1].match(existingImgRe) : null;
          if (existing) {
            if (lines[li - 1] !== `${existing[1]}${img}`) {
              lines[li - 1] = `${existing[1]}${img}`;
              changed = true;
            }
          } else {
            lines.splice(li, 0, `${indent}${img}`);
            li++;
            changed = true;
          }
        }

        const checks = [...work.checks]
          .filter(
            ([id, c]) =>
              c.result === "PASS" && (frozen.has(id) || setsTestId(original.slice(c.start, c.end), id)) && !declared(id)
          )
          .map(([id]) => id);
        const statement = checks.length > 0 ? declaringStatement(format, ext, checks) : undefined;
        if (checks.length > 0 && !statement) {
          log(
            config,
            "warning",
            `Can't declare ${checks.map((c) => `'${c}'`).join(", ")} in ${file}: an AsciiDoc \`// ( )\` statement ends at the first ")", so no statement can name it. Rename the testId without ")".`
          );
        }
        if (statement) {
          const top = li > 0 && existingImgRe.test(lines[li - 1]) ? li - 1 : li;
          lines.splice(top, 0, `${format === "asciidoc" ? "" : indent}${statement}`);
          changed = true;
        }
      }

      if (changed) writeFileAtomic(file, lines.join(eol));
    } catch (error: any) {
      log(
        config,
        "warning",
        `Failed to update badge-anchored tests in ${file}: ${error?.message ?? error}`
      );
    }
  }
}

// Filesystem-safe instant token, matching the `doc-detective debug` dump's
// file naming (`debug-<timestamp>`): an ISO-8601 string with the `:` and `.`
// (illegal/awkward in filenames, notably on Windows) replaced by `-`, e.g.
// `2026-06-14T16-18-00-113Z`. Millisecond precision keeps per-run folders
// distinct; the run-folder caller still suffixes on the rare same-ms clash.
function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

// Memoize one timestamp per run on the config object so every URL-referenced
// screenshot in a single run lands in the same folder.
function getOrInitRunTimestamp(config: any): string {
  if (!config) return timestamp();
  if (!config.__runTimestamp) {
    config.__runTimestamp = timestamp();
  }
  return config.__runTimestamp;
}

// The folder a report lands in, given the run's `outputDir` or a report path. A
// report extension always means a file, so `--output-dir results.json` puts
// junit.xml beside it instead of making a folder where another reporter is writing
// the file (reporters run concurrently). Anything else is checked on disk: a folder
// is used as is, a file's folder is used, and a missing path is treated as a folder.
// So a dotted folder name (`reports.v1`) stays a folder. Always absolute.
function reportOutputDir(output: any): string {
  const resolved = path.resolve(String(output ?? ".") || ".");
  if (/\.(json|html?|xml|md)$/i.test(resolved)) return path.dirname(resolved);
  try {
    return fs.statSync(resolved).isDirectory() ? resolved : path.dirname(resolved);
  } catch {
    return resolved;
  }
}

// Per-run artifact directory: `<output>/.doc-detective/runs/<runId>/`, where
// runId is the run timestamp — plus an ordinal suffix (`-2`, `-3`, …) on the
// rare same-millisecond collision, so the effective runId stamped in the
// report can carry that suffix. `runs/` is the REST-style collection segment;
// nested resources (specs/tests/contexts) hang off the run folder. Memoized on
// the config object so auto screenshots and the runFolder reporter all land in
// the same folder for the duration of a run. If `config.output` points at a
// report file (reporters accept `.json`/`.html` paths), the run folder is
// created next to it.
//
// When `create` is true, creation is atomic (non-recursive mkdir, EEXIST →
// ordinal suffix) so two runs starting in the same millisecond each reserve
// their own folder instead of silently merging artifacts. `create: false`
// only resolves and memoizes the path without touching disk — used by runs
// that won't write any artifacts (see runArchivesArtifacts / runSpecs). Any
// run that *does* write reserves the folder atomically on its first call here,
// so the non-atomic memoized branch below is never the one racing.
function getRunOutputDir(
  config: any,
  { create = true }: { create?: boolean } = {}
): string {
  if (config?.__runOutputDir) {
    // The path was decided (and, if a writer asked, atomically reserved) on a
    // prior call. A recursive mkdir here is safe: either the folder already
    // exists, or this is the first writer after a non-writing run deferred
    // creation — in which case nothing else is racing this path.
    if (create) fs.mkdirSync(config.__runOutputDir, { recursive: true });
    return config.__runOutputDir;
  }
  // Coerce defensively: a programmatic caller could hand us a non-string
  // output (e.g. a PathLike), and the extension check / path ops below assume
  // a string. Mirrors the String() coercion in runFolderReporter.
  const base = reportOutputDir(config?.outputDir ?? config?.output);
  const runsRoot = path.resolve(base, ".doc-detective", "runs");
  const runId = getOrInitRunTimestamp(config);
  let dir = path.join(runsRoot, runId);
  // create: false just resolves and memoizes the path — no folder is left on
  // disk. A run that neither archives results (runFolder reporter) nor writes
  // auto screenshots has nothing to put here, so creating it would only leave
  // an empty `.doc-detective/runs/<id>/` behind. The eager-creation branch
  // below still runs for the writers, and a later create:true call (via the
  // memoized branch above) materializes the folder if a write does occur.
  if (create) {
    fs.mkdirSync(runsRoot, { recursive: true });
    let suffix = 2;
    // Non-recursive mkdir is the reservation: it throws EEXIST if another
    // process already claimed the name, closing the check-then-create race an
    // existsSync loop would leave open.
    for (;;) {
      try {
        fs.mkdirSync(dir);
        break;
      } catch (error: any) {
        if (error?.code !== "EEXIST") throw error;
        dir = path.join(runsRoot, `${runId}-${suffix++}`);
      }
    }
  }
  if (config) config.__runOutputDir = dir;
  return dir;
}

// Whether a run will write anything into its per-run artifact folder
// (`<output>/.doc-detective/runs/<id>/`). The folder holds runFolder reporter
// archives, autoScreenshot images, and autoRecord videos, so when none is
// active the runner skips creating it (see runSpecs) instead of leaving an
// empty folder behind.
//
// autoScreenshot and autoRecord can be set globally on the config or per
// spec/test, and unset means on (ADR 01177). When the resolved `specs` are
// available, resolve each exactly as resolveAutoScreenshot/resolveAutoRecord
// do — `test ?? spec ?? config`, test > spec > config — for *each* selected
// test; anything but `false` counts as on, so only a run where every test
// turns both off skips the folder. Without specs (programmatic/early
// callers), fall back to the global flags. While either is on, the
// runFolder reporter runs even when `reporters` leaves it out (outputResults).
//
// The reporter gate mirrors outputResults *exactly* so the gate never reserves
// a folder the reporter won't write to (which would leave it empty). Like
// outputResults: a `reporters` array is the override, and an empty one means
// none, as when `--json` replaces the only reporter; otherwise the default set
// (`["terminal", "json", "runFolder"]`) applies; tokens are matched
// verbatim (no trimming — outputResults doesn't trim, so a padded `" runFolder "`
// runs no reporter); the `runFolder` shorthand matches case-insensitively (its
// switch lowercases) and the internal `runFolderReporter` key matches verbatim
// (its default branch passes the token straight to the reporters map);
// non-string (e.g. function) reporters are not the runFolder reporter.
// Whether any step is a `checkFile` `download` check (ADR 01231).
function stepsCheckDownloads(steps: any): boolean {
  return Array.isArray(steps) && steps.some((step: any) => step?.checkFile?.download !== undefined);
}

function runArchivesArtifacts(config: any = {}, specs: any[] = []): boolean {
  const list = Array.isArray(specs) ? specs : [];
  if (list.length > 0) {
    // autoScreenshot images and autoRecord videos both land in the run folder.
    // Resolve each exactly as resolveAutoScreenshot/resolveAutoRecord do
    // (test > spec > config) per selected test, so a per-test `false` that
    // overrides a global `true` is respected.
    const writesArtifact = list.some((spec: any) =>
      (spec?.tests ?? []).some(
        (test: any) =>
          (test?.autoScreenshot ??
            spec?.autoScreenshot ??
            config?.autoScreenshot) !== false ||
          (test?.autoRecord ?? spec?.autoRecord ?? config?.autoRecord) !== false
      )
    );
    if (writesArtifact) return true;
    // Downloads land in the run folder too (ADR 01231).
    const checksDownload = list.some((spec: any) =>
      (spec?.tests ?? []).some(
        (test: any) =>
          stepsCheckDownloads(test?.steps) ||
          (test?.contexts ?? []).some((context: any) => stepsCheckDownloads(context?.steps))
      )
    );
    if (checksDownload) return true;
  } else if (config?.autoScreenshot !== false || config?.autoRecord !== false) {
    return true;
  }
  const active =
    Array.isArray(config?.reporters) ? config.reporters : ["terminal", "json", "runFolder"];
  return active.some(
    (reporter: any) =>
      typeof reporter === "string" &&
      (reporter.toLowerCase() === "runfolder" ||
        reporter === "runFolderReporter")
  );
}

// Shells a runShell step can execute through. `cmd` and `powershell` are
// Windows-only; `bash` is the default everywhere and resolves to Git Bash on
// Windows (lazy-installed into the cache when absent).
type ShellName = "bash" | "cmd" | "powershell";

// Resolve which shell a runShell step runs in. Precedence mirrors
// resolveAutoScreenshot / resolveAutoRecord: an unset level defers down the
// chain (step > config > built-in `bash`). The config-level default is also
// declared in config_v3 (`shell`, default `bash`); the step schema
// deliberately has NO default so an unset step can defer here.
function resolveShellName({
  config,
  step,
}: { config?: any; step?: any } = {}): ShellName {
  return step?.runShell?.shell ?? config?.shell ?? "bash";
}

// Injectable seams so unit tests can exercise every platform branch without
// touching the real OS or triggering a real Git Bash install.
interface ResolveShellDeps {
  platform?: string;
  env?: Record<string, string | undefined>;
  cacheDir?: string;
  resolveWindowsBash?: (options?: { cacheDir?: string }) => Promise<string>;
  probePosixBash?: () => Promise<boolean>;
}

// Memoized "is bash runnable on this POSIX system" probe. POSIX only
// guarantees /bin/sh; minimal images (Alpine/BusyBox, debian-slim) may lack
// bash entirely, and without this check the spawn's ENOENT surfaces as a
// meaningless "exit code null" step failure. One probe per process — the
// answer can't change mid-run.
let posixBashProbe: Promise<boolean> | undefined;
function defaultProbePosixBash(): Promise<boolean> {
  if (!posixBashProbe) {
    posixBashProbe = new Promise<boolean>((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn("bash", ["--version"]);
      } catch {
        resolve(false);
        return;
      }
      child.on("error", () => resolve(false));
      child.on("close", (code) => resolve(code === 0));
    });
  }
  return posixBashProbe;
}

// Map a shell name to the executable `spawn`'s `shell` option should use.
// Throws (with an actionable message) for Windows-only shells off Windows and
// when Git Bash can't be resolved or installed on Windows; runShell converts
// the throw into a FAILed step.
async function resolveShellExecutable(
  shellName: string,
  deps: ResolveShellDeps = {}
): Promise<string> {
  const platform = deps.platform ?? process.platform;
  const env = deps.env ?? process.env;
  switch (shellName) {
    case "bash": {
      if (platform === "win32") {
        // Git Bash, never `System32\bash.exe` (the WSL launcher).
        const resolveBash = deps.resolveWindowsBash ?? defaultResolveWindowsBash;
        return await resolveBash({ cacheDir: deps.cacheDir });
      }
      // POSIX: let spawn's PATH lookup find bash (macOS ships it in /bin,
      // Linux distros vary between /bin and /usr/bin) — but verify it exists
      // first so a bash-less minimal image gets an actionable error instead
      // of a swallowed ENOENT and a cryptic exit-code failure.
      const probe = deps.probePosixBash ?? defaultProbePosixBash;
      if (!(await probe())) {
        throw new Error(
          "The default `bash` shell isn't available on this system. Install bash (e.g. `apk add bash` on Alpine, `apt-get install bash` on Debian slim images) to run shell steps."
        );
      }
      return "bash";
    }
    case "cmd": {
      if (platform !== "win32") {
        throw new Error(
          "The `cmd` shell is only supported on Windows. Use `bash` (the default) or gate the step with `runOn`."
        );
      }
      return env.ComSpec || "cmd.exe";
    }
    case "powershell": {
      if (platform !== "win32") {
        throw new Error(
          "The `powershell` shell is only supported on Windows. Use `bash` (the default) or gate the step with `runOn`."
        );
      }
      return "powershell.exe";
    }
    default:
      // Schema-validated steps can't reach this; guards programmatic callers.
      throw new Error(
        `Unsupported shell: ${shellName}. Supported shells: bash, cmd, powershell.`
      );
  }
}

// A command's environment with `extra` merged over `base` (process.env when
// absent). A PATH in `extra` goes first on the base's PATH, under the base's
// own PATH key, so a toolchain leads PATH on Windows too (ADR 01260).
function mergeSpawnEnv(
  base: Record<string, string | undefined> | undefined,
  extra: Record<string, string> | undefined
): Record<string, string | undefined> | undefined {
  if (!extra) return base;
  const env: Record<string, string | undefined> = { ...(base ?? process.env) };
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  for (const [key, value] of Object.entries(extra)) {
    if (key.toUpperCase() !== "PATH") env[key] = value;
    else env[pathKey] = env[pathKey] ? `${value}${path.delimiter}${env[pathKey]}` : value;
  }
  return env;
}

// On Windows, a bash resolved to an absolute path may be a bare MinGit
// install from the cache, which (unlike full Git for Windows' `bin\bash.exe`
// wrapper) does NOT put its own `usr/bin` on PATH — so `echo x | grep x`
// would die with `grep: command not found`. Prepending the bash binary's own
// directory to the child's PATH restores the expected toolbox (grep, sed,
// awk, …) and is harmless for a full Git install. Returns undefined when no
// adjustment is needed (non-Windows, non-bash shells, bare PATH lookups).
function shellSpawnEnv(
  shellExecutable: string | undefined,
  deps: {
    platform?: string;
    env?: Record<string, string | undefined>;
  } = {}
): Record<string, string | undefined> | undefined {
  const platform = deps.platform ?? process.platform;
  const env = deps.env ?? process.env;
  if (platform !== "win32" || !shellExecutable) return undefined;
  if (!/bash(\.exe)?$/i.test(shellExecutable)) return undefined;
  // shellExecutable is always a Windows-style path on this branch (only ever
  // reached for the win32 platform), regardless of which OS actually runs
  // this code (unit tests exercise it from any CI runner). Force
  // `path.win32` rather than the ambient `path` module, which resolves
  // POSIX semantics on non-Windows hosts and silently mis-parses backslash
  // paths (`path.dirname` on a separator-less-under-POSIX string returns
  // "."). On real Windows execution `path.win32 === path`, so production
  // behavior is unchanged.
  const dir = path.win32.dirname(shellExecutable);
  // A bare `bash` PATH lookup has nothing to prepend.
  if (!path.win32.isAbsolute(dir)) return undefined;
  // Windows env vars are case-insensitive; preserve whichever casing exists.
  const pathKey =
    Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "Path";
  const existing = env[pathKey];
  return {
    ...env,
    // No trailing delimiter (an empty PATH segment) when PATH was unset.
    [pathKey]: existing ? `${dir}${path.win32.delimiter}${existing}` : dir,
  };
}

// Perform a native command in the current working directory.
/**
 * Executes a command in a child process using the `spawn` function from the `child_process` module.
 * @param {string} cmd - The command to execute.
 * @param {string[]} args - The arguments to pass to the command.
 * @param {object} options - The options for the command execution.
 * @param {boolean} options.workingDirectory - Directory in which to execute the command.
 * @param {boolean} options.debug - Whether to enable debug mode.
 * @returns {Promise<object>} A promise that resolves to an object containing the stdout, stderr, and exit code of the command.
 */
async function spawnCommand(cmd: string, args: string[] = [], options: any = {}) {
  // Set spawnOptions based on OS. `options.shell` (a resolved shell
  // executable from resolveShellExecutable) overrides the platform default so
  // runShell's `shell` field reaches the spawn; internal probes that don't
  // pass it keep the historical `shell: true` behavior.
  const spawnOptions: any = {
    shell: options.shell || true,
  };
  if (process.platform === "win32") {
    spawnOptions.windowsHide = true;
  }
  if (options.cwd) {
    spawnOptions.cwd = options.cwd;
  }
  const shellEnv = mergeSpawnEnv(shellSpawnEnv(options.shell), options.env);
  if (shellEnv) spawnOptions.env = shellEnv;
  // On POSIX, a command with a timeout gets its own process group, so the
  // timeout can stop every process in it, even ones whose shell has already
  // exited. That group doesn't get a terminal's Ctrl-C, so SIGINT and SIGTERM
  // stop it through onTimedSignal().
  const groupKill = process.platform !== "win32" && options.timeout > 0;
  if (groupKill) spawnOptions.detached = true;

  // `shell: true` is intentional and by design (see spawnBackgroundCommand for
  // the full rationale). `spawnCommand` runs the exact shell command an author
  // writes in a test spec (`runShell`, `runCode`'s shell backend) or a fixed
  // internal probe (`dita --version`, the Safari version probe) — pipes, `&&`,
  // globbing, and redirection are the FEATURE, not an injection sink. The
  // command string is author-controlled test content, never untrusted external
  // input, so switching to an arg-array / execFile form would break the
  // contract. CodeQL "unsafe shell command" here is acknowledged and dismissed
  // as won't-fix / by design.
  const runCommand = spawn(cmd, args, spawnOptions);
  // A process that never started still closes, with a negative errno as its code.
  let spawnError: Error | undefined;
  runCommand.on("error", (error) => {
    spawnError = error;
  });

  // Set up exit code promise BEFORE consuming streams to avoid race condition
  const exitCodePromise = new Promise((resolve) => {
    runCommand.on("close", resolve);
  });

  // `options.timeout` (ms): stop the command and everything it started, so a
  // timed-out command can't keep running past its step. The shell is the
  // direct child, so killing only it would leave its children behind.
  const groupPid = groupKill ? runCommand.pid : undefined;
  if (groupPid) trackTimedGroup(groupPid);
  let timedOut = false;
  const timer =
    options.timeout > 0
      ? setTimeout(() => {
          timedOut = true;
          // Then close our ends of the pipes, so a process that escaped and
          // still holds them can't keep the step waiting.
          const closePipes = () => {
            runCommand.stdout?.destroy();
            runCommand.stderr?.destroy();
          };
          if (groupPid) {
            killGroup(groupPid);
            closePipes();
          } else if (runCommand.pid) {
            // Limitation: Windows has no process groups here, so a child whose
            // shell already exited isn't found. A job object would catch it.
            treeKill(runCommand.pid, "SIGKILL", closePipes);
          } else closePipes();
        }, options.timeout)
      : undefined;
  // On close, not after the awaits below, so a stream error can't leave the
  // group tracked and the signal listeners installed.
  exitCodePromise.then(() => {
    clearTimeout(timer);
    if (groupPid) untrackTimedGroup(groupPid);
  });

  // Capture stdout and stderr concurrently to avoid deadlock
  let stdout = "";
  let stderr = "";
  const stdoutPromise = (async () => {
    for await (const chunk of runCommand.stdout) {
      stdout += chunk;
      if (options.debug) console.log(chunk.toString());
    }
  })();
  const stderrPromise = (async () => {
    for await (const chunk of runCommand.stderr) {
      stderr += chunk;
      if (options.debug) console.log(chunk.toString());
    }
  })();
  // A pipe destroyed on timeout ends its loop with a premature-close error.
  // Any other error still throws.
  await Promise.all([stdoutPromise, stderrPromise].map((p) =>
      p.catch((error) => {
        const destroyed =
          error?.code === "ERR_STREAM_PREMATURE_CLOSE" ||
          error?.code === "ERR_STREAM_DESTROYED";
        if (!(timedOut && destroyed)) throw error;
      })
    )
  );
  // Remove trailing newlines
  stdout = stdout.replace(/\n$/, "");
  stderr = stderr.replace(/\n$/, "");

  // Capture exit code
  const exitCode = await exitCodePromise;

  return { stdout, stderr, exitCode, spawnError, timedOut };
}

// Process groups of POSIX commands that spawnCommand is running with a timeout.
const timedGroups = new Set<number>();

function killGroup(pid: number) {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // The group is already gone.
  }
}

// Stops every command spawnCommand is running with a timeout. Their process
// groups don't get a terminal's Ctrl-C, so SIGINT and SIGTERM stop them here,
// whoever called spawnCommand.
function stopTimedCommands() {
  for (const pid of timedGroups) killGroup(pid);
  timedGroups.clear();
  process.removeListener("SIGINT", onTimedSignal);
  process.removeListener("SIGTERM", onTimedSignal);
}

function trackTimedGroup(pid: number) {
  if (timedGroups.size === 0) {
    process.on("SIGINT", onTimedSignal);
    process.on("SIGTERM", onTimedSignal);
  }
  timedGroups.add(pid);
}

function untrackTimedGroup(pid: number) {
  timedGroups.delete(pid);
  if (timedGroups.size === 0) {
    process.removeListener("SIGINT", onTimedSignal);
    process.removeListener("SIGTERM", onTimedSignal);
  }
}

function onTimedSignal(signal: NodeJS.Signals) {
  stopTimedCommands();
  // A listener replaces the signal's default exit, so raise it again when no
  // other listener (such as runSpecs' interrupt handler) handles it.
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
}

async function inContainer() {
  if (process.env.IN_CONTAINER === "true") return true;
  if (process.platform === "linux") {
    const result = await spawnCommand(
      `grep -sq "docker\|lxc\|kubepods" /proc/1/cgroup`
    );
    if (result.exitCode === 0) return true;
  }
  return false;
}

/**
 * Calculates the fractional difference between two strings using Levenshtein distance.
 * @param {string} text1 - First string to compare
 * @param {string} text2 - Second string to compare
 * @returns {number} Fractional difference between 0 and 1, where 0 means identical
 *                   and 1 means completely different. Compare against maxVariation
 *                   thresholds directly (e.g., 0.1 for 10% tolerance).
 */
function calculateFractionalDifference(text1: string, text2: string) {
  const distance = llevenshteinDistance(text1, text2);
  const maxLength = Math.max(text1.length, text2.length);
  if (maxLength === 0) return 0; // Both strings are empty
  const fractionalDiff = distance / maxLength;
  return fractionalDiff;
}

/**
 * Serialize the value returned by a browser script into a string for assertion
 * and snapshotting. Strings pass through unchanged; other primitives and `null`
 * go through `String(value)` (preserving `NaN`/`Infinity`/`BigInt`, which JSON
 * would coerce or throw on); objects and arrays are JSON-serialized, falling
 * back to `String(value)` for circular or otherwise unserializable structures
 * so the result is always a usable string.
 *
 * @param {unknown} value - The raw return value from `driver.execute`.
 * @returns {string} A string representation suitable for substring/regex
 *                   matching and writing to a snapshot file.
 */
function serializeBrowserResult(value: unknown): string {
  if (typeof value === "string") return value;
  // Primitives (number, boolean, bigint, symbol, undefined) and null go through
  // String(): it preserves values like NaN/Infinity/BigInt that JSON.stringify
  // would coerce to "null", drop to undefined, or throw on.
  if (value === null || typeof value !== "object") return String(value);
  // Objects and arrays serialize to JSON, falling back to String() for
  // circular or otherwise unserializable structures.
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : json;
  } catch {
    return String(value);
  }
}

/**
 * Test whether a serialized value contains the expected output. Mirrors the
 * `runShell`/`runCode` `stdio` matching contract: when `expected` starts and
 * ends with `/`, the inner text is treated as a regular expression; otherwise
 * it's a plain substring match.
 *
 * @param {string} serialized - The serialized script result.
 * @param {string} expected - Expected content; a `/pattern/` regex or a literal substring.
 * @returns {boolean} `true` when the expected content is found.
 */
function matchesExpectedOutput(serialized: string, expected: string): boolean {
  if (expected.startsWith("/") && expected.endsWith("/")) {
    try {
      const regex = new RegExp(expected.slice(1, -1));
      return regex.test(serialized);
    } catch {
      // Malformed regex pattern — treat as a normal mismatch instead of
      // letting the SyntaxError abort the step.
      return false;
    }
  }
  return serialized.includes(expected);
}

function llevenshteinDistance(s: string, t: string) {
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const arr: number[][] = [];

  for (let i = 0; i <= t.length; i++) {
    arr[i] = [i];
  }

  for (let j = 0; j <= s.length; j++) {
    arr[0][j] = j;
  }

  for (let i = 1; i <= t.length; i++) {
    for (let j = 1; j <= s.length; j++) {
      arr[i][j] = Math.min(
        arr[i - 1][j] + 1, // deletion
        arr[i][j - 1] + 1, // insertion
        arr[i - 1][j - 1] + (s[j - 1] === t[i - 1] ? 0 : 1) // substitution
      );
    }
  }

  return arr[t.length][s.length];
}
