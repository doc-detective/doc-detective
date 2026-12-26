import type { AgentAdapter, InstallReport, LogLevel, Scope } from "./types.js";
import { listAdapters } from "./registry.js";
import { isInteractive } from "../cliOutput.js";
import type { InstallAgentsArgv } from "./command.js";

export interface RunnerDeps {
  adapters?: AgentAdapter[];
  prompts?: {
    pickAgents: (available: AgentAdapter[]) => Promise<string[]>;
    pickScope: (supported: Scope[]) => Promise<Scope>;
  };
  logger?: (message: string, level?: LogLevel) => void;
  isTTY?: () => boolean;
}

// The CLI passes a level-aware logger; this fallback just keeps debug lines out.
const defaultLogger = (msg: string, level: LogLevel = "info") => {
  if (level === "debug") return;
  if (level === "error") console.error(msg);
  else console.log(msg);
};

export async function runInstallAgents(
  argv: InstallAgentsArgv,
  deps: RunnerDeps = {}
): Promise<InstallReport[]> {
  const adapters = deps.adapters ?? listAdapters();
  const logger = deps.logger ?? defaultLogger;
  const isTTY = deps.isTTY ?? (() => isInteractive());

  const dryRun = argv["dry-run"] === true;

  // --yes requires explicit --agent and --scope; no prompts.
  if (argv.yes) {
    if (!argv.agent || argv.agent.length === 0) {
      throw new Error(
        "Couldn't install agents: `--yes` needs at least one `--agent`, such as `--agent claude`."
      );
    }
    if (!argv.scope) {
      throw new Error("Couldn't install agents: `--yes` needs `--scope project` or `--scope global`.");
    }
  }

  // Fail before detection, which can take seconds, when there's no way to ask.
  if (!isTTY() && (!argv.agent || argv.agent.length === 0)) {
    throw new Error(
      "Couldn't prompt for agents: this terminal isn't interactive. Pass `--agent` with a comma-separated list, such as `--agent claude,copilot`."
    );
  }

  // Resolve which agents to target.
  const targeted = await resolveTargetAgents(argv, adapters, {
    isTTY: isTTY(),
    prompts: deps.prompts,
    logger,
  });
  if (targeted.length === 0) {
    return [];
  }

  // Resolve scope.
  const scope = await resolveScope(argv, targeted, {
    isTTY: isTTY(),
    prompts: deps.prompts,
  });

  // Install each in order; collect reports. When an adapter doesn't support
  // the requested scope, degrade to its nearest supported scope and attach a
  // note to the report so callers see the divergence. Each install() is
  // isolated so one adapter's failure doesn't prevent the remaining adapters
  // from getting a chance — otherwise the user who said "install into these
  // three" would lose the last two when the first one errors.
  const reports: InstallReport[] = [];
  const failures: { adapter: AgentAdapter; error: unknown }[] = [];
  for (const adapter of targeted) {
    const effective = effectiveScopeFor(adapter, scope);
    if (effective.degraded) {
      logger(
        `${adapter.displayName} doesn't support the \`${scope}\` scope, so Doc Detective is installing it as \`${effective.scope}\`.`,
        "warning"
      );
    }
    logger(`\n→ ${adapter.displayName} (${adapter.id}) — scope: ${effective.scope}`, "info");
    try {
      const report = await adapter.install({
        scope: effective.scope,
        force: Boolean(argv.force),
        dryRun,
        logger,
      });
      const finalReport = effective.degraded
        ? {
            ...report,
            notes: [
              ...(report.notes ?? []),
              `${adapter.displayName} doesn't support the \`${scope}\` scope, so Doc Detective installed it as \`${effective.scope}\`.`,
            ],
          }
        : report;
      reports.push(finalReport);
      logger(summarizeReport(finalReport), "info");
    } catch (err) {
      failures.push({ adapter, error: err });
      const message = err instanceof Error ? err.message : String(err);
      logger(`  Couldn't install for ${adapter.displayName}: ${message.replace(/\.$/, "")}.`, "error");
    }
  }
  if (failures.length > 0) {
    const names = failures.map((f) => f.adapter.displayName).join(", ");
    // Throw so the CLI exits nonzero and the postinstall prompt's retry hint
    // fires. The adapters that succeeded ride along as `reports`, so --json
    // can still print them.
    throw Object.assign(new Error(`Couldn't install for these agents: ${names}.`), { reports });
  }
  return reports;
}

