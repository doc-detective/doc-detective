import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import kill from "tree-kill";

export { shellKind, surfaceName, liveShellLine, cmdWrapper, runInLiveShell, resolveLiveShell };

// The process name a step's `surface` gives: a bare name or `{ process }`.
function surfaceName(surface: any): string {
  return String(typeof surface === "object" && surface !== null ? surface.process : surface).trim();
}
export type { ShellKind, LiveShellResult };

// Running a step's command in a live shell surface (ADR 01265). The command
// goes in a file the shell runs in its own scope; random markers on the
// shell's stdout and stderr delimit the command's output and carry its exit
// code.

// `ipython` and `python` (an interactive `python -i`) run only python code (ADR 01313).
type ShellKind = "sh" | "powershell" | "cmd" | "ipython" | "python";

const SH_SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);
const POWERSHELL_SHELLS = new Set(["powershell", "pwsh"]);

// The shell family a surface's command starts, from the base name of its
// first word, or null when it isn't a shell Doc Detective can drive.
function shellKind(command: string): ShellKind | null {
  const base = firstWord(command).toLowerCase().replace(/\.exe$/, "");
  if (SH_SHELLS.has(base)) return "sh";
  if (POWERSHELL_SHELLS.has(base)) return "powershell";
  if (base === "cmd") return "cmd";
  if (base === "ipython" || base === "ipython3") return "ipython";
  if (/^(python3?|py)$/.test(base)) {
    if (/\s-m\s+IPython(\s|$)/.test(String(command))) return "ipython";
    if (/\s-[a-zA-Z]*i/.test(String(command))) return "python";
  }
  return null;
}

function firstWord(command: string): string {
  const first = String(command ?? "").trim().match(/^"([^"]*)"|^'([^']*)'|^(\S+)/);
  const word = first ? first[1] ?? first[2] ?? first[3] : "";
  return word.split(/[\\/]/).pop()!;
}

// Variables are set in the shell itself, so the command's own changes stay,
// then each is put back after it, unless the command changed it. PATH entries
// go before the shell's own.
function splitEnv(env: Record<string, string> | undefined, pathSeparator: string) {
  const vars = Object.entries(env ?? {}).filter(
    ([key]) => key.toUpperCase() !== "PATH" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)
  );
  const pathValue = Object.entries(env ?? {}).find(([key]) => key.toUpperCase() === "PATH")?.[1];
  const pathEntries = pathValue ? pathValue.split(pathSeparator).filter(Boolean) : [];
  return { vars, pathEntries };
}

const shQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
const psQuote = (value: string) => `'${value.replace(/'/g, "''")}'`;
// A JSON string is a valid Python string literal, but Python decodes its stdin
// with the locale's encoding, and U+2028 or U+2029 can end a line. So only
// ASCII is sent, one escape per code point: Python doesn't join surrogates.
const pyQuote = (value: string) =>
  JSON.stringify(value).replace(/[^\x20-\x7e]/gu, (char) => `\\U${char.codePointAt(0)!.toString(16).padStart(8, "0")}`);

