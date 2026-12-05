---
status: accepted
date: 2026-12-03
decision-makers: hawkeyexl
---

# Set a file input with an `upload` action

## Context and Problem Statement

A documented procedure that says "choose a file" can't be tested
([#957](https://github.com/doc-detective/doc-detective/issues/957)). `type` clicks the element before
it types, and WebDriver refuses to click a file input. How should a step choose a file?

## Decision Drivers

* The step runs without the operating system's file dialog, which WebDriver can't control.
* Paths resolve like every other spec `path`.
* Hidden inputs work, because most designs hide the input behind a styled label.

## Considered Options

* **A. A new `upload` action** (chosen).
* **B. File paths in `type.keys`.**
* **C. An `upload` field on `find` and `click`.**

## Decision Outcome

Chosen option: **A**.

### Interface

Before, no spec could set a file input. After:

```json
{ "upload": { "selector": "#avatar", "path": "avatar.png" } }
{ "upload": { "elementText": "Choose files", "path": ["a.pdf", "b.pdf"] } }
```

| Key | Type | Default | Required | Effect |
|---|---|---|---|---|
| `path` | string, or a non-empty array of strings | none | yes | The file or files to set. Relative paths resolve like other spec paths (`relativePathBase`) |
| `selector`, `elementText`, `elementId`, `elementTestId`, `elementClass`, `elementAttribute`, `elementAria` | as in `find` | none | at least one | Finds the file input or its `<label>`. All set fields must match |
| `timeout` | integer, 0 or more | `5000` | no | Milliseconds to wait for the element. `0` checks once |
| `surface` | as in `click` | the active surface | no | The browser window or tab to use |

* There's no string shorthand, because one string can't name both the element and the file.
* `elementImage` isn't accepted, because a picture can't identify an input.
* A button that opens the dialog from a script isn't linked to its input, so the spec targets the input.
* The files replace any that the input already holds.

No config key, flag, or environment variable changes. No exported function changes.
`doc-detective-common` gains the `upload_v3` schema and type.

### Messages

A FAIL makes the run exit `1`. A run where every spec is skipped exits `2`
([ADR 01146](01146-cli-v5-contract.md)).

| Case | Status | Message |
|---|---|---|
| One file | PASS | ``Uploaded `/abs/avatar.png`.`` |
| Several files | PASS | `Uploaded 2 files.` |
| File missing | FAIL | ``Couldn't upload `/abs/avatar.png`: the file doesn't exist.`` |
| File can't be checked, such as in a folder you can't open | FAIL | ``Couldn't upload `/abs/avatar.png`: the file can't be read.`` |
| Path is a folder | FAIL | ``Couldn't upload `/abs/dir`: it's a folder.`` |
| Not a file input or its label | FAIL | ``Couldn't upload: the element isn't a file input. Set `selector` to the `<input type="file">`.`` |
| Several files, single-file input | FAIL | ``Couldn't upload 2 files: the file input accepts one. Set `path` to one file.`` |
| Element not found | FAIL | The message `find` gives |
| The browser rejects the files | FAIL | `Couldn't upload: <the driver's message>.` |
| App or process surface | FAIL | ``Couldn't upload: `upload` works only in a browser.`` |
| Mobile browser | SKIPPED | ``Skipped: `upload` can't run in a mobile browser.`` |
| `type` targets a file input | FAIL | ``Couldn't type into a file input. Use `upload` to set its file.`` This replaces the driver's raw error |

### Output

The step result has `outputs.found` (boolean) and `outputs.files` (absolute paths, in order):

```json
{
  "status": "PASS",
  "description": "Uploaded `/abs/avatar.png`.",
  "outputs": { "found": true, "files": ["/abs/avatar.png"] }
}
```

### Invocation ladder

```text
$ doc-detective -i upload.spec.json                     # minimal; the step passes, exit 0
$ doc-detective run upload.spec.json --test avatar      # one test, exit 0
$ doc-detective run upload.spec.json --json             # results, with outputs.files, on stdout
$ doc-detective run upload.spec.json other.spec.json --test avatar,nested --concurrent-runners 2 --output-dir out --reporters json,html

$ doc-detective validate no-path.spec.json              # exit 1
Couldn't validate `/abs/no-path.spec.json`.
  tests[0].steps[0].upload: missing required key 'path'.
Checked 1 file: 0 valid, 1 invalid.

$ doc-detective run no-path.spec.json                   # exit 2
Error: Invalid test specifications, so nothing ran:
no-path.spec.json
tests[0].steps[0].upload: missing required key 'path'.
Fix them, or skip them with `--no-exit-on-fail` or `exitOnFail: false`.
```

### Consequences

* Good, because upload procedures run unattended in desktop browsers.
* Good, because a hidden input works, directly or through its label.
* Bad, because a drop zone with no file input isn't covered.
* Bad, because mobile browsers skip the step. The file would have to be on the device first.

### Confirmation

* `test/upload.test.js` checks each message against a fake driver, and `src/common/test/` checks the schema.
* `test/core-artifacts/interactions/upload.spec.json` covers each `path` shape and each way to find the
  input, in real browsers.
* `test/core-artifacts/mobile-web-android/` asserts the SKIPPED result on a device.

## Pros and Cons of the Options

### A. A new `upload` action

* Good, because the step says what the reader does, and `path` resolves like every other path.
* Bad, because it's one more action to learn.

### B. File paths in `type.keys`

* Good, because it adds no new name. WebDriver itself sends keys to a file input.
* Bad, because keys aren't paths, so they wouldn't resolve against the spec, and `$...$` key tokens would
  collide with file names.

### C. An `upload` field on `find` and `click`

* Good, because it reuses the finding fields.
* Bad, because it adds another effect to actions that already have several.
