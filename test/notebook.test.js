// Jupyter notebooks as specs (ADR 01313): the `.ipynb` reader, the
// notebook → spec translator, the `ipython` live-shell kind, and the CLI
// input wiring.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { notebookToSpec, NotebookTranslationError } from "../dist/core/portable/notebook.js";
import { shellKind, liveShellLine } from "../dist/core/tests/liveShell.js";
import { runShell } from "../dist/core/tests/runShell.js";
import { runCode } from "../dist/core/tests/runCode.js";
import { validate } from "../dist/common/src/validate.js";
import { isBuiltInExcluded } from "../dist/core/utils.js";

const require = createRequire(import.meta.url);
const treeKill = require("tree-kill");

const code = (source, extra = {}) => ({ cell_type: "code", metadata: {}, execution_count: null, outputs: [], source, ...extra });
const md = (source, extra = {}) => ({ cell_type: "markdown", metadata: {}, source, ...extra });
const raw = (source, extra = {}) => ({ cell_type: "raw", metadata: {}, source, ...extra });
const nb = (cells, metadata = { kernelspec: { name: "python3", language: "python" } }) =>
  JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata, cells }, null, 1);
const stream = (name, text) => ({ output_type: "stream", name, text });
const result = (data) => ({ output_type: "execute_result", execution_count: 1, metadata: {}, data });

const cellSteps = (spec) => spec.tests[0].steps.filter((step) => step.runCode);