// The one line written to the shell's stdin. Each marker is printed as two
// pieces, so a shell that echoes its input can't print a whole one.
function liveShellLine({
  kind,
  nonce,
  file,
  args = [],
  workingDirectory,
  env,
  platform = process.platform,
}: {
  kind: Exclude<ShellKind, "cmd">;
  nonce: string;
  file: string;
  // Joined as written, as a one-shot command's are, so the shell expands them.
  args?: string[];
  workingDirectory?: string;
  // Variables for this command, such as a `requires` toolchain's. PATH
  // entries go before the shell's own.
  env?: Record<string, string>;
  platform?: string;
}): string {
  // Forward slashes work for both shells on Windows, and Git Bash needs them.
  const script = file.replace(/\\/g, "/");
  if (kind === "ipython" || kind === "python") return pythonLine(kind, nonce, script, workingDirectory);
  const pathSeparator = platform === "win32" ? ";" : ":";
  const { vars, pathEntries } = splitEnv(env, pathSeparator);
  if (kind === "sh") {
    const cd = workingDirectory ? `command cd -- ${shQuote(workingDirectory.replace(/\\/g, "/"))} && ` : "";
    let run = [`command .`, shQuote(script), ...args].join(" ");
    if (vars.length || pathEntries.length) {
      const posix = (entry: string) =>
        platform === "win32" ? entry.replace(/^([A-Za-z]):/, (_m, d) => `/${d.toLowerCase()}`).replace(/\\/g, "/") : entry;
      const set = vars
        .map(([key, value]) => `__dd_had_${key}=\${${key}+1}; __dd_old_${key}=\${${key}-}; export ${key}=${shQuote(value)}; `)
        .join("");
      const setPath = pathEntries.length
        ? `__dd_old_PATH=$PATH; export PATH=${shQuote(pathEntries.map(posix).join(":"))}:"$PATH"; __dd_new_PATH=$PATH; `
        : "";
      const restore = vars
        .map(
          ([key, value]) =>
            `if [ "\${${key}-}" = ${shQuote(value)} ]; then if [ -n "$__dd_had_${key}" ]; then ${key}=$__dd_old_${key}; else unset ${key}; fi; fi; unset __dd_had_${key} __dd_old_${key}; `
        )
        .join("");
      const restorePath = pathEntries.length
        ? `if [ "$PATH" = "$__dd_new_PATH" ]; then PATH=$__dd_old_PATH; fi; unset __dd_old_PATH __dd_new_PATH; `
        : "";
      run = `${set}${setPath}${run}; __dd_rc=$?; ${restore}${restorePath}(exit $__dd_rc)`;
    }
    return [
      `command printf '%s%s\\n' '__DD_S_' ${shQuote(nonce + "__")}`,
      `command printf '%s%s\\n' '__DD_S_' ${shQuote(nonce + "__")} >&2`,
      cd ? `{ ${cd}{ ${run}; }; } </dev/null` : `{ ${run}; } </dev/null`,
      `command printf '\\n%s%s_%s__\\n' '__DD_E_' ${shQuote(nonce)} "$?"`,
      `command printf '\\n%s%s__\\n' '__DD_E_' ${shQuote(nonce)} >&2`,
    ].join("; ");
  }
  // PowerShell. The exit code is the last native program's, else 1 when the
  // command raised an error, else 0. A terminating error is caught, so the
  // end markers always print.
  const cd = workingDirectory ? `Set-Location -LiteralPath ${psQuote(workingDirectory)} -ErrorAction Stop; ` : "";
  let run = [`. ([ScriptBlock]::Create([IO.File]::ReadAllText(${psQuote(script)})))`, ...args].join(" ");
  let restore = "";
  if (vars.length || pathEntries.length) {
    // Set for this command, then put back unless the command changed it.
    const sets: [string, string][] = [...vars];
    if (pathEntries.length) sets.push(["PATH", pathEntries.join(pathSeparator) + pathSeparator]);
    const names = sets.map(([key]) => psQuote(key)).join(", ");
    const assign = sets
      .map(([key, value]) =>
        key === "PATH"
          ? `$env:PATH = ${psQuote(value)} + $env:PATH; `
          : `[Environment]::SetEnvironmentVariable(${psQuote(key)}, ${psQuote(value)}); `
      )
      .join("");
    run = `$__ddEnv = @{}; $__ddSet = @{}; foreach ($__ddName in @(${names})) { $__ddEnv[$__ddName] = [Environment]::GetEnvironmentVariable($__ddName) }; ${assign}foreach ($__ddName in @(${names})) { $__ddSet[$__ddName] = [Environment]::GetEnvironmentVariable($__ddName) }; ${run}`;
    restore = ` finally { foreach ($__ddName in $__ddEnv.Keys) { if ([Environment]::GetEnvironmentVariable($__ddName) -ceq $__ddSet[$__ddName]) { [Environment]::SetEnvironmentVariable($__ddName, $__ddEnv[$__ddName]) } } }`;
  }
  return [
    `[Console]::Out.WriteLine('__DD_S_' + ${psQuote(nonce + "__")})`,
    `[Console]::Error.WriteLine('__DD_S_' + ${psQuote(nonce + "__")})`,
    // The newest error record, not the count: $Error stops growing when full.
    `$__ddLast = if ($Error.Count) { $Error[0] } else { $null }; $__ddFailed = $false; $global:LASTEXITCODE = $null`,
    `try { ${cd}${run} } catch { $__ddFailed = $true; [Console]::Error.WriteLine(($_ | Out-String).TrimEnd()) }${restore}`,
    `$__ddCode = if ($null -ne $global:LASTEXITCODE) { $global:LASTEXITCODE } elseif ($__ddFailed -or ($Error.Count -and -not [object]::ReferenceEquals($Error[0], $__ddLast))) { 1 } else { 0 }`,
    `[Console]::Out.Write([Environment]::NewLine + '__DD_E_' + ${psQuote(nonce)} + '_' + $__ddCode + '__' + [Environment]::NewLine)`,
    `[Console]::Error.Write([Environment]::NewLine + '__DD_E_' + ${psQuote(nonce)} + '__' + [Environment]::NewLine)`,
  ].join("; ");
}

