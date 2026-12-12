// `doc-detective inspect --input` in the Inspector window (ADR 01284), through the
// real CLI and the real window page, run by cli/inspect-window.spec.json.
//
//   node test/core-artifacts/cli/inspect-window.cjs <case>
//
// The window opens only in a terminal, so the CLI runs in a pseudo-terminal
// (node-pty, the runtime dependency runShell's `tty` uses). The window is a tab
// in the Chrome that chromedriver started, which listens for DevTools on the
// port in its profile's DevToolsActivePort file. This script finds that Chrome
// among the CLI's child processes, and drives the window page, and clicks on the
// recorded page, over the DevTools protocol. Writes under .tmp/inspect-window/<case>/,
// outside test/core-artifacts/ so the saved spec never runs as a fixture itself.
// Exits 1 on any mismatch.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { pathToFileURL } = require("url");

const root = path.resolve(__dirname, "../../..");
const bin = path.join(root, "bin", "doc-detective.js");
const name = process.argv[2];
const dir = path.join(root, ".tmp", "inspect-window", name || "none");
const PAGE = "http://localhost:8092/";
const HEADING = "Common HTML Elements";
const CHARMAP = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "charmap.exe");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

let failed = false;
const check = (ok, what) => {
  console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
  if (!ok) failed = true;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const writeSpec = (file, text) => (fs.writeFileSync(path.join(dir, file), text), path.join(dir, file));
async function until(fn, what, timeout = 120000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      if ((last = await fn())) return last;
    } catch (error) {
      last = error.message;
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${what} (last: ${JSON.stringify(last)})`);
}

// `inspect` in a pseudo-terminal, so it opens the window.
async function start(args) {
  const { loadHeavyDep } = await import(pathToFileURL(path.join(root, "dist", "runtime", "loader.js")).href);
  const pty = await loadHeavyDep("@homebridge/node-pty-prebuilt-multiarch");
  const trace = path.join(dir, "trace.jsonl");
  const term = pty.spawn(process.execPath, [bin, "inspect", ...args], {
    cwd: dir,
    cols: 200,
    rows: 50,
    env: { ...process.env, DOC_DETECTIVE_RECORDER_TRACE: trace },
  });
  process.on("exit", () => {
    if (failed && fs.existsSync(trace)) console.log(`Recorder trace:\n${fs.readFileSync(trace, "utf8")}`);
  });
  let out = "";
  term.onData((data) => (out += data));
  let code = null;
  const exited = new Promise((resolve) => term.onExit(({ exitCode }) => resolve((code = exitCode))));
  // ANSI sequences and the terminal's own line wrapping out of the way.
  const text = () => out.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07]*\x07/g, "").replace(/\r/g, "");
  const s = { term, text, exited, alive: () => code === null };
  await until(() => /Recording\./.test(text()) || !s.alive(), "the Recording line", 300000);
  return s;
}

// The pid, parent pid, and command line of every process.
function processes() {
  if (process.platform === "win32") {
    const run = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; ppid = $_.ParentProcessId; args = $_.CommandLine; start = if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeSeconds() } else { 0 } } } | ConvertTo-Json -Compress",
      ],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
    );
    return JSON.parse(run.stdout).map((p) => ({ ...p, args: p.args || "" }));
  }
  // macOS and Linux hand out pids in order, so a parent's pid isn't soon reused: no start times.
  const run = spawnSync("ps", ["-A", "-o", "pid=,ppid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return run.stdout
    .split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map(([, pid, ppid, args]) => ({ pid: Number(pid), ppid: Number(ppid), start: 0, args }));
}

// The CLI and its descendants. node-pty's own pid can be 0 under ConPTY, so the CLI is
// found by its command line, which names a file in this case's own directory. Windows
// reuses pids, so an orphan whose parent's pid now names one of these isn't one of them:
// a child starts after its parent.
function cliTree(all = processes()) {
  const mine = new Map(all.filter((p) => p.args.includes(bin) && p.args.includes(dir)).map((p) => [p.pid, p]));
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of all)
      if (!mine.has(p.pid) && mine.has(p.ppid) && p.start >= mine.get(p.ppid).start) mine.set(p.pid, p), (grew = true);
  }
  return { all, mine };
}

// The DevTools port of the Chrome the CLI started: its profile's DevToolsActivePort.
function devToolsPort() {
  const { all, mine } = cliTree();
  for (const p of all) {
    if (!mine.has(p.pid) || !/--remote-debugging-port/.test(p.args)) continue;
    const profile = p.args.match(/--user-data-dir=(?:"([^"]+)"|(\S+))/);
    const file = profile && path.join(profile[1] || profile[2], "DevToolsActivePort");
    if (file && fs.existsSync(file)) return Number(fs.readFileSync(file, "utf8").split(/\r?\n/)[0]);
  }
  return null;
}

// A DevTools connection to one tab.
async function attach(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = () => reject(new Error("Couldn't connect to the tab.")))));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const done = waiting.get(message.id);
    if (done) waiting.delete(message.id), done(message);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      waiting.set(n, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  // Evaluates a function in the page with these arguments and returns its value.
  const call = async (fn, ...args) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression: `(${fn})(...${JSON.stringify(args)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  return { send, call, close: () => ws.close() };
}

// The window page, and the recorded page when there is one.
async function connect(s) {
  const port = await until(() => devToolsPort(), "Chrome's DevTools port");
  const tabs = () => fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
  const target = await until(async () => (await tabs()).find((t) => t.type === "page" && t.title === "Doc Detective Recorder"), "the window");
  const win = await attach(target);
  await until(() => win.call(() => !!customElements.get("dd-test-editor")), "the window's editor");
  const inEditor = (fn, ...args) =>
    win.call(`(...a) => (${fn})(document.querySelector("dd-test-editor"), document.querySelector("dd-test-editor").shadowRoot, ...a)`, ...args);
  const w = {
    tabs,
    win,
    status: () => win.call(() => document.getElementById("status").textContent),
    statusIs: async (text) => {
      let last = "";
      await until(async () => (last = await w.status()) === text, `the status "${text}"`).catch((error) => {
        throw new Error(`${error.message.replace(/ \(last.*$/, "")}; it says "${last}"`);
      });
    },
    isError: () => win.call(() => document.getElementById("status").classList.contains("error")),
    shown: (sel) => win.call((s) => { const el = document.querySelector(s); return !!el && !el.closest("[hidden]") && el.getClientRects().length > 0; }, sel),
    debug: () => inEditor((el) => el.debug),
    shownSteps: () => inEditor((el) => el.spec.tests[el.test].steps),
    // A run toolbar button, by its label, and a step's number, which sets a breakpoint.
    control: (label) => inEditor((el, root, l) => [...root.querySelectorAll(".runbar button")].find((b) => b.textContent === l).click(), label),
    breakpoint: (n) => inEditor((el, root, i) => root.querySelectorAll("button.num")[i].click(), n - 1),
    pending: () => inEditor((el, root) => !!root.querySelector("li.pending")),
    click: (sel) => win.call((s) => document.querySelector(s).click(), sel),
    close: () => win.close(),
  };
  return w;
}

// A trusted click in the middle of an element on the recorded page, as a person makes.
async function clickOnPage(w, selector) {
  const target = (await w.tabs()).find((t) => t.type === "page" && t.url.startsWith(PAGE));
  const page = await attach(target);
  try {
    const box = await page.call((s) => {
      const el = document.querySelector(s);
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, selector);
    for (const type of ["mousePressed", "mouseReleased"])
      await page.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
  } finally {
    page.close();
  }
}

// Clicks Save test, then waits for the CLI to exit.
async function save(s, w) {
  await w.click("#save");
  const code = await Promise.race([s.exited, sleep(120000).then(() => "timeout")]);
  console.log(s.text());
  check(code === 0, `exit code 0 after Save test (got ${code})`);
}

// Runs a case, and stops the CLI whatever happens.
async function session(args, body) {
  const s = await start(args);
  if (!s.alive()) return console.log(s.text()), check(false, "the window opened");
  let w;
  try {
    w = await connect(s);
    await body(s, w);
  } catch (error) {
    console.log(s.text());
    check(false, error.message);
  } finally {
    w?.close();
    // A CLI still running holds Chrome and the app: stop all of it.
    if (s.alive()) {
      const { all, mine } = cliTree();
      for (const p of all) if (mine.has(p.pid) && p.args.includes(bin)) await new Promise((r) => require("tree-kill")(p.pid, "SIGKILL", r));
      s.term.kill();
    }
  }
}

const HOME = { testId: "home", description: "The test page", steps: [{ goTo: PAGE }, { find: HEADING }, { find: "Standard Button" }, { find: "Buttons" }, { find: { elementText: "Nothing has this text", timeout: 2000 } }] };
const OTHER = { testId: "other", steps: [{ goTo: `${PAGE}find-click.html` }, { find: "find.click Test Page" }] };

const cases = {
  // JSON, `--test home`: the opening goTo runs, Continue runs to a breakpoint, Step runs one step,
  // recorded clicks land before the next step, a failing step pauses on it, and Save test
  // writes the whole spec back over the file.
  async json() {
    const input = writeSpec("shop.spec.json", JSON.stringify({ specId: "shop", tests: [HOME, OTHER] }, null, 2));
    await session(["--input", input, "--test", "home"], async (s, w) => {
      await w.statusIs("Opened the test. Paused before step 2.");
      check(same(await w.debug(), { next: 1, running: false, breakpoints: [], results: { 0: "pass" } }), "the goTo ran, and step 2 is next");
      check((await w.tabs()).some((t) => t.url === PAGE), "Chrome is on the test's page");
      check(await w.shown("#testMenu"), "the Test menu shows, as the spec has two tests");

      await w.breakpoint(4);
      await until(async () => same((await w.debug()).breakpoints, [3]), "the breakpoint on step 4");
      await w.control("Continue");
      await w.statusIs("Paused before step 4.");
      check(same((await w.debug()).results, { 0: "pass", 1: "pass", 2: "pass" }), "Continue ran steps 2 and 3, and stopped at the breakpoint");

      await w.control("Step");
      await w.statusIs("Paused before step 5.");
      check((await w.debug()).next === 4, "Step ran step 4 only");

      // Two clicks: the first is a step, the second still recording, shown where it'll go.
      await clickOnPage(w, "#checkbox1");
      await clickOnPage(w, "#checkbox2");
      await until(async () => (await w.shownSteps()).length === 6, "the first recorded click in the test");
      const steps = await w.shownSteps();
      check(!!steps[4]?.click && same(steps[5], HOME.steps[4]), "the recorded click lands before the next step");
      check((await w.debug()).next === 5, "the next step stays next");
      await until(() => w.pending(), "the click still recording, at the insertion point");

      await w.control("Continue");
      await w.statusIs("Couldn't run step 6. Couldn't find an element within `timeout` (2000 ms).");
      check(await w.isError(), "the failure shows as an error");
      const run = await w.debug();
      check(run.next === 5 && run.results[5] === "fail", "the run pauses on the failing step");

      await save(s, w);
      // Both tests' steps count: 7 in `home` and 2 in `other`.
      check(/Saved 9 steps to `.*shop\.spec\.json`, 2 of them new\./.test(s.text()), "the save line counts the new steps");
      const saved = JSON.parse(fs.readFileSync(input, "utf8"));
      check(saved.specId === "shop" && saved.tests[0].description === HOME.description, "the spec's fields are kept");
      check(same(saved.tests[1], OTHER), "the other test is kept as read");
      // The click still recording at Save goes where new steps go: before the failed step,
      // which is next. Nothing from the Recorder window itself is a step.
      const kept = saved.tests[0].steps;
      check(
        same(kept, [...HOME.steps.slice(0, 4), { click: { elementId: "checkbox1" } }, { click: { elementId: "checkbox2" } }, HOME.steps[4]]),
        `the recorded clicks are saved before the next step (${JSON.stringify(kept)})`
      );
    });
  },
  // A test that starts with another step: nothing runs on open, and Save test writes it back.
  async firstStep() {
    const spec = { specId: "find-first", tests: [{ testId: "find", steps: [{ find: HEADING }, { goTo: PAGE }] }] };
    const input = writeSpec("find.spec.json", JSON.stringify(spec, null, 2));
    await session(["--input", input], async (s, w) => {
      await w.statusIs("Click and type in Chrome to add steps. New steps go at the end.");
      await sleep(2000);
      check(same(await w.debug(), { next: null, running: false, breakpoints: [], results: {} }), "nothing ran on open");
      check(!(await w.tabs()).some((t) => t.url.startsWith(PAGE)), "Chrome didn't go to the page");
      check(!(await w.shown("#testMenu")), "no Test menu, as the spec has one test");
      await save(s, w);
      check(same(JSON.parse(fs.readFileSync(input, "utf8")), spec), "the whole spec is saved back as it was");
    });
  },
  // YAML with two tests and no `--test`: "Which test?", then the chosen test opens and runs to the
  // end, and Save test writes YAML with both tests.
  async yamlChooser() {
    const yaml = `# Two tests\nspecId: two\ntests:\n  - testId: home\n    steps:\n      - goTo: ${PAGE}\n      - find: ${HEADING}\n  - testId: other\n    description: The find page\n    steps:\n      - goTo: ${PAGE}find-click.html\n      - find: find.click Test Page\n`;
    const input = writeSpec("two.spec.yaml", yaml);
    await session(["--input", input], async (s, w) => {
      await until(() => w.shown("#chooser"), "Which test?");
      check((await w.win.call(() => document.querySelector("#chooser h2").textContent)) === "Which test?", "the chooser asks which test");
      const rows = await w.win.call(() => [...document.querySelectorAll("#chooser li button")].map((b) => b.innerText.replace(/\s+/g, " ").trim()));
      check(same(rows, ["home 2 steps", "other The find page 2 steps"]), `each test's name, description, and step count (${JSON.stringify(rows)})`);
      check(!(await w.tabs()).some((t) => t.url.startsWith(PAGE)), "nothing ran before a test is chosen");

      await w.click("#chooser li:nth-child(2) button");
      await w.statusIs("Opened the test. Paused before step 2.");
      check((await w.tabs()).some((t) => t.url === `${PAGE}find-click.html`), "the chosen test's goTo ran");
      await w.control("Continue");
      await w.statusIs("Ran to the end.");

      await save(s, w);
      const text = fs.readFileSync(input, "utf8");
      check(!text.trimStart().startsWith("{"), "the spec is saved as YAML");
      const saved = require("yaml").parse(text);
      check(saved.specId === "two" && saved.tests.length === 2, "the spec's fields and both tests are kept");
      check(same(saved.tests[0].steps, [{ goTo: PAGE }, { find: HEADING }]), "the other test is kept as read");
      check(same(saved.tests[1].steps, [{ goTo: `${PAGE}find-click.html` }, { find: "find.click Test Page" }]), "the chosen test is saved");
    });
  },
  // Windows, `--app`: Character Map starts with no startSurface step added, the test's own
  // startSurface for it opens as already run, Step and Continue run the rest on the app, and
  // Save test writes the whole spec back.
  async app() {
    const spec = {
      specId: "charmap",
      tests: [{ testId: "charmap", steps: [{ startSurface: { app: CHARMAP } }, { find: { elementId: "103" } }, { find: { elementId: "104" } }] }, OTHER],
    };
    const input = writeSpec("charmap.spec.json", JSON.stringify(spec, null, 2));
    await session(["--input", input, "--test", "charmap", "--app", CHARMAP], async (s, w) => {
      // The test's own startSurface counts as already run: the app is open, and running it again would fail.
      await w.statusIs("Opened the test. Paused before step 2.");
      check(same(await w.debug(), { next: 1, running: false, breakpoints: [], results: { 0: "pass" } }), "the startSurface shows as passed, and step 2 is next");
      check((await w.shownSteps()).length === 3, "no startSurface step was added");
      await w.control("Step");
      await w.statusIs("Paused before step 3.");
      await w.control("Continue");
      await w.statusIs("Ran to the end.");
      check(same((await w.debug()).results, { 0: "pass", 1: "pass", 2: "pass" }), "the steps ran on Character Map");
      await save(s, w);
      check(same(JSON.parse(fs.readFileSync(input, "utf8")), spec), "the whole spec is saved back, with no step added");
    });
  },
};

if (!cases[name]) {
  console.error(`Unknown case '${name}'. Cases: ${Object.keys(cases).join(", ")}`);
  process.exit(1);
}
Promise.resolve(cases[name]())
  .catch((error) => check(false, error.stack || error.message))
  .then(() => process.exit(failed ? 1 : 0));
