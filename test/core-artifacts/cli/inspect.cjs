// `doc-detective inspect --stdio` through the real CLI (ADR 01271, 01281), run by
// cli/inspect.spec.json.
//
//   node test/core-artifacts/cli/inspect.cjs <case>
//
// Writes under .tmp/inspect/<case>/, outside test/core-artifacts/ so the saved
// spec never runs as a fixture itself. Exits 1 on any mismatch. The web cases
// drive `inspect --stdio` against the 8092 test server, one request at a time,
// so later requests can use the refs and locators earlier ones returned.
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const root = path.resolve(__dirname, "../../..");
const bin = path.join(root, "bin", "doc-detective.js");
const name = process.argv[2];
const dir = path.join(root, ".tmp", "inspect", name || "none");
const output = path.join(dir, "recording.spec.json");
const URL = "http://localhost:8092/";
const CHARMAP = "C:\\Windows\\System32\\charmap.exe";
const HEADING = "Common HTML Elements";
// Without --input, `ready` lists the one test being built: here, the page's goTo (ADR 01284).
const READY = { event: "ready", tests: [{ steps: 1 }], test: "Test 1" };
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

// A run that also detects http/arazzo-orders.arazzo.yaml passes its input
// defaults down, and they'd win over the ones these cases set.
delete process.env.orderId;
delete process.env.item;

// A CLI that dies leaves a request unanswered, and Node then exits on its own: that's a failure.
process.exitCode = 1;
let failed = false;
const check = (ok, what) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
  if (!ok) failed = true;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const stderrHas = (stderr, line) => stderr.split(/\r?\n/).includes(line);

// One `inspect --stdio` process. `ask` sends a request and resolves to its
// response; responses arrive in order. A dead process answers null.
function inspect(...args) {
  const child = spawn(process.execPath, [bin, "inspect", ...args], { cwd: dir });
  let stdout = "";
  let stderr = "";
  let buffer = "";
  const lines = [];
  const waiters = [];
  child.stdout.on("data", (data) => {
    stdout += data;
    buffer += data;
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      const waiter = waiters.shift();
      if (waiter) waiter(line);
      else lines.push(line);
    }
  });
  child.stderr.on("data", (data) => (stderr += data));
  const done = new Promise((resolve) =>
    child.on("close", (status) => {
      while (waiters.length) waiters.shift()("null");
      console.log(stdout, stderr);
      resolve({ status, stdout, stderr });
    })
  );
  // stdout must hold protocol lines only; name the stray line and stderr's tail.
  const next = async () => {
    const line = await new Promise((r) => (lines.length ? r(lines.shift()) : waiters.push(r)));
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`stdout line isn't JSON: ${JSON.stringify(line)}\nstderr tail:\n${stderr.slice(-2000)}`);
    }
  };
  let id = 0;
  const raw = (line) => {
    child.stdin.write(line + "\n");
    return next();
  };
  return {
    next,
    raw,
    ask: (request) => raw(JSON.stringify({ id: ++id, ...request })),
    end: () => {
      child.stdin.end();
      return done;
    },
  };
}

// Opens the test page and checks the ready line.
async function web() {
  const s = inspect(URL, "--stdio", "-o", output);
  check(same(await s.next(), READY), "the first line is the ready event");
  return s;
}

const stepCount = async (s) => (await s.ask({ op: "steps" }))?.result?.tests?.[0]?.steps?.length;

// The saved spec runs through the runner and passes.
const replays = (file = output) => {
  const run = spawnSync(process.execPath, [bin, "run", "--input", file], { encoding: "utf8", timeout: 300000, cwd: dir });
  console.log(run.stdout, run.stderr);
  check(run.status === 0, `the saved spec passes under \`run\` (exit ${run.status})`);
};

