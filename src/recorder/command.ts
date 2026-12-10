import { Command, Option } from "commander";
import { addGlobalOptions, cliArgv } from "../cliOptions.js";
import type { RecordArgv } from "./record.js";

// The command's options, with global flags written before `record` too.
export function recordArgv(url: string, command: Command): RecordArgv {
  return { ...(cliArgv(command) as any), url };
}

// `doc-detective record <url>` records browser interactions into a spec (ADR 01269).
export function buildRecordCommand(): Command {
  return addGlobalOptions(new Command("record"))
    .argument("<url>", "Page to start recording on.")
    .description("Record clicks and typing on a web page in Chrome, and save them as a test.")
    .addOption(
      new Option("-o, --output <file>", "File to save the recorded spec to. Must not exist yet.").default(
        "recording.spec.json"
      )
    )
    .option("-y, --yes", "Save every recorded step without the review checklist.", false)
    .option("--replay", "Run the saved spec right after recording.", false)
    .option("--no-editor", "Review the steps in the terminal checklist instead of the Recorder window.")
    /* c8 ignore start - thin lazy-load; runRecording is covered in test/recorder-command.test.js */
    .action(async (url: string, _options, command: Command) => {
      const { runRecording } = await import("./record.js");
      process.exitCode = await runRecording(recordArgv(url, command));
    });
  /* c8 ignore stop */
}
