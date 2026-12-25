import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import { spawn, spawnSync } from "node:child_process";
import {
  getCacheDir,
  readInstalledRecord,
  writeInstalledRecord,
  type CacheDirContext,
} from "./cacheDir.js";
import { detectAndroidSdk, type AndroidSdk } from "./androidSdk.js";
import { downloadFile, extractZip, isStuckExtractorError } from "./archiveUtils.js";
import type { Logger } from "./loader.js";

// `doc-detective install android` — the ONE explicit, opt-in place where the
// multi-GB Android toolchain is downloaded. Augment-or-bootstrap: if an SDK is
// already present it uses that SDK's sdkmanager/avdmanager to add only the
// missing pieces (platform-tools, emulator, a system image) and create the
// default AVD; if no SDK exists it bootstraps commandline-tools into
// <cacheDir>/android-sdk first. Nothing here ever runs at test time — a test
// run only *detects* an SDK (androidSdk.ts) and SKIPs when it's absent.

// Pinned Google commandline-tools build. One build number serves all hosts;
// only the platform token in the filename differs.
export const CMDLINE_TOOLS_BUILD = "11076708";
export const DEFAULT_AVD_NAME = "doc-detective";
// Abstract deviceType -> avdmanager `--device` hardware profile id. The schema
// exposes only the abstract names; this table is the single mapping to concrete
// profiles, so swapping a profile is a code change, not a schema change.
export const DEVICE_TYPE_PROFILES: Record<string, string> = {
  phone: "pixel",
  tablet: "pixel_tablet",
};

// Android release version -> API level. Accepts either a release ("14") or a
// raw API level ("34"); an already-numeric API >= 21 passes through.
const ANDROID_VERSION_TO_API: Record<string, number> = {
  "10": 29,
  "11": 30,
  "12": 31,
  "12L": 32,
  "13": 33,
  "14": 34,
  "15": 35,
};

export function androidVersionToApi(osVersion: string): number | null {
  const trimmed = String(osVersion).trim();
  if (ANDROID_VERSION_TO_API[trimmed] !== undefined)
    return ANDROID_VERSION_TO_API[trimmed];
  const n = Number(trimmed);
  if (Number.isInteger(n) && n >= 21) return n;
  return null;
}

// The system image's ABI for the current host. Emulator perf requires a native
// ABI, so Apple Silicon / ARM Linux need arm64 images, everything else x86_64.
export function hostAbi(arch: string = process.arch): "x86_64" | "arm64-v8a" {
  return arch === "arm64" ? "arm64-v8a" : "x86_64";
}

// --- Portable JRE (so Java stops being a host prerequisite) ---
//
// sdkmanager/avdmanager are Java tools. Rather than require the user to install a
// JRE, Doc Detective can download a portable Temurin JRE into its cache — the
// same "bootstrap it ourselves" approach used for the SDK. These helpers build
// the download URL and locate JAVA_HOME inside the extracted archive; the
// effectful download/extract lives below with the other real effects.

// Temurin (Eclipse Adoptium) LTS feature version to fetch. 17 is the current
// baseline sdkmanager/avdmanager require.
const JRE_FEATURE_VERSION = "17";

// The Adoptium binary API redirects to the actual JRE archive for the host
// (`.tar.gz` on Linux/macOS, `.zip` on Windows). arch: Adoptium uses `x64` and
// `aarch64`; anything unusual falls back to x64.
export function jreDownloadUrl(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): string {
  const os =
    platform === "win32" ? "windows" : platform === "darwin" ? "mac" : "linux";
  const adoptiumArch = arch === "arm64" ? "aarch64" : "x64";
  return `https://api.adoptium.net/v3/binary/latest/${JRE_FEATURE_VERSION}/ga/${os}/${adoptiumArch}/jre/hotspot/normal/eclipse`;
}

// The temp filename to save the download as, so the extractor picks the right
// tool by extension (a `.tar.gz` on POSIX, `.zip` on Windows).
export function jreArchiveFilename(
  platform: NodeJS.Platform = process.platform
): string {
  return platform === "win32" ? "jre.zip" : "jre.tar.gz";
}

// Given the directory a Temurin JRE was extracted into, resolve JAVA_HOME.
// Temurin extracts a single top-level `jdk-<ver>-jre/` directory; on macOS the
// runnable home is nested under `Contents/Home`. `entries` is the extracted
// dir's top-level names (injected so this is pure/testable).
export function resolveJavaHome(
  extractDir: string,
  entries: string[],
  platform: NodeJS.Platform = process.platform
): string | null {
  const top = entries.find((e) => /jdk|jre/i.test(e));
  if (!top) return null;
  const base = path.join(extractDir, top);
  return platform === "darwin" ? path.join(base, "Contents", "Home") : base;
}

// The `java` executable path under a JAVA_HOME, per platform.
export function javaBinPath(
  javaHome: string,
  platform: NodeJS.Platform = process.platform
): string {
  return path.join(javaHome, "bin", platform === "win32" ? "java.exe" : "java");
}

// The commandline-tools download URL for a platform.
export function cmdlineToolsUrl(platform: NodeJS.Platform): string {
  const token =
    platform === "win32" ? "win" : platform === "darwin" ? "mac" : "linux";
  return `https://dl.google.com/android/repository/commandlinetools-${token}-${CMDLINE_TOOLS_BUILD}_latest.zip`;
}

// Parse `sdkmanager --list` output into package paths (first pipe-column). The
// output has "Installed" and "Available" sections with rows like:
//   system-images;android-34;google_apis;x86_64 | 3 | Google APIs ...
// We only need the package id, so we take the first column of any row that
// looks like an id (contains a ';' or is a bare tool name we care about).
export function parseSdkmanagerList(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("---") || line.endsWith(":")) continue;
    const first = line.split("|")[0].trim();
    if (!first) continue;
    // Package ids contain ';'; bare tools we track are platform-tools/emulator.
    const isId =
      first.includes(";") || first === "platform-tools" || first === "emulator";
    if (isId && !seen.has(first)) {
      seen.add(first);
      out.push(first);
    }
  }
  return out;
}

