// `doc-detective record --stdio` (ADR 01271, 01281): open a page or app
// headless, and let an agent build the test over JSON lines. `runRecording`
// checks the flags first.
import fs from "node:fs";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import type { InspectEngine } from "./engine.js";
import { createInspectSession, existsMessage, type OpenedTest } from "./session.js";
import { runStdio } from "./stdio.js";
import { savesOver, type OpenedSpec } from "../specFile.js";
import { diag } from "../../cliOutput.js";

export interface InspectArgv {
  url?: string;
  app?: string;
  device?: string;
  platform?: string;
  output: string;
  quiet?: boolean;
  // The `--input` spec and `--test`'s choice, read by runRecording (ADR 01284).
  opened?: OpenedTest;
}

interface InspectDeps {
  createEngine: (options: { headless: boolean; config?: any; opened?: OpenedSpec }) => Promise<InspectEngine>;
  stdin: Readable;
  stdout: Writable;
  // Where stray stdout writes go while `--stdio` owns stdout.
  stderr?: Writable;
  diag: (message: string) => void;
}

/* c8 ignore start - real Chrome, Appium, and stdin; exercised by the smoke and
   the cli/inspect fixtures. Unit tests inject fakes. */
const defaultDeps = (): InspectDeps => ({
  createEngine: async (options) => (await import("./engine.js")).createEngine(options),
  stdin: process.stdin,
  stdout: process.stdout,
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
  if (fs.existsSync(output) && !savesOver(args.opened, output)) {
    deps.diag(existsMessage(output));
    return 2;
  }

  // stdout carries the protocol only (ADR 01271). Anything else that writes
  // there, such as a just-in-time install's progress or a runner log, goes to
  // stderr until the session ends.
  const stdout = deps.stdout;
  const write = stdout.write;
  // Not a real stream: runStdio only calls `write`.
  const protocol = { write: (chunk: string) => write.call(stdout, chunk, "utf8") } as Writable;
  const stderr = deps.stderr ?? process.stderr;
  stdout.write = ((...rest: any[]) => (stderr.write as any)(...rest)) as any;
  try {
    const engine = await deps.createEngine({
      headless: true,
      ...(args.opened ? { opened: args.opened } : {}),
      ...(args.quiet ? { config: { logLevel: "error" } } : {}),
    });
    const session = createInspectSession({ engine, output, opened: args.opened });
    try {
      // A surface that can't start is reported, and the agent can still start one.
      if (args.url) {
        const response = await session.open(args.url);
        if (!response.ok) deps.diag(response.message);
      }
      if (args.app) {
        // An opened test has its own `startSurface`, so the app's isn't added.
        const response = await session.handle({ op: "start", surface: appSurface(args), add: !args.opened });
        if (!response.ok) deps.diag(response.message);
      }
      await runStdio({ session, input: deps.stdin, output: protocol });
      return 0;
    } finally {
      await session.handle({ op: "close" });
    }
  } finally {
    stdout.write = write;
  }
}
