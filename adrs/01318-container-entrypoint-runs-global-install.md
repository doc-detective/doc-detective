---
status: accepted
date: 2026-12-20
decision-makers: doc-detective maintainers
---

# Container entrypoint runs the image's global install, not `npx`

## Context and Problem Statement

[ADR 00059](00059-docker-base-image-contract.md) set the image entrypoint to `npx doc-detective`, with
`WORKDIR /app`, and the docs tell users to mount their project at `/app`. `npx` resolves a bin from
`node_modules/.bin` walking up from the cwd before it falls back to the global install. A mounted
project can have `doc-detective` as a dependency. The container then runs that copy, not the version
the image tag pins and pre-warmed browsers and toolchains for (#1287). That copy can also carry
native modules built for the host OS. Which version should `docker run <image>` execute?

## Decision Drivers

- The image tag is the user's version choice. The docs say so.
- Browsers, drivers, and language toolchains in the image are pinned to the installed version, and an
  offline run (`--network none`) depends on them.
- Keep `docker run <image> <flags>` passing flags straight to the CLI.

## Considered Options

- Entrypoint is the absolute path of the global install: `/usr/local/bin/doc-detective` on Linux,
  run under `tini` so signals reach node,
  `C:\Program Files\nodejs\doc-detective.cmd` on Windows.
- Entrypoint is the bare `doc-detective`, resolved from `PATH`.
- Keep `npx doc-detective`.

## Decision Outcome

Chosen option: the absolute path of the global install. Nothing in the mounted project or on `PATH`
can shadow it. It's exactly where `npm install -g` puts the bin in each base image: the
`node:24-slim` prefix is `/usr/local`. On Windows the install passes `--prefix` with the Node
directory, because the Node MSI's builtin npmrc can move the default to `%APPDATA%\npm`. The build
fails if the shim isn't there.

### Consequences

- Good, because `tini` is PID 1 on Linux, so `docker stop` and Ctrl-C reach node in every phase. Node
  as PID 1 would drop SIGTERM and SIGINT it has no handler for, which `npx` used to hide.

- Good, because the image always runs the version its tag names, with the caches built for it.
- Good, because flags still pass straight through, so no documented `docker run` command changes.
- Bad, because a user who relied on the image running their project's own `doc-detective` now gets
  the image's version. They can run their copy with `--entrypoint npx ... doc-detective`.
- Bad, because `npx` also put the project's `node_modules/.bin` on `PATH`, and `runShell` steps
  inherited it. A step that calls a project-local bin by its bare name, such as `markdownlint`, now
  fails with "command not found". Call such bins through `npx`, as in `npx markdownlint`.
- Neutral, because the doc-detective.com platform overrides the entrypoint and is unaffected.

### Confirmation

`test/container-dockerfiles.test.js` pins both entrypoints. A reproduction in `node:24-slim` (npm
11.21.3) with a global `doc-detective` and a stub `/app/node_modules/.bin/doc-detective` showed `npx
doc-detective` ran the stub, and `/usr/local/bin/doc-detective` ran the global copy.

## Pros and Cons of the Options

### Absolute path of the global install

- Good, because nothing in the cwd or `PATH` can shadow it.
- Bad, because it hardcodes each base image's global bin location. A base change that moves it fails
  at the first `docker run`, which the image smoke tests catch.

### Bare `doc-detective` from `PATH`

- Good, because it follows the global bin wherever the base puts it.
- Bad, because a Windows exec-form entrypoint isn't guaranteed to resolve a `.cmd` shim from a bare
  name. A derived image could also still change the `PATH` order.

### Keep `npx doc-detective`

- Good, because no change.
- Bad, because a mounted project's local install silently replaces the image's version.
