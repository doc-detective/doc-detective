---
status: accepted
date: 2026-12-12
decision-makers: hawkeyexl
---

# `inspect` replaces `record`: open, run, step through, and extend existing tests

## Context and Problem Statement

ADR 01281 merged `inspect` into `record`, so one command builds a test. The Inspector window
already does more than record: it edits steps, picks elements, and tries steps. It should also
open a test that exists, run it or step through it, pause where the person likes, and add steps
at that point. Debugging a failing test is the same job: run to the failure, fix the step, and go
on. "Record" names one of those jobs.

A person can't reopen a test today. `record` always starts from an empty test, `--output` refuses a
file that exists, and new steps always go at the end. Agents drive the same session over
`--stdio`, and native apps are a primary surface, so all of this has to work for both from the
start.

`record` hasn't reached `main`. It ships only on the `feat/recorder` dist-tag, so renaming it
needs no deprecated alias (CLAUDE.md, rule 5).

## Decision Drivers

- The command's name covers what it does: build, edit, run, step through, and debug tests.
- Opening a test runs nothing until the person or agent says so.
- New steps land where the person is in the procedure, not always at the end.
- One model for the window, the terminal, apps (`--app`), and agents (`--stdio`).
- A flag that `run` also has means the same thing here (CLAUDE.md, rule 1).
- Opening and saving a file never loses what's in it: other tests, spec fields, and untouched
  steps.

## Considered Options

1. Keep `record`, and add `--input`.
2. Rename to `inspect`, and add `--input`, run control, and insertion at the current point.
3. Rename to `inspector`, with the same features.

## Decision Outcome

Chosen option: **2, `inspect`**. It's a verb like the other commands (`run`, `install`,
`debug`). The window stays "the Inspector".

### The rename

- `doc-detective inspect [url]` takes every flag `record` takes today, with the same values and
  behavior, plus `--input` and `--test` below.
- `record` is removed with no alias. Typing it prints
  `error: unknown command 'record'. (Did you mean inspect?)` and exits 2. The hint `inspect` gave
  after ADR 01281 goes away.
- Messages that start `Couldn't start recording:` keep their wording, because they're about
  starting a recording.
- Renamed with it: the CLI reference, the "Record a test" page's commands, the feature fixtures
  under `test/core-artifacts/cli/`, and the extension README. The agent-tools skill
  `doc-detective-record` (agent-tools PR 159) becomes `doc-detective-inspect` in its own PR, which
  also teaches the new operations.

### Flags

| Flag | Value | Default | Effect |
|---|---|---|---|
| `-i, --input <file>` | One spec file: `.json`, `.yaml`, or `.yml` | none | Opens the spec. Nothing runs until asked. |
| `-t, --test <testId>` | One `testId` from the spec | none | Opens that test. Without it, a spec with one test opens it, and a spec with several asks which one (below). Needs `--input`. |
| `-o, --output <file>` | A file | The `--input` file, else `recording.spec.json` | With `--input` and no `--output`, saving overwrites the opened file. Any other file must not exist yet, as today. |

`--input` works with a URL, `--app` (with `--device` and `--platform`), `--stdio`, `--yes`,
`--no-editor`, and `--replay`.

### What opens

- **A URL, or nothing:** Chrome opens, on the URL or on a blank page, as `record` does today.
  With `--input`, a URL navigates there first and adds no `goTo` step, because the test has its
  own. In the window and the terminal, the page's own load isn't recorded either.
- **A `goTo` that names no surface opens Chrome when no browser is open**, as a URL argument does.
  An agent that opens a test with `--input` and no URL can `run` it straight away. The step is kept
  as written.
- **`--app`:** the app starts, as `record --app` does today. With `--input`, the `startSurface`
  step `--app` would add isn't added, because the test has its own.
