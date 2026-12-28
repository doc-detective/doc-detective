// Shared archive-download helpers for runtime installers (androidInstaller,
// windowsBash). Deliberately dependency-light: importing this module must not
// pull in any installer, so consumers like `install status` don't pay the
// load cost of toolchains they never touch.

import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { spawn } from "node:child_process";
import { redactUrlForOutput } from "../core/portable/redactUrl.js";

// The tar to spawn. On Windows, name System32 bsdtar by absolute path: Git for
// Windows' GNU tar is usually first on PATH and reads the `C:` in an absolute
// archive path as an rsh `host:path` remote ("Cannot connect to C: resolve
// failed"). bsdtar ships with Windows 10 1803+; if it's missing, fall back to
// PATH tar. Elsewhere, PATH tar. (Issue #591, ADR 01315.)
export function tarBinary({
  platform = process.platform,
  env = process.env,
  exists = fs.existsSync,
}: {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (p: string) => boolean;
} = {}): string {
  if (platform !== "win32") return "tar";
  const sys32 = path.join(env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
  return exists(sys32) ? sys32 : "tar";
}

// The extractors extractZip tries, in order: bsdtar / PowerShell
// Expand-Archive on Windows, unzip / tar on POSIX.
export function zipExtractors(
  zipPath: string,
  destDir: string,
  { platform = process.platform, tar = tarBinary() }: { platform?: NodeJS.Platform; tar?: string } = {}
): [string, string[]][] {
  return platform === "win32"
    ? [
        [tar, ["-xf", zipPath, "-C", destDir]],
        [
          "powershell",
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            // Escape apostrophes for PS single-quoted literals (doubling)
            // so a path containing `'` can't break the command parse.
            `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`,
          ],
        ],
      ]
    : [
        ["unzip", ["-q", "-o", zipPath, "-d", destDir]],
        [tar, ["-xf", zipPath, "-C", destDir]],
      ];
}

// How long one extractor attempt may run. PowerShell's Expand-Archive is the
// slow last resort on Windows, so it gets longer than tar and unzip: a large
// zip on a slow, antivirus-heavy box can legitimately take minutes there.
export function extractorTimeoutMs(cmd: string): number {
  return cmd === "powershell" ? 600_000 : 120_000;
}

/* c8 ignore start — real network downloads and archive-extractor spawns; the
   callers' orchestration around these helpers is what unit tests exercise
   (with these effects stubbed), matching the pre-extraction coverage shape in
   androidInstaller.ts. */

// Download a URL to a file, following redirects (release CDNs redirect).
// Fails on any non-2xx final status. 60s to first response, and an
// idle-socket timeout once streaming, so a stalled connection fails rather
// than hanging the installer forever.
export async function downloadFile(
  url: string,
  dest: string,
  redirects = 0
): Promise<void> {
  if (redirects > 10) throw new Error(`Couldn't download ${redactUrlForOutput(url)}: it redirected more than 10 times.`);
  await new Promise<void>((resolve, reject) => {
    const req = https.get(url, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        // Location may be relative (some CDNs/reverse proxies) — resolve it
        // against the current request URL before recursing.
        const target = new URL(res.headers.location, url).toString();
        downloadFile(target, dest, redirects + 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new Error(`Couldn't download ${redactUrlForOutput(url)}: the server answered HTTP ${status}.`));
        return;
      }
      const file = fs.createWriteStream(dest);
      res.pipe(file);
      file.on("finish", () => file.close(() => resolve()));
      file.on("error", (error) => {
        // Stop the server stream too (disk full / permission denied) so the
        // socket doesn't keep draining a 40 MB download into a broken pipe.
        res.destroy();
        reject(error);
      });
    });
    req.setTimeout(60000, () =>
      req.destroy(new Error(`Couldn't download ${redactUrlForOutput(url)}: the connection timed out.`))
    );
    req.on("error", reject);
  });
}

// Run a real executable (tar/unzip/powershell — never a .bat/.cmd shim, so
// no shell is needed) and fail on a non-zero exit. A hung extractor is killed
// after `timeoutMs`, so a caller holding a lock can't wait forever. Like
// toolchains.ts's runCommand, it settles once the child has exited, so the
// next extractor doesn't start while this one still holds files in `destDir`.
// A child that ignores the kill is force-killed after a short grace period,
// and the promise still waits for it to exit.
export async function runExtractor(
  cmd: string,
  args: string[],
  timeoutMs = 120_000
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let stderr = "";
    let timedOut = false;
    let grace: ReturnType<typeof setTimeout> | undefined;
    let stuck: ReturnType<typeof setTimeout> | undefined;
    const child = spawn(cmd, args, { windowsHide: true });
    const withPid = (error: any) => Object.assign(error, { pid: child.pid });
    const timeoutError = () => withPid(new Error(`${cmd} timed out after ${timeoutMs} ms`));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
      grace = setTimeout(() => {
        child.kill("SIGKILL");
        // Even SIGKILL didn't end it. Fail in a way extractZip won't retry,
        // since the next extractor would share the folder with a live one.
        stuck = setTimeout(
          () =>
            reject(
              withPid(
                Object.assign(new Error(`${cmd} didn't exit after it was killed`), {
                  code: "EXTRACTOR_STUCK",
                })
              )
            ),
          5_000
        );
      }, 5_000);
    }, timeoutMs);
    const clearTimers = () => {
      clearTimeout(timer);
      clearTimeout(grace);
      clearTimeout(stuck);
    };
    child.stderr?.on("data", (d: any) => (stderr += d.toString()));
    child.on("error", (error) => {
      // After a timeout, an error is a failed kill: keep waiting for close or
      // the stuck deadline rather than freeing the folder early.
      if (timedOut) return;
      clearTimers();
      reject(error);
    });
    child.on("close", (code) => {
      clearTimers();
      if (timedOut) reject(timeoutError());
      else if (code === 0) resolve();
      else
        reject(
          new Error(`\`${cmd}\` exited with code ${code}: ${stderr.slice(0, 500).trim()}`)
        );
    });
  });
}

// An extractor that couldn't be stopped may still be writing to the folder,
// so the next one mustn't start there.
export function isStuckExtractorError(error: any): boolean {
  return error?.code === "EXTRACTOR_STUCK";
}

// Extract a .zip cross-platform, trying each of zipExtractors in turn.
export async function extractZip(
  zipPath: string,
  destDir: string
): Promise<void> {
  let lastError: any;
  for (const [cmd, args] of zipExtractors(zipPath, destDir)) {
    try {
      await runExtractor(cmd, args, extractorTimeoutMs(cmd));
      return;
    } catch (error) {
      // Name the archive and the folder left behind, keeping the code so
      // callers still leave their files in place.
      if (isStuckExtractorError(error))
        throw Object.assign(
          new Error(
            `Couldn't stop \`${path.basename(cmd)}\` extracting \`${zipPath}\`, so \`${destDir}\` was left in place.`
          ),
          { code: "EXTRACTOR_STUCK", pid: (error as any).pid }
        );
      lastError = error;
    }
  }
  throw new Error(
    `Couldn't extract ${zipPath}: no zip extractor worked. The last one said: ${lastError?.message ?? lastError}`
  );
}
/* c8 ignore stop */