// A parsed system-image package path.
interface ImageInfo {
  pkg: string;
  api: number;
  tag: string;
  abi: string;
}

function parseImage(pkg: string): ImageInfo | null {
  // system-images;android-<API>;<tag>;<abi>
  const parts = pkg.split(";");
  if (parts.length !== 4 || parts[0] !== "system-images") return null;
  const apiMatch = /^android-(\d+)$/.exec(parts[1]);
  if (!apiMatch) return null; // exclude preview codenames (android-Baklava, etc.)
  return { pkg, api: Number(apiMatch[1]), tag: parts[2], abi: parts[3] };
}

// Pick the best system image from a candidate list for an ABI (and optional
// osVersion). Prefers plain `google_apis` (has the Play-less Google APIs
// without the Play Store's locked/rooted constraints), newest API when no
// version is pinned. Returns the package path or null when nothing matches.
export function pickSystemImage(
  images: string[],
  { osVersion, abi }: { osVersion?: string; abi: string }
): string | null {
  const wantedApi =
    osVersion !== undefined && osVersion !== ""
      ? androidVersionToApi(osVersion)
      : null;
  // osVersion given but unmappable -> no match (caller SKIPs with guidance).
  if (osVersion !== undefined && osVersion !== "" && wantedApi === null)
    return null;

  const candidates = images
    .map(parseImage)
    .filter((i): i is ImageInfo => i !== null)
    .filter((i) => i.abi === abi && i.tag === "google_apis")
    .filter((i) => (wantedApi === null ? true : i.api === wantedApi))
    // Newest API first.
    .sort((a, b) => b.api - a.api);

  return candidates.length > 0 ? candidates[0].pkg : null;
}

interface FsDeps {
  existsSync?: (p: string) => boolean;
  readdirSync?: (p: string) => string[];
  // Only used by the Layer-2 integrity repair to wipe a partial system-image
  // dir before re-installing. Injectable so the repair path is hermetic.
  rmSync?: (p: string, opts?: { recursive?: boolean; force?: boolean }) => void;
}

// Scan <sdkRoot>/system-images/<api>/<tag>/<abi> offline (no java, no network)
// and reconstruct installed package ids. Injectable fs for hermetic tests.
export function listInstalledSystemImages(
  sdkRoot: string,
  deps: FsDeps = {}
): string[] {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readdirSync = deps.readdirSync ?? ((p: string) => fs.readdirSync(p));
  const base = path.join(sdkRoot, "system-images");
  if (!existsSync(base)) return [];
  const out: string[] = [];
  let apis: string[] = [];
  try {
    apis = readdirSync(base);
  } catch {
    return [];
  }
  for (const api of apis) {
    let tags: string[] = [];
    try {
      tags = readdirSync(path.join(base, api));
    } catch {
      continue;
    }
    for (const tag of tags) {
      let abis: string[] = [];
      try {
        abis = readdirSync(path.join(base, api, tag));
      } catch {
        continue;
      }
      for (const abi of abis) {
        out.push(`system-images;${api};${tag};${abi}`);
      }
    }
  }
  return out;
}

// Canonical files sdkmanager writes into a fully-installed system-image dir.
// A truncated/partial extraction that still exited 0 leaves these missing, so
// their presence is the integrity signal: `source.properties` is the package
// manifest sdkmanager writes, `system.img` is the image payload the emulator
// boots. Both must be present for the image to count as healthy.
const SYSTEM_IMAGE_MARKERS = ["source.properties", "system.img"];

// The on-disk directory for a system-image package id
// (`system-images;android-<API>;<tag>;<abi>` -> `<sdkRoot>/system-images/<API>/<tag>/<abi>`).
function systemImageDir(sdkRoot: string, pkg: string): string | null {
  const parts = pkg.split(";");
  if (parts.length !== 4 || parts[0] !== "system-images") return null;
  const base = path.join(sdkRoot, "system-images");
  const dir = path.join(base, parts[1], parts[2], parts[3]);
  // Containment guard: a `..` or absolute segment in the package id could
  // otherwise resolve outside <sdkRoot>/system-images and, via wipeSystemImage's
  // recursive rmSync, delete an unintended directory. Reject anything that
  // escapes the images root (mirrors the loader's exports-target containment
  // check). In practice the id is validated upstream; this is defense-in-depth
  // for the destructive path.
  const rel = path.relative(base, dir);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return dir;
}

// Verify a just-installed system image is structurally complete (all marker
// files present). Guards the rare case where sdkmanager exits 0 on a partial
// extraction. Pure over injected fs so the repair path is hermetically testable.
export function isSystemImageComplete(
  sdkRoot: string,
  pkg: string,
  deps: FsDeps = {}
): boolean {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const dir = systemImageDir(sdkRoot, pkg);
  if (!dir) return false;
  return SYSTEM_IMAGE_MARKERS.every((marker) =>
    existsSync(path.join(dir, marker))
  );
}

// Remove a (partial/corrupt) system-image dir so the next sdkmanager install
// re-downloads and re-extracts cleanly. Best-effort — a failed wipe still lets
// the reinstall attempt proceed, and the post-repair integrity re-check is the
// real gate.
function wipeSystemImage(sdkRoot: string, pkg: string, deps: FsDeps = {}): void {
  const rmSync = deps.rmSync ?? fs.rmSync;
  const dir = systemImageDir(sdkRoot, pkg);
  /* c8 ignore next — callers only pass a validated system-image id, so dir is non-null. */
  if (!dir) return;
  try {
    rmSync(dir, { recursive: true, force: true });
    /* c8 ignore next 3 — best-effort; the post-repair integrity re-check is the gate. */
  } catch {
    /* swallow a failed wipe; the reinstall + re-check still runs */
  }
}

export type AndroidInstallAction =
  | { type: "bootstrap-cmdline-tools"; url: string; dest: string }
  | { type: "accept-licenses" }
  | { type: "install-package"; pkg: string }
  | { type: "create-avd"; name: string; systemImage: string; device: string };

