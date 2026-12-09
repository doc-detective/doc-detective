import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import kill from "tree-kill";

export { shellKind, surfaceName, liveShellLine, runInLiveShell, resolveLiveShell };

// The process name a step's `surface` gives: a bare name or `{ process }`.
function surfaceName(surface: any): string {
  return String(typeof surface === "object" && surface !== null ? surface.process : surface).trim();
}
export type { ShellKind, LiveShellResult };

// Running a step's command in a live shell surface (ADR 01265). The command
// goes in a file the shell runs in its own scope; random markers on the
// shell's stdout and stderr delimit the command's output and carry its exit
// code.

type ShellKind = "sh" | "powershell";

const SH_SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);
const POWERSHELL_SHELLS = new Set(["powershell", "pwsh"]);

// The shell family a surface's command starts, from the base name of its
// first word, or null when it isn't a shell Doc Detective can drive.
function shellKind(command: string): ShellKind | null {
  const base = firstWord(command).toLowerCase().replace(/\.exe$/, "");
  if (SH_SHELLS.has(base)) return "sh";
  if (POWERSHELL_SHELLS.has(base)) return "powershell";
  return null;
}

function firstWord(command: string): string {
  const first = String(command ?? "").trim().match(/^"([^"]*)"|^'([^']*)'|^(\S+)/);
  const word = first ? first[1] ?? first[2] ?? first[3] : "";
  return word.split(/[\\/]/).pop()!;
}

const shQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
const psQuote = (value: string) => `'${value.replace(/'/g, "''")}'`;

// The one line written to the shell's stdin. Each marker is printed as two
// pieces, so a shell that echoes its input can't print a whole one.
function liveShellLine({
  kind,
  nonce,
  file,
  args = [],
  workingDirectory,
}: {
  kind: ShellKind;
  nonce: string;
  file: string;
  args?: string[];
  workingDirectory?: string;
}): string {
  // Forward slashes work for both shells on Windows, and Git Bash needs them.
  const script = file.replace(/\\/g, "/");
  if (kind === "sh") {
    const cd = workingDirectory ? `command cd -- ${shQuote(workingDirectory.replace(/\\/g, "/"))} && ` : "";
    const run = [`command .`, shQuote(script), ...args.map(shQuote)].join(" ");
    return [
      `command printf '%s%s\\n' '__DD_S_' ${shQuote(nonce + "__")}`,
      `command printf '%s%s\\n' '__DD_S_' ${shQuote(nonce + "__")} >&2`,
      `{ ${cd}${run}; } </dev/null`,
      `command printf '\\n%s%s_%s__\\n' '__DD_E_' ${shQuote(nonce)} "$?"`,
      `command printf '\\n%s%s__\\n' '__DD_E_' ${shQuote(nonce)} >&2`,
    ].join("; ");
  }
  // PowerShell. The exit code is the last native program's, else 1 when the
  // command raised an error, else 0. A terminating error is caught, so the
  // end markers always print.
  const cd = workingDirectory ? `Set-Location -LiteralPath ${psQuote(workingDirectory)} -ErrorAction Stop; ` : "";
  const run = [
    `. ([ScriptBlock]::Create([IO.File]::ReadAllText(${psQuote(script)})))`,
    ...args.map(psQuote),
  ].join(" ");
  return [
    `[Console]::Out.WriteLine('__DD_S_' + ${psQuote(nonce + "__")})`,
    `[Console]::Error.WriteLine('__DD_S_' + ${psQuote(nonce + "__")})`,
    `$__ddErrors = $Error.Count; $__ddFailed = $false; $global:LASTEXITCODE = $null`,
    `try { ${cd}${run} } catch { $__ddFailed = $true; [Console]::Error.WriteLine(($_ | Out-String).TrimEnd()) }`,
    `$__ddCode = if ($null -ne $global:LASTEXITCODE) { $global:LASTEXITCODE } elseif ($__ddFailed -or $Error.Count -gt $__ddErrors) { 1 } else { 0 }`,
    `[Console]::Out.Write([Environment]::NewLine + '__DD_E_' + ${psQuote(nonce)} + '_' + $__ddCode + '__' + [Environment]::NewLine)`,
    `[Console]::Error.Write([Environment]::NewLine + '__DD_E_' + ${psQuote(nonce)} + '__' + [Environment]::NewLine)`,
  ].join("; ");
}

