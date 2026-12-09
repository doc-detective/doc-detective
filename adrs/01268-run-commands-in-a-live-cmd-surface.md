---
status: accepted
date: 2026-12-09
decision-makers: doc-detective maintainers
---

# Run `runShell` and `runCode` steps in a live `cmd` surface

## Context and Problem Statement

ADR 01265 lets `runShell` and `runCode` steps with `surface` run in a live sh-family or PowerShell
shell. A surface whose command is `cmd` fails with
``Couldn't run the command in `<name>`, because `cmd` isn't a shell Doc Detective can drive.`` (#1180).
Windows docs that say "open a Command Prompt, `cd` here, `set` this, run that" can't be tested with
shared state.

The 01265 recipe writes the command to a file the shell runs in its own scope, and brackets it with
nonce markers. `cmd` has no way to run a file with command-prompt semantics in its own scope. The only
way to run a file and keep its `cd` and `set` is `call` on a `.cmd` file, which parses it as a batch
file. There, `%%` is a literal `%` and `%%i` is a `for` variable. An undefined `%NAME%` expands to
nothing.
How should a step's command run in a live `cmd`?

## Decision Drivers

- The same result a step gets in the other shells: its exact exit code, its own stdout and stderr, and
  every `runShell` assertion.
- `cd`, `set`, and `pushd` stay in the shell for the next step, as they do at a prompt.
- Multi-line commands work, including `if` and `for` blocks.
- A command that reads stdin (`set /p`, `pause`, `more`) can't eat the next control line.
- `cmd` started with piped stdin prints a banner, a prompt per line, and echoes each line. None of that
  may reach the step's output.
- No new config key, flag, or default.

## Considered Options

1. Run the command as a called batch file.
2. Replay the command one line at a time with command-prompt semantics (`for /f … do call %L`).
3. Translate command-prompt text to batch text (`%i` to `%%i`, lone `%` to `%%`) and call it.
4. Type the command into stdin and scrape prompts (option 2 of ADR 01265).

## Decision Outcome

Chosen option: 1, because it's the only one that runs blocks, keeps state, and needs no guessing.

`shellKind` recognizes `cmd` (`cmd`, `cmd.exe`, any path to it) as a third kind, `cmd`. For each
command, Doc Detective writes three files to the private temporary folder:

- `command.cmd`: the command and its `args`, joined as a one-shot command's are, with CRLF line endings.
- `run.cmd`, the wrapper, which:
  1. Turns echo off for the batch run. The interactive shell's echo state comes back when it ends.
  2. Clears `__dd_rc`, then prints the start marker on stdout and on stderr.
  3. Sets the `env` variables (a `requires` toolchain's, with PATH entries first), saving the old values.
  4. `cd /d`s to `workingDirectory` when it's set. The new folder stays, as in the other shells. When
     the folder doesn't exist, the command doesn't run and the exit code is 1.
  5. Clears any variable named `ERRORLEVEL`, which would hide the real one, and resets `ERRORLEVEL` to
     0 with `(call )`. Then it runs `call "command.cmd"`, and turns echo off again in case the command
     turned it on.
  6. Saves `ERRORLEVEL` in `__dd_rc`. Then it puts back each `env` variable the command didn't change,
     as in the other shells. Values are compared with delayed expansion, so a quote in a value
     can't break the line. Nor can two copies of a long PATH pass cmd's 8,191-character line limit.
  7. Prints a newline and the end marker carrying the saved code on stdout, and a newline and the end
     marker on stderr.
- `end.cmd`, which does steps 6 and 7 with code 255.

The shell gets two lines on stdin. The first is `@call "<folder>\run.cmd" <nul`. The `<nul` gives every
command in the batch end of file on stdin. The second is
`@if not defined __dd_rc (call "<folder>\end.cmd") else set "__dd_rc="`. A syntax error in the command
aborts every batch file in the call. Such errors include a bad `if`, an unclosed `(`, or a line too long
after expansion. `run.cmd` then never prints its end markers or sets `__dd_rc`. The second line still runs, because
it's a new line, and calls `end.cmd`. That gives the step exit code 255, as `cmd /c` exits with then,
rather than a hang until `timeout` that stops the shell. A command that finished clears `__dd_rc`
instead, so only an aborted command opens `end.cmd`, and the temporary folder can go once the end
markers print.

Neither line holds a nonce, so the shell's echo of them can't fake a marker. Its banner, prompts, and
echoed lines fall outside the markers. The one exception is the echo of the second line after an abort,
which Doc Detective removes from stdout.

The exit code is `ERRORLEVEL` after the command, starting from 0: `exit /b <n>`, else the last command
that set it. Some built-ins, such as `echo`, don't set it. A command ending in `echo` after a failure
exits with the failure's code, as it does in a batch file.

The command runs with batch-file semantics. Write `%%` for a literal `%` and `%%i` for a `for` variable.
That's a change from a one-shot `runShell` with `shell: "cmd"`, which runs `cmd /c` with command-prompt
semantics. Docs and schema descriptions say so where they list `cmd`.

`setlocal` and `echo off` in the command end with it, as they do in any called batch file. `exit` without
`/b` ends the shell, which 01265 handles: the step gets its code and the surface is deregistered.

`runCode` with a `cmd` surface runs every language's compile and run commands in the shell, as it does
in the other shells. No `runCode` language is batch, so code never runs as the command file.

The message for an unsupported shell lists `cmd`:
``Couldn't run the command in `<name>`, because `<program>` isn't a shell Doc Detective can drive. Start `bash`, `sh`, `zsh`, `dash`, `ksh`, `powershell`, `pwsh`, or `cmd`.``
cmd expands `%NAME%` in the two stdin lines, and command text has no escape for `%`. So when the
temporary folder's path holds `%`, the step fails before it runs:
``Couldn't run the command in `<name>`, because the temporary folder's path `<path>` holds `%`. Set `TEMP` to a folder without `%`.``
No other message changes. A `cmd` surface off Windows can't start, so it never gets this far.

### Consequences

- Good, because Command Prompt docs can share one shell across steps with full results.
- Good, because a `cmd` command can't eat the next step's control line.
- Neutral, because `workingDirectory` and `env` reuse 01265's meaning.
- Bad, because a command written for the prompt needs `%%` where it has `%` in a `for` loop or a
  literal. A one-shot `shell: "cmd"` step and a `cmd` surface step read `%` differently.
- Bad, because `echo off` and `setlocal` in a command don't outlast it.
- Bad, because non-ASCII text from programs may not round-trip. Output is decoded as it is for a
  one-shot `cmd` step, with no code page change.

### Confirmation

- Unit tests in `test/live-shell.test.js` check `shellKind("cmd")`, `cmd.exe`, and a quoted path, the
  wrapper's text, and, on Windows, a real `cmd` surface. They cover the exit code, `exit /b`, and the
  stdout and stderr split. They cover `cd` and `set` kept across steps, `workingDirectory`, `args`, and
  `env` kept only for the command. They also cover `set /p` getting end of file, an `if` block, a syntax error exiting 255, a long PATH, `exit`
  ending the shell, and a timeout.
- `test/core-artifacts/process/live-shell.spec.json` gets `runOn: windows` tests for `runShell` and
  `runCode` in a `cmd` surface, each PASS on Windows and SKIPPED elsewhere.

## Pros and Cons of the Options

### 1. A called batch file

- Good, because the shell runs blocks, keeps `cd` and `set`, and sets `ERRORLEVEL` the way it always does.
- Good, because a prototype on Windows 11 showed every behavior above. That covers exit codes, the
  split, and state. It also covers end of file for `set /p`, `exit` ending the shell, and the prompt's
  echo state left as it was.
- Bad, because of batch `%` semantics.

### 2. Replay lines with command-prompt semantics

- Good, because `%` would mean what it means at a prompt.
- Bad, because `call` can't run `if` or `for`: a prototype printed ``'if' is not recognized``. Blocks over
  several lines can't run one line at a time.

### 3. Translate to batch text

- Bad, because which `%` is a `for` variable, a variable, or a literal can't be told from the text alone.
  A wrong guess runs a different command than the doc shows.

### 4. Type into stdin

- Bad, for the reasons in ADR 01265: a command reading stdin eats the next one, and the end of a command
  is a guess.
