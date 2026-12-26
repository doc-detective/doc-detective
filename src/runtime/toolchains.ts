// Pinned runCode toolchains, downloaded into the cache on first use
// (ADR 01260).
//
// Each tool lives at `<cacheDir>/tools/<tool>/<version>`. A missing one is
// downloaded from the pin in toolchainPins.json (written by
// scripts/pin-toolchain.cjs), checked against the pinned sha256, extracted
// into a side folder, verified by running its version command, and renamed
// into place. A copy that doesn't run is set aside (`.broken-<time>`) and
// replaced. Like windowsBash.ts, every effect is injectable so each branch is
// unit-tested offline, and the files live under `tools/`, outside the npm
// runtime and its prune hazard.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { getCacheDir, readInstalledRecord, writeInstalledRecord } from "./cacheDir.js";
import { downloadFile, extractZip, isStuckExtractorError, tarBinary } from "./archiveUtils.js";
import { withLock } from "./lock.js";
import { redactUrlForOutput } from "../core/portable/redactUrl.js";
import type { Logger } from "./loader.js";
import defaultPins from "./toolchainPins.json" with { type: "json" };

export type ToolchainName =
  | "python" | "php" | "go" | "java" | "kotlin" | "dotnet"
  | "powershell" | "ruby" | "zig" | "rust" | "mise";

export interface PinnedAsset {
  url: string;
  sha256: string;
  size: number;
}

export type ToolchainPins = Record<string, { version: string; platforms: Record<string, PinnedAsset[]> }>;

