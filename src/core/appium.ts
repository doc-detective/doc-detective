import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getRuntimeDir } from "../runtime/cacheDir.js";
import type { Server } from "./appiumReuse.js";
import { requireYaml } from "./lazyYaml.js";

export {
  setAppiumHome,
  appiumHomeForDriverPath,
  useDriversArgs,
  browserPoolDriverPackages,
  appiumLockPath,
  clearAbandonedAppiumLock,
  trackAppiumStartup,
  startupOutput,
};

// The lock every Appium 4 server takes while it reads the driver manifest of
// `appiumHome`. Mirrors resolveManifestLockfilePath in Appium's utils/env.js.
async function appiumLockPath(appiumHome: string): Promise<string> {
  const home = await fs.promises
    .realpath(appiumHome)
    .catch(() => path.resolve(appiumHome));
  const hash = createHash("sha256").update(home).digest("hex").slice(0, 32);
  return path.join(os.homedir(), ".cache", "appium", "locks", `${hash}.lock`);
}

// Appium holds the lock for under a second, but leaves the file behind when its
// delete fails or it's killed. Every later server then waits 120 s and exits
// (ADR 01305). Deletes a lock over 60 s old, and returns its path if it did.
const ABANDONED_LOCK_MS = 60000;
async function clearAbandonedAppiumLock(
  appiumHome: string
): Promise<string | undefined> {
  const lock = await appiumLockPath(appiumHome);
  try {
    // Synchronous, so another start in this process can't delete the old lock in
    // between and leave this one deleting its successor.
    if (Date.now() - fs.statSync(lock).mtimeMs < ABANDONED_LOCK_MS) return undefined;
    fs.unlinkSync(lock);
    return lock;
  } catch {
    // No lock, or it can't be deleted now. The next poll tries again.
    return undefined;
  }
}

// Record how a starting server ends and the last of what it prints. The
// listeners stay for its whole life: unread, Appium's output fills the pipe and
// it stops answering.
const STARTUP_OUTPUT_LIMIT = 2000;
function trackAppiumStartup(server: Server): Server {
  const startup: NonNullable<Server["startup"]> = { output: "" };
  server.startup = startup;
  const keep = (chunk: unknown) => {
    if (server.startup !== startup) return;
    startup.output = (startup.output + String(chunk)).slice(-STARTUP_OUTPUT_LIMIT);
  };
  server.process?.stdout?.on("data", keep);
  server.process?.stderr?.on("data", keep);
  // "close", not "exit": by then all of its output has arrived.
  server.process?.on("close", (code, signal) => {
    startup.ended = signal ? `was ended by ${signal}` : `exited with code ${code}`;
  });
  return server;
}

function startupOutput(server: Server): string {
  // eslint-disable-next-line no-control-regex
  const text = server.startup?.output.replace(/\x1b\[[0-9;]*m/g, "").trim();
  return text ? ` Appium's last output: ${text}` : "";
}

// Appium CLI args that load only `packages` instead of every driver in the
// home (ADR 01117). The shared runtime home also holds the heavy mobile
// drivers, and requiring them all doubled a browser server's startup (~2.5s
// vs ~1.3s). Each package is named by its `appium.driverName` — the key
// Appium's manifest scan registers it under — and only when it's installed
// in `<appiumHome>/node_modules`, because Appium refuses to start on an
// unknown name. When a manifest exists, every installed requested driver must
// appear there as `drivers.<name>.pkgName` exactly; a mismatch or an
// unparseable manifest can't be verified. Unverifiable or nothing installed →
// no args, keeping the load-all default.
function useDriversArgs(appiumHome: string, packages: string[]): string[] {
  let manifestText: string | undefined;
  try {
    manifestText = fs.readFileSync(
      path.join(appiumHome, "node_modules", ".cache", "appium", "extensions.yaml"),
      "utf8"
    );
  } catch {
    // No manifest: Appium scans node_modules on start, so on disk is enough.
  }
  let registered: Record<string, { pkgName?: string } | undefined> | undefined;
  if (manifestText !== undefined) {
    try {
      registered = requireYaml().parse(manifestText)?.drivers ?? {};
    } catch {
      return [];
    }
  }
  const names = packages.flatMap((pkg) => {
    try {
      const name = JSON.parse(
        fs.readFileSync(
          path.join(appiumHome, "node_modules", pkg, "package.json"),
          "utf8"
        )
      )?.appium?.driverName;
      return typeof name === "string" && name ? [{ name, pkg }] : [];
    } catch {
      return [];
    }
  });
  // A manifest that disagrees with what's on disk is stale. A partial list is
  // unsafe either way (Appium may refuse the name, or rescan and then never
  // load the one left out), so fall back to loading everything.
  if (registered && names.some(({ name, pkg }) => registered[name]?.pkgName !== pkg)) {
    return [];
  }
  return names.length
    ? [`--use-drivers=${names.map(({ name }) => name).join(",")}`]
    : [];
}

// Drivers a desktop browser-pool server can host. Safari's driver only runs
// on macOS (its package declares platformNames Mac/iOS).
function browserPoolDriverPackages(platform: string): string[] {
  return [
    "appium-chromium-driver",
    "appium-geckodriver",
    ...(platform === "darwin" ? ["appium-safari-driver"] : []),
  ];
}

// Given a resolved driver module path like
// `<X>/node_modules/appium-geckodriver/build/lib/index.js`, return `<X>` — the
// directory whose `node_modules` holds the driver. `appium driver list` looks
// in `<APPIUM_HOME>/node_modules`, so this is the home that makes the driver
// resolvable. Returns null if the path has no `node_modules` segment.
function appiumHomeForDriverPath(driverEntry: string): string | null {
  const marker = `${path.sep}node_modules${path.sep}`;
  const idx = driverEntry.lastIndexOf(marker);
  return idx === -1 ? null : driverEntry.slice(0, idx);
}

// Every Appium server — browser and app surface alike — is homed at
// <cacheDir>/runtime, where Appium and its drivers are installed (the loader
// never resolves them from the shim). One home means one extension manifest
// and one copy of each driver (ADR 01111).
function setAppiumHome(ctx: { cacheDir?: string } = {}) {
  process.env.APPIUM_HOME = getRuntimeDir({ cacheDir: ctx.cacheDir });
}