// For IPython and plain Python, one `exec` of a driver that runs the file as a
// notebook cell (ADR 01313). The exit code is 0 when the cell succeeded and 1
// when it raised. In IPython the `Out[n]:` prompt is off while it runs, so a
// result prints as a notebook saves it. Plain Python does what a kernel does:
// it runs the cell in the session's globals, then prints the `repr()` of a
// last expression that isn't None, and a traceback on stderr when it raises.
// ponytail: `env` (a test's `requires`) isn't set inside Python. Upgrade: set and restore os.environ here.
function pythonLine(kind: "ipython" | "python", nonce: string, script: string, workingDirectory?: string): string {
  const q = pyQuote;
  const run =
    kind === "ipython"
      ? [
          "    __dd_hook.write_output_prompt = lambda: None",
          `    __dd_ok = get_ipython().run_cell(open(${q(script)}, encoding="utf-8").read(), store_history=False).success`,
          "except BaseException as __dd_error:",
          "    print(__dd_error, file=__dd_sys.stderr)",
          "finally:",
          '    __dd_hook.__dict__.pop("write_output_prompt", None)',
        ]
      : [
          `    __dd_tree = __dd_ast.parse(open(${q(script)}, encoding="utf-8").read(), ${q(script)})`,
          "    __dd_last = __dd_tree.body.pop() if __dd_tree.body and isinstance(__dd_tree.body[-1], __dd_ast.Expr) else None",
          `    exec(compile(__dd_tree, ${q(script)}, "exec"), globals())`,
          "    if __dd_last is not None:",
          `        __dd_value = eval(compile(__dd_ast.Expression(__dd_last.value), ${q(script)}, "eval"), globals())`,
          "        if __dd_value is not None: print(repr(__dd_value))",
          "    __dd_ok = True",
          "except BaseException:",
          "    __dd_tb.print_exc()",
          "finally:",
        ];
  const driver = [
    "import sys as __dd_sys, os as __dd_os, ast as __dd_ast, traceback as __dd_tb",
    `print("__DD_S_" + ${q(nonce + "__")}, flush=True)`,
    `print("__DD_S_" + ${q(nonce + "__")}, file=__dd_sys.stderr, flush=True)`,
    "__dd_ok = False",
    ...(kind === "ipython" ? ["__dd_hook = get_ipython().displayhook"] : []),
    "try:",
    ...(workingDirectory ? [`    __dd_os.chdir(${q(workingDirectory)})`] : []),
    ...run,
    "    __dd_sys.stdout.flush(); __dd_sys.stderr.flush()",
    `    print("\\n__DD_E_" + ${q(nonce + "_")} + ("0" if __dd_ok else "1") + "__", flush=True)`,
    `    print("\\n__DD_E_" + ${q(nonce + "__")}, file=__dd_sys.stderr, flush=True)`,
  ].join("\n");
  return `exec(${q(driver)})`;
}