/**
 * Resolve the effective scope an adapter will actually receive. If the desired
 * scope is supported, pass it through. Otherwise, degrade to the adapter's
 * first supported scope and flag that we did.
 */
function effectiveScopeFor(
  adapter: AgentAdapter,
  desired: Scope
): { scope: Scope; degraded: boolean } {
  const supported = adapter.supportsScopes();
  if (supported.includes(desired)) return { scope: desired, degraded: false };
  return { scope: supported[0], degraded: true };
}

async function resolveTargetAgents(
  argv: InstallAgentsArgv,
  adapters: AgentAdapter[],
  ctx: { isTTY: boolean; prompts?: RunnerDeps["prompts"]; logger: (m: string, l?: LogLevel) => void }
): Promise<AgentAdapter[]> {
  if (argv.agent && argv.agent.length > 0) {
    const chosen: AgentAdapter[] = [];
    const seen = new Set<string>();
    for (const id of argv.agent) {
      // Preserve first-seen order but drop duplicates — `--agent codex --agent codex`
      // should run one install, not two.
      if (seen.has(id)) continue;
      seen.add(id);
      const match = adapters.find((a) => a.id === id);
      if (!match) {
        const known = adapters.map((a) => `\`${a.id}\``).join(", ");
        throw new Error(`Couldn't find the agent \`${id}\`. Use one of ${known}.`);
      }
      chosen.push(match);
    }
    return chosen;
  }

  // No --agent: run detection across all adapters and prompt the user with the
  // ones that reported present.
  const detections = await Promise.all(
    adapters.map(async (a) => ({ adapter: a, result: await a.detect() }))
  );
  const detected = detections.filter((d) => d.result.present).map((d) => d.adapter);
  if (detected.length === 0) {
    ctx.logger(
      "Couldn't find a supported coding agent on this machine. Install one, such as Claude Code, and re-run.",
      "info"
    );
    return [];
  }

  if (!ctx.isTTY) {
    throw new Error(
      "Couldn't prompt for agents: this terminal isn't interactive. Pass `--agent` with a comma-separated list, such as `--agent claude,copilot`."
    );
  }
  if (!ctx.prompts) {
    throw new Error("Couldn't prompt for agents: no prompts implementation is available. Pass `--agent`.");
  }
  const selectedIds = await ctx.prompts.pickAgents(detected);
  return detected.filter((a) => selectedIds.includes(a.id));
}

async function resolveScope(
  argv: InstallAgentsArgv,
  targeted: AgentAdapter[],
  ctx: { isTTY: boolean; prompts?: RunnerDeps["prompts"] }
): Promise<Scope> {
  if (argv.scope === "project" || argv.scope === "global") {
    return argv.scope;
  }
  // Intersect the supported-scope sets across all chosen adapters. Seed with
  // the first adapter's supported scopes (not `[]`) so that an empty running
  // intersection stays empty — otherwise the next adapter would re-seed it.
  const [first, ...rest] = targeted;
  const intersection = rest.reduce<Scope[]>(
    (acc, a) => acc.filter((s) => a.supportsScopes().includes(s)),
    first.supportsScopes()
  );
  // If no scope is common to every chosen adapter, pick "global" as a
  // sensible default and let each adapter degrade via effectiveScopeFor().
  if (intersection.length === 0) return "global";
  if (intersection.length === 1) return intersection[0];
  if (!ctx.isTTY) {
    throw new Error(
      "Couldn't prompt for a scope: this terminal isn't interactive. Pass `--scope project` or `--scope global`."
    );
  }
  if (!ctx.prompts) {
    throw new Error("Couldn't prompt for a scope: no prompts implementation is available. Pass `--scope project` or `--scope global`.");
  }
  return ctx.prompts.pickScope(intersection);
}

function summarizeReport(r: InstallReport): string {
  const ver = r.installedVersion ? ` @ ${r.installedVersion}` : "";
  switch (r.action) {
    case "installed":
      return `  installed${ver}`;
    case "updated":
      return `  updated${ver}`;
    case "already-up-to-date":
      return `  already up to date${ver}`;
    case "forced":
      return `  forced reinstall${ver}`;
    case "dry-run":
      return `  dry-run (no changes)`;
    case "fallback":
      return `  wrote settings.json fallback${ver}`;
    default:
      return `  ${r.action}${ver}`;
  }
}
