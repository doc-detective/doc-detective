// Windows app recording (ADR 01272): runs the PowerShell helper and streams
// its JSON-line events. The helper does the filtering; this side only parses.
import { spawn as nodeSpawn } from "node:child_process";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import type { HelperEvent, NativeElement } from "./events.js";

export type { HelperEvent };
export type HelperElement = NativeElement;

export const WINDOWS_HELPER = fileURLToPath(new URL("./windows-recorder.ps1", import.meta.url));

/** The helper's error when the session has no interactive desktop; it writes this exact text. */
export const NO_DESKTOP = "Couldn't find an interactive desktop.";

export interface WindowsCapture {
  /** Resolves on the helper's `ready`; rejects if it fails first. */
  ready: Promise<void>;
  /** Replaces the surface's top-level window handles. */
  setWindows(handles: number[]): void;
  pause(): void;
  resume(): void;
  /**
   * Asks the helper to exit, kills it once it has written nothing for `stopTimeoutMs`, and
   * resolves once it's gone. Stop queues behind the helper's pending events, so a helper still
   * writing them is draining, not hung.
   */
  stop(): Promise<void>;
}

/**
 * Starts the helper. Every event goes to `onEvent`. A crash, an early exit, or a
 * spawn failure arrives as exactly one final `{ event: "error" }` (the ADR's
 * "the recorder stopped" condition); a requested `stop()` emits nothing.
 */
export function startWindowsCapture({
  handles,
  onEvent,
  spawn = nodeSpawn as any,
  stopTimeoutMs = 15000,
}: {
  handles: number[];
  onEvent: (event: HelperEvent) => void;
  spawn?: typeof nodeSpawn;
  stopTimeoutMs?: number;
}): WindowsCapture {
  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", WINDOWS_HELPER],
    { stdio: ["pipe", "pipe", "ignore"], windowsHide: true },
  );
  let stopping = false;
  let gone = false;
  let failed = false;
  let isReady = false;
  let resolveReady!: () => void;
  let rejectReady!: (e: Error) => void;
  const ready = new Promise<void>((res, rej) => ((resolveReady = res), (rejectReady = rej)));
  ready.catch(() => {}); // callers that only use onEvent shouldn't see an unhandled rejection
  let resolveGone!: () => void;
  const exited = new Promise<void>((res) => (resolveGone = res));

  const fail = (message: string) => {
    if (failed) return;
    failed = true;
    rejectReady(new Error(message));
    onEvent({ event: "error", message });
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
    if (event.event === "error") return fail(String(event.message));
    if (event.event === "ready") (isReady = true), resolveReady();
    onEvent(event);
  });
  child.on("error", () => {
    fail("Couldn't start the app recorder: `powershell.exe` didn't run.");
    end();
  });
  child.on("close", (code: number | null) => {
    if (!stopping)
      fail(
        isReady
          ? `Couldn't keep recording: the recorder exited with code ${code}.`
          : `Couldn't start the app recorder: it exited with code ${code}.`
      );
    end();
  });

  send({ command: "windows", handles });
  return {
    ready,
    setWindows: (h) => send({ command: "windows", handles: h }),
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