export interface AndroidInstallPlanInput {
  detected: AndroidSdk | null;
  cacheSdkRoot: string;
  platform: NodeJS.Platform;
  abi: string;
  installedImages: string[];
  availableImages: string[];
  osVersion?: string;
  deviceType?: string;
  avdName?: string;
  hasPlatformTools?: boolean;
  hasEmulator?: boolean;
}

export interface AndroidInstallPlan {
  sdkRoot: string;
  bootstrapped: boolean;
  actions: AndroidInstallAction[];
  systemImage: string | null;
  // Set when the plan can't proceed (no installable/installed image); the CLI
  // turns this into an actionable message and a non-zero exit.
  blocked?: string;
}

// Compute the ordered augment-or-bootstrap action list. Pure — all inputs are
// pre-resolved (detection, installed/available image lists, host abi), so the
// plan is fully determined and drives both --dry-run and real execution.
export function buildAndroidInstallPlan(
  input: AndroidInstallPlanInput
): AndroidInstallPlan {
  const actions: AndroidInstallAction[] = [];
  const bootstrapped = input.detected === null;
  const sdkRoot = input.detected?.sdkRoot ?? input.cacheSdkRoot;
  const avdName = input.avdName ?? DEFAULT_AVD_NAME;
  const device =
    DEVICE_TYPE_PROFILES[input.deviceType ?? "phone"] ??
    DEVICE_TYPE_PROFILES.phone;

  if (bootstrapped) {
    actions.push({
      type: "bootstrap-cmdline-tools",
      url: cmdlineToolsUrl(input.platform),
      dest: sdkRoot,
    });
  }
  // Licenses must be accepted before sdkmanager will install anything.
  actions.push({ type: "accept-licenses" });

  const hasPlatformTools = input.detected ? Boolean(input.hasPlatformTools) : false;
  const hasEmulator = input.detected ? Boolean(input.hasEmulator) : false;
  if (!hasPlatformTools) actions.push({ type: "install-package", pkg: "platform-tools" });
  if (!hasEmulator) actions.push({ type: "install-package", pkg: "emulator" });

  // Prefer an already-installed image; else install the best available match.
  let systemImage = pickSystemImage(input.installedImages, {
    osVersion: input.osVersion,
    abi: input.abi,
  });
  if (!systemImage) {
    systemImage = pickSystemImage(input.availableImages, {
      osVersion: input.osVersion,
      abi: input.abi,
    });
    if (systemImage) {
      actions.push({ type: "install-package", pkg: systemImage });
    }
  }
  if (!systemImage) {
    return {
      sdkRoot,
      bootstrapped,
      actions,
      systemImage: null,
      blocked: input.osVersion
        ? `Couldn't find an Android ${input.osVersion} (${input.abi}) \`google_apis\` system image that's installed or available to install.`
        : `Couldn't find a ${input.abi} \`google_apis\` system image that's installed or available to install.`,
    };
  }

  actions.push({ type: "create-avd", name: avdName, systemImage, device });
  return { sdkRoot, bootstrapped, actions, systemImage };
}

// --- Self-repair for transient SDK download flakes ---
//
// Google's SDK repo intermittently serves a truncated/corrupt package; sdkmanager
// aborts with "Error on ZipFile unknown archive" (the #501/#523 flake) and exits
// non-zero. sdkmanager re-downloads a fresh copy on the next invocation, so a
// bounded retry genuinely self-repairs — the runtime equivalent of #523's CI
// retry, but it also protects real users, not just CI. A NON-transient failure
// (bad license, unknown arg) rethrows immediately so real errors are never masked.

// Total attempts (initial + retries) for a single sdkmanager package install.
export const SDK_INSTALL_MAX_ATTEMPTS = 3;

// Transient signatures: corrupt/truncated download (sdkmanager) + the common
// network-transient classes. Matched case-insensitively as a substring of the
// error message. Kept deliberately tight — anything not listed is a real failure.
const TRANSIENT_SDK_ERROR_SIGNATURES = [
  "error on zipfile",
  "unknown archive",
  "an error occurred while preparing sdk package",
  "econnreset",
  "etimedout",
  "connection reset",
  "read timed out",
];

export function isTransientSdkError(message: unknown): boolean {
  const lower = String(message ?? "").toLowerCase();
  return TRANSIENT_SDK_ERROR_SIGNATURES.some((sig) => lower.includes(sig));
}

// The `run` effect shape (sdkmanager/avdmanager spawner), shared by the deps and
// the retry wrapper.
type SdkRun = (
  command: string,
  args: string[],
  opts?: { input?: string; cwd?: string }
) => Promise<string>;

export interface SdkRetryDeps {
  logger?: Logger;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
}

// Short, bounded backoff between attempts (2s, 4s…). Kept modest so a real user
// isn't left waiting long, but enough to let a momentary CDN blip clear.
function sdkRetryBackoffMs(attempt: number): number {
  return attempt * 2000;
}

/* c8 ignore start */
// Real inter-attempt wait; injected as a no-op in tests so they never block.
// Never unref() this timer: during `install android` the pending retry is the
// only thing keeping the event loop alive, and an unref'd backoff let the
// process exit 0 mid-retry with the image never installed (#754).
function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
/* c8 ignore stop */

/**
 * Run a single sdkmanager/avdmanager command with bounded self-repair for
 * TRANSIENT download failures. On a transient rejection with attempts left, log
 * a warn (the retry is surfaced, never silent) and retry after a short backoff;
 * a non-transient failure — or the last attempt — rethrows unchanged.
 */
