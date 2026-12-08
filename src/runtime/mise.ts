// mise for languages and versions we don't pin (ADR 01260). The pinned mise
// binary comes from toolchains.ts like any other toolchain. Its data, cache,
// config, and state live under `<cacheDir>/tools/mise-data`, and it ignores
// every mise config file, so the user's own mise setup is never read or
// changed.

import fs from "node:fs";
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

const INSTALL_TIMEOUT_MS = 30 * 60_000;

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
    // Rust through mise installs into these. Inside the data folder, its
    // bin folders count as mise's, and the user's own `~/.cargo` is untouched.
    CARGO_HOME: path.join(data, "data", "cargo"),
    RUSTUP_HOME: path.join(data, "data", "rustup"),
  };
  const fail = (detail: string) =>
    new ToolchainError("MISE", `Couldn't install ${tools.map((t) => `\`${t}\``).join(", ")} with mise: ${detail}.`);

  // mise makes a folder for each version it installs, named in full, such as
  // `ruby/4.0.10`, and for some tools one per prefix too. When every tool has
  // one matching its version, skip `mise install`, which looks the version up
  // online, and run offline, as in the Docker images.
  const isInstalled = (t: string) => {
    const [name, version] = t.split("@");
    const dir = path.join(env.MISE_DATA_DIR, "installs", name);
    if (!version || !fs.existsSync(dir)) return false;
    return fs.readdirSync(dir).some((v) => v === version || v.startsWith(`${version}.`));
  };
  const envArgs = ["env", "--json", ...tools];
  // An offline failure, as from an interrupted install, falls back to installing.
  let printed = !options.force && tools.every(isInstalled) ? await run(mise, envArgs, { ...env, MISE_OFFLINE: "1" }) : undefined;
  if (printed?.code !== 0) {
    // A download, or a build from source, can take far longer than a version check.
    const installed = await run(mise, ["install", ...(options.force ? ["--force"] : []), ...tools], env, INSTALL_TIMEOUT_MS);
    if (installed.code !== 0) throw fail(errorLine(installed.stderr) ?? `mise exited with code ${installed.code}`);
    printed = await run(mise, envArgs, env);
  }
  let parsed: Record<string, string>;
  try {
    if (printed.code !== 0) throw new Error();
    parsed = JSON.parse(printed.stdout);
  } catch {
    throw fail(errorLine(printed.stderr) ?? "`mise env` didn't print an environment");
  }
  const { [pathKey(parsed)]: misePath = "", ...rest } = parsed;
  // The folders mise adds are the ones in its data folder, in mise's order,
  // wherever the inherited PATH already had them.
  const installs = env.MISE_DATA_DIR + path.sep;
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const binDirs = misePath.split(path.delimiter).filter((p) => norm(p).startsWith(norm(installs)));
  return { binDirs, env: rest };
}
