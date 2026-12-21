import { Command, Option } from "commander";
import { addGlobalOptions, cliArgv, commaList, REPORTER_NAMES } from "../cliOptions.js";

const GROUP = "Merge options:";
const grouped = (flags: string, description: string) => new Option(flags, description).helpGroup(GROUP);

// `doc-detective merge` combines a shard set's results into one (ADR 01276).
export function buildMergeCommand(): Command {
  return addGlobalOptions(new Command("merge"))
    .argument("<paths...>", "Results files or folders of them, from every shard of one run")
    .description("Merge the results of a sharded run into one result, after checking that every shard ran.")
    .addOption(grouped("-c, --config <file>", "Use this config file"))
    .addOption(grouped("-o, --output <file>", 'Write the merged results JSON here; "-" writes to stdout'))
    .addOption(grouped("--output-dir <dir>", "Write reports here [.]"))
    .addOption(
      grouped(
        "-r, --reporters <names>",
        "Use these, comma-separated: terminal, json, html, runFolder, junit, markdown, cucumber [terminal,runFolder]"
      ).argParser(commaList(REPORTER_NAMES))
    )
    .addOption(grouped("--fail-on <which>", "Exit 1 on any failure, or only on new ones [any]").choices(["any", "new"]))
    .addOption(grouped("--no-exit-on-fail", "Exit 0 even when tests fail"))
    /* c8 ignore start - thin lazy-load; covered end to end in test/cli-contract.test.js */
    .action(async (paths: string[], _options, command: Command) => {
      const { mergeHandler } = await import("./index.js");
      await mergeHandler(paths, cliArgv(command));
    });
  /* c8 ignore stop */
}