export interface Toolchain {
  tool: ToolchainName;
  version: string;
  // Folders to put first on PATH.
  binDirs: string[];
  env: Record<string, string>;
  // runCode placeholder -> full command, e.g. `{ go: "/…/bin/go" }`.
  commands: Record<string, string>;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface ToolchainDeps {
  pins?: ToolchainPins;
  download?: (url: string, dest: string) => Promise<void>;
  extract?: (archive: string, destDir: string) => Promise<void>;
  run?: (cmd: string, args: string[], env: Record<string, string>, timeoutMs?: number) => Promise<RunResult>;
  logger?: Logger;
  // How long to wait for another process's install of the same tool.
  lockWaitMs?: number;
  // Moves the verified install into place. Injected so tests can simulate a Windows lock.
  rename?: (from: string, to: string) => void;
}

export interface ToolchainOptions {
  cacheDir?: string;
  platform?: string;
  arch?: string;
  // The command the caller looked for on PATH, for the download message.
  command?: string;
  deps?: ToolchainDeps;
}

export type ToolchainErrorCode = "NO_PIN" | "DOWNLOAD" | "CHECKSUM" | "VERIFY" | "LOCKED" | "NEEDS_CC" | "MISE";

export class ToolchainError extends Error {
  code: ToolchainErrorCode;
  // A short lowercase form for a parenthetical, like a `requires` skip reason.
  reason: string;
  constructor(code: ToolchainErrorCode, message: string, reason?: string) {
    super(message);
    this.name = "ToolchainError";
    this.code = code;
    this.reason = reason ?? message.split(/\.(\s|$)/)[0].replace(/^Couldn't/, "couldn't");
  }
}

// `requires` commands a pinned toolchain ships, by command (ADR 01260).
const REQUIRES_TOOLCHAINS: Record<string, ToolchainName> = {
  python: "python", python3: "python", php: "php", go: "go", gofmt: "go",
  java: "java", javac: "java", kotlinc: "kotlin", dotnet: "dotnet",
  pwsh: "powershell", ruby: "ruby", gem: "ruby", rustc: "rust", zig: "zig",
};

// The toolchain that ships a `requires` command on `platform`, if any.
// Windows Python has no python3.exe, and a bare Linux rustc targets glibc,
// whose standard library the musl-based pin doesn't ship.
export function requiresToolchain(command: string, platform: string = process.platform): ToolchainName | undefined {
  if ((platform === "win32" && command === "python3") || (platform === "linux" && command === "rustc")) return undefined;
  return Object.hasOwn(REQUIRES_TOOLCHAINS, command) ? REQUIRES_TOOLCHAINS[command] : undefined;
}

// Which toolchain provides each runCode placeholder.
export const PLACEHOLDER_TOOLCHAINS: Record<string, ToolchainName> = {
  python: "python", php: "php", go: "go", javac: "java", java: "java",
  kotlinc: "kotlin", dotnet: "dotnet", pwsh: "powershell", ruby: "ruby",
  cc: "zig", cxx: "zig", rustc: "rust",
};

// The mise tool to use where a toolchain has no pin for the platform, such
// as Ruby on Windows or any tool on an Intel Mac. Others fall back to PATH.
// Each follows its pin's version line, so a pin bump moves it too.
export function miseFallbacks(pins: Record<string, { version: string } | undefined>): Partial<Record<ToolchainName, string>> {
  const specs: [ToolchainName, number, string?][] = [["python", 2], ["go", 2], ["java", 1, "temurin-"], ["dotnet", 1], ["ruby", 2], ["rust", 2]];
  const fallbacks: Partial<Record<ToolchainName, string>> = {};
  for (const [tool, parts, prefix = ""] of specs) {
    const version = pins[tool]?.version;
    if (version) fallbacks[tool] = `${tool}@${prefix}${version.split(".").slice(0, parts).join(".")}`;
  }
  return fallbacks;
}
export const MISE_FALLBACKS = miseFallbacks(defaultPins);

const DISPLAY_NAMES: Record<ToolchainName, string> = {
  python: "Python", php: "PHP", go: "Go", java: "Java", kotlin: "Kotlin",
  dotnet: ".NET SDK", powershell: "PowerShell", ruby: "Ruby", zig: "Zig",
  rust: "Rust", mise: "mise",
};

const PRIMARY_COMMANDS: Record<ToolchainName, string> = {
  python: "python", php: "php", go: "go", java: "javac", kotlin: "kotlinc",
  dotnet: "dotnet", powershell: "pwsh", ruby: "ruby", zig: "cc", rust: "rustc", mise: "mise",
};

const noopLogger: Logger = () => {};

interface Context {
  tool: ToolchainName;
  cacheDir: string;
  platform: string;
  arch: string;
  command: string;
  deps: Required<ToolchainDeps>;
}

function contextFor(tool: ToolchainName, options: ToolchainOptions): Context {
  const deps = options.deps ?? {};
  return {
    tool,
    cacheDir: getCacheDir(options.cacheDir ? { cacheDir: options.cacheDir } : {}),
    platform: options.platform ?? process.platform,
    arch: options.arch ?? process.arch,
    command: options.command ?? PRIMARY_COMMANDS[tool],
    deps: {
      pins: deps.pins ?? (defaultPins as ToolchainPins),
      download: deps.download ?? downloadFile,
      extract: deps.extract ?? extractArchive,
      run: deps.run ?? runCommand,
      logger: deps.logger ?? noopLogger,
      lockWaitMs: deps.lockWaitMs ?? 10 * 60_000,
      rename: deps.rename ?? fs.renameSync,
    },
  };
}

function pinFor(ctx: Context): { version: string; assets: PinnedAsset[] } {
  const pin = ctx.deps.pins[ctx.tool];
  const assets = pin?.platforms[`${ctx.platform}-${ctx.arch}`];
  if (!pin || !assets?.length) {
    const name = DISPLAY_NAMES[ctx.tool];
    throw new ToolchainError("NO_PIN", `Couldn't download ${name}: Doc Detective has no ${name} build for ${ctx.platform}-${ctx.arch}.`);
  }
  return { version: pin.version, assets };
}

// Every asset's checksum, so a change to any of them, such as Rust's
// standard library alone, counts as a new build.
const fingerprint = (assets: PinnedAsset[]) => assets.map((a) => a.sha256).join(",");
// Written beside each installed toolchain, so a copy whose pin changed, or
// that has no stamp, isn't trusted.
const STAMP = ".doc-detective-pin";

const toolDir = (ctx: Context, version: string) => path.join(ctx.cacheDir, "tools", ctx.tool, version);

// Where things are inside an installed copy, and how to check it runs.
interface Layout {
  binDirs: string[];
  env: Record<string, string>;
  commands: Record<string, string>;
  verify: [string, string[]];
}

function layout(ctx: Context, root: string): Layout {
  const win = ctx.platform === "win32";
  const exe = (...parts: string[]) => path.join(root, ...parts) + (win ? ".exe" : "");
  const bin = path.join(root, "bin");
  switch (ctx.tool) {
    case "python": {
      const python = win ? exe("python") : path.join(bin, "python3");
      return { binDirs: win ? [root, path.join(root, "Scripts")] : [bin], env: {}, commands: { python }, verify: [python, ["--version"]] };
    }
    case "php": {
      const php = exe("php");
      return { binDirs: [root], env: {}, commands: { php }, verify: [php, ["--version"]] };
    }
    case "go": {
      const go = exe("bin", "go");
      // Keep `go` from fetching another toolchain that a go.mod asks for.
      return { binDirs: [bin], env: { GOTOOLCHAIN: "local" }, commands: { go }, verify: [go, ["version"]] };
    }
    case "java": {
      const javac = exe("bin", "javac");
      return { binDirs: [bin], env: { JAVA_HOME: root }, commands: { javac, java: exe("bin", "java") }, verify: [javac, ["-version"]] };
    }
    case "kotlin": {
      const kotlinc = path.join(bin, win ? "kotlinc.bat" : "kotlinc");
      return { binDirs: [bin], env: {}, commands: { kotlinc }, verify: [kotlinc, ["-version"]] };
    }
    case "dotnet": {
      const dotnet = exe("dotnet");
      const env: Record<string, string> = {
        DOTNET_ROOT: root,
        DOTNET_CLI_TELEMETRY_OPTOUT: "1",
        DOTNET_NOLOGO: "1",
        DOTNET_SKIP_FIRST_TIME_EXPERIENCE: "1",
      };
      // Linux hosts without libicu (slim images) can't start .NET otherwise.
      if (ctx.platform === "linux") env.DOTNET_SYSTEM_GLOBALIZATION_INVARIANT = "1";
      return { binDirs: [root], env, commands: { dotnet }, verify: [dotnet, ["--version"]] };
    }
    case "powershell": {
      const pwsh = exe("pwsh");
      return { binDirs: [root], env: {}, commands: { pwsh }, verify: [pwsh, ["--version"]] };
    }
    case "ruby": {
      const ruby = exe("bin", "ruby");
      return { binDirs: [bin], env: {}, commands: { ruby }, verify: [ruby, ["--version"]] };
    }
    case "zig": {
      const zig = exe("zig");
      return {
        binDirs: [root],
        // Zig builds libc on first use. Keep that in our cache so it happens once.
        env: { ZIG_GLOBAL_CACHE_DIR: path.join(ctx.cacheDir, "tools", "zig-cache") },
        commands: { cc: `"${zig}" cc`, cxx: `"${zig}" c++` },
        verify: [zig, ["version"]],
      };
    }
    case "rust": {
      const rustc = exe("bin", "rustc");
      // Linux links a static musl binary with the bundled rust-lld, so it
      // needs no system linker. Windows uses the GNU target and rust-mingw.
      // macOS uses the system `cc`.
      const target = ctx.arch === "arm64" ? "aarch64-unknown-linux-musl" : "x86_64-unknown-linux-musl";
      const command = ctx.platform === "linux"
        ? `"${rustc}" --target ${target} -C link-self-contained=yes -C linker=rust-lld`
        : rustc;
      return { binDirs: [bin], env: {}, commands: { rustc: command }, verify: [rustc, ["--version"]] };
    }
    case "mise": {
      const mise = exe("bin", "mise");
      return { binDirs: [bin], env: {}, commands: { mise }, verify: [mise, ["--version"]] };
    }
  }
}

function toolchainFrom(ctx: Context, version: string, l: Layout): Toolchain {
  return { tool: ctx.tool, version, binDirs: l.binDirs, env: l.env, commands: l.commands };
}

function pathEnv(binDirs: string[], env: Record<string, string>): Record<string, string> {
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  return { ...env, [pathKey]: [...binDirs, process.env[pathKey] ?? ""].join(path.delimiter) };
}

async function runs(ctx: Context, l: Layout, extra: Toolchain | undefined): Promise<boolean> {
  const binDirs = [...l.binDirs, ...(extra?.binDirs ?? [])];
  const env = { ...extra?.env, ...l.env };
  try {
    const result = await ctx.deps.run(l.verify[0], l.verify[1], pathEnv(binDirs, env));
    return result.code === 0;
  } catch {
    return false;
  }
}

const LOCK_RETRY_DELAYS_MS = [100, 200, 300, 500, 900];

async function renameWhenUnlocked(rename: (from: string, to: string) => void, from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return rename(from, to);
    } catch (error: any) {
      if (attempt >= LOCK_RETRY_DELAYS_MS.length || !["EPERM", "EBUSY", "EACCES"].includes(error?.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_DELAYS_MS[attempt]));
    }
  }
}

