import { Command, Option } from "commander";
import { addGlobalOptions, cliArgv } from "../cliOptions.js";
import type { RecordArgv } from "./record.js";

// The command's options, with global flags written before `record` too.
export function recordArgv(url: string | undefined, command: Command): RecordArgv {
  return { ...(cliArgv(command) as any), url };
}

// `--platform` on `record` and `inspect` (ADR 01272): `startSurface`'s `device.platform`.
export const platformOption = () =>
  new Option("--platform <platform>", "Mobile platform for `--app`, as `startSurface`'s `device.platform`.").choices([
    "android",
    "ios",
  ]);

// `doc-detective record [url]` records browser interactions into a spec (ADR
// 01269), or a Windows or Android emulator app's with `--app` (ADR 01272).
export function buildRecordCommand(): Command {
  return addGlobalOptions(new Command("record"))
    .argument("[url]", "Page to start recording on.")
    .description("Record clicks and typing on a web page or in an app, and save them as a test.")
    .option(
      "--app <app>",
      "App to start and record, as `startSurface`'s `app`: a Windows path or AUMID, or an Android package with `--platform android`."
    )
    .option("--device <name>", "Android emulator to use, as `startSurface`'s `device.name`. Needs `--app`.")
    .addOption(platformOption())
    .addOption(
      new Option("-o, --output <file>", "File to save the recorded spec to. Must not exist yet.").default(
        "recording.spec.json"
      )
    )
    .option("-y, --yes", "Save every recorded step without the review checklist.", false)
    .option("--replay", "Run the saved spec right after recording.", false)
    .option("--no-editor", "Review the steps in the terminal checklist instead of the Recorder window.")
    .addHelpText("after", "\nAgents: `record` needs a person at the keyboard. Use\n`doc-detective inspect --stdio` instead.")
    /* c8 ignore start - thin lazy-load; runRecording is covered in test/recorder-command.test.js */
    .action(async (url: string | undefined, _options, command: Command) => {
      const { runRecording } = await import("./record.js");
      process.exitCode = await runRecording(recordArgv(url, command));
    });
  /* c8 ignore stop */
}