// For cmd, the two batch files that wrap the command (ADR 01268). The shell
// runs each with `call`, so `cd` and `set` stay, and their `echo off` ends
// with them. `run` runs the command and prints the end markers. A syntax error
// in the command aborts every batch file it's called from, so then `end`,
// called from the next line, prints them, with code 255.
// `%` in a literal is doubled, as a batch file needs.
function cmdWrapper({
  nonce,
  file,
  args = [],
  workingDirectory,
  env,
}: {
  nonce: string;
  file: string;
  args?: string[];
  workingDirectory?: string;
  env?: Record<string, string>;
}): { run: string; end: string } {
  const { vars, pathEntries } = splitEnv(env, ";");
  const lit = (value: string) => value.replace(/%/g, "%%");
  const lines = ["@echo off", `echo __DD_S_${nonce}__`, `>&2 echo __DD_S_${nonce}__`];
  const set = vars.map(([key, value]) => [key, lit(value)]);
  if (pathEntries.length) set.push(["PATH", `${lit(pathEntries.join(";"))};%PATH%`]);
  const restore: string[] = [];
  // Each variable is put back after the command, unless the command changed
  // it. Values are compared with delayed expansion, so a `"` in one can't
  // break the line, and two long PATHs can't pass cmd's 8,191-character limit.
  for (const [key, value] of set) {
    lines.push(`set "__dd_old_${key}=%${key}%"`, `set "${key}=${value}"`, `set "__dd_new_${key}=%${key}%"`);
  }
  if (set.length) {
    restore.push(
      "setlocal EnableDelayedExpansion",
      ...set.map(([key]) => `if "!${key}!"=="!__dd_new_${key}!" (set "__dd_same_${key}=1") else set "__dd_same_${key}="`),
      `endlocal${set.map(([key]) => ` & set "__dd_same_${key}=%__dd_same_${key}%"`).join("")}`,
      ...set.flatMap(([key]) => [
        `if defined __dd_same_${key} set "${key}=%__dd_old_${key}%"`,
        `set "__dd_old_${key}=" & set "__dd_new_${key}=" & set "__dd_same_${key}="`,
      ])
    );
  }
  if (workingDirectory) lines.push(`cd /d "${lit(workingDirectory)}" || goto :__dd_end`);
  // Put back the variables and print the end markers. `__dd_rc` stays set:
  // the line after the call clears it, or, when it's unset, calls `end`.
  const finish = [
    ...restore,
    "echo(",
    `echo __DD_E_${nonce}_%__dd_rc%__`,
    ">&2 echo(",
    `>&2 echo __DD_E_${nonce}__`,
    "",
  ];
  const run = [
    "@echo off",
    `set "__dd_rc="`,
    ...lines.slice(1),
    // A variable named ERRORLEVEL would hide the real one from %ERRORLEVEL%.
    `set "ERRORLEVEL="`,
    // ERRORLEVEL starts at 0, then the command sets it.
    "(call )",
    [`call "${lit(file)}"`, ...args].join(" "),
    ":__dd_end",
    // The command may have turned echo on. `echo` leaves ERRORLEVEL as it is.
    "@echo off",
    // Saved first: `set` in a .cmd file resets ERRORLEVEL.
    `set "__dd_rc=%ERRORLEVEL%"`,
    ...finish,
  ].join("\r\n");
  // cmd aborted the batch files, as `cmd /c` exits 255 then.
  const end = ["@echo off", `set "__dd_rc=255"`, ...finish.slice(0, -1), `set "__dd_rc="`, ""].join("\r\n");
  return { run, end };
}

