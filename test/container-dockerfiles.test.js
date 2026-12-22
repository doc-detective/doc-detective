// Contracts in the image Dockerfiles under src/container/ that no build test
// covers: what the entrypoint resolves to, and what a failed toolchain download
// says. See issues #1287 and #1288.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const containerDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "container"
);
const read = (name) => fs.readFileSync(path.join(containerDir, name), "utf8");
const entrypoint = (text) => {
  const lines = text.split(/\r?\n/).filter((l) => /^ENTRYPOINT\s/.test(l));
  assert.equal(lines.length, 1, "expected exactly one ENTRYPOINT");
  return JSON.parse(lines[0].replace(/^ENTRYPOINT\s+/, ""));
};

// A PowerShell single-quoted literal escapes ' as ''.
const psQuote = (s) => s.replace(/'/g, "''");

describe("container Dockerfiles", function () {
  // `npx` prefers a `node_modules/.bin/doc-detective` under the cwd, and users
  // mount their repo at /app, so `npx` would run the repo's own copy instead of
  // the image's pinned version (#1287). The entrypoint must name the global
  // install directly.
  it("linux entrypoint runs the global doc-detective, not npx", function () {
    // tini is PID 1, so `docker stop` and Ctrl-C reach node, which as PID 1
    // would drop signals it has no handler for.
    assert.deepEqual(entrypoint(read("linux.Dockerfile")), [
      "/usr/bin/tini",
      "--",
      "/usr/local/bin/doc-detective",
    ]);
    assert.match(read("linux.Dockerfile"), /apt-get install[^\n]*\btini\b|^\s+tini\b/m);
  });

  it("windows entrypoint runs the global doc-detective shim, not npx", function () {
    assert.deepEqual(entrypoint(read("windows.Dockerfile")), [
      "C:\\Program Files\\nodejs\\doc-detective.cmd",
    ]);
  });

  // The Node MSI may ship a builtin npmrc that moves the global prefix to
  // %APPDATA%\npm, so the install pins the prefix the entrypoint names, and
  // the build fails if the shim isn't there.
  it("windows install pins the global prefix the entrypoint names, and checks the shim", function () {
    const text = read("windows.Dockerfile");
    const installs = text.match(/^\s*npm install -g [^\r\n;]*/gm) ?? [];
    assert.equal(installs.length, 2, "expected the local and registry installs");
    for (const line of installs) assert.match(line, /--prefix 'C:\\Program Files\\nodejs'/, line);
    assert.match(text, /Test-Path 'C:\\Program Files\\nodejs\\doc-detective\.cmd'/);
  });

  // A failed download leaves its job `Completed` and replays the error from
  // `Receive-Job`, so the tool-naming throw has to see the collected errors,
  // not just the job state (#1288). Runs the Dockerfile's own job loop.
  it("windows-base names the tool and URL when a download fails", function () {
    if (process.platform !== "win32") this.skip();
    this.timeout(60000);
    const text = read("windows-base.Dockerfile");
    const start = text.indexOf("$jobs | Wait-Job");
    const end = text.indexOf("Write-Host 'Installing Node.js...'");
    assert.ok(start > 0 && end > start, "download job loop not found");
    const loop = text
      .slice(start, end)
      .split(/\r?\n/)
      .filter((l) => !/^\s*#/.test(l))
      .map((l) => l.replace(/\\\s*$/, ""))
      .join("\n");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-winbase-"));
    try {
      const url = "http://127.0.0.1:9/node.msi";
      const script = path.join(dir, "loop.ps1");
      fs.writeFileSync(
        script,
        `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue';
$downloads = @( @{ Name = 'node'; Url = '${url}'; Path = '${psQuote(path.join(dir, "node.msi"))}' } );
$jobs = $downloads | ForEach-Object { $dl = $_; Start-Job -Name $dl.Name -ScriptBlock { param($url, $path) (New-Object System.Net.WebClient).DownloadFile($url, $path) } -ArgumentList $dl.Url, $dl.Path };
${loop}`
      );
      const r = spawnSync(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-File", script],
        { encoding: "utf8" }
      );
      const out = r.stdout + r.stderr;
      assert.notEqual(r.status, 0, out);
      assert.match(out, /Download job failed: node/, out);
      assert.ok(out.includes(url), out);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
