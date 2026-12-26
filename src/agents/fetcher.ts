import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import AdmZip from "adm-zip";

export interface FetchResult {
  /** Absolute path to the extracted tree. The caller is responsible for deleting it. */
  tempDir: string;
  /** Git ref that was fetched. */
  ref: string;
  /**
   * True if the caller owns the tempDir and should delete it after use. False
   * when a test (or other caller) points at a pre-existing directory they'll
   * clean up themselves. Defaults to true when the real fetcher ran.
   */
  owned: boolean;
}

export interface FetchDeps {
  /** HTTP GET. Injected so tests can return in-memory zip buffers. */
  get?: (url: string, config: { responseType: "arraybuffer"; timeout?: number; maxContentLength?: number }) => Promise<{ data: Buffer | ArrayBuffer }>;
  /** Filesystem access (mostly for tests that want to isolate temp dirs). */
  mkdtempSync?: (prefix: string) => string;
}

const REPO_SLUG = "doc-detective/agent-tools";
const MAX_ZIP_BYTES = 50 * 1024 * 1024;

/**
 * agent-tools ref that matches this CLI's major (ADR 01164): the floating `v2`
 * tag, which agent-tools' release moves to each 2.x release. The next CLI
 * major changes only this constant.
 */
export const AGENT_TOOLS_REF = "v2";

/** Raw file URL in agent-tools at the pinned ref, AGENT_TOOLS_REF. */
export function agentToolsRawUrl(file: string): string {
  return `https://raw.githubusercontent.com/${REPO_SLUG}/${AGENT_TOOLS_REF}/${file}`;
}

/**
 * Build the codeload archive URL for a given ref. GitHub's codeload endpoint
 * accepts `<ref>` directly (branches, tags, and full commit SHAs all resolve),
 * so we don't hard-code `refs/heads/…` and we support tags like `v1.3.0`.
 */
function codeloadUrl(ref: string): string {
  return `https://codeload.github.com/${REPO_SLUG}/zip/${ref}`;
}

/**
 * Download and extract the agent-tools repo at the given ref, stripping the
 * top-level `agent-tools-<ref>/` wrapper dir that GitHub adds to codeload zips.
 */
