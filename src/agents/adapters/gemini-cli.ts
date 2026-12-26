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

export interface GeminiCliDeps {
  run: (cmd: string, args: string[], opts?: SpawnOptions) => Promise<RunResult>;
  existsSync: (p: string) => boolean;
  readFileSync: (p: string, encoding?: BufferEncoding) => string;
  homedir: () => string;
  fetchLatestVersion: () => Promise<string | undefined>;
}

const EXTENSION_NAME = "doc-detective";
const GIT_SOURCE = "https://github.com/doc-detective/agent-tools.git";
const LATEST_MANIFEST_URL = agentToolsRawUrl("gemini-extension.json");

export function defaultGeminiCliDeps(): GeminiCliDeps {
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
      const response = await (await import("axios")).default.get(LATEST_MANIFEST_URL, {
        timeout: 5000,
        responseType: "json",
      });
      const version = response?.data?.version;
      return typeof version === "string" ? version : undefined;
      /* c8 ignore stop */
    },
  };
}

export class GeminiCliAdapter implements AgentAdapter {
  readonly id = "gemini";
  readonly displayName = "Gemini CLI";
  private deps: GeminiCliDeps;

  constructor(deps: GeminiCliDeps = defaultGeminiCliDeps()) {
    this.deps = deps;
  }

  supportsScopes(): Scope[] {
    // Gemini's `extensions install` has no --scope flag; extensions live in ~/.gemini.
    return ["global"];
  }

  async detect(probe: ProbeOptions = {}): Promise<DetectionResult> {
    const geminiHome = path.join(this.deps.homedir(), ".gemini");

    let onPath = false;
    let version: string | undefined;
    try {
      const result = await this.deps.run("gemini", ["--version"], { timeoutMs: probe.timeoutMs ?? PROBE_TIMEOUT_MS });
      if (result.exitCode === 0 && result.stdout.trim()) {
        onPath = true;
        version = result.stdout.trim();
      }
    } catch {
      // Binary absent — silent.
    }

    const configPaths: { global?: string; project?: string } = {};
    if (this.deps.existsSync(geminiHome)) configPaths.global = geminiHome;

    const present = onPath || !!configPaths.global;
    const notes: string[] = [];
    if (!onPath && configPaths.global) {
      notes.push("`gemini` isn't on your `PATH`; the install needs it. See https://github.com/google-gemini/gemini-cli for install options.");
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
    const base = await this.queryLocalInstallState(probe.timeoutMs);
    if (!base.installed || probe.checkLatest === false) return base;
    return this.enrichWithLatest(base);
  }

  private manifestPath(): string {
    return path.join(this.deps.homedir(), ".gemini", "extensions", EXTENSION_NAME, "gemini-extension.json");
  }

  private async queryLocalInstallState(timeoutMs = PROBE_TIMEOUT_MS): Promise<InstallState> {
    // Preferred: `gemini extensions list --output-format json`
    try {
      const result = await this.deps.run("gemini", ["extensions", "list", "--output-format", "json"], {
        timeoutMs,
      });
      if (result.exitCode === 0 && result.stdout.trim()) {
        try {
          const parsed = JSON.parse(result.stdout);
          if (Array.isArray(parsed)) {
            const entry = parsed.find((e) => e && typeof e === "object" && e.name === EXTENSION_NAME);
            if (entry) {
              const version = typeof entry.version === "string" ? entry.version : undefined;
              return { installed: true, installedVersion: version };
            }
            return { installed: false };
          }
          // Non-array (e.g. error object) — fall through to the filesystem fallback.
        } catch {
          // Unparseable JSON — fall through.
        }
      }
    } catch (err: any) {
      // A timed-out probe is unknown, not "CLI missing" (#1305).
      if (err?.code === "ETIMEDOUT") throw err;
      // CLI not available — fall through.
    }

    return this.readManifestState();
  }

  // The extension manifest on disk: the one install-state source that can't hang.
  private readManifestState(): InstallState {
    const manifestPath = this.manifestPath();
    if (!this.deps.existsSync(manifestPath)) return { installed: false };
    try {
      const parsed = JSON.parse(this.deps.readFileSync(manifestPath, "utf8"));
      return {
        installed: true,
        installedVersion: typeof parsed?.version === "string" ? parsed.version : undefined,
      };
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
    // `extensions update` takes no `--ref`. It replays the ref recorded at
    // install, so a pinned install stays on AGENT_TOOLS_REF (ADR 01164). Docs:
    // https://github.com/google-gemini/gemini-cli/blob/main/docs/extensions/releasing.md
    // An install made before the pin recorded no ref and follows the default branch.
    const commands: Cmd[] = isInstalled
      ? [["gemini", "extensions", "update", EXTENSION_NAME]]
      : [
          [
            "gemini", "extensions", "install", GIT_SOURCE,
            "--ref", AGENT_TOOLS_REF,
            "--auto-update", "--consent", "--skip-settings",
          ],
        ];

    if (opts.dryRun) {
      for (const cmd of commands) {
        opts.logger(`[dry-run] would run: ${cmd.join(" ")}`, "info");
      }
      return {
        adapterId: this.id,
        scope: opts.scope,
        action: "dry-run",
        installedVersion: enriched.installedVersion,
      };
    }

    for (const [cmd, ...args] of commands) {
      opts.logger(`Running: ${cmd} ${args.join(" ")}`, "debug");
      let result: RunResult;
      try {
        result = await this.deps.run(cmd, args);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code === "ENOENT") {
          throw new Error(
            "Couldn't find Gemini CLI: it isn't installed or isn't on your `PATH`. Run `npm install -g @google/gemini-cli` and re-run `install agents`."
          );
        }
        throw err;
      }
      if (result.stdout) opts.logger(result.stdout, "debug");
      if (result.exitCode !== 0) {
        throw new Error(
          `Couldn't run \`${cmd} ${args.join(" ")}\`: it exited with code ${result.exitCode}` +
            (result.stderr ? `: ${result.stderr.trim().replace(/\.$/, "")}` : "") +
            "."
        );
      }
    }

    // Re-read on-disk state post-install so the report reflects reality even
    // when the network probe failed or this was a fresh install (where
    // `enriched` was never enriched with latestVersion). Same pattern used by
    // the Qwen and Copilot adapters.
    // The install already succeeded: a slow re-query only costs the version.
    const postInstall = await this.queryLocalInstallState().catch((err: any) => {
      if (err?.code === "ETIMEDOUT") return this.readManifestState();
      throw err;
    });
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

export const geminiCliAdapter: AgentAdapter = new GeminiCliAdapter();
