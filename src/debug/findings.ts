// Interpretation layer for the diagnostic dump.
//
// Pure functions over the already-collected DebugData (no I/O, no probing —
// the data sections did that). Each rule turns a data condition into a
// human-readable Finding with, where possible, the exact fix command. This
// is what makes the dump self-service for support: instead of "Chrome NOT
// AVAILABLE", the user sees "→ run `doc-detective install runtime`".
//
// Modeled on the hints philosophy in src/hints/: small, pure, concrete.
// `import type` keeps this a compile-time-only dependency on index.ts, so
// there's no runtime import cycle.

import type { DebugData } from "./index.js";
import { WRITE_CAUSES } from "../reporters/model.js";

export interface Finding {
  severity: "error" | "warning" | "info";
  title: string;
  detail: string;
  fix?: string;
}

type Rule = (data: DebugData) => Finding | null;

function findDriver(data: DebugData, pkg: string) {
  return (data.appium?.drivers || []).find((d) => d.name === pkg);
}

function findBrowser(data: DebugData, name: string) {
  return (data.browsers?.browsers || []).find((b) => b.name === name);
}

// Chrome can't run and its Appium driver is missing or unregistered → the
// runtime install is incomplete.
const chromeUnavailable: Rule = (data) => {
  const chrome = findBrowser(data, "chrome");
  if (!chrome || !chrome.supported || chrome.available) return null;
  const driver = findDriver(data, "appium-chromium-driver");
  // Suppress only when the driver is confirmed resolvable AND registered.
  if (driver && driver.npmResolvable && driver.registered === true) return null;
  // Tailor the detail to what we actually know: a missing driver, a confirmed
  // unregistered one, and an unknown-registration one (manifest absent) are
  // distinct — saying "missing or not registered" for the unknown case would
  // be wrong (the package resolved fine; only its registration is unverified).
  const detail =
    !driver || !driver.npmResolvable
      ? "Chrome shows NOT AVAILABLE and its Appium driver (appium-chromium-driver) is missing, so browser tests can't run."
      : driver.registered === false
      ? "Chrome shows NOT AVAILABLE and appium-chromium-driver is installed but not registered under the active APPIUM_HOME."
      : "Chrome shows NOT AVAILABLE. appium-chromium-driver is installed, but its registration is unknown (Appium manifest missing or unreadable).";
  return {
    severity: "error",
    title: "Chrome is not available",
    detail,
    fix: "doc-detective install runtime",
  };
};

// Recorded install is older than the declared constraint → stale install.
const staleInstall: Rule = (data) => {
  const outdated = (data.install?.rows || []).filter((r) => r.outdated);
  if (outdated.length === 0) return null;
  return {
    severity: "warning",
    title: "Install looks stale",
    detail: `Outdated: ${outdated.map((r) => r.assetId).join(", ")}. A stale install is a common source of hard-to-explain failures.`,
    fix: "doc-detective install runtime",
  };
};

// cacheDir not writable → lazy installs and recordings have nowhere to go.
const cacheNotWritable: Rule = (data) => {
  const entry = (data.cache?.entries || []).find((e) => e.label === "cacheDir");
  // Resolving the cacheDir is the probe's first step, so no entry plus an
  // error means it couldn't be created (EACCES, unsafe path, ...).
  if (!entry && data.cache?.error) {
    // getCacheDir rejects a shell metacharacter before it tries mkdir, with a
    // plain Error and no code. A filesystem error always has a code, and its
    // message names the path, which may hold the same words.
    if (!data.cache.errorCode && /^[^:]* contains a shell-metacharacter \(/.test(data.cache.error)) {
      return {
        severity: "error",
        title: "Cache directory path isn't safe",
        detail:
          "Couldn't use the cache directory: its path has a character that isn't safe in a shell command, such as `%`, `&`, or `!`.",
        fix: "set DOC_DETECTIVE_CACHE_DIR to a path without those characters",
      };
    }
    const cause = WRITE_CAUSES[data.cache.errorCode ?? ""] ?? "an unexpected error";
    return {
      severity: "error",
      title: "Cache directory couldn't be created",
      detail: `Couldn't create the cache directory: ${cause}.`,
      fix: "set DOC_DETECTIVE_CACHE_DIR to a writable path",
    };
  }
  if (!entry || entry.writable !== false) return null;
  return {
    severity: "error",
    title: "Cache directory is not writable",
    detail: `cacheDir (${entry.path}) is not writable, so doc-detective can't lazy-install browsers or runtime packages there.`,
    fix: "set DOC_DETECTIVE_CACHE_DIR to a writable path",
  };
};

// A proxy is configured and something the installer needs is missing — flag
// the proxy as a likely lazy-install blocker (we don't probe reachability;
// that's the opt-in --check-network work).
const proxyMaybeBlocking: Rule = (data) => {
  // Catch both the standard proxy env vars (HTTP(S)_PROXY / ALL_PROXY) and a
  // proxy configured purely through npm (`npm config set proxy=…`), which
  // surfaces in the network section as npm_config_proxy / npm_config_https_proxy.
  const hasProxy = (data.network?.variables || []).some(
    (v) =>
      /^(https?_proxy|all_proxy)$/i.test(v.name) ||
      /^npm_config_(https?_)?proxy$/i.test(v.name)
  );
  if (!hasProxy) return null;
  const missingNpm = (data.install?.rows || []).some(
    (r) => r.kind === "npm" && !r.installed
  );
  if (!missingNpm) return null;
  return {
    severity: "info",
    title: "Proxy configured with missing runtime packages",
    detail:
      "A proxy is set and some runtime npm packages are not installed. If lazy installs fail, the proxy/registry is the likely cause — verify it's reachable and that proxy-agent is installed for @puppeteer/browsers downloads.",
  };
};

// Driver resolves from npm but Appium doesn't list it → APPIUM_HOME mismatch.
// `registered === false` is the only firing case: `null` (manifest unread)
// means registration is unknown, not a finding — a missing manifest must not
// false-flag every resolvable driver.
const driverNotRegistered: Rule = (data) => {
  const stranded = (data.appium?.drivers || []).filter(
    (d) => d.npmResolvable && d.registered === false
  );
  if (stranded.length === 0) return null;
  return {
    severity: "warning",
    title: "Appium driver installed but not registered",
    detail: `${stranded
      .map((d) => d.name)
      .join(", ")} resolve from npm but Appium doesn't list them under the active APPIUM_HOME — usually a stale Appium manifest in the runtime cache.`,
    fix: "doc-detective install runtime appium --force",
  };
};

const RULES: Rule[] = [
  chromeUnavailable,
  staleInstall,
  cacheNotWritable,
  proxyMaybeBlocking,
  driverNotRegistered,
];

export function computeFindings(data: DebugData): Finding[] {
  const findings: Finding[] = [];
  for (const rule of RULES) {
    try {
      const finding = rule(data);
      if (finding) findings.push(finding);
    } catch {
      // A rule must never crash the dump; skip on error.
    }
  }
  return findings;
}
