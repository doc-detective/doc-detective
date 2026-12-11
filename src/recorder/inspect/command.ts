import { Command, Option } from "commander";
import { addGlobalOptions, cliArgv } from "../../cliOptions.js";
import { platformOption } from "../command.js";

// The command's flags with the global ones written before `inspect` (`--json`, `--quiet`).
export function inspectArgv(url: string | undefined, command: Command): any {
  return { ...cliArgv(command), url };
}

// `doc-detective inspect [url]` finds elements on a page or app and builds a test from steps that pass (ADR 01271).
export function buildInspectCommand(): Command {
  return addGlobalOptions(new Command("inspect"))
    .argument("[url]", "Page to open in Chrome.")
    .description("Find elements on a web page or app, run steps on them, and save the steps that pass as a test.")
    .option("--app <app>", "App to start, as `startSurface`'s `app`: a path, AUMID, bundle ID, or package.")
    .option("--device <name>", "Android emulator to use, as `startSurface`'s `device.name`. Needs `--app`.")
    .addOption(platformOption())
    .addOption(
      new Option("-o, --output <file>", "File to save the test to. Must not exist yet.").default("inspection.spec.json")
    )
    .option(
      "--stdio",
      "Read requests on stdin and write results on stdout, one JSON object per line, with no window. Chrome runs headless.",
      false
    )
    /* c8 ignore start - thin lazy-load; runInspect is covered in test/inspect-command.test.js */
    .action(async (url: string | undefined, _options: unknown, command: Command) => {
      const { runInspect } = await import("./run.js");
      process.exitCode = await runInspect(inspectArgv(url, command));
    });
  /* c8 ignore stop */
}
