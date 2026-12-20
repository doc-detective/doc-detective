// Guards for the `tty` spawn path (issue #501, ADR 01024).
//
// On Windows, `pty.spawn` can block the libuv event loop FOREVER inside a
// synchronous native call — no timer, log line, or step result ever fires
// again, and the run dies at an external timeout. The proven #501 mechanism
// was a mid-run JIT install pruning node-pty's files from the runtime cache
// while the module stayed loaded (see `ensurePtyBackendOnDisk`, the targeted
// fix, and ADR 01025 for the root fix); the same wedged-spawn symptom also
// exists upstream for other reasons (microsoft/node-pty #640/#532 — the
// native connect runs inline on the calling thread with no timeout).
//
// Two layers, ordered:
//
// 1. `ensurePtyBackendOnDisk` — the backend's files must physically exist
//    before any spawn; heals a pruned cache by force-reinstalling.
// 2. `probePtyAllocation` / `assertConptyAllocatable` — defense-in-depth for
//    wedges the disk check can't see. Because a wedged spawn blocks the event
//    loop, a same-thread `Promise.race([spawn, setTimeout])` can never fire;
//    the probe must run OFF the main thread, in a WORKER THREAD. A worker
//    shares this process's state (module tree, console attachment) where a
//    child process would not — a fresh process could report a false
//    "healthy". The probe spawns a throwaway ConPTY that exits immediately:
//
//      - it exits fast              → allocation works    → "healthy"
//      - the worker errors / can't
//        host the native addon      → probe inconclusive  → "inconclusive"
//      - no response within budget  → a wedged allocation → "wedged"
//
//    Only "wedged" (a genuine timeout) is treated as a reason to SKIP the
//    step. "inconclusive" falls through to the direct spawn, so a platform
//    where workers can't host node-pty behaves exactly as before — the happy
//    path can never regress; the watchdog only ever converts an
//    otherwise-infinite freeze into a bounded, observable outcome.

import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { packageRoot } from "../runtime/heavyDeps.js";

/** Default wall-clock budget for the ConPTY probe. A healthy allocation
 * returns in well under a second; 15s is generous headroom that still bounds
 * the freeze. The env override is deprecated (ADR 01318): core setConfig warns
 * when it's set, and the next major drops it. */
export const PTY_PROBE_TIMEOUT_MS =
  Number(process.env.DOC_DETECTIVE_PTY_PROBE_TIMEOUT_MS) || 15000;

export type PtyProbeOutcome = "healthy" | "inconclusive" | "wedged";

export interface PtyProbeResult {
  outcome: PtyProbeOutcome;
  /** Human-readable context for logs / the SKIP message. */
  detail?: string;
}

/** Minimal surface of a worker the probe drives. `node:worker_threads`'s
 * `Worker` satisfies it; tests inject a fake. */
export interface ProbeWorkerLike {
  on(event: "message", cb: (msg: any) => void): void;
  on(event: "error", cb: (err: any) => void): void;
  on(event: "exit", cb: (code: number) => void): void;
  terminate(): Promise<number> | void;
}

function defaultCreateWorker(data: { ptyModulePath: string }): ProbeWorkerLike {
  // The worker is built to dist/core/. Resolve it from the package root, not
  // this module's URL: the dist/index.cjs bundle sits one level shallower.
  // probePtyAllocation reports a throw here as inconclusive, with this message.
  const root = packageRoot();
  if (!root) throw new Error("doc-detective's package root not found, so the probe worker can't be located");
  const worker = path.join(root, "dist", "core", "ptyProbeWorker.js");
  return new Worker(worker, { workerData: data });
}

/**
 * Probe whether a new ConPTY can be allocated in this process without wedging.
 * Never rejects — every failure mode maps to an outcome the caller can act on.
 *
 * @param opts.ptyModulePath Absolute path to the node-pty backend the worker
 *   should load (resolved on the main thread; the worker can't run the async
 *   heavy-dep resolver itself).
 * @param opts.timeoutMs Budget before a non-responding probe is declared
 *   "wedged". Defaults to {@link PTY_PROBE_TIMEOUT_MS}.
 * @param opts.createWorker Injectable worker factory (tests).
 */