const cases = {
  // query → suggest → do → steps → save, then the saved spec passes.
  async web() {
    const s = await web();
    const found = await s.ask({ op: "query", elementText: HEADING });
    const ref = found?.result?.[0]?.ref;
    check(found?.ok && found.result[0].matches === 1, "query finds the heading once");
    const suggested = await s.ask({ op: "suggest", ref });
    check(same(suggested?.result?.locator, { elementText: HEADING }), "suggest recommends the heading's text");
    check(Array.isArray(suggested?.result?.groups), "suggest lists the actions");
    const done = await s.ask({ op: "do", step: { find: suggested.result.locator } });
    const { status: doneStatus, index, url, title, ...rest } = done?.result ?? {};
    check(
      doneStatus === "PASS" && index === 1 && url === URL && typeof title === "string" && same(rest, {}),
      "do runs the step, keeps it after the goTo, and says where the page is"
    );
    check((await stepCount(s)) === 2, "steps holds the goTo and the find");
    const saved = await s.ask({ op: "save" });
    check(same(saved?.result, { output, steps: 2, added: 2, variables: [] }), "save writes both steps to `--output`");
    check(same(await s.ask({ op: "close" }), { id: 6, ok: true, result: {} }), "close answers {}");
    const { status } = await s.end();
    check(status === 0, `exit code 0 (got ${status})`);
    replays();
  },
  // A ref goes stale once a step runs.
  async stale() {
    const s = await web();
    const ref = (await s.ask({ op: "query", elementText: HEADING }))?.result?.[0]?.ref;
    await s.ask({ op: "do", step: { find: { elementText: HEADING } } });
    const response = await s.ask({ op: "suggest", ref });
    check(
      response?.ok === false && response.message === `Couldn't find element \`${ref}\`: the screen changed. Call \`tree\` again.`,
      "a stale ref says to call `tree` again"
    );
    check((await s.end()).status === 0, "exit code 0");
  },
  // A line that isn't JSON answers with a null id, and the session stays open.
  async badJson() {
    const s = await web();
    check(
      same(await s.raw("not json"), { id: null, ok: false, message: "Couldn't read the request: it isn't JSON." }),
      "a bad line answers with a null id"
    );
    check((await stepCount(s)) === 1, "the session stays open");
    check((await s.end()).status === 0, "exit code 0");
  },
  async unknownOp() {
    const s = await web();
    check(
      same(await s.ask({ op: "dance" }), {
        id: 1,
        ok: false,
        message:
          "Couldn't run `dance`: it isn't an operation. Use `start`, `tree`, `query`, `screenshot`, `suggest`, `do`, `tabs`, `tab`, `use`, `run`, `step`, `seek`, `breakpoints`, `edit`, `remove`, `steps`, `save`, or `close`.",
      }),
      "an unknown op lists the operations"
    );
    check((await s.end()).status === 0, "exit code 0");
  },
  async invalidStep() {
    const s = await web();
    const response = await s.ask({ op: "do", step: { notAStep: true } });
    check(response?.ok === false && /^Couldn't run the step: it isn't valid\. .+\.$/.test(response.message), "an invalid step names the schema error");
    check((await stepCount(s)) === 1, "the invalid step isn't kept");
    check((await s.end()).status === 0, "exit code 0");
  },
  async failingStep() {
    const s = await web();
    const response = await s.ask({ op: "do", step: { find: { elementText: "Not on the page at all", timeout: 500 } } });
    check(response?.ok === false && /^Couldn't run the step\. .+\.$/.test(response.message), "a failing step says why");
    check((await stepCount(s)) === 1, "the failing step isn't kept");
    check((await s.end()).status === 0, "exit code 0");
  },
  async addFalse() {
    const s = await web();
    const response = await s.ask({ op: "do", step: { find: { elementText: HEADING } }, add: false });
    const { status: tryStatus, url, title, ...rest } = response?.result ?? {};
    check(
      tryStatus === "PASS" && url === URL && typeof title === "string" && same(rest, {}),
      "the step runs, with no index"
    );
    check((await stepCount(s)) === 1, "the step isn't kept");
    check((await s.end()).status === 0, "exit code 0");
  },
  // End of stdin closes the session like `close`, and saves nothing.
  async endOfStdin() {
    const s = await web();
    const { status, stdout } = await s.end();
    check(status === 0, `exit code 0 (got ${status})`);
    check(stdout.trim() === JSON.stringify(READY), "only the ready line is written");
    check(!fs.existsSync(output), "nothing is saved");
  },
  usage() {
    const run = spawnSync(process.execPath, [bin, "inspect"], { encoding: "utf8", timeout: 120000, cwd: dir });
    console.log(run.stdout, run.stderr);
    check(run.status === 2, `exit code 2 (got ${run.status})`);
    check(run.stderr.trim() === "Couldn't start recording: give a URL or `--app`, or use `--stdio`.", "says why on stderr");
  },
  // `--stdio` with a flag that needs a person: exit 2, naming the flag, before any browser starts.
  conflicts() {
    for (const flag of ["--yes", "--replay", "--no-editor"]) {
      const run = spawnSync(process.execPath, [bin, "inspect", URL, "--stdio", flag, "-o", output], {
        input: "",
        encoding: "utf8",
        timeout: 120000,
        cwd: dir,
      });
      console.log(run.stdout, run.stderr);
      check(run.status === 2, `${flag}: exit code 2 (got ${run.status})`);
      check(run.stdout === "", `${flag}: nothing on stdout`);
      const line = "Couldn't start recording: `--stdio` can't be used with `" + flag + "`.";
      check(run.stderr.trim() === line, `${flag}: says why on stderr`);
    }
    check(!fs.existsSync(output), "nothing is saved");
  },
  // `record` is gone: the root's unknown-command error points at `inspect`.
  recordRemoved() {
    const run = spawnSync(process.execPath, [bin, "record", URL, "--stdio"], { encoding: "utf8", timeout: 120000, cwd: dir });
    console.log(run.stdout, run.stderr);
    check(run.status === 2, `exit code 2 (got ${run.status})`);
    check(stderrHas(run.stderr, "error: unknown command 'record'. (Did you mean inspect?)"), "points at inspect on stderr");
  },
  // An existing file is never overwritten, and no browser starts.
  exists() {
    fs.writeFileSync(output, "keep");
    const run = spawnSync(process.execPath, [bin, "inspect", URL, "--stdio", "-o", output], {
      input: "",
      encoding: "utf8",
      timeout: 120000,
      cwd: dir,
    });
    console.log(run.stdout, run.stderr);
    check(run.status === 2, `exit code 2 (got ${run.status})`);
    check(fs.readFileSync(output, "utf8") === "keep", "existing file untouched");
    check(
      stderrHas(run.stderr, `Couldn't save the recording: \`${output}\` already exists. Choose another file with \`--output\`.`),
      "says why on stderr"
    );
  },
  // An app surface: Character Map's Select button, by its AutomationId.
  async app() {
    const s = inspect("--app", CHARMAP, "--stdio", "-o", output);
    check(same(await s.next(), READY), "the first line is the ready event");
    const ref = (await s.ask({ op: "query", elementText: "Select" }))?.result?.[0]?.ref;
    const suggested = await s.ask({ op: "suggest", ref });
    check(suggested?.result?.locators?.[0]?.rating === "Recommended", "the AutomationId is recommended");
    const done = await s.ask({ op: "do", step: { click: suggested?.result?.locator } });
    check(same(done?.result, { status: "PASS", index: 1 }), "the click runs and is kept after the startSurface");
    check(same((await s.ask({ op: "save" }))?.result, { output, steps: 2, added: 2, variables: [] }), "save writes both steps");
    check((await s.end()).status === 0, "exit code 0");
    replays();
  },

  // A file:// URL opens the page and starts the test with its goTo (ADR 01286).
  async fileUrl() {
    const page = path.join(dir, "page.html");
    fs.copyFileSync(path.join(root, "test", "server", "public", "index.html"), page);
    const url = require("url").pathToFileURL(page).href;
    const s = inspect(url, "--stdio", "-o", output);
    check(same(await s.next(), READY), "the first line is the ready event");
    const steps = (await s.ask({ op: "steps" }))?.result?.tests?.[0]?.steps;
    check(same(steps, [{ goTo: url }]), "steps starts with the file URL's goTo");
    const done = await s.ask({ op: "do", step: { find: { elementText: HEADING } } });
    check(done?.result?.status === "PASS" && done.result.url === url, "a step runs on the local page");
    const saved = await s.ask({ op: "save" });
    check(same(saved?.result, { output, steps: 2, added: 2, variables: [] }), "save writes the goTo and the find");
    check((await s.end()).status === 0, "exit code 0");
    replays();
  },

  // `--input` over `--stdio` (ADR 01284): nothing runs on open; run to a step,
  // add one before the next step, step to the end, and save over the file.
  async inputJson() {
    const file = writeSpec("checkout.spec.json", JSON.stringify(SPEC(), null, 2));
    await runAndExtend(inspect("--input", file, "--stdio"), file, { ready: READY_INPUT, total: 4 });
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    checkSaved(saved, file);
    replays(file);
  },
  // YAML in, `--test` among several tests, and a new `--output` written as YAML.
  async inputYaml() {
    const YAML = require("yaml");
    const spec = SPEC();
    spec.tests.unshift({ testId: "other", steps: [{ goTo: URL }] });
    const file = writeSpec("docs.spec.yaml", "# A comment the save drops.\n" + YAML.stringify(spec));
    const out = path.join(dir, "out.spec.yml");
    const ready = { event: "ready", tests: [{ testId: "other", steps: 1 }, READY_INPUT.tests[0]], test: "checkout" };
    await runAndExtend(inspect("--input", file, "--test", "checkout", "--stdio", "-o", out), out, { ready, total: 5 });
    check(fs.readFileSync(file, "utf8").startsWith("# A comment"), "the --input file is untouched");
    const saved = YAML.parse(fs.readFileSync(out, "utf8"));
    check(same(saved.tests[0], { testId: "other", steps: [{ goTo: URL }] }), "the other test is kept as read");
    checkSaved({ ...saved, tests: saved.tests.slice(1) }, out);
    replays(out);
  },
  // Several tests and no `--test`: `ready` has no test, run control asks for `use`.
  async inputSeveral() {
    const spec = SPEC();
    spec.tests.push({ testId: "cart", steps: [{ goTo: URL }, { find: "Buttons" }] });
    const file = writeSpec("docs.spec.json", JSON.stringify(spec));
    const s = inspect("--input", file, "--stdio");
    const ready = await s.next();
    check(ready?.test === null && same(ready.tests.map((t) => t.testId), ["checkout", "cart"]), "ready lists both tests and chooses none");
    check(same(await s.ask({ op: "run" }), { id: 1, ok: false, message: "Couldn't run `run`: choose a test first with `use`." }), "run asks for `use` first");
    const used = await s.ask({ op: "use", test: "cart" });
    check(same(used?.result, { steps: spec.tests[1].steps }), "use returns the test's steps");
    const run = await s.ask({ op: "run" });
    check(run?.result?.status === "done" && run.result.ran.length === 2, "run runs the chosen test to the end");
    const bad = await s.ask({ op: "edit", index: 9, step: { wait: 1 } });
    check(bad?.message === "Couldn't run `edit`: the test has no step 9.", "a bad index is refused");
    check((await s.end()).status === 0, "exit code 0");
  },
  // Each usage and open error, before any browser starts.
  inputUsage() {
    const file = writeSpec("docs.spec.json", JSON.stringify(SPEC()));
    const md = writeSpec("doc.md", "# Doc\n");
    const missing = path.join(dir, "gone.spec.json");
    for (const [args, code, line] of [
      [["--test", "checkout", URL], 2, "Couldn't start recording: `--test` needs `--input`."],
      [["--input", md, "--stdio"], 2, `Couldn't open \`${md}\`: \`--input\` takes a spec file (.json, .yaml, or .yml).`],
      [["--input", missing, "--stdio"], 1, `Couldn't open \`${missing}\`: the file doesn't exist.`],
      [["--input", file, "--test", "ship", "--stdio"], 2, `Couldn't find test \`ship\` in \`${file}\`. Its tests are \`checkout\`.`],
    ]) {
      const run = spawnSync(process.execPath, [bin, "inspect", ...args], { input: "", encoding: "utf8", timeout: 120000, cwd: dir });
      console.log(run.stdout, run.stderr);
      check(run.status === code, `${args.join(" ")}: exit code ${code} (got ${run.status})`);
      check(run.stdout === "", `${args.join(" ")}: nothing on stdout`);
      check(run.stderr.trim() === line, `${args.join(" ")}: says why on stderr`);
    }
  },

  // An Arazzo document opens as the spec it translates to (ADR 01298): `--test` takes a
  // workflowId, `openApi` steps resolve, and the document never changes.
  async arazzo() {
    const { file, text } = writeArazzo();
    const out = path.join(dir, "specs", "orders.spec.json");
    const s = inspect("--input", file, "--test", "create-order", "--stdio", "-o", out);
    const ready = await s.next();
    check(
      ready?.test === "create-order" && same(ready.tests.map((t) => t.testId), ["create-order", "order-lifecycle", "missing-order"]),
      "ready lists a test for each workflow, and --test chose one"
    );
    const run = await s.ask({ op: "run" });
    check(
      run?.result?.status === "done" && same(run.result.ran.map((r) => r.status), ["PASS", "PASS"]),
      "run runs the workflow against the echo server, with its input defaults"
    );
    const saved = await s.ask({ op: "save" });
    check(same(saved?.result, { output: out, steps: 4, added: 0, variables: [] }), "save writes every workflow to the new file");
    check((await s.end()).status === 0, "exit code 0");
    const spec = JSON.parse(fs.readFileSync(out, "utf8"));
    check(spec.openApi[0].descriptionPath === "../arazzo-orders.openapi.json", "the description's path resolves from the saved file's folder");
    check(fs.readFileSync(file, "utf8") === text, "the Arazzo document is unchanged");
    // A saved spec reads the inputs from the environment.
    Object.assign(process.env, { orderId: "ord-42", item: "widget" });
    replays(out);
  },
  // The project's `.env` sets a workflow input over its default, as it does for `run`.
  async arazzoEnvFile() {
    const { file } = writeArazzo();
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("default: ord-42", "default: other"));
    fs.writeFileSync(path.join(dir, ".env"), "orderId=ord-42\n");
    for (const [flags, status] of [[[], "PASS"], [["--no-env-file"], "FAIL"]]) {
      const s = inspect("--input", file, "--test", "create-order", "--stdio", "-o", path.join(dir, "env.spec.json"), ...flags);
      await s.next();
      const run = await s.ask({ op: "run" });
      check(run?.result?.ran?.at(-1)?.status === status, `${flags[0] ?? "with the .env file"}: the order's ID step is a ${status}`);
      check((await s.end()).status === 0, "exit code 0");
    }
  },
  // With no `--output`, an Arazzo document saves to the command's own default.
  async arazzoDefaultOutput() {
    const { file, text } = writeArazzo();
    const s = inspect("--input", file, "--stdio");
    check((await s.next())?.test === null, "ready chooses none of the workflows");
    check((await s.ask({ op: "save" }))?.result?.output === output, "save writes recording.spec.json");
    check((await s.end()).status === 0, "exit code 0");
    check(fs.readFileSync(file, "utf8") === text, "the Arazzo document is unchanged");
  },
  // The document as its own `--output`, and one that can't translate, before any session starts.
  arazzoUsage() {
    const { file, text } = writeArazzo();
    const nested = writeSpec(
      "nested.arazzo.yaml",
      "arazzo: 1.0.0\nworkflows:\n  - workflowId: a\n    steps:\n      - stepId: go\n        workflowId: b\n      - stepId: wait\n        operationId: x\n        successCriteria:\n          - condition: $url == 'x'\n"
    );
    const own = `Couldn't save to \`${file}\`: it's the Arazzo document \`--input\` opened. Choose another file with \`--output\`.`;
    for (const [args, code, line] of [
      [["--input", file, "--output", file, "--stdio"], 2, own],
      [["--input", file, "--output", path.basename(file)], 2, own],
      [
        ["--input", nested, "--stdio"],
        1,
        `Couldn't open \`${nested}\`: couldn't translate the Arazzo document: workflow \`a\` step \`go\`: steps that run another workflow (\`workflowId\` \`b\`) aren't supported. workflow \`a\` step \`wait\`: the runtime expression \`$url\` isn't supported here.`,
      ],
    ]) {
      const run = spawnSync(process.execPath, [bin, "inspect", ...args], { input: "", encoding: "utf8", timeout: 120000, cwd: dir });
      console.log(run.stdout, run.stderr);
      check(run.status === code, `${args.join(" ")}: exit code ${code} (got ${run.status})`);
      check(run.stdout === "", `${args.join(" ")}: nothing on stdout`);
      check(run.stderr.trim() === line, `${args.join(" ")}: says why on stderr`);
    }
    check(fs.readFileSync(file, "utf8") === text, "the Arazzo document is unchanged");
  },

  // Tabs (ADR 01289): `tabs` lists the tab a link opens, `tab` reads it, and a
  // selector that matches no tab, or no selector, says why.
  async tabs() {
    const s = await opened("multi-tab.html");
    check((await s.ask({ op: "do", step: { click: { elementId: "open-link" } } }))?.ok, "the link opens a tab");
    const tabs = await until(async () => (await s.ask({ op: "tabs" }))?.result, (t) => t?.length === 2);
    check(
      same(tabs?.map((t) => [t.tab, t.active]), [[0, true], [1, false]]) && tabs[1].url === `${URL}multi-tab-child.html?page=linked`,
      "tabs lists both tabs in the order they opened"
    );
    const tab = await s.ask({ op: "tab", tab: { url: `${URL}multi-tab-child.html` } });
    check(same(tab?.result, { tab: 1, title: "Child linked", url: `${URL}multi-tab-child.html?page=linked` }), "tab chooses the new tab by URL");
    const found = await s.ask({ op: "query", elementText: "PAGE linked" });
    check(found?.result?.[0]?.matches === 1, "query reads the chosen tab");
    check(same((await s.ask({ op: "tabs" }))?.result?.map((t) => t.active), [false, true]), "tabs marks the chosen tab active");
    check(same((await s.ask({ op: "tab", tab: 0 }))?.result?.tab, 0), "tab 0 goes back to the first tab");
    check(
      (await s.ask({ op: "tab", tab: { title: "Nope" } }))?.message === 'Couldn\'t find tab `{"title":"Nope"}`. Send `tabs` to list them.',
      "a tab that matches nothing says to send `tabs`"
    );
    check(
      (await s.ask({ op: "tab" }))?.message === "Couldn't run `tab`: give `tab`, a tab's index, name, `url`, or `title`.",
      "tab without a selector says what it takes"
    );
    check((await s.end()).status === 0, "exit code 0");
  },
  // Frames (ADR 01289): `tree` reads into a same-origin and a cross-origin
  // iframe, and `query` searches inside the `frame` it's given.
  async frames() {
    const s = await opened("iframe-parent.html");
    // A frame loads after the page: read until both frames show their Pay button.
    let pays = [];
    await until(
      async () => (pays = flat((await s.ask({ op: "tree" }))?.result ?? []).filter((n) => n.id === "pay" && n.frame)),
      (p) => p.length === 2
    );
    check(same(pays.map((n) => n.frame), ["#checkout", "#other-origin"]), "tree reads into the same-origin and the cross-origin iframe");
    const [same1] = (await s.ask({ op: "query", elementId: "pay", frame: "#checkout" }))?.result ?? [];
    check(same1?.matches === 1 && same1.element.frame === "#checkout", "query finds the button inside the same-origin frame");
    const [cross] = (await s.ask({ op: "query", elementText: "Pay in the frame", frame: "#other-origin" }))?.result ?? [];
    check(cross?.matches === 1 && cross.element.frame === "#other-origin", "query finds the button inside the cross-origin frame");
    const inner = ["#other-origin", 'iframe[name="inner"]'];
    const [nested] = (await s.ask({ op: "query", elementId: "confirm", frame: inner }))?.result ?? [];
    check(nested?.matches === 1 && same(nested.element.frame, inner), "query finds the button inside the nested frame");
    check(same((await s.ask({ op: "query", elementId: "pay", frame: inner }))?.result, []), "query in a frame searches that frame only");
    check((await s.ask({ op: "query", elementId: "pay", frame: "#nope" }))?.message === "Couldn't find frame `#nope`.", "a frame that matches nothing says so");
    check(
      (await s.ask({ op: "query", elementId: "pay", frame: 5 }))?.message === "Couldn't run `query`: `frame` takes a selector or a list of them.",
      "a `frame` that isn't a selector says what it takes"
    );
    check((await s.end()).status === 0, "exit code 0");
  },
  // A spec built in a frame and a tab: its steps carry `frame` and the tab's
  // `surface`, and it passes under `run`.
  async framesAndTabs() {
    const s = await opened("multi-tab.html");
    check((await s.ask({ op: "do", step: { click: { elementId: "open-link" } } }))?.ok, "the link opens a tab");
    await until(async () => (await s.ask({ op: "tabs" }))?.result, (t) => t?.length === 2);
    check((await s.ask({ op: "tab", tab: 1 }))?.ok, "tab chooses the new tab");
    const ref = (await s.ask({ op: "query", elementText: "PAGE linked" }))?.result?.[0]?.ref;
    const groups = (await s.ask({ op: "suggest", ref }))?.result?.groups ?? [];
    const find = groups.flatMap((g) => g.actions).find((a) => a.step?.find)?.step;
    const surface = { browser: "chrome", tab: { url: `${URL}multi-tab-child.html` } };
    check(same(find?.find?.surface, surface), "suggest names the tab by URL, without its query");
    check((await s.ask({ op: "do", step: find }))?.result?.status === "PASS", "the suggested step runs in the tab");
    for (const step of [
      { goTo: `${URL}iframe-parent.html` },
      { type: { keys: "4242", elementId: "card", frame: "#checkout" } },
      { find: { elementText: "Card 4242", frame: "#checkout" } },
      { click: { elementText: "Pay in the frame", frame: "#other-origin" } },
      { find: { elementText: "Paid in the frame", frame: "#other-origin" } },
    ])
      check((await s.ask({ op: "do", step }))?.result?.status === "PASS", `${Object.keys(step)[0]} runs`);
    const saved = await s.ask({ op: "save" });
    check(saved?.result?.steps === 8, "save writes every step");
    check((await s.end()).status === 0, "exit code 0");
    const steps = JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps;
    check(same(steps[2].find.surface, surface) && steps[4].type.frame === "#checkout", "the saved steps keep `surface` and `frame`");
    replays();
  },
};

