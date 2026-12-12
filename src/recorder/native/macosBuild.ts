// Builds the macOS app-recording helper on first use (ADR 01281). It ships as
// Swift source; `swiftc` builds it into the cache, keyed by the source's hash,
// so an upgrade that changes the source builds once and a rebuild keeps the
// responsible app's permission grants.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MACOS_HELPER_SOURCE = fileURLToPath(new URL("./macos-recorder.swift", import.meta.url));

export type Exec = (cmd: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;

const NEEDS_TOOLS =
  "Couldn't build the macOS app recorder: it needs the Xcode command-line tools. Run `xcode-select --install`, then rerun.";

/* c8 ignore start -- the real compiler; tests inject a fake */
const execSwiftc: Exec = (cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stdout: String(stdout), stderr: String(stderr) }));
      else resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
/* c8 ignore stop */

/** Why a failed `swiftc` run failed, in the recorder's message style. */
function buildFailure(error: any): string {
  const stderr = String(error?.stderr ?? "");
  if (error?.code === "ENOENT" || /no developer tools|xcrun: error|xcode-select/i.test(stderr)) return NEEDS_TOOLS;
  const line = stderr.split(/\r?\n/).find((l) => l.includes("error:"));
  if (line) return `Couldn't build the macOS app recorder: ${line.trim().replace(/\.+$/, "")}.`;
  return `Couldn't build the macOS app recorder: \`swiftc\` exited with code ${error?.code ?? "unknown"}.`;
}

/**
 * Returns the built helper's path, building it first when the cache has no
 * binary for this source. `onBuild` runs only when a build starts, so the
 * caller can say why the first recording takes a moment.
 */
export async function buildMacosHelper({
  cacheDir,
  source = MACOS_HELPER_SOURCE,
  exec = execSwiftc,
  onBuild,
}: {
  cacheDir: string;
  source?: string;
  exec?: Exec;
  onBuild?: () => void;
}): Promise<string> {
  const hash = crypto.createHash("sha256").update(fs.readFileSync(source)).digest("hex").slice(0, 12);
  const dir = path.join(cacheDir, "recorder");
  const binary = path.join(dir, `macos-recorder-${hash}`);
  if (fs.existsSync(binary)) return binary;

  onBuild?.();
  fs.mkdirSync(dir, { recursive: true });
  // A unique temporary name in the same directory: two recordings starting at
  // once never run a half-written file, and the rename stays on one volume.
  const tmp = path.join(dir, `.macos-recorder-${hash}-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
  try {
    await exec("swiftc", ["-O", source, "-o", tmp]);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw new Error(buildFailure(error));
  }
  fs.renameSync(tmp, binary);
  return binary;
}