export async function runSdkInstallWithRetry(
  run: SdkRun,
  command: string,
  args: string[],
  opts: { input?: string; cwd?: string } = {},
  deps: SdkRetryDeps = {}
): Promise<string> {
  const logger = deps.logger ?? (() => {});
  const sleep = deps.sleep ?? realSleep;
  const maxAttempts = deps.maxAttempts ?? SDK_INSTALL_MAX_ATTEMPTS;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await run(command, args, opts);
    } catch (error) {
      const message = (error as Error)?.message ?? String(error);
      if (attempt >= maxAttempts || !isTransientSdkError(message)) throw error;
      logger(
        `Couldn't download an Android SDK package (attempt ${attempt}/${maxAttempts}), so Doc Detective is retrying. ${message.replace(/\.$/, "")}.`,
        "warning"
      );
      await sleep(sdkRetryBackoffMs(attempt));
    }
  }
  /* c8 ignore next 2 — the loop always returns or throws; this satisfies the type. */
  throw new Error("unreachable");
}

export interface InstallReport {
  kind: "android";
  assetId: string;
  action: string;
  notes?: string[];
}

export interface AndroidInstallerDeps {
  logger?: Logger;
  // Injected effects for hermetic tests. Defaults do the real work.
  detect?: typeof detectAndroidSdk;
  javaPresent?: () => boolean;
  // Runs sdkmanager/avdmanager; resolves stdout. Real impl spawns.
  run?: (
    command: string,
    args: string[],
    opts?: { input?: string; cwd?: string }
  ) => Promise<string>;
  // Downloads + unzips the cmdline-tools bootstrap into destSdkRoot.
  bootstrap?: (url: string, destSdkRoot: string) => Promise<void>;
  // Portable-JRE provisioning (so Java isn't a host prerequisite). Defaults
  // detect a cached JRE and, when absent, download a Temurin JRE into the cache.
  detectCachedJavaHome?: (cacheJreRoot: string) => string | null;
  bootstrapJava?: (cacheJreRoot: string) => Promise<string>;
  setJavaEnv?: (javaHome: string, platform: NodeJS.Platform) => void;
  fs?: FsDeps;
  arch?: string;
  platform?: NodeJS.Platform;
  // Inter-attempt backoff for the transient-install retry; injected as a no-op
  // in tests so they never wait. Defaults to a real timer.
  sleep?: (ms: number) => Promise<void>;
}

export interface EnsureJavaResult {
  ok: boolean;
  source?: "system" | "cache" | "bootstrap";
  javaHome?: string;
  reason?: string;
}

// Point JAVA_HOME (and PATH) at a Doc-Detective-managed JRE so the sdkmanager /
// avdmanager spawns that follow — in this process — pick it up.
function applyJavaEnv(javaHome: string, platform: NodeJS.Platform): void {
  process.env.JAVA_HOME = javaHome;
  const bin = path.join(javaHome, "bin");
  const sep = platform === "win32" ? ";" : ":";
  if (!(process.env.PATH ?? "").split(sep).includes(bin)) {
    process.env.PATH = `${bin}${sep}${process.env.PATH ?? ""}`;
  }
}

/**
 * Make a Java runtime available for sdkmanager/avdmanager without requiring one
 * on the host: use the system Java if present, else a previously cached
 * Doc-Detective JRE, else download a portable Temurin JRE into the cache. On a
 * cache/bootstrap hit JAVA_HOME + PATH are pointed at it for the rest of this
 * process. Effects are injected so the branch logic is unit-testable.
 */
export async function ensureJava(deps: {
  javaPresent: () => boolean;
  cacheJreRoot: string;
  detectCachedJavaHome: (cacheJreRoot: string) => string | null;
  bootstrapJava: (cacheJreRoot: string) => Promise<string>;
  setJavaEnv?: (javaHome: string, platform: NodeJS.Platform) => void;
  platform?: NodeJS.Platform;
  logger?: Logger;
}): Promise<EnsureJavaResult> {
  const platform = deps.platform ?? process.platform;
  const setEnv = deps.setJavaEnv ?? applyJavaEnv;
  const log = deps.logger ?? (() => {});

  if (deps.javaPresent()) return { ok: true, source: "system" };

  const cached = deps.detectCachedJavaHome(deps.cacheJreRoot);
  if (cached) {
    setEnv(cached, platform);
    return { ok: true, source: "cache", javaHome: cached };
  }

  log(
    `Couldn't find a Java runtime for \`sdkmanager\` and \`avdmanager\`, so Doc Detective is downloading a portable Temurin JRE ${JRE_FEATURE_VERSION} into its cache. This happens once.`,
    "warning"
  );
  try {
    const javaHome = await deps.bootstrapJava(deps.cacheJreRoot);
    setEnv(javaHome, platform);
    log(`Using a Doc-Detective-managed JRE at ${javaHome}.`, "info");
    return { ok: true, source: "bootstrap", javaHome };
  } catch (error) {
    return { ok: false, reason: (error as Error)?.message ?? String(error) };
  }
}

/**
 * Execute (or, with dryRun, only report) the android install plan. Licenses
 * acceptance and downloads happen only with `yes: true`; without it the plan
 * is printed and the caller exits non-zero, matching Doc Detective's
 * prompt-averse CLI style. Java (JRE 17+) is required for sdkmanager/avdmanager
 * and checked up front.
 *
 * `toolsOnly` stops after platform-tools and the emulator: no system image, no
 * AVD, nothing recorded. The Android preflight uses it to repair an SDK that
 * has its images but no emulator package (ADR 01215).
 */