export function probePtyAllocation(opts: {
  ptyModulePath: string;
  timeoutMs?: number;
  createWorker?: (data: { ptyModulePath: string }) => ProbeWorkerLike;
}): Promise<PtyProbeResult> {
  const timeoutMs = opts.timeoutMs ?? PTY_PROBE_TIMEOUT_MS;
  const createWorker = opts.createWorker ?? defaultCreateWorker;

  let worker: ProbeWorkerLike;
  try {
    worker = createWorker({ ptyModulePath: opts.ptyModulePath });
  } catch (error: any) {
    // Couldn't even start a worker (workers disabled, out of threads). That's
    // not the freeze — never report "wedged" here; fall through to the direct
    // spawn.
    return Promise.resolve({
      outcome: "inconclusive",
      detail: `worker-unavailable: ${error?.message ?? error}`,
    });
  }

  return new Promise<PtyProbeResult>((resolve) => {
    let settled = false;
    const terminate = () => {
      // Fire-and-forget: a worker wedged in a synchronous native call may not
      // stop promptly, and the main thread must never block on it. A leaked
      // worker thread is reaped at process exit — strictly better than a frozen
      // run.
      try {
        Promise.resolve(worker.terminate()).catch(() => {});
      } catch {
        // terminate() may throw if the worker is already gone — ignore.
      }
    };
    const finish = (outcome: PtyProbeOutcome, detail?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ outcome, detail });
    };

    const timer = setTimeout(() => {
      // No verdict within budget == the #501 freeze signature.
      terminate();
      finish("wedged", `no response in ${timeoutMs}ms`);
    }, timeoutMs);
    // Don't let the watchdog timer itself keep the process alive.
    if (typeof (timer as any).unref === "function") (timer as any).unref();

    worker.on("message", (msg: any) => {
      terminate();
      if (msg && msg.ok === true) finish("healthy");
      else
        finish(
          "inconclusive",
          msg?.error ? String(msg.error) : "probe reported not-ok"
        );
    });
    worker.on("error", (err: any) => {
      // The worker threw (e.g. the native addon can't load in a worker). Not a
      // freeze — inconclusive, so the caller falls through to the direct spawn.
      finish("inconclusive", `worker-error: ${err?.message ?? err}`);
    });
    worker.on("exit", () => {
      // Exited without ever posting a verdict (load/spawn error path).
      finish("inconclusive", "worker exited without a result");
    });
  });
}

/**
 * Verify the PTY backend is PHYSICALLY on disk before any spawn, healing a
 * pruned install by force-reinstalling — issue #501's actual mechanism.
 *
 * A mid-run JIT `npm install` of another heavy dep used to prune node-pty's
 * files from the runtime cache while the module stayed loaded (the OS-locked
 * .node binary survives; the JS support files node-pty needs at spawn time do
 * not). The stale resolution + ESM caches then serve the in-memory module
 * without touching disk, and the next `pty.spawn` freezes the process inside
 * a native wait. So "the module loaded" is NOT sufficient — the resolved path
 * must exist on disk, and when it doesn't we reinstall (same paths → the
 * already-loaded module's support files are back) rather than proceed onto a
 * spawn we know can wedge. If the reinstall can't produce the files, throw
 * the `NODE_PTY_UNAVAILABLE`-tagged error so runShell degrades to SKIPPED.
 *
 * All collaborators are injectable for tests; `exists` defaults to
 * `fs.existsSync`.
 */