- **The test's own `startSurface` for that app counts as already run.** Running it again would
  fail: ``An app surface named "charmap" is already open. Pass a distinct startSurface.name.`` So
  an opening step (below) that starts the surface `--app` started is marked passed (✓) and never
  runs. It starts that surface when these match. Its `app` is the same as `--app`'s. Its surface
  name (`name`, else the name `startSurface` gives the app) is the name `--app`'s surface got. The
  `device` it gives, if any, names the same platform and device name as `--platform` and `--device`. A
  `startSurface` for any other app, or one that isn't an opening step, runs as usual.
  - **The window:** the opening run marks it ✓ and goes on from the step after it, so a test that
    starts `startSurface`, `find` opens on "Opened the test. Paused before step 2."
  - **The terminal** (`--yes`, `--no-editor`): the run to the end skips it.
  - **`--stdio`:** nothing runs on open, but when the test starts with such a step, `ready`
    and `steps` already show it passed and the step after it as next:
    `"next":1,"results":{"0":"pass"}`. `run` and `step` go on from there. A
    matching opening step after another opening step, such as after a `goTo`, is marked passed
    when the run reaches it.
- The window lists the chosen test's steps. The spec's other tests are kept, and saved as they
  were read.
- **Opening steps run on open.** When the chosen test starts with `goTo` or `startSurface` steps,
  those steps run as soon as the test opens. The page or app is then where the test begins. A run is
  then underway, paused before the first other step: "Opened the test. Paused before step 2." A
  test that starts with any other step runs nothing on open. If an opening step fails, the run
  pauses on it with its message, as any failure does.
- **Over `--stdio`, nothing runs on open.** The agent reads the test in `ready` and chooses: `run`,
  `run` with `to`, `step`, or nothing (below).

### Choosing a test

When the spec has several tests and `--test` isn't given:

- **The window** opens on a chooser, "Which test?", listing each test's `testId` (or "Test 2"
  when it has none), its description, and its step count. A **Test** menu in the header switches
  tests later, and steps already added stay in the test they were added to.
- **The terminal** (`--no-editor` or `--yes`, in a TTY) asks with a list.
- **No TTY** fails with the usage error below.
- **`--stdio`** opens with no test chosen, and the agent sends `use` (below).

### Run control

A test has a **next step**: the step that runs next. It starts at step 1, or in the window at
the first step after the opening steps.

| Control | Window | Effect |
|---|---|---|
| Run | **Run** (**Continue** while paused) | Runs from the next step until a breakpoint, a failure, or the end. |
| Step | **Step** | Runs the next step only, then pauses. |
| Pause | **Pause** | Finishes the step that's running, then pauses. |
| Stop | **Stop** | Ends the run. The next step goes back to step 1. The page or app stays as it is. |
| Run to here | A row's **⋯** menu | Runs from the next step up to this row, then pauses before it. |
| Run from here | A row's **⋯** menu | Makes this row the next step, without running anything. |
| Breakpoint | Click a row's number | Pauses before this step. A red dot marks it. |

- Steps run as **Try it** runs one, in the recording browser or app. Clicks and typing a step
  causes aren't recorded. In the window, run control lives in the page. It sends each step to the
  CLI one at a time, through Try it's own request. That's `/api/run`, or the session's `do` with
  `"add":false` for an app. The window therefore needs no other endpoint, and the run's state never
  drifts from the list the person edits.
- Each row that ran shows ✓ or ✕. The next step's row shows **Next**.
- A step that fails pauses the run on it, and the footer reads "Couldn't run step 3. <the
  runner's message>". The person can edit the step and **Step** to retry it, or **Run from here**
  on a later row to skip it.
- Run control works the same on a test built from scratch.
- Without the window (`--no-editor` or `--yes`), there's no one to step. With `--input`, the
  test's steps run to the end first, then recording starts and new steps go at the end. A step
  that fails ends the command with exit 1, and nothing is saved.

### Where new steps go

Steps from recording, **Run and add**, and **+ Add a step** go to the **insertion point**:

1. **During a run**: before the next step, so right after the last step that ran. A run lasts
   from the first Run, Step, or Run to here until it reaches the end or Stop. A recorded step has already
   happened on the page, so the next step stays the one after it.