// The line after the call: it clears `__dd_rc` after a command that finished,
// and calls `end` after one cmd aborted. Only an aborted command opens `end`,
// so the temporary folder can go once the run's end markers print.
const cmdAfterLine = (end: string) => `@if not defined __dd_rc (call "${end}") else set "__dd_rc="`;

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
  // The shell had ended before the command could run.
  notRunning: boolean;
  // Why the command didn't run, when it didn't for another reason.
  message?: string;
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
  env,
}: {
  entry: any;
  kind: ShellKind;
  script: string;
  args?: string[];
  workingDirectory?: string;
  timeoutMs: number;
  extension?: string;
  env?: Record<string, string>;
}): Promise<LiveShellResult> {
  const bg = entry.bg;
  const none = (): LiveShellResult => ({ stdout: "", stderr: "", exitCode: null, ended: true, timedOut: false, notRunning: true });
  // A shell that already exited (say, after a `type` step sent `exit`).
  // A settled `exited` wins the race, because its handler queues first.
  const pending = Symbol();
  if ((await Promise.race([bg.exited, Promise.resolve(pending)])) !== pending) return none();
  // cmd expands `%NAME%` in the lines that call the batch files, and command
  // text has no escape for `%`.
  if (kind === "cmd" && os.tmpdir().includes("%")) {
    return {
      ...none(),
      ended: false,
      notRunning: false,
      message: `the temporary folder's path \`${os.tmpdir()}\` holds \`%\`. Set \`TEMP\` to a folder without \`%\`.`,
    };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "doc-detective-shell-"));
  const file = path.join(dir, `command${extension ?? { sh: ".sh", powershell: ".ps1", cmd: ".cmd", ipython: ".py", python: ".py" }[kind]}`);
  try {
    // cmd reads labels and `goto` reliably only with CRLF.
    fs.writeFileSync(file, kind === "cmd" ? script.replace(/\r?\n/g, "\r\n") : script);
  } catch (error) {
    // The try below owns cleanup from here on, but not yet.
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  const nonce = crypto.randomBytes(8).toString("hex");
  // Chunks are kept apart and joined once. Each new chunk is searched with
  // the tail before it, which holds a marker split across chunks.
  const streams = {
    stdout: { chunks: [] as string[], tail: "", done: false, end: new RegExp(`\\n__DD_E_${nonce}_-?\\d+__`) },
    stderr: { chunks: [] as string[], tail: "", done: false, end: new RegExp(`\\n__DD_E_${nonce}__`) },
  };
  const text = (stream: "stdout" | "stderr") => streams[stream].chunks.join("");
  let notify = () => {};
  const unsubscribe = bg.onChunk((chunk: string, stream: "stdout" | "stderr") => {
    const state = streams[stream === "stderr" ? "stderr" : "stdout"];
    state.chunks.push(chunk);
    if (!state.done) {
      const window = state.tail + chunk;
      state.done = state.end.test(window);
      state.tail = window.slice(-64);
    }
    notify();
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    const finished = new Promise<"done">((resolve) => {
      notify = () => {
        if (streams.stdout.done && streams.stderr.done) resolve("done");
      };
    });
    const exited = bg.exited.then((code: number | null) => ({ code }));
    const timedOut = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), timeoutMs);
    });
    let line: string;
    let afterLine = "";
    if (kind === "cmd") {
      // cmd gets the wrappers as files, and the lines that call them hold no
      // nonce, so the shell's echo of them can't fake a marker.
      const { run, end } = cmdWrapper({ nonce, file, args, workingDirectory, env });
      fs.writeFileSync(path.join(dir, "run.cmd"), run);
      fs.writeFileSync(path.join(dir, "end.cmd"), end);
      afterLine = cmdAfterLine(path.join(dir, "end.cmd"));
      line = `@call "${path.join(dir, "run.cmd")}" <nul\n${afterLine}`;
    } else {
      line = liveShellLine({ kind, nonce, file, args, workingDirectory, env });
    }
    // A shell that exits now can make the write throw, not return false.
    let wrote: boolean;
    try {
      wrote = bg.write(line + "\n");
    } catch {
      wrote = false;
    }
    // The shell can be alive with a closed stdin. The caller deregisters it,
    // so stop it rather than leave it running.
    if (wrote === false) {
      await stopShell(entry);
      return none();
    }
    // The write can also fail after it was accepted, when the shell closed
    // its stdin.
    const writeFailed = new Promise<"writeFailed">((resolve) => bg.writeFailed?.then(() => resolve("writeFailed")));
    const outcome = await Promise.race([finished, exited, timedOut, writeFailed]);
    if (outcome === "writeFailed") {
      // A shell that can't read commands is no use. Stop it, since the caller
      // deregisters it.
      await stopShell(entry);
      return none();
    }
    let stdout = text("stdout");
    let stderr = text("stderr");
    const out = between(stdout, nonce, true);
    const err = between(stderr, nonce, false);
    if (outcome === "timeout") {
      await stopShell(entry);
      return { stdout: out.text, stderr: err.text, exitCode: null, ended: false, timedOut: true, notRunning: false };
    }
    if (outcome === "done") {
      // After cmd aborted the command, its echo of the line after the call
      // (prompt and all) comes before `end`'s markers.
      let stdoutText = out.text;
      const at = afterLine ? stdoutText.lastIndexOf(afterLine) : -1;
      if (at >= 0 && /^\s*$/.test(stdoutText.slice(at + afterLine.length))) {
        stdoutText = stdoutText.slice(0, stdoutText.lastIndexOf("\n", at) + 1).replace(/\r?\n$/, "");
      }
      return { stdout: stdoutText, stderr: err.text, exitCode: out.code ?? null, ended: false, timedOut: false, notRunning: false };
    }
    // The shell exited before printing its end markers. Let the last chunks
    // of its pipes arrive first: 100 ms leaves room for a loaded CI runner.
    await new Promise((resolve) => setTimeout(resolve, 100));
    stdout = text("stdout");
    stderr = text("stderr");
    // Without this command's start marker, the shell ended before running it.
    if (!stdout.includes(`__DD_S_${nonce}__`)) return none();
    return {
      stdout: between(stdout, nonce, true).text,
      stderr: between(stderr, nonce, false).text,
      exitCode: outcome.code,
      ended: true,
      timedOut: false,
      notRunning: false,
    };
  } finally {
    clearTimeout(timer);
    unsubscribe();
    // cmd can still hold its batch file open just after the end markers
    // (EPERM on Windows), so retry, and never fail the step over a temp folder.
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    } catch {}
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
      message: `Couldn't run the command in \`${name}\`, because \`${firstWord(entry.command)}\` isn't a shell Doc Detective can drive. Start \`bash\`, \`sh\`, \`zsh\`, \`dash\`, \`ksh\`, \`powershell\`, \`pwsh\`, \`cmd\`, or \`ipython\`.`,
    };
  }
  return { ok: true, name, entry, kind };
}