function quarantine(dir: string): string {
  const broken = `${dir}.broken-${Date.now()}`;
  try {
    fs.renameSync(dir, broken);
  } catch {
    // Couldn't move it, so it's deleted: name where it was.
    fs.rmSync(dir, { recursive: true, force: true });
    return dir;
  }
  return broken;
}

async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

function describeCause(error: any): string {
  const message = String(error?.message ?? "");
  const status = /HTTP (\d+)/.exec(message);
  if (status) return `the server answered HTTP ${status[1]}`;
  if (/timed out/i.test(message)) return "the connection timed out";
  if (error?.code === "ENOTFOUND" || error?.code === "EAI_AGAIN") return "the host name didn't resolve";
  if (error?.code) return `the connection failed (\`${error.code}\`)`;
  return "the connection failed";
}

const onlyDir = (dir: string): string | undefined => {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.length === 1 && entries[0].isDirectory() ? path.join(dir, entries[0].name) : undefined;
};

// The folder inside the extracted archives that becomes the install.
function rootOf(ctx: Context, side: string, count: number): string {
  if (ctx.tool === "rust") {
    // Copy each component's folders into one prefix, as install.sh would.
    const prefix = path.join(side, "prefix");
    fs.mkdirSync(prefix, { recursive: true });
    for (let i = 0; i < count; i++) {
      const top = onlyDir(path.join(side, `a${i}`)) ?? path.join(side, `a${i}`);
      const components = fs.readFileSync(path.join(top, "components"), "utf8").split(/\r?\n/).filter(Boolean);
      for (const component of components) fs.cpSync(path.join(top, component), prefix, { recursive: true });
    }
    return prefix;
  }
  const extracted = path.join(side, "a0");
  if (ctx.tool === "zig") return path.join(extracted, "ziglang");
  const root = onlyDir(extracted) ?? extracted;
  const macHome = path.join(root, "Contents", "Home");
  return fs.existsSync(macHome) ? macHome : root;
}