// Opens a test page by its file name; the ready line comes first.
async function opened(file) {
  const s = inspect(URL + file, "--stdio", "-o", output);
  check(same(await s.next(), READY), "the first line is the ready event");
  return s;
}
const flat = (nodes) => nodes.flatMap((n) => [n, ...flat(n.children || [])]);
// Reads until `done` holds or 10 seconds pass, for frames and tabs that load after the page.
async function until(read, done) {
  let value;
  for (let tries = 0; tries < 50; tries++) {
    if (tries) await new Promise((r) => setTimeout(r, 200));
    if (done((value = await read()))) break;
  }
  return value;
}

// The spec the --input cases open: a test that starts with `goTo`, and a spec field to keep.
const SPEC = () => ({
  description: "Opened by inspect --input.",
  tests: [{ testId: "checkout", description: "Find the sections.", steps: [{ goTo: URL }, { find: HEADING }, { find: "Lists" }] }],
});
const READY_INPUT = { event: "ready", tests: [{ testId: "checkout", description: "Find the sections.", steps: 3 }], test: "checkout" };
const writeSpec = (file, text) => {
  const abs = path.join(dir, file);
  fs.writeFileSync(abs, text);
  return abs;
};
// The http bundle's Arazzo document and its OpenAPI description, copied into the case's folder.
const writeArazzo = () => {
  const http = path.join(root, "test", "core-artifacts", "http");
  fs.copyFileSync(path.join(http, "arazzo-orders.openapi.json"), path.join(dir, "arazzo-orders.openapi.json"));
  const text = fs.readFileSync(path.join(http, "arazzo-orders.arazzo.yaml"), "utf8");
  return { file: writeSpec("arazzo-orders.arazzo.yaml", text), text };
};
// The steps the save keeps: the new `find` lands before the step that was next.
const checkSaved = (saved, file) => {
  const want = SPEC();
  want.tests[0].steps.splice(2, 0, { find: "Buttons" });
  check(same(saved, want), `${file} holds the spec, with the new step before the next one`);
};
async function runAndExtend(s, out, { ready, total }) {
  check(same(await s.next(), ready), "ready lists the tests, and nothing has run");
  const ran = await s.ask({ op: "run", to: 2 });
  const { status, next, ran: steps, url, title } = ran?.result ?? {};
  check(
    status === "paused" && next === 2 && same(steps, [{ index: 0, status: "PASS" }, { index: 1, status: "PASS" }]) && url === URL && typeof title === "string",
    "run to 2 runs the goTo and the first find, and pauses"
  );
  const done = await s.ask({ op: "do", step: { find: "Buttons" } });
  check(done?.result?.status === "PASS" && done.result.index === 2, "do keeps the step before the next one");
  const stepped = await s.ask({ op: "step" });
  check(stepped?.result?.status === "done" && same(stepped.result.ran, [{ index: 3, status: "PASS" }]), "step runs the last step");
  const state = (await s.ask({ op: "steps" }))?.result;
  check(state?.test === "checkout" && state.next === null, "steps names the test, and the run is over");
  const saved = await s.ask({ op: "save" });
  check(same(saved?.result, { output: out, steps: total, added: 1, variables: [] }), "save writes the whole spec, with one new step");
  check((await s.end()).status === 0, "exit code 0");
}

if (!cases[name]) {
  console.error(`Unknown case '${name}'. Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(1);
}
Promise.resolve(cases[name]())
  .catch((error) => check(false, `no error (${error.stack})`))
  .finally(() => process.exit(failed ? 1 : 0));
