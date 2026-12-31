import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import type {
  AgentAdapter,
  DetectionResult,
  InstallOptions,
  InstallReport,
  InstallState,
  ProbeOptions,
  Scope,
} from "../types.js";
import { PROBE_TIMEOUT_MS, safeSpawn, type SpawnOptions } from "../spawn-helper.js";
import { AGENT_TOOLS_REF, agentToolsRawUrl } from "../fetcher.js";

export interface RunResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface CopilotCliDeps {
  run: (cmd: string, args: string[], opts?: SpawnOptions) => Promise<RunResult>;
  existsSync: (p: string) => boolean;
  readFileSync: (p: string, encoding?: BufferEncoding) => string;
  homedir: () => string;
  fetchLatestVersion: () => Promise<string | undefined>;
}

const MARKETPLACE_NAME = "doc-detective";
const MARKETPLACE_REPO = "doc-detective/agent-tools";
const PLUGIN_NAME = "doc-detective";
const PLUGIN_KEY = `${PLUGIN_NAME}@${MARKETPLACE_NAME}`;
const LATEST_PLUGIN_JSON_URL = agentToolsRawUrl("plugins/doc-detective/.claude-plugin/plugin.json");

export function defaultCopilotCliDeps(): CopilotCliDeps {
  return {
    run: (cmd, args, opts) => safeSpawn(cmd, args, opts),
    existsSync: fs.existsSync,
    readFileSync: (p, enc = "utf8") => fs.readFileSync(p, enc),
    homedir: os.homedir,
    fetchLatestVersion: async () => {
      /* c8 ignore start - real network GET to GitHub raw content; no injectable
       * seam at this exact spot (this closure IS the seam other tests inject
       * a fake for). Exercising it would require a live network peer, which
       * would make the suite flaky/non-hermetic per ADR 01017. */
      const response = await (await import("axios")).default.get(LATEST_PLUGIN_JSON_URL, {
        timeout: 5000,
        responseType: "json",
      });
      const version = response?.data?.version;
      return typeof version === "string" ? version : undefined;
      /* c8 ignore stop */
    },
  };
}

export class CopilotCliAdapter implements AgentAdapter {
  readonly id = "copilot";
  readonly displayName = "GitHub Copilot CLI";
  private deps: CopilotCliDeps;

  constructor(deps: CopilotCliDeps = defaultCopilotCliDeps()) {
    this.deps = deps;
  }

  supportsScopes(): Scope[] {
    // Copilot CLI's `plugin install` has no --scope flag — always user-global.
    return ["global"];
  }

  async detect(probe: ProbeOptions = {}): Promise<DetectionResult> {
    const copilotHome = path.join(this.deps.homedir(), ".copilot");

    let onPath = false;
    let version: string | undefined;
    try {
      const result = await this.deps.run("copilot", ["--version"], { timeoutMs: probe.timeoutMs ?? PROBE_TIMEOUT_MS });
      if (result.exitCode === 0 && result.stdout.trim()) {
        onPath = true;
        version = result.stdout.trim();
      }
    } catch {
      // Binary absent — fall through.
    }

    const configPaths: { global?: string; project?: string } = {};
    if (this.deps.existsSync(copilotHome)) configPaths.global = copilotHome;

    const present = onPath || !!configPaths.global;
    const notes: string[] = [];
    if (!onPath && configPaths.global) {
      notes.push(
        "`copilot` not on PATH but ~/.copilot exists; install requires the binary — run `npm install -g @github/copilot`."
      );
    }
    return {
      present,
      onPath,
      version,
      configPaths,
      notes: notes.length ? notes : undefined,
    };
  }

  async getInstallState(_scope: Scope, probe: ProbeOptions = {}): Promise<InstallState> {
    const base = await this.queryLocalInstallState();
    if (!base.installed || probe.checkLatest === false) return base;
    return this.enrichWithLatest(base);
  }

  private pluginJsonPath(): string {
    // Copilot CLI nests the plugin manifest under `.claude-plugin/` inside
    // the installed plugin directory (verified on disk; the Claude-plugin
    // format requires a `.claude-plugin/plugin.json` manifest).
    return path.join(
      this.deps.homedir(),
      ".copilot",
      "installed-plugins",
      MARKETPLACE_NAME,
      PLUGIN_NAME,
      ".claude-plugin",
      "plugin.json"
    );
  }

  private async queryLocalInstallState(): Promise<InstallState> {
    const manifestPath = this.pluginJsonPath();
    if (!this.deps.existsSync(manifestPath)) return { installed: false };
    try {
      const raw = this.deps.readFileSync(manifestPath, "utf8");
      const parsed = JSON.parse(raw);
      if (typeof parsed?.version === "string") {
        return { installed: true, installedVersion: parsed.version };
      }
      return { installed: true };
    } catch {
      return { installed: false };
    }
  }