// The text between a stream's start marker line and the newline before its
// end marker. Without an end marker (the shell ended), everything after the
// start marker. Without a start marker, everything.
function between(text: string, nonce: string, withCode: boolean) {
  const start = new RegExp(`__DD_S_${nonce}__\\r?\\n`).exec(text);
  const from = start ? start.index + start[0].length : 0;
  const endPattern = withCode
    ? new RegExp(`\\r?\\n__DD_E_${nonce}_(-?\\d+)__`)
    : new RegExp(`\\r?\\n__DD_E_${nonce}__`);
  const rest = text.slice(from);
  const end = endPattern.exec(rest);
  if (!end) return { text: rest, done: false, code: undefined as number | undefined };
  return { text: rest.slice(0, end.index), done: true, code: withCode ? Number(end[1]) : undefined };
}

interface LiveShellResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  // The command ended the shell.
  ended: boolean;
  timedOut: boolean;
}

// Run a script in a live shell. `entry` is the process registry entry, and
// `bg` its BackgroundProcess handle.
async function runInLiveShell({
  entry,
  kind,
  script,
  args,
  workingDirectory,
  timeoutMs,
  extension,
}: {
  entry: any;
  kind: ShellKind;
  script: string;
  args?: string[];
  workingDirectory?: string;
  timeoutMs: number;
  extension?: string;
}): Promise<LiveShellResult> {
  const bg = entry.bg;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "doc-detective-shell-"));
  const file = path.join(dir, `command${extension ?? (kind === "sh" ? ".sh" : ".ps1")}`);
  fs.writeFileSync(file, script);
  const nonce = crypto.randomBytes(8).toString("hex");
  let stdout = "";
  let stderr = "";
  let notify = () => {};
  const unsubscribe = bg.onChunk((chunk: string, stream: "stdout" | "stderr") => {
    if (stream === "stderr") stderr += chunk;
    else stdout += chunk;
    notify();
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    const finished = new Promise<"done">((resolve) => {
      notify = () => {
        if (between(stdout, nonce, true).done && between(stderr, nonce, false).done) resolve("done");
      };
    });
    const exited = bg.exited.then((code: number | null) => ({ code }));
    const timedOut = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), timeoutMs);
    });
    bg.write(liveShellLine({ kind, nonce, file, args, workingDirectory }) + "\n");
    const outcome = await Promise.race([finished, exited, timedOut]);
    const out = between(stdout, nonce, true);
    const err = between(stderr, nonce, false);
    if (outcome === "timeout") {
      await stopShell(entry);
      return { stdout: out.text, stderr: err.text, exitCode: null, ended: false, timedOut: true };
    }
    if (outcome === "done") {
      return { stdout: out.text, stderr: err.text, exitCode: out.code ?? null, ended: false, timedOut: false };
    }
    // The shell exited before printing its end markers. Let the last chunks
    // of its pipes arrive first: 50 ms covers a local pipe's final reads.
    await new Promise((resolve) => setTimeout(resolve, 50));
    return {
      stdout: between(stdout, nonce, true).text,
      stderr: between(stderr, nonce, false).text,
      exitCode: outcome.code,
      ended: true,
      timedOut: false,
    };
  } finally {
    clearTimeout(timer);
    unsubscribe();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function stopShell(entry: any) {
  const bg = entry.bg;
  if (bg?.kill) await bg.kill();
  else if (bg?.pid) await new Promise<void>((resolve) => kill(bg.pid, "SIGTERM", () => resolve()));
}

// The live shell a step's `surface` names, or the message for why it can't
// run commands. A bare name that's a browser engine keyword is a browser.
function resolveLiveShell({
  surface,
  processRegistry,
  isOtherSurface,
}: {
  surface: any;
  processRegistry?: Map<string, any>;
  isOtherSurface?: (name: string) => boolean;
}): { ok: true; name: string; entry: any; kind: ShellKind } | { ok: false; message: string } {
  const byObject = typeof surface === "object" && surface !== null;
  const name = surfaceName(surface);
  const entry = processRegistry?.get(name);
  if (!entry) {
    if (!byObject && (/^(chrome|firefox|safari|webkit)$/i.test(name) || isOtherSurface?.(name))) {
      return { ok: false, message: `Couldn't run the command in \`${name}\`, because it isn't a process surface.` };
    }
    return {
      ok: false,
      message: `Couldn't find a running process named \`${name}\`. Start it with \`startSurface\` or a \`background\` step first.`,
    };
  }
  if (entry.bg?.isPty) {
    return {
      ok: false,
      message: `Couldn't run the command in \`${name}\`, because it runs in a terminal (\`tty\`). Start it without \`tty\`.`,
    };
  }
  const kind = shellKind(entry.command);
  if (!kind) {
    return {
      ok: false,
      message: `Couldn't run the command in \`${name}\`, because \`${firstWord(entry.command)}\` isn't a shell Doc Detective can drive. Start \`bash\`, \`sh\`, \`zsh\`, \`dash\`, \`ksh\`, \`powershell\`, or \`pwsh\`.`,
    };
  }
  return { ok: true, name, entry, kind };
}
