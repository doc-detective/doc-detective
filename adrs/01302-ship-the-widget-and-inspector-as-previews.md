---
status: accepted
date: 2026-12-16
decision-makers: hawkeyexl
---

# Ship the browser widget and `inspect` as previews

## Context and Problem Statement

The `<doc-detective-run>` widget ([ADR 01299](01299-embeddable-web-widget-and-portable-core.md)) and
`doc-detective inspect` ([ADR 01284](01284-inspect-opens-and-continues-existing-tests.md)) are new.
Their interfaces will change as people use them. Under semantic versioning, each incompatible change
would force a major release of the whole package, including the parts that didn't change.

How can both keep changing without a major release for each change, and without surprising the people
who use them?

## Decision Drivers

- The widget and the inspector can change quickly.
- A major version keeps its meaning for the rest of Doc Detective.
- Nobody adopts a preview without being told it is one.
- The specs people write and save stay covered by semantic versioning.

## Considered Options

- **A. Label both as previews, and exempt their interfaces from the major-version rule** (chosen).
- **B. Treat both as stable.**
- **C. Publish them as separate packages with their own `0.x` versions.**

## Decision Outcome

Chosen option: **A**.

### What the preview covers

| Surface | In preview: can change in any minor release |
|---|---|
| Widget | The `doc-detective/widget` export and the files in `dist/widget/`, the `<doc-detective-run>` element's attributes, content, events, and styling hooks, and what it shows. |
| Inspector | The `inspect` command, its flags, messages, and `--json` output, the Recorder window, and the `--stdio` protocol. |

The preview doesn't cover the spec format, the config, `run` and the other commands, reports, or
running Arazzo and OpenAPI documents with `run`. A spec that `inspect` saved, or that a widget embeds,
is an ordinary spec and keeps its semantic-versioning promise.

### Releasing a breaking change to a preview

- Commit it as `feat:`, or as `fix:` for a fix. Don't add `!` or a `BREAKING CHANGE:` footer, because
  either one cuts a major release.
- Say what changed and what to do about it in the commit body, the ADR, and the docs changelog.
- The deprecated-alias rule for renames (`CLAUDE.md`, "Plans and interfaces", rule 5) doesn't apply.
- If the commit also breaks something outside the preview, it's a breaking change as usual.

### What users see

No flag, config key, or runtime warning is added, and no output changes except help.

- `doc-detective --help` and `doc-detective inspect --help` start the command's description with
  `(Preview)`:

  ```text
  $ doc-detective inspect --help
  Usage: doc-detective inspect [options] [url]

  (Preview) Open a test or build one, run it or step through it, and record new steps from clicks and
  typing on a web page or in an app. Its flags, output, and `--stdio` protocol can change in any minor
  release.
  ```

- Three docs pages say the feature is in preview and can change in a minor release: the `inspect` CLI
  reference, "Record a test", and "Embed a runnable API procedure in your docs".
- The widget page tells site owners to pin an exact version.

Leaving preview takes an ADR that supersedes this one.

### Consequences

- Good, because both interfaces can improve without a major release.
- Good, because the label is where people decide to use the feature: help and the docs.
- Bad, because a site that loads the widget from `@latest` or a version range can break on a minor
  release. The docs say to pin an exact version.
- Bad, because an agent built on `--stdio` has to follow minor releases.
- Neutral, because semantic-release can't tell a preview from a stable surface. Reviewers check the
  commit type.

### Confirmation

`test/recorder-command.test.js` checks that `inspect`'s description is marked as a preview and says
that it can change in a minor release. The CLI reference is generated from that description.

## Pros and Cons of the Options

### A. Label both as previews

- Good, because it costs a label and a rule, and no build or release work.
- Bad, because the package's version number alone doesn't show that a preview broke.

### B. Treat both as stable

- Good, because adopters get the strongest promise.
- Bad, because each early correction forces a major release or a deprecated alias.

### C. Separate packages

- Good, because the version number carries the promise.
- Bad, because `inspect` is a command of the CLI, and the widget shares the CLI's core and its
  lockstep version.
