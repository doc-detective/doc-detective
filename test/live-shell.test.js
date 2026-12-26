// runShell and runCode steps that run in a live shell surface (ADR 01265).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { runShell } from "../dist/core/tests/runShell.js";
import { runCode } from "../dist/core/tests/runCode.js";
import { shellKind, liveShellLine, runInLiveShell, cmdWrapper } from "../dist/core/tests/liveShell.js";

const require = createRequire(import.meta.url);
const treeKill = require("tree-kill");

const config = { logLevel: "silent" };
const isWindows = process.platform === "win32";

// Start a shell as a background process surface, the way a test would.
async function startShell(processRegistry, name, command = "bash") {
  const started = await runShell({
    config,
    step: { runShell: { command, background: { name } } },
    processRegistry,
  });
  assert.equal(started.status, "PASS", started.description);
}

function sh(processRegistry, command, extra = {}) {
  return runShell({
    config,
    step: { runShell: { command, surface: "term", ...extra } },
    processRegistry,
  });
}

async function stopAll(processRegistry) {
  for (const entry of processRegistry.values()) {
    if (entry.bg?.pid) await new Promise((resolve) => treeKill(entry.bg.pid, "SIGKILL", () => resolve()));
  }
  processRegistry.clear();
}

describe("live shell surfaces", function () {
  this.timeout(60000);

  describe("shellKind", function () {
    it("names the shell family from the surface's command", function () {
      const cases = {
        bash: "sh",
        "bash --noprofile --norc": "sh",
        "/bin/sh": "sh",
        zsh: "sh",
        dash: "sh",
        ksh: "sh",
        '"C:\\Program Files\\Git\\bin\\bash.exe" -l': "sh",
        "powershell": "powershell",
        "powershell.exe -NoLogo": "powershell",
        "PWSH": "powershell",
        "cmd": "cmd",
        "cmd.exe /q": "cmd",
        '"C:\\Windows\\System32\\cmd.exe"': "cmd",
        "CMD": "cmd",
        "node -i": null,
        "": null,
      };
      for (const [command, kind] of Object.entries(cases)) {
        assert.equal(shellKind(command), kind, command);
      }
    });
  });

  describe("runShell with a bash surface", function () {
    const processRegistry = new Map();
    let dir;

    before(async function () {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-live-shell-"));
      fs.mkdirSync(path.join(dir, "sub"));
      await startShell(processRegistry, "term");
    });
    after(async function () {
      await stopAll(processRegistry);
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it("keeps the folder, variables, and functions between steps", async function () {
      const posixDir = dir.replace(/\\/g, "/");
      const first = await sh(processRegistry, `cd '${posixDir}/sub' && export DD_X=exported && DD_Y=plain && greet() { echo "hi $1"; }`);
      assert.equal(first.status, "PASS", first.description);
      assert.equal(first.outputs.exitCode, 0);
      const second = await sh(processRegistry, 'basename "$PWD"; echo "$DD_X $DD_Y"; greet you');
      assert.equal(second.status, "PASS", second.description);
      assert.equal(second.outputs.stdio.stdout, "sub\nexported plain\nhi you");
      assert.equal(second.outputs.stdio.stderr, "");
    });

    it("returns each command's exit code and separates stdout from stderr", async function () {
      const result = await sh(processRegistry, "echo out; echo err >&2; (exit 4)", { exitCodes: [4] });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.exitCode, 4);
      assert.equal(result.outputs.stdio.stdout, "out");
      assert.equal(result.outputs.stdio.stderr, "err");
      const failed = await sh(processRegistry, "false");
      assert.equal(failed.status, "FAIL");
      assert.equal(failed.outputs.exitCode, 1);
    });

    it("checks stdio against this command's output only", async function () {
      await sh(processRegistry, "echo earlier-text");
      const result = await sh(processRegistry, "echo now", { stdio: "earlier-text" });
      assert.equal(result.status, "FAIL");
      assert.equal(result.outputs.stdio.stdout, "now");
    });

    it("keeps output without a trailing newline", async function () {
      const result = await sh(processRegistry, "printf 'no newline'");
      assert.equal(result.outputs.stdio.stdout, "no newline");
    });

    it("gives the command end of file on stdin", async function () {
      const result = await sh(processRegistry, 'read line; echo "read=$?"');
      assert.equal(result.outputs.stdio.stdout, "read=1");
      const next = await sh(processRegistry, "echo still-here");
      assert.equal(next.outputs.stdio.stdout, "still-here");
    });

    it("survives an unclosed quote", async function () {
      await sh(processRegistry, "export DD_KEEP=kept");
      const broken = await sh(processRegistry, 'echo "unclosed', { exitCodes: [1, 2] });
      assert.equal(broken.status, "PASS", broken.description);
      assert.notEqual(broken.outputs.stdio.stderr, "");
      const next = await sh(processRegistry, "echo $DD_KEEP");
      assert.equal(next.outputs.stdio.stdout, "kept");
    });

    it("leaves $NAME for the shell to expand, and still masks substituted secrets", async function () {
      const { runStep } = await import("../dist/core/tests.js");
      const { maskString } = await import("../dist/core/masking.js");
      process.env.DD_LIVE_SHELL_ENV = "from-runner";
      process.env.DD_LIVE_SHELL_TOKEN = "live-shell-secret-value";
      const step = (command, extra = {}) => ({ runShell: { command, surface: "term", ...extra } });
      try {
        await runStep({ config, context: {}, step: step("export DD_LIVE_SHELL_ENV=from-shell"), driver: null, processRegistry });
        const result = await runStep({ config, context: {}, step: step("echo $DD_LIVE_SHELL_ENV", { args: ["$DD_LIVE_SHELL_ENV"] }), driver: null, processRegistry });
        assert.equal(result.outputs.stdio.stdout, "from-shell from-shell");
        const code = await runStep({
          config,
          context: {},
          step: { runCode: { language: "bash", code: "echo $DD_LIVE_SHELL_ENV", surface: "term" } },
          driver: null,
          processRegistry,
        });
        assert.equal(code.outputs.stdio.stdout, "from-shell");
        await runStep({ config, context: {}, step: step("echo $DD_LIVE_SHELL_TOKEN"), driver: null, processRegistry });
        assert.equal(maskString("live-shell-secret-value"), "***DD_LIVE_SHELL_TOKEN***");
      } finally {
        delete process.env.DD_LIVE_SHELL_ENV;
        delete process.env.DD_LIVE_SHELL_TOKEN;
      }
    });

    it("runs in workingDirectory and stays there", async function () {
      const result = await sh(processRegistry, "basename \"$PWD\"", { workingDirectory: dir });
      assert.equal(result.outputs.stdio.stdout, path.basename(dir));
      const next = await sh(processRegistry, "basename \"$PWD\"");
      assert.equal(next.outputs.stdio.stdout, path.basename(dir));
    });

    it("passes args the way a one-shot command does", async function () {
      const result = await sh(processRegistry, "echo", { args: ["a", "b"] });
      assert.equal(result.outputs.stdio.stdout, "a b");
    });

    it("saves the command's output to path", async function () {
      const file = path.join(dir, "saved.txt");
      const result = await sh(processRegistry, "echo saved-output", { path: file });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(fs.readFileSync(file, "utf8"), "saved-output");
    });
  });

  describe("runCode with a bash surface", function () {
    const processRegistry = new Map();
    before(() => startShell(processRegistry, "term"));
    after(() => stopAll(processRegistry));

    it("runs bash code inside the shell, with args", async function () {
      const result = await runCode({
        config,
        step: { runCode: { language: "bash", code: 'export DD_CODE="$1-$2"', args: ["one", "two"], surface: "term" } },
        processRegistry,
      });
      assert.equal(result.status, "PASS", result.description);
      const next = await sh(processRegistry, "echo $DD_CODE");
      assert.equal(next.outputs.stdio.stdout, "one-two");
    });

    it("starts other languages in the shell's folder with its variables", async function () {
      await sh(processRegistry, "cd .. && export DD_FOR_NODE=seen");
      const where = await sh(processRegistry, isWindows ? "pwd -W" : "pwd -P");
      const result = await runCode({
        config,
        step: {
          runCode: {
            language: "javascript",
            code: "console.log(process.env.DD_FOR_NODE); console.log(process.cwd().replace(/\\\\/g, '/'))",
            surface: { process: "term" },
          },
        },
        processRegistry,
      });
      assert.equal(result.status, "PASS", result.description);
      const [seen, cwd] = result.outputs.stdio.stdout.split(/\r?\n/);
      assert.equal(seen, "seen");
      assert.equal(cwd.toLowerCase(), where.outputs.stdio.stdout.toLowerCase());
    });
  });

  describe("review fixes", function () {
    const processRegistry = new Map();
    before(() => startShell(processRegistry, "term"));
    after(() => stopAll(processRegistry));

    it("lets the shell expand runCode args", async function () {
      await sh(processRegistry, "export DD_ARG=kept");
      const result = await runCode({
        config,
        step: { runCode: { language: "bash", code: 'printf "%s" "$1"', args: ["$DD_ARG"], surface: "term" } },
        processRegistry,
      });
      assert.equal(result.outputs.stdio.stdout, "kept");
    });

    it("keeps state from a runShell step given an env, as from `requires`", async function () {
      const result = await runShell({
        config,
        step: {
          runShell: {
            command: 'export DD_REQ=kept; case ":$PATH:" in *:/dd-tool/bin:*|*:/c/dd-tool/bin:*) echo "$DD_TOOL on PATH";; esac',
            surface: "term",
          },
        },
        processRegistry,
        env: { PATH: isWindows ? "C:\\dd-tool\\bin" : "/dd-tool/bin", DD_TOOL: "x" },
      });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.stdio.stdout, "x on PATH");
      const next = await sh(
        processRegistry,
        'echo "$DD_REQ|${DD_TOOL-unset}"; case ":$PATH:" in *:/dd-tool/bin:*|*:/c/dd-tool/bin:*) echo leaked;; esac'
      );
      assert.equal(next.outputs.stdio.stdout, "kept|unset");
    });

    it("gives bash code run in the shell the `requires` env", async function () {
      const result = await runCode({
        config,
        step: { runCode: { language: "bash", code: 'echo "$DD_TOOL"', surface: "term" } },
        processRegistry,
        env: { DD_TOOL: "from-requires" },
      });
      assert.equal(result.outputs.stdio.stdout, "from-requires", result.description);
    });

    it("keeps bash code in the shell when the override sets only `file`", async function () {
      await runCode({
        config: { ...config, codeLanguages: { bash: { file: "main.sh" } } },
        step: { runCode: { language: "bash", code: "DD_FILE_ONLY=stays", surface: "term" } },
        processRegistry,
      });
      const next = await sh(processRegistry, "echo $DD_FILE_ONLY");
      assert.equal(next.outputs.stdio.stdout, "stays");
    });

    it("runs a codeLanguages override of bash through its own command", async function () {
      const result = await runCode({
        config: { ...config, codeLanguages: { bash: { file: "main.sh", run: "node -e \"console.log('override')\"" } } },
        step: { runCode: { language: "bash", code: "echo inline", surface: "term" } },
        processRegistry,
      });
      assert.equal(result.outputs.stdio.stdout, "override");
    });

    it("leaves a replacement process with the same name registered", async function () {
      const registry = new Map();
      await startShell(registry, "swap");
      const old = registry.get("swap");
      const pending = runShell({ config, step: { runShell: { command: "exit 5", surface: "swap", exitCodes: [5] } }, processRegistry: registry });
      const replacement = { name: "swap", command: "bash", bg: { isPty: false } };
      await old.bg.exited;
      registry.set("swap", replacement);
      await pending;
      assert.equal(registry.get("swap"), replacement);
      registry.delete("swap");
    });

    it("compiles in the live shell", async function () {
      const result = await runCode({
        config: {
          ...config,
          codeLanguages: {
            twostep: {
              file: "main.txt",
              compile: "node -e \"require('fs').writeFileSync(process.argv[1], 'console.log(42)')\" {output}",
              run: "node {output}",
            },
          },
        },
        step: { runCode: { language: "twostep", code: "unused", surface: "term", stdio: "42" } },
        processRegistry,
      });
      assert.equal(result.status, "PASS", result.description);
    });

    it("puts env on one command only, with PATH ahead of the shell's", function () {
      const line = liveShellLine({
        kind: "sh",
        nonce: "n",
        file: "C:\\t\\c.sh",
        env: { PATH: "C:\\tools\\bin;D:\\x", TOOL_HOME: "C:\\tools" },
        platform: "win32",
      });
      assert.match(line, /export TOOL_HOME='C:\\tools'; __dd_old_PATH=\$PATH; export PATH='\/c\/tools\/bin:\/d\/x':"\$PATH"; __dd_new_PATH=\$PATH; command \. /);
      assert.doesNotMatch(line, /\( export/);
    });

    it("uses the platform's PATH separator for PowerShell, and restores PATH", function () {
      const line = liveShellLine({
        kind: "powershell",
        nonce: "n",
        file: "/t/c.ps1",
        env: { PATH: "/opt/tool/bin:/opt/other" },
        platform: "linux",
      });
      assert.match(line, /\$env:PATH = '\/opt\/tool\/bin:\/opt\/other:' \+ \$env:PATH/);
      assert.match(line, /finally \{ foreach \(\$__ddName in \$__ddEnv\.Keys\) \{ if \(\[Environment\]::GetEnvironmentVariable\(\$__ddName\) -ceq \$__ddSet\[\$__ddName\]\)/);
    });

    it("runs a cmd command as a called batch file between markers", function () {
      const { run, end } = cmdWrapper({
        nonce: "n1",
        file: "C:\\t\\command.cmd",
        args: ["a", '"b c"'],
        workingDirectory: "C:\\work dir",
        env: { PATH: "C:\\tools\\bin;D:\\x", TOOL_HOME: "C:\\100%" },
      });
      const finish = [
        "setlocal EnableDelayedExpansion",
        'if "!TOOL_HOME!"=="!__dd_new_TOOL_HOME!" (set "__dd_same_TOOL_HOME=1") else set "__dd_same_TOOL_HOME="',
        'if "!PATH!"=="!__dd_new_PATH!" (set "__dd_same_PATH=1") else set "__dd_same_PATH="',
        'endlocal & set "__dd_same_TOOL_HOME=%__dd_same_TOOL_HOME%" & set "__dd_same_PATH=%__dd_same_PATH%"',
        'if defined __dd_same_TOOL_HOME set "TOOL_HOME=%__dd_old_TOOL_HOME%"',
        'set "__dd_old_TOOL_HOME=" & set "__dd_new_TOOL_HOME=" & set "__dd_same_TOOL_HOME="',
        'if defined __dd_same_PATH set "PATH=%__dd_old_PATH%"',
        'set "__dd_old_PATH=" & set "__dd_new_PATH=" & set "__dd_same_PATH="',
        "echo(",
        "echo __DD_E_n1_%__dd_rc%__",
        ">&2 echo(",
        ">&2 echo __DD_E_n1__",
      ];
      assert.deepEqual(run.split("\r\n"), [
        "@echo off",
        'set "__dd_rc="',
        "echo __DD_S_n1__",
        ">&2 echo __DD_S_n1__",
        'set "__dd_old_TOOL_HOME=%TOOL_HOME%"',
        'set "TOOL_HOME=C:\\100%%"',
        'set "__dd_new_TOOL_HOME=%TOOL_HOME%"',
        'set "__dd_old_PATH=%PATH%"',
        'set "PATH=C:\\tools\\bin;D:\\x;%PATH%"',
        'set "__dd_new_PATH=%PATH%"',
        'cd /d "C:\\work dir" || goto :__dd_end',
        'set "ERRORLEVEL="',
        "(call )",
        'call "C:\\t\\command.cmd" a "b c"',
        ":__dd_end",
        "@echo off",
        'set "__dd_rc=%ERRORLEVEL%"',
        ...finish,
        "",
      ]);
      // Called only when cmd aborted the batch files over a syntax error.
      assert.deepEqual(end.split("\r\n"), ["@echo off", 'set "__dd_rc=255"', ...finish, 'set "__dd_rc="', ""]);
    });

    it("runs a cmd command with no env or folder as just the call", function () {
      const { run, end } = cmdWrapper({ nonce: "n2", file: "C:\\t\\command.cmd" });
      assert.deepEqual(run.split("\r\n").slice(4), [
        'set "ERRORLEVEL="',
        "(call )",
        'call "C:\\t\\command.cmd"',
        ":__dd_end",
        "@echo off",
        'set "__dd_rc=%ERRORLEVEL%"',
        "echo(",
        "echo __DD_E_n2_%__dd_rc%__",
        ">&2 echo(",
        ">&2 echo __DD_E_n2__",
        "",
      ]);
      assert.equal(end.split("\r\n")[2], "echo(");
    });

    it("finds an end marker split across chunks in large output", async function () {
      const result = await sh(processRegistry, "head -c 3000000 /dev/zero | tr '\\0' x; echo; echo done");
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.stdio.stdout.length, 3000005);
      assert.ok(result.outputs.stdio.stdout.endsWith("\ndone"));
    });

    it("fails a command sent to a shell that already exited", async function () {
      const registry = new Map();
      await startShell(registry, "gone");
      const { bg } = registry.get("gone");
      bg.write("exit 0\n");
      await bg.exited;
      const result = await runShell({
        config,
        step: { runShell: { command: "echo hi", surface: "gone" } },
        processRegistry: registry,
      });
      assert.equal(result.status, "FAIL");
      assert.equal(
        result.description,
        "Couldn't run the command in `gone`, because the shell had exited. Start it again with `startSurface` or a `background` step."
      );
      assert.equal(registry.has("gone"), false);
    });
  });

  describe("a command that ends or outlives the shell", function () {
    it("reports the shell's exit code and deregisters it after exit", async function () {
      const processRegistry = new Map();
      await startShell(processRegistry, "term");
      const result = await sh(processRegistry, "echo bye; exit 3", { exitCodes: [3] });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.exitCode, 3);
      assert.equal(result.outputs.stdio.stdout, "bye");
      assert.match(result.description, /The command ended `term`\./);
      assert.equal(processRegistry.has("term"), false);
      await stopAll(processRegistry);
    });

    it("stops the shell when a command times out", async function () {
      const processRegistry = new Map();
      await startShell(processRegistry, "term");
      const result = await sh(processRegistry, "sleep 30", { timeout: 1000 });
      assert.equal(result.status, "FAIL");
      assert.equal(
        result.description,
        "Couldn't finish the command within 1000 milliseconds. Stopped `term`, because the command was still running. To allow more time, raise `timeout`."
      );
      assert.equal(processRegistry.has("term"), false);
      await stopAll(processRegistry);
    });
  });

  describe("surfaces that can't run commands", function () {
    it("says surface can't be combined with shell or background", async function () {
      const cases = [
        [{ runShell: { command: "x", surface: "term", shell: "bash" } }, "runShell: set only one of shell, surface."],
        [{ runShell: { command: "x", surface: "term", background: { name: "b" } } }, "runShell: set only one of background, surface."],
        [{ runCode: { language: "bash", code: "x", surface: "term", background: { name: "b" } } }, "runCode: set only one of background, surface."],
      ];
      for (const [step, message] of cases) {
        const run = step.runShell ? runShell : runCode;
        const result = await run({ config, step, processRegistry: new Map() });
        assert.equal(result.status, "FAIL");
        assert.equal(result.description, `Couldn't run the step: its definition isn't valid. ${message}`);
      }
    });

    it("fails when no process has the name", async function () {
      const result = await sh(new Map(), "echo hi");
      assert.equal(result.status, "FAIL");
      assert.equal(
        result.description,
        "Couldn't find a running process named `term`. Start it with `startSurface` or a `background` step first."
      );
    });

    it("fails for a browser surface", async function () {
      const result = await runShell({
        config,
        step: { runShell: { command: "echo hi", surface: "chrome" } },
        processRegistry: new Map(),
      });
      assert.equal(result.status, "FAIL");
      assert.equal(result.description, "Couldn't run the command in `chrome`, because it isn't a process surface.");
    });

    it("fails for a process that isn't a shell", async function () {
      const processRegistry = new Map();
      await startShell(processRegistry, "term", "node -e \"setInterval(() => {}, 1000)\"");
      try {
        const result = await sh(processRegistry, "echo hi");
        assert.equal(result.status, "FAIL");
        assert.equal(
          result.description,
          "Couldn't run the command in `term`, because `node` isn't a shell Doc Detective can drive. Start `bash`, `sh`, `zsh`, `dash`, `ksh`, `powershell`, `pwsh`, `cmd`, or `ipython`."
        );
      } finally {
        await stopAll(processRegistry);
      }
    });

    it("fails for a shell running in a terminal", async function () {
      const processRegistry = new Map([["term", { name: "term", command: "bash", bg: { isPty: true } }]]);
      const result = await sh(processRegistry, "echo hi");
      assert.equal(result.status, "FAIL");
      assert.equal(
        result.description,
        "Couldn't run the command in `term`, because it runs in a terminal (`tty`). Start it without `tty`."
      );
    });
  });

  (isWindows ? describe : describe.skip)("runShell with a PowerShell surface", function () {
    const processRegistry = new Map();
    before(() => startShell(processRegistry, "term", "powershell"));
    after(() => stopAll(processRegistry));

    it("keeps the location and variables, and reports native exit codes", async function () {
      const first = await sh(processRegistry, "Set-Location $env:SystemRoot; $ddX = 'kept'");
      assert.equal(first.status, "PASS", first.description);
      assert.equal(first.outputs.exitCode, 0);
      const second = await sh(processRegistry, "Split-Path -Leaf (Get-Location); $ddX");
      assert.equal(second.outputs.stdio.stdout.split(/\r?\n/).join("|").toLowerCase(), "windows|kept");
      const native = await sh(processRegistry, "cmd /c exit 7", { exitCodes: [7] });
      assert.equal(native.status, "PASS", native.description);
      const thrown = await sh(processRegistry, "throw 'boom'; 'not reached'", { exitCodes: [1] });
      assert.equal(thrown.status, "PASS", thrown.description);
      assert.match(thrown.outputs.stdio.stderr, /boom/);
      assert.doesNotMatch(thrown.outputs.stdio.stdout, /not reached/);
      const after = await sh(processRegistry, "$ddX");
      assert.equal(after.outputs.stdio.stdout, "kept");
    });

    it("sees a new error when $Error is full", async function () {
      await sh(processRegistry, "1..300 | ForEach-Object { Write-Error old -ErrorAction SilentlyContinue }; $global:LASTEXITCODE = $null", { exitCodes: [0, 1] });
      const fresh = await sh(processRegistry, "Write-Error fresh", { exitCodes: [1] });
      assert.equal(fresh.status, "PASS", fresh.description);
    });

    it("runs powershell code inside the shell, with args", async function () {
      const result = await runCode({
        config,
        step: { runCode: { language: "powershell", code: "$global:ddArgs = $args -join '+'", args: ["a", "b"], surface: "term" } },
        processRegistry,
      });
      assert.equal(result.status, "PASS", result.description);
      const next = await sh(processRegistry, "$ddArgs");
      assert.equal(next.outputs.stdio.stdout, "a+b");
    });
  });

  (isWindows ? describe : describe.skip)("runShell with a cmd surface", function () {
    const processRegistry = new Map();
    let dir;
    before(async function () {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-live-cmd-"));
      fs.mkdirSync(path.join(dir, "sub"));
      await startShell(processRegistry, "term", "cmd");
    });
    after(async function () {
      await stopAll(processRegistry);
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it("keeps the folder and variables between steps", async function () {
      const first = await sh(processRegistry, `cd /d "${dir}"\r\nset DD_X=kept`);
      assert.equal(first.status, "PASS", first.description);
      assert.equal(first.outputs.stdio.stdout, "");
      const second = await sh(processRegistry, "cd\r\necho %DD_X%");
      assert.equal(second.outputs.stdio.stdout, `${dir}\r\nkept`);
    });

    it("returns each command's exit code and separates stdout from stderr", async function () {
      const result = await sh(processRegistry, "echo out\r\n>&2 echo err\r\nexit /b 4", { exitCodes: [4] });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.exitCode, 4);
      assert.equal(result.outputs.stdio.stdout, "out");
      assert.equal(result.outputs.stdio.stderr, "err");
      const failed = await sh(processRegistry, "dir dd_no_such_file_zz >nul", { exitCodes: [1] });
      assert.equal(failed.status, "PASS", failed.description);
      const reset = await sh(processRegistry, "echo fine");
      assert.equal(reset.outputs.exitCode, 0);
    });

    it("runs blocks with batch-file %%, and LF line endings", async function () {
      const result = await sh(processRegistry, "if 1==1 (\n  echo 100%%\n  for %%i in (a b) do @echo %%i\n)\ngoto :skip\necho skipped\n:skip");
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.stdio.stdout, "100%\r\na\r\nb");
    });

    it("appends args to the command, as a one-shot command does", async function () {
      const result = await sh(processRegistry, "echo", { args: ["one", '"two three"'] });
      assert.equal(result.outputs.stdio.stdout, 'one "two three"');
    });

    it("gives the command end of file on stdin", async function () {
      const result = await sh(processRegistry, "set /p DD_IN=\r\necho [%DD_IN%]", { exitCodes: [0, 1] });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.stdio.stdout, "[]");
      const next = await sh(processRegistry, "echo next");
      assert.equal(next.outputs.stdio.stdout, "next");
    });

    it("runs in workingDirectory and stays there, and fails for a missing one", async function () {
      const moved = await sh(processRegistry, "cd", { workingDirectory: path.join(dir, "sub") });
      assert.equal(moved.outputs.stdio.stdout, path.join(dir, "sub"));
      const stayed = await sh(processRegistry, "cd");
      assert.equal(stayed.outputs.stdio.stdout, path.join(dir, "sub"));
      const missing = await sh(processRegistry, "echo not reached", { workingDirectory: path.join(dir, "nope"), exitCodes: [1] });
      assert.equal(missing.status, "PASS", missing.description);
      assert.equal(missing.outputs.stdio.stdout, "");
    });

    it("sets env for one command and keeps the command's own changes", async function () {
      const result = await runShell({
        config,
        step: { runShell: { command: "echo %DD_TOOL%\r\nset DD_MINE=1", surface: "term" } },
        processRegistry,
        env: { DD_TOOL: "50%" },
      });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.stdio.stdout, "50%");
      const after = await sh(processRegistry, "echo [%DD_TOOL%] [%DD_MINE%]");
      assert.equal(after.outputs.stdio.stdout, "[] [1]");
    });

    it("sets and puts back an env value that holds a quote", async function () {
      const result = await runShell({
        config,
        step: { runShell: { command: "echo [%DD_Q%]", surface: "term", timeout: 10000 } },
        processRegistry,
        env: { DD_Q: 'a"b' },
      });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.stdio.stdout, '[a"b]');
      const after = await sh(processRegistry, "if defined DD_Q (echo set) else echo unset");
      assert.equal(after.outputs.stdio.stdout, "unset");
    });

    it("tells a changed env value that holds ! from an unchanged one", async function () {
      const env = { DD_B: "a!b" };
      await runShell({ config, step: { runShell: { command: "set DD_B=mine", surface: "term" } }, processRegistry, env });
      assert.equal((await sh(processRegistry, "echo %DD_B%")).outputs.stdio.stdout, "mine");
      await sh(processRegistry, 'set "DD_B="');
      await runShell({ config, step: { runShell: { command: "echo.", surface: "term" } }, processRegistry, env });
      assert.equal((await sh(processRegistry, "if defined DD_B (echo set) else echo unset")).outputs.stdio.stdout, "unset");
    });

    it("fails before running when the temporary folder's path holds %", async function () {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-pct%USERNAME%-"));
      const saved = { TEMP: process.env.TEMP, TMP: process.env.TMP };
      process.env.TEMP = process.env.TMP = dir;
      try {
        const result = await sh(processRegistry, "echo hi");
        assert.equal(result.status, "FAIL");
        assert.match(result.description, /^Couldn't run the command in `term`, because the temporary folder's path .* holds `%`\. Set `TEMP` to a folder without `%`\.$/);
      } finally {
        Object.assign(process.env, saved);
        fs.rmSync(dir, { recursive: true, force: true });
      }
      assert.equal((await sh(processRegistry, "echo still")).outputs.stdio.stdout, "still");
    });

    it("reports the real exit code when a variable named ERRORLEVEL is set", async function () {
      await sh(processRegistry, "set ERRORLEVEL=0");
      const result = await sh(processRegistry, "exit /b 7", { exitCodes: [7] });
      assert.equal(result.status, "PASS", result.description);
    });

    it("keeps the wrapper's lines out of stdout after the command turns echo on", async function () {
      const result = await sh(processRegistry, "echo on");
      assert.equal(result.outputs.stdio.stdout, "");
      const withEnv = await runShell({
        config,
        step: { runShell: { command: "echo on", surface: "term" } },
        processRegistry,
        env: { DD_ECHO: "1", PATH: "C:\\dd-echo" },
      });
      assert.equal(withEnv.outputs.stdio.stdout, "");
    });

    it("fails a command cmd can't parse with exit code 255, and keeps the shell", async function () {
      for (const command of ["if ==x echo y", "if 1==1 (\necho a", `set "DD_A=${"y".repeat(5000)}"\necho %DD_A%%DD_A%`]) {
        const result = await sh(processRegistry, command, { exitCodes: [255], timeout: 10000 });
        assert.equal(result.status, "PASS", `${command.slice(0, 20)}: ${result.description}`);
        assert.equal(result.outputs.stdio.stdout, "", "the shell's echo of the line after the call stays out");
      }
      const next = await sh(processRegistry, "echo alive");
      assert.equal(next.outputs.stdio.stdout, "alive");
    });

    it("puts PATH back after a command when PATH is long", async function () {
      const registry = new Map();
      await startShell(registry, "term", "cmd");
      try {
        // About 5,000 characters: one copy fits on a cmd line, two don't.
        const filler = Array.from({ length: 60 }, (_, i) => `C:\\dd-filler-${String(i).padStart(3, "0")}\\${"x".repeat(60)}`).join(";");
        const set = await sh(registry, `set "PATH=%SystemRoot%\\system32;${filler}"`);
        assert.equal(set.outputs.exitCode, 0, set.outputs.stdio.stderr);
        const result = await runShell({
          config,
          step: { runShell: { command: "echo %PATH%", surface: "term" } },
          processRegistry: registry,
          env: { PATH: "C:\\dd-tool\\bin" },
        });
        assert.match(result.outputs.stdio.stdout, /^C:\\dd-tool\\bin;/);
        const after = await sh(registry, "echo %PATH%");
        assert.doesNotMatch(after.outputs.stdio.stdout, /dd-tool/);
        assert.match(after.outputs.stdio.stdout, /dd-filler-059/);
      } finally {
        await stopAll(registry);
      }
    });

    it("runs other languages in the shell's folder", async function () {
      await sh(processRegistry, `cd /d "${dir}"\r\nset DD_SEEN=yes`);
      const result = await runCode({
        config,
        step: { runCode: { language: "javascript", code: "console.log(process.env.DD_SEEN); console.log(process.cwd())", surface: "term" } },
        processRegistry,
      });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual(result.outputs.stdio.stdout.split(/\r?\n/), ["yes", dir]);
    });

    it("reports the shell's exit code and deregisters it after exit", async function () {
      const registry = new Map();
      await startShell(registry, "term", "cmd");
      const result = await sh(registry, "echo bye\r\nexit 3", { exitCodes: [3] });
      assert.equal(result.status, "PASS", result.description);
      assert.equal(result.outputs.stdio.stdout, "bye");
      assert.match(result.description, /The command ended `term`\./);
      assert.equal(registry.has("term"), false);
      await stopAll(registry);
    });

    it("stops the shell when a command times out", async function () {
      const registry = new Map();
      await startShell(registry, "term", "cmd");
      const result = await sh(registry, "ping -n 30 127.0.0.1 >nul", { timeout: 1000 });
      assert.equal(result.status, "FAIL");
      assert.match(result.description, /Stopped `term`, because the command was still running\./);
      assert.equal(registry.has("term"), false);
      await stopAll(registry);
    });
  });
});

describe("live shell write failures", function () {
  it("reports not running when a write fails after it was accepted", async function () {
    let failWrite;
    let killed = false;
    const bg = {
      exited: new Promise(() => {}),
      writeFailed: new Promise((resolve) => (failWrite = resolve)),
      write: () => (setImmediate(failWrite), true),
      onChunk: () => () => {},
      kill: () => (killed = true),
    };
    const result = await runInLiveShell({ entry: { name: "x", bg }, kind: "sh", script: "echo hi", timeoutMs: 5000 });
    assert.equal(result.notRunning, true);
    assert.equal(result.timedOut, false);
    assert.equal(killed, true);
  });

  it("stops the shell when the write is refused", async function () {
    let killed = false;
    const bg = { exited: new Promise(() => {}), write: () => false, onChunk: () => () => {}, kill: () => (killed = true) };
    const result = await runInLiveShell({ entry: { name: "x", bg }, kind: "sh", script: "echo hi", timeoutMs: 5000 });
    assert.equal(result.notRunning, true);
    assert.equal(killed, true);
  });
});
