// `doc-detective inspect [url]` (ADR 01271): open a page or app, pick elements,
// and keep the steps that pass. `--stdio` drives it headless over JSON lines;
// otherwise the Recorder window does, through the local server.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import type { InspectEngine } from "./engine.js";
import type { EditorServer } from "../server.js";
import { createInspectSession, existsMessage } from "./session.js";
import { runStdio } from "./stdio.js";
import { diag } from "../../cliOutput.js";
import { variablesNotice } from "../steps.js";

export interface InspectArgv {
  url?: string;
  app?: string;
  device?: string;
  platform?: string;
  output: string;
  stdio?: boolean;
  quiet?: boolean;
  json?: boolean;
}

interface InspectDeps {
  createEngine: (options: { headless: boolean; config?: any }) => Promise<InspectEngine>;
  stdin: Readable;
  stdout: Writable;
  // Where stray stdout writes go while `--stdio` owns stdout.
  stderr?: Writable;
  startEditor: (options: { output: string; inspect: any }) => Promise<Pick<EditorServer, "url" | "saved" | "close">>;
  // Opens the Recorder window at this URL; resolves to a function that closes it.
  openWindow: (url: string) => Promise<() => Promise<void>>;
  // Resolves on Enter; stops reading stdin when `signal` aborts.
  waitForEnter: (signal: AbortSignal) => Promise<void>;
  log: (message: string) => void;
  diag: (message: string) => void;
}

/* c8 ignore start - real Chrome, Appium, and stdin; exercised by the smoke and
   the cli/inspect fixtures. Unit tests inject fakes. */
const defaultDeps = (): InspectDeps => ({
  createEngine: async (options) => (await import("./engine.js")).createEngine(options),
  stdin: process.stdin,
  stdout: process.stdout,
  startEditor: async (options) => (await import("../server.js")).startEditorServer(options),
  openWindow: async (url) => {
    const { runner, cleanup } = await (await import("../../core/index.js")).getRunner({ headless: false });
    await runner.url(url);
    return cleanup;
  },
  waitForEnter: (signal) =>
    new Promise<void>((resolve) => {
      const rl = readline.createInterface({ input: process.stdin });
      signal.addEventListener("abort", () => rl.close(), { once: true });
      rl.once("line", () => {
        rl.close();
        resolve();
      });
    }),
  log: (message) => console.log(message),
  diag,
});
/* c8 ignore stop */

// `--app` with `--platform` and `--device`, as a `startSurface` value (ADR 01272).
function appSurface({ app, platform, device }: InspectArgv): any {
  if (platform) return { app, device: { platform, ...(device ? { name: device } : {}) } };
  return device ? { app, device } : { app };
}

export async function runInspect(args: InspectArgv, deps: InspectDeps = defaultDeps()): Promise<number> {
  const output = path.resolve(args.output);
  if (!args.app && (args.device !== undefined || args.platform !== undefined)) {
    deps.diag("Couldn't start inspecting: `--device` and `--platform` need `--app`.");
    return 2;
  }
  if (!args.url && !args.app && !args.stdio) {
    deps.diag("Couldn't start inspecting: give a URL or `--app`, or use `--stdio`.");
    return 2;
  }
  if (fs.existsSync(output)) {
    deps.diag(existsMessage(output));
    return 2;
  }

  // With --stdio, stdout carries the protocol only (ADR 01271). Anything else
  // that writes there, such as a just-in-time install's progress or a runner
  // log, goes to stderr until the session ends.
  const stdout = deps.stdout;
  const write = stdout.write;
  // Not a real stream: runStdio only calls `write`.
  const protocol = { write: (chunk: string) => write.call(stdout, chunk, "utf8") } as Writable;
  if (args.stdio) {
    const stderr = deps.stderr ?? process.stderr;
    stdout.write = ((...rest: any[]) => (stderr.write as any)(...rest)) as any;
  }
  try {
    return await inspect(args, deps, output, protocol);
  } finally {
    stdout.write = write;
  }
}

async function inspect(args: InspectArgv, deps: InspectDeps, output: string, protocol: Writable): Promise<number> {
  const engine = await deps.createEngine({
    headless: !!args.stdio,
    ...(args.quiet ? { config: { logLevel: "error" } } : {}),
  });
  const session = createInspectSession({ engine, output });
  let closeWindow: (() => Promise<void>) | undefined;
  let editor: Pick<EditorServer, "url" | "saved" | "close"> | undefined;
  try {
    const opening = [
      ...(args.url ? [() => session.open(args.url!)] : []),
      ...(args.app ? [() => session.handle({ op: "start", surface: appSurface(args) })] : []),
    ];
    for (const open of opening) {
      const response = await open();
      if (response.ok) continue;
      deps.diag(response.message);
      // With --stdio, the agent can still start a surface.
      if (!args.stdio) return 1;
    }

    if (args.stdio) {
      await runStdio({ session, input: deps.stdin, output: protocol });
      return 0;
    }

    editor = await deps.startEditor({ output, inspect: session });
    closeWindow = await deps.openWindow(editor.url);
    if (!args.quiet) deps.diag("Inspecting. Pick elements and add steps in the Recorder window, then save there.");
    const enter = new AbortController();
    const spec = await Promise.race([editor.saved, deps.waitForEnter(enter.signal).then(() => undefined)]).finally(() =>
      enter.abort()
    );
    const response = await session.handle({ op: "save", ...(spec ? { spec } : {}) });
    if (!response.ok) {
      deps.diag(response.message);
      return response.message === existsMessage(output) ? 2 : 1;
    }
    const { steps, variables } = response.result;
    deps.log(
      args.json
        ? JSON.stringify({ output, steps, variables })
        : `Saved ${steps} step${steps === 1 ? "" : "s"} to \`${output}\`. Run them with \`npx doc-detective run ${output}\`.`
    );
    // As record does (ADR 01272), even with --quiet: the test can't pass until these are set.
    const notice = variablesNotice(variables);
    if (notice) deps.diag(notice);
    return 0;
  } finally {
    await editor?.close();
    await closeWindow?.();
    await session.handle({ op: "close" });
  }
}
