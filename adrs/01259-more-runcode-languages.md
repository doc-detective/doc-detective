---
status: accepted
date: 2026-12-04
decision-makers: hawkeyexl
---

# Run more languages with `runCode`

## Context and Problem Statement

`runCode` runs only JavaScript, Python, and Bash. Teams that document APIs and
SDKs also publish TypeScript, Go, Java, C#, and more, and can't test those
samples. doc-detective#200 asks for 25+ languages by bundling the third-party
`run` binary.

How should `runCode` support more languages, and how should it behave for
compiled languages, unknown languages, and code blocks it detects?

## Decision Drivers

* Every language must pass on Windows, macOS, and Linux.
* A compile error must never pass, whatever `exitCodes` says.
* Existing docs must not start running code they don't run today.
* Users can add a language without a release.
* No new npm dependency, and no engine that needs its own install.

## Considered Options

* Built-in definitions plus a `codeLanguages` config map, after VS Code Code
  Runner's model.
* Bundle the `run` binary (#200's proposal).
* Run each language in its official Docker image.
* A hosted sandbox (Piston, Judge0, codapi) or WebAssembly (Runno, Wasmer).
* Jupyter kernels.

## Decision Outcome

Chosen option: built-in definitions plus `codeLanguages`. It covers the
common languages with no extra engine, and users add the rest in a few lines.
It works on every OS our CI tests.

### Built-in languages

| `language` | Short name | File | Compile | Run |
|---|---|---|---|---|
| `typescript` | `ts` | `main.ts` | none | `node`, which strips types (no `enum`) |
| `go` | none | `main.go` | `go build -o` | the binary |
| `java` | none | `<PublicClass>.java`, else `Main.java` | `javac -d` | `java -cp <dir> <class with main>` |
| `csharp` | `cs` | `main.cs` | `dotnet build -p:PublishAot=false` (SDK 10+) | the binary |
| `ruby` | `rb` | `main.rb` | none | `ruby` |
| `php` | none | `main.php`, with `<?php` added unless the code starts with `<` | none | `php` |
| `rust` | `rs` | `main.rs` | `rustc --edition 2021` | the binary |
| `powershell` | `pwsh` | `main.ps1`, with a BOM | none | `pwsh`, else `powershell` on Windows |
| `kotlin` | `kt` | `main.kt` | `kotlinc -include-runtime -d main.jar` | `java -jar` |
| `c` | none | `main.c` | `cc`, `gcc`, or `clang` | the binary |
| `cpp` | `c++` | `main.cpp` | `c++`, `g++`, or `clang++` | the binary |

`python`, `javascript`, and `bash` keep their behavior, except that `python`
falls back to `python3` when `python` isn't on `PATH`.

### Config: `codeLanguages`

```jsonc
{
  "codeLanguages": {
    "lua": { "file": "main.lua", "run": "lua {file}" },
    "zig": { "file": "main.zig", "compile": "zig build-exe {file} -femit-bin={output}", "run": "{output}" },
    "typescript": { "run": "npx tsx {file}" }
  }
}
```

* A key is a language name. A built-in's name replaces that built-in. Short
  names aren't allowed as keys.
* `file` (string, required for a new language): the file name, with no folder.
* `run` (string, required for a new language): the command. The step's `args`
  follow it. On a built-in, it replaces the built-in's compile command too.
* `compile` (string, optional, needs `run`): a command to run first.
* Placeholders `{file}`, `{dir}`, and `{output}` are absolute paths, quoted
  when needed. Braces, because config replaces `$NAME` with environment
  variables.
* Commands defined here run in `bash`, Git Bash on Windows.

### Step

`runCode.language` becomes any string matching `^[A-Za-z][A-Za-z0-9+#._-]*$`,
with the built-in names offered as suggestions. No new step keys.

* Each step gets its own temp folder.
* Compiled languages add `outputs.compiled` and assert
  `$$outputs.compiled == true` first. If compiling fails, the step fails, the
  program doesn't run, and `exitCode` and `stdio` hold the compiler's.
* `timeout` applies to compiling and to running, separately.

### Messages

| Case | Text | Exit |
|---|---|---|
| Compile error | ``Couldn't compile the `go` code. `go build` returned exit code 1. Its output is in `outputs.stdio`.`` | 1 |
| Compile timeout | ``Couldn't compile the `rust` code within 60000 ms. To allow more time, raise `timeout`.`` | 1 |
| Unknown language | ``Couldn't run `kotln` code. Use a built-in language (`bash`, `c`, …) or define `kotln` in `codeLanguages`.`` | 1 |
| Missing toolchain | ``Couldn't find `go`, which `go` code needs. Install Go and add it to your PATH.`` | 1 |
| Bad `codeLanguages` | The existing invalid-config message, naming the key | 2 |

A missing toolchain has `resultCode: "environment"`. ADR 01260 adds downloads.

### Detection and safety

The built-in Markdown rule still matches only `bash`, `python`, `py`,
`javascript`, and `js`. Other languages run from detected blocks only when a
`fileTypes` rule opts in. Detected steps stay `unsafe`.

### Consequences

* Good, because SDK samples in eleven more languages can be tested.
* Good, because any other language is a config entry.
* Bad, because a misspelled `language` is no longer an invalid spec (exit 2).
  It fails when the step runs (exit 1).
* Bad, because a Gherkin `I run:` doc string in an unsupported language now
  becomes a step instead of being dropped. It's still `unsafe`.

### Confirmation

Unit tests cover the language table on all three platforms, and schema tests
cover both keys. Each built-in has a fixture in `test/core-artifacts/process/`
that must pass on Ubuntu, Windows, and macOS.

## Pros and Cons of the Options

### Built-ins plus `codeLanguages`

* Good, because there's no engine to install or trust.
* Good, because the definitions are data, testable without a toolchain.
* Bad, because each built-in is ours to maintain.

### `run`

* Good, because it already knows 25 languages.
* Bad, because it's maintained by one person and has no Linux arm64 build,
  which our Docker image needs.
* Bad, because users still install every toolchain.

### Docker images

* Bad, because hosted Windows and macOS runners can't run Linux containers.
* Bad, because code loses the host's files and servers.

### Sandboxes and WebAssembly

* Bad, because someone must host a sandbox, and it isolates code from the
  files and servers doc samples use.
* Bad, because WebAssembly runtimes cover few languages and lack native
  packages.

### Jupyter kernels

* Bad, because each language needs Python plus a kernel, and cells have no
  exit code for `exitCodes`.