async function install(ctx: Context, extra: Toolchain | undefined): Promise<Toolchain> {
  const { version, assets } = pinFor(ctx);
  const name = `${DISPLAY_NAMES[ctx.tool]} ${version}`;
  const dir = toolDir(ctx, version);
  const sizeMb = Math.round(assets.reduce((sum, a) => sum + a.size, 0) / 1048576);
  ctx.deps.logger(
    `Couldn't find \`${ctx.command}\` on your PATH. Downloading ${name} (about ${sizeMb} MB) into the Doc Detective cache. This happens once.`,
    "info"
  );
  const side = `${dir}.tmp-${process.pid}-${Date.now()}`;
  const downloads: string[] = [];
  // An extractor that couldn't be stopped may still be writing into `side`.
  let stuck = false;
  try {
    fs.mkdirSync(side, { recursive: true });
    for (const [i, asset] of assets.entries()) {
      // A wheel is a zip; extractors pick the format by extension.
      const ext = /\.(tar\.gz|tgz|zip|whl)$/.exec(new URL(asset.url).pathname)?.[0].replace(".whl", ".zip") ?? "";
      const archive = `${side}.download-${i}${ext}`;
      downloads.push(archive);
      try {
        await ctx.deps.download(asset.url, archive);
      } catch (error) {
        throw new ToolchainError(
          "DOWNLOAD",
          `Couldn't download ${name} from \`${redactUrlForOutput(asset.url)}\`: ${describeCause(error)}. Check your network, or install ${DISPLAY_NAMES[ctx.tool]} and add it to your PATH.`,
          `couldn't download ${name}: ${describeCause(error)}`
        );
      }
      if ((await sha256File(archive)) !== asset.sha256) {
        throw new ToolchainError(
          "CHECKSUM",
          `Couldn't install ${name}. The download's checksum doesn't match the expected one, so Doc Detective deleted it.`
        );
      }
      await ctx.deps.extract(archive, path.join(side, `a${i}`));
      fs.rmSync(archive, { force: true });
    }
    const root = rootOf(ctx, side, assets.length);
    const l = layout(ctx, root);
    // Wheels and some zips carry no Unix modes.
    if (ctx.platform !== "win32") {
      for (const binDir of l.binDirs) {
        for (const entry of fs.readdirSync(binDir, { withFileTypes: true })) {
          if (entry.isFile()) fs.chmodSync(path.join(binDir, entry.name), 0o755);
        }
      }
    }
    if (!(await runs(ctx, l, extra))) {
      const broken = quarantine(side);
      throw new ToolchainError(
        "VERIFY",
        `Couldn't install ${name}. \`${path.basename(l.verify[0])} ${l.verify[1].join(" ")}\` failed after the download, so Doc Detective set the copy aside at \`${broken}\`.`
      );
    }
    fs.writeFileSync(path.join(root, STAMP), fingerprint(assets));
    // Windows briefly locks files a process just ran (antivirus, the
    // indexer), and the verify step just ran these, so retry for ~2 s.
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    await renameWhenUnlocked(ctx.deps.rename, root, dir);
    try {
      const record = readInstalledRecord({ cacheDir: ctx.cacheDir });
      record.tools = record.tools ?? {};
      record.tools[ctx.tool] = { installedVersion: version, installedAt: new Date().toISOString() };
      writeInstalledRecord(record, { cacheDir: ctx.cacheDir });
    } catch {
      // best-effort: a record write must not fail a working install
    }
    return toolchainFrom(ctx, version, layout(ctx, dir));
  } catch (error) {
    stuck = isStuckExtractorError(error);
    throw error;
  } finally {
    if (!stuck) {
      for (const file of downloads) fs.rmSync(file, { force: true });
      fs.rmSync(side, { recursive: true, force: true });
    }
  }
}