2. **Otherwise, with a step open in the list:** after that step.
3. **Otherwise:** at the end.

The "step being recorded" row shows at the insertion point. The footer tip says where steps go:
"New steps go after step 4." or "New steps go at the end." ("New steps go before step 1." when
the next step is the first.) A step that lands while a run is paused clears "Paused before step
3.", which would then name the wrong step, so the tip shows instead. Errors stay.

### `<dd-test-editor>`

The editor draws run state that its host sets, and asks the host to run:

- **`debug`** (property): `{ next, running, breakpoints, results }`. `next` is the next step's
  index, or `null` when no run is underway. `results` maps step indexes to `"pass"` or `"fail"`.
  Unset, the editor shows no run controls, as in the extension and Online today.
- **`runrequest`** (event): `{ action, index }`, where `action` is `run`, `step`, `pause`, `stop`,
  `runTo`, `runFrom`, or `breakpoint`.
- **`addStep(step, test, { open, at })`**: `at` is an index. Without it, the step goes to the
  insertion point above.
- **`test`** (property): the index of the test the list shows. The others stay in `spec`.

### The agent protocol (`--stdio`)

`ready` gains the spec's tests: `{"event":"ready","tests":[{"testId":"cart","description":"…","steps":5}],"test":"cart"}`.
`test` is `null` when the agent must choose. When the chosen test starts with the `--app`
surface's own `startSurface`, `ready` also carries `next` and `results`, as `steps` does. That
step shows passed. Otherwise nothing has run. The agent can read the steps with
`steps`. Then it can run the whole test, run to a step, step through it one step at a time, or add steps
without running any. Every run control the window has, an agent has too. New and changed
operations:

| Request | Effect and result |
|---|---|
| `{"op":"use","test":"cart"}` | Chooses the test that run control and `do` work on, and runs nothing. Returns the test's `steps`. |
| `{"op":"run"}` | Runs from the next step until a breakpoint, a failure, or the end. Returns `status` (`"paused"`, `"failed"`, or `"done"`), `next`, and `ran`: `[{ "index", "status", "message"? }]`, plus `url` and `title` on a page. |
| `{"op":"run","to":5}` | Runs up to step index 5, and pauses before it. Same result. |
| `{"op":"step"}` | Runs the next step only. Same result. |
| `{"op":"seek","index":0}` | Makes `index` the next step without running anything. `{"op":"seek","index":null}` ends the run, as **Stop** does. |
| `{"op":"breakpoints","set":[2,5]}` | Replaces the breakpoints. Returns them. |
| `{"op":"edit","index":2,"step":{…}}` | Replaces a step. |
| `{"op":"remove","index":2}` | Deletes a step. |
| `{"op":"start","surface":{…},"add":false}` | Starts the surface without keeping its `startSurface` step, as `--app` does with `--input`. Without `"add":false`, the step is kept, as today. From then on, an opening `startSurface` step that starts the same surface counts as already run (see "What opens"). `steps` shows it passed, and `run` and `step` don't run it. |
| `{"op":"do","step":{…},"at":3}` | As today. A kept step goes to `at`, or else to the insertion point. Agents have no open step, so during a run that's before the next step, and otherwise at the end. Returns its `index`. |
| `{"op":"steps"}` | As today, plus `test`, `next`, `breakpoints`, and `results`. |
| `{"op":"save"}` | As today. Writes the whole spec to `--output`, which defaults to `--input`. |

Indexes are zero-based, as `do` returns them. An operation that needs a test before `use`
fails: ``Couldn't run `run`: choose a test first with `use`.`` A bad index fails:
``Couldn't run `edit`: the test has no step 9.``. Both leave the session open.

### Saving

**Save test** (or `save`, or the end of a terminal run) writes the whole spec. That's every test and spec
field as read, with the edited tests' steps. A `.json` file is written as JSON, and a `.yaml` or
`.yml` file as YAML. YAML comments aren't kept.

The save line names the new steps:

```text
Saved 7 steps to `/abs/checkout.spec.json`, 2 of them new. Run them with `npx doc-detective run /abs/checkout.spec.json`.
```