export async function installAndroid({
  yes = false,
  force = false,
  dryRun = false,
  toolsOnly = false,
  osVersion,
  deviceType,
  ctx = {},
  deps = {},
}: {
  yes?: boolean;
  force?: boolean;
  dryRun?: boolean;
  toolsOnly?: boolean;
  osVersion?: string;
  deviceType?: string;
  ctx?: CacheDirContext;
  deps?: AndroidInstallerDeps;
}): Promise<InstallReport[]> {
  const logger: Logger = deps.logger ?? (() => {});
  const platform = deps.platform ?? process.platform;
  const abi = hostAbi(deps.arch);
  const detect = deps.detect ?? detectAndroidSdk;
  const fsDeps = deps.fs ?? {};

  const cacheSdkRoot = path.join(getCacheDir(ctx), "android-sdk");
  const detected = detect(ctx, {});
  const installedImages = detected
    ? listInstalledSystemImages(detected.sdkRoot, fsDeps)
    : [];
  // Only query available images (needs java + network) when we might install
  // one — i.e. no installed image already matches.
  const needAvailable =
    pickSystemImage(installedImages, { osVersion, abi }) === null;
  let availableImages: string[] = [];

  const planInput = {
    detected,
    cacheSdkRoot,
    platform,
    abi,
    installedImages,
    availableImages, // filled from `sdkmanager --list` in the yes-path below
    osVersion,
    deviceType,
    hasPlatformTools: Boolean(detected?.adb),
    hasEmulator: Boolean(detected?.emulator),
  };
  let plan = buildAndroidInstallPlan(planInput);

  // Dry-run is a pure preview — no java, no network, no spawn — so it comes
  // before any capability check.
  if (dryRun) {
    logger(`Android install plan (SDK root: ${plan.sdkRoot}):`, "info");
    for (const action of plan.actions) {
      logger(`  - ${describeAction(action)}`, "info");
    }
    if (plan.blocked) logger(`  ! ${plan.blocked}`, "warning");
    if (needAvailable && !plan.systemImage) {
      logger(
        "  A matching system image may become available after `sdkmanager --list`. Rerun with `--yes` to install.",
        "info"
      );
    }
    return plan.actions.map((a) => ({
      kind: "android" as const,
      assetId: actionAssetId(a),
      action: "planned",
    }));
  }

  if (!yes) {
    logger(
      "Couldn't install the Android toolchain without confirmation, because it's a multi-GB download. Rerun with `--yes` to proceed, or `--dry-run` to preview.",
      "error"
    );
    logger(
      "Android SDK licenses: https://developer.android.com/studio/terms",
      "info"
    );
    return [{ kind: "android", assetId: "confirmation", action: "declined" }];
  }

  // A bootstrap or package install needs Java for sdkmanager/avdmanager. Provide
  // it without requiring one on the host: system Java, else a cached JRE, else a
  // one-time portable Temurin download. Runs only after the --yes guard so the
  // JRE download is part of the confirmed install, never a surprise.
  const cacheJreRoot = path.join(getCacheDir(ctx), "jre");
  const java = await ensureJava({
    javaPresent: deps.javaPresent ?? realJavaPresent,
    cacheJreRoot,
    detectCachedJavaHome: deps.detectCachedJavaHome ?? realDetectCachedJavaHome,
    bootstrapJava: deps.bootstrapJava ?? realBootstrapJava,
    setJavaEnv: deps.setJavaEnv,
    platform,
    logger,
  });
  if (!java.ok) {
    logger(
      `Couldn't set up a Java runtime, which Android setup needs: ${String(java.reason).replace(/\.$/, "")}. Install a JRE 17 or later, such as Temurin, and rerun.`,
      "error"
    );
    return [{ kind: "android", assetId: "java", action: "missing" }];
  }

  // --- Real execution (yes && !dryRun). Effects are injected for tests. ---
  // Imperative and bootstrap-aware: cmdline-tools may not exist yet, and the
  // system image can't be chosen until sdkmanager can query what's available —
  // so the flow is bootstrap → licenses → platform-tools/emulator → resolve &
  // install image → create AVD, working the same for a from-nothing bootstrap
  // and an augment of an existing SDK.
  const run = deps.run ?? realRun;
  const bootstrap = deps.bootstrap ?? realBootstrap;
  const reports: InstallReport[] = [];
  const sdkRoot = plan.sdkRoot;
  const sdkArg = "--sdk_root=" + sdkRoot;
  // Self-repair transient corrupt-download flakes on every package install.
  const retryDeps: SdkRetryDeps = { logger, sleep: deps.sleep };

  // 1. Bootstrap the command-line tools when no SDK exists (the "portable
  //    Android" download: fetch + unzip + relocate into the cache).
  if (plan.bootstrapped) {
    logger(
      `Downloading the Android command-line tools into ${sdkRoot}. This happens once.`,
      "info"
    );
    try {
      await bootstrap(cmdlineToolsUrl(platform), sdkRoot);
    } catch (error: any) {
      logger(
        `Couldn't download the Android command-line tools: ${String(error?.message ?? error).replace(/\.$/, "")}.`,
        "error"
      );
      return [{ kind: "android", assetId: "cmdline-tools", action: "failed" }];
    }
    reports.push({ kind: "android", assetId: "cmdline-tools", action: "installed" });
  }

  const sdkmanager = toolPath(sdkRoot, "sdkmanager", platform);
  const avdmanager = toolPath(sdkRoot, "avdmanager", platform);

  // 2. Accept licenses (sdkmanager exists now, from the bootstrap or the SDK).
  await run(sdkmanager, [sdkArg, "--licenses"], { input: "y\n".repeat(50) });
  reports.push({ kind: "android", assetId: "licenses", action: "accepted" });

  // 3. Ensure platform-tools (adb) + emulator are present. sdkmanager is a
  //    no-op when they already are, so this is safe on an augment too.
  for (const pkg of ["platform-tools", "emulator"]) {
    const alreadyHave =
      (pkg === "platform-tools" && detected?.adb) ||
      (pkg === "emulator" && detected?.emulator);
    if (alreadyHave) continue;
    await runSdkInstallWithRetry(run, sdkmanager, [sdkArg, pkg], {}, retryDeps);
    reports.push({ kind: "android", assetId: pkg, action: "installed" });
  }
  if (toolsOnly) return reports;

  // 4. Resolve the system image: an installed match first, else query what's
  //    available (`sdkmanager --list`) and install it.
  let systemImage = pickSystemImage(listInstalledSystemImages(sdkRoot, fsDeps), {
    osVersion,
    abi,
  });
  if (!systemImage) {
    let listOut = "";
    try {
      listOut = await run(sdkmanager, [sdkArg, "--list"]);
    } catch {
      // Leave empty; blocked below with guidance.
    }
    const available = parseSdkmanagerList(listOut).filter((p) =>
      p.startsWith("system-images;")
    );
    systemImage = pickSystemImage(available, { osVersion, abi });
    if (!systemImage) {
      logger(
        `Couldn't find an ${osVersion ? `Android ${osVersion} ` : ""}${abi} \`google_apis\` system image to install. Rerun with \`--os-version\` set to an available level.`,
        "error"
      );
      return [...reports, { kind: "android", assetId: "system-image", action: "blocked" }];
    }
    await runSdkInstallWithRetry(run, sdkmanager, [sdkArg, systemImage], {}, retryDeps);
    // Integrity probe: a truncated extraction can still exit 0. If the freshly
    // installed image is structurally incomplete, wipe it and reinstall once; if
    // it's STILL incomplete, abort before building an AVD from a bad image.
    if (!isSystemImageComplete(sdkRoot, systemImage, fsDeps)) {
      logger(
        `Couldn't verify the installed system image \`${systemImage}\`: it looks incomplete, so Doc Detective is reinstalling it.`,
        "warning"
      );
      wipeSystemImage(sdkRoot, systemImage, fsDeps);
      await runSdkInstallWithRetry(run, sdkmanager, [sdkArg, systemImage], {}, retryDeps);
      if (!isSystemImageComplete(sdkRoot, systemImage, fsDeps)) {
        logger(
          `Couldn't install a complete system image \`${systemImage}\`: it's still incomplete after a reinstall, so Doc Detective didn't create the AVD. Rerun to download a clean copy.`,
          "error"
        );
        return [
          ...reports,
          { kind: "android", assetId: "system-image", action: "corrupt" },
        ];
      }
    }
    reports.push({ kind: "android", assetId: systemImage, action: "installed" });
  }

  // 5. Create the default AVD from the resolved image.
  const avdName = DEFAULT_AVD_NAME;
  const device =
    DEVICE_TYPE_PROFILES[deviceType ?? "phone"] ?? DEVICE_TYPE_PROFILES.phone;
  if (force) {
    try {
      await run(avdmanager, ["delete", "avd", "-n", avdName]);
    } catch {
      // no such avd — fine
    }
  }
  await run(
    avdmanager,
    ["create", "avd", "-n", avdName, "-k", systemImage, "--device", device, "--force"],
    { input: "no\n" }
  );
  reports.push({ kind: "android", assetId: `avd:${avdName}`, action: "created" });

  recordAndroidInstall(ctx, {
    sdkRoot,
    bootstrapped: plan.bootstrapped,
    systemImage,
    avdName: { name: avdName },
  });
  return reports;
}