// The cache copy if it runs. A copy that doesn't run is set aside.
async function cached(ctx: Context, extra: Toolchain | undefined): Promise<Toolchain | undefined> {
  const { version, assets } = pinFor(ctx);
  const dir = toolDir(ctx, version);
  if (!fs.existsSync(dir)) return undefined;
  // A re-pin can change the build and keep the version.
  let stamped = "";
  try {
    stamped = fs.readFileSync(path.join(dir, STAMP), "utf8");
  } catch {
    // no stamp: unverified
  }
  if (stamped !== fingerprint(assets)) {
    quarantine(dir);
    return undefined;
  }
  const l = layout(ctx, dir);
  // The version check runs one command; the others must at least be there.
  const complete = Object.values(l.commands).every((c) => fs.existsSync(executable(c)));
  if (complete && (await runs(ctx, l, extra))) return toolchainFrom(ctx, version, l);
  const broken = quarantine(dir);
  ctx.deps.logger(`Couldn't run ${DISPLAY_NAMES[ctx.tool]} ${version} from the cache, so Doc Detective set it aside at \`${broken}\` and will download it again.`, "warning");
  return undefined;
}

async function locked<T>(ctx: Context, fn: () => Promise<T>): Promise<T> {
  const { version } = pinFor(ctx);
  const outcome = await withLock(
    {
      dir: `${toolDir(ctx, version)}.lock`,
      waitMs: ctx.deps.lockWaitMs,
      // A ref'd wait, so a process with nothing else pending doesn't exit mid-wait.
      deps: { sleep: (ms) => new Promise((r) => setTimeout(r, ms)) },
    },
    fn
  );
  if (!outcome.acquired) {
    throw new ToolchainError(
      "LOCKED",
      `Couldn't install ${DISPLAY_NAMES[ctx.tool]} ${version}. Another Doc Detective process is installing it and didn't finish in ${Math.round(ctx.deps.lockWaitMs / 60_000)} minutes.`
    );
  }
  return outcome.result as T;
}

async function checkCc(ctx: Context): Promise<void> {
  if (ctx.tool !== "rust" || ctx.platform !== "darwin") return;
  let ok = false;
  try {
    ok = (await ctx.deps.run("cc", ["--version"], pathEnv([], {}))).code === 0;
  } catch {
    // treated as missing
  }
  if (!ok) {
    throw new ToolchainError(
      "NEEDS_CC",
      "Couldn't find `cc`, which Rust needs on macOS to link programs. Install the Xcode command line tools with `xcode-select --install`."
    );
  }
}

// Kotlin runs on the JDK, so its toolchain carries Java's.
// A command is a path, or a quoted path followed by arguments, as Zig's are.
const executable = (command: string) => (command.startsWith('"') ? command.slice(1, command.indexOf('"', 1)) : command);

