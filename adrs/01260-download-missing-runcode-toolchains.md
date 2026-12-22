---
status: accepted
date: 2026-12-04
decision-makers: hawkeyexl
---

# Download a missing `runCode` toolchain

## Context and Problem Statement

ADR 01259 lets `runCode` run fourteen languages, but each one needs its
toolchain on `PATH`. A docs team rarely has Go, a JDK, .NET, Rust, and PHP on
every laptop and CI runner. Most of those steps would fail with "Couldn't
find …". Doc Detective already installs what it needs on first use: browsers,
drivers, ffmpeg, the Android SDK, and Git Bash.

Where should a missing toolchain come from, and what should a user control?

## Decision Drivers

* A step that needs a language should run without setup, as browsers do.
* Downloads must be checked against a checksum we recorded.
* The same versions on a laptop, in CI, and in the Docker images.
* No change to the user's own `PATH` or tool installs.
* A way to turn downloads off, and a way to fetch ahead of time.
* Languages and versions beyond what we pin.

## Considered Options

* Pinned downloads first, mise for everything else.
* Pinned downloads only.
* mise only.
* No downloads: document how to install each toolchain.

## Decision Outcome

Chosen option: pinned downloads first, mise for everything else. Pins are
small, checksummed, and tested on every OS. mise covers the long tail without
a pin per language.

### Lookup order, for `codeToolchains: "auto"`

1. The language's `codeLanguages` `tools`, through mise.
2. `PATH`, if the command is there and new enough.
3. Doc Detective's cache, `<cacheDir>/tools/<tool>/<version>`.
4. Our pinned download, when there's one for the language and platform.
5. mise, at a version we set.

`managed` skips step 2. `installed` uses only step 2.

### Config

```jsonc
{
  "codeToolchains": "auto",            // "auto" | "installed" | "managed", default "auto"
  "codeLanguages": {
    "lua": { "file": "main.lua", "run": "lua {file}", "tools": ["lua@5.4"] },
    "python": { "tools": ["python@3.12"] }
  }
}
```

* `tools` (string array, optional): mise tools as `name@version`. They go
  first on `PATH` for that language's steps. Ignored with `installed`.

### CLI

`doc-detective install languages [names...]` fetches toolchains ahead of time
(all built-ins by default). It takes `--yes`, `--force`, `--dry-run`,
`--cache-dir`, `--config`, and `--json`. `install all` doesn't include
languages. `install status` lists them.

### `requires`

A `requires` command that a pinned toolchain ships (`python`, `php`, `go`,
`gofmt`, `java`, `javac`, `kotlinc`, `dotnet`, `pwsh`, `ruby`, `gem`,
`zig`, `rustc` on Windows and macOS, and `python3` on macOS and Linux) and that's missing from
`PATH` is installed, unless `codeToolchains` is `installed`. That toolchain
goes first on `PATH` for every step in the test. A failed download keeps the
test SKIPPED, with the reason added. Some commands skip as before. The Rust
pin has no `cargo`, and the Windows Python pin has no `pip` or `python3`. A
bare Linux `rustc` targets glibc, and the musl-based pin has no glibc
standard library.

### Messages

| Case | Text | Exit |
|---|---|---|
| Downloading (info) | ``Couldn't find `go` on your PATH. Downloading Go 1.27.4 (about 65 MB) into the Doc Detective cache. This happens once.`` | – |
| Missing, `installed` | ``Couldn't find `go`, which `go` code needs. Install Go and add it to your PATH, or set `codeToolchains` to `auto` to let Doc Detective download it.`` | 1 |
| Download failed | ``Couldn't download Go 1.27.4 from `<url>`: <cause>. Check your network, or install Go and add it to your PATH.`` | 1 |
| Wrong checksum | ``Couldn't install Go 1.27.4. The download's checksum doesn't match the expected one, so Doc Detective deleted it.`` | 1 |
| mise failed | ``Couldn't install `lua@5.4` with mise: <mise's error line>.`` | 1 |
| `install languages kotln` | ``Couldn't install `kotln`. Use a built-in language (`bash`, `c`, …) or a `codeLanguages` key that sets `tools`.`` | 2 |

### Pins

Windows x64, macOS arm64, Linux x64, and Linux arm64 (glibc).

- Python from python-build-standalone, and PHP from static-php.
- Go from go.dev, Temurin JDK 21, and Kotlin from JetBrains.
- .NET SDK 10, and PowerShell (not on Windows, which has one).
- Ruby from `jdx/ruby` (not on Windows).
- Zig for C and C++, and Rust from rust-lang.org.

TypeScript uses the Node running Doc Detective. JavaScript uses `node` from
`PATH`, and the Node running Doc Detective under `managed`. A `tools` entry
for JavaScript, such as `node@20`, puts mise's Node first instead.

Rust links without a system linker on Windows (the GNU target with
`rust-mingw`) and Linux (the musl target with `rust-lld`). On macOS it uses
the system `cc`.

A weekly workflow, `.github/workflows/toolchain-pins.yml`, runs
`scripts/pin-toolchain.cjs`, which moves each pin to the newest release in its
major line and opens one PR.

### Docker images

Both images run `doc-detective install languages --yes` in a layer of its
own, so every built-in language runs with no download. The toolchains live in
the image's cache, not on `PATH`. A `runShell` step that calls one lists it in
`requires`, which covers the commands above, so not `rustc` on Linux. On Linux the layer adds about 3.2 GB, or about 1.3 GB compressed.
A container test runs every language with no network.

### Consequences

* Good, because a step in any built-in language runs with no setup.
* Good, because the Docker images, CI, and laptops share one set of versions.
* Bad, because the first step in a language waits for a download of up to
  about 230 MB.
* Bad, because pins need upkeep, which the weekly workflow covers.
* Bad, because mise's checks vary by tool. Pins come first for that reason.

### Confirmation

Unit tests with injected downloads and spawns cover every branch. The
`toolchains` fixture bundle runs every language with `codeToolchains:
"managed"` on Ubuntu, Windows, and macOS.

## Pros and Cons of the Options

### Pins first, mise second

* Good, because the common path is ours and checksummed.
* Bad, because two install paths to maintain.

### Pins only

* Good, because one install path.
* Bad, because no Ruby on Windows, no Intel Macs, and no custom languages.

### mise only

* Good, because one tool covers hundreds of languages.
* Bad, because it compiles PHP from source on macOS and Linux, and its checks
  vary by tool.

### No downloads

* Good, because nothing to maintain.
* Bad, because most steps in new languages fail on a fresh machine.