function describeAction(a: AndroidInstallAction): string {
  switch (a.type) {
    case "bootstrap-cmdline-tools":
      return `bootstrap Android commandline-tools into ${a.dest}`;
    case "accept-licenses":
      return "accept Android SDK licenses";
    case "install-package":
      return `install ${a.pkg}`;
    case "create-avd":
      return `create AVD "${a.name}" (${a.device}) from ${a.systemImage}`;
  }
}

function actionAssetId(a: AndroidInstallAction): string {
  switch (a.type) {
    case "bootstrap-cmdline-tools":
      return "cmdline-tools";
    case "accept-licenses":
      return "licenses";
    case "install-package":
      return a.pkg;
    case "create-avd":
      return `avd:${a.name}`;
  }
}

function toolPath(
  sdkRoot: string,
  tool: string,
  platform: NodeJS.Platform
): string {
  const suffix = platform === "win32" ? ".bat" : "";
  return path.join(sdkRoot, "cmdline-tools", "latest", "bin", tool + suffix);
}

// The only characters an Android SDK command/arg legitimately needs: letters,
// digits, space, and path/arg punctuation (`. _ : ; = \ / @ + ~ ( ) -`). Every
// cmd.exe metacharacter (`& | < > ^ " ' $ % !` and backtick) is excluded, so a
// validated token cannot break out of the command line.
const SAFE_SHELL_TOKEN = /^[A-Za-z0-9 ._:;=\\/@+~()-]*$/;

// Build a single cmd.exe command line from a command + args. sdkmanager and
// avdmanager are `.bat` shims Node 20.12+/22 refuses to `spawn` without
// shell:true (CVE-2024-27980); this feeds the shell:true no-args form (which
// also avoids the DEP0190 array-arg warning). Every token is validated against
// SAFE_SHELL_TOKEN first and rejected otherwise — a hard barrier against command
// injection through a config-derived path or arg (not just a quoting
// convention): with no metacharacter surviving, the assembled line cannot break
// out into a second command. Only whitespace tokens are quoted, so the
// `;`-laden system-image id (a cmd.exe non-metacharacter) is passed verbatim.
// Exported for testing.
//
// NOTE: CodeQL flags the downstream shell:true spawn as js/command-line-injection
// — a known false positive for this managed-tool exec (Doc Detective runs its
// OWN sdkmanager/avdmanager from its own cache dir; the "user input" is a
// DD-controlled path), the same class already dismissed for verifyDriverBinary.
// The SAFE_SHELL_TOKEN barrier above is the real mitigation. This Windows-only
// path is never exercised by CI (the emulator legs are Linux/KVM).
export function winShellCommand(command: string, args: string[]): string {
  const tokens = [command, ...args];
  for (const token of tokens) {
    if (!SAFE_SHELL_TOKEN.test(token)) {
      throw new Error(
        `Couldn't run an Android SDK command: it has an unsafe token, ${JSON.stringify(token)}.`
      );
    }
  }
  // Only whitespace needs quoting now; no metacharacter (incl. `"`) survives.
  return tokens.map((s) => (/\s/.test(s) ? `"${s}"` : s)).join(" ");
}