function withDependency(own: Toolchain, dep: Toolchain | undefined): Toolchain {
  if (!dep) return own;
  return {
    ...own,
    binDirs: [...own.binDirs, ...dep.binDirs],
    env: { ...dep.env, ...own.env },
    commands: { ...dep.commands, ...own.commands },
  };
}

const memo = new Map<string, Toolchain>();
const inFlight = new Map<string, Promise<Toolchain>>();

async function obtain(tool: ToolchainName, options: ToolchainOptions, force: boolean): Promise<Toolchain> {
  const ctx = contextFor(tool, options);
  const key = [ctx.cacheDir, tool, ctx.platform, ctx.arch, fingerprint(ctx.deps.pins[tool]?.platforms[`${ctx.platform}-${ctx.arch}`] ?? [])].join("|");
  if (!force) {
    const hit = memo.get(key);
    // Cheap check that the cache wasn't wiped mid-run, Kotlin's Java included.
    if (hit && Object.values(hit.commands).every((c) => fs.existsSync(executable(c)))) return hit;
    memo.delete(key);
  }
  // A forced install never joins an unforced one, which might reuse the cache.
  const flight = force ? `${key}|force` : key;
  let pending = inFlight.get(flight);
  if (!pending) {
    pending = (async () => {
      pinFor(ctx); // NO_PIN before any download
      await checkCc(ctx);
      const dep = tool === "kotlin" ? await obtain("java", { ...options, command: "java" }, force) : undefined;
      const own = await locked(ctx, async () => {
        if (force) {
          const dir = toolDir(ctx, pinFor(ctx).version);
          if (fs.existsSync(dir)) quarantine(dir);
        } else {
          const found = await cached(ctx, dep);
          if (found) return found;
        }
        return install(ctx, dep);
      });
      const result = withDependency(own, dep);
      memo.set(key, result);
      return result;
    })();
    inFlight.set(flight, pending);
    pending.finally(() => inFlight.delete(flight)).catch(() => {});
  }
  return pending;
}

/**
 * A pinned toolchain from the cache, downloaded first when it's missing.
 * Rejects with a ToolchainError; `code: "NO_PIN"` means there's no pinned
 * build for the platform, so a caller can fall back to mise.
 */
export function resolveToolchain(tool: ToolchainName, options: ToolchainOptions = {}): Promise<Toolchain> {
  return obtain(tool, options, false);
}

/** Like resolveToolchain; `force` sets aside the cache copy and downloads again. */
export function installToolchain(
  tool: ToolchainName,
  options: ToolchainOptions & { force?: boolean } = {}
): Promise<Toolchain> {
  return obtain(tool, options, options.force ?? false);
}

/* c8 ignore start — real spawns; the logic above is tested with these injected. */
async function extractArchive(archive: string, destDir: string): Promise<void> {
  fs.mkdirSync(destDir, { recursive: true });
  const zip = /\.zip$/.test(archive);
  // Windows 10+ ships bsdtar in System32, which reads zips too and is much
  // faster than Expand-Archive. tarBinary names it, so Git's GNU tar (which
  // reads `C:` as a remote host) can't win the PATH lookup.
  if (zip && process.platform !== "win32") return extractZip(archive, destDir);
  const result = await runCommand(tarBinary(), [zip ? "-xf" : "-xzf", archive, "-C", destDir], process.env as Record<string, string>);
  if (result.code === 0) return;
  if (zip) return extractZip(archive, destDir);
  throw new Error(`Couldn't extract ${archive}: \`tar\` exited with code ${result.code}: ${result.stderr.slice(0, 500).trim()}`);
}

// No shell, except for a Windows .bat/.cmd, which Node won't spawn without one.
async function runCommand(cmd: string, args: string[], env: Record<string, string>, timeoutMs = 120_000): Promise<RunResult> {
  const viaShell = process.platform === "win32" && /\.(bat|cmd)$/i.test(cmd);
  return await new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    const child = viaShell
      ? spawn(`"${cmd}" ${args.map((a) => `"${a}"`).join(" ")}`, { env, shell: true, windowsHide: true })
      : spawn(cmd, args, { env, windowsHide: true });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    timer.unref?.();
    child.stdout?.on("data", (d) => (stdout += d));
    child.stderr?.on("data", (d) => (stderr += d));
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: stderr || error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}
/* c8 ignore stop */

export { runCommand as runToolchainCommand };
