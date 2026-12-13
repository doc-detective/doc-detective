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
};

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