function recordAndroidInstall(
  ctx: CacheDirContext,
  {
    sdkRoot,
    bootstrapped,
    systemImage,
    avdName,
  }: {
    sdkRoot: string;
    bootstrapped: boolean;
    systemImage: string | null;
    avdName?: { name: string };
  }
): void {
  const record = readInstalledRecord(ctx);
  const prior = record.android;
  record.android = {
    sdkRoot,
    bootstrapped: bootstrapped || Boolean(prior?.bootstrapped),
    systemImages: dedupe([
      ...(prior?.systemImages ?? []),
      ...(systemImage ? [systemImage] : []),
    ]),
    avds: dedupe([...(prior?.avds ?? []), ...(avdName ? [avdName.name] : [])]),
    installedAt: nowIso(),
  };
  writeInstalledRecord(record, ctx);
}

function dedupe(list: string[]): string[] {
  return [...new Set(list)];
}

// Isolated so the record write has one timestamp source (tests can't inject it,
// but the surrounding logic is covered via injected run/detect; the timestamp
// itself is inert).
function nowIso(): string {
  return new Date().toISOString();
}

// --- Real effects (only used when deps aren't injected; tests inject all of
// these, so they're excluded from coverage per ADR 01017's honest-100 policy:
// exercising them means spawning java/sdkmanager and downloading multi-GB
// artifacts, which belongs to the manual dev-box / CI-emulator verification,
// not the unit suite). ---

/* c8 ignore start */
function realJavaPresent(): boolean {
  try {
    const res = spawnSync("java", ["-version"], { stdio: "ignore" });
    return res.status === 0;
  } catch {
    return false;
  }
}

// The single AVD directory Doc Detective pins for BOTH avdmanager (create) and
// the emulator (list/boot), via ANDROID_AVD_HOME. Without pinning, a host's
// ANDROID_USER_HOME / ANDROID_SDK_HOME can send avdmanager and the emulator to
// different dirs, so the emulator reports "Unknown AVD name" for an AVD we just
// created (seen on GitHub's hosted Linux runners). Creates the dir so avdmanager
// can write its `.ini` immediately. Shared by the installer and the runtime
// device layer so `install android` and test-time boot agree on one location.
export function androidAvdHome(): string {
  const home = path.join(os.homedir(), ".android", "avd");
  try {
    fs.mkdirSync(home, { recursive: true });
  } catch {
    /* best-effort; avdmanager surfaces a real failure if it can't write */
  }
  return home;
}

// The snapshot every managed emulator boot resumes from (ADR 01106): taken
// right after an AVD's first cold boot, before any test touches the device,
// and never auto-saved over.
export const CLEAN_SNAPSHOT_NAME = "doc-detective-clean";

// An AVD's directory: `<name>.ini` names it in `path=`; avdmanager's default
// is `<avdHome>/<name>.avd`.
function avdDirFor(avdHome: string, name: string): string {
  try {
    const ini = fs.readFileSync(path.join(avdHome, `${name}.ini`), "utf8");
    const match = /^path=(.+)$/m.exec(ini);
    if (match) return match[1].trim();
  } catch {
    /* missing/unreadable ini: keep the default layout */
  }
  return path.join(avdHome, `${name}.avd`);
}

function cleanSnapshotDir(avdHome: string, name: string): string {
  return path.join(avdDirFor(avdHome, name), "snapshots", CLEAN_SNAPSHOT_NAME);
}

/**
 * Whether the AVD has a complete clean snapshot. `snapshot.pb` is written
 * last, so a directory without it is an aborted save.
 */
export function hasCleanSnapshot(
  name: string,
  { avdHome = androidAvdHome() }: { avdHome?: string } = {}
): boolean {
  return fs.existsSync(path.join(cleanSnapshotDir(avdHome, name), "snapshot.pb"));
}

// What a clean snapshot was built for (ADR 01108), kept beside it so a
// snapshot whose baked-in Appium helpers no longer match the driver is retaken.
export interface CleanSnapshotMeta {
  driverVersion?: string;
}

const CLEAN_SNAPSHOT_META = "doc-detective.json";

