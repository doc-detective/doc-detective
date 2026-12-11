// `doc-detective record <url>`: record clicks and typing in headed Chrome and
// save them as a spec (ADR 01269).
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { drainPage, buildSpec, preloadRecorder, checkLocators } from "./session.js";
import { diag, isInteractive } from "../cliOutput.js";
import { maskString } from "../core/masking.js";

export interface RecordArgv {
  url: string;
  output: string;
  yes?: boolean;
  replay?: boolean;
  quiet?: boolean;
  json?: boolean;
}

interface RecordDeps {
  getRunner: (options: any) => Promise<{ runner: any; cleanup: () => Promise<void> }>;
  waitForStop: (signal: AbortSignal) => Promise<void>;
  interactive: boolean;
  select?: (steps: any[]) => Promise<any[]>;
  replay?: (file: string, options: { json: boolean }) => Promise<number>;
  // Result on stdout; progress and errors on stderr.
  log: (message: string) => void;
  diag: (message: string) => void;
  pollMs?: number;
}

/**
 * Resolve on Enter, Ctrl+C, SIGTERM, or abort. Handling the signals keeps the
 * process alive long enough for the browser cleanup to run.
 */
export function waitForStop(signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    const rl = readline.createInterface({ input: process.stdin });
    const done = () => {
      rl.close();
      process.off("SIGINT", done);
      process.off("SIGTERM", done);
      resolve();
    };
    rl.once("line", done);
    process.once("SIGINT", done);
    process.once("SIGTERM", done);
    signal.addEventListener("abort", done);
  });
}

/* c8 ignore start - real Chrome, stdin, prompts, and a child run; exercised out of
   process by the cli/record.spec.json fixture. Unit tests inject fakes. */
const defaultDeps = (): RecordDeps => ({
  getRunner: async (options) => (await import("../core/index.js")).getRunner(options),
  waitForStop,
  // --no-input (DOC_DETECTIVE_NO_INPUT) skips the checklist like --yes.
  interactive: isInteractive() && Boolean(process.stdout.isTTY),
  select: async (steps) => {
    const { checkbox } = await import("@inquirer/prompts");
    return checkbox({
      message: "Steps to keep",
      pageSize: 20,
      choices: steps.map((step) => ({ name: JSON.stringify(step), value: step, checked: true })),
    });
  },
  replay: (file, { json }) =>
    new Promise((resolve) => {
      const bin = fileURLToPath(new URL("../../bin/doc-detective.js", import.meta.url));
      // With --json, stdout holds only the record result, so the run reports on stderr.
      const stdio: any = ["inherit", json ? process.stderr : "inherit", "inherit"];
      spawn(process.execPath, [bin, "run", file], { stdio }).on("close", (code) => resolve(code ?? 1));
    }),
  log: (message) => console.log(maskString(message)),
  diag,
});
/* c8 ignore stop */

// Whether the browser is gone (window closed, session ended).
async function browserClosed(runner: any): Promise<boolean> {
  try {
    return (await runner.getWindowHandles()).length === 0;
  } catch {
    return true;
  }
}

export async function runRecording(args: RecordArgv, deps: RecordDeps = defaultDeps()): Promise<number> {
  const output = path.resolve(args.output);
  const exists = () => {
    deps.diag(`Couldn't save the recording: \`${output}\` already exists. Choose another file with \`--output\`.`);
    return 2;
  };
  if (fs.existsSync(output)) return exists();

  const { runner, cleanup } = await deps.getRunner({ headless: false });
  const events: any[] = [];
  const stopReader = new AbortController();
  try {
    // Events a preloaded page sends over BiDi as they happen; the page's own
    // buffer is the fallback for pages the preload missed.
    const sent: any[] = [];
    const channel = await preloadRecorder(runner, (event) => sent.push(event));
    // The page may be gone by now, so locators it can't check keep the capture's choice.
    // Sent events are kept before the drain, so a failed drain can't lose them.
    const collect = async () => {
      const batch = sent.splice(0);
      events.push(...(await checkLocators(runner, batch).catch(() => batch)));
      events.push(...(await drainPage(runner)));
    };
    const LAST_STEPS =
      "Couldn't collect the last steps: the page didn't answer. The saved test may be missing them.";
    await runner.url(args.url);
    if (!args.quiet) {
      deps.diag("Recording. Click and type in Chrome, then press Enter here or close Chrome to stop.");
      if (!channel)
        deps.diag(
          "Couldn't open the event channel to Chrome, so a form that submits to another site may lose its last click."
        );
    }
    let stopped = false;
    let closed = false;
    deps.waitForStop(stopReader.signal).then(() => (stopped = true));
    while (!stopped) {
      try {
        await collect();
      } catch {
        // A page mid-navigation or showing a dialog can't run scripts; only a
        // closed browser ends the recording.
        if ((closed = await browserClosed(runner))) break;
      }
      await new Promise((r) => setTimeout(r, deps.pollMs ?? 250));
    }
    // Without the channel, a closed page's buffer is gone with it.
    if (closed && !channel) deps.diag(LAST_STEPS);
    if (stopped) {
      // A page mid-navigation answers shortly; give it a few tries.
      let collected = false;
      for (let attempt = 0; attempt < 5 && !collected; attempt++) {
        try {
          await collect();
          collected = true;
        } catch {
          await new Promise((r) => setTimeout(r, deps.pollMs ?? 250));
        }
      }
      if (!collected)
        deps.diag(LAST_STEPS);
    }
    // Events that arrived during the last collection get the same check. More
    // can arrive while it runs, so repeat until none are left.
    for (let round = 0; round < 5 && sent.length; round++) {
      const late = sent.splice(0);
      events.push(...(await checkLocators(runner, late).catch(() => late)));
    }
    // A page still sending after that: keep its events, unchecked, and say so.
    if (sent.length) {
      const n = sent.length;
      events.push(...sent.splice(0));
      if (!args.quiet)
        deps.diag(
          `Couldn't check the locators of the last ${n} step${n === 1 ? "" : "s"}: the page kept sending events. Check ${n === 1 ? "it" : "them"} before you run the test.`
        );
    }
  } finally {
    stopReader.abort();
    await cleanup();
  }

  const spec = buildSpec(events, args.url);
  let steps = spec.tests[0].steps;
  if (deps.interactive && !args.yes && deps.select && steps.length) steps = await deps.select(steps);
  if (!steps.length) {
    deps.diag("Couldn't save the recording: no steps were recorded.");
    return 1;
  }
  spec.tests[0].steps = steps;
  fs.mkdirSync(path.dirname(output), { recursive: true });
  try {
    // "wx": a file that appeared while recording is never overwritten.
    fs.writeFileSync(output, JSON.stringify(spec, null, 2) + "\n", { flag: "wx" });
  } catch (error: any) {
    if (error.code === "EEXIST") return exists();
    throw error;
  }
  deps.log(
    args.json
      ? JSON.stringify({ output, steps: steps.length })
      : `Saved ${steps.length} step${steps.length === 1 ? "" : "s"} to \`${output}\`. Run them with \`npx doc-detective run ${output}\`.`
  );
  if (args.replay && deps.replay) return deps.replay(output, { json: Boolean(args.json) });
  return 0;
}