  private async enrichWithLatest(state: InstallState): Promise<InstallState> {
    let latestVersion: string | undefined;
    try {
      latestVersion = await this.deps.fetchLatestVersion();
    } catch {
      latestVersion = undefined;
    }
    if (!latestVersion) {
      return { ...state, latestVersion: undefined, upToDate: undefined };
    }
    const upToDate =
      state.installedVersion !== undefined
        ? state.installedVersion === latestVersion
        : undefined;
    return { ...state, latestVersion, upToDate };
  }

  async install(opts: InstallOptions): Promise<InstallReport> {
    const base = await this.queryLocalInstallState();
    const enriched = base.installed ? await this.enrichWithLatest(base) : base;

    const isInstalled = enriched.installed;
    const isUpToDate = enriched.upToDate === true;

    if (isInstalled && isUpToDate && !opts.force) {
      return {
        adapterId: this.id,
        scope: opts.scope,
        action: "already-up-to-date",
        installedVersion: enriched.installedVersion,
      };
    }

    type Cmd = [string, ...string[]];
    // A `bestEffort` step logs a warning when it fails instead of throwing.
    type Step = { argv: Cmd; bestEffort?: boolean };
    // `owner/repo#ref` pins the marketplace to agent-tools' ref (ADR 01164).
    const addMarketplace: Cmd = [
      "copilot",
      "plugin",
      "marketplace",
      "add",
      `${MARKETPLACE_REPO}#${AGENT_TOOLS_REF}`,
    ];
    const steps: Step[] = isInstalled
      ? [
          // Re-add first so an install made before the ref pin moves to it.
          // Best effort: a failed re-add never blocks the update below.
          { argv: addMarketplace, bestEffort: true },
          { argv: ["copilot", "plugin", "update", PLUGIN_KEY] },
        ]
      : [{ argv: addMarketplace }, { argv: ["copilot", "plugin", "install", PLUGIN_KEY] }];

    if (opts.dryRun) {
      for (const { argv } of steps) {
        opts.logger(`[dry-run] would run: ${argv.join(" ")}`, "info");
      }
      return {
        adapterId: this.id,
        scope: opts.scope,
        action: "dry-run",
        installedVersion: enriched.installedVersion,
      };
    }

    const warnSkipped = (detail: string) =>
      opts.logger(
        `Couldn't re-add the \`doc-detective\` marketplace at \`${AGENT_TOOLS_REF}\` (${detail}). Updating it as is.`,
        "warning"
      );
    for (const { argv: [cmd, ...args], bestEffort } of steps) {
      opts.logger(`Running: ${cmd} ${args.join(" ")}`, "debug");
      let result: RunResult;
      try {
        result = await this.deps.run(cmd, args);
      } catch (err) {
        if (bestEffort) {
          warnSkipped((err as any)?.message ?? String(err));
          continue;
        }
        // ENOENT from safeSpawn = binary missing. Surface an actionable
        // install hint rather than the raw spawn error.
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code === "ENOENT") {
          throw new Error(
            "Couldn't find GitHub Copilot CLI: it isn't installed or isn't on your `PATH`. Run `npm install -g @github/copilot` (then `copilot login`) and re-run `install agents`."
          );
        }
        throw err;
      }
      if (result.stdout) opts.logger(result.stdout, "debug");
      if (result.exitCode !== 0) {
        // Copilot sometimes prints auth/login hints to stdout with empty
        // stderr, so classify on the combined output — otherwise the
        // actionable `copilot login` hint gets swallowed and the user sees
        // a generic "exited with code 1" instead.
        const output = [result.stderr, result.stdout].filter(Boolean).join("\n");
        const msg = output || `exit code ${result.exitCode}`;
        if (bestEffort) {
          warnSkipped(msg);
          continue;
        }
        if (/auth|login|token|unauthori[sz]ed/i.test(msg)) {
          throw new Error(
            `Couldn't use GitHub Copilot CLI: it's not authenticated. Run \`copilot login\` and re-run \`install agents\`. Copilot said: ${msg.trim().replace(/\.$/, "")}.`
          );
        }
        throw new Error(
          `Couldn't run \`${cmd} ${args.join(" ")}\`: it exited with code ${result.exitCode}: ${msg.trim().replace(/\.$/, "")}.`
        );
      }
    }

    // Prefer the network-fetched latest (authoritative post-install); fall
    // back to a fresh read of ~/.copilot/installed-plugins/…/plugin.json,
    // then to the pre-install state. Same pattern as the Qwen adapter — keeps
    // the install report accurate when `fetchLatestVersion()` failed.
    const postInstall = await this.queryLocalInstallState();
    const installedVersion =
      enriched.latestVersion ??
      postInstall.installedVersion ??
      enriched.installedVersion;

    let action: InstallReport["action"];
    if (opts.force && isInstalled && isUpToDate) action = "forced";
    else if (isInstalled) action = "updated";
    else action = "installed";

    return {
      adapterId: this.id,
      scope: opts.scope,
      action,
      installedVersion,
    };
  }
}

export const copilotCliAdapter: AgentAdapter = new CopilotCliAdapter();
