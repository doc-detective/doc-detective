// mise for languages and versions we don't pin (ADR 01260). The pinned mise
// binary comes from toolchains.ts like any other toolchain. Its data, cache,
// config, and state live under `<cacheDir>/tools/mise-data`, and it ignores
// every mise config file, so the user's own mise setup is never read or
// changed.

import path from "node:path";
import { getCacheDir } from "./cacheDir.js";
import {
  resolveToolchain,
  runToolchainCommand,
  ToolchainError,
  type ToolchainOptions,
} from "./toolchains.js";

export interface MiseEnv {
  // PATH entries mise adds, in order.
  binDirs: string[];
  // Every other variable mise sets.
  env: Record<string, string>;
}

const memo = new Map<string, Promise<MiseEnv>>();

const pathKey = (env: Record<string, any>) =>
  Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";

// The last thing mise says went wrong, without its boilerplate.
function errorLine(stderr: string): string | undefined {
  const lines = stderr
    .split(/\r?\n/)
    .map((l) => /^mise ERROR (.+)$/.exec(l.trim())?.[1])
    .filter((l): l is string => Boolean(l) && !/^(Version:|Run with )/.test(l!));
  return lines[0]?.replace(/^Failed to install [^:]+: /, "").replace(/\.$/, "");
}

/**
 * Install `tools` (`name@version`) with mise and return the environment that
 * puts them first. Memoized per tool list for the process.
 */
export function miseEnv(tools: string[], options: ToolchainOptions & { force?: boolean } = {}): Promise<MiseEnv> {
  const cacheDir = getCacheDir(options.cacheDir ? { cacheDir: options.cacheDir } : {});
  const key = `${cacheDir}|${[...tools].sort().join(" ")}`;
  // A forced install always runs, and its result replaces the remembered one.
  if (options.force) memo.delete(key);
  let pending = memo.get(key);
  if (!pending) {
    pending = load(tools, { ...options, cacheDir });
    memo.set(key, pending);
    // A failure isn't remembered, so a later step can retry.
    pending.catch(() => memo.delete(key));
  }
  return pending;
}

async function load(tools: string[], options: ToolchainOptions & { cacheDir: string; force?: boolean }): Promise<MiseEnv> {
  const mise = (await resolveToolchain("mise", { ...options, command: "mise" })).commands.mise;
  const run = options.deps?.run ?? runToolchainCommand;
  const data = path.join(options.cacheDir, "tools", "mise-data");
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    MISE_DATA_DIR: path.join(data, "data"),
    MISE_CACHE_DIR: path.join(data, "cache"),
    MISE_CONFIG_DIR: path.join(data, "config"),
    MISE_STATE_DIR: path.join(data, "state"),
    MISE_NO_CONFIG: "1",
    MISE_YES: "1",
    // Prefer prebuilt binaries over compiling from source.
    MISE_ALL_COMPILE: "false",
  };
  const fail = (detail: string) =>
    new ToolchainError("MISE", `Couldn't install ${tools.map((t) => `\`${t}\``).join(", ")} with mise: ${detail}.`);

  const installed = await run(mise, ["install", ...(options.force ? ["--force"] : []), ...tools], env);
  if (installed.code !== 0) throw fail(errorLine(installed.stderr) ?? `mise exited with code ${installed.code}`);

  const printed = await run(mise, ["env", "--json", ...tools], env);
  let parsed: Record<string, string>;
  try {
    if (printed.code !== 0) throw new Error();
    parsed = JSON.parse(printed.stdout);
  } catch {
    throw fail(errorLine(printed.stderr) ?? "`mise env` didn't print an environment");
  }
  const inherited = env[pathKey(env)] ?? "";
  const { [pathKey(parsed)]: misePath = "", ...rest } = parsed;
  // mise puts its folders ahead of the inherited PATH. Take everything before
  // the inherited PATH starts, so a folder it already holds further back
  // still comes first.
  const before = inherited.split(path.delimiter);
  const parts = misePath.split(path.delimiter);
  const start = before[0] ? parts.indexOf(before[0]) : -1;
  const binDirs = (start >= 0 ? parts.slice(0, start) : parts.filter((p) => !before.includes(p))).filter(Boolean);
  return { binDirs, env: rest };
}