/** The clean snapshot's metadata, or null when absent or unreadable. */
export function readCleanSnapshotMeta(
  name: string,
  { avdHome = androidAvdHome() }: { avdHome?: string } = {}
): CleanSnapshotMeta | null {
  try {
    const parsed = JSON.parse(
      fs.readFileSync(path.join(cleanSnapshotDir(avdHome, name), CLEAN_SNAPSHOT_META), "utf8")
    );
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCleanSnapshotMeta(
  name: string,
  meta: CleanSnapshotMeta,
  { avdHome = androidAvdHome() }: { avdHome?: string } = {}
): void {
  fs.writeFileSync(
    path.join(cleanSnapshotDir(avdHome, name), CLEAN_SNAPSHOT_META),
    JSON.stringify(meta)
  );
}

/** Delete one AVD's clean snapshot (a bad one the boot couldn't resume). */
export function discardCleanSnapshot(
  name: string,
  { avdHome = androidAvdHome() }: { avdHome?: string } = {}
): void {
  fs.rmSync(cleanSnapshotDir(avdHome, name), { recursive: true, force: true });
}

/**
 * Delete Doc Detective's clean boot snapshot from every AVD in `avdHome`, so
 * each AVD's next managed boot cold-boots and retakes it from its current
 * state. Other snapshots are untouched. A removal that fails (e.g. EBUSY while
 * an emulator holds the files) is reported and the rest still reset. A missing
 * AVD home means nothing to reset; any other read error propagates. With
 * `dryRun`, reports what would be reset and deletes nothing.
 */
export function resetCleanSnapshots({
  avdHome = androidAvdHome(),
  dryRun = false,
  readdirSync = fs.readdirSync,
  rmSync = fs.rmSync,
}: {
  avdHome?: string;
  dryRun?: boolean;
  readdirSync?: (dir: string) => string[];
  rmSync?: (target: string, opts: { recursive: boolean; force: boolean }) => void;
} = {}): { reset: string[]; failed: { name: string; error: string }[] } {
  let entries: string[];
  try {
    entries = readdirSync(avdHome);
  } catch (error: any) {
    if (error?.code === "ENOENT") return { reset: [], failed: [] };
    throw error;
  }
  const reset: string[] = [];
  const failed: { name: string; error: string }[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(".ini")) continue;
    const name = entry.slice(0, -".ini".length);
    const snapshot = cleanSnapshotDir(avdHome, name);
    if (!fs.existsSync(snapshot)) continue;
    try {
      if (!dryRun) rmSync(snapshot, { recursive: true, force: true });
      reset.push(name);
    } catch (error: any) {
      failed.push({ name, error: error?.message ?? String(error) });
    }
  }
  return { reset, failed };
}

async function realRun(
  command: string,
  args: string[],
  opts: { input?: string; cwd?: string } = {}
): Promise<string> {
  // sdkmanager/avdmanager are `.bat` shims on Windows, and Node 20.12+/22 refuse
  // to spawn `.bat`/`.cmd` without `shell: true` (CVE-2024-27980). Run those
  // through the shell as a single pre-quoted command string (winShellCommand
  // validates every token first), so paths with spaces survive cmd.exe's parse.
  // Pin ANDROID_AVD_HOME so the AVD avdmanager creates lands where the emulator
  // later looks for it.
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ANDROID_AVD_HOME: androidAvdHome(),
  };
  const useShell = process.platform === "win32" && /\.(bat|cmd)$/i.test(command);
  const child = useShell
    ? spawn(winShellCommand(command, args), {
        cwd: opts.cwd,
        stdio: ["pipe", "pipe", "pipe"],
        shell: true,
        env,
      })
    : spawn(command, args, {
        cwd: opts.cwd,
        stdio: ["pipe", "pipe", "pipe"],
        env,
      });
  return await new Promise((resolve, reject) => {
    let out = "";
    let err = "";
    child.stdout?.on("data", (d) => (out += d.toString()));
    child.stderr?.on("data", (d) => (err += d.toString()));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve(out)
        : reject(new Error(`${command} exited with code ${code}: ${(err || out).trim()}`))
    );
    if (opts.input) child.stdin?.write(opts.input);
    child.stdin?.end();
  });
}

// Bootstrap the Android command-line tools from nothing: download the platform
// zip, extract it, and relocate its inner `cmdline-tools/` to
// `<destSdkRoot>/cmdline-tools/latest/` (the layout sdkmanager requires). This
// is the "portable Android" install — a self-contained SDK root under the Doc
// Detective cache, no system Android Studio needed. (sdkmanager/avdmanager need
// a JRE 17+; installAndroid provisions one via ensureJava before this runs, so
// Java isn't a host prerequisite either.)
// Look for a previously downloaded Doc-Detective JRE under <cache>/jre and
// return its JAVA_HOME if the `java` binary is present.
function realDetectCachedJavaHome(cacheJreRoot: string): string | null {
  if (!fs.existsSync(cacheJreRoot)) return null;
  const entries = fs.readdirSync(cacheJreRoot);
  const home = resolveJavaHome(cacheJreRoot, entries, process.platform);
  return home && fs.existsSync(javaBinPath(home)) ? home : null;
}

// Download + extract a portable Temurin JRE into <cache>/jre and return its
// JAVA_HOME. Reuses the redirect-following downloader and the cross-platform
// extractor (its `tar -xf` handles the POSIX `.tar.gz`).
async function realBootstrapJava(cacheJreRoot: string): Promise<string> {
  const url = jreDownloadUrl();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-jre-"));
  // An extractor that couldn't be stopped may still be writing, so its
  // folders are left in place rather than deleted under it.
  let stuck = false;
  try {
    const archive = path.join(tmpDir, jreArchiveFilename());
    await downloadFile(url, archive);
    fs.rmSync(cacheJreRoot, { recursive: true, force: true });
    fs.mkdirSync(cacheJreRoot, { recursive: true });
    try {
      await extractZip(archive, cacheJreRoot);
      const home = realDetectCachedJavaHome(cacheJreRoot);
      if (!home) {
        throw new Error("Couldn't find a runnable `java` binary in the extracted JRE.");
      }
      return home;
    } catch (error) {
      stuck = isStuckExtractorError(error);
      // A half-extracted JRE can still hold a java binary, which the next
      // run would reuse as the cache. Keep failed output out of it.
      if (!stuck) fs.rmSync(cacheJreRoot, { recursive: true, force: true });
      else {
        // A stuck extractor may still be writing, so don't delete under it.
        // Move the folder aside instead, so the next run doesn't reuse a
        // half-extracted JRE. If the move fails (Windows locks it), the
        // folder stays where it is.
        try {
          fs.renameSync(cacheJreRoot, `${cacheJreRoot}.stuck-${Date.now()}`);
        } catch {
          // best effort
        }
      }
      throw error;
    }
  } finally {
    if (!stuck) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function realBootstrap(url: string, destSdkRoot: string): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-android-cli-"));
  let stuck = false;
  try {
    const zipPath = path.join(tmpDir, "cmdline-tools.zip");
    await downloadFile(url, zipPath);
    const extractDir = path.join(tmpDir, "extracted");
    fs.mkdirSync(extractDir, { recursive: true });
    await extractZip(zipPath, extractDir).catch((error) => {
      stuck = isStuckExtractorError(error);
      throw error;
    });
    // The archive holds a top-level `cmdline-tools/` directory.
    const inner = path.join(extractDir, "cmdline-tools");
    if (!fs.existsSync(inner)) {
      throw new Error(
        "Couldn't install the Android command-line tools: the archive has no top-level `cmdline-tools/` folder."
      );
    }
    const dest = path.join(destSdkRoot, "cmdline-tools", "latest");
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.rmSync(dest, { recursive: true, force: true });
    try {
      fs.renameSync(inner, dest);
    } catch {
      // rename fails across filesystems (tmp -> cache); fall back to a copy.
      fs.cpSync(inner, dest, { recursive: true });
    }
  } finally {
    if (!stuck) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/* c8 ignore stop */