With `--json`, and in the `save` result, the output gains `added`:
`{"output":"/abs/checkout.spec.json","steps":7,"added":2,"variables":[]}`. Without `--input`,
`added` equals `steps`.

### Messages

| When | stderr | Exit |
|---|---|---|
| `--test` without `--input` | ``Couldn't start recording: `--test` needs `--input`.`` | 2 |
| `--input` isn't `.json`, `.yaml`, or `.yml` | ``Couldn't open `/abs/doc.md`: `--input` takes a spec file (.json, .yaml, or .yml).`` | 2 |
| Several tests, no `--test`, no TTY and no window | ``Couldn't choose a test: `/abs/docs.spec.json` has 3. Pick one with `--test`: `login`, `cart`, `pay`.`` | 2 |
| `--test` names no test | ``Couldn't find test `ship` in `/abs/docs.spec.json`. Its tests are `login`, `cart`, `pay`.`` | 2 |
| The file is missing | ``Couldn't open `/abs/checkout.spec.json`: the file doesn't exist.`` | 1 |
| It doesn't parse | ``Couldn't open `/abs/checkout.spec.json`: it isn't valid JSON.`` (or YAML) | 1 |
| It isn't a valid spec | ``Couldn't open `/abs/checkout.spec.json`: it isn't a valid spec. <the first problem, as the editor words it>`` | 1 |
| A step fails with no window | ``Couldn't run step 3 of `cart`. <the runner's message> Nothing was saved.`` | 1 |
| `--output` exists and isn't the input | ``Couldn't save the recording: `/abs/out.spec.json` already exists. Choose another file with `--output`.`` (as today) | 2 |

Window footer messages: "Opened the test. Paused before step 2.", "Paused before step 3.", "Running step 2 of 5.", "Ran to the end.",
"Couldn't run step 3. <the runner's message>", and the insertion tip above. In the test list, a
test with no `testId` shows as "Test 2".

### Invocation ladder

```text
$ npx doc-detective inspect https://example.com
  (as `record https://example.com` today)
Saved 4 steps to `/abs/recording.spec.json`. Run them with `npx doc-detective run /abs/recording.spec.json`.

$ npx doc-detective inspect --input checkout.spec.json
  (opens the window with checkout's steps, runs its opening goTo, and pauses before step 2;
   Run, Step, and breakpoints from there; Save test overwrites the file)
Saved 7 steps to `/abs/checkout.spec.json`, 2 of them new. Run them with `npx doc-detective run /abs/checkout.spec.json`.

$ npx doc-detective inspect --input docs.spec.json
  (several tests: the window opens on "Which test?")

