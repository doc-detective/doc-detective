---
status: accepted
date: 2026-12-08
decision-makers: doc-detective maintainers
---

# Run `runShell` and `runCode` steps in a live shell surface

## Context and Problem Statement

Docs tell a reader to run commands in one terminal: `cd my-app`, then `export API_URL=…`, then
`npm test`. Each `runShell` step runs in a new process, so the `cd` and the `export` are gone by the
next step (#960).

A test can already start a live shell as a process surface (`startSurface` with a `process`, or
`runShell` with `background`) and send it keystrokes with `type`. The shell keeps its state. But `type`
only writes bytes and waits for text. It gives no exit code, no per-command stdout or stderr, and none
of `runShell`'s `exitCodes`, `stdio`, or `path` checks. Its output is everything the shell printed since
it started.

How can a command sent to a live shell get the same result a one-shot `runShell` gives?

## Decision Drivers

- A command in a live shell gets its exact exit code, its own stdout and stderr, and every `runShell`
  assertion.
- No new config key, flag, or default. Steps without the new targeting run exactly as today.
- Reuse the process surface the user already starts, and the `surface` field other actions take.
- One command must not break the shell for the next: a command that reads stdin, or an unclosed quote.

## Considered Options

1. `runShell`/`runCode` take `surface`. Each command is written to a file the shell runs. Random
   markers on the shell's output stream delimit its stdout, stderr, and exit code.
2. Type the command into the shell, as `type` does, and scrape the prompt or a trailing `echo $?`.
3. Save and restore: a new process per step, carrying the folder and variables to the next one.
4. A test-level `shareShell` flag that opens a hidden shell for every step.
5. Commands as files, with the exit code and output written to files instead of the stream.

## Decision Outcome

Chosen option: 1.

`runShell` and `runCode` (detailed forms) accept `surface`, the field and values (`surface_v3`) that
`type`, `find`, and `click` take. It names a running process surface whose command is a shell, picked
by the base name of its first word:

- `bash`, `sh`, `zsh`, `dash`, and `ksh` (Git Bash on Windows). The exit code is `$?`.
- `powershell` and `pwsh`. The exit code is `$LASTEXITCODE` when the command ran a native program,
  else `1` when it raised an error, else `0`.

`cmd` isn't supported. It runs files with batch semantics, where `%` means something else.

For each command, Doc Detective:

1. Writes the command and its `args` to a file in a private temporary folder.
2. Writes one line to the shell's stdin. The line `cd`s to `workingDirectory` if it's set, and prints
   a start marker on stdout and stderr. It then runs the file in the shell's own scope (`.` in sh,
   a dot-sourced script block in PowerShell), with stdin from `/dev/null` in sh. Last, it prints an end
   marker carrying the exit code on stdout, and an end marker on stderr.
3. Reads the command's stdout and stderr between the markers. Each marker includes a random nonce.
   The shell assembles each marker as it runs the line, so a shell that echoes its input can't fake one.

`runCode` with `surface` runs `bash` code in an sh shell, and `powershell` code in a PowerShell shell,
the same way, with `args` as its arguments. Other languages run their compile and run commands in the
shell, so they start in its folder with its variables.

With `surface`, Doc Detective doesn't substitute `$NAME` in `command`, `args`, or `code`. The shell
expands its own variables, which may have changed since Doc Detective started. Values that would have
been substituted are still registered for masking.

When a command ends the shell (`exit`, `exec`, `set -e` and a failure), the step gets the process's
exit code and the output that arrived. Doc Detective then deregisters the surface. When a command runs
past `timeout`, Doc Detective stops the surface, because the shell would still be busy for the next
step. A surface started with `tty` can't be driven, because its stream merges stderr and echoes input.

### Consequences

- Good, because documented commands run the way a reader runs them, with full results.
- Good, because nothing changes for steps without `surface`.
- Good, because a command that reads stdin gets end of file in sh, and an unclosed quote is a syntax
  error the shell survives.
- Neutral, because the test starts the shell itself with `startSurface`. Detected code blocks need a
  custom `markup` to add `surface`.
- Bad, because output from a `&` job lands in whichever step is running when it prints.
- Bad, because a timeout or `exit` loses the shell's state for the rest of the test.

### Confirmation

- Unit tests in `test/live-shell.test.js` cover the control lines, marker slicing, and a real bash
  surface. They check exit codes, the stdout and stderr split, and `read` getting end of file. They also
  check an unclosed quote, `exit`, a timeout, `workingDirectory`, and every failure message.
- The `test/core-artifacts/process/live-shell.spec.json` fixtures cover every shell and step permutation.

## Pros and Cons of the Options

### 1. `surface`, commands as files, markers on the stream

- Good, because it reuses the existing surface and field, with no new config.
- Good, because the shell never parses the command from stdin, so its quoting can't swallow the control line.
- Bad, because a PowerShell exit code has no single right mapping. The rule above follows the last native program.

### 2. Type the command and scrape the prompt

- Bad, because an unclosed quote or a command reading stdin eats the next command.
- Bad, because prompts and echoed input mix with output, and the end of a command is a guess.

### 3. Save and restore

- Good, because each step keeps its own process and exact pipes.
- Bad, because shell options, aliases, `&` jobs, and PowerShell variables don't carry over.
- Bad, because the user wanted a live shell, not a copy of one.

### 4. A `shareShell` flag

- Good, because detected code blocks would share state with no markup.
- Bad, because it adds a config key and a hidden process the user didn't start.

### 5. Exit code and output in files

- Good, because the stdout and stderr split is exact.
- Bad, because PowerShell 5.1 turns a native program's redirected stderr into error records.
  Output on the shell's own stream keeps native text as it is, and `type` steps see the same stream.