export async function ensurePtyBackendOnDisk(opts: {
  resolvePath: () => string | null;
  reinstall: () => Promise<void>;
  exists?: (p: string) => boolean;
}): Promise<string> {
  const exists = opts.exists ?? fs.existsSync;
  const first = opts.resolvePath();
  if (first && exists(first)) return first;
  try {
    await opts.reinstall();
  } catch (error: any) {
    const err: any = new Error(
      `The PTY backend's files are missing from the runtime cache (a JIT install of another dependency previously pruned them — doc-detective issue #501) and reinstalling failed: ${error?.message ?? error}.`
    );
    err.code = "NODE_PTY_UNAVAILABLE";
    throw err;
  }
  const healed = opts.resolvePath();
  if (healed && exists(healed)) return healed;
  const err: any = new Error(
    `The PTY backend's files are missing from the runtime cache (doc-detective issue #501) and didn't materialize after a reinstall.`
  );
  err.code = "NODE_PTY_UNAVAILABLE";
  throw err;
}

/**
 * Windows-only gate for the `tty` spawn path. Probes ConPTY allocation and, if
 * it is wedged (the #501 freeze signature), throws a `NODE_PTY_UNAVAILABLE`-
 * tagged error so the caller (runShell) degrades the step to SKIPPED instead of
 * hanging. Returns (no-op) on non-Windows, when no backend path resolved, or
 * when the probe is healthy/inconclusive — the caller then proceeds to the
 * direct spawn.
 *
 * `platform` and `probe` are injectable so the gate is unit-testable on any host.
 */
export async function assertConptyAllocatable(opts: {
  ptyModulePath: string | null | undefined;
  platform?: string;
  probe?: (o: { ptyModulePath: string }) => Promise<PtyProbeResult>;
}): Promise<void> {
  const platform = opts.platform ?? process.platform;
  if (platform !== "win32" || !opts.ptyModulePath) return;
  const probe = opts.probe ?? probePtyAllocation;
  const result = await probe({ ptyModulePath: opts.ptyModulePath });
  if (result.outcome === "wedged") {
    const err: any = new Error(
      `ConPTY allocation is wedged on this Windows environment (${result.detail}). This matches doc-detective issue #501: a native app-surface (NovaWindows) context in the same run can leave the console subsystem unable to allocate a new pseudo-terminal, which otherwise freezes the whole process.`
    );
    err.code = "NODE_PTY_UNAVAILABLE";
    throw err;
  }
}

/** WindowsPtyAgent methods that node-pty runs from deferred callbacks (exit
 * flush timer, connection timeout, conout worker) and that dereference
 * `_inSocket`. */
const ORPHAN_CLEANUP_METHODS = [
  "_cleanUpProcess",
  "_failPtyConnection",
  "_completePtyConnection",
];
const ORPHAN_GUARDED = Symbol.for("doc-detective.ptyOrphanGuard");

/**
 * node-pty's `WindowsPtyAgent` constructor assigns `_inSocket` last. When
 * `new net.Socket({ fd: conin })` throws there ("Unsupported fd type:
 * UNKNOWN"), `pty.spawn` throws, but the half-built agent's conout worker
 * still connects and runs the process, and its deferred cleanup later reads
 * `_inSocket` from a timer: an uncaught TypeError that kills the whole run.
 * The caller never gets a reference to that agent, so guard at the prototype:
 * an orphan (no `_inSocket`) is torn down instead of starting the command, and
 * any deferred cleanup it still runs gets a stub socket. A fully built agent
 * is untouched.
 */
export function guardOrphanedPtyAgentCleanup(proto: any): void {
  if (!proto || proto[ORPHAN_GUARDED]) return;
  for (const name of ORPHAN_CLEANUP_METHODS) {
    const original = proto[name];
    if (typeof original !== "function") continue;
    proto[name] = function (this: any, ...args: any[]) {
      const orphan = !this._inSocket;
      this._inSocket ??= { readable: false, destroy() {} };
      // `_completePtyConnection` is where node-pty starts the command. An
      // orphan must not start it: the caller already saw the spawn fail and
      // may retry it (ADR 01263). Tear the orphan down instead.
      if (orphan && name === "_completePtyConnection") {
        return this._failPtyConnection?.(
          new Error("Couldn't create the PTY.")
        );
      }
      return original.apply(this, args);
    };
  }
  proto[ORPHAN_GUARDED] = true;
}