describe("Jupyter notebooks", function () {
  describe("notebookToSpec", function () {
    it("runs the code cells in one IPython surface: start, one runCode step per cell, close", function () {
      const { spec } = notebookToSpec(nb([code("x = 41"), md("Text"), code("print(x + 1)")]), { filePath: "/docs/intro.ipynb" });
      assert.equal(spec.tests.length, 1);
      const [test] = spec.tests;
      assert.equal(test.testId, "intro");
      const steps = test.steps;
      // The surface is run-wide, so each notebook's has its own name.
      const surface = steps[0].startSurface.name;
      assert.match(surface, /^notebook-intro-[0-9a-z]+$/);
      assert.notEqual(notebookToSpec(nb([code("1")]), { filePath: "/other/intro.ipynb" }).spec.tests[0].steps[0].startSurface.name, surface);
      assert.match(steps[0].startSurface.process, /^ipython\b/);
      assert.equal(steps[0].unsafe, true);
      assert.deepEqual(steps.at(-1), { description: "Stop IPython.", closeSurface: surface });
      const cells = cellSteps(spec);
      assert.deepEqual(
        cells.map((s) => s.runCode),
        [
          { language: "python", code: "x = 41", surface },
          { language: "python", code: "print(x + 1)", surface },
        ]
      );
      assert.ok(cells.every((s) => s.unsafe === true));
      assert.equal(validate({ schemaKey: "spec_v3", object: spec, addDefaults: false }).valid, true);
    });

    it("falls back to plain Python when IPython isn't installed", function () {
      for (const interpreter of ["python3", "python"]) {
        const { spec } = notebookToSpec(nb([code("x = 1")]), { filePath: "/docs/intro.ipynb", interpreter });
        const [start, cell, stop] = spec.tests[0].steps;
        assert.equal(start.startSurface.process, `${interpreter} -i -q -u`);
        assert.equal(start.description, `Start Python (\`${interpreter}\`).`);
        assert.equal(cell.runCode.surface, start.startSurface.name);
        assert.deepEqual(stop, { description: `Stop Python (\`${interpreter}\`).`, closeSurface: start.startSurface.name });
      }
    });

    it("fails the start step, naming what it looked for, when there's no Python at all", function () {
      const { spec } = notebookToSpec(nb([code("x = 1")]), { interpreter: null });
      const [start] = spec.tests[0].steps;
      assert.equal(start.unsafe, true);
      assert.equal(start.startSurface, undefined);
      assert.match(start.description, /Couldn't find `ipython`, `python3`, or `python` on `PATH`/);
      assert.deepEqual(start.runShell, { command: "exit 1", exitCodes: [0] });
    });

    it("puts each cell step on the line of the cell's source in the .ipynb file", function () {
      const text = nb([md("a"), code("x = 1"), code(["y = 2\n", "z = 3"])]);
      const { spec } = notebookToSpec(text);
      const lines = text.split("\n");
      const [first, second] = cellSteps(spec);
      assert.match(lines[first.location.line - 1], /"x = 1"/);
      assert.match(lines[second.location.line - 1], /"y = 2\\n"/);
      assert.equal(text[first.location.startIndex], "x");
    });

    it("checks saved stdout and text results, matching CRLF output too", function () {
      const { spec } = notebookToSpec(
        nb([
          code("print(1)", { outputs: [stream("stdout", "1\n")] }),
          code("print('a'); 2", { outputs: [stream("stdout", "a\n"), result({ "text/plain": "2" })] }),
          code("import sys; print('e', file=sys.stderr)", { outputs: [stream("stderr", "e\n")] }),
          code("y = 1"),
        ])
      );
      const [one, two, three, four] = cellSteps(spec);
      assert.equal(one.runCode.stdio, "1");
      assert.equal(two.runCode.stdio, "/a\\r?\\n2/");
      assert.ok(new RegExp(two.runCode.stdio.slice(1, -1)).test("a\r\n2"));
      assert.equal(three.runCode.stdio, "e");
      assert.equal(four.runCode.stdio, undefined);
    });

    it("escapes regex characters and text that would read as a regex", function () {
      const { spec } = notebookToSpec(
        nb([
          code("1", { outputs: [stream("stdout", "a.b (c)\nd*\n")] }),
          code("2", { outputs: [stream("stdout", "/usr/bin/\n")] }),
        ])
      );
      const [one, two] = cellSteps(spec);
      assert.equal(one.runCode.stdio, "/a\\.b \\(c\\)\\r?\\nd\\*/");
      assert.equal(two.runCode.stdio, "/\\/usr\\/bin\\//");
      assert.ok(new RegExp(two.runCode.stdio.slice(1, -1)).test("/usr/bin/"));
    });

    it("expects exit code 1 from a saved error or the `nbval-raises-exception` tag", function () {
      const error = { output_type: "error", ename: "ValueError", evalue: "x", traceback: [] };
      const { spec } = notebookToSpec(
        nb([
          code("raise ValueError('x')", { outputs: [error] }),
          code("1/0", { metadata: { tags: ["nbval-raises-exception"] } }),
        ])
      );
      assert.deepEqual(cellSteps(spec).map((s) => s.runCode.exitCodes), [[1], [1]]);
    });

    it("drops the check for `nbval-ignore-output`, and the cell for the skip tags", function () {
      const { spec } = notebookToSpec(
        nb([
          code("print(1)", { metadata: { tags: ["nbval-ignore-output"] }, outputs: [stream("stdout", "1\n")] }),
          code("a", { metadata: { tags: ["doc-detective-ignore"] } }),
          code("b", { metadata: { tags: ["nbval-skip"] } }),
          code("c", { metadata: { tags: ["skip-execution"] } }),
          code("d"),
        ])
      );
      assert.deepEqual(cellSteps(spec).map((s) => [s.runCode.code, s.runCode.stdio]), [["print(1)", undefined], ["d", undefined]]);
    });

    it("runs rich outputs without checking them, and lists each one", function () {
      const { spec, notes } = notebookToSpec(
        nb([
          code("df", { id: "t1", outputs: [result({ "text/plain": "  a\n0 1", "text/html": "<table/>" })] }),
          code("plot()", {
            outputs: [stream("stdout", "before\n"), { output_type: "display_data", metadata: {}, data: { "image/png": "iVBOR", "text/plain": "<Figure>" } }, stream("stdout", "after\n")],
          }),
        ])
      );
      const [table, plot] = cellSteps(spec);
      assert.equal(table.runCode.stdio, undefined);
      // The text around a rich output is still checked, in order.
      assert.equal(plot.runCode.stdio, "/before\\r?\\n[\\s\\S]*after/");
      assert.deepEqual(notes, [
        "Cell 1 (`t1`) has a `text/html` output that runs but isn't checked.",
        "Cell 2 has an `image/png` output that runs but isn't checked.",
      ]);
    });

    it("adds steps and test settings from metadata, raw cells, and Markdown comments", function () {
      const { spec } = notebookToSpec(
        nb(
          [
            md("Intro <!-- step {\"checkLink\": \"https://example.com\"} -->\n\n<!-- test {\"description\": \"From a comment\"} -->"),
            code("x = 1", { metadata: { "doc-detective": { step: { runShell: "echo after" } } } }),
            raw('step {"wait": 5}'),
            raw("\\LaTeX that isn't a statement"),
            code("y = 2", { metadata: { "doc-detective": { step: [{ wait: 1 }, { wait: 2 }], test: { detectSteps: false } } } }),
          ],
          { kernelspec: { language: "python" }, "doc-detective": { test: { testId: "custom", runOn: [{ platforms: ["linux"] }] } } }
        )
      );
      const [test] = spec.tests;
      assert.equal(test.testId, "custom");
      assert.deepEqual(test.runOn, [{ platforms: ["linux"] }]);
      assert.equal(test.description, "From a comment");
      assert.equal(test.detectSteps, false);
      const actions = test.steps.map((s) => Object.keys(s).find((k) => !["description", "unsafe", "location"].includes(k)));
      assert.deepEqual(actions, ["startSurface", "checkLink", "runCode", "runShell", "wait", "runCode", "wait", "wait", "closeSurface"]);
      // A Markdown comment's step sits on the comment's line in the .ipynb file.
      const text = nb([md("Intro <!-- step {\"checkLink\": \"https://example.com\"} -->")]);
      const link = notebookToSpec(text).spec.tests[0].steps[1];
      assert.equal(text.slice(link.location.startIndex, link.location.startIndex + 4), "<!--");
    });

    it("stops on input(), widgets, and kernels that aren't Python, naming each cell", function () {
      assert.throws(
        () =>
          notebookToSpec(
            nb([
              code("name = input('Name? ')", { id: "ask" }),
              code("import ipywidgets as w"),
              code("w", { outputs: [result({ "application/vnd.jupyter.widget-view+json": {}, "text/plain": "W" })] }),
              code('step = {"bad": }'),
              md("<!-- step {a: [} -->"),
            ])
          ),
        (error) => {
          assert.ok(error instanceof NotebookTranslationError);
          assert.match(error.message, /Cell 1 \(`ask`\) reads input with `input\(\)`/);
          assert.match(error.message, /Cell 2 uses a widget/);
          assert.match(error.message, /Cell 3 shows a widget/);
          assert.match(error.message, /Cell 5 has a `step` statement that isn't a JSON or YAML object/);
          return true;
        }
      );
      assert.throws(() => notebookToSpec(nb([code("1")], { kernelspec: { language: "R", name: "ir" } })), /runs `R`.*only Python/);
      assert.throws(() => notebookToSpec(nb([code("1")], { language_info: { name: "julia" } })), /runs `julia`/);
    });
  });

  it("never searches Jupyter's `.ipynb_checkpoints` folders, which hold copies of each notebook", function () {
    const root = path.resolve("docs");
    assert.equal(isBuiltInExcluded(root, path.join(root, ".ipynb_checkpoints", "intro-checkpoint.ipynb")), true);
    assert.equal(isBuiltInExcluded(root, path.join(root, "intro.ipynb")), false);
  });

  describe("the ipython live-shell kind", function () {
    it("recognizes IPython commands", function () {
      for (const command of ["ipython", "ipython3 --no-banner", "/venv/bin/ipython", "C:\\venv\\Scripts\\ipython.exe", "python -m IPython", "python3 -m IPython --quick", "py -m IPython"]) {
        assert.equal(shellKind(command), "ipython", command);
      }
      assert.equal(shellKind("python"), null);
      for (const command of ["python -i -q -u", "python3 -i", "/usr/bin/python3 -q -i -u", "py -i"]) assert.equal(shellKind(command), "python", command);
      assert.equal(shellKind("python -m http.server"), null);
    });

    it("runs the step's file with run_cell between split markers", function () {
      const line = liveShellLine({ kind: "ipython", nonce: "n1", file: "C:\\tmp\\command.py", workingDirectory: "/work 'dir'" });
      assert.ok(!line.includes("\n"), "one line");
      assert.ok(!line.includes("__DD_S_n1__"), "markers are split so an echo can't fake one");
      // One `exec` of a driver, so a failure still prints the end markers.
      assert.match(line, /^exec\(".*"\)$/);
      const driver = JSON.parse(line.slice(5, -1));
      assert.match(driver, /get_ipython\(\)\.run_cell\(open\("C:\/tmp\/command\.py", encoding="utf-8"\)\.read\(\), store_history=False\)/);
      assert.ok(driver.includes(`__dd_os.chdir("/work 'dir'")`));
      assert.match(driver, /finally:/);
    });

    it("runs the step's file in plain Python with the notebook's last-expression rule", function () {
      const line = liveShellLine({ kind: "python", nonce: "n2", file: "C:\\tmp\\command.py" });
      assert.match(line, /^exec\(".*"\)$/);
      assert.ok(!line.includes("__DD_S_n2__"));
      const driver = JSON.parse(line.slice(5, -1));
      assert.doesNotMatch(driver, /get_ipython/);
      assert.match(driver, /__dd_ast\.parse\(open\("C:\/tmp\/command\.py", encoding="utf-8"\)\.read\(\)/);
      assert.match(driver, /isinstance\(__dd_tree\.body\[-1\], __dd_ast\.Expr\)/);
      assert.match(driver, /print\(repr\(__dd_value\)\)/);
      assert.match(driver, /__dd_tb\.print_exc\(\)/);
    });

    it("sends ASCII only, so a path can't end the line or depend on Python's stdin encoding", function () {
      for (const kind of ["ipython", "python"]) {
        const line = liveShellLine({ kind, nonce: "n3", file: "/tmp/Zo\u00eb\u2028\u{1F600}/command.py", workingDirectory: "/w\u00f6rk" });
        assert.match(line, /^[\x20-\x7e]+$/);
        const driver = JSON.parse(line.slice(5, -1));
        // One escape per code point: Python reads a surrogate pair as two characters.
        assert.ok(driver.includes('open("/tmp/Zo\\U000000eb\\U00002028\\U0001f600/command.py"'), driver);
        assert.ok(driver.includes('chdir("/w\\U000000f6rk")'), driver);
      }
    });

    it("refuses a runShell command in an IPython surface", async function () {
      const processRegistry = new Map([["py", { command: "ipython", bg: {} }]]);
      const ran = await runShell({ config: { logLevel: "silent" }, step: { runShell: { command: "echo hi", surface: "py" } }, processRegistry });
      assert.equal(ran.status, "FAIL");
      assert.match(ran.description, /runs only `runCode` steps whose `language` is `python`/);
    });

    it("fails a cell with IPython syntax in a plain Python surface, naming the line", async function () {
      const processRegistry = new Map([["py", { command: "python -i -q -u", bg: {} }]]);
      const ran = await runCode({
        config: { logLevel: "silent" },
        step: { runCode: { language: "python", code: "x = 1\n%time y = 2", surface: "py" } },
        processRegistry,
      });
      assert.equal(ran.status, "FAIL");
      assert.equal(
        ran.description,
        "Couldn't run the code in `py`, because line 2 uses IPython syntax (a `%` magic or a `!` command), and `py` runs plain Python. Install IPython (`pip install ipython`) to run it."
      );
    });
  });

  const ipython = spawnSync("ipython", ["--version"], { shell: true, encoding: "utf8" });
  const haveIPython = ipython.status === 0;
  (haveIPython ? describe : describe.skip)("runCode python steps in a live IPython surface", function () {
    this.timeout(60000);
    const config = { logLevel: "silent" };
    const processRegistry = new Map();
    const run = (code, extra = {}) =>
      runCode({ config, step: { runCode: { language: "python", code, surface: "py", ...extra } }, processRegistry });

    before(async function () {
      const started = await runShell({ config, step: { runShell: { command: "ipython", background: { name: "py" } } }, processRegistry });
      assert.equal(started.status, "PASS", started.description);
    });
    after(async function () {
      for (const entry of processRegistry.values()) {
        if (entry.bg?.pid) await new Promise((resolve) => treeKill(entry.bg.pid, "SIGKILL", () => resolve()));
      }
    });

    it("keeps names between steps and prints results without an Out prompt", async function () {
      assert.equal((await run("x = 41")).status, "PASS");
      const shown = await run("print('hi')\nx + 1", { stdio: "/hi\\r?\\n42/" });
      assert.equal(shown.status, "PASS", shown.description);
      assert.doesNotMatch(shown.outputs.stdio.stdout, /Out\[/);
    });

    it("exits 1 when the cell raises, and IPython keeps running", async function () {
      const failed = await run("raise ValueError('boom')", { exitCodes: [1] });
      assert.equal(failed.status, "PASS", failed.description);
      assert.equal(failed.outputs.exitCode, 1);
      assert.equal((await run("print(x)", { stdio: "41" })).status, "PASS");
    });

    it("runs magics and shell escapes", async function () {
      const ran = await run("%time y = 2\n!echo from-shell", { stdio: "from-shell" });
      assert.equal(ran.status, "PASS", ran.description);
    });

    it("runs a translated notebook end to end through the CLI", async function () {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-notebook-"));
      try {
        const file = path.join(dir, "tour.ipynb");
        fs.writeFileSync(
          file,
          nb([
            code("import math\nvalue = 30", { outputs: [] }),
            code("print(value + 1)", { outputs: [stream("stdout", "31\n")] }),
            code("math.sqrt(16)", { outputs: [result({ "text/plain": "4.0" })] }),
            code("raise KeyError('k')", { outputs: [{ output_type: "error", ename: "KeyError", evalue: "'k'", traceback: [] }] }),
          ])
        );
        const output = path.join(dir, "results.json");
        const cli = spawnSync(
          process.execPath,
          [path.resolve("bin/doc-detective.js"), "runTests", "--input", file, "--output", output, "--allow-unsafe"],
          { encoding: "utf8", cwd: dir }
        );
        const report = JSON.parse(fs.readFileSync(output, "utf8"));
        assert.equal(report.summary.steps.fail, 0, cli.stdout + cli.stderr);
        assert.equal(report.summary.steps.pass, 6, cli.stdout + cli.stderr);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  const python = ["python3", "python"].find((command) => spawnSync(command, ["--version"], { shell: true }).status === 0);
  (python ? describe : describe.skip)("runCode python steps in a live plain Python surface", function () {
    this.timeout(60000);
    const config = { logLevel: "silent" };
    const processRegistry = new Map();
    const run = (code, extra = {}) =>
      runCode({ config, step: { runCode: { language: "python", code, surface: "plain", ...extra } }, processRegistry });

    before(async function () {
      const started = await runShell({ config, step: { runShell: { command: `${python} -i -q -u`, background: { name: "plain" } } }, processRegistry });
      assert.equal(started.status, "PASS", started.description);
    });
    after(async function () {
      for (const entry of processRegistry.values()) {
        if (entry.bg?.pid) await new Promise((resolve) => treeKill(entry.bg.pid, "SIGKILL", () => resolve()));
      }
    });

    it("shares one namespace between cells and prints the last expression's repr", async function () {
      assert.equal((await run("import math\nx = 41")).status, "PASS");
      const shown = await run("print('hi')\nmath.sqrt(x + 8)", { stdio: "/hi\\r?\\n7\\.0/" });
      assert.equal(shown.status, "PASS", shown.description);
      assert.equal((await run("'text'", { stdio: "'text'" })).status, "PASS");
      const none = await run("None");
      assert.equal(none.outputs.stdio.stdout, "");
    });

    it("runs in a working directory whose name isn't ASCII", async function () {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-Zo\u00eb-\u{1F600}-"));
      try {
        const ran = await run("import os\nascii(os.path.basename(os.getcwd()))", { workingDirectory: dir });
        assert.equal(ran.status, "PASS", ran.description + JSON.stringify(ran.outputs));
        assert.match(ran.outputs.stdio.stdout, /dd-Zo\\+xeb-\\+U0001f600-/);
      } finally {
        await run(`import os\nos.chdir(${JSON.stringify(os.tmpdir())})`);
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it("exits 1 with the traceback on stderr when a cell raises, and Python keeps running", async function () {
      const failed = await run("raise ValueError('boom')", { exitCodes: [1] });
      assert.equal(failed.status, "PASS", failed.description);
      assert.match(failed.outputs.stdio.stderr, /ValueError: boom/);
      assert.equal((await run("raise SystemExit(3)", { exitCodes: [1] })).status, "PASS");
      assert.equal((await run("print(x)", { stdio: "41" })).status, "PASS");
    });

    it("runs a notebook through the CLI on plain Python when IPython isn't on PATH", function () {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-notebook-plain-"));
      try {
        const file = path.join(dir, "plain.ipynb");
        fs.writeFileSync(
          file,
          nb([
            code("value = 30"),
            code("print(value + 1)", { outputs: [stream("stdout", "31\n")] }),
            code("value * 2", { outputs: [result({ "text/plain": "60" })] }),
            code("%time total = 1", { outputs: [] }),
          ])
        );
        // PATH without any folder that holds an `ipython`.
        const key = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH");
        const entries = process.env[key].split(path.delimiter);
        const hasIPython = (d) => ["ipython", "ipython.exe"].some((name) => fs.existsSync(path.join(d, name)));
        const env = { ...process.env, [key]: entries.filter((d) => !hasIPython(d)).join(path.delimiter) };
        const output = path.join(dir, "results.json");
        const cli = spawnSync(process.execPath, [path.resolve("bin/doc-detective.js"), "runTests", "--input", file, "--output", output, "--allow-unsafe", "--no-exit-on-fail"], {
          encoding: "utf8",
          cwd: dir,
          env,
        });
        const report = JSON.parse(fs.readFileSync(output, "utf8"));
        const steps = report.specs[0].tests[0].contexts[0].steps;
        assert.deepEqual(
          steps.map((s) => s.result),
          ["PASS", "PASS", "PASS", "PASS", "FAIL", "SKIPPED"],
          cli.stdout + cli.stderr
        );
        assert.match(steps[4].resultDescription, /uses IPython syntax/);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