$ npx doc-detective inspect --input settings.spec.json --app com.android.settings --platform android --device Pixel_8
  (starts the app on the emulator; the test's steps run when asked)

$ npx doc-detective inspect --input checkout.spec.json --stdio
{"event":"ready","tests":[{"testId":"checkout","steps":5}],"test":"checkout"}
< {"id":1,"op":"run","to":3}
{"id":1,"ok":true,"result":{"status":"paused","next":3,"ran":[{"index":0,"status":"PASS"},{"index":1,"status":"PASS"},{"index":2,"status":"PASS"}],"url":"…","title":"…"}}
< {"id":2,"op":"do","step":{"find":"Order summary"}}
{"id":2,"ok":true,"result":{"status":"PASS","index":3}}
< {"id":3,"op":"save"}

$ npx doc-detective inspect https://shop.example.com --input docs.spec.json --test cart --output cart-v2.spec.json --no-editor --replay --json
  (runs `cart` to the end, records in the terminal, saves a new file, then runs it)
{"output":"/abs/cart-v2.spec.json","steps":9,"added":2,"variables":[]}

$ npx doc-detective record https://example.com
error: unknown command 'record'. (Did you mean inspect?)            exit 2

$ npx doc-detective inspect --input docs.spec.json --yes < /dev/null
Couldn't choose a test: `/abs/docs.spec.json` has 3. Pick one with `--test`: `login`, `cart`, `pay`.   exit 2

$ npx doc-detective inspect --test cart https://example.com
Couldn't start recording: `--test` needs `--input`.                 exit 2
```

### Programmatic API

`doc-detective-common/editor`: `<dd-test-editor>` gains `debug`, `test`, and `runrequest`, and
`addStep()` gains `at`, as above. `doc-detective` exports nothing new.

### Consequences

- Good: one command for building a test from scratch, extending one, and debugging one.
- Good: new steps fit where they're added, because the page or app is in the state the steps
  before them leave it in.
- Good: agents and people get the same run control, on pages and in apps.
- Neutral: `inspect --input` and `--test` take one value, while `run`'s take lists. The values are
  the same kind of thing.
- Good: a test opens on the page or app it starts on, with nothing else run.
- Neutral: Stop doesn't undo what the steps did. A test that starts with `goTo` or `startSurface`
  resets itself when run again.
- Bad: steps with side effects (an HTTP request, a shell command) run again each time.
- Bad: YAML comments are lost on save.

### Confirmation

- `test/recorder-command.test.js`: the rename, every usage error and open error, and the test prompt
  in a TTY. Also the default and explicit `--output`, a saved spec that keeps other tests and fields,
  YAML in and out, and `added`.
- `src/common/test/editor.test.js` and `test/recorder-editor-e2e.test.js`: `debug`'s rows (Next,
  ✓, ✕, breakpoints), each `runrequest`, the insertion point's three rules, and `addStep()`'s `at`.
- `test/recorder-page-e2e.test.js`: open a spec, and see its opening `goTo` run and pause before
  step 2. Open one that starts with another step, and see nothing run. Choose among several tests.
  Run to a breakpoint, Step, and Pause. Hit a failure that pauses on its step. Record while paused,
  and see the step land before the next one. Then Save.
- `test/inspect-session.test.js`: `ready` with the `--app` surface's own `startSurface` passed.
- `test/inspect-stdio.test.js`: `ready`'s tests with nothing run, even when the test opens with
  `goTo`, `use`, `run`, `run` with `to`, `step`, `seek`,
  `breakpoints`, `edit`, `remove`, `do` with and without `at` during a run, and their errors.
- Fixtures in `test/core-artifacts/cli/`: `inspect --input` on JSON and YAML, with `--test`, with
  `--output`, over `--stdio` (run, step, do, save), with `--app` on Windows and an Android emulator
  `runOn`-gated, and each usage error. All PASS or SKIPPED.
- The Inspector window, driven through a pseudo-terminal and the DevTools protocol in
  `cli/inspect-window.spec.json`. It covers an opening `goTo` that runs and pauses, Continue to a
  breakpoint, Step, and recording while paused. It also covers a failure, the "Which test?" chooser on YAML, and Save writing the
  whole spec back. `--input` with `--app` runs in the terminal on Windows, macOS, iOS, and Android,
  and in the window on Windows, each `runOn`-gated like its `inspect --app` fixture. Each opened
  test starts with its own `startSurface` for the app, which counts as already run.
- `test/recorder-command.test.js`, `test/inspect-session.test.js`, and
  `test/inspect-run-control.test.js`: an opening `startSurface` for the `--app` surface is skipped
  in the terminal and over `--stdio`, and handed to the window as already run. One for another app
  still runs.
- Docs: "Record a test" uses `inspect`, and gains "Open, run, and extend a test" for `--input`,
  `--test`, run control, and the insertion point. The CLI reference is regenerated, and the agent
  protocol in `--help` lists the new operations.
- ADR 01281's status points here for the command's name.

## Pros and Cons of the Options

### 1. Keep `record`

- Good: no rename.
- Bad: the name covers one job of several.

### 2. `inspect`

- Good: a verb like the other commands, and broad enough for editing, running, and debugging.
- Bad: it reverses ADR 01281's choice of name, and the agent-tools skill renames again.

### 3. `inspector`

- Good: names the window.
- Bad: a noun among verbs.
