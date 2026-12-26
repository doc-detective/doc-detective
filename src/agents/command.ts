import { Command, Option } from "commander";
import { addGlobalOptions, cliArgv, commaList, splitList } from "../cliOptions.js";

export interface InstallAgentsArgv {
  agent?: string[];
  scope?: "project" | "global";
  force: boolean;
  yes: boolean;
  "dry-run": boolean;
  dryRun?: boolean;
}

async function installAgentsHandler(argv: any): Promise<void> {
  // Lazy-load so unrelated subcommands don't pay the import cost.
  const { runInstallAgents } = await import("./runner.js");
  const { createPrompts } = await import("./prompts.js");
  const { makeLogger, pickLogLevel } = await import("../runtime/installCommand.js");
  let reports;
  try {
    reports = await runInstallAgents(argv, {
      // With --json, stdout holds the JSON document and nothing else, so
      // prompts and log lines go to stderr.
      prompts: createPrompts(argv.json ? { output: process.stderr } : {}),
      // Honor --quiet/--log-level/--debug like the other install subcommands.
      logger: makeLogger(pickLogLevel(argv), Boolean(argv.json)),
    });
  } catch (err: any) {
    // A partial failure still carries the reports of the installs that
    // completed; print them before the error makes the CLI exit nonzero.
    if (argv.json && Array.isArray(err?.reports)) console.log(JSON.stringify(err.reports, null, 2));
    throw err;
  }
  if (argv.json) console.log(JSON.stringify(reports, null, 2));
}

const AGENT_GROUP = "Agent options:";

// `handler` is replaceable for tests.
export function buildInstallAgentsCommand(
  handler: (argv: any) => Promise<void> | void = installAgentsHandler
): Command {
  return addGlobalOptions(new Command("agents"))
    .addOption(
      new Option(
        "--agent <ids>",
        "Install for these agents, comma-separated: claude, copilot, gemini, codex, qwen, opencode"
      )
        .argParser(commaList())
        .helpGroup(AGENT_GROUP)
    )
    .addOption(
      new Option(
        "--scope <scope>",
        "Install for this project or for your user: project or global"
      )
        .choices(["project", "global"])
        .helpGroup(AGENT_GROUP)
    )
    .addOption(new Option("-y, --yes", "Don't prompt; needs --agent and --scope").helpGroup(AGENT_GROUP))
    .addOption(new Option("-f, --force", "Reinstall even if up to date").helpGroup(AGENT_GROUP))
    .addOption(new Option("-n, --dry-run", "Show what would happen without doing it").helpGroup(AGENT_GROUP))
    .action(async (_options, command: Command) => {
      const argv = cliArgv(command);
      if (typeof argv.agent === "string") {
        argv.agent = splitList(argv.agent);
      }
      await handler(argv);
    });
}
