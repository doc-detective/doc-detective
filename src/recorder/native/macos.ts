// macOS app and iOS simulator recording (ADR 01281): runs the built Swift
// helper (see macosBuild.ts) and streams its JSON-line events. The helper does
// the filtering; this side only parses, as windows.ts does.
import { spawn as nodeSpawn } from "node:child_process";
import readline from "node:readline";

import type { MacosErrorCode, MacosHelperEvent } from "./events.js";

export type MacosTarget =
  | { app: string }
  | { simulator: string; deviceSize: { width: number; height: number } };

export interface MacosCapture {
  /** Resolves on the helper's `ready`; rejects if it fails first. */
  ready: Promise<void>;
  pause(): void;
  resume(): void;
  /**
   * Asks the helper to exit, kills it once it has written nothing for `stopTimeoutMs`, and
   * resolves once it's gone. A helper still writing queued events is draining, not hung.
   */
  stop(): Promise<void>;
}

const CODES: MacosErrorCode[] = ["accessibility", "input-monitoring", "no-display", "no-simulator-window"];

/** The recorder's message for a helper start failure (ADR 01281's table). */
export function macosFailureMessage(code: MacosErrorCode, { app, device }: { app?: string; device?: string }): string {
  const grant = (name: string) =>
    `Couldn't record \`${app}\`: macOS ${name} permission isn't granted. Open System Settings → Privacy & Security → ${name}, enable the app that runs Doc Detective, then restart it and rerun.`;
  switch (code) {
    case "accessibility":
      return grant("Accessibility");
    case "input-monitoring":
      return grant("Input Monitoring");
    case "no-display":
      return `Couldn't record \`${app}\`: recording an app needs a display, and none is available.`;
    case "no-simulator-window":
      return `Couldn't record on \`${device}\`: its Simulator window isn't open. Open it with \`open -a Simulator\`, then rerun.`;
  }
}

/**
 * Starts the helper at `binary` and sends it `target`. Every event goes to
 * `onEvent`. A crash, an early exit, a spawn failure, or the helper's own
 * `error` (with its `code`) arrives as exactly one final `{ event: "error" }`;
 * a requested `stop()` and the exit after `closed` emit nothing more.
 */
export function startMacosCapture({
  binary,
  target,
  onEvent,
  spawn = nodeSpawn as any,
  stopTimeoutMs = 15000,
}: {
  binary: string;
  target: MacosTarget;
  onEvent: (event: MacosHelperEvent) => void;
  spawn?: typeof nodeSpawn;
  stopTimeoutMs?: number;
}): MacosCapture {
  // Its own child, never through `open`: macOS then grants Accessibility and Input Monitoring
  // to the terminal or IDE that runs Doc Detective, and a rebuilt helper keeps that grant.
  const child = spawn(binary, [], { stdio: ["pipe", "pipe", "ignore"] });
  let stopping = false;
  let closed = false;
  let gone = false;
  let failed = false;
  let isReady = false;
  let resolveReady!: () => void;
  let rejectReady!: (e: Error) => void;
  const ready = new Promise<void>((res, rej) => ((resolveReady = res), (rejectReady = rej)));
  ready.catch(() => {}); // callers that only use onEvent shouldn't see an unhandled rejection
  let resolveGone!: () => void;
  const exited = new Promise<void>((res) => (resolveGone = res));

  const fail = (message: string, code?: MacosErrorCode) => {
    if (failed) return;
    failed = true;
    rejectReady(new Error(message));
    onEvent(code ? { event: "error", message, code } : { event: "error", message });
  };
  const send = (command: object) => {
    if (!gone && child.stdin?.writable) child.stdin.write(JSON.stringify(command) + "\n");
  };
  const end = () => {
    gone = true;
    resolveGone();
  };

  child.stdin?.on("error", () => {}); // EPIPE after a crash; the exit reports it
  let killTimer: NodeJS.Timeout | undefined;
  const armKill = () => {
    clearTimeout(killTimer);
    killTimer = setTimeout(() => child.kill(), stopTimeoutMs);
  };
  readline.createInterface({ input: child.stdout! }).on("line", (line) => {
    if (stopping && !gone) armKill();
    let event: any;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    if (!event || typeof event.event !== "string") return;
    if (event.event === "error")
      return fail(String(event.message), CODES.includes(event.code) ? event.code : undefined);
    if (event.event === "ready") (isReady = true), resolveReady();
    if (event.event === "closed") closed = true;
    onEvent(event);
  });
  child.on("error", () => {
    fail("Couldn't start the app recorder: the macOS helper didn't run.");
    end();
  });
  child.on("close", (code: number | null) => {
    if (!stopping && !closed)
      fail(
        isReady
          ? `Couldn't keep recording: the recorder exited with code ${code}.`
          : `Couldn't start the app recorder: it exited with code ${code}.`
      );
    end();
  });

  send({ command: "target", ...target });
  return {
    ready,
    pause: () => send({ command: "pause" }),
    resume: () => send({ command: "resume" }),
    stop: async () => {
      if (gone) return;
      stopping = true;
      send({ command: "stop" });
      child.stdin?.end();
      armKill();
      await exited;
      clearTimeout(killTimer);
    },
  };
}
