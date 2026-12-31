---
status: proposed
date: 2026-12-20
decision-makers: hawkeyexl
---

# Run Jupyter notebooks as specs, in one IPython or Python process

## Context and Problem Statement

Jupyter notebooks (`.ipynb`) are documentation that runs. Their code cells hold the commands a
reader copies, and their saved outputs show what the reader should see. Doc Detective couldn't read
them. A notebook's JSON isn't a spec. Its code cells also can't each run as a one-shot program,
because a cell uses the names earlier cells defined.

A spike against 5.20.0 (issue #1298) prototyped a translator and an IPython mode for the live-shell
surface ([ADR 01265](01265-run-commands-in-a-live-shell-surface.md)). Text output matched a real Jupyter
kernel on all 18 code cells compared, and a stale saved output failed at the right cell.

How does a `.ipynb` file become a spec, what do its saved outputs check, and what does the
translator do with what it can't run?

## Decision Drivers

- **Nothing dropped silently.** A cell the runner can't run stops translation with the cell and the
  reason. An output it can't check is listed.
- **One process.** Cells share state, as in a kernel, so they run in one long-lived interpreter.
- **Reuse the runner.** `startSurface`, `runCode` with `surface`, `stdio`, `exitCodes`, and
  `closeSurface` already exist.
- **Exact source locations.** A failing step points at the line of the `.ipynb` file that holds it.
- **Safe by default.** Notebook code is arbitrary code, like a Markdown `runCode` block.
- **No new dependency.** The reader parses the JSON itself, so nothing drops metadata, tags, raw
  cells, saved outputs, or cell IDs, as nbconvert and jupytext each do.

## Considered Options

- **A. A translator, like Arazzo ([ADR 01298](01298-run-arazzo-documents-as-specs.md)).** A `.ipynb`
  input translates to one spec with one test, and the steps run in an `ipython` live shell.
- **B. A detection-based file type, like Gherkin ([ADR 01235](01235-built-in-gherkin-file-type.md)).**
  The parser emits nodes, and markup definitions turn code cells into steps.
- **C. Run the notebook through `nbclient` or `nbval`.** One step runs the whole notebook.

Which interpreter runs the cells is a second choice:

- **D. IPython only.** A machine without `ipython` on `PATH` can't run a notebook.
- **E. IPython, else plain Python.** Without IPython, cells run in an interactive `python3` or
  `python` with a kernel's last-expression rule, and cells with IPython syntax fail.

## Decision Outcome

Chosen options: **A**, `notebookToSpec()` in `src/core/portable/notebook.ts`, reading the file with
`parseNotebook()` in `src/common/src/detect/notebook.ts`, and **E**, a plain-Python fallback.

### Which Python runs the cells

Detection probes `ipython`, then `python3`, then `python` with `--version`, once per run, on the
first notebook, and passes the first that answers to the translator as `interpreter`. Doc Detective
never installs IPython or Python.

| Found | Start step | Notes |
|---|---|---|
| `ipython` | `startSurface` `ipython --HistoryManager.enabled=False` | Cells run with `run_cell`, magics and all. |
| `python3` or `python` | `startSurface` `<python> -i -q -u` | Detection logs that IPython isn't on `PATH`. |
| None | `runShell` `exit 1`, described ``Couldn't find `ipython`, `python3`, or `python` on `PATH`, so the notebook's cells can't run. …`` | A background process that can't start still passes `startSurface`, so the start step fails this way instead, and names what it looked for. |

In plain Python, each cell runs in the session's globals, so state carries over. The driver parses
the cell with `ast`. When the last statement is an expression, it runs the rest, evaluates that
expression, and prints its `repr()` unless it's `None`, as a kernel's `execute_result` does. An
exception, `SystemExit` included, prints its traceback on stderr and exits the step with code 1, and
Python keeps running. `runCode` checks each cell before running it. A line that starts with `%` or `!` fails the cell:
``Couldn't run the code in `<surface>`, because line <n> uses IPython syntax (a `%` magic or a `!` command), and `<surface>` runs plain Python. Install IPython (`pip install ipython`) to run it.``
The check lives in the runner, not the translator, so it applies to any `python -i` surface.
Plain `repr()` and IPython's pretty printer differ for long lists and nested dictionaries.

### Input

A `.ipynb` file under `--input` translates to a spec when detection reads it, the way an Arazzo
document does. No config names it, and `.ipynb` joins the extensions detection always accepts. A
notebook that can't translate is skipped as an invalid spec, with the translator's reasons, and
fails a strict run. Jupyter's `.ipynb_checkpoints` folders, which hold a copy of each notebook, are never
searched, like `node_modules`.

### The reader

`parseNotebook(text)` parses the JSON once for values and once for spans. Each cell record has
`cellIndex`, `cellId` (`id`, else Colab's `metadata.id`), `cellType`, and the decoded `source`. It
also has the cell's `start` and `end` offsets in the file, and the `line` of its first source
character. `offsets` holds the file offset of each decoded source character. A source split into a list of lines
decodes as one string. The offset map is what places a step found inside a JSON-escaped string on
the right line. `\n` and `\"` are two characters in the file and one in the source.

### One notebook, one test

| Notebook | Step |
|---|---|
| Start | `startSurface` `{ process, name: "notebook-<name>-<hash>" }`, `unsafe: true`, as above |
| Each code cell | `runCode` `{ language: "python", code, surface }`, `unsafe: true`, `location` on the cell's source |
| End | `closeSurface` on the same surface |

The `testId` is the file's name without `.ipynb`. Surfaces are run-wide. So the surface's name holds the file's name and a hash of its path. Two notebooks running at once each get their own process. Two contexts of one notebook running at once would share a name. The code marks that limit with a `ponytail:` comment. `unsafe: true` means a notebook's code runs only
with `allowUnsafeSteps` (`--allow-unsafe`). Otherwise its steps are SKIPPED, as a Markdown
`runCode` block's are. `closeSurface` isn't unsafe: closing a surface that never started passes.

### Saved outputs become checks

- `stream` outputs named `stdout`, and `execute_result` and `display_data` outputs whose only data
  is `text/plain`, join in order into the cell's expected stdout. With no stdout, `stderr` streams
  are the expected text. Trailing whitespace is dropped.
- One line becomes a plain `stdio` substring. More lines become a `stdio` regex with each character
  escaped and each newline matching `\r?\n`, since Windows prints CRLF. Text that would itself read
  as a regex (`/…/`) is escaped too.
- An `error` output, or the `nbval-raises-exception` tag, sets `exitCodes: [1]`.
- The `nbval-ignore-output` tag drops the `stdio` check. The exit code still counts.
- The `doc-detective-ignore`, `nbval-skip`, and `skip-execution` tags drop the cell.

### Rich outputs run but aren't checked

An `execute_result` or `display_data` output with data other than `text/plain` (an HTML table, an
image) isn't checked. In its place, the expected text matches anything (`[\s\S]*`), so the text
around it is still checked in order. The translator returns a note for each, such as
``Cell 2 has an `image/png` output that runs but isn't checked.``, and detection logs each note.

### What stops translation

Translation collects every problem and throws one `NotebookTranslationError` that lists them:

- A kernel that isn't Python (`kernelspec.language` or `language_info.name`), such as R or Julia.
- A cell that calls `input()` or `getpass()`. The cell would read the next command from IPython's
  stdin.
- A cell that imports `ipywidgets`, or has a saved widget output.
- A statement that isn't a JSON or YAML object.

### Statements

| Container | Effect |
|---|---|
| Notebook metadata `"doc-detective": {"test": {…}}` | Merges into the test. The author's keys win. |
| Cell metadata `"doc-detective": {"step": {…} or […]}` | Steps that run after the cell. |
| Cell metadata `"doc-detective": {"test": {…}}` | Merges into the test. |
| A raw cell whose text is a `step` or `test` statement | A step, or test settings. Other raw text is ignored. |
| A Markdown cell's HTML comment, `<!-- step {…} -->` or `<!-- test {…} -->` | A step on the comment's line, or test settings. Read with `parseMarkdown`. |

A metadata step always runs after its cell. There's no `stepAfter` or "before" form.

### The `ipython` and `python` live-shell kinds

- `shellKind()` returns `ipython` for `ipython`, `ipython3`, and `python`, `python3`, or `py` with
  `-m IPython`. It returns `python` for `python`, `python3`, or `py` with an `-i` flag. A bare
  `python` stays a program, not a shell.
- The line written to IPython's stdin prints the split start markers. It runs the step's file with
  `get_ipython().run_cell(source, store_history=False)`, and prints the end markers, with exit code
  0 when the cell succeeded and 1 when it raised. While the cell runs, the display hook's
  `Out[n]:` prompt is turned off, so a result prints as the notebook saved it.
- For `python`, the same line runs the plain-Python driver above, between the same markers.
- `workingDirectory` changes the process's folder with `os.chdir`, and it stays, as `cd` stays in bash.
- `runCode` steps with `language: "python"` run inside the surface, so names, imports, and magics
  stay for later steps. A `runShell` step, or another language, in an IPython or Python surface fails:
  ``Couldn't run the command in `ipython`, because an IPython surface runs only `runCode` steps whose `language` is `python`.``
- The test's `requires` variables aren't set inside Python yet.

### Consequences

- Good: a notebook under `--input` runs cell by cell, with a cell's saved output as its check, and
  a stale output fails at its cell.
- Good: steps can live in cell metadata, which readers don't see and nbstripout and jupytext keep.
- Good: no new dependency in Doc Detective. A notebook runs wherever Python 3 is on `PATH`, CI runners included. IPython adds magics.
- Bad: plain Python's `repr()` can differ from IPython's pretty-printed output. A notebook saved in Jupyter can then fail on plain Python where IPython passes.
- Bad: rich outputs aren't checked.
- Bad: Python kernels only.
- Bad: every repository with notebooks now detects them. Their steps are SKIPPED until the run
  allows unsafe steps.
- Neutral: `cellId` and `cellIndex` are on the reader's records and in step descriptions, but not
  in results. That waits on an anchor field in `step.location`.

### Confirmation

- `test/notebook.test.js` covers the translator's steps, checks, tags, statements, notes, errors,
  and interpreters, the `ipython` and `python` kinds and their lines, and the IPython-syntax check.
  Where IPython or Python is on `PATH`, cells run live and a notebook runs through the CLI, on plain
  Python with IPython hidden from `PATH` too. `src/common/test/notebook.test.js` covers the reader.
- `test/core-artifacts/jupyter/` runs notebooks through the real runner on plain Python, which every
  CI runner has. The magic cases are gated on which interpreter is installed, and land SKIPPED
  where it isn't.

## Pros and Cons of the Options

### A. A translator

- Good: nothing about notebooks reaches `parseContent` or the markup definitions.
- Good: one rule per output type, easy to read in one file.
- Bad: a notebook can't use markup detection on its Markdown cells.

### B. A detection-based file type

- Good: Markdown cells could use the Markdown markup.
- Bad: a cell's outputs and tags have no selector kind, and test boundaries would be synthetic.

### C. nbclient or nbval

- Good: exact kernel semantics.
- Bad: a Python dependency, one step for the whole notebook, and no per-cell locations or statements.

### D. IPython only

- Good: one runner path, with Jupyter's display rules.
- Bad: CI runners and many machines have Python but not IPython, so notebooks wouldn't run there.

### E. IPython, else plain Python

- Good: runs wherever Python 3 is, and a magic cell fails with the reason instead of being skipped.
- Bad: a second driver, and `repr()` differs from IPython's pretty printer for some values.

## More Information

Issue #1298 holds the spike's results and the open questions. This ADR answers them conservatively:
translator only, no `stepAfter`, and skip tags honored. Rich outputs are listed and not checked,
kernels are Python only, and remote stores are out of scope.
