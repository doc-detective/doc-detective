---
status: accepted
date: 2026-12-22
decision-makers: hawkeyexl
---

# Pass a DITA map's path to `dita` as data, not shell text

## Context and Problem Statement

When an input is a `.ditamap` file and `processDitaMaps` is on, Doc Detective runs
`dita -i <map> -f dita -o <folder>` ([ADR 00126](00126-dita-support.md)). It ran that command through
the platform's shell. `spawnCommand` always uses one, because `runShell` steps need pipes and globs
([ADR 00087](00087-runshell-via-shell.md)).

A `runShell` command is text that a spec's author writes for a shell. A map's path isn't. It's a file
name, and the shell read any special characters in it as shell syntax. A map named `user guide.ditamap`
failed, because its path split into two arguments. Other characters could change the command itself.

How should Doc Detective start `dita` so that a map's name is only ever a name?

## Decision Drivers

* A file name is never read as a command.
* Maps with spaces in their names work.
* `runShell` and `runCode` keep their shell behavior.
* It works on Windows, where `dita` is a batch file (`dita.bat`). Node.js won't start one without a shell.
* No new dependency.

## Considered Options

* **A. Start `dita` without a shell, and on Windows quote its arguments for `cmd.exe`** (chosen).
* **B. Turn the shell off by default in `spawnCommand`, and add `cross-spawn` for Windows.** This is
  [#265](https://github.com/doc-detective/doc-detective/pull/265).
* **C. Quote the path and keep the shell everywhere.**

## Decision Outcome

Chosen: **option A**. A new `spawnProgram(program, args)` in `src/core/utils.ts` runs an installed
program with its arguments as data. `processDitaMap` uses it for both `dita` calls.

* On macOS and Linux, no shell starts. Each argument reaches the program as it is.
* On Windows, `cmd.exe` still starts the batch file. Each argument that isn't a plain word goes in double
  quotes, and `%` is escaped so `cmd.exe` doesn't expand a variable.
* The map's path is made absolute, so a name that starts with `-` can't read as an option.

`spawnCommand` keeps its shell by default, and its other callers don't change.

### User-facing interface

No flag, config key, or output field changes. `processDitaMaps` keeps its type (boolean), its default
(`true`), and its effect.

```bash
npx doc-detective --input guide.ditamap          # works, as before
npx doc-detective --input "user guide.ditamap"   # failed before, works now
npx doc-detective --input missing.ditamap        # skips the path with a warning, as before
```

Two messages change, to follow the message style and because a missing program no longer has a shell to
report it. Both are logged as errors. As before, the map is skipped, and a run with nothing else to test exits `2`.

| When | Message |
|---|---|
| `dita` isn't on `PATH` | ``Couldn't run the `dita` command, so Doc Detective can't process `<map>`. Install DITA-OT and put `dita` on your `PATH`, or set `processDitaMaps` to `false`.`` When `dita` printed an error, `Output: <error>` follows. |
| `dita` fails | ``Couldn't process the DITA map `<path>`: <what dita printed>`` |

### Consequences

* Good, because a map's name can't change what runs, and maps with spaces work.
* Good, because the DITA path has tests on every OS now, through a stand-in `dita`.
* Neutral, because Windows still goes through `cmd.exe`, so safety there depends on the quoting.
* Neutral, because config loading still replaces `$NAME` in an `input` path when that variable is set. A map with
  such a name has to be matched by its folder's glob pattern instead.
* Bad, because there are two ways to start a process in `src/core/utils.ts`. The comment on each says when
  to use it.

### Confirmation

* `test/dita-map-paths.test.js` puts a stand-in `dita` on `PATH` and checks the exact arguments it gets for
  names with spaces and shell characters. It also checks `quoteBatchArg` on its own.
* The `dita-map-path`, `dita-map-fails`, and `dita-missing` cases in `test/core-artifacts/detection/` run the CLI
  end to end, including both messages.

## Pros and Cons of the Options

### A. No shell, with quoting on Windows

* Good, because it changes only the call that takes a file name.
* Good, because it adds no dependency.
* Bad, because the Windows quoting is our own code.

### B. No shell by default, with `cross-spawn`

* Good, because a new caller is safe without choosing.
* Bad, because every `spawnCommand` caller that relies on the shell has to opt back in, and one that's missed
  breaks.
* Bad, because it adds a direct dependency for one command.

### C. Quote everywhere

* Good, because there's one code path.
* Bad, because safety on macOS and Linux would depend on quoting that isn't needed there.
