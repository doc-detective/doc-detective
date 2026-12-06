// `install languages`: get the toolchains runCode languages use ahead of a
// run (ADR 01260).

import { BUILT_IN_LANGUAGES, resolveLanguage } from "../core/tests/runCodeLanguages.js";
import fs from "node:fs";
import path from "node:path";
import { getCacheDir, readInstalledRecord } from "./cacheDir.js";
import type { Logger } from "./loader.js";
import { miseEnv } from "./mise.js";
import {
  installToolchain,
  MISE_FALLBACKS,
  PLACEHOLDER_TOOLCHAINS,
  ToolchainError,
  type ToolchainName,
} from "./toolchains.js";

export interface LanguageReport {
  kind: "tool";
  assetId: string;
  action: string;
  installedVersion?: string;
  notes?: string[];
}

export interface InstallLanguagesOptions {
  names?: string[];
  codeLanguages?: Record<string, any>;
  force?: boolean;
  dryRun?: boolean;
  cacheDir?: string;
  deps?: {
    logger?: Logger;
    installToolchain?: typeof installToolchain;
    miseEnv?: typeof miseEnv;
    platform?: NodeJS.Platform;
  };
}

// The toolchains a built-in language's commands come from.
function toolchainsFor(name: string): ToolchainName[] {
  const tools = Object.keys(resolveLanguage(name, {})?.tools ?? {});
  return tools.map((tool) => PLACEHOLDER_TOOLCHAINS[tool]).filter(Boolean);
}

export function unknownLanguageMessage(name: string): string {
  return `Couldn't install \`${name}\`. Use a built-in language (${BUILT_IN_LANGUAGES.map((n) => `\`${n}\``).join(", ")}) or a \`codeLanguages\` key that sets \`tools\`.`;
}

/**
 * Install the toolchains for `names`, or for every built-in language that
 * has one. Never throws. Any unknown name means nothing is installed: the
 * names come back in `unknown`, for the CLI's usage error. A failed install
 * comes back as a `failed` report.
 */
export async function installLanguages(
  options: InstallLanguagesOptions = {}
): Promise<{ reports: LanguageReport[]; unknown: string[] }> {
  const codeLanguages = options.codeLanguages ?? {};
  const install = options.deps?.installToolchain ?? installToolchain;
  const mise = options.deps?.miseEnv ?? miseEnv;
  const logger = options.deps?.logger ?? (() => {});
  // The toolchain's own "Downloading…" line assumes a PATH miss; keep it for --debug.
  const toolLogger: Logger = (msg, lvl = "info") => logger(msg, lvl === "info" ? "debug" : lvl);
  const ctx = options.cacheDir ? { cacheDir: options.cacheDir } : {};

  const toolchains = new Set<ToolchainName>();
  const miseTools = new Set<string>();
  const unknown: string[] = [];
  for (const name of options.names?.length ? options.names : BUILT_IN_LANGUAGES) {
    const language = resolveLanguage(name, codeLanguages);
    if (language?.miseTools) language.miseTools.forEach((t) => miseTools.add(t));
    // A built-in changed without `tools` still gets its pinned toolchain,
    // which `codeToolchains` may use for it.
    else if (language && BUILT_IN_LANGUAGES.includes(language.name)) toolchainsFor(language.name).forEach((t) => toolchains.add(t));
    else unknown.push(name);
  }
  if (unknown.length) return { reports: [], unknown };

  const reports: LanguageReport[] = [];
  const failed = (assetId: string, error: unknown): LanguageReport => ({
    kind: "tool",
    assetId,
    action: "failed",
    notes: [error instanceof ToolchainError ? error.reason : String((error as Error)?.message ?? error)],
  });
  const viaMise = async (tool: string) => {
    if (options.dryRun) return reports.push({ kind: "tool", assetId: tool, action: "dry-run" });
    // A new folder in mise's installs for the tool means mise downloaded it.
    const installs = path.join(getCacheDir(ctx), "tools", "mise-data", "data", "installs", tool.split("@")[0]);
    const list = () => (fs.existsSync(installs) ? fs.readdirSync(installs) : undefined);
    const before = list();
    try {
      await mise([tool], { cacheDir: options.cacheDir, force: options.force, deps: { logger: toolLogger } });
      const added = !before || (list() ?? []).some((v) => !before.includes(v));
      reports.push({ kind: "tool", assetId: tool, action: options.force ? "forced" : added ? "installed" : "already-up-to-date" });
    } catch (error) {
      reports.push(failed(tool, error));
    }
  };

  for (const tool of toolchains) {
    if (options.dryRun) {
      reports.push({ kind: "tool", assetId: tool, action: "dry-run" });
      continue;
    }
    const before = readInstalledRecord(ctx).tools?.[tool]?.installedAt;
    try {
      const toolchain = await install(tool, { cacheDir: options.cacheDir, force: options.force, deps: { logger: toolLogger } });
      const after = readInstalledRecord(ctx).tools?.[tool]?.installedAt;
      // No record before means it was just installed, even if writing the record failed.
      const action = !before || after !== before ? (options.force ? "forced" : "installed") : "already-up-to-date";
      reports.push({ kind: "tool", assetId: tool, action, installedVersion: toolchain.version });
    } catch (error) {
      // No pinned build for this platform: mise gets it, where it can.
      const noPin = error instanceof ToolchainError && error.code === "NO_PIN";
      // Windows ships PowerShell, which runCode uses there without a pin.
      if (noPin && tool === "powershell" && (options.deps?.platform ?? process.platform) === "win32") {
        reports.push({ kind: "tool", assetId: tool, action: "already-up-to-date", notes: ["Windows ships PowerShell."] });
      } else if (noPin && MISE_FALLBACKS[tool]) {
        await viaMise(MISE_FALLBACKS[tool]!);
      } else {
        reports.push(failed(tool, error));
      }
    }
  }
  for (const tool of miseTools) await viaMise(tool);
  return { reports, unknown };
}