export async function fetchAgentToolsZip(
  ref: string = AGENT_TOOLS_REF,
  deps: FetchDeps = {}
): Promise<FetchResult> {
  // c8 ignore justification (next line): real network GET to GitHub codeload;
  // no injectable seam at this exact spot (this closure IS the seam every
  // test injects a fake `get` for). Exercising it would require a live
  // network peer, which would make the suite flaky/non-hermetic per ADR 01017.
  /* c8 ignore next */
  const get = deps.get ?? (async (url, config) => (await import("axios")).default.get(url, config));
  const mkdtempSync =
    deps.mkdtempSync ?? ((prefix: string) => fs.mkdtempSync(prefix));

  let tempDir: string;
  try {
    tempDir = mkdtempSync(path.join(os.tmpdir(), "doc-detective-agent-tools-"));
  } catch (err) {
    throw new Error(
      `Couldn't create a temporary folder for the agent tools in \`${os.tmpdir()}\`: ${describeCause(err)}.`
    );
  }
  // Each phase throws its own message, so a local disk problem isn't
  // reported as a GitHub download failure.
  let phase: "download" | "read" | "write" = "download";
  try {
    const response = await get(codeloadUrl(ref), {
      responseType: "arraybuffer",
      timeout: 30000,
      maxContentLength: MAX_ZIP_BYTES,
    });
    const buf = Buffer.isBuffer(response.data)
      ? response.data
      : Buffer.from(response.data);

    phase = "read";
    const invalidZip = `Couldn't read the \`agent-tools@${ref}\` archive: it isn't a valid zip file.`;
    let entries: AdmZip.IZipEntry[];
    try {
      entries = new AdmZip(buf).getEntries();
    } catch {
      throw new Error(invalidZip);
    }
    // Detect the GitHub wrapper directory (e.g. "agent-tools-main/"). It's the
    // common prefix of every entry in a codeload zip.
    const prefix = commonTopLevelPrefix(entries.map((e) => e.entryName));

    const resolvedBase = path.resolve(tempDir);
    for (const entry of entries) {
      // c8 ignore justification for the `: entry.entryName` else-branch below:
      // `prefix` is computed by commonTopLevelPrefix() FROM this exact
      // `entries` array two lines above, which only returns a non-"" prefix
      // when it has verified every entry name starts with that candidate
      // (see its own `for (const n of names) if (!n.startsWith(candidate))`
      // guard). So for every entry in this loop, `entry.entryName.startsWith(
      // prefix)` is true by construction — the false branch is structurally
      // unreachable from this call site, not just untested.
      const rel = entry.entryName.startsWith(prefix)
        ? entry.entryName.slice(prefix.length)
        : /* c8 ignore next */ entry.entryName;
      if (!rel) continue; // skip the wrapper dir itself

      // Belt-and-suspenders zip-slip guards. The first checks the *entry name*
      // before any path computation, satisfying CodeQL's taint tracker that
      // `rel` is sanitized before it reaches `path.resolve`. The second
      // verifies (via `path.relative`) that the fully-resolved destination
      // stays inside the extraction root — this catches anything the first
      // guard misses (e.g., symlink-like canonicalization edge cases).
      if (
        path.isAbsolute(rel) ||
        rel.split(/[\\/]/).some((seg) => seg === "..") ||
        /^[a-zA-Z]:[\\/]/.test(rel)
      ) {
        throw new Error(
          `Couldn't read the \`agent-tools@${ref}\` archive: entry \`${entry.entryName}\` points outside the extraction folder.`
        );
      }
      const resolvedDest = path.resolve(resolvedBase, rel);
      const relativeFromBase = path.relative(resolvedBase, resolvedDest);
      /* c8 ignore start - second (belt-and-suspenders) zip-slip guard: by this
       * point `rel` has already passed the first guard above (not absolute,
       * no literal ".." path segment, no drive-letter prefix), so
       * path.resolve(resolvedBase, rel) is structurally confined to
       * resolvedBase on every platform this runs on — there is no crafted
       * `rel` string that clears the first guard yet still resolves outside
       * the root. Kept as defense-in-depth against a future symlink-like
       * canonicalization edge case (see the comment above), not something
       * reachable via a plain zip entry name today. */
      if (
        relativeFromBase.startsWith("..") ||
        path.isAbsolute(relativeFromBase)
      ) {
        throw new Error(
          `Couldn't read the \`agent-tools@${ref}\` archive: entry \`${entry.entryName}\` points outside the extraction folder.`
        );
      }
      /* c8 ignore stop */

      let data: Buffer | null = null;
      if (!entry.isDirectory) {
        try {
          data = entry.getData();
        } catch {
          throw new Error(invalidZip);
        }
      }
      phase = "write";
      if (data === null) {
        fs.mkdirSync(resolvedDest, { recursive: true });
      } else {
        fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
        fs.writeFileSync(resolvedDest, data);
        // Preserve the unix permission bits the zip carries. GitHub codeload
        // zips store file modes in the high 16 bits of the external-attributes
        // field (adm-zip exposes this as `entry.attr`). Without this, shell
        // scripts committed as 0755 in the source repo land on disk with
        // default permissions and refuse to execute at runtime.
        const unixMode = (entry.attr >>> 16) & 0o777;
        if (unixMode !== 0) {
          try { fs.chmodSync(resolvedDest, unixMode); } catch {}
        }
      }
      phase = "read";
    }
    return { tempDir, ref, owned: true };
  } catch (err) {
    // Best-effort cleanup; propagate the original error.
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    if (phase === "download") {
      throw new Error(
        `Couldn't download \`agent-tools@${ref}\` from GitHub: ${describeCause(err)}.` +
          ((err as any)?.response?.status >= 400 || /maxContentLength/.test(String((err as any)?.message)) ? "" : " Check your network connection.")
      );
    }
    if (phase === "write") {
      throw new Error(`Couldn't write the agent tools to \`${tempDir}\`: ${describeCause(err)}.`);
    }
    throw err;
  }
}

const CAUSES: Record<string, string> = {
  ENOSPC: "the disk is full",
  EACCES: "permission was denied",
  EPERM: "permission was denied",
  ENOTDIR: "part of the path isn't a folder",
  EEXIST: "a file is in the way",
  EROFS: "the file system is read-only",
  ENOTFOUND: "the host couldn't be found",
  EAI_AGAIN: "the host couldn't be found",
  ECONNREFUSED: "the connection was refused",
  ECONNRESET: "the connection was reset",
  ETIMEDOUT: "the request timed out",
  ECONNABORTED: "the request timed out",
};

/** An error's cause in words, for messages that mustn't echo a raw error. */
function describeCause(err: any): string {
  const status = err?.response?.status;
  // Only a failure status is the cause: a 200 whose body broke off isn't.
  if (status >= 400) return `GitHub answered with HTTP ${status}`;
  // axios rejects a body over maxContentLength this way, with no response.
  if (/maxContentLength/.test(String(err?.message))) return `the archive is larger than ${MAX_ZIP_BYTES / 1024 / 1024} MB`;
  if (err?.code === "ERR_BAD_RESPONSE" || (status >= 200 && status < 300)) return "the download was cut off";
  const code = err?.code;
  if (code && CAUSES[code]) return CAUSES[code];
  return code ? `error \`${code}\`` : "an unexpected error";
}

/**
 * Return the common top-level directory prefix across all entry names. Returns
 * "" if the entries have no shared root (treat as already-stripped).
 */
function commonTopLevelPrefix(names: string[]): string {
  if (names.length === 0) return "";
  const first = names[0];
  const slash = first.indexOf("/");
  if (slash === -1) return "";
  const candidate = first.slice(0, slash + 1);
  for (const n of names) {
    if (!n.startsWith(candidate)) return "";
  }
  return candidate;
}
